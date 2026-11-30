// Edge Functionit käynnistyvät kylminä (esim. db resetin jälkeen ensimmäinen kutsu lataa riippuvuudet).
// Herätetään kaikki ennen testejä, jotta aikakatkaisut mittaavat sovellusta eivätkä käynnistystä.
import { chromium } from '@playwright/test'
import { readdirSync } from 'node:fs'

const API = 'http://127.0.0.1:44321/functions/v1'

export default async function globalSetup() {
  const fns = readdirSync('supabase/functions', { withFileTypes: true })
    .filter((d) => d.isDirectory() && !d.name.startsWith('_'))
    .map((d) => d.name)
  await Promise.all(
    fns.map(async (fn) => {
      for (let i = 0; i < 90; i++) {
        // POST ilman tunnistusta: funktio latautuu ja vastaa 4xx (ei 5xx/502).
        const r = await fetch(`${API}/${fn}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' }).catch(() => null)
        if (r && r.status < 500) return
        await new Promise((res) => setTimeout(res, 1000))
      }
      console.warn(`Funktio ${fn} ei herännyt`)
    }),
  )
  // Kehityspalvelin optimoi riippuvuudet ensimmäisellä latauksella ja lataa sivun uudelleen:
  // tehdään se ennen testejä (kirjautuminen + hallinta + PDF-kirjasto).
  const browser = await chromium.launch()
  const page = await browser.newPage()
  try {
    await page.goto('http://localhost:5180/kirjaudu', { waitUntil: 'networkidle' })
    await page.getByLabel('Sähköposti').fill('johtaja@demo.fi')
    await page.getByLabel('Salasana').fill('huolto123')
    await page.getByRole('button', { name: 'Kirjaudu', exact: true }).click()
    await page.waitForURL(/\/hallinta/, { timeout: 60_000 })
    await page.waitForLoadState('networkidle')
    await page.evaluate(() => import('/src/documents/pdf.tsx')).catch(() => undefined)
    await page.waitForTimeout(2000)
  } catch (e) {
    console.warn('Kehityspalvelimen lämmittely epäonnistui', e)
  } finally {
    await browser.close()
  }
}
