// Navigaation rakenne: osiot (yläpalkki) ja niiden sivut (sivupalkki / alavälilehdet).
// Osio näkyy vain, jos yritys on ostanut moduulin ja käyttäjällä on siihen rooli.
import {
  Boxes,
  CalendarDays,
  ClipboardList,
  FileText,
  HardHat,
  Inbox,
  LayoutDashboard,
  Package,
  Receipt,
  Settings,
  Tags,
  Users,
  UsersRound,
  Wrench,
  type LucideIcon,
} from 'lucide-react'
import type { Perms } from '../lib/perms'

export type NavItem = { to: string; label: string; icon: LucideIcon; end?: boolean; badge?: 'requests' | 'billing' }
export type Workspace = {
  key: 'service' | 'quotes' | 'field'
  label: string
  short: string
  icon: LucideIcon
  home: string
  items: (p: Perms) => NavItem[]
  show: (p: Perms) => boolean
}

const REQUESTS: NavItem = { to: '/hallinta/pyynnot', label: 'Pyynnöt', icon: Inbox, badge: 'requests' }
const BILLING: NavItem = { to: '/hallinta/laskutus', label: 'Laskutus', icon: Receipt, badge: 'billing' }
const PRICE_LISTS: NavItem = { to: '/hallinta/hinnastot', label: 'Tukun hinnastot', icon: Tags }

export const WORKSPACES: Workspace[] = [
  {
    key: 'service',
    label: 'Huoltoputki',
    short: 'Huolto',
    icon: Wrench,
    home: '/hallinta',
    show: (p) => p.dispatch,
    // Vain töiden hallinta ja suunnittelu. Pyynnöt ja laskutus ovat Tarjouslaskennassa; jos yrityksellä
    // ei ole sitä, ne näytetään täällä, jotta tiedot eivät jää piiloon.
    items: (p) => [
      { to: '/hallinta', label: 'Tilannekuva', icon: LayoutDashboard, end: true },
      { to: '/hallinta/suunnittelu', label: 'Suunnittelu', icon: CalendarDays },
      { to: '/hallinta/tyot', label: 'Työt', icon: ClipboardList },
      ...(p.modules.quotes ? [] : [REQUESTS, BILLING]),
    ],
  },
  {
    key: 'quotes',
    label: 'Tarjouslaskenta',
    short: 'Tarjoukset',
    icon: FileText,
    home: '/hallinta/tarjoukset',
    show: (p) => p.quote,
    items: (p) => [
      { to: '/hallinta/tarjoukset', label: 'Tarjoukset', icon: FileText },
      REQUESTS,
      ...(p.billing ? [BILLING] : []),
      { to: '/hallinta/tyopaketit', label: 'Työpaketit', icon: Package },
    ],
  },
  {
    key: 'field',
    label: 'Kenttä',
    short: 'Kenttä',
    icon: HardHat,
    home: '/asentaja',
    show: (p) => p.field,
    items: () => [],
  },
]

/** Molempien moduulien yhteiset rekisterit. */
export const SHARED: NavItem[] = [
  { to: '/hallinta/asiakkaat', label: 'Asiakkaat', icon: Users },
  { to: '/hallinta/tuotteet', label: 'Tuotteet', icon: Boxes },
  PRICE_LISTS,
]

/** Pääkäyttäjän hallinta (käyttäjävalikossa). */
export const ADMIN: NavItem[] = [
  { to: '/hallinta/tiimi', label: 'Tiimi ja käyttöoikeudet', icon: UsersRound },
  { to: '/hallinta/asetukset', label: 'Asetukset', icon: Settings },
]

const QUOTE_PATHS = ['/hallinta/tarjoukset', '/hallinta/pyynnot', '/hallinta/laskutus', '/hallinta/tyopaketit']
const SERVICE_PATHS = ['/hallinta/suunnittelu', '/hallinta/tyot']

/** Osio polun perusteella; yhteiset sivut (asiakkaat, tuotteet, hinnastot) pysyvät edellisessä osiossa. */
export function workspaceFor(path: string, previous: Workspace['key'] | null): Workspace['key'] | null {
  if (path.startsWith('/asentaja')) return 'field'
  if (QUOTE_PATHS.some((p) => path.startsWith(p))) return 'quotes'
  if (path === '/hallinta' || SERVICE_PATHS.some((p) => path.startsWith(p))) return 'service'
  return previous
}
