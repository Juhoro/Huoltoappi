// Käyttöoikeudet selaimessa: samat säännöt kuin SQL-apureissa (can_quote, can_dispatch, is_field,
// is_office). Tätä käytetään vain valikoiden ja näkymien valintaan, varsinainen suojaus on
// tietokannassa (RLS + RPC), joten suljettua moduulia ei voi käyttää suoralla kutsullakaan.

export type Role = 'admin' | 'dispatcher' | 'sales' | 'installer'
export type Module = 'quotes' | 'service'

export const ROLE_LABEL: Record<Role, string> = {
  admin: 'Pääkäyttäjä',
  dispatcher: 'Työnjohto',
  sales: 'Myyjä',
  installer: 'Asentaja',
}
export const ROLE_HINT: Record<Role, string> = {
  admin: 'Käyttäjät, hinnoitteluasetukset ja kaikki ostetut moduulit',
  dispatcher: 'Töiden suunnittelu ja delegointi',
  sales: 'Pyynnöt, tarjoukset, hinnastot, työpaketit ja laskutus',
  installer: 'Omat työt, tukku ja raportit puhelimella',
}
/** Rooli vaatii tämän moduulin (pääkäyttäjä toimii kummalla tahansa). */
export const ROLE_MODULE: Record<Role, Module | null> = { admin: null, dispatcher: 'service', sales: 'quotes', installer: 'service' }
export const MODULE_LABEL: Record<Module, string> = { quotes: 'Tarjouslaskenta', service: 'Huoltoputki' }

export type Entitlement = { module: string; valid_from: string; valid_until: string | null }

export type Feature = 'branding' | 'own_domain' | 'own_mail' | 'online_acceptance' | 'word_template' | 'channels_netlify' | 'channels_email'
export type Features = Record<Feature, boolean> & { channel_limit: number | null; plan: string }
export const NO_FEATURES: Features = {
  branding: false,
  own_domain: false,
  own_mail: false,
  online_acceptance: false,
  word_template: false,
  channels_netlify: false,
  channels_email: false,
  channel_limit: 0,
  plan: 'perus',
}
/** Mihin pakettiin ominaisuus kuuluu (näytetään lukitussa ominaisuudessa). */
export const FEATURE_INFO: Record<Feature, { plan: string; title: string; text: string }> = {
  branding: { plan: 'Pro', title: 'Yrityksen ilme', text: 'Logo, väri ja ikoni sovelluksessa, tarjouksissa, raporteissa ja sähköposteissa.' },
  own_mail: { plan: 'Pro', title: 'Lähetys yrityksen sähköpostista', text: 'Tarjoukset ja raportit lähtevät yrityksen omasta osoitteesta, ja vastaukset tulevat omaan postiin.' },
  online_acceptance: { plan: 'Pro', title: 'Asiakkaan tarjoussivu', text: 'Asiakas avaa tarjouksen linkistä ja hyväksyy sen verkossa. Hyväksyntä tallentuu tarkisteineen.' },
  channels_netlify: { plan: 'Pro', title: 'Netlify-lomakkeet', text: 'Verkkosivun Netlify-lomakkeen pyynnöt suoraan sovellukseen.' },
  channels_email: { plan: 'Pro', title: 'Pyynnöt sähköpostista', text: 'Oma vastaanotto-osoite: edelleenlähetetyt tarjouspyynnöt tulevat suoraan Pyynnöt-listaan.' },
  word_template: { plan: 'Brändi', title: 'Oma Word-tarjouspohja', text: 'Tarjous yrityksen omalla Word-pohjalla paikkamerkeillä täytettynä.' },
  own_domain: { plan: 'Brändi', title: 'Oma osoite', text: 'Sovellus yrityksen omassa osoitteessa ja kirjautumissivu yrityksen ilmeellä.' },
}

export type Perms = {
  roles: Role[]
  modules: Record<Module, boolean>
  admin: boolean
  /** Tarjouslaskenta: myyjä tai pääkäyttäjä */
  quote: boolean
  /** Huoltoputken työnjohto: työnjohtaja tai pääkäyttäjä */
  dispatch: boolean
  /** Saapuneet pyynnöt: Tarjouslaskenta, tai työnjohto jos yrityksellä on vain Huoltoputki */
  requests: boolean
  /** Valmiiden töiden laskutus: Tarjouslaskenta, tai työnjohto jos yrityksellä on vain Huoltoputki */
  billing: boolean
  /** Kenttä: asentaja */
  field: boolean
  /** Toimistonäkymä (jokin toimiston oikeus) */
  office: boolean
  features: Features
}

export function activeModules(ents: Entitlement[], today = new Date().toISOString().slice(0, 10)): Record<Module, boolean> {
  const on = (m: Module) => ents.some((e) => e.module === m && e.valid_from <= today && (e.valid_until == null || e.valid_until >= today))
  return { quotes: on('quotes'), service: on('service') }
}

export function computePerms(roles: string[], modules: Record<Module, boolean>, features: Features = NO_FEATURES): Perms {
  const r = roles.filter((x): x is Role => x in ROLE_LABEL)
  const admin = r.includes('admin')
  const quote = modules.quotes && (admin || r.includes('sales'))
  const dispatch = modules.service && (admin || r.includes('dispatcher'))
  const field = modules.service && r.includes('installer')
  const office = quote || dispatch || (admin && (modules.quotes || modules.service))
  const requests = modules.quotes ? quote : dispatch
  const billing = modules.service && (modules.quotes ? quote : dispatch)
  return { roles: r, modules, admin, quote, dispatch, requests, billing, field, office, features }
}

export const NO_PERMS: Perms = computePerms([], { quotes: false, service: false })
