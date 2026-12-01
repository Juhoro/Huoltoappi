// Brändäys, lähetys yrityksen sähköpostista (SMTP -> paikallinen Mailpit), idempotenssi,
// asiakkaan hyväksyntä linkillä (atominen, versiosidonnainen) ja alidomainin kirjautumissivu.
// Vaatii: npx supabase db reset + npm run dev + functions serve.
import { expect, test, type Page } from '@playwright/test'
import { readFileSync } from 'node:fs'
import path from 'node:path'

const MAILPIT = 'http://127.0.0.1:44324/api/v1'
const API = 'http://127.0.0.1:44321/functions/v1'
const ICON = path.join(process.cwd(), 'public', 'icon-192.png')

async function login(page: Page, email: string, base = '') {
  await page.goto(`${base}/kirjaudu`)
  await page.getByLabel('Sähköposti').fill(email)
  await page.getByLabel('Salasana').fill('huolto123')
  await page.getByRole('button', { name: 'Kirjaudu', exact: true }).click()
  await page.waitForURL(/\/(hallinta|asentaja)/)
}

async function mails(): Promise<{ ID: string; Subject: string; From: { Name: string; Address: string }; To: { Address: string }[]; Attachments: number }[]> {
  return (await get(`${MAILPIT}/messages`)).messages ?? []
}
/** Mailpitin rajapinta katkaisee välillä keep-alive-yhteyden: yritetään uudelleen. */
async function get(url: string) {
  for (let i = 0; ; i++) {
    try {
      return await (await fetch(url, { headers: { Connection: 'close' } })).json()
    } catch (e) {
      if (i >= 4) throw e
      await new Promise((r) => setTimeout(r, 500))
    }
  }
}
const mailDetail = (id: string) => get(`${MAILPIT}/message/${id}`)

/** Käyttäjän access token selaimen istunnosta (suoria API-kutsuja varten). */
async function token(page: Page) {
  return page.evaluate(() => {
    const k = Object.keys(localStorage).find((x) => /^sb-.*-auth-token$/.test(x))!
    return JSON.parse(localStorage.getItem(k)!).access_token as string
  })
}
// Julkinen anon-avain (ei palvelinavain) REST-kutsuja varten.
const ANON = /VITE_SUPABASE_ANON_KEY=(.+)/.exec(readFileSync('.env.local', 'utf8'))?.[1]?.trim() ?? ''

test.describe.configure({ mode: 'serial' })
test.setTimeout(180_000)

test.beforeAll(async () => {
  test.setTimeout(180_000)
  await fetch(`${MAILPIT}/messages`, { method: 'DELETE' }).catch(() => undefined)
  // Funktiot käynnistyvät kylminä (db reset käynnistää ajoympäristön uudelleen): odotetaan, että ne vastaavat.
  for (const fn of ['public-branding', 'branding-upload', 'mail-connect', 'store-document', 'send-document', 'public-quote', 'document-url']) {
    for (let i = 0; i < 60; i++) {
      const r = await fetch(`${API}/${fn}`, { method: 'OPTIONS' }).catch(() => null)
      if (r && r.status < 500) break
      await new Promise((res) => setTimeout(res, 1000))
    }
  }
})

test('pääkäyttäjä asettaa logon, värin ja SMTP-yhteyden', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 })
  await login(page, 'johtaja@demo.fi')
  await page.goto('/hallinta/asetukset?osio=ilme')
  await page.getByLabel('Logo').setInputFiles(ICON)
  await expect(page.getByRole('img', { name: 'Logo' })).toBeVisible({ timeout: 45_000 })
  await page.getByLabel('Värikoodi').fill('#ffe600')
  await expect(page.getByText('Väri on liian vaalea luettavaksi')).toBeVisible()
  await page.getByLabel('Värikoodi').fill('#7c3aed')
  await page.getByRole('button', { name: 'Tallenna' }).click()
  await expect(page.getByText('✓ Tallennettu')).toBeVisible({ timeout: 20_000 })
  await expect.poll(() => page.evaluate(() => document.documentElement.style.getPropertyValue('--brand'))).toBe('#7c3aed')

  // SMTP ensin väärällä portilla -> selkeä virhe, korjaus -> testiviesti menee perille
  await page.goto('/hallinta/asetukset?osio=sahkoposti')
  await page.getByRole('button', { name: /Muu palvelu/ }).click()
  await page.getByLabel('Lähettäjän osoite').fill('tarjoukset@demosahko.example')
  await page.getByLabel('Palvelin').fill('supabase_inbucket_huoltoputki')
  await page.getByText('SSL/TLS').click()
  await page.getByLabel('Portti').fill('2599')
  await page.getByRole('button', { name: 'Tallenna' }).click()
  await page.getByRole('button', { name: 'Lähetä testiviesti' }).click()
  await expect(page.getByText(/Sähköpostipalvelimeen ei saatu yhteyttä/).first()).toBeVisible({ timeout: 30_000 })
  await page.getByRole('button', { name: 'Muokkaa' }).click()
  await page.getByLabel('Portti').fill('1025')
  await page.getByRole('button', { name: 'Tallenna' }).click()
  await page.getByRole('button', { name: 'Lähetä testiviesti' }).click()
  await expect(page.getByText(/Testiviesti lähetetty/)).toBeVisible({ timeout: 30_000 })
  await expect(page.getByText('Toiminnassa')).toBeVisible()
  await expect.poll(async () => (await mails()).filter((m) => m.Subject.startsWith('Testiviesti')).length).toBe(1)
})

let linkV1 = ''

test('tarjous lähtee yrityksen sähköpostista PDF:n ja linkin kanssa, toisto ei tuplaa', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 })
  await login(page, 'johtaja@demo.fi')
  await page.goto('/hallinta/tarjoukset/ffffffff-0000-0000-0000-000000000002')
  await page.getByRole('button', { name: 'Lähetä asiakkaalle…' }).click()
  const dlg = page.getByRole('dialog')
  await expect(dlg.getByText(/Lähettäjä: Demo Sähkö & LVI Oy <tarjoukset@demosahko.example>/)).toBeVisible()
  await dlg.getByLabel('Vastaanottaja').fill('matti@example.com')
  await dlg.getByRole('button', { name: 'Lähetä', exact: true }).click()
  await expect(dlg.getByText(/Lähetetty osoitteeseen matti@example.com/)).toBeVisible({ timeout: 60_000 })
  await dlg.getByRole('button', { name: 'Valmis' }).click()
  await expect(page.getByText(/Lähetetty · versio 1/)).toBeVisible()

  const list = (await mails()).filter((m) => m.Subject === 'Tarjous: Kylpyhuoneen putkityöt')
  expect(list).toHaveLength(1)
  const m = await mailDetail(list[0].ID)
  expect(m.From).toEqual({ Name: 'Demo Sähkö & LVI Oy', Address: 'tarjoukset@demosahko.example' })
  expect(m.ReplyTo[0].Address).toBe('tarjoukset@demosahko.example')
  expect(m.Attachments[0].FileName).toBe('Tarjous-1.pdf')
  expect(m.Attachments[0].ContentType).toBe('application/pdf')
  linkV1 = /\/tarjous\/([A-Za-z0-9_-]{43})/.exec(m.Text)![0]

  // Sama idempotency-avain kahdesti suoraan rajapintaan -> yksi viesti.
  const jwt = await token(page)
  const docRes = await fetch(`http://127.0.0.1:44321/rest/v1/documents?entity=eq.quote&entity_id=eq.ffffffff-0000-0000-0000-000000000002&select=id`, {
    headers: { Authorization: `Bearer ${jwt}`, apikey: ANON },
  })
  const [doc] = await docRes.json()
  const payload = (key: string, subject: string) =>
    JSON.stringify({ idempotencyKey: key, entity: 'quote', entityId: 'ffffffff-0000-0000-0000-000000000002', revision: 1, documentId: doc.id, method: 'mail', delivery: 'pdf', to: ['matti@example.com'], cc: [], subject, message: 'x' })
  const send = (body: string) =>
    fetch(`${API}/send-document`, { method: 'POST', headers: { Authorization: `Bearer ${jwt}`, 'Content-Type': 'application/json' }, body }).then((r) => r.json().catch(() => ({ status: `http ${r.status}` })))
  const count = async (subject: string) => (await mails()).filter((x) => x.Subject === subject).length

  // 1) Sama avain uudelleen (esim. tuplaklikkaus, uudelleenyritys) -> ei toista viestiä.
  const key = crypto.randomUUID()
  expect((await send(payload(key, 'Idempotenssitesti'))).status).toBe('sent')
  const repeats = await Promise.all([send(payload(key, 'Idempotenssitesti')), send(payload(key, 'Idempotenssitesti'))])
  expect(repeats.map((r) => r.status)).toEqual(['sent', 'sent'])
  await expect.poll(() => count('Idempotenssitesti')).toBe(1)

  // 2) Samanaikaiset pyynnöt uudella avaimella: vain yksi pääsee lähettämään (enintään yksi viesti).
  const key2 = crypto.randomUUID()
  const race = await Promise.all([1, 2, 3].map(() => send(payload(key2, 'Rinnakkaistesti'))))
  expect(race.filter((r) => r.status === 'sent').length).toBeLessThanOrEqual(1)
  await new Promise((r) => setTimeout(r, 3000))
  expect(await count('Rinnakkaistesti')).toBeLessThanOrEqual(1)
})

test('asiakas avaa linkin, hyväksyy kerran – rinnakkainen ja toistettu vastaus ei muuta mitään', async ({ browser, page }) => {
  const ctx = await browser.newContext()
  const customer = await ctx.newPage()
  await customer.goto(linkV1)
  await expect(customer.getByRole('heading', { name: 'Kylpyhuoneen putkityöt' })).toBeVisible({ timeout: 20_000 })
  await expect(customer.getByRole('img', { name: 'Demo Sähkö & LVI Oy' })).toBeVisible()
  await customer.getByRole('button', { name: 'Hyväksy tarjous' }).click()
  await customer.getByLabel('Nimesi').fill('Matti Nieminen')

  const tok = linkV1.split('/').pop()!
  await customer.getByRole('button', { name: 'Vahvista hyväksyntä' }).click()
  await expect(customer.getByText('✓ Tarjous hyväksytty')).toBeVisible({ timeout: 30_000 })
  await expect(customer.getByText(/SHA-256 [0-9a-f]{64}/)).toBeVisible()

  // Toistettu vastaus (eri päätös) samalla linkillä: palauttaa alkuperäisen.
  const jwt = await (async () => {
    await login(page, 'johtaja@demo.fi')
    return token(page)
  })()
  const again = await fetch(`${API}/public-quote`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${jwt}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'respond', token: tok, decision: 'rejected', name: 'Joku muu' }),
  }).then((r) => r.json())
  expect(again.status).toBe('already')
  expect(again.response.decision).toBe('accepted')

  await page.goto('/hallinta/tarjoukset/ffffffff-0000-0000-0000-000000000002')
  await expect(page.getByText(/Asiakas hyväksyi tarjouksen verkossa/)).toBeVisible()
  await expect(page.getByText('Asiakas avasi tarjouksen')).toBeVisible()
  await ctx.close()
})

test('uusi versio: vanha linkki näyttää ilmoituksen eikä hyväksy; PDF:n voi ladata ja lähettää itse', async ({ browser, page }) => {
  await page.setViewportSize({ width: 1280, height: 900 })
  await login(page, 'johtaja@demo.fi')
  await page.goto('/hallinta/tarjoukset/ffffffff-0000-0000-0000-000000000001')
  await page.getByRole('button', { name: 'Lähetä uudelleen…' }).click()
  let dlg = page.getByRole('dialog')
  await dlg.getByText('Lataa PDF ja lähetä itse').click()
  await dlg.getByRole('button', { name: 'Lataa PDF' }).click()
  await expect(dlg.getByText(/PDF ladattu/)).toBeVisible({ timeout: 60_000 })
  const oldLink = await dlg.getByLabel('Asiakkaan linkki tarjoukseen').inputValue()
  await dlg.getByRole('button', { name: 'Valmis' }).click()
  await expect(page.getByText(/Ladattu PDF:nä/)).toBeVisible()

  // Uusi versio lähetetään -> vanha linkki ei enää hyväksy
  await page.getByRole('button', { name: 'Muokkaa (uusi versio)' }).click()
  await page.getByRole('button', { name: 'Lähetä asiakkaalle…' }).click()
  dlg = page.getByRole('dialog')
  await dlg.getByText('Lataa PDF ja lähetä itse').click()
  await dlg.getByRole('button', { name: 'Lataa PDF' }).click()
  await expect(dlg.getByText(/PDF ladattu/)).toBeVisible({ timeout: 60_000 })
  const newTok = (await dlg.getByLabel('Asiakkaan linkki tarjoukseen').inputValue()).split('/').pop()!
  await dlg.getByRole('button', { name: 'Valmis' }).click()

  // Kaksi samanaikaista vastausta samaan versioon: tasan yksi tallentuu.
  const jwt = await token(page)
  const respond = (decision: string, name: string) =>
    fetch(`${API}/public-quote`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${ANON || jwt}`, apikey: ANON, 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'respond', token: newTok, decision, name }),
    }).then((r) => r.json())
  const results = await Promise.all([respond('accepted', 'Asiakas A'), respond('rejected', 'Asiakas B'), respond('accepted', 'Asiakas C')])
  expect(results.filter((r) => r.status === 'ok')).toHaveLength(1)
  expect(results.filter((r) => r.status === 'already')).toHaveLength(2)
  const decided = results.find((r) => r.status === 'ok').response
  expect(results.every((r) => r.response.id === decided.id)).toBe(true)

  const ctx = await browser.newContext()
  const customer = await ctx.newPage()
  await customer.goto(oldLink.replace(/^https?:\/\/[^/]+/, ''))
  await expect(customer.getByText(/uudempi versio/)).toBeVisible()
  await expect(customer.getByRole('button', { name: 'Hyväksy tarjous' })).toHaveCount(0)
  await ctx.close()

  await expect(page.getByText('Lukitut asiakirjat')).toBeVisible()
  await page.getByRole('button', { name: 'Tarkista eheys' }).first().click()
  await expect(page.getByText('Ehjä').first()).toBeVisible({ timeout: 30_000 })
})

test('huoltoraportti PDF:ksi kuvineen ja lähetys', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 })
  await login(page, 'johtaja@demo.fi')
  await page.goto('/hallinta/tyot/dddddddd-0000-0000-0000-000000000007')
  await page.getByRole('button', { name: 'Lähetä…' }).click()
  const dlg = page.getByRole('dialog')
  await dlg.getByLabel('Vastaanottaja').fill('isannointi@helmi.example')
  await dlg.getByRole('button', { name: 'Lähetä', exact: true }).click()
  await expect(dlg.getByText(/Lähetetty osoitteeseen/)).toBeVisible({ timeout: 60_000 })
  const m = (await mails()).find((x) => x.Subject.startsWith('Huoltoraportti'))!
  expect(m.Attachments).toBe(1)
})

test('oma osoite: kirjautumissivu näyttää yrityksen logon', async ({ page }) => {
  await page.goto('http://demo-huolto.localhost:5180/kirjaudu')
  await expect(page.getByRole('heading', { name: 'Demo Sähkö & LVI Oy' })).toBeVisible({ timeout: 30_000 })
  await expect(page.getByRole('img', { name: 'Demo Sähkö & LVI Oy' })).toBeVisible()
})
