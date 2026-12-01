// Hinnastotuonnin taustaprosessi: lukee tiedoston, tarkistaa rivit ja tallentaa ne versioksi.
// Versio otetaan käyttöön vasta, kun käyttäjä hyväksyy onnistuneen tarkistuksen
// (activate_price_list_version). Käsittely jatkuu, vaikka selain suljettaisiin (EdgeRuntime.waitUntil).
import { adminClient, HttpError, handler, json, requirePerm, requireUser, str } from '../_shared/http.ts'
import { parseCsv, validatePriceRows } from '../_shared/pricelist.ts'

const STALE_MS = 90_000

declare const EdgeRuntime: { waitUntil(p: Promise<unknown>): void } | undefined

async function readRows(file: Blob, name: string): Promise<string[][]> {
  if (/\.xlsx?$/i.test(name)) {
    const XLSX = await import('npm:xlsx@0.18.5')
    const wb = XLSX.read(new Uint8Array(await file.arrayBuffer()), { type: 'array' })
    const sheet = wb.Sheets[wb.SheetNames[0]]
    return (XLSX.utils.sheet_to_json(sheet, { header: 1, raw: false, defval: '' }) as unknown[][]).map((r) => r.map((c) => String(c ?? '')))
  }
  const buf = new Uint8Array(await file.arrayBuffer())
  // Tukkujen CSV:t ovat usein Windows-1252-koodattuja: jos UTF-8 ei kelpaa, luetaan latin1:nä.
  let text: string
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(buf)
  } catch {
    text = new TextDecoder('windows-1252').decode(buf)
  }
  return parseCsv(text)
}

async function process(taskId: string) {
  const db = adminClient()
  const { data: task } = await db.from('background_tasks').select('*').eq('id', taskId).single()
  if (!task || task.status === 'done') return
  // Käsittely voi katketa (esim. resurssiraja). Jumiutunut tehtävä (yli 90 s "running") otetaan uudelleen,
  // mutta käynnissä olevaa ei koskaan käsitellä kahteen kertaan samaan aikaan.
  const staleBefore = new Date(Date.now() - STALE_MS).toISOString()
  if (task.status === 'running' && task.started_at && task.started_at > staleBefore) return
  const { data: claimed } = await db
    .from('background_tasks')
    .update({ status: 'running', started_at: new Date().toISOString(), attempts: task.attempts + 1, error: null })
    .eq('id', taskId)
    .eq('status', task.status)
    .select('id')
  if (!claimed?.length) return
  const versionId = (task.payload as { version_id: string }).version_id

  try {
    const { data: ver } = await db.from('price_list_versions').select('*').eq('id', versionId).single()
    if (!ver?.file_path) throw new Error('Tiedostopolku puuttuu')
    const { data: file, error: dlErr } = await db.storage.from('price-lists').download(ver.file_path)
    if (dlErr || !file) throw new Error('Tiedostoa ei voitu lukea')

    const rows = await readRows(file, ver.file_name ?? ver.file_path)
    // Myyntihinnastossa hinta on pakollinen; tukun tiedosto voi olla pelkkä tuotelistaus.
    const { data: list } = await db.from('price_lists').select('kind').eq('id', ver.price_list_id).single()
    const { items, errors } = validatePriceRows(rows, { requirePrice: list?.kind === 'sales' })

    await db.from('price_list_items').delete().eq('version_id', versionId)
    for (let i = 0; i < items.length; i += 500) {
      const chunk = items.slice(i, i + 500).map((it) => ({ ...it, organization_id: ver.organization_id, version_id: versionId }))
      const { error } = await db.from('price_list_items').insert(chunk)
      if (error) throw error
    }
    // Tuotteet tuotenumeron perusteella (tietokannassa, toimii isoillakin rekistereillä)
    const { data: matched, error: linkErr } = await db.rpc('_link_price_items', { p_version: versionId })
    if (linkErr) throw linkErr
    // Tarkistus epäonnistuu, jos rivejä ei ole tai virheitä on yli 5 % riveistä.
    const failed = items.length === 0 || errors.length > Math.max(5, items.length * 0.05)
    await db
      .from('price_list_versions')
      .update({ status: failed ? 'failed' : 'ready', row_count: items.length, matched_count: matched, errors })
      .eq('id', versionId)
    await db
      .from('background_tasks')
      .update({ status: 'done', finished_at: new Date().toISOString(), result: { rows: items.length, matched, errors: errors.length } })
      .eq('id', taskId)
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e)
    await db.from('price_list_versions').update({ status: 'failed', errors: [{ row: 0, message }] }).eq('id', versionId)
    await db.from('background_tasks').update({ status: 'failed', error: message, finished_at: new Date().toISOString() }).eq('id', taskId)
  }
}

Deno.serve(
  handler(async (req, body) => {
    const { client } = await requireUser(req)
    const taskId = str(body.taskId, 64)
    // Käyttäjän oikeuksilla: tehtävä näkyy vain oman yrityksen toimistokäyttäjälle (RLS).
    const { data: task } = await client.from('background_tasks').select('id, organization_id, kind').eq('id', taskId).maybeSingle()
    if (!task || task.kind !== 'price_list_import') throw new HttpError('Tehtävää ei löydy', 404)
    await requirePerm(client, task.organization_id, 'quote', 'dispatch')

    const work = process(taskId)
    if (typeof EdgeRuntime !== 'undefined') {
      EdgeRuntime.waitUntil(work)
      return json({ status: 'queued' }, 202)
    }
    await work
    return json({ status: 'done' })
  }),
)
