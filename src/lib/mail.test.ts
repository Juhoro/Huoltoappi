import { describe, expect, it } from 'vitest'
import { brandedHtml, buildMime, classifyError, fillTemplate, gmailPayload, graphPayload, isEmail, messageIdFor, type MailMessage } from '../../supabase/functions/_shared/mail'

const msg: MailMessage = {
  from: { name: 'Sähkö Oy', email: 'tarjoukset@sahko.fi' },
  replyTo: 'myynti@sahko.fi',
  to: ['asiakas@example.com'],
  cc: ['kopio@example.com'],
  bcc: ['arkisto@sahko.fi'],
  subject: 'Tarjous: Keittiön sähkötyöt',
  text: 'Hei,\n\nliitteenä tarjous.',
  html: '<p>Hei</p>',
  attachments: [{ filename: 'tarjous-v1.pdf', contentType: 'application/pdf', content: new TextEncoder().encode('%PDF-1.4 testi') }],
  messageId: messageIdFor('7f1c0f3e-1111-4222-8333-944455556666', 'tarjoukset@sahko.fi'),
  date: new Date('2026-11-20T08:00:00Z'),
}

describe('sähköpostiviesti', () => {
  it('muodostaa MIME-viestin: lähettäjä, Reply-To, Message-ID ja PDF-liite, ei Bcc-otsaketta', () => {
    const mime = buildMime(msg)
    expect(mime).toContain('From: =?UTF-8?B?')
    expect(mime).toContain('<tarjoukset@sahko.fi>')
    expect(mime).toContain('Reply-To: myynti@sahko.fi')
    expect(mime).toContain('Message-ID: <7f1c0f3e-1111-4222-8333-944455556666@sahko.fi>')
    expect(mime).toContain('Cc: kopio@example.com')
    expect(mime).not.toContain('Bcc:')
    expect(mime).toContain('Content-Type: application/pdf; name="tarjous-v1.pdf"')
    expect(mime).toContain(btoa('%PDF-1.4 testi'))
    expect(mime.split('\r\n').every((l) => l.length <= 998)).toBe(true)
  })

  it('sama idempotency-avain antaa saman Message-ID:n', () => {
    expect(messageIdFor('abc', 'x@y.fi')).toBe(messageIdFor('abc', 'x@y.fi'))
  })

  it('muodostaa Graph-rungon liitteineen ja tallentaa Lähetetyt-kansioon', () => {
    const g = graphPayload(msg)
    expect(g.saveToSentItems).toBe(true)
    expect(g.message.replyTo).toEqual([{ emailAddress: { address: 'myynti@sahko.fi' } }])
    expect(g.message.bccRecipients).toEqual([{ emailAddress: { address: 'arkisto@sahko.fi' } }])
    expect(g.message.attachments[0]).toMatchObject({ '@odata.type': '#microsoft.graph.fileAttachment', name: 'tarjous-v1.pdf' })
  })

  it('muodostaa Gmail-rungon base64url-muodossa', () => {
    const { raw } = gmailPayload(msg)
    expect(raw).toMatch(/^[A-Za-z0-9_-]+$/)
    const decoded = new TextDecoder().decode(Uint8Array.from(atob(raw.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0)))
    expect(decoded.startsWith('Bcc: arkisto@sahko.fi')).toBe(true)
  })

  it('täyttää paikkamerkit ja jättää tuntemattomat ennalleen', () => {
    expect(fillTemplate('Hei {asiakas}, tarjous {tarjous} {muu}', { asiakas: 'Liisa', tarjous: 'Keittiö' })).toBe('Hei Liisa, tarjous Keittiö {muu}')
  })

  it('luokittelee virheet ymmärrettäviksi', () => {
    expect(classifyError('microsoft', 400, 'invalid_grant: AADSTS700082 refresh token expired')).toBe('auth_expired')
    expect(classifyError('google', 429, 'Too many')).toBe('rate_limited')
    expect(classifyError('smtp', null, '535 5.7.8 Authentication failed')).toBe('auth_failed')
    expect(classifyError('smtp', null, 'connect ECONNREFUSED 127.0.0.1:2525')).toBe('network')
    expect(classifyError('smtp', null, '550 5.1.1 User unknown')).toBe('recipient_rejected')
  })

  it('suojaa HTML:n ja tarkistaa osoitteet', () => {
    const html = brandedHtml({ text: '<script>x</script>', brandColor: '#0e7490', logoUrl: null, orgName: 'A & B', footer: 'f', linkUrl: 'https://x.fi/t/a', linkLabel: 'Avaa' })
    expect(html).not.toContain('<script>')
    expect(html).toContain('A &amp; B')
    expect(isEmail('liisa@example.com')).toBe(true)
    expect(isEmail('liisa@example')).toBe(false)
  })
})
