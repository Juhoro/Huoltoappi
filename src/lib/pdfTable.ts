// Tukun PDF-hinnasto -> rivit. Puhdas logiikka (testataan ilman selainta); PDF:n tekstin lukee pdfRead.ts.
// 1) Jos sivulta löytyy otsikkorivi (numero, nimi, hinta…), solut kohdistetaan sarakkeisiin sijainnin mukaan.
// 2) Muuten rivi tulkitaan: tuotenumero alussa, hinta viimeinen desimaaliluku, yksikkö tunnetuista lyhenteistä.

export type PdfCell = { x: number; y: number; w: number; str: string }
export type PdfTable = { rows: string[][]; skipped: string[]; method: 'header' | 'guess' | 'none' }

export const OUT_HEADER = ['Tuotenumero', 'Nimi', 'Yksikkö', 'Hinta', 'Ale-%', 'EAN']
type Col = 'sku' | 'name' | 'unit' | 'price' | 'disc' | 'ean'
const ORDER: Col[] = ['sku', 'name', 'unit', 'price', 'disc', 'ean']

// Nettohinta voittaa listahinnan, jos kumpikin on taulukossa.
const HEAD: [Col, RegExp][] = [
  ['ean', /^(ean|ean-?koodi|viivakoodi|gtin)$/],
  ['sku', /^(sähkönumero|sähkönro\.?|snro|lvi-?(numero|nro\.?)|tuotenumero|tuotenro\.?|tuotekoodi|numero|nro\.?|koodi|nimike(numero|nro))$/],
  ['name', /^(nimi|nimitys|tuote|tuotenimi|kuvaus|selite|nimike)$/],
  ['unit', /^(yksikkö|yks\.?|yks)$/],
  ['price', /^((osto|netto|lista|myynti|yksikkö|à-|a-)?hinta( ?(€|eur|alv ?0 ?%?))*)$/],
  ['disc', /^(ale\.?|ale ?-?%|alennus(-?%| %)?)$/],
]
const UNITS = /^(kpl|m|pkt|rll|l|kg|pr|srj|ltk|set|par|km|m2)$/i
const DECIMAL = /^-?\d{1,3}(?:[  .]?\d{3})*,\d{1,4}$|^-?\d+\.\d{1,4}$/
const SKU = /^(?=.*\d)[A-Z0-9][A-Z0-9-]{3,17}$/i

/** Samalla korkeudella olevat palat riviksi, vierekkäiset palat soluksi. */
export function toLines(cells: PdfCell[]): PdfCell[][] {
  const sorted = cells.filter((c) => c.str.trim() !== '').sort((a, b) => b.y - a.y || a.x - b.x)
  const lines: PdfCell[][] = []
  for (const c of sorted) {
    const line = lines[lines.length - 1]
    if (line && Math.abs(line[0].y - c.y) <= 2.5) line.push(c)
    else lines.push([c])
  }
  return lines.map((l) => {
    const out: PdfCell[] = []
    for (const c of l.sort((a, b) => a.x - b.x)) {
      const p = out[out.length - 1]
      const gap = p ? c.x - (p.x + p.w) : Infinity
      if (p && gap < 4) {
        p.str += (gap > 0.8 && !p.str.endsWith(' ') ? ' ' : '') + c.str
        p.w = c.x + c.w - p.x
      } else out.push({ ...c })
    }
    return out.map((c) => ({ ...c, str: c.str.trim() }))
  })
}

function headerOf(line: PdfCell[]): { col: Col; a: number; b: number }[] | null {
  const found: { col: Col; a: number; b: number; str: string }[] = []
  for (const c of line) {
    const t = c.str.toLowerCase().trim()
    const hit = HEAD.find(([, re]) => re.test(t))
    if (!hit) continue
    const same = found.findIndex((f) => f.col === hit[0])
    const cell = { col: hit[0], a: c.x, b: c.x + c.w, str: t }
    if (same < 0) found.push(cell)
    else if (hit[0] === 'price' && t.startsWith('netto')) found[same] = cell
  }
  const has = (c: Col) => found.some((f) => f.col === c)
  return has('sku') && has('name') ? found : null
}

/** Kaikki otsikkorivin sarakkeet (myös tuntemattomat), jotta vieraan sarakkeen arvo ei päädy väärään kohtaan. */
function columnsOf(line: PdfCell[], known: { col: Col; a: number; b: number }[]) {
  return line.map((c) => ({ a: c.x, b: c.x + c.w, col: known.find((k) => k.a === c.x)?.col ?? null }))
}

function guess(line: PdfCell[]): string[] | null {
  const t = line.flatMap((c) => c.str.split(/\s+/)).filter((x) => x && !/^(€|eur)$/i.test(x))
  if (t.length < 3) return null
  // Sähkö- ja LVI-numero voi olla ryhmitelty: "41 000 40".
  let sku = t[0]
  let at = 1
  while (/^\d{1,3}$/.test(sku.slice(-3)) && /^\d{2,3}$/.test(t[at] ?? '') && sku.length < 7 && /^\d+$/.test(sku)) sku += t[at++]
  if (!SKU.test(sku) || (/^\d+$/.test(sku) && sku.length < 5)) return null
  let p = -1
  for (let i = t.length - 1; i >= at; i--) if (DECIMAL.test(t[i])) { p = i; break }
  if (p < 0) return null
  const rest = t.slice(at).filter((_, i) => i + at !== p)
  const eanAt = rest.findIndex((x) => /^\d{12,14}$/.test(x))
  const ean = eanAt >= 0 ? rest.splice(eanAt, 1)[0] : ''
  const unitAt = rest.findLastIndex((x) => UNITS.test(x))
  const unit = unitAt >= 0 ? rest.splice(unitAt, 1)[0] : ''
  const name = rest.filter((x) => !DECIMAL.test(x) || !/,\d{2}$/.test(x)).join(' ').trim()
  return name.length < 2 ? null : [sku, name, unit, t[p], '', ean]
}

export function tableFromPages(pages: PdfCell[][]): PdfTable {
  const rows: string[][] = []
  const skipped: string[] = []
  let cols: ReturnType<typeof columnsOf> | null = null
  let usedHeader = false
  for (const page of pages) {
    for (const line of toLines(page)) {
      const h = headerOf(line)
      if (h) {
        cols = columnsOf(line, h)
        usedHeader = true
        continue
      }
      const text = line.map((c) => c.str).join(' ')
      let row: string[] | null = null
      if (cols) {
        const v: Partial<Record<Col, string>> = {}
        for (const c of line) {
          const dist = (k: { a: number; b: number }) => Math.max(k.a - (c.x + c.w), c.x - k.b, 0)
          const best = cols.reduce((m, k) => (dist(k) < dist(m) ? k : m))
          if (best.col) v[best.col] = [v[best.col], c.str].filter(Boolean).join(' ')
        }
        const sku = (v.sku ?? '').replace(/\s/g, '')
        const priceOk = !cols.some((k) => k.col === 'price') || /\d/.test(v.price ?? '')
        if (SKU.test(sku) && v.name && priceOk) row = ORDER.map((k) => (k === 'sku' ? sku : (v[k] ?? '')))
      } else row = guess(line)
      if (row) rows.push(row)
      else if (/\d/.test(text) && line.length > 1) skipped.push(text.slice(0, 120))
    }
  }
  // Ilman yhtään hintaa kyseessä on pelkkä tuotelistaus: hintasaraketta ei kirjoiteta.
  return { rows, skipped, method: rows.length === 0 ? 'none' : usedHeader ? 'header' : 'guess' }
}

const quote = (s: string) => (/[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s)

export function tableToCsv(rows: string[][]): string {
  const keep = OUT_HEADER.map((_, i) => i < 2 || rows.some((r) => r[i]))
  const pick = (r: string[]) => r.filter((_, i) => keep[i]).map(quote).join(';')
  return [pick(OUT_HEADER), ...rows.map(pick)].join('\n')
}
