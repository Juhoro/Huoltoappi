import { ChevronDown, LogOut, Menu, X, Zap } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { useAuth, useOrg } from '../auth/AuthProvider'
import { Indicator, useIndicator } from '../components/Segmented'
import { PersonAvatar } from '../components/PersonAvatar'
import { brandUrl } from '../lib/branding'
import { ROLE_LABEL, type Role } from '../lib/perms'
import { supabase } from '../lib/supabase'
import { ADMIN, SHARED, WORKSPACES, workspaceFor, type NavItem, type Workspace } from './nav'

type Counts = { requests: number; billing: number }
const WS_KEY = 'huoltoputki.workspace'

function readWs(): Workspace['key'] | null {
  try {
    return (localStorage.getItem(WS_KEY) as Workspace['key'] | null) ?? null
  } catch {
    return null
  }
}

/**
 * Toimiston sovelluskehys:
 *  - yläpalkki: yritys, osion vaihto (Huoltoputki / Tarjouslaskenta / Kenttä) ja käyttäjävalikko
 *  - sivupalkki (iso näyttö): kapea ikonipalkki, joka aukeaa hiiren ollessa päällä
 *  - alavälilehdet (puhelin): osion tärkeimmät sivut + "Lisää"
 */
export function AdminLayout() {
  const { orgId, org, perms } = useOrg()
  const { profile, signOut } = useAuth()
  const location = useLocation()
  const navigate = useNavigate()
  const [counts, setCounts] = useState<Counts>({ requests: 0, billing: 0 })
  const [moreOpen, setMoreOpen] = useState(false)

  const available = WORKSPACES.filter((w) => w.show(perms))
  const officeSpaces = available.filter((w) => w.key !== 'field')
  const [stored, setStored] = useState<Workspace['key'] | null>(readWs)
  const wanted = workspaceFor(location.pathname, stored)
  const current = officeSpaces.find((w) => w.key === wanted) ?? officeSpaces[0]

  useEffect(() => {
    if (!current || current.key === stored) return
    setStored(current.key)
    try {
      localStorage.setItem(WS_KEY, current.key)
    } catch {
      /* ei tallennusta */
    }
  }, [current, stored])

  useEffect(() => setMoreOpen(false), [location.pathname])

  useEffect(() => {
    const load = async () => {
      const [r, b] = await Promise.all([
        perms.requests
          ? supabase.from('quote_requests').select('id', { count: 'exact', head: true }).eq('organization_id', orgId).eq('status', 'new')
          : Promise.resolve({ count: 0 }),
        perms.billing
          ? supabase.from('jobs').select('id', { count: 'exact', head: true }).eq('organization_id', orgId).eq('status', 'done')
          : Promise.resolve({ count: 0 }),
      ])
      setCounts({ requests: r.count ?? 0, billing: b.count ?? 0 })
    }
    void load()
    const i = setInterval(load, 60_000)
    return () => clearInterval(i)
  }, [orgId, perms.requests, perms.billing])

  const items = current?.items(perms) ?? []
  const railRef = useRef<HTMLElement>(null)
  const wsRef = useRef<HTMLElement>(null)
  const railBox = useIndicator(railRef, 'a[aria-current="page"]', `${location.pathname}:${current?.key}`)
  const wsBox = useIndicator(wsRef, '[data-active="true"]', `${current?.key}:${location.pathname}`)
  const logo = perms.features.branding ? brandUrl(org.logo_path) : null
  const go = (w: Workspace) => navigate(w.home)
  const mobileTabs = items.slice(0, 4)

  return (
    <div className="min-h-screen">
      {/* Yläpalkki */}
      <header className="no-print fixed inset-x-0 top-0 z-40 flex h-14 items-center gap-3 bg-primary px-3 text-white shadow-md shadow-slate-900/10 transition-colors duration-300 lg:px-4">
        <div className="flex min-w-0 items-center gap-2.5 lg:w-[220px]">
          {logo ? (
            <img src={logo} alt="" className="h-9 max-w-[120px] shrink-0 rounded-lg bg-white object-contain p-1" />
          ) : (
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-white text-primary">
              <Zap size={16} />
            </span>
          )}
          <span className="hidden min-w-0 truncate text-sm font-bold sm:block">{org.name}</span>
        </div>

        {/* Osion vaihto: iso näyttö = välilehdet, puhelin = pudotusvalikko */}
        <nav ref={wsRef} aria-label="Osio" className="relative hidden items-center gap-1 rounded-2xl bg-black/15 p-1 md:flex">
          <Indicator box={wsBox} className="rounded-xl bg-white shadow-sm" />
          {available.map((w) => {
            const active = w.key === current?.key && !location.pathname.startsWith('/asentaja')
            const Icon = w.icon
            return (
              <button
                key={w.key}
                onClick={() => go(w)}
                data-active={active}
                className={`relative flex items-center gap-2 rounded-xl px-3 py-1.5 text-sm font-semibold transition-colors duration-200 active:scale-[0.97] ${
                  active ? 'text-primary' : 'text-white hover:bg-white/15'
                }`}
              >
                <Icon size={16} />
                {w.label}
              </button>
            )
          })}
        </nav>
        <WorkspaceMenu available={available} current={current} onPick={go} />

        <div className="ml-auto flex items-center gap-2">
          <UserMenu name={profile?.full_name ?? ''} image={profile?.avatar} roles={perms.roles} admin={perms.admin} onSignOut={() => void signOut()} />
        </div>
      </header>

      {/* Sivupalkki: kapea ikonipalkki, aukeaa hoverilla päälle (ei siirrä sisältöä) */}
      <aside
        aria-label="Sivut"
        className="no-print group fixed bottom-0 left-0 top-14 z-30 hidden w-[72px] flex-col overflow-hidden border-r border-slate-200/80 bg-white transition-[width,box-shadow] duration-200 ease-out hover:w-60 hover:shadow-xl focus-within:w-60 lg:flex"
      >
        <nav ref={railRef} className="relative flex flex-1 flex-col gap-1 overflow-y-auto overflow-x-hidden p-3">
          <Indicator box={railBox} className="rounded-xl bg-primary shadow-[0_6px_14px_-8px_var(--primary)]" />
          <SectionLabel>{current?.label}</SectionLabel>
          {items.map((n) => (
            <RailLink key={n.to} item={n} count={n.badge ? counts[n.badge] : 0} />
          ))}
          <div className="my-2 h-px bg-slate-100" />
          <SectionLabel>Yhteiset</SectionLabel>
          {SHARED.map((n) => (
            <RailLink key={n.to} item={n} count={0} />
          ))}
          {perms.admin && (
            <>
              <div className="my-2 h-px bg-slate-100" />
              <SectionLabel>Hallinta</SectionLabel>
              {ADMIN.map((n) => (
                <RailLink key={n.to} item={n} count={0} />
              ))}
            </>
          )}
        </nav>
      </aside>

      <main className="pb-24 pt-14 lg:pb-10 lg:pl-[72px]">
        <div key={location.pathname} className="animate-page-in mx-auto max-w-[1400px] p-4 lg:p-8">
          <Outlet />
        </div>
      </main>

      {/* Puhelin: alavälilehdet */}
      <nav aria-label="Sivut" className="no-print safe-bottom fixed inset-x-0 bottom-0 z-40 border-t border-slate-200/80 bg-white/90 backdrop-blur-md lg:hidden">
        <div className="mx-auto grid max-w-xl grid-cols-5">
          {mobileTabs.map((n) => (
            <TabLink key={n.to} item={n} count={n.badge ? counts[n.badge] : 0} />
          ))}
          <button
            onClick={() => setMoreOpen(true)}
            className={`flex flex-col items-center justify-center gap-0.5 py-2 text-[11px] font-semibold transition ${moreOpen ? 'text-primary' : 'text-slate-500'}`}
          >
            <Menu size={22} />
            Lisää
          </button>
        </div>
      </nav>

      {moreOpen && (
        <div className="animate-fade-in fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-[2px] lg:hidden" onClick={() => setMoreOpen(false)}>
          <div className="animate-sheet-up safe-bottom absolute inset-x-0 bottom-0 rounded-t-3xl bg-white p-4 shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <div className="mb-2 flex items-center justify-between">
              <p className="font-bold">Valikko</p>
              <button onClick={() => setMoreOpen(false)} aria-label="Sulje" className="flex h-10 w-10 items-center justify-center rounded-full text-slate-500 hover:bg-slate-100">
                <X size={20} />
              </button>
            </div>
            <SheetGroup title={current?.label ?? ''} items={items.slice(4)} counts={counts} />
            <SheetGroup title="Yhteiset" items={SHARED} counts={counts} />
            {perms.admin && <SheetGroup title="Hallinta" items={ADMIN} counts={counts} />}
          </div>
        </div>
      )}
    </div>
  )
}

function SectionLabel({ children }: { children: React.ReactNode }) {
  return (
    <p className="h-5 truncate px-3 text-[11px] font-semibold uppercase tracking-wider text-slate-400 opacity-0 transition-opacity duration-150 group-hover:opacity-100 group-focus-within:opacity-100">
      {children}
    </p>
  )
}

function Count({ n, dot }: { n: number; dot?: boolean }) {
  if (!n) return null
  return dot ? (
    <span className="absolute right-2 top-1.5 h-2 w-2 rounded-full bg-brand-500 ring-2 ring-white" />
  ) : (
    <span className="rounded-full bg-brand-500 px-1.5 text-[11px] font-bold leading-5 text-white">{n}</span>
  )
}

function RailLink({ item, count }: { item: NavItem; count: number }) {
  const Icon = item.icon
  return (
    <NavLink
      to={item.to}
      end={item.end}
      title={item.label}
      className={({ isActive }) =>
        `relative flex h-11 shrink-0 items-center gap-3 rounded-xl px-3 text-sm font-medium transition-colors duration-200 active:scale-[0.98] [&>svg]:transition-transform [&>svg]:duration-200 hover:[&>svg]:scale-110 ${
          isActive ? 'text-white' : 'text-slate-600 hover:bg-brand-50 hover:text-brand-700'
        }`
      }
    >
      <Icon size={20} className="shrink-0" />
      <span className="flex-1 truncate opacity-0 transition-opacity duration-150 group-hover:opacity-100 group-focus-within:opacity-100">{item.label}</span>
      <span className="opacity-0 transition-opacity group-hover:opacity-100">
        <Count n={count} />
      </span>
      <span className="group-hover:hidden">
        <Count n={count} dot />
      </span>
    </NavLink>
  )
}

function TabLink({ item, count }: { item: NavItem; count: number }) {
  const Icon = item.icon
  return (
    <NavLink
      to={item.to}
      end={item.end}
      className={({ isActive }) =>
        `relative flex flex-col items-center justify-center gap-0.5 py-2 text-[11px] font-semibold transition ${isActive ? 'text-primary' : 'text-slate-500'}`
      }
    >
      {({ isActive }) => (
        <>
          <span className={`flex h-8 w-12 items-center justify-center rounded-full transition-all duration-300 ${isActive ? 'scale-100 bg-brand-100' : 'scale-90'}`}>
            <Icon size={20} />
          </span>
          <span className="max-w-full truncate px-1">{item.label}</span>
          <Count n={count} dot />
        </>
      )}
    </NavLink>
  )
}

function SheetGroup({ title, items, counts }: { title: string; items: NavItem[]; counts: Counts }) {
  if (!items.length) return null
  return (
    <div className="mb-3">
      <p className="mb-1 px-1 text-[11px] font-semibold uppercase tracking-wider text-slate-400">{title}</p>
      <div className="grid grid-cols-2 gap-2">
        {items.map((n) => {
          const Icon = n.icon
          return (
            <NavLink
              key={n.to}
              to={n.to}
              end={n.end}
              className={({ isActive }) => `flex items-center gap-2.5 rounded-xl border px-3 py-3 text-sm font-semibold transition ${isActive ? 'border-primary bg-brand-50' : 'border-slate-200'}`}
            >
              <Icon size={18} className="text-slate-600" />
              <span className="flex-1 truncate">{n.label}</span>
              <Count n={n.badge ? counts[n.badge] : 0} />
            </NavLink>
          )
        })}
      </div>
    </div>
  )
}

function useClickOutside(open: boolean, close: () => void) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const h = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && close()
    const k = (e: KeyboardEvent) => e.key === 'Escape' && close()
    document.addEventListener('mousedown', h)
    document.addEventListener('keydown', k)
    return () => {
      document.removeEventListener('mousedown', h)
      document.removeEventListener('keydown', k)
    }
  }, [open, close])
  return ref
}

/** Puhelimen osionvaihto pudotusvalikkona. */
function WorkspaceMenu({ available, current, onPick }: { available: Workspace[]; current: Workspace | undefined; onPick: (w: Workspace) => void }) {
  const [open, setOpen] = useState(false)
  const ref = useClickOutside(open, () => setOpen(false))
  if (!current) return null
  const Icon = current.icon
  return (
    <div ref={ref} className="relative md:hidden">
      <button
        onClick={() => setOpen(!open)}
        disabled={available.length < 2}
        className="flex items-center gap-1.5 rounded-xl bg-black/15 px-3 py-1.5 text-sm font-semibold text-white transition active:scale-95"
        aria-expanded={open}
      >
        <Icon size={16} />
        {current.short}
        {available.length > 1 && <ChevronDown size={14} className={`transition ${open ? 'rotate-180' : ''}`} />}
      </button>
      {open && (
        <div className="animate-menu-in absolute left-0 top-11 z-50 w-56 rounded-2xl border border-slate-200 bg-white p-1.5 text-ink shadow-xl" style={{ transformOrigin: 'top left' }}>
          {available.map((w) => {
            const I = w.icon
            return (
              <button
                key={w.key}
                onClick={() => {
                  setOpen(false)
                  onPick(w)
                }}
                className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm font-semibold transition hover:bg-slate-50 ${w.key === current.key ? 'text-primary' : 'text-slate-600'}`}
              >
                <I size={18} />
                {w.label}
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}

function UserMenu({ name, image, roles, admin, onSignOut }: { name: string; image?: string | null; roles: Role[]; admin: boolean; onSignOut: () => void }) {
  const [open, setOpen] = useState(false)
  const ref = useClickOutside(open, () => setOpen(false))
  return (
    <div ref={ref} className="relative">
      <button
        onClick={() => setOpen(!open)}
        className="flex items-center gap-2 rounded-full py-1 pl-1 pr-2 transition hover:bg-white/15"
        aria-label="Käyttäjävalikko"
        aria-expanded={open}
      >
        <PersonAvatar name={name} image={image} size={34} />
        <ChevronDown size={14} className={`text-white transition ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <div className="animate-menu-in absolute right-0 top-11 z-50 w-64 rounded-2xl border border-slate-200 bg-white p-1.5 text-ink shadow-xl">
          <div className="px-3 py-2">
            <p className="truncate font-semibold">{name}</p>
            <p className="truncate text-xs text-slate-500">{roles.map((r) => ROLE_LABEL[r]).join(' · ')}</p>
          </div>
          <div className="my-1 h-px bg-slate-100" />
          {admin &&
            ADMIN.map((n) => {
              const Icon = n.icon
              return (
                <NavLink key={n.to} to={n.to} onClick={() => setOpen(false)} className="flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium text-slate-700 transition hover:bg-slate-50">
                  <Icon size={18} />
                  {n.label}
                </NavLink>
              )
            })}
          <button onClick={onSignOut} className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm font-medium text-rose-700 transition hover:bg-rose-50">
            <LogOut size={18} />
            Kirjaudu ulos
          </button>
        </div>
      )}
    </div>
  )
}
