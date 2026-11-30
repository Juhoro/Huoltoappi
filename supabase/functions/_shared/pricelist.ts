// Hinnastotiedoston jäsennys ja tarkistus. Puhdas TypeScript ilman Deno- tai selainriippuvuuksia,
// jotta samaa koodia voi testata Vitestillä (src/lib/pricelist.test.ts).

export type PriceRow = { sku: string; name: string; unit: string; price: number | null; discount_pct: number; ean: string | null }
export type RowError = { row: number; message: string }
export type ParseResult = { items: PriceRow[]; errors: RowError[]; columns: Partial<Record<keyof PriceRow, string>> }

/** CSV -> rivit. Tunnistaa erottimen (; , tab) ja lainausmerkit. */
export function parseCsv(text: string): string[][] {
  const clean = text.replace(/^﻿/, '')
  const firstLine = clean.split(/\r?\n/, 1)[0] ?? ''
  const counts = [';', ',', '\t'].map((d) => [d, firstLine.split(d).length] as const)
  const delim = counts.sort((a, b) => b[1] - a[1])[0][0]
  const rows: string[][] = []
  let row: string[] = []
  let cell = ''
  let quoted = false
  for (let i = 0; i < clean.length; i++) {
    const c = clean[i]
    if (quoted) {
      if (c === '"' && clean[i + 1] === '"') {
        cell += '"'
        i++
      } else if (c === '"') quoted = false
      else cell += c
    } else if (c === '"') quoted = true
    else if (c === delim) {
      row.push(cell)
      cell = ''
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && clean[i + 1] === '\n') i++
      row.push(cell)
      rows.push(row)
      row = []
      cell = ''
    } else cell += c
  }
  if (cell !== '' || row.length) {
    row.push(cell)
    rows.push(row)
  }
  return rows.filter((r) => r.some((c) => c.trim() !== ''))
}

const HEADERS: Record<keyof PriceRow, RegExp> = {
  sku: /^(sähkönumero|sahkonumero|lvi-?numero|tuotenumero|tuotenro|numero|sku|koodi|nimikenumero)$/,
  name: /^(nimi|nimike|tuote|tuotenimi|kuvaus|selite)$/,
  ean: /^(ean|ean-?koodi|viivakoodi|gtin)$/,
  unit: /^(yksikkö|yksikko|yks|yks\.)$/,
  price: /^(hinta|ostohinta|nettohinta|listahinta|myyntihinta|à-hinta|a-hinta|yksikköhinta|hinta €|hinta eur)$/,
  discount_pct: /^(ale|ale-%|ale %|alennus|alennus-%|alennus %|alennusprosentti)$/,
}

/** "1 234,50 €" -> 1234.5; tyhjä/virheellinen -> NaN */
export function parseNumber(v: string): number {
  const s = v.replace(/\s|€|eur|%/gi, '').replace(/ /g, '')
  if (s === '') return NaN
  // 1.234,50 -> 1234.50 ; 1,234.50 -> 1234.50 ; 12,5 -> 12.5
  const normalized = /,\d{1,4}$/.test(s) ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '')
  return /^-?\d+(\.\d+)?$/.test(normalized) ? Number(normalized) : NaN
}

/** Rivit -> tarkistetut hinnastorivit. Ensimmäinen rivi on otsikko. */
// Ilman hintasaraketta kyseessä on tukun tuotelistaus (hinta null), ellei hinta ole pakollinen.
export function validatePriceRows(rows: string[][], opts: { requirePrice?: boolean; maxErrors?: number } = {}): ParseResult {
  const maxErrors = opts.maxErrors ?? 200
  const errors: RowError[] = []
  const items: PriceRow[] = []
  if (rows.length < 2) return { items, errors: [{ row: 1, message: 'Tiedostossa ei ole hintarivejä' }], columns: {} }

  const header = rows[0].map((h) => h.trim().toLowerCase())
  const idx: Partial<Record<keyof PriceRow, number>> = {}
  const columns: ParseResult['columns'] = {}
  for (const key of Object.keys(HEADERS) as (keyof PriceRow)[]) {
    const i = header.findIndex((h) => HEADERS[key].test(h))
    if (i >= 0) {
      idx[key] = i
      columns[key] = rows[0][i].trim()
    }
  }
  const missing = (opts.requirePrice ? (['sku', 'name', 'price'] as const) : (['sku', 'name'] as const)).filter((k) => idx[k] === undefined)
  if (missing.length) {
    const names = { sku: 'tuotenumero', name: 'nimi', price: 'hinta' }
    return {
      items,
      errors: [{ row: 1, message: `Pakollinen sarake puuttuu: ${missing.map((m) => names[m]).join(', ')}. Löytyi: ${rows[0].join(', ')}` }],
      columns,
    }
  }

  const seen = new Map<string, number>()
  for (let r = 1; r < rows.length; r++) {
    const row = rows[r]
    const line = r + 1
    const sku = (row[idx.sku!] ?? '').trim().replace(/\s/g, '')
    const name = (row[idx.name!] ?? '').trim()
    const noPrice = idx.price === undefined
    const price = noPrice ? 0 : parseNumber(row[idx.price!] ?? '')
    const ean = idx.ean !== undefined ? (row[idx.ean] ?? '').replace(/\D/g, '') : ''
    const discount = idx.discount_pct !== undefined ? parseNumber(row[idx.discount_pct] ?? '') : 0
    const unit = (idx.unit !== undefined ? (row[idx.unit] ?? '').trim() : '') || 'kpl'
    const push = (message: string) => errors.length < maxErrors && errors.push({ row: line, message })

    if (!sku) {
      push('Tuotenumero puuttuu')
      continue
    }
    if (!name) push(`${sku}: nimi puuttuu`)
    if (Number.isNaN(price) || price < 0) {
      push(`${sku}: virheellinen hinta "${row[idx.price!] ?? ''}"`)
      continue
    }
    const disc = Number.isNaN(discount) ? 0 : discount
    if (disc < 0 || disc > 100) {
      push(`${sku}: alennus ${disc} % ei ole välillä 0–100`)
      continue
    }
    if (seen.has(sku)) {
      push(`${sku}: sama tuotenumero myös rivillä ${seen.get(sku)}`)
      continue
    }
    seen.set(sku, line)
    items.push({ sku, name: name || sku, unit, price: noPrice ? null : Math.round(price * 10000) / 10000, discount_pct: disc, ean: /^\d{8,14}$/.test(ean) ? ean : null })
  }
  return { items, errors, columns }
}
