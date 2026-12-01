// Tarjouksen rivi- ja kokonaislaskenta (summat, ALV, kustannus, kate).
// Hinnan valinta tehdään palvelimella (price_for). pickPrice() on sama sääntö TypeScriptinä
// näyttöä ja testejä varten, ja sen pitää pysyä samana kuin SQL-funktio _price_for.

export type PricedLine = {
  qty: number | string
  unit_price: number | string
  vat_rate: number | string
  discount_pct?: number | string | null
  unit_cost?: number | string | null
}

const r2 = (n: number) => Math.round(n * 100) / 100

/** Rivin veroton summa alennuksen jälkeen. */
export function lineNet(l: PricedLine): number {
  return r2(Number(l.qty) * Number(l.unit_price) * (1 - Number(l.discount_pct ?? 0) / 100))
}

/** Rivin kustannus, tai null jos ostohinta puuttuu. */
export function lineCost(l: PricedLine): number | null {
  return l.unit_cost == null || l.unit_cost === '' ? null : r2(Number(l.qty) * Number(l.unit_cost))
}

export type Totals = {
  net: number
  vat: number
  gross: number
  cost: number
  margin: number
  /** Kate % myynnistä (veroton). null jos myynti on 0. */
  marginPct: number | null
  /** Rivejä, joilta ostohinta puuttuu: kate on silloin arvio. */
  missingCost: number
}

export function quoteTotals(lines: PricedLine[]): Totals {
  let net = 0
  let vat = 0
  let cost = 0
  let missingCost = 0
  for (const l of lines) {
    const n = lineNet(l)
    net += n
    vat += r2((n * Number(l.vat_rate)) / 100)
    const c = lineCost(l)
    if (c == null) missingCost++
    else cost += c
  }
  net = r2(net)
  vat = r2(vat)
  cost = r2(cost)
  const margin = r2(net - cost)
  return { net, vat, gross: r2(net + vat), cost, margin, marginPct: net > 0 ? Math.round((margin / net) * 1000) / 10 : null, missingCost }
}

export type PriceCandidates = {
  customerList?: number | null
  salesList?: number | null
  productPrice?: number | null
  cost?: number | null
  markupPct: number
}
export type PriceSource = 'customer_list' | 'sales_list' | 'product' | 'markup' | 'missing'

/** Myyntihinnan valintajärjestys (sama kuin SQL _price_for). */
export function pickPrice(c: PriceCandidates): { price: number | null; source: PriceSource } {
  if (c.customerList != null) return { price: c.customerList, source: 'customer_list' }
  if (c.salesList != null) return { price: c.salesList, source: 'sales_list' }
  if (c.productPrice != null && c.productPrice > 0) return { price: c.productPrice, source: 'product' }
  if (c.cost != null) return { price: r2(c.cost * (1 + c.markupPct / 100)), source: 'markup' }
  return { price: null, source: 'missing' }
}

export const PRICE_SOURCE_LABEL: Record<string, string> = {
  customer_list: 'Asiakashinnasto',
  sales_list: 'Myyntihinnasto',
  product: 'Tuotteen hinta',
  markup: 'Ostohinta + kate',
  labor: 'Tuntihinta',
  manual: 'Käsin',
  missing: 'Hinta puuttuu',
}
