// Valmiit tarjouspohjat. Sama sisältö ja laskenta kaikissa, vain ulkoasu vaihtuu (pdf.tsx).
// Avaimet vastaavat organizations.quote_template -rajoitetta.
export type QuoteDesign = 'klassinen' | 'moderni' | 'pelkistetty' | 'perinteinen' | 'sivupalkki'

export const QUOTE_DESIGNS: { key: QuoteDesign; name: string; text: string }[] = [
  { key: 'klassinen', name: 'Klassinen', text: 'Logo ja otsikko rinnakkain, selkeä rivitaulukko.' },
  { key: 'moderni', name: 'Moderni', text: 'Värillinen yläpalkki ja korostettu loppusumma.' },
  { key: 'pelkistetty', name: 'Pelkistetty', text: 'Paljon tilaa, ohuet viivat, väriä säästeliäästi.' },
  { key: 'perinteinen', name: 'Perinteinen', text: 'Keskitetty otsikko, virallinen kirjasin ja ruudutettu taulukko.' },
  { key: 'sivupalkki', name: 'Sivupalkki', text: 'Yrityksen ja asiakkaan tiedot värillisessä palkissa.' },
]

export const toDesign = (v: string | null | undefined): QuoteDesign => QUOTE_DESIGNS.find((d) => d.key === v)?.key ?? 'klassinen'
