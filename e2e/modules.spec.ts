// Moduulit ja lisenssit: valikot ja reitit oikeuksien mukaan, hinnastotuonti ja
// tarjous -> työmääräin. Vaatii: npx supabase db reset + npm run dev + functions serve.
import { expect, test, type Page } from '@playwright/test'
import path from 'node:path'

async function login(page: Page, email: string) {
  await page.goto('/kirjaudu')
  await page.getByLabel('Sähköposti').fill(email)
  await page.getByLabel('Salasana').fill('huolto123')
  await page.getByRole('button', { name: 'Kirjaudu', exact: true }).click()
  await page.waitForURL(/\/(hallinta|asentaja|yllapito)/)
}

const nav = (page: Page) => page.locator('aside nav')

test.describe.configure({ mode: 'serial' })

test('pelkkä Tarjouslaskenta: huoltoputken valikot puuttuvat ja suora osoite ohjautuu pois', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 860 })
  await login(page, 'tarjous@demo.fi')
  await expect(page).toHaveURL(/\/hallinta\/tarjoukset$/)
  await expect(nav(page).getByRole('link', { name: 'Tarjoukset' })).toBeVisible()
  await expect(nav(page).getByRole('link', { name: 'Tukun hinnastot' })).toBeVisible()
  await expect(nav(page).getByRole('link', { name: 'Tilannekuva' })).toHaveCount(0)
  await expect(nav(page).getByRole('link', { name: 'Suunnittelu' })).toHaveCount(0)
  await page.goto('/hallinta/suunnittelu')
  await expect(page).toHaveURL(/\/hallinta\/tarjoukset$/)
  await page.goto('/asentaja')
  await expect(page).not.toHaveURL(/\/asentaja/)
})

test('pelkkä Huoltoputki: tarjousvalikot puuttuvat', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 860 })
  await login(page, 'huolto@demo.fi')
  await expect(nav(page).getByRole('link', { name: 'Tilannekuva' })).toBeVisible()
  await expect(nav(page).getByRole('link', { name: 'Tarjoukset' })).toHaveCount(0)
  // Tukun hinnaston voi tuoda myös Huoltoputken puolelta; tarjoukset pysyvät suljettuina.
  await page.goto('/hallinta/hinnastot')
  await expect(page.getByRole('heading', { name: 'Tukun hinnastot' })).toBeVisible()
  await page.goto('/hallinta/tarjoukset')
  await expect(page).toHaveURL(/\/hallinta$/)
})

test('asentaja + myyjä näkee kentän ja tarjoukset', async ({ page }) => {
  await login(page, 'sanna@demo.fi')
  await expect(page).toHaveURL(/\/asentaja$/)
  await page.getByRole('link', { name: 'Toimisto' }).click()
  await expect(page.getByRole('heading', { name: 'Tarjoukset' })).toBeVisible()
  await page.goto('/hallinta/tyot')
  await expect(page).not.toHaveURL(/\/hallinta\/tyot/)
})

test('hinnastotuonti, tarjous työpaketista, kate, lähetys ja työmääräin', async ({ page }) => {
  test.setTimeout(300_000)
  await page.setViewportSize({ width: 1280, height: 900 })
  await login(page, 'johtaja@demo.fi')

  // 1. Uusi ostohinnastoversio taustatarkistuksella
  await page.goto('/hallinta/hinnastot')
  await page.getByRole('link', { name: /Tukun ostohinnasto/ }).click()
  await expect(page.getByText('Tuo uusi versio')).toBeVisible()
  await page.locator('input[type=file]').setInputFiles(path.join(process.cwd(), 'public', 'hinnasto_esimerkki.csv'))
  await page.getByRole('button', { name: 'Tuo ja tarkista' }).click()
  await expect(page.getByText('Tarkistettu – odottaa käyttöönottoa').first()).toBeVisible({ timeout: 150_000 })
  await expect(page.getByText('2 tuotenumeroa ei löydy tuoterekisteristä.')).toBeVisible()
  await page.getByRole('button', { name: '✓ Ota käyttöön' }).click()
  await expect(page.getByText('Käytössä', { exact: true }).first()).toBeVisible()

  // 2. Tarjous olemassa olevalle asiakkaalle ja kohteelle
  await page.goto('/hallinta/tarjoukset')
  await page.getByRole('button', { name: 'Uusi tarjous' }).click()
  const dlg = page.getByRole('dialog')
  await dlg.getByLabel('Otsikko').fill('E2E keittiön pistorasiat')
  await dlg.getByLabel('Asiakas / yhteyshenkilö').fill('Liisa')
  await dlg.getByRole('button', { name: /Liisa Laine/ }).click()
  await expect(dlg.getByText('✓ Asiakasrekisterissä')).toBeVisible()
  await dlg.getByRole('button', { name: 'Luo tarjous' }).click()
  await expect(page.getByRole('heading', { name: 'E2E keittiön pistorasiat' })).toBeVisible()

  // 3. Työpaketti -> rivit hinnoitellaan palvelimella, kate näkyy
  await page.getByRole('button', { name: '+ Työpaketti' }).click()
  await page.getByRole('dialog').getByLabel('Montako kertaa').fill('2')
  await page.getByRole('dialog').getByRole('button', { name: 'Lisää rivit' }).click()
  await expect(page.getByText('5 riviä')).toBeVisible()
  await expect(page.getByText('Sisäinen · ei näy asiakkaalle')).toBeVisible()
  await expect(page.getByText(/Kate/).first()).toBeVisible()

  // 4. Lähetys lukitsee version, hyväksyntä luo työmääräimen
  await page.getByRole('button', { name: 'Lähetä asiakkaalle…' }).click()
  const send = page.getByRole('dialog')
  await send.getByText('Lataa PDF ja lähetä itse').click()
  await send.getByRole('button', { name: 'Lataa PDF' }).click()
  await expect(send.getByText(/PDF ladattu/)).toBeVisible({ timeout: 60_000 })
  await send.getByRole('button', { name: 'Valmis' }).click()
  await expect(page.getByText(/Versio 1 lähetetty/)).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Lähetetyt versiot' })).toBeVisible()
  await page.getByRole('button', { name: /Asiakas hyväksyi – luo työmääräin/ }).click()
  await expect(page).toHaveURL(/\/hallinta\/tyot\//)
  await expect(page.getByRole('heading', { name: 'E2E keittiön pistorasiat' })).toBeVisible()
  await expect(page.getByText('Tarjottu vs. toteutunut')).toBeVisible()
  await expect(page.getByText('Hämeentie 50 B 12, Helsinki').first()).toBeVisible()
})

test('ylläpito sulkee moduulin ja käyttäjä menettää pääsyn', async ({ browser }) => {
  const admin = await browser.newPage()
  await login(admin, 'yllapito@demo.fi')
  await expect(admin.getByRole('heading', { name: 'Ylläpito' })).toBeVisible()
  const card = admin.locator('div.rounded-2xl', { hasText: 'Tarjous Oy' }).first()
  admin.once('dialog', (d) => void d.accept())
  await card.getByRole('button', { name: 'Sulje moduuli' }).first().click()
  await expect(card.getByRole('button', { name: 'Jatka toistaiseksi' }).or(card.getByRole('button', { name: 'Ota käyttöön' })).first()).toBeVisible()

  const user = await browser.newPage()
  await user.goto('/kirjaudu')
  await user.getByLabel('Sähköposti').fill('tarjous@demo.fi')
  await user.getByLabel('Salasana').fill('huolto123')
  await user.getByRole('button', { name: 'Kirjaudu', exact: true }).click()
  await expect(user.getByText('Sinulla ei ole käyttöoikeutta')).toBeVisible()
  await user.goto('/hallinta/tarjoukset')
  await expect(user.getByRole('heading', { name: 'Tarjoukset' })).toHaveCount(0)

  await card.getByRole('button', { name: 'Ota käyttöön' }).first().click()
  await expect(card.getByRole('button', { name: 'Sulje moduuli' }).first()).toBeVisible()
  await admin.close()
  await user.close()
})
