import { describe, expect, it } from 'vitest'
import { parseCsv, parseNumber, validatePriceRows } from '../../supabase/functions/_shared/pricelist'
import { lineNet, pickPrice, quoteTotals } from './pricing'

describe('hinnoittelu', () => {
  it('valitsee hinnan järjestyksessä asiakashinnasto > myyntihinnasto > tuotteen hinta > ostohinta + kate', () => {
    expect(pickPrice({ customerList: 9, salesList: 10, productPrice: 11, cost: 5, markupPct: 30 })).toEqual({ price: 9, source: 'customer_list' })
    expect(pickPrice({ salesList: 10, productPrice: 11, cost: 5, markupPct: 30 })).toEqual({ price: 10, source: 'sales_list' })
    expect(pickPrice({ productPrice: 11, cost: 5, markupPct: 30 })).toEqual({ price: 11, source: 'product' })
    expect(pickPrice({ productPrice: 0, cost: 5, markupPct: 30 })).toEqual({ price: 6.5, source: 'markup' })
    expect(pickPrice({ markupPct: 30 })).toEqual({ price: null, source: 'missing' })
  })

  it('laskee alennuksen, ALV:n ja katteen', () => {
    expect(lineNet({ qty: 3, unit_price: 10, vat_rate: 25.5, discount_pct: 10 })).toBe(27)
    const t = quoteTotals([
      { qty: 2, unit_price: 100, vat_rate: 25.5, unit_cost: 60 },
      { qty: 4, unit_price: 65, vat_rate: 25.5, unit_cost: 40 },
    ])
    expect(t.net).toBe(460)
    expect(t.vat).toBe(117.3)
    expect(t.cost).toBe(280)
    expect(t.margin).toBe(180)
    expect(t.marginPct).toBe(39.1)
    expect(t.missingCost).toBe(0)
  })

  it('kertoo, jos ostohinta puuttuu', () => {
    const t = quoteTotals([{ qty: 1, unit_price: 50, vat_rate: 25.5, unit_cost: null }])
    expect(t.missingCost).toBe(1)
    expect(t.margin).toBe(50)
  })
})

describe('hinnastotiedosto', () => {
  it('lukee suomalaisen CSV:n (puolipiste, desimaalipilkku, lainausmerkit)', () => {
    const rows = parseCsv('﻿Sähkönumero;Nimi;Yksikkö;Ostohinta;Ale-%\r\n4100022;"Pistorasia 2-os; valk.";kpl;"12,40";20\r\n')
    expect(rows).toEqual([
      ['Sähkönumero', 'Nimi', 'Yksikkö', 'Ostohinta', 'Ale-%'],
      ['4100022', 'Pistorasia 2-os; valk.', 'kpl', '12,40', '20'],
    ])
    const r = validatePriceRows(rows)
    expect(r.errors).toEqual([])
    expect(r.items).toEqual([{ sku: '4100022', name: 'Pistorasia 2-os; valk.', unit: 'kpl', ean: null, price: 12.4, discount_pct: 20 }])
  })

  it('tunnistaa numerot eri muodoissa', () => {
    expect(parseNumber('1 234,50 €')).toBe(1234.5)
    expect(parseNumber('1.234,50')).toBe(1234.5)
    expect(parseNumber('1,234.50')).toBe(1234.5)
    expect(parseNumber('12.5')).toBe(12.5)
    expect(parseNumber('abc')).toBeNaN()
  })

  it('raportoi puuttuvat sarakkeet, virheelliset hinnat ja tuplat', () => {
    expect(validatePriceRows([['Nimi', 'Hinta'], ['X', '1']]).errors[0].message).toMatch(/tuotenumero/)
    const r = validatePriceRows([
      ['tuotenumero', 'nimi', 'hinta'],
      ['1', 'A', '5'],
      ['2', 'B', 'ei hintaa'],
      ['1', 'A uudestaan', '6'],
      ['', 'C', '1'],
    ])
    expect(r.items.map((i) => i.sku)).toEqual(['1'])
    expect(r.errors.map((e) => e.row)).toEqual([3, 4, 5])
  })
})
