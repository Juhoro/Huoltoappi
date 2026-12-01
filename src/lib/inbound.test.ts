import { describe, expect, it } from 'vitest'
import { detectTarget, emailTag, fromEmail, fromFields, fromNetlify, fromPostmark, verifyNetlifySignature } from '../../supabase/functions/_shared/inbound'

const toB64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes))
const b64url = (v: Uint8Array | string) => toB64(typeof v === 'string' ? new TextEncoder().encode(v) : v).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
const hex = (buf: ArrayBuffer) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('')
async function sign(body: string, secret: string, claims: Record<string, unknown> = {}) {
  const sha = hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(body)))
  const h = b64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }))
  const p = b64url(JSON.stringify({ iss: 'netlify', sha256: sha, ...claims }))
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`${h}.${p}`)))
  return `${h}.${p}.${b64url(sig)}`
}

const netlifyBody = {
  id: '6560f1a2b3c4d5e6f7a8b9c0',
  form_name: 'tarjouspyynto',
  site_url: 'https://sahko-oy.netlify.app',
  data: {
    nimi: 'Liisa Laine',
    puhelin: '040 555 0102',
    'Sähköposti': 'liisa@example.com',
    osoite: 'Hämeentie 50 B 12',
    kaupunki: 'Helsinki',
    viesti: 'Kolme pistorasiaa keittiöön.',
    'Kohteen tyyppi': 'Kerrostalo',
    kuva: { url: 'https://netlify.example/file.jpg', filename: 'keittio.jpg', type: 'image/jpeg', size: 1234 },
    'bot-field': '',
    ip: '1.2.3.4',
  },
}

describe('kenttien tunnistus', () => {
  it('tunnistaa suomen- ja englanninkieliset nimet', () => {
    expect(detectTarget('Puhelinnumero')).toBe('phone')
    expect(detectTarget('your_email')).toBe('email')
    expect(detectTarget('Full Name')).toBe('contact_name')
    expect(detectTarget('message')).toBe('description')
    expect(detectTarget('Kohteen tyyppi')).toBe(null)
    expect(detectTarget('lisatieto', { lisatieto: 'description' })).toBe('description')
  })

  it('muuntaa Netlify-lomakkeen pyynnöksi, lisätiedot ja liitteet talteen', () => {
    const r = fromNetlify(netlifyBody)
    expect(r).toMatchObject({
      contact_name: 'Liisa Laine',
      phone: '040 555 0102',
      email: 'liisa@example.com',
      address: 'Hämeentie 50 B 12',
      city: 'Helsinki',
      description: 'Kolme pistorasiaa keittiöön.',
      external_id: '6560f1a2b3c4d5e6f7a8b9c0',
    })
    expect(r.extra['Kohteen tyyppi']).toBe('Kerrostalo')
    expect(r.extra['Lomake']).toBe('tarjouspyynto')
    expect(r.files).toEqual([{ filename: 'keittio.jpg', contentType: 'image/jpeg', url: 'https://netlify.example/file.jpg', size: 1234 }])
    expect(r.fields).not.toContain('ip')
  })

  it('kenttien yhdistäminen ohittaa tunnistuksen ja kuvaus koostetaan, jos viestikenttää ei ole', () => {
    const r = fromFields({ yhteyshlo: 'Pekka', tyo: 'Sähkökeskuksen vaihto' }, { yhteyshlo: 'contact_name' })
    expect(r.contact_name).toBe('Pekka')
    expect(r.description).toBe('tyo: Sähkökeskuksen vaihto')
  })
})

describe('Netlifyn allekirjoitus', () => {
  const raw = JSON.stringify(netlifyBody)
  it('hyväksyy oikean allekirjoituksen', async () => {
    expect(await verifyNetlifySignature(await sign(raw, 'salainen'), raw, 'salainen')).toEqual({ ok: true })
  })
  it('hylkää väärän salaisuuden, muutetun rungon ja vanhentuneen allekirjoituksen', async () => {
    expect((await verifyNetlifySignature(await sign(raw, 'väärä'), raw, 'salainen')).ok).toBe(false)
    expect((await verifyNetlifySignature(await sign(raw, 'salainen'), raw.replace('Liisa', 'Mallory'), 'salainen')).reason).toBe('runkoa on muutettu')
    expect((await verifyNetlifySignature(await sign(raw, 'salainen', { exp: 1 }), raw, 'salainen')).reason).toBe('allekirjoitus vanhentunut')
    expect((await verifyNetlifySignature(null, raw, 'salainen')).ok).toBe(false)
  })
})

describe('sähköposti', () => {
  const postmark = {
    MessageID: 'abc-123',
    From: 'myynti@sahko-oy.fi',
    FromFull: { Email: 'myynti@sahko-oy.fi', Name: 'Sähkö Oy' },
    ToFull: [{ Email: 'pyynnot+k3x9q2m7a1@pyynnot.example.fi' }],
    OriginalRecipient: 'pyynnot+k3x9q2m7a1@pyynnot.example.fi',
    Subject: 'VS: Tarjouspyyntö keittiöremontti',
    TextBody: '---------- Forwarded message ---------\nFrom: Matti Nieminen <matti@example.com>\nSubject: Tarjouspyyntö\n\nHei, tarvitsisin tarjouksen kiireellisesti. Puh 040 777 0201',
    Headers: [{ Name: 'X-Spam-Status', Value: 'No' }],
    Attachments: [{ Name: 'pohjakuva.pdf', Content: 'JVBERi0=', ContentType: 'application/pdf', ContentLength: 5 }],
  }
  it('löytää kanavan tunnisteen osoitteesta', () => {
    const m = fromPostmark(postmark)
    expect(emailTag(m.to, 'pyynnot.example.fi')).toBe('k3x9q2m7a1')
    expect(emailTag(['joku@muu.fi'], 'pyynnot.example.fi')).toBe(null)
  })
  it('edelleenlähetetystä viestistä alkuperäinen lähettäjä, puhelin, kiire ja liite', () => {
    const r = fromEmail(fromPostmark(postmark))
    expect(r.contact_name).toBe('Matti Nieminen')
    expect(r.email).toBe('matti@example.com')
    expect(r.phone).toBe('040 777 0201')
    expect(r.urgent).toBe(false)
    expect(r.external_id).toBe('abc-123')
    expect(r.description).toContain('Aihe: VS: Tarjouspyyntö keittiöremontti')
    expect(r.files[0]).toMatchObject({ filename: 'pohjakuva.pdf', contentType: 'application/pdf' })
  })
  it('lomakeilmoituksessa vastausosoite on asiakkaan', () => {
    const r = fromEmail({ messageId: 'x', from: { email: 'formresponses@netlify.com', name: 'Netlify' }, replyTo: 'Anna <anna@example.com>', to: [], subject: 'Uusi lomake', text: 'Vesivuoto keittiössä!', attachments: [], spam: false })
    expect(r.email).toBe('anna@example.com')
    expect(r.contact_name).toBe('Anna')
    expect(r.urgent).toBe(true)
  })
})
