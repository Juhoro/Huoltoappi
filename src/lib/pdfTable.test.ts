import { describe, expect, it } from 'vitest'
import { parseCsv, validatePriceRows } from '../../supabase/functions/_shared/pricelist'
import { tableFromPages, tableToCsv, type PdfCell } from './pdfTable'

const cell = (x: number, y: number, str: string): PdfCell => ({ x, y, w: str.length * 5, str })

describe('tukun PDF', () => {
  it('kohdistaa solut otsikon mukaan, myös seuraavalla sivulla, ja ohittaa vieraan sarakkeen', () => {
    const t = tableFromPages([
      [
        cell(40, 800, 'Hinnasto 2026'),
        cell(40, 780, 'Sähkönumero'), cell(140, 780, 'Nimi'), cell(300, 780, 'Saldo'), cell(360, 780, 'Yks'), cell(420, 780, 'Listahinta'), cell(500, 780, 'Nettohinta'),
        cell(40, 760, '4100040'), cell(140, 760, 'LED-valaisin 20 W'), cell(310, 760, '125'), cell(360, 760, 'kpl'), cell(440, 760, '60,00'), cell(510, 760, '1 045,50'),
      ],
      [cell(40, 760, '4100042'), cell(140, 760, 'Liiketunnistin'), cell(310, 760, '0'), cell(360, 760, 'kpl'), cell(440, 760, '30,00'), cell(520, 760, '21,10'), cell(300, 40, 'Sivu 2')],
    ])
    expect(t.method).toBe('header')
    expect(t.rows).toEqual([
      ['4100040', 'LED-valaisin 20 W', 'kpl', '1 045,50', '', ''],
      ['4100042', 'Liiketunnistin', 'kpl', '21,10', '', ''],
    ])
    const { items, errors } = validatePriceRows(parseCsv(tableToCsv(t.rows)))
    expect(errors).toEqual([])
    expect(items[0]).toMatchObject({ sku: '4100040', price: 1045.5, unit: 'kpl' })
  })

  it('tulkitsee rivit ilman otsikkoa ja kertoo ohitetut', () => {
    const t = tableFromPages([[cell(40, 700, '1500001'), cell(120, 700, 'PEX-putki 16x2,2'), cell(300, 700, 'm'), cell(350, 700, '1,55 €'), cell(40, 680, 'Puh.'), cell(120, 680, '09 123')]])
    expect(t.method).toBe('guess')
    expect(t.rows).toEqual([['1500001', 'PEX-putki 16x2,2', 'm', '1,55', '', '']])
    expect(t.skipped).toHaveLength(1)
  })

  it('pelkkä tuotelistaus ilman hintoja kelpaa', () => {
    const t = tableFromPages([[cell(40, 800, 'LVI-numero'), cell(140, 800, 'Tuote'), cell(300, 800, 'EAN'), cell(40, 780, '2010101'), cell(140, 780, 'Palloventtiili'), cell(300, 780, '6417000000017')]])
    const { items, errors } = validatePriceRows(parseCsv(tableToCsv(t.rows)))
    expect(errors).toEqual([])
    expect(items).toEqual([{ sku: '2010101', name: 'Palloventtiili', unit: 'kpl', price: null, discount_pct: 0, ean: '6417000000017' }])
    expect(validatePriceRows(parseCsv(tableToCsv(t.rows)), { requirePrice: true }).errors[0].message).toContain('hinta')
  })
})
