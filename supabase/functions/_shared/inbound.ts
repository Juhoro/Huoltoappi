// Saapuvat tarjous- ja huoltopyynnöt eri lähteistä yhteen muotoon. Puhdas TypeScript (ei Deno-
// eikä selainriippuvuuksia), testataan Vitestillä: src/lib/inbound.test.ts.

export type InboundRequest = {
  contact_name: string
  phone: string | null
  email: string | null
  address: string | null
  city: string | null
  description: string
  urgent: boolean
  extra: Record<string, string>
  external_id: string | null
  files: InboundFile[]
  fields: string[] // lähteen kenttien nimet (ei arvoja), kenttien yhdistämistä varten
}
export type InboundFile = { filename: string; contentType: string | null; url?: string; base64?: string; size?: number }
export type Target = 'contact_name' | 'phone' | 'email' | 'address' | 'city' | 'description' | 'urgent'

// Tunnistetaan yleisimmät kenttien nimet suomeksi ja englanniksi.
const ALIASES: Record<Target, string[]> = {
  contact_name: ['nimi', 'name', 'koko nimi', 'full name', 'fullname', 'yhteyshenkilö', 'contact', 'contact name', 'asiakas', 'etunimi sukunimi'],
  phone: ['puhelin', 'puhelinnumero', 'puh', 'phone', 'tel', 'telephone', 'mobile', 'gsm', 'matkapuhelin'],
  email: ['sähköposti', 'sahkoposti', 'email', 'e-mail', 'sposti', 's-posti', 'mail'],
  address: ['osoite', 'katuosoite', 'address', 'street', 'street address', 'kohteen osoite', 'kohde'],
  city: ['kaupunki', 'paikkakunta', 'postitoimipaikka', 'kunta', 'city', 'town'],
  description: ['viesti', 'kuvaus', 'message', 'description', 'lisätiedot', 'tiedot', 'työn kuvaus', 'tarjouspyyntö', 'pyyntö', 'details', 'comments', 'kommentti'],
  urgent: ['kiire', 'kiireellinen', 'urgent', 'hätä'],
}
// Lomakepalvelujen tekniset kentät, joita ei tallenneta pyyntöön.
const IGNORE = new Set(['id', 'submission_id', 'form-name', 'bot-field', 'g-recaptcha-response', 'ip', 'user_agent', 'referrer', 'honeypot', 'website', '_gotcha', 'submit'])

const norm = (k: string) => k.toLowerCase().replace(/[_\-.]+/g, ' ').replace(/\s+/g, ' ').trim()

export function detectTarget(key: string, fieldMap: Record<string, string> = {}): Target | null {
  if (fieldMap[key]) return (fieldMap[key] as Target) ?? null
  const k = norm(key)
  for (const [t, names] of Object.entries(ALIASES) as [Target, string[]][]) if (names.includes(k)) return t
  // Osittainen osuma: "Asiakkaan puhelinnumero", "Your email"
  for (const [t, names] of Object.entries(ALIASES) as [Target, string[]][]) if (names.some((n) => n.length > 3 && k.includes(n))) return t
  return null
}

const truthy = (v: string) => /^(true|1|kyllä|kylla|yes|on|x)$/i.test(v.trim())
const clip = (v: string, n: number) => v.trim().slice(0, n)

/** Lomakkeen kentät (mikä tahansa sivusto tai Netlify `data`) -> pyyntö. */
export function fromFields(data: Record<string, unknown>, fieldMap: Record<string, string> = {}, externalId: string | null = null): InboundRequest {
  const r: InboundRequest = { contact_name: '', phone: null, email: null, address: null, city: null, description: '', urgent: false, extra: {}, external_id: externalId, files: [], fields: [] }
  const descParts: string[] = []
  for (const [key, raw] of Object.entries(data ?? {})) {
    if (IGNORE.has(key.toLowerCase())) continue
    r.fields.push(key)
    // Tiedostokenttä (Netlify: {url, filename, type, size} tai pelkkä URL)
    if (raw && typeof raw === 'object' && 'url' in (raw as object)) {
      const f = raw as { url: string; filename?: string; type?: string; size?: number }
      r.files.push({ filename: f.filename ?? 'liite', contentType: f.type ?? null, url: f.url, size: f.size })
      continue
    }
    const value = Array.isArray(raw) ? raw.join(', ') : raw == null ? '' : String(raw)
    if (!value.trim()) continue
    const t = detectTarget(key, fieldMap)
    if (t === 'urgent') r.urgent = truthy(value) || r.urgent
    else if (t === 'description') descParts.push(value.trim())
    else if (t && !r[t]) (r as Record<string, unknown>)[t] = clip(value, t === 'contact_name' ? 120 : 200)
    else r.extra[key] = clip(value, 1000)
  }
  r.description = clip(descParts.join('\n\n'), 4000)
  if (r.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(r.email)) {
    r.extra['Sähköposti (tarkista)'] = r.email
    r.email = null
  }
  return finalize(r)
}

function finalize(r: InboundRequest): InboundRequest {
  if (!r.contact_name) r.contact_name = r.email ?? r.phone ?? 'Tuntematon lähettäjä'
  if (!r.description) {
    // Ei kuvauskenttää: lisätiedot kuvaukseksi, jotta pyyntö on luettavissa.
    r.description = Object.entries(r.extra).map(([k, v]) => `${k}: ${v}`).join('\n') || '(ei viestiä)'
  }
  return r
}

/** Netlify Forms -webhookin runko: { id, form_name, data: {...}, ... } */
export function fromNetlify(body: Record<string, unknown>, fieldMap: Record<string, string> = {}): InboundRequest {
  const data = (body.data ?? {}) as Record<string, unknown>
  const r = fromFields(data, fieldMap, typeof body.id === 'string' ? body.id : null)
  if (typeof body.form_name === 'string') r.extra['Lomake'] = body.form_name
  if (typeof body.site_url === 'string') r.extra['Sivusto'] = body.site_url
  return r
}

// ---------------------------------------------------------------------------
// Netlifyn allekirjoitus: X-Webhook-Signature = JWS (HS256), väitteet { iss: 'netlify', sha256: <rungon tiiviste> }
// ---------------------------------------------------------------------------
const b64urlToBytes = (s: string) => {
  const b = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (s.length % 4)) % 4))
  return Uint8Array.from(b, (c) => c.charCodeAt(0))
}
const hex = (buf: ArrayBuffer) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('')

export async function verifyNetlifySignature(jws: string | null, rawBody: string, secret: string, now = Date.now()): Promise<{ ok: boolean; reason?: string }> {
  if (!jws) return { ok: false, reason: 'allekirjoitus puuttuu' }
  const parts = jws.split('.')
  if (parts.length !== 3) return { ok: false, reason: 'virheellinen allekirjoitus' }
  const [h, p, sig] = parts
  let header: { alg?: string }
  let claims: { iss?: string; sha256?: string; exp?: number }
  try {
    header = JSON.parse(new TextDecoder().decode(b64urlToBytes(h)))
    claims = JSON.parse(new TextDecoder().decode(b64urlToBytes(p)))
  } catch {
    return { ok: false, reason: 'virheellinen allekirjoitus' }
  }
  if (header.alg !== 'HS256') return { ok: false, reason: 'väärä algoritmi' }
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify'])
  const valid = await crypto.subtle.verify('HMAC', key, b64urlToBytes(sig), new TextEncoder().encode(`${h}.${p}`))
  if (!valid) return { ok: false, reason: 'allekirjoitus ei täsmää' }
  if (claims.iss !== 'netlify') return { ok: false, reason: 'väärä lähettäjä' }
  if (claims.exp && claims.exp * 1000 < now) return { ok: false, reason: 'allekirjoitus vanhentunut' }
  const bodyHash = hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(rawBody)))
  if (claims.sha256 && claims.sha256 !== bodyHash) return { ok: false, reason: 'runkoa on muutettu' }
  return { ok: true }
}

// ---------------------------------------------------------------------------
// Sähköposti: vastaanottopalvelujen muodot yhdeksi viestiksi
// ---------------------------------------------------------------------------
export type InboundEmail = {
  messageId: string | null
  from: { email: string; name: string | null }
  replyTo: string | null
  to: string[]
  subject: string
  text: string
  attachments: InboundFile[]
  spam: boolean
}

const addr = (s: string) => {
  const m = /^\s*"?([^"<]*?)"?\s*<([^>]+)>\s*$/.exec(s)
  return m ? { name: m[1].trim() || null, email: m[2].trim().toLowerCase() } : { name: null, email: s.trim().toLowerCase() }
}
const htmlToText = (h: string) =>
  h
    .replace(/<(br|\/p|\/div|\/li)\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\n{3,}/g, '\n\n')
    .trim()

export function fromPostmark(b: Record<string, unknown>): InboundEmail {
  const headers = (b.Headers ?? []) as { Name: string; Value: string }[]
  const header = (n: string) => headers.find((x) => x.Name.toLowerCase() === n.toLowerCase())?.Value ?? null
  const fromFull = (b.FromFull ?? {}) as { Email?: string; Name?: string }
  return {
    messageId: (b.MessageID as string) ?? header('Message-ID'),
    from: { email: String(fromFull.Email ?? b.From ?? '').toLowerCase(), name: fromFull.Name || (b.FromName as string) || null },
    replyTo: (b.ReplyTo as string) || null,
    to: [...((b.ToFull ?? []) as { Email: string }[]).map((t) => t.Email.toLowerCase()), String(b.OriginalRecipient ?? '').toLowerCase()].filter(Boolean),
    subject: String(b.Subject ?? ''),
    text: String(b.TextBody || htmlToText(String(b.HtmlBody ?? ''))),
    attachments: ((b.Attachments ?? []) as { Name: string; Content: string; ContentType: string; ContentLength: number }[]).map((a) => ({
      filename: a.Name,
      contentType: a.ContentType,
      base64: a.Content,
      size: a.ContentLength,
    })),
    spam: /^yes/i.test(header('X-Spam-Status') ?? ''),
  }
}

/** Mailgun (Routes → forward, lomakekentät). Liitteet tulevat erillisinä tiedostoina. */
export function fromMailgun(f: Record<string, string>): InboundEmail {
  return {
    messageId: f['Message-Id'] ?? f['message-id'] ?? null,
    from: addr(f.from ?? f.sender ?? ''),
    replyTo: f['Reply-To'] ?? null,
    to: [f.recipient ?? ''].flatMap((x) => x.split(',')).map((x) => addr(x).email).filter(Boolean),
    subject: f.subject ?? '',
    text: f['body-plain'] || htmlToText(f['body-html'] ?? ''),
    attachments: [],
    spam: /^yes/i.test(f['X-Mailgun-Sflag'] ?? ''),
  }
}

/** Cloudflare Email Worker (README:n esimerkkikoodi postaa tämän muodon). */
export function fromCloudflare(b: Record<string, unknown>): InboundEmail {
  return {
    messageId: (b.messageId as string) ?? null,
    from: addr(String(b.from ?? '')),
    replyTo: (b.replyTo as string) ?? null,
    to: [String(b.to ?? '').toLowerCase()],
    subject: String(b.subject ?? ''),
    text: String(b.text || htmlToText(String(b.html ?? ''))),
    attachments: ((b.attachments ?? []) as { filename: string; contentType: string; content: string }[]).map((a) => ({ filename: a.filename, contentType: a.contentType, base64: a.content })),
    spam: false,
  }
}

/** Vastaanotto-osoitteen tunniste: pyynnot+<tag>@domain tai <tag>@domain. */
export function emailTag(to: string[], domain: string): string | null {
  for (const a of to) {
    const [local, d] = a.toLowerCase().split('@')
    if (!d || d !== domain.toLowerCase()) continue
    const tag = local.includes('+') ? local.split('+').pop()! : local
    if (/^[a-z0-9]{10,24}$/.test(tag)) return tag
  }
  return null
}

/**
 * Sähköposti -> pyyntö. Edelleenlähetetyssä viestissä alkuperäinen lähettäjä haetaan viestin
 * "Lähettäjä:/From:"-otsakkeesta; muuten Reply-To (lomakeilmoitukset) tai From.
 */
export function fromEmail(m: InboundEmail, forwarderDomains: string[] = []): InboundRequest {
  const fwd = /(?:^|\n)\s*(?:From|Lähettäjä|Från)\s*:\s*(.+)/i.exec(m.text)
  const fwdMarker = /(forwarded message|välitetty viesti|edelleenlähetetty|alkuperäinen viesti|original message|-----\s*$)/i.test(m.text)
  let sender = m.replyTo ? addr(m.replyTo) : m.from
  if (fwd && (fwdMarker || forwarderDomains.includes(m.from.email.split('@')[1] ?? ''))) sender = addr(fwd[1])
  const phone = /(?:\+358|\b0)[\d\s-]{6,14}\d/.exec(m.text)?.[0]?.replace(/\s+/g, ' ').trim() ?? null
  const text = m.text.replace(/\r/g, '').trim()
  return finalize({
    contact_name: sender.name ?? '',
    phone,
    email: sender.email || null,
    address: null,
    city: null,
    description: clip([m.subject && `Aihe: ${m.subject}`, text].filter(Boolean).join('\n\n'), 4000),
    urgent: /\b(kiire|kiireellinen|urgent|vesivuoto|sähkötön|hätä)\b/i.test(`${m.subject} ${text}`),
    extra: {},
    external_id: m.messageId,
    files: m.attachments,
    fields: [],
  })
}
