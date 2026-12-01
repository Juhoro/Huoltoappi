// Yrityksen sähköpostiyhteys: SMTP-tunnukset, Microsoft 365 / Google -yhdistäminen (OAuth + PKCE),
// testilähetys ja irrotus. Yhteys kuuluu organisaatiolle; kuka tahansa pääkäyttäjä voi hallita sitä.
// verify_jwt = false vain OAuth-paluun vuoksi: kaikki muut toiminnot tarkistavat kirjautumisen itse.
import { adminClient, corsHeaders, fail, HttpError, json, requireFeature, requirePerm, requireUser, str } from '../_shared/http.ts'
import { brandedHtml, ERROR_TEXT, isEmail, messageIdFor } from '../_shared/mail.ts'
import { dnsCheck, MailError, OAUTH, oauthConfigured, revoke, saveSecret, sendMail, type Connection } from '../_shared/mail_send.ts'

/** SPF/DKIM/DMARC-tarkistus enintään 6 s (vain varoitus, ei estä lähetystä). */
async function checkDns(db: ReturnType<typeof adminClient>, org: string, email: string) {
  const r = await Promise.race([dnsCheck(email), new Promise<null>((res) => setTimeout(() => res(null), 6000))]).catch(() => null)
  if (r) await db.from('mail_connections').update({ dns_check: r }).eq('organization_id', org)
}

const enc = new TextEncoder()
const b64u = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
const stateSecret = () => Deno.env.get('OAUTH_STATE_SECRET') ?? Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
const appUrl = () => (Deno.env.get('APP_URL') ?? 'http://localhost:5180').replace(/\/$/, '')
const redirectUri = () => Deno.env.get('OAUTH_REDIRECT_URL') ?? 'http://127.0.0.1:44321/functions/v1/mail-connect'

async function hmac(data: string) {
  const key = await crypto.subtle.importKey('raw', enc.encode(stateSecret()), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  return b64u(new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(data))))
}
async function pkce(nonce: string) {
  const verifier = await hmac(`pkce:${nonce}`)
  const challenge = b64u(new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(verifier))))
  return { verifier, challenge }
}
async function signState(payload: Record<string, unknown>) {
  const body = b64u(enc.encode(JSON.stringify(payload)))
  return `${body}.${await hmac(body)}`
}
async function readState(state: string) {
  const [body, sig] = state.split('.')
  if (!body || !sig || sig !== (await hmac(body))) throw new Error('state')
  const p = JSON.parse(atob(body.replace(/-/g, '+').replace(/_/g, '/'))) as { o: string; p: 'microsoft' | 'google'; u: string; n: string; e: number }
  if (Date.now() > p.e) throw new Error('expired')
  return p
}
const jwtPayload = (t: string) => {
  try {
    return JSON.parse(atob(t.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')))
  } catch {
    return {}
  }
}

async function callback(url: URL) {
  const back = (q: string) => Response.redirect(`${appUrl()}/hallinta/asetukset?osio=sahkoposti&${q}`, 302)
  try {
    if (url.searchParams.get('error')) return back(`virhe=${encodeURIComponent(url.searchParams.get('error_description') ?? 'Yhdistäminen peruttiin')}`)
    const st = await readState(url.searchParams.get('state') ?? '')
    const { verifier } = await pkce(st.n)
    const cfg = OAUTH[st.p]
    const res = await fetch(cfg.token, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: cfg.clientId() ?? '',
        client_secret: cfg.clientSecret() ?? '',
        grant_type: 'authorization_code',
        code: url.searchParams.get('code') ?? '',
        redirect_uri: redirectUri(),
        code_verifier: verifier,
      }),
    })
    const tok = await res.json()
    if (!res.ok || !tok.refresh_token) return back(`virhe=${encodeURIComponent(tok.error_description ?? 'Yhdistäminen epäonnistui')}`)
    const claims = jwtPayload(tok.id_token ?? '')
    const email = String(claims.email ?? claims.preferred_username ?? '').toLowerCase()
    if (!isEmail(email)) return back('virhe=Sähköpostiosoitetta ei saatu')
    const db = adminClient()
    await db.from('mail_connections').upsert({
      organization_id: st.o,
      provider: st.p,
      sender_email: email,
      smtp_host: null,
      smtp_port: null,
      smtp_username: null,
      connected_by: st.u,
      connected_at: new Date().toISOString(),
      status: 'active',
      last_error: null,
      last_error_code: null,
      dns_check: null,
    })
    await saveSecret(db, st.o, { refresh_token: tok.refresh_token })
    await checkDns(db, st.o, email)
    await db.from('audit_events').insert({ organization_id: st.o, actor: st.u, action: 'mail_connect', entity: 'organization', entity_id: st.o, data: { provider: st.p, email } })
    return back('yhdistetty=1')
  } catch (e) {
    console.error(e)
    return back('virhe=Yhdistäminen epäonnistui tai linkki vanheni')
  }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  const url = new URL(req.url)
  if (req.method === 'GET' && (url.searchParams.has('code') || url.searchParams.has('error'))) return callback(url)
  if (req.method !== 'POST') return fail('Vain POST', 405)
  try {
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>
    const { client, userId } = await requireUser(req)
    const orgId = str(body.orgId, 64)
    await requirePerm(client, orgId, 'admin')
    const db = adminClient()
    const action = str(body.action, 20)
    // Yrityksen oma sähköposti kuuluu pakettiin; tilan luku ja irrotus onnistuvat aina.
    if (['smtp', 'test', 'oauth_start', 'bcc'].includes(action)) await requireFeature(client, orgId, 'own_mail')
    const load = async () => (await db.from('mail_connections').select('*').eq('organization_id', orgId).maybeSingle()).data as (Connection & Record<string, unknown>) | null

    if (action === 'status') {
      const c = await load()
      const { secret_id: _s, ...safe } = c ?? ({} as Record<string, unknown>)
      return json({ connection: c ? safe : null, oauth: { microsoft: oauthConfigured('microsoft'), google: oauthConfigured('google') } })
    }

    if (action === 'smtp') {
      const sender = str(body.sender_email, 200).toLowerCase()
      const host = str(body.host, 200).toLowerCase()
      const port = Number(body.port)
      if (!isEmail(sender)) throw new HttpError('Tarkista lähettäjän sähköposti', 400)
      if (!/^[a-z0-9._-]+$/.test(host) || !Number.isInteger(port) || port < 1 || port > 65535) throw new HttpError('Tarkista palvelin ja portti', 400)
      const prev = await load()
      const { error } = await db.from('mail_connections').upsert({
        organization_id: orgId,
        provider: 'smtp',
        sender_email: sender,
        smtp_host: host,
        smtp_port: port,
        smtp_secure: body.secure !== false,
        smtp_username: str(body.username, 200) || null,
        bcc_self: body.bcc_self === true,
        secret_id: prev?.provider === 'smtp' ? (prev.secret_id as string | null) : null,
        connected_by: userId,
        connected_at: new Date().toISOString(),
        status: 'active',
        last_error: null,
        last_error_code: null,
        dns_check: null,
      })
      if (error) throw error
      // Salasana tallennetaan vain, jos se annettiin (tyhjä = ennallaan). Sitä ei koskaan palauteta.
      if (typeof body.password === 'string' && body.password !== '') await saveSecret(db, orgId, { password: body.password })
      else if (prev?.provider !== 'smtp') await saveSecret(db, orgId, { password: '' })
      await db.from('audit_events').insert({ organization_id: orgId, actor: userId, action: 'mail_connect', entity: 'organization', entity_id: orgId, data: { provider: 'smtp', host } })
      return json({ ok: true })
    }

    if (action === 'bcc') {
      await db.from('mail_connections').update({ bcc_self: body.bcc_self === true }).eq('organization_id', orgId)
      return json({ ok: true })
    }

    if (action === 'test') {
      const c = await load()
      if (!c || c.status === 'disconnected') throw new HttpError('Yhteyttä ei ole', 400)
      const to = str(body.to, 200) || c.sender_email
      if (!isEmail(to)) throw new HttpError('Tarkista vastaanottaja', 400)
      const { data: org } = await db.from('organizations').select('name, brand_color, mail_from_name, mail_reply_to').eq('id', orgId).single()
      const now = new Date().toISOString()
      try {
        await sendMail(db, c, {
          from: { name: org?.mail_from_name || org?.name, email: c.sender_email },
          replyTo: org?.mail_reply_to,
          to: [to],
          cc: [],
          bcc: [],
          subject: 'Testiviesti – sähköpostiyhteys toimii',
          text: `Tämä on testiviesti. Tarjoukset lähtevät osoitteesta ${c.sender_email}.`,
          html: brandedHtml({ text: `Tämä on testiviesti. Tarjoukset lähtevät osoitteesta ${c.sender_email}.`, brandColor: org?.brand_color ?? '#0e7490', logoUrl: null, orgName: org?.name ?? '', footer: org?.name ?? '', linkUrl: null, linkLabel: '' }),
          attachments: [],
          messageId: messageIdFor(crypto.randomUUID(), c.sender_email),
        })
        await db.from('mail_connections').update({ last_test_at: now, last_success_at: now, status: 'active', last_error: null, last_error_code: null }).eq('organization_id', orgId)
        await checkDns(db, orgId, c.sender_email)
        return json({ ok: true })
      } catch (e) {
        const code = e instanceof MailError ? e.code : 'unknown'
        await db
          .from('mail_connections')
          .update({ last_test_at: now, last_error_code: code, last_error: ERROR_TEXT[code], status: code === 'auth_expired' ? 'needs_reauth' : 'error' })
          .eq('organization_id', orgId)
        return json({ ok: false, error_code: code, error: ERROR_TEXT[code], detail: e instanceof Error ? e.message.slice(0, 200) : '' })
      }
    }

    if (action === 'oauth_start') {
      const provider = str(body.provider, 20) as 'microsoft' | 'google'
      if (!(provider in OAUTH)) throw new HttpError('Tuntematon palvelu', 400)
      if (!oauthConfigured(provider)) throw new HttpError('Tätä yhdistämistä ei ole vielä otettu käyttöön palvelussa', 400)
      const nonce = crypto.randomUUID()
      const state = await signState({ o: orgId, p: provider, u: userId, n: nonce, e: Date.now() + 10 * 60_000 })
      const { challenge } = await pkce(nonce)
      const cfg = OAUTH[provider]
      const params = new URLSearchParams({
        client_id: cfg.clientId()!,
        response_type: 'code',
        redirect_uri: redirectUri(),
        scope: cfg.scope,
        state,
        code_challenge: challenge,
        code_challenge_method: 'S256',
        ...(provider === 'google' ? { access_type: 'offline', prompt: 'consent' } : { prompt: 'select_account' }),
      })
      return json({ url: `${cfg.authorize}?${params}` })
    }

    if (action === 'disconnect') {
      const c = await load()
      if (c) {
        await revoke(db, c)
        await db.rpc('_mail_secret_delete', { p_org: orgId })
        await db.from('mail_connections').update({ status: 'disconnected' }).eq('organization_id', orgId)
        await db.from('audit_events').insert({ organization_id: orgId, actor: userId, action: 'mail_disconnect', entity: 'organization', entity_id: orgId, data: { provider: c.provider } })
      }
      return json({ ok: true })
    }

    throw new HttpError('Tuntematon toiminto', 400)
  } catch (e) {
    if (e instanceof HttpError) return fail(e.message, e.status)
    console.error(e)
    return fail('Palvelinvirhe', 500)
  }
})
