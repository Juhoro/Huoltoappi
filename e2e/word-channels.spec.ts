// Pyyntökanavat (verkkosivu, Netlify Forms, sähköposti) ja oma Word-tarjouspohja.
// Vaatii: npx supabase db reset + npm run dev + functions serve + npm run gotenberg.
import { expect, test, type Page } from '@playwright/test'

test.describe.configure({ timeout: 300_000 })
import { createHmac, createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import PizZip from 'pizzip'

const API = 'http://127.0.0.1:44321/functions/v1'
const TARJOUS_OY = '33333333-3333-3333-3333-333333333333'
const ANON = /VITE_SUPABASE_ANON_KEY=(.+)/.exec(readFileSync('.env.local', 'utf8'))![1].trim()
const env = (k: string) => process.env[`E2E_${k}`] ?? ''

async function login(page: Page, email: string) {
  await page.goto('/kirjaudu')
  await page.getByLabel('Sähköposti').fill(email)
  await page.getByLabel('Salasana').fill('huolto123')
  await page.getByRole('button', { name: 'Kirjaudu', exact: true }).click()
  await page.waitForURL(/\/(hallinta|asentaja|yllapito)/)
}

/** Luo kanavan käyttöliittymästä ja palauttaa kertaalleen näytetyt tiedot. */
async function createChannel(page: Page, kind: string, name: string) {
  await page.goto('/hallinta/asetukset?osio=kanavat')
  await page.getByRole('button', { name: 'Lisää kanava' }).first().click()
  const modal = page.getByRole('dialog')
  await modal.locator('label', { hasText: kind }).first().click()
  await modal.getByRole('textbox', { name: 'Nimi' }).fill(name)
  await modal.getByRole('button', { name: 'Luo kanava' }).click()
  const reveal = page.getByRole('dialog', { name: `Kanava luotu: ${name}` })
  await expect(reveal).toBeVisible({ timeout: 120_000 })
  const value = async (label: string) => ((await reveal.getByRole('textbox', { name: label }).count()) ? reveal.getByRole('textbox', { name: label }).inputValue() : '')
  const out = { url: (await value('Vastaanotto-osoite (URL)')) || (await value('URL to notify')), secret: await value('JWS secret token'), address: await value('Vastaanotto-osoite') }
  await reveal.getByRole('button', { name: 'Valmis' }).click()
  return out
}

async function expectRequest(page: Page, text: string) {
  await page.goto('/hallinta/pyynnot')
  await expect(page.getByText(text).first()).toBeVisible({ timeout: 30_000 })
}

const b64url = (s: string | Buffer) => Buffer.from(s).toString('base64url')
function netlifySignature(body: string, secret: string) {
  const h = b64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }))
  const p = b64url(JSON.stringify({ iss: 'netlify', sha256: createHash('sha256').update(body).digest('hex') }))
  return `${h}.${p}.${createHmac('sha256', secret).update(`${h}.${p}`).digest('base64url')}`
}

test('verkkosivun lomake: avaimella pyyntö listaan, toisto ei tuplaa, väärä avain 401', async ({ page }) => {
  await login(page, 'johtaja@demo.fi')
  const name = `E2E Webhook ${Date.now()}`
  const { url } = await createChannel(page, 'Verkkosivun lomake', 'E2E sivusto')
  expect(url).toContain('/inbound-request?c=')
  const payload = JSON.stringify({ id: name, nimi: name, puhelin: '040 123 4567', viesti: 'Sähkökeskuksen uusiminen', budjetti: '5000' })
  const post = (u: string) => fetch(u, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: payload })
  const first = await post(url)
  expect(first.status).toBe(200)
  expect((await (await post(url)).json()).duplicate).toBe(true)
  expect((await post(url.replace(/t=[^&]+/, 't=vaara-avain'))).status).toBe(401)
  await expectRequest(page, name)
  await page.getByText(name).first().click()
  await expect(page.getByText('budjetti')).toBeVisible()
})

test('Netlify Forms: oikea allekirjoitus hyväksytään, väärä hylätään', async ({ page }) => {
  await login(page, 'johtaja@demo.fi')
  const name = `E2E Netlify ${Date.now()}`
  const { url, secret } = await createChannel(page, 'Netlify Forms', 'E2E Netlify')
  expect(secret.length).toBeGreaterThan(20)
  const body = JSON.stringify({ id: `nf-${Date.now()}`, form_name: 'tarjouspyynto', data: { name, phone: '050 765 4321', message: 'Lämpöpumpun asennus', 'bot-field': '' } })
  const send = (sig: string) => fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Webhook-Signature': sig }, body })
  expect((await send(netlifySignature(body, 'vaara-salaisuus-12345'))).status).toBe(401)
  expect((await send(netlifySignature(body, secret))).status).toBe(200)
  expect((await (await send(netlifySignature(body, secret))).json()).duplicate).toBe(true)
  await expectRequest(page, name)
})

test('sähköposti: edelleenlähetetty viesti liitteineen pyynnöksi', async ({ page }) => {
  await login(page, 'johtaja@demo.fi')
  const { address } = await createChannel(page, 'Sähköposti', 'E2E posti')
  expect(address).toMatch(/^pyynnot\+.+@/)
  const subject = `E2E sähköpostipyyntö ${Date.now()}`
  const mail = {
    MessageID: `<${Date.now()}@e2e.test>`,
    From: 'tarjoukset@yritys.fi',
    FromFull: { Email: 'tarjoukset@yritys.fi', Name: 'Yrityksen posti' },
    To: address,
    ToFull: [{ Email: address }],
    OriginalRecipient: address,
    Subject: `VS: ${subject}`,
    TextBody: `---------- Forwarded message ---------\nFrom: Liisa Asiakas <liisa@example.com>\nSubject: ${subject}\n\nHei, tarvitsisimme tarjouksen saunan sähköistyksestä. Puh 040 555 1234.`,
    Headers: [],
    Attachments: [{ Name: 'pohjakuva.txt', ContentType: 'text/plain', Content: Buffer.from('pohjakuva').toString('base64'), ContentLength: 9 }],
  }
  const url = `${API}/inbound-request?provider=postmark&k=${encodeURIComponent(env('INBOUND_WEBHOOK_TOKEN'))}`
  const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(mail) })
  expect(r.status).toBe(200)
  expect((await fetch(url.replace(/k=[^&]+/, 'k=vaara'), { method: 'POST', body: '{}' })).status).toBe(401)
  await expectRequest(page, 'Liisa Asiakas')
  await page.getByText('Liisa Asiakas').first().click()
  await expect(page.getByText('pohjakuva.txt')).toBeVisible()
})

test('Word-pohja: tarkistus, esikatselu, käyttöönotto, tarjouksen PDF ja paluu oletukseen', async ({ page }) => {
  // Lisäosa: Tarjous Oy (Perus) saa Word-pohjan ylläpidon lisäosana. Oma yritys, jotta rinnakkaiset testit eivät häiriinny.
  const auth = await fetch('http://127.0.0.1:44321/auth/v1/token?grant_type=password', {
    method: 'POST',
    headers: { apikey: ANON, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'yllapito@demo.fi', password: 'huolto123' }),
  }).then((r) => r.json())
  const grant = async (value: boolean | null) => {
    const r = await fetch('http://127.0.0.1:44321/rest/v1/rpc/set_feature_override', {
      method: 'POST',
      headers: { apikey: ANON, Authorization: `Bearer ${auth.access_token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ p_org: TARJOUS_OY, p_feature: 'word_template', p_value: value }),
    })
    expect(r.status, await r.text()).toBeLessThan(300)
  }
  await grant(true)
  try {
    await login(page, 'tarjous@demo.fi')
    await page.goto('/hallinta/asetukset?osio=pohja')
    const sample = readFileSync('public/tarjouspohja-esimerkki.docx')
    const variant = (fn: (xml: string) => string) => {
      const zip = new PizZip(sample)
      zip.file('word/document.xml', fn(zip.file('word/document.xml')!.asText()))
      return zip.generate({ type: 'nodebuffer' })
    }
    const run = Date.now()
    await page.getByRole('button', { name: /Mukautettu pohja/ }).click()
    const input = page.getByLabel('Word-pohja')
    const mime = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'

    // Rakennevirhe: sulkematon silmukka -> ei tallenneta
    await input.setInputFiles({ name: 'rikki.docx', mimeType: mime, buffer: variant((x) => x.replace('{/rivit}', '')) })
    await expect(page.getByText(/Pohjassa on virheitä/)).toBeVisible()
    // Kirjoitusvirhe -> ehdotus, tallennetaan huomautuksin
    await input.setInputFiles({ name: `Kirjoitusvirhe ${run}.docx`, mimeType: mime, buffer: variant((x) => x.replace('{asiakas}', '{asiakkas}')) })
    await expect(page.getByText('Tarkoititko {asiakas}?')).toBeVisible()
    await expect(page.locator('li', { hasText: `Kirjoitusvirhe ${run}` })).toBeVisible({ timeout: 90_000 })
    // Oikea pohja
    await input.setInputFiles({ name: `Yrityksen pohja ${run}.docx`, mimeType: mime, buffer: sample })
    await expect(page.getByText(/Pohja tarkistettu/)).toBeVisible()
    const row = page.locator('li', { hasText: `Yrityksen pohja ${run}` })
    await expect(row).toBeVisible({ timeout: 90_000 })

    // Esikatselu avautuu uuteen ikkunaan heti klikkauksesta; PDF:n allekirjoitettu osoite asetetaan siihen, kun se on valmis.
    const [popup] = await Promise.all([page.context().waitForEvent('page'), row.getByRole('button', { name: 'Esikatsele' }).click()])
    const pdfReq = await popup.waitForRequest(/\/storage\/v1\/object\/sign\/templates\/.*\/preview\//, { timeout: 120_000 })
    const pdf = await (await fetch(pdfReq.url())).arrayBuffer()
    expect(Buffer.from(pdf).subarray(0, 5).toString()).toBe('%PDF-')
    await popup.close()

    await row.getByRole('button', { name: 'Ota käyttöön' }).click()
    await expect(row.getByText('Käytössä')).toBeVisible({ timeout: 60_000 })

    // Uusi tarjous lähetetään -> dokumentti tehdään Word-pohjalla
    const result = await page.evaluate(async (org) => {
      const { supabase } = await import('/src/lib/supabase.ts')
      const { ensureQuoteDocument } = await import('/src/documents/documents.ts')
      const { data: o } = await supabase.from('organizations').select('*').eq('id', org).single()
      const { data: q, error } = await supabase
        .from('quotes')
        .insert({ organization_id: org, customer_id: 'cccccccc-3333-0000-0000-000000000001', title: 'E2E Word-tarjous', address: 'Testitie 1', city: 'Helsinki' })
        .select('id')
        .single()
      if (error) throw new Error(error.message)
      const ins = await supabase.from('quote_lines').insert({ organization_id: org, quote_id: q.id, kind: 'labor', description: 'Asennustyö', qty: 4, unit: 'h', unit_price: 60, sort: 1 })
      if (ins.error) throw new Error(ins.error.message)
      const { data: rev, error: sErr } = await supabase.rpc('send_quote', { p_quote_id: q.id })
      if (sErr) throw new Error(sErr.message)
      const doc = await ensureQuoteDocument(o!, q.id, rev as number)
      const { data: d } = await supabase.from('documents').select('template_id').eq('id', doc.id).single()
      const { data: url } = await supabase.functions.invoke('document-url', { body: { documentId: doc.id } })
      return { templateId: d?.template_id, url: (url as { url: string }).url }
    }, TARJOUS_OY)
    expect(result.templateId).toBeTruthy()
    expect(Buffer.from(await (await fetch(result.url)).arrayBuffer()).subarray(0, 5).toString()).toBe('%PDF-')

    page.once('dialog', (d) => void d.accept())
    await page.getByRole('button', { name: 'Käytä valmista pohjaa' }).click()
    await expect(page.getByText('Käytössä valmis pohja.')).toBeVisible({ timeout: 60_000 })
  } finally {
    await grant(null)
  }
})

test('ensiasennus: suljettu, kun yritys on jo olemassa', async () => {
  const status = await (await fetch(`${API}/setup`, { method: 'POST', headers: { apikey: ANON, Authorization: `Bearer ${ANON}`, 'Content-Type': 'application/json' }, body: '{}' })).json()
  expect(status.required).toBe(false)
  const run = await fetch(`${API}/setup`, { method: 'POST', headers: { apikey: ANON, Authorization: `Bearer ${ANON}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'run', token: env('SETUP_TOKEN') }) })
  expect(run.status).toBe(409)
})
