import { describe, expect, it } from 'vitest'
import { SAMPLE, suggestTag, templateData, type OrgInfo } from '../../supabase/functions/_shared/templateData'
import { quoteTotals } from './pricing'

const org: OrgInfo = {
  name: 'Sähkö Oy',
  business_id: '1234567-8',
  street: 'Katu 1',
  postal_code: '00100',
  postal_city: 'Helsinki',
  phone: '09 123',
  email: 'info@sahko.fi',
  website: null,
  iban: 'FI00 1234',
  bic: null,
  quote_terms: 'Maksuehto 14 pv',
  quote_signer_name: 'Jussi',
  quote_signer_title: 'TJ',
}
const eur = (n: number) => n.toLocaleString('fi-FI', { style: 'currency', currency: 'EUR' }).replace(/ /g, ' ')

describe('Word-pohjan data', () => {
  it('summat täsmäävät sovelluksen laskentaan', () => {
    const d = templateData(SAMPLE, org, 2)
    const t = quoteTotals(SAMPLE.lines)
    expect(d.veroton).toBe(eur(t.net))
    expect(d.alv).toBe(eur(t.vat))
    expect(d.yhteensa).toBe(eur(t.gross))
  })

  it('rivit, ryhmät ja ehdot', () => {
    const d = templateData(SAMPLE, org, 2)
    expect(d.rivit).toHaveLength(3)
    expect(d.tuotteet).toHaveLength(2)
    expect(d.tyot).toHaveLength(1)
    expect(d.rivit[1]).toMatchObject({ kuvaus: 'LED-kattovalaisin 18W IP44', ale: '10 %', maara: '1', yksikko: 'kpl' })
    expect(d.on_ale).toBe(true)
    expect(d.on_kotitalousvahennys).toBe(true)
    expect(d.kotitalousvahennys).toBe(eur(195 * 1.255))
    expect(d.versio).toBe('2')
    expect(d.tarjousnumero).toMatch(/^T-\d{4}-1A2B3C$/)
    expect(d.yritys_osoite).toBe('Katu 1, 00100 Helsinki')
  })

  it('ehdottaa lähintä paikkamerkkiä kirjoitusvirheeseen', () => {
    expect(suggestTag('asiakkas')).toBe('asiakas')
    expect(suggestTag('yhteensä')).toBe('yhteensa')
    expect(suggestTag('täysinmuuta')).toBe(null)
  })
})
