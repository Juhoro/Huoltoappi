// Pyyntökanavien vastaanotto (verify_jwt = false: tunnistus kanavan avaimella / allekirjoituksella).
//  - Verkkosivu:  POST ?c=<kanava>&t=<avain>       JSON tai lomakerunko (mikä tahansa sivusto, Zapier, Make)
//  - Netlify:     POST ?c=<kanava>&t=<avain>       + X-Webhook-Signature (JWS, kanavan salaisuus)
//  - Sähköposti:  POST ?provider=postmark|mailgun|cloudflare&k=<INBOUND_WEBHOOK_TOKEN>
//                 kanava tunnistetaan vastaanotto-osoitteesta pyynnot+<tunniste>@<INBOUND_EMAIL_DOMAIN>
import { adminClient, corsHeaders, fail, ipHash, json, sha256Hex } from '../_shared/http.ts'
import { emailTag, fromCloudflare, fromEmail, fromFields, fromMailgun, fromNetlify, fromPostmark, verifyNetlifySignature, type InboundEmail } from '../_shared/inbound.ts'
import { channelError, storeInbound, type Channel } from '../_shared/inboundStore.ts'
import { aiConfigured, parseRequestText } from '../_shared/requestParser.ts'

const MAX_BODY = 25 * 1024 * 1024
const PER_HOUR = 120

async function rateLimited(db: ReturnType<typeof adminClient>, key: string) {
  const since = new Date(Date.now() - 3600_000).toISOString()
  const { count } = await db.from('public_request_log').select('id', { count: 'exact', head: true }).eq('ip_hash', key).gte('created_at', since)
  if ((count ?? 0) >= PER_HOUR) return true
  await db.from('public_request_log').insert({ ip_hash: key })
  return false
}

async function readBody(req: Request, raw: string): Promise<Record<string, unknown>> {
  const type = req.headers.get('content-type') ?? ''
  if (type.includes('application/json')) return JSON.parse(raw || '{}')
  if (type.includes('application/x-www-form-urlencoded')) return Object.fromEntries(new URLSearchParams(raw))
  try {
    return JSON.parse(raw)
  } catch {
    return Object.fromEntries(new URLSearchParams(raw))
  }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  if (req.method !== 'POST') return fail('Vain POST', 405)
  const url = new URL(req.url)
  const db = adminClient()
  try {
    if (Number(req.headers.get('content-length') ?? 0) > MAX_BODY) return fail('Viesti on liian suuri', 413)

    // ---------------- Sähköposti ----------------
    const provider = url.searchParams.get('provider')
    if (provider) {
      const expected = Deno.env.get('INBOUND_WEBHOOK_TOKEN') ?? ''
      const domain = Deno.env.get('INBOUND_EMAIL_DOMAIN') ?? ''
      if (!expected || !domain) return fail('Sähköpostin vastaanottoa ei ole otettu käyttöön', 503)
      if ((await sha256Hex(url.searchParams.get('k') ?? '')) !== (await sha256Hex(expected))) return fail('Ei oikeutta', 401)

      let mail: InboundEmail
      if (provider === 'mailgun') {
        const form = await req.formData()
        const fields: Record<string, string> = {}
        const files: { filename: string; contentType: string; base64: string; size: number }[] = []
        for (const [k, v] of form.entries()) {
          if (typeof v === 'string') fields[k] = v
          else {
            const bytes = new Uint8Array(await v.arrayBuffer())
            let s = ''
            for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
            files.push({ filename: v.name, contentType: v.type, base64: btoa(s), size: bytes.length })
          }
        }
        mail = { ...fromMailgun(fields), attachments: files }
      } else {
        const body = JSON.parse(await req.text())
        mail = provider === 'cloudflare' ? fromCloudflare(body) : fromPostmark(body)
      }

      const tag = emailTag(mail.to, domain)
      if (!tag) return json({ ok: true, ignored: 'tuntematon vastaanottaja' }) // 200: palvelu ei yritä uudelleen
      const { data: ch } = await db.from('request_channels').select('*').eq('email_tag', tag).maybeSingle()
      if (!ch) return json({ ok: true, ignored: 'tuntematon kanava' })
      const { data: active } = await db.rpc('_channel_active', { p_channel: ch.id })
      if (active !== true) {
        await channelError(db, ch.id, 'Viesti hylättiin: kanava ei ole käytössä tai ei kuulu pakettiin')
        return json({ ok: true, ignored: 'kanava ei käytössä' })
      }
      if (mail.spam) return json({ ok: true, ignored: 'roskaposti' })

      const { data: org } = await db.from('organizations').select('email').eq('id', ch.organization_id).single()
      const orgDomain = (org?.email ?? '').split('@')[1]
      const r = fromEmail(mail, orgDomain ? [orgDomain] : [])
      // Tekoäly poimii nimen, puhelimen ja osoitteen (valinnainen); alkuperäinen teksti säilyy kuvauksessa.
      if (ch.parse_with_ai && aiConfigured()) {
        try {
          const p = await parseRequestText(mail.text.slice(0, 6000))
          r.contact_name = p.contact_name || r.contact_name
          r.phone = p.phone || r.phone
          r.email = p.email || r.email
          r.address = p.address || null
          r.city = p.city || null
          r.urgent = p.urgent || r.urgent
          if (p.description) r.description = `${p.description}\n\n— Alkuperäinen viesti —\n${r.description}`.slice(0, 4000)
        } catch {
          /* tekoäly ei käytettävissä: tallennetaan sellaisenaan */
        }
      }
      const res = await storeInbound(db, ch as Channel, r, 'email')
      return json({ ok: true, duplicate: res.duplicate })
    }

    // ---------------- Verkkosivu / Netlify ----------------
    const channelId = url.searchParams.get('c') ?? ''
    const token = url.searchParams.get('t') ?? req.headers.get('authorization')?.replace(/^Bearer\s+/i, '') ?? ''
    if (!/^[0-9a-f-]{36}$/.test(channelId) || !token) return fail('Kanava tai avain puuttuu', 401)
    const { data: ch } = await db.from('request_channels').select('*').eq('id', channelId).maybeSingle()
    if (!ch || ch.kind === 'email' || ch.token_hash !== (await sha256Hex(token))) return fail('Ei oikeutta', 401)
    const { data: active } = await db.rpc('_channel_active', { p_channel: ch.id })
    if (active !== true) return fail('Kanava ei ole käytössä', 403)
    if (await rateLimited(db, `ch:${ch.id}:${await ipHash(req)}`)) return fail('Liian monta pyyntöä', 429)

    const raw = await req.text()
    if (ch.kind === 'netlify') {
      const { data: secret } = await db.rpc('_channel_secret_get', { p_channel: ch.id })
      const v = await verifyNetlifySignature(req.headers.get('x-webhook-signature'), raw, String(secret ?? ''))
      if (!v.ok) {
        await channelError(db, ch.id, `Netlifyn allekirjoitus hylättiin: ${v.reason}`)
        return fail('Allekirjoitus ei kelpaa', 401)
      }
    }
    const body = await readBody(req, raw)
    // Roskapostiansa (piilotettu kenttä täytetty) -> kuitataan, ei tallenneta.
    if (String(body['bot-field'] ?? body.website ?? body._gotcha ?? '').trim()) return json({ ok: true })

    const r =
      ch.kind === 'netlify'
        ? fromNetlify(body, ch.field_map as Record<string, string>)
        : fromFields((body.data as Record<string, unknown>) ?? body, ch.field_map as Record<string, string>, String(body.id ?? body.submission_id ?? req.headers.get('idempotency-key') ?? '') || null)
    if (r.description.length < 3 && !r.phone && !r.email) return fail('Pyynnössä ei ole yhteystietoja eikä viestiä', 400)
    const res = await storeInbound(db, ch as Channel, r, 'form')
    return json({ ok: true, duplicate: res.duplicate })
  } catch (e) {
    console.error(e)
    return fail('Pyynnön käsittely epäonnistui', 500)
  }
})
