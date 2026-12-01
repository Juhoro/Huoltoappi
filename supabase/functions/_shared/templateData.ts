// Word-pohjan paikkamerkkien data tarjouksen lukitusta versiokuvasta. Puhdas TypeScript,
// testataan Vitestillä (src/lib/templateData.test.ts). Summat lasketaan samalla tavalla kuin
// src/lib/pricing.ts (lineNet / quoteTotals), jotta PDF, asiakkaan sivu ja sovellus täsmäävät.

export type SnapshotLine = { description: string; qty: number; unit: string; unit_price: number; vat_rate: number; discount_pct?: number | null; kind?: string }
export type Snapshot = {
  quote: { id?: string; title: string; description: string; address: string | null; city: string | null; valid_until: string | null; sent_at: string | null; created_at?: string; revision?: number }
  customer: { name: string; address: string | null; city: string | null; phone?: string | null; email?: string | null } | null
  lines: SnapshotLine[]
}
export type OrgInfo = {
  name: string
  business_id: string | null
  street: string | null
  postal_code: string | null
  postal_city: string | null
  phone: string | null
  email: string | null
  website: string | null
  iban: string | null
  bic: string | null
  quote_terms: string | null
  quote_signer_name: string | null
  quote_signer_title: string | null
}

/** Kaikki tuetut paikkamerkit ohjeineen (näytetään sovelluksessa ja tarkistetaan pohjasta). */
export const TAGS: Record<string, string> = {
  tarjousnumero: 'Tarjouksen numero, esim. T-2026-1A2B3C',
  versio: 'Tarjouksen versio',
  paivays: 'Lähetyspäivä',
  voimassa: 'Voimassa asti',
  otsikko: 'Tarjouksen otsikko',
  kuvaus: 'Työn kuvaus',
  ehdot: 'Tarjouksen ehdot (asetuksista)',
  asiakas: 'Asiakkaan nimi',
  asiakas_osoite: 'Asiakkaan osoite',
  asiakas_puhelin: 'Asiakkaan puhelin',
  asiakas_sahkoposti: 'Asiakkaan sähköposti',
  kohde: 'Kohteen osoite',
  veroton: 'Veroton yhteensä',
  alv: 'ALV yhteensä',
  yhteensa: 'Yhteensä (sis. alv)',
  kotitalousvahennys: 'Kotitalousvähennykseen oikeuttava työn osuus',
  on_kotitalousvahennys: 'Ehto: tarjouksessa on työtä {#on_kotitalousvahennys}…{/on_kotitalousvahennys}',
  on_ale: 'Ehto: jollain rivillä on alennus',
  yritys: 'Yrityksen nimi',
  y_tunnus: 'Y-tunnus',
  yritys_osoite: 'Yrityksen osoite',
  puhelin: 'Yrityksen puhelin',
  sahkoposti: 'Yrityksen sähköposti',
  verkkosivu: 'Verkkosivu',
  iban: 'IBAN',
  bic: 'BIC',
  allekirjoittaja: 'Allekirjoittaja',
  titteli: 'Allekirjoittajan titteli',
  rivit: 'Silmukka kaikista riveistä: {#rivit}…{/rivit}',
  tuotteet: 'Silmukka tuoteriveistä',
  tyot: 'Silmukka työriveistä',
  // rivin kentät silmukan sisällä
  rivi_kuvaus: 'Rivin kuvaus (silmukassa {kuvaus})',
}
export const LINE_TAGS = ['kuvaus', 'maara', 'yksikko', 'a_hinta', 'ale', 'rivisumma', 'alv_pros']
export const KNOWN = new Set([...Object.keys(TAGS).filter((t) => t !== 'rivi_kuvaus'), ...LINE_TAGS])

const r2 = (n: number) => Math.round(n * 100) / 100
const eur = (n: number) => n.toLocaleString('fi-FI', { style: 'currency', currency: 'EUR' }).replace(/ /g, ' ').replace(/−/g, '-')
const num = (n: number) => n.toLocaleString('fi-FI', { maximumFractionDigits: 2 })
const date = (d: string | null | undefined) => {
  if (!d) return ''
  const x = new Date(d.length === 10 ? `${d}T00:00:00` : d)
  return `${x.getDate()}.${x.getMonth() + 1}.${x.getFullYear()}`
}
const place = (...p: (string | null | undefined)[]) => p.filter(Boolean).join(', ')

export function lineNet(l: SnapshotLine) {
  return r2(Number(l.qty) * Number(l.unit_price) * (1 - Number(l.discount_pct ?? 0) / 100))
}

export function templateData(s: Snapshot, org: OrgInfo, revision: number) {
  const lines = s.lines.map((l) => ({
    kuvaus: l.description,
    maara: num(Number(l.qty)),
    yksikko: l.unit,
    a_hinta: eur(Number(l.unit_price)),
    ale: Number(l.discount_pct) ? `${num(Number(l.discount_pct))} %` : '',
    rivisumma: eur(lineNet(l)),
    alv_pros: `${num(Number(l.vat_rate))} %`,
    _kind: l.kind ?? 'product',
  }))
  const net = r2(s.lines.reduce((a, l) => a + lineNet(l), 0))
  const vat = r2(s.lines.reduce((a, l) => a + r2((lineNet(l) * Number(l.vat_rate)) / 100), 0))
  const labor = r2(s.lines.filter((l) => l.kind === 'labor').reduce((a, l) => a + lineNet(l) * (1 + Number(l.vat_rate) / 100), 0))
  const sentAt = s.quote.sent_at ?? s.quote.created_at ?? null
  const strip = ({ _kind, ...rest }: (typeof lines)[number]) => rest
  return {
    tarjousnumero: `T-${(sentAt ?? new Date().toISOString()).slice(0, 4)}-${(s.quote.id ?? '').replace(/-/g, '').slice(0, 6).toUpperCase()}`,
    versio: String(revision),
    paivays: date(sentAt ?? new Date().toISOString()),
    voimassa: date(s.quote.valid_until),
    otsikko: s.quote.title,
    kuvaus: s.quote.description ?? '',
    ehdot: org.quote_terms ?? '',
    asiakas: s.customer?.name ?? '',
    asiakas_osoite: place(s.customer?.address, s.customer?.city),
    asiakas_puhelin: s.customer?.phone ?? '',
    asiakas_sahkoposti: s.customer?.email ?? '',
    kohde: place(s.quote.address, s.quote.city),
    veroton: eur(net),
    alv: eur(vat),
    yhteensa: eur(r2(net + vat)),
    kotitalousvahennys: eur(labor),
    on_kotitalousvahennys: labor > 0,
    on_ale: s.lines.some((l) => Number(l.discount_pct) > 0),
    yritys: org.name,
    y_tunnus: org.business_id ?? '',
    yritys_osoite: place(org.street, [org.postal_code, org.postal_city].filter(Boolean).join(' ')),
    puhelin: org.phone ?? '',
    sahkoposti: org.email ?? '',
    verkkosivu: org.website ?? '',
    iban: org.iban ?? '',
    bic: org.bic ?? '',
    allekirjoittaja: org.quote_signer_name ?? '',
    titteli: org.quote_signer_title ?? '',
    rivit: lines.map(strip),
    tuotteet: lines.filter((l) => l._kind !== 'labor').map(strip),
    tyot: lines.filter((l) => l._kind === 'labor').map(strip),
  }
}

/** Esikatselun esimerkkitarjous. */
export const SAMPLE: Snapshot = {
  quote: { id: '1a2b3c4d-0000-0000-0000-000000000000', title: 'Keittiön sähkötyöt', description: 'Kolmen pistorasian lisäys työtason yläpuolelle ja kattovalaisimen vaihto LED-malliin.', address: 'Esimerkkikatu 1 A 2', city: 'Helsinki', valid_until: null, sent_at: null },
  customer: { name: 'Liisa Esimerkki', address: 'Esimerkkikatu 1 A 2', city: 'Helsinki', phone: '040 123 4567', email: 'liisa@example.com' },
  lines: [
    { description: 'Pistorasia 2-os. maadoitettu uppo', qty: 3, unit: 'kpl', unit_price: 12.4, vat_rate: 25.5, kind: 'product' },
    { description: 'LED-kattovalaisin 18W IP44', qty: 1, unit: 'kpl', unit_price: 34, vat_rate: 25.5, discount_pct: 10, kind: 'product' },
    { description: 'Asennustyö', qty: 3, unit: 'h', unit_price: 65, vat_rate: 25.5, kind: 'labor' },
  ],
}

/** Kirjoitusvirheen ehdotus lähimmästä tunnetusta paikkamerkistä. */
export function suggestTag(tag: string): string | null {
  let best: string | null = null
  let bestD = 3
  for (const k of KNOWN) {
    const d = levenshtein(tag.toLowerCase(), k)
    if (d < bestD) {
      bestD = d
      best = k
    }
  }
  return best
}
function levenshtein(a: string, b: string) {
  const dp = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)])
  for (let j = 1; j <= b.length; j++) dp[0][j] = j
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++) dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
  return dp[a.length][b.length]
}
