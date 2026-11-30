// Pyyntökanavien hallinta: luonti, uusi avain, asetukset, poisto ja testipyyntö.
// Yrityksen pääkäyttäjä tai ohjelman ylläpito (te ylläpidätte asiakkaiden sivustot).
// Avaimet ja salaisuudet näytetään vain luonti- ja uusimishetkellä; tietokantaan tallennetaan tiiviste.
import { adminClient, handler, HttpError, json, publicUrl, requireFeature, requirePerm, requireUser, sha256Hex, str } from '../_shared/http.ts'
import { fromFields } from '../_shared/inbound.ts'
import { storeInbound, type Channel } from '../_shared/inboundStore.ts'

const rand = (n = 32) => btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(n)))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
const tag = () => Array.from(crypto.getRandomValues(new Uint8Array(14)), (b) => 'abcdefghijkmnopqrstuvwxyz23456789'[b % 33]).join('')
const endpoint = () => publicUrl(`${Deno.env.get('SUPABASE_URL')}/functions/v1/inbound-request`)

Deno.serve(
  handler(async (req, body) => {
    const { client, userId } = await requireUser(req)
    const db = adminClient()
    const action = str(body.action, 20)

    // Kanavan yritys tarkistetaan tietokannasta, ei luoteta pyynnön arvoon.
    let orgId = str(body.orgId, 64)
    let ch: (Channel & { email_tag: string | null }) | null = null
    if (body.id) {
      const { data } = await db.from('request_channels').select('*').eq('id', str(body.id, 64)).maybeSingle()
      if (!data) throw new HttpError('Kanavaa ei löydy', 404)
      ch = data
      orgId = data.organization_id
    }
    await requirePerm(client, orgId, 'admin', 'platform')

    const secretsFor = async (c: { id: string; kind: string; email_tag: string | null }) => {
      if (c.kind === 'email') {
        const domain = Deno.env.get('INBOUND_EMAIL_DOMAIN')
        return { address: `pyynnot+${c.email_tag}@${domain}` }
      }
      const token = rand()
      await db.from('request_channels').update({ token_hash: await sha256Hex(token) }).eq('id', c.id)
      const out: Record<string, string> = { url: `${endpoint()}?c=${c.id}&t=${token}` }
      if (c.kind === 'netlify') {
        const secret = rand(24)
        await db.rpc('_channel_secret_set', { p_channel: c.id, p_secret: secret })
        out.secret = secret
      }
      return out
    }

    if (action === 'create') {
      const kind = str(body.kind, 10)
      if (!['webhook', 'netlify', 'email'].includes(kind)) throw new HttpError('Tuntematon kanavatyyppi', 400)
      if (kind === 'netlify') await requireFeature(client, orgId, 'channels_netlify')
      if (kind === 'email') {
        await requireFeature(client, orgId, 'channels_email')
        if (!Deno.env.get('INBOUND_EMAIL_DOMAIN')) throw new HttpError('Sähköpostin vastaanottoa ei ole otettu käyttöön tässä asennuksessa.', 400)
      }
      const { data: limit } = await client.rpc('feature_limit', { p_org: orgId, p_feature: 'channel_limit' })
      const { count } = await db.from('request_channels').select('id', { count: 'exact', head: true }).eq('organization_id', orgId).eq('enabled', true)
      if (limit !== null && (count ?? 0) >= Number(limit)) throw new HttpError(`Paketissa voi olla ${limit} käytössä olevaa kanavaa. Poista jokin käytöstä tai pyydä päivitystä.`, 403)
      const name = str(body.name, 120) || (kind === 'email' ? 'Sähköposti' : kind === 'netlify' ? 'Netlify-lomake' : 'Verkkosivun lomake')
      const { data: created, error } = await db
        .from('request_channels')
        .insert({ organization_id: orgId, kind, name, email_tag: kind === 'email' ? tag() : null, created_by: userId })
        .select('*')
        .single()
      if (error) throw error
      await db.from('audit_events').insert({ organization_id: orgId, actor: userId, action: 'channel_create', entity: 'request_channel', entity_id: created.id, data: { kind } })
      return json({ channel: created, ...(await secretsFor(created)) })
    }

    if (!ch) throw new HttpError('Kanava puuttuu', 400)

    if (action === 'rotate') {
      if (ch.kind === 'email') {
        const { data } = await db.from('request_channels').update({ email_tag: tag() }).eq('id', ch.id).select('*').single()
        return json(await secretsFor(data))
      }
      await db.from('audit_events').insert({ organization_id: orgId, actor: userId, action: 'channel_rotate', entity: 'request_channel', entity_id: ch.id })
      return json(await secretsFor(ch))
    }

    if (action === 'update') {
      const patch: Record<string, unknown> = {}
      if (typeof body.name === 'string') patch.name = str(body.name, 120)
      if (typeof body.parse_with_ai === 'boolean') patch.parse_with_ai = body.parse_with_ai
      if (body.field_map && typeof body.field_map === 'object') {
        const allowed = ['contact_name', 'phone', 'email', 'address', 'city', 'description', 'urgent']
        patch.field_map = Object.fromEntries(Object.entries(body.field_map as Record<string, string>).filter(([, v]) => allowed.includes(v)).slice(0, 50))
      }
      if (typeof body.enabled === 'boolean') {
        if (body.enabled && !ch.enabled) {
          const { data: limit } = await client.rpc('feature_limit', { p_org: orgId, p_feature: 'channel_limit' })
          const { count } = await db.from('request_channels').select('id', { count: 'exact', head: true }).eq('organization_id', orgId).eq('enabled', true)
          if (limit !== null && (count ?? 0) >= Number(limit)) throw new HttpError(`Paketissa voi olla ${limit} käytössä olevaa kanavaa.`, 403)
        }
        patch.enabled = body.enabled
      }
      const { error } = await db.from('request_channels').update(patch).eq('id', ch.id)
      if (error) throw error
      return json({ ok: true })
    }

    if (action === 'delete') {
      await db.from('request_channels').delete().eq('id', ch.id)
      await db.from('audit_events').insert({ organization_id: orgId, actor: userId, action: 'channel_delete', entity: 'request_channel', entity_id: ch.id })
      return json({ ok: true })
    }

    if (action === 'test') {
      const r = fromFields(
        { nimi: 'Testi Asiakas', puhelin: '040 000 0000', sahkoposti: 'testi@example.com', viesti: `Testipyyntö kanavasta "${ch.name}". Tämän voi hylätä.` },
        {},
        `test-${crypto.randomUUID()}`,
      )
      const res = await storeInbound(db, ch, r, ch.kind === 'email' ? 'email' : 'form')
      return json({ ok: true, id: res.id })
    }

    throw new HttpError('Tuntematon toiminto', 400)
  }),
)
