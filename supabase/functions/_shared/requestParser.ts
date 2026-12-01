// Tarjouspyynnön kenttien poiminta tekstistä (sanelu, sähköposti). Käytetään parse-request-
// funktiossa ja sähköpostikanavassa. Tekoäly on aina valinnainen: ilman avainta teksti jää sellaisenaan.
import { aiConfigured, claudeJson } from './claude.ts'

export type ParsedRequest = {
  contact_name: string
  phone: string
  email: string
  address: string
  city: string
  description: string
  urgent: boolean
  uncertain_fields: string[]
}

const FIELDS = ['contact_name', 'phone', 'email', 'address', 'city', 'description']
const schema = {
  type: 'object',
  properties: {
    contact_name: { type: 'string' },
    phone: { type: 'string' },
    email: { type: 'string' },
    address: { type: 'string' },
    city: { type: 'string' },
    description: { type: 'string' },
    urgent: { type: 'boolean' },
    uncertain_fields: { type: 'array', items: { type: 'string', enum: FIELDS } },
  },
  required: [...FIELDS, 'urgent', 'uncertain_fields'],
  additionalProperties: false,
}

const system = `Poimit sähkö- ja LVI-huoltoyrityksen tarjouspyynnöstä (puhelun sanelu tai sähköposti) yhteystiedot ja työn kuvauksen suomeksi.
- description: selkeä kuvaus tarvittavasta työstä, ilman yhteystietoja.
- urgent: true vain jos kyse on akuutista viasta (vesivuoto, sähkötön, vaara) tai kiireestä mainitaan.
- Puhelinnumerot ja osoitteet kirjoitetaan normaalissa suomalaisessa muodossa.
- Jos kenttää ei mainita, jätä se tyhjäksi. Jos tieto on epäselvä tai arvattu (esim. puheentunnistus on voinut kuulla väärin numeron tai kadunnimen), lisää kentän nimi uncertain_fields-listaan.
Älä keksi tietoja.`

export function parseRequestText(text: string): Promise<ParsedRequest> {
  return claudeJson<ParsedRequest>({ system, user: `<pyynto>
${text}
</pyynto>`, schema, maxTokens: 2000 })
}

export { aiConfigured }
