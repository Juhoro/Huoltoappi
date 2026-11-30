// Lähetys yrityksen omasta sähköpostista: SMTP, Microsoft 365 (Graph) tai Google (Gmail API).
// Salaisuudet luetaan Vaultista vain palvelimella. Access token pidetään vain muistissa;
// uusi refresh token tallennetaan aina, kun palveluntarjoaja antaa sen (kierrätys).
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2.119.0'
import { smtpSend } from './smtp.ts'
import { buildMime, classifyError, gmailPayload, graphPayload, type MailErrorCode, type MailMessage } from './mail.ts'

export type Connection = {
  organization_id: string
  provider: 'microsoft' | 'google' | 'smtp'
  sender_email: string
  smtp_host: string | null
  smtp_port: number | null
  smtp_secure: boolean
  smtp_username: string | null
  bcc_self: boolean
  status: string
}

export class MailError extends Error {
  constructor(
    public code: MailErrorCode,
    message: string,
  ) {
    super(message)
  }
}

export const OAUTH = {
  microsoft: {
    authorize: 'https://login.microsoftonline.com/common/oauth2/v2.0/authorize',
    token: 'https://login.microsoftonline.com/common/oauth2/v2.0/token',
    scope: 'offline_access openid email Mail.Send User.Read',
    clientId: () => Deno.env.get('MS_CLIENT_ID'),
    clientSecret: () => Deno.env.get('MS_CLIENT_SECRET'),
  },
  google: {
    authorize: 'https://accounts.google.com/o/oauth2/v2/auth',
    token: 'https://oauth2.googleapis.com/token',
    scope: 'openid email https://www.googleapis.com/auth/gmail.send',
    clientId: () => Deno.env.get('GOOGLE_CLIENT_ID'),
    clientSecret: () => Deno.env.get('GOOGLE_CLIENT_SECRET'),
  },
} as const

export const oauthConfigured = (p: 'microsoft' | 'google') => !!(OAUTH[p].clientId() && OAUTH[p].clientSecret())

async function readSecret(db: SupabaseClient, org: string): Promise<Record<string, string>> {
  const { data, error } = await db.rpc('_mail_secret_get', { p_org: org })
  if (error) throw error
  try {
    return data ? JSON.parse(data as string) : {}
  } catch {
    return {}
  }
}

export async function saveSecret(db: SupabaseClient, org: string, secret: Record<string, string>) {
  const { data, error } = await db.rpc('_mail_secret_set', { p_org: org, p_secret: JSON.stringify(secret) })
  if (error) throw error
  await db.from('mail_connections').update({ secret_id: data }).eq('organization_id', org)
}

/** Vaihtaa refresh tokenin access tokeniksi ja tallentaa mahdollisen uuden refresh tokenin. */
async function accessToken(db: SupabaseClient, conn: Connection): Promise<string> {
  const p = conn.provider as 'microsoft' | 'google'
  const secret = await readSecret(db, conn.organization_id)
  if (!secret.refresh_token) throw new MailError('auth_expired', 'Yhteys puuttuu')
  const res = await fetch(OAUTH[p].token, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: OAUTH[p].clientId() ?? '',
      client_secret: OAUTH[p].clientSecret() ?? '',
      grant_type: 'refresh_token',
      refresh_token: secret.refresh_token,
      ...(p === 'microsoft' ? { scope: OAUTH.microsoft.scope } : {}),
    }),
  })
  const j = await res.json().catch(() => ({}))
  if (!res.ok || !j.access_token) throw new MailError(classifyError(p, res.status, `${j.error ?? ''} ${j.error_description ?? ''}`), j.error_description ?? 'Token-virhe')
  if (j.refresh_token && j.refresh_token !== secret.refresh_token) await saveSecret(db, conn.organization_id, { ...secret, refresh_token: j.refresh_token })
  return j.access_token as string
}

async function sendSmtp(db: SupabaseClient, conn: Connection, m: MailMessage) {
  const secret = await readSecret(db, conn.organization_id)
  try {
    await smtpSend(
      { host: conn.smtp_host!, port: conn.smtp_port!, secure: conn.smtp_secure, username: conn.smtp_username, password: secret.password ?? '' },
      { from: conn.sender_email, to: [...m.to, ...m.cc, ...m.bcc] },
      buildMime(m),
    )
    return m.messageId
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e)
    throw new MailError(classifyError('smtp', null, `${(e as { name?: string }).name ?? ''} ${message}`), message)
  }
}

async function sendGraph(db: SupabaseClient, conn: Connection, m: MailMessage) {
  const token = await accessToken(db, conn)
  const res = await fetch('https://graph.microsoft.com/v1.0/me/sendMail', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(graphPayload(m)),
  })
  if (res.status !== 202) {
    const t = await res.text()
    throw new MailError(classifyError('microsoft', res.status, t), t.slice(0, 300))
  }
  return m.messageId
}

async function sendGmail(db: SupabaseClient, conn: Connection, m: MailMessage) {
  const token = await accessToken(db, conn)
  const res = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(gmailPayload(m)),
  })
  const j = await res.json().catch(() => ({}))
  if (!res.ok) throw new MailError(classifyError('google', res.status, JSON.stringify(j)), j.error?.message ?? 'Gmail-virhe')
  return (j.id as string) ?? m.messageId
}

/** Lähettää viestin yrityksen yhteydellä. Palauttaa palveluntarjoajan viestitunnisteen. */
export async function sendMail(db: SupabaseClient, conn: Connection, m: MailMessage): Promise<string> {
  if (conn.bcc_self && !m.bcc.includes(conn.sender_email)) m = { ...m, bcc: [...m.bcc, conn.sender_email] }
  if (conn.provider === 'smtp') return sendSmtp(db, conn, m)
  if (conn.provider === 'microsoft') return sendGraph(db, conn, m)
  if (conn.provider === 'google') return sendGmail(db, conn, m)
  throw new MailError('config', 'Tuntematon yhteys')
}

/** Peruu OAuth-tokenin palveluntarjoajalta (Google). Microsoftin lupa poistetaan tilin hallinnasta. */
export async function revoke(db: SupabaseClient, conn: Connection) {
  if (conn.provider !== 'google') return
  const secret = await readSecret(db, conn.organization_id)
  if (secret.refresh_token) await fetch(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(secret.refresh_token)}`, { method: 'POST' }).catch(() => undefined)
}

/** SPF/DKIM/DMARC-tarkistus DNS-over-HTTPS:llä. Vain varoitus, ei estä lähetystä. */
export async function dnsCheck(email: string) {
  const domain = email.split('@')[1]?.toLowerCase()
  if (!domain) return null
  const txt = async (name: string, type = 'TXT') => {
    try {
      const r = await fetch(`https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(name)}&type=${type}`, {
        headers: { accept: 'application/dns-json' },
        signal: AbortSignal.timeout(4000),
      })
      const j = await r.json()
      return ((j.Answer ?? []) as { data: string }[]).map((a) => a.data.replace(/^"|"$/g, '').replace(/" "/g, ''))
    } catch {
      return null
    }
  }
  const spf = await txt(domain)
  if (spf === null) return { domain, checked_at: new Date().toISOString(), error: 'DNS-tarkistus ei onnistunut' }
  const selectors = ['selector1', 'google', 'default', 'k1']
  const [dmarc, ...dk] = await Promise.all([
    txt(`_dmarc.${domain}`),
    ...selectors.map(async (sel) => {
      // TXT-kysely seuraa CNAMEa (esim. Microsoftin selector1 -> onmicrosoft.com)
      const r = await txt(`${sel}._domainkey.${domain}`)
      return r && r.some((x) => x.includes('p=')) ? sel : null
    }),
  ])
  const dkim = (dk as (string | null)[]).find(Boolean) ?? null
  return {
    domain,
    checked_at: new Date().toISOString(),
    spf: spf.some((x) => x.startsWith('v=spf1')),
    dmarc: (dmarc ?? []).some((x) => x.startsWith('v=DMARC1')),
    dkim,
  }
}
