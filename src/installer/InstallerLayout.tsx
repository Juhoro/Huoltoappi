import { Briefcase, ClipboardList, Package, Timer, UserRound, type LucideIcon } from 'lucide-react'
import { useRef } from 'react'
import { NavLink, Outlet, useLocation, useOutletContext } from 'react-router-dom'
import { useOrg } from '../auth/AuthProvider'
import { PersonAvatar } from '../components/PersonAvatar'
import { Indicator, useIndicator } from '../components/Segmented'
import { OfflineStatus } from '../components/OfflineStatus'
import { useShift } from './useShift'
import { useActiveTimer } from './useTimer'

type Ctx = { shift: ReturnType<typeof useShift>; timer: ReturnType<typeof useActiveTimer> }
export const useInstaller = () => useOutletContext<Ctx>()

/** Asentajan mobiilinäkymä. Toimisto-oikeuksilla yläpalkissa on siirtymä toimistopuolelle. */
export function InstallerLayout() {
  const { orgId, userId, profile, perms } = useOrg()
  const shift = useShift(orgId, userId)
  const timer = useActiveTimer()
  const location = useLocation()
  const tabsRef = useRef<HTMLDivElement>(null)
  const tabBox = useIndicator(tabsRef, '[data-tab-active="true"]', location.pathname)
  const officeHome = perms.dispatch ? '/hallinta' : perms.quote ? '/hallinta/tarjoukset' : '/hallinta/asiakkaat'

  return (
    <div className="mx-auto flex min-h-screen max-w-xl flex-col">
      <header className="sticky top-0 z-20 bg-primary px-4 pb-3 pt-3 text-white shadow-[0_6px_16px_-10px_rgba(15,23,42,0.5)]">
        <div className="flex items-center justify-between gap-3">
          <PersonAvatar name={profile?.full_name ?? ''} image={profile?.avatar} size={36} />
          <div className="min-w-0 flex-1">
            <p className="text-xs text-white/75">{new Date().toLocaleDateString('fi-FI', { weekday: 'long', day: 'numeric', month: 'numeric' })}</p>
            <p className="truncate font-bold">{profile?.full_name}</p>
          </div>
          <div className="flex items-center gap-2 text-xs">
            {timer.active && (
              <span className="flex items-center gap-1 rounded-lg bg-amber-300 px-2 py-1.5 font-semibold leading-none text-ink">
                <Timer size={14} /> {timer.elapsedLabel}
              </span>
            )}
            <span
              className={`flex items-center gap-1.5 rounded-lg px-2 py-1.5 font-semibold leading-none transition ${shift.shiftOpen ? 'bg-emerald-300 text-ink' : 'bg-black/20 text-white'}`}
            >
              <span className={`h-1.5 w-1.5 rounded-full ${shift.shiftOpen ? 'animate-pulse bg-ink' : 'bg-white'}`} />
              {shift.shiftOpen ? 'Töissä' : 'Ei töissä'}
            </span>
            {perms.office && (
              <NavLink to={officeHome} className="flex items-center gap-1.5 rounded-lg bg-black/20 px-2 py-1.5 font-semibold leading-none text-white transition hover:bg-black/30 active:scale-95">
                <Briefcase size={14} /> Toimisto
              </NavLink>
            )}
          </div>
        </div>
      </header>
      <div className="px-4 pt-3">
        <OfflineStatus />
      </div>
      <main className="flex-1 px-4 pb-28 pt-3">
        <div key={location.pathname} className="animate-page-in">
          <Outlet context={{ shift, timer } satisfies Ctx} />
        </div>
      </main>
      <nav className="safe-bottom fixed inset-x-0 bottom-0 z-20 border-t border-slate-200/70 bg-white/90 backdrop-blur-md">
        <div ref={tabsRef} className="relative mx-auto grid max-w-xl grid-cols-3">
          <Indicator box={tabBox} className="rounded-full bg-brand-100" />
          <Tab to="/asentaja" end icon={ClipboardList} label="Tänään" />
          <Tab to="/asentaja/tukku" icon={Package} label="Tukku" />
          <Tab to="/asentaja/mina" icon={UserRound} label="Työpäivä" />
        </div>
      </nav>
    </div>
  )
}

function Tab({ to, icon: Icon, label, end }: { to: string; icon: LucideIcon; label: string; end?: boolean }) {
  return (
    <NavLink to={to} end={end} className={({ isActive }) => `tap relative flex flex-col items-center justify-center gap-0.5 py-2 text-xs font-semibold transition-colors duration-200 ${isActive ? 'text-primary' : 'text-slate-500'}`}>
      {({ isActive }) => (
        <>
          <span data-tab-active={isActive} className={`flex h-8 w-14 items-center justify-center transition-transform duration-300 ${isActive ? 'scale-105' : 'scale-95'}`}>
            <Icon size={22} strokeWidth={isActive ? 2.4 : 2} />
          </span>
          {label}
        </>
      )}
    </NavLink>
  )
}
