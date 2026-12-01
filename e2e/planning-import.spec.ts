// Suunnittelun raahaus (ei monistumista, useampi käynti, palautus), työlistan päiväsuodatin, tilannekuvan
// työntekijäsuodatus, asiakassivu, tukun PDF raahaamalla ja tukkuhaun valokuva (tekoälyvastaus korvattu).
import { expect, test, type Page } from '@playwright/test'

test.describe.configure({ timeout: 300_000 })

async function login(page: Page, email: string) {
  await page.goto('/kirjaudu')
  await page.getByLabel('Sähköposti').fill(email)
  await page.getByLabel('Salasana').fill('huolto123')
  await page.getByRole('button', { name: 'Kirjaudu', exact: true }).click()
  await page.waitForURL(/\/(hallinta|asentaja)/)
}

/** RPC kirjautuneen käyttäjän oikeuksilla. */
const rpc = (page: Page, fn: string, args: Record<string, unknown>) =>
  page.evaluate(
    async ([f, a]) => {
      const { supabase } = await import('/src/lib/supabase.ts' as string)
      const { data, error } = await supabase.rpc(f, a)
      if (error) throw new Error(error.message)
      return data
    },
    [fn, args] as const,
  )
const ORG = '11111111-1111-1111-1111-111111111111'
const newJob = (page: Page, title: string, extra: Record<string, unknown> = {}) =>
  rpc(page, 'create_direct_job', { p_org: ORG, p_event_id: crypto.randomUUID(), p_title: title, ...extra }) as Promise<string>

test('suunnittelu: työ ei monistu, palautuu delegoimattomiin ja delegoidaan uudelleen', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 })
  await login(page, 'johtaja@demo.fi')
  const title = `E2E suunnittelu ${Date.now()}`
  const id = await newJob(page, title)
  await page.goto('/hallinta/suunnittelu')
  const card = page.getByTestId('open-job').filter({ hasText: title })
  await expect(card).toBeVisible()
  const cell = (row: number, col: number) => page.locator('tbody tr').nth(row).locator('td').nth(col)
  const inGrid = page.locator('tbody td div[draggable=true]').filter({ hasText: title })

  // Viikon ensimmäinen päivä (voi olla mennyt): työ poistuu listasta eikä monistu.
  await card.dragTo(cell(0, 1))
  await expect(inGrid).toHaveCount(1)
  await expect(card).toHaveCount(0)

  // Takaisin delegoimattomiin
  await inGrid.dragTo(page.getByTestId('unplanned'))
  await expect(inGrid).toHaveCount(0)
  await expect(card).toBeVisible()

  // Jatkokäynti: asentajan kesken jättämä työ palaa listaan ja delegoidaan uudelleen toiselle
  await card.dragTo(cell(0, 1))
  await expect(inGrid).toHaveCount(1)
  await rpc(page, 'start_work', { p_job_id: id, p_event_id: crypto.randomUUID() })
  await rpc(page, 'set_job_waiting', { p_job_id: id, p_reason: 'Tarvitaan jatkokäynti' })
  await expect(card).toContainText('Tarvitaan jatkokäynti')
  await card.dragTo(cell(1, 3))
  await expect(card).toHaveCount(0)
  await expect(inGrid).toHaveCount(1)
  await page.goto(`/hallinta/tyot/${id}`)
  await expect(page.getByRole('heading', { name: 'Aikataulu' })).toBeVisible()
})

test('työlista: tilat järjestyksessä ja päiväsuodatin yhdellä napautuksella', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 })
  await login(page, 'johtaja@demo.fi')
  const title = `E2E huominen ${Date.now()}`
  const { today, tomorrow } = await page.evaluate(async () => {
    const f = await import('/src/lib/format.ts' as string)
    return { today: f.isoDate(), tomorrow: f.addDays(f.isoDate(), 1) }
  })
  expect(today).not.toBe(tomorrow)
  await newJob(page, title, { p_assigned_to: 'aaaaaaaa-0000-0000-0000-000000000002', p_visit_date: tomorrow })
  await page.goto('/hallinta/tyot')
  const tiles = page.locator('main .stagger button[aria-pressed]')
  await expect(tiles.nth(0)).toContainText('Delegoimatta')
  await expect(tiles.nth(1)).toContainText('Suunniteltu')
  const days = page.getByRole('complementary', { name: 'Päiväsuodatin' })
  await days.getByRole('button', { name: /^Huomenna/ }).click()
  await expect(page.getByText(title)).toBeVisible()
  await days.getByRole('button', { name: /^Tänään/ }).click()
  await expect(page.getByText(title)).toHaveCount(0)
  // Viikko: ei erillisiä päivänappeja, vaan lista ryhmiteltynä päivittäin
  await days.getByRole('button', { name: /^Ensi viikko/ }).click()
  const nextDay = await page.evaluate(async () => {
    const f = await import('/src/lib/format.ts' as string)
    return f.addDays(f.mondayOf(f.isoDate()), 8)
  })
  const other = `E2E ensi viikko ${Date.now()}`
  await newJob(page, other, { p_assigned_to: 'aaaaaaaa-0000-0000-0000-000000000002', p_visit_date: nextDay })
  const group = page.locator('main section').filter({ hasText: other })
  await expect(group.getByRole('heading', { level: 2 })).toContainText(/tiistai/i)
  await expect(days.getByRole('button')).toHaveCount(5)
  await days.getByLabel('Aikavälin alku').fill(tomorrow)
  await days.getByLabel('Aikavälin loppu').fill(tomorrow)
  await expect(page.getByText(title)).toBeVisible()
})

test('tilannekuva suodattuu työntekijän mukaan; pyynnöt ja laskutus Tarjouslaskennassa', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 })
  await login(page, 'johtaja@demo.fi')
  const rail = page.getByRole('complementary', { name: 'Sivut' })
  await expect(rail.getByRole('link', { name: 'Tilannekuva' })).toBeVisible()
  await expect(rail.getByRole('link', { name: 'Pyynnöt' })).toHaveCount(0)
  await expect(rail.getByRole('link', { name: 'Laskutus' })).toHaveCount(0)
  await expect(rail.getByRole('link', { name: 'Tukun hinnastot' })).toBeVisible()
  const job = `E2E Olli ${Date.now()}`
  const other = `E2E Mikko ${Date.now()}`
  const day = await page.evaluate(async () => (await import('/src/lib/format.ts' as string)).isoDate())
  await newJob(page, job, { p_assigned_to: 'aaaaaaaa-0000-0000-0000-000000000004', p_visit_date: day })
  await newJob(page, other, { p_assigned_to: 'aaaaaaaa-0000-0000-0000-000000000002', p_visit_date: day })
  await page.reload()
  const kpi = page.getByRole('link', { name: /Työt tänään/ })
  await expect(kpi).toBeVisible()
  const before = Number((await kpi.innerText()).match(/\d+/)![0])
  await page.getByRole('button', { name: /Suodata: Olli/ }).click()
  await expect(page.getByText('Näytetään vain:').locator('..')).toContainText('Olli')
  await expect.poll(async () => Number((await kpi.innerText()).match(/\d+/)![0])).toBeLessThan(before)
  await expect(page.getByRole('button', { name: 'Näytä kaikki' })).toBeVisible()
  await expect(page.getByRole('button', { name: /Suodata: Mikko/ })).toBeHidden()
  await expect(page.getByText('OpenStreetMap')).toHaveCount(0)
  await page.getByRole('button', { name: 'Kartan tiedot' }).click()
  await expect(page.getByText('OpenStreetMap-tekijät')).toBeVisible()
  await expect(page.getByText(job)).toBeVisible() // avatun asentajan työlista
  await kpi.click()
  await expect(page.getByText(job)).toBeVisible()
  await expect(page.getByText(other)).toHaveCount(0)
  await page.getByRole('button', { name: 'Tarjouslaskenta' }).click()
  await expect(rail.getByRole('link', { name: 'Pyynnöt' })).toBeVisible()
  await rail.getByRole('link', { name: 'Laskutus' }).click()
  await expect(page.getByRole('heading', { name: 'Laskutus' })).toBeVisible()
})

test('asiakassivu kokoaa tarjoukset, työt ja pyynnöt', async ({ page }) => {
  await login(page, 'johtaja@demo.fi')
  const title = `E2E asiakastyö ${Date.now()}`
  await newJob(page, title, { p_customer_id: 'cccccccc-0000-0000-0000-000000000008' })
  await page.goto('/hallinta/asiakkaat')
  await page.getByText('Matti Nieminen').click()
  await expect(page.getByRole('heading', { name: 'Matti Nieminen' })).toBeVisible()
  await expect(page.getByText('Kylpyhuoneen putkityöt').first()).toBeVisible()
  await expect(page.getByRole('heading', { name: /Pyynnöt \(/ })).toBeVisible()
  await page.getByRole('link', { name: new RegExp(title) }).click()
  await expect(page).toHaveURL(/\/hallinta\/tyot\//)
})

test('tukun PDF pudotetaan Huoltoputken puolella: rivit tarkistetaan ja tuotteet luodaan', async ({ page, browser }) => {
  const n = String(Date.now()).slice(-6)
  const maker = await browser.newPage()
  await maker.setContent(`<h1>Tukku hinnasto</h1><table cellpadding="8"><tr><th>Sähkönumero</th><th>Nimi</th><th>Yks</th><th>Hinta</th><th>EAN</th></tr>
    <tr><td>7${n}</td><td>E2E kaapeli ${n}</td><td>m</td><td>1,55</td><td>6430000${n}</td></tr>
    <tr><td>8${n}</td><td>E2E kytkin ${n}</td><td>kpl</td><td>12,40</td><td></td></tr></table>`)
  const bytes = [...(await maker.pdf())]
  await maker.close()
  await page.setViewportSize({ width: 1280, height: 900 })
  await login(page, 'huolto@demo.fi')
  await page.goto('/hallinta/hinnastot')
  const drop = page.getByTestId('dropzone')
  await expect(drop).toBeVisible()
  const dt = await page.evaluateHandle((b) => {
    const d = new DataTransfer()
    d.items.add(new File([new Uint8Array(b)], 'tukku.pdf', { type: 'application/pdf' }))
    return d
  }, bytes)
  await drop.dispatchEvent('drop', { dataTransfer: dt })
  const dlg = page.getByRole('dialog')
  await expect(dlg.getByText('Löytyi 2 tuoteriviä.')).toBeVisible({ timeout: 30_000 })
  await expect(dlg.getByText(`E2E kaapeli ${n}`)).toBeVisible()
  await dlg.getByLabel('Hinnaston nimi').fill(`E2E tukku ${n}`)
  await dlg.getByRole('button', { name: 'Tuo ja tarkista' }).click()
  await expect(page.getByText('2 tuotenumeroa ei löydy tuoterekisteristä.')).toBeVisible({ timeout: 180_000 })
  await page.getByRole('button', { name: 'Lisää tuotteet ja ota käyttöön' }).click()
  await expect(page.getByText('Käytössä', { exact: true }).first()).toBeVisible()
  await page.goto('/hallinta/tuotteet')
  await page.getByPlaceholder('Hae nimellä, numerolla tai viivakoodilla').fill(`6430000${n}`)
  await expect(page.getByText(`E2E kaapeli ${n}`).first()).toBeVisible()
})

test('tukkuhaku: kuvan ehdotus vahvistetaan ja kirjautuu työlle', async ({ page }) => {
  await login(page, 'johtaja@demo.fi')
  const title = `E2E tukku ${Date.now()}`
  const job = await newJob(page, title, { p_assigned_to: 'aaaaaaaa-0000-0000-0000-000000000002', p_visit_date: new Date().toISOString().slice(0, 10) })
  const product = await page.evaluate(async (org) => {
    const { supabase } = await import('/src/lib/supabase.ts' as string)
    return (await supabase.from('products').select('id, name, sku, unit').eq('organization_id', org).eq('sku', '4100040').single()).data
  }, ORG)
  await page.context().clearCookies()
  await page.evaluate(() => localStorage.clear())
  await login(page, 'mikko@demo.fi')
  await page.route('**/functions/v1/recognize-products', (r) =>
    r.fulfill({ json: { items: [{ label: 'LED-valaisin laatikossa', qty: 2, uncertain: true, need_index: null, exact: true, products: [product] }] }, headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*' } }),
  )
  await page.goto('/asentaja/tukku')
  await page.getByLabel('Kuva haetuista tavaroista').setInputFiles('public/icon-192.png')
  const dlg = page.getByRole('dialog', { name: 'Tarkista haetut tuotteet' })
  await expect(dlg.getByText('LED-valaisin laatikossa')).toBeVisible({ timeout: 30_000 })
  await dlg.getByLabel(/Kohdistus/).selectOption(`p:${product.id}`)
  await dlg.getByLabel(/^Työ:/).selectOption(job)
  await dlg.getByRole('button', { name: '✓ Kirjaa 1 tuotetta' }).click()
  await expect(dlg).toHaveCount(0)
  const picked = await page.evaluate(async (j) => {
    const { supabase } = await import('/src/lib/supabase.ts' as string)
    return (await supabase.from('job_material_status').select('qty_picked, product_id').eq('job_id', j)).data
  }, job)
  expect(picked).toEqual([{ qty_picked: 2, product_id: product.id }])
})

test('kesken jäävä työ: sanelu tarkennukseen, kuva ja saneltu kuvaus', async ({ page }) => {
  // Testiselaimessa ei ole puheentunnistusta: korvataan se palauttamaan sanottu lause.
  await page.addInitScript(() => {
    class Fake {
      onresult: ((e: unknown) => void) | null = null
      onend: (() => void) | null = null
      start() {
        setTimeout(() => this.onresult?.({ resultIndex: 0, results: [{ isFinal: true, 0: { transcript: 'venttiilin tiiviste puuttuu' } }] }), 100)
      }
      stop() {
        setTimeout(() => this.onend?.(), 10)
      }
      abort() {}
    }
    ;(window as unknown as Record<string, unknown>).webkitSpeechRecognition = Fake
    ;(window as unknown as Record<string, unknown>).SpeechRecognition = Fake
  })
  await login(page, 'johtaja@demo.fi')
  const day = await page.evaluate(async () => (await import('/src/lib/format.ts' as string)).isoDate())
  const job = await newJob(page, `E2E kesken ${Date.now()}`, { p_assigned_to: 'aaaaaaaa-0000-0000-0000-000000000002', p_visit_date: day })
  await page.evaluate(() => localStorage.clear())
  await login(page, 'mikko@demo.fi')
  await page.goto(`/asentaja/tyo/${job}`)
  await page.getByRole('button', { name: 'Jää kesken' }).click()
  const dlg = page.getByRole('dialog')
  // Tausta peittää koko ruudun
  const box = await page.locator('div.fixed.inset-0').boundingBox()
  expect(box).toMatchObject({ x: 0, y: 0, width: 400, height: 860 })
  const detail = dlg.getByPlaceholder(/Tarkenna/)
  await dlg.getByRole('button', { name: 'Sanele' }).first().click()
  await expect(detail).toHaveValue('venttiilin tiiviste puuttuu')
  await dlg.getByRole('button', { name: 'Lopeta sanelu' }).click()
  await dlg.getByLabel('Valitse kuvia').setInputFiles('public/icon-192.png')
  const photo = dlg.getByTestId('photo')
  await expect(photo).toHaveCount(1, { timeout: 30_000 })
  await photo.getByRole('button', { name: 'Sanele' }).click()
  await expect(photo.getByLabel('Kuvan kuvaus')).toHaveValue('venttiilin tiiviste puuttuu')
  await expect(photo.getByText('✓ Tallennettu')).toBeVisible()
  await dlg.getByRole('button', { name: 'Merkitse kesken' }).click()
  await expect(page.getByText('Odottaa: Osa puuttuu: venttiilin tiiviste puuttuu')).toBeVisible()
  await expect(page.getByLabel('Kuvan kuvaus')).toHaveValue('venttiilin tiiviste puuttuu')
})

test('tarjouspohja valitaan esikatselusta ja jokaisessa pohjassa on sisältö ja alatunniste', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 1000 })
  await login(page, 'tarjous@demo.fi') // Perus-paketti: valmiit pohjat kuuluvat kaikille
  await page.goto('/hallinta/asetukset?osio=pohja')
  await expect(page.locator('[data-testid^=design-] img')).toHaveCount(5, { timeout: 60_000 })
  await page.getByRole('button', { name: 'Esikatsele Moderni' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Ota käyttöön' }).click()
  await expect(page.getByTestId('design-moderni').getByText('Käytössä')).toBeVisible()
  await page.reload()
  await expect(page.getByTestId('design-moderni').getByText('Käytössä')).toBeVisible()
  const texts = await page.evaluate(async () => {
    const { supabase } = await import('/src/lib/supabase.ts' as string)
    const d = await import('/src/documents/documents.ts' as string)
    const { pdfText } = await import('/src/lib/pdfRead.ts' as string)
    const { data: o } = await supabase.from('organizations').select('*').eq('slug', 'tarjous-oy').single()
    const out: Record<string, string> = {}
    for (const k of ['klassinen', 'moderni', 'pelkistetty', 'perinteinen', 'sivupalkki']) out[k] = await pdfText(await d.sampleQuotePdf(o, k))
    return out
  })
  for (const t of Object.values(texts)) {
    expect(t).toContain('Maija Meikäläinen')
    expect(t.replace(/\s/g, ' ')).toContain('1 257,15')
    expect(t).toContain('Sivu 1/1')
  }
  await page.getByTestId('design-klassinen').getByRole('button', { name: 'Ota käyttöön' }).click()
  await expect(page.getByTestId('design-klassinen').getByText('Käytössä')).toBeVisible()
})

test('loppuraportti: luonnos säilyy, puuttuva tieto kerrotaan, lisätyö mukaan ja valmis', async ({ page }) => {
  await login(page, 'johtaja@demo.fi')
  const day = await page.evaluate(async () => (await import('/src/lib/format.ts' as string)).isoDate())
  const title = `E2E loppuraportti ${Date.now()}`
  const job = await newJob(page, title, { p_assigned_to: 'aaaaaaaa-0000-0000-0000-000000000002', p_visit_date: day, p_materials: [{ product_id: null, description: 'E2E tarvike', unit: 'kpl', qty: 2 }] })
  await page.evaluate(() => localStorage.clear())
  await login(page, 'mikko@demo.fi')
  await page.goto(`/asentaja/tyo/${job}`)
  await expect(page.getByText('E2E tarvike')).toHaveCount(0)
  await page.getByRole('button', { name: 'Tiedot' }).click()
  await expect(page.getByRole('dialog').getByText('E2E tarvike')).toBeVisible()
  await page.getByRole('dialog').getByRole('button', { name: 'Sulje' }).click()
  await page.getByRole('button', { name: /Aloita työ/ }).click()
  await page.getByRole('button', { name: /Päätä työ – kirjaa/ }).click()
  const finish = page.getByRole('button', { name: /Vahvista ja merkitse valmiiksi/ })
  await page.getByRole('button', { name: '+15' }).click()
  await finish.click()
  await expect(page.getByText(/puuttuu: keston korjauksen syy \(kohta 1\) ja raportti \(kohta 3\)/)).toBeVisible()
  await page.getByPlaceholder(/Miksi kesto/).fill('Ajanotto unohtui')
  await page.getByPlaceholder(/vaihdettiin kolme pistorasiaa/).fill('Työ tehty ja testattu.')
  await page.getByLabel('Lisätyön kuvaus').fill('Vaihdettiin rikkinäinen kansi')
  const more = page.getByRole('listitem').filter({ hasText: 'E2E tarvike' }).getByRole('button', { name: 'Lisää' })
  await more.click()

  // Käydään muualla ja ladataan sivu uudelleen
  await page.getByRole('link', { name: '← Takaisin' }).click()
  await expect(page.getByRole('heading', { name: title })).toBeVisible()
  await page.reload()
  await page.getByRole('button', { name: /Päätä työ – kirjaa/ }).click()
  await expect(page.getByPlaceholder(/vaihdettiin kolme pistorasiaa/)).toHaveValue('Työ tehty ja testattu.')
  await expect(page.getByPlaceholder(/Miksi kesto/)).toHaveValue('Ajanotto unohtui')
  await expect(page.getByLabel('Lisätyön kuvaus')).toHaveValue('Vaihdettiin rikkinäinen kansi')
  await expect(page.getByRole('listitem').filter({ hasText: 'E2E tarvike' }).locator('input')).toHaveValue('3')

  await page.getByRole('button', { name: '+ Lisää lisätyö' }).click()
  await expect(page.getByText('odottaa hyväksyntää')).toBeVisible()
  await finish.click()
  await page.waitForURL(/\/asentaja$/)
  const state = await page.evaluate(async (j) => {
    const { supabase } = await import('/src/lib/supabase.ts' as string)
    const { data: a } = await supabase.from('jobs').select('status').eq('id', j).single()
    const { data: x } = await supabase.from('job_extra_work').select('description').eq('job_id', j)
    return { status: a.status, extra: x }
  }, job)
  expect(state).toEqual({ status: 'done', extra: [{ description: 'Vaihdettiin rikkinäinen kansi' }] })

  // Päivän valmiista takaisin työn alle; aiempi raportti on pohjana
  await expect(page.getByRole('heading', { name: /Tänään valmistuneet/ })).toBeVisible()
  await page.getByText(title).click()
  page.once('dialog', (d) => void d.accept())
  await page.getByRole('button', { name: 'Palauta työn alle' }).click()
  await expect(page.getByText('Työ palautettu työn alle')).toBeVisible()
  await page.getByRole('button', { name: '✓ Päätä työ', exact: true }).click()
  await expect(page.getByPlaceholder(/vaihdettiin kolme pistorasiaa/)).toHaveValue('Työ tehty ja testattu.')
})

test('fontti ja tekstin koko: näkyy heti, tallentuu ja tulee PDF:ään', async ({ page }) => {
  await login(page, 'johtaja@demo.fi')
  const before = await page.evaluate(async (org) => {
    const { supabase } = await import('/src/lib/supabase.ts' as string)
    return (await supabase.from('organizations').select('font, font_scale').eq('id', org).single()).data
  }, ORG)
  await page.goto('/hallinta/asetukset?osio=ilme')
  await page.getByRole('radio', { name: /^Poppins/ }).click()
  await page.getByRole('radio', { name: 'Suuri', exact: true }).click()
  const look = () => page.evaluate(() => [getComputedStyle(document.body).fontFamily.includes('hp-poppins'), getComputedStyle(document.documentElement).fontSize])
  await expect.poll(look).toEqual([true, '17.6px'])
  await page.getByRole('button', { name: 'Tallenna' }).click()
  await expect(page.getByText('✓ Tallennettu')).toBeVisible()
  await page.reload()
  await expect.poll(look).toEqual([true, '17.6px'])
  const fonts = await page.evaluate(async (org) => {
    const { supabase } = await import('/src/lib/supabase.ts' as string)
    const d = await import('/src/documents/documents.ts' as string)
    const { pdfText } = await import('/src/lib/pdfRead.ts' as string)
    const { data: o } = await supabase.from('organizations').select('*').eq('id', org).single()
    const blob = await d.sampleQuotePdf(o, 'klassinen')
    return { raw: /Poppins/.test(await blob.text()), text: await pdfText(blob) }
  }, ORG)
  expect(fonts.raw).toBe(true)
  expect(fonts.text).toContain('Meikäläinen')
  expect(fonts.text).toContain('€')
  await page.evaluate(async ([org, b]) => {
    const { supabase } = await import('/src/lib/supabase.ts' as string)
    await supabase.from('organizations').update(b).eq('id', org)
  }, [ORG, before] as const)
})
