// Sähköpostiviestin muodostus eri lähetystavoille. Puhdas TypeScript: testataan Vitestillä
// (src/lib/mail.test.ts). Varsinainen lähetys: _shared/mail_send.ts.

export type Address = { name?: string; email: string }
export type Attachment = { filename: string; contentType: string; content: Uint8Array }
export type MailMessage = {
  from: Address
  replyTo?: string | null
  to: string[]
  cc: string[]
  bcc: string[]
  subject: string
  text: string
  html: string
  attachments: Attachment[]
  /** Johdetaan idempotency-avaimesta: sama lähetys = sama Message-ID. */
  messageId: string
  date?: Date
}

export type MailErrorCode = 'auth_expired' | 'auth_failed' | 'recipient_rejected' | 'rate_limited' | 'network' | 'attachment_too_large' | 'config' | 'unknown'

export const ERROR_TEXT: Record<MailErrorCode, string> = {
  auth_expired: 'Sähköpostiyhteys on vanhentunut. Pääkäyttäjän pitää yhdistää se uudelleen (Asetukset → Sähköposti).',
  auth_failed: 'Kirjautuminen sähköpostipalvelimelle epäonnistui. Tarkista käyttäjätunnus ja salasana.',
  recipient_rejected: 'Vastaanottajan osoite hylättiin. Tarkista sähköpostiosoite.',
  rate_limited: 'Sähköpostipalvelu rajoittaa lähetyksiä juuri nyt. Yritä hetken kuluttua uudelleen.',
  network: 'Sähköpostipalvelimeen ei saatu yhteyttä. Tarkista palvelimen osoite ja portti.',
  attachment_too_large: 'Liite on liian suuri sähköpostipalvelulle. Lähetä pelkkä linkki.',
  config: 'Sähköpostiyhteyttä ei ole määritetty.',
  unknown: 'Lähetys epäonnistui tuntemattomasta syystä.',
}

const EMAIL_RE = /^[^\s@<>()",;]+@[^\s@<>()",;]+\.[^\s@<>()",;]+$/
export const isEmail = (s: string) => EMAIL_RE.test(s.trim())

/** Paikkamerkit {asiakas}, {tarjous} … korvataan; tuntemattomat jätetään ennalleen. */
export function fillTemplate(tpl: string, vars: Record<string, string | null | undefined>): string {
  return tpl.replace(/\{(\w+)\}/g, (m, k: string) => (vars[k] != null ? String(vars[k]) : m))
}

export function messageIdFor(key: string, senderEmail: string): string {
  const domain = senderEmail.split('@')[1] || 'localhost'
  return `<${key}@${domain}>`
}

const b64 = (bytes: Uint8Array) => {
  let s = ''
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(s)
}
const utf8b64 = (s: string) => b64(new TextEncoder().encode(s))
export const base64url = (s: string) => s.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')

/** RFC 2047 -koodaus otsakkeille, joissa on muita kuin ASCII-merkkejä. */
export function encodeHeader(v: string): string {
  // deno-lint-ignore no-control-regex
  return /^[\x20-\x7e]*$/.test(v) ? v : `=?UTF-8?B?${utf8b64(v)}?=`
}
export function formatAddress(a: Address): string {
  if (!a.name) return a.email
  const name = /^[\w .-]*$/.test(a.name) ? `"${a.name}"` : encodeHeader(a.name)
  return `${name} <${a.email}>`
}
const wrap76 = (s: string) => s.replace(/.{1,76}/g, '$&\r\n').trimEnd()

/** Rakentaa MIME-viestin (multipart/mixed + alternative). Ei sisällä Bcc-otsaketta. */
export function buildMime(m: MailMessage, boundarySeed = m.messageId.replace(/\W/g, '')): string {
  const mixed = `mix_${boundarySeed}`
  const alt = `alt_${boundarySeed}`
  const headers = [
    `From: ${formatAddress(m.from)}`,
    `To: ${m.to.join(', ')}`,
    ...(m.cc.length ? [`Cc: ${m.cc.join(', ')}`] : []),
    ...(m.replyTo ? [`Reply-To: ${m.replyTo}`] : []),
    `Subject: ${encodeHeader(m.subject)}`,
    `Message-ID: ${m.messageId}`,
    `Date: ${(m.date ?? new Date()).toUTCString()}`,
    'MIME-Version: 1.0',
    `Content-Type: multipart/mixed; boundary="${mixed}"`,
  ]
  const parts = [
    `--${mixed}`,
    `Content-Type: multipart/alternative; boundary="${alt}"`,
    '',
    `--${alt}`,
    'Content-Type: text/plain; charset=UTF-8',
    'Content-Transfer-Encoding: base64',
    '',
    wrap76(utf8b64(m.text)),
    `--${alt}`,
    'Content-Type: text/html; charset=UTF-8',
    'Content-Transfer-Encoding: base64',
    '',
    wrap76(utf8b64(m.html)),
    `--${alt}--`,
    ...m.attachments.flatMap((a) => [
      `--${mixed}`,
      `Content-Type: ${a.contentType}; name="${encodeHeader(a.filename)}"`,
      `Content-Disposition: attachment; filename="${encodeHeader(a.filename)}"`,
      'Content-Transfer-Encoding: base64',
      '',
      wrap76(b64(a.content)),
    ]),
    `--${mixed}--`,
    '',
  ]
  return [...headers, '', ...parts].join('\r\n')
}

/** Microsoft Graph /me/sendMail -runko. Viesti tallentuu lähettäjän Lähetetyt-kansioon. */
export function graphPayload(m: MailMessage) {
  const rcpt = (list: string[]) => list.map((address) => ({ emailAddress: { address } }))
  return {
    message: {
      subject: m.subject,
      body: { contentType: 'HTML', content: m.html },
      toRecipients: rcpt(m.to),
      ccRecipients: rcpt(m.cc),
      bccRecipients: rcpt(m.bcc),
      replyTo: m.replyTo ? rcpt([m.replyTo]) : [],
      internetMessageId: m.messageId,
      attachments: m.attachments.map((a) => ({ '@odata.type': '#microsoft.graph.fileAttachment', name: a.filename, contentType: a.contentType, contentBytes: b64(a.content) })),
    },
    saveToSentItems: true,
  }
}

/** Gmail API users.messages.send -runko (MIME base64url). Bcc lisätään otsakkeeksi, Gmail poistaa sen. */
export function gmailPayload(m: MailMessage) {
  const mime = buildMime(m)
  const withBcc = m.bcc.length ? `Bcc: ${m.bcc.join(', ')}\r\n${mime}` : mime
  return { raw: base64url(utf8b64(withBcc)) }
}

/** Palveluntarjoajan virhe -> käyttäjälle selitettävä koodi. */
export function classifyError(provider: string, status: number | null, message: string): MailErrorCode {
  const msg = message.toLowerCase()
  if (provider === 'microsoft' || provider === 'google') {
    if (msg.includes('invalid_grant') || msg.includes('expired') || msg.includes('revoked') || status === 401) return 'auth_expired'
    if (status === 403) return 'auth_failed'
    if (status === 429) return 'rate_limited'
    if (status === 413 || msg.includes('too large')) return 'attachment_too_large'
    if (status === 400 && (msg.includes('recipient') || msg.includes('invalid to'))) return 'recipient_rejected'
  }
  if (/\b535\b|authentication|auth failed|invalid login|username and password/.test(msg)) return 'auth_failed'
  if (/\b55[0-3]\b|recipient|mailbox unavailable|user unknown/.test(msg)) return 'recipient_rejected'
  if (/\b552\b|message size|too large/.test(msg)) return 'attachment_too_large'
  if (/\b421\b|\b451\b|rate|too many/.test(msg)) return 'rate_limited'
  if (/econnrefused|enotfound|etimedout|timeout|connection|network|dns|getaddrinfo|socket/.test(msg)) return 'network'
  return 'unknown'
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/** Brändätty HTML-viesti: logo, teksti, painike linkkiin ja yrityksen tiedot. */
export function brandedHtml(o: { text: string; brandColor: string; logoUrl: string | null; orgName: string; footer: string; linkUrl: string | null; linkLabel: string }) {
  const paragraphs = esc(o.text)
    .split(/\n{2,}/)
    .map((p) => `<p style="margin:0 0 14px">${p.replace(/\n/g, '<br>')}</p>`)
    .join('')
  return `<!doctype html><html><body style="margin:0;background:#f1f5f9;font-family:Arial,Helvetica,sans-serif;color:#0f172a">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f1f5f9;padding:24px 0"><tr><td align="center">
<table role="presentation" width="560" cellpadding="0" cellspacing="0" style="max-width:560px;width:100%;background:#ffffff;border-radius:12px;overflow:hidden">
<tr><td style="padding:20px 28px;border-bottom:3px solid ${esc(o.brandColor)}">${o.logoUrl ? `<img src="${esc(o.logoUrl)}" alt="${esc(o.orgName)}" style="max-height:48px;max-width:200px">` : `<strong style="font-size:18px;color:${esc(o.brandColor)}">${esc(o.orgName)}</strong>`}</td></tr>
<tr><td style="padding:24px 28px;font-size:15px;line-height:1.5">${paragraphs}
${o.linkUrl ? `<p style="margin:22px 0"><a href="${esc(o.linkUrl)}" style="background:${esc(o.brandColor)};color:#ffffff;text-decoration:none;padding:12px 22px;border-radius:10px;font-weight:bold;display:inline-block">${esc(o.linkLabel)}</a></p>` : ''}
</td></tr>
<tr><td style="padding:14px 28px;background:#f8fafc;font-size:12px;color:#64748b">${esc(o.footer)}</td></tr>
</table></td></tr></table></body></html>`
}
