import { Check, ChevronRight, MapPin, Navigation, Phone, Sunrise, Timer } from 'lucide-react'
import { Link } from 'react-router-dom'
import { useOrg } from '../auth/AuthProvider'
import { JobStatusBadge, ReadinessBadge, UrgentBadge } from '../components/StatusBadge'
import { Empty, ErrorBox, Notice, Spinner } from '../components/ui'
import { addDays, fmtWeekday, isoDate, place, visitMinutes, visitRange } from '../lib/format'
import { mapsUrl, useMyVisits, type MyVisit } from './data'
import { useInstaller } from './InstallerLayout'

export function Today() {
  const { userId } = useOrg()
  const { visits, offline, error } = useMyVisits(userId)
  const { shift, timer } = useInstaller()
  const today = isoDate()

  if (error) return <ErrorBox error={error} />
  if (!visits) return <Spinner />

  const isDone = (v: MyVisit) => ['done', 'billable', 'invoiced'].includes(v.job.status)
  // Välimuistista (ilman verkkoa) ei näytetä eilisiä valmiita. Sama työ vain kerran, vaikka käyntejä olisi useita.
  const done = visits.filter((v, i) => isDone(v) && !!v.job.completed_at && isoDate(new Date(v.job.completed_at)) === today && visits.findIndex((x) => x.job.id === v.job.id) === i)
  // Sama työ näkyy kerran: tämän päivän käynti ensin, muuten aikaisin (vanhat tuplat eivät toistu listassa).
  const order = (v: MyVisit) => (v.visit_date === today ? '0' : v.visit_date < today ? '2' + v.visit_date : '1' + v.visit_date)
  const open = [...visits.filter((v) => !isDone(v))].sort((a, b) => order(a).localeCompare(order(b))).filter((v, i, all) => all.findIndex((x) => x.job.id === v.job.id) === i)
  const overdue = open.filter((v) => v.visit_date < today)
  const todays = open.filter((v) => v.visit_date === today).sort((a, b) => (a.start_time ?? '99').localeCompare(b.start_time ?? '99'))
  const tomorrow = open.filter((v) => v.visit_date === addDays(today, 1))
  const later = open.filter((v) => v.visit_date > addDays(today, 1))

  return (
    <div className="space-y-5">
      {!shift.loading && !shift.shiftOpen && (
        <button
          type="button"
          onClick={() => void shift.start()}
          className="tap group flex w-full items-center gap-4 rounded-3xl bg-emerald-700 p-4 text-left text-white shadow-[0_10px_24px_-12px_#047857] transition-all duration-200 active:scale-[0.98]"
        >
          <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-white/15 transition-transform duration-300 group-active:scale-90">
            <Sunrise size={26} />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-xl font-bold leading-tight">Aloita päivä</span>
            <span className="block text-sm text-white/80">
              {todays.length ? `${todays.length} ${todays.length === 1 ? 'työ' : 'työtä'} tänään` : 'Ei töitä tälle päivälle'}
            </span>
          </span>
          <ChevronRight size={22} className="transition-transform duration-200 group-hover:translate-x-0.5" />
        </button>
      )}
      {timer.active && (
        <Link to={`/asentaja/tyo/${timer.active.jobId}`} className="flex items-center gap-4 rounded-3xl bg-amber-100 p-4 text-amber-950 transition active:scale-[0.98]">
          <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-amber-400/40">
            <Timer size={24} />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-medium">Työ käynnissä · {timer.elapsedLabel}</span>
            <span className="block truncate text-lg font-bold">{timer.active.jobTitle}</span>
          </span>
          <ChevronRight size={22} />
        </Link>
      )}
      {offline && <Notice tone="warn">Näytetään viimeksi ladattu työlista (ei verkkoyhteyttä).</Notice>}

      <Section title={`Tänään · ${fmtWeekday(today)}`} visits={todays} emptyText="Ei töitä tälle päivälle." numbered />
      {overdue.length > 0 && <Section title="Kesken aiemmilta päiviltä" visits={overdue} />}
      {done.length > 0 && <Section title="Tänään valmistuneet" visits={done} />}
      {tomorrow.length > 0 && <Section title={`Huomenna · ${fmtWeekday(addDays(today, 1))}`} visits={tomorrow} muted />}
      {later.length > 0 && <Section title="Tulossa" visits={later} muted />}
    </div>
  )
}

function Section({ title, visits, emptyText, muted, numbered }: { title: string; visits: MyVisit[]; emptyText?: string; muted?: boolean; numbered?: boolean }) {
  return (
    <section>
      <h2 className="mb-2.5 flex items-center gap-2 text-sm font-bold text-slate-600">
        {title}
        {visits.length > 0 && <span className="rounded-md bg-slate-200/70 px-1.5 text-xs leading-5 text-slate-600">{visits.length}</span>}
      </h2>
      {visits.length === 0 ? (
        <Empty title={emptyText ?? 'Ei töitä'} />
      ) : (
        <ol className="stagger space-y-3">
          {visits.map((v, i) => (
            <VisitCard key={v.id} v={v} n={numbered ? i + 1 : null} muted={muted} />
          ))}
        </ol>
      )}
    </section>
  )
}

function VisitCard({ v, n, muted }: { v: MyVisit; n: number | null; muted?: boolean }) {
  const j = v.job
  const range = visitRange(v.start_time, visitMinutes(v.duration_minutes, j.estimated_hours))
  const done = ['done', 'billable', 'invoiced'].includes(j.status)
  const [start, end] = range?.split('–') ?? []
  return (
    <li className={`overflow-hidden rounded-3xl bg-white shadow-[0_0_0_1px_rgba(15,23,42,0.06),0_8px_20px_-14px_rgba(15,23,42,0.25)] transition ${done ? 'opacity-75' : ''} ${muted ? 'opacity-85' : ''}`}>
      <Link to={`/asentaja/tyo/${j.id}`} className="flex gap-3.5 p-4 transition active:bg-slate-50">
        <span className={`flex w-14 shrink-0 flex-col items-center justify-center rounded-2xl py-2 ${done ? 'bg-emerald-50 text-emerald-700' : 'bg-brand-50 text-brand-700'}`}>
          {done ? (
            <Check size={24} strokeWidth={3} />
          ) : start ? (
            <>
              <span className="text-base font-bold leading-none tabular-nums">{start}</span>
              {end && <span className="mt-1 text-[11px] leading-none opacity-70 tabular-nums">{end}</span>}
            </>
          ) : (
            <span className="text-lg font-bold">{n ?? '–'}</span>
          )}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-lg font-bold leading-snug">{j.title}</span>
          <span className="mt-0.5 flex items-center gap-1 text-sm text-slate-500">
            <MapPin size={14} className="shrink-0" />
            <span className="truncate">{place(j.address, j.city)}</span>
          </span>
          <span className="mt-2 flex flex-wrap gap-1.5">
            <UrgentBadge priority={j.priority} />
            <JobStatusBadge status={j.status} />
            <ReadinessBadge readiness={v.readiness} jobStatus={j.status} />
          </span>
          {j.status === 'waiting' && j.waiting_reason && <span className="mt-1.5 block text-sm text-rose-700">{j.waiting_reason}</span>}
        </span>
        <ChevronRight size={20} className="mt-1 shrink-0 self-center text-slate-300" />
      </Link>
      {!done && (
        <div className="grid grid-cols-2 gap-2 px-4 pb-4">
          <a href={mapsUrl(j.address, j.city)} target="_blank" rel="noreferrer" className="tap flex items-center justify-center gap-2 rounded-2xl bg-slate-100 font-semibold text-ink transition active:scale-[0.97]">
            <Navigation size={18} /> Navigoi
          </a>
          {j.contact_phone ? (
            <a href={`tel:${j.contact_phone.replace(/\s/g, '')}`} className="tap flex items-center justify-center gap-2 rounded-2xl bg-slate-100 font-semibold text-ink transition active:scale-[0.97]">
              <Phone size={18} /> Soita
            </a>
          ) : (
            <span className="tap flex items-center justify-center rounded-2xl bg-slate-50 text-sm text-slate-400">Ei puhelinta</span>
          )}
        </div>
      )}
    </li>
  )
}
