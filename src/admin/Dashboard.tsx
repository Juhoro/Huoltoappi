import { CalendarCheck2, CircleCheckBig, Hammer, Hourglass, LayoutDashboard, MapPin, Plus, PlusCircle, RotateCcw, Timer, UserRoundX, UsersRound } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useOrg } from '../auth/AuthProvider'
import { JobMap, type MapJob, type MapPerson } from '../components/JobMap'
import { PersonAvatar } from '../components/PersonAvatar'
import { JobStatusBadge, ReadinessBadge, UrgentBadge, WorkPill } from '../components/StatusBadge'
import { LinkButton, PageHeader, Spinner, StatTile } from '../components/ui'
import { byVisitTime, fmtAge, fmtMinutes, isoDate, STALE_LOCATION_MIN, visitMinutes, visitRange } from '../lib/format'
import { supabase } from '../lib/supabase'
import { useMembers, useRealtime } from './data'

type OpenRow = { id: string; status: string; job_visits: { assigned_to: string | null; status: string }[]; job_extra_work: { status: string }[] }
type VisitRow = {
  id: string
  assigned_to: string | null
  start_time: string | null
  duration_minutes: number | null
  sort: number
  status: string
  job: { id: string; title: string; address: string | null; city: string | null; lat: number | null; lng: number | null; status: string; priority: string; estimated_hours: number | null } | null
}
const FINISHED = ['done', 'billable', 'invoiced']
const visitDone = (v: VisitRow) => v.status === 'done' || FINISHED.includes(v.job?.status ?? '')

export function Dashboard() {
  const { orgId } = useOrg()
  const { members } = useMembers(orgId)
  const [visits, setVisits] = useState<VisitRow[] | null>(null)
  const [people, setPeople] = useState<MapPerson[]>([])
  const [working, setWorking] = useState<Set<string>>(new Set())
  const [readiness, setReadiness] = useState<Map<string, string>>(new Map())
  const [times, setTimes] = useState<Map<string, { minutes: number; running: boolean }>>(new Map())
  const [jobs, setJobs] = useState<OpenRow[]>([])
  const [params, setParams] = useSearchParams()
  const worker = params.get('asentaja')
  const today = isoDate()

  const load = useCallback(async () => {
    const [v, loc, prof, open, sh] = await Promise.all([
      supabase
        .from('job_visits')
        .select('id, assigned_to, start_time, duration_minutes, sort, status, job:jobs(id, title, address, city, lat, lng, status, priority, estimated_hours)')
        .eq('organization_id', orgId)
        .eq('visit_date', today)
        .neq('status', 'cancelled')
        .order('sort'),
      supabase.from('latest_locations').select('*').eq('organization_id', orgId),
      supabase.from('profiles').select('id, full_name, color, avatar'),
      supabase.from('jobs').select('id, status, job_visits(assigned_to, status), job_extra_work(status)').eq('organization_id', orgId).in('status', ['draft', 'scheduled', 'in_progress', 'waiting', 'done']),
      supabase.from('shifts').select('user_id').eq('organization_id', orgId).is('ended_at', null),
    ])
    const rows = ((v.data ?? []) as unknown as VisitRow[]).sort(byVisitTime)
    setVisits(rows)
    setWorking(new Set((sh.data ?? []).map((s) => s.user_id)))
    const pmap = new Map((prof.data ?? []).map((p) => [p.id, p]))
    setPeople(
      (loc.data ?? [])
        .filter((l) => l.lat !== null && l.lng !== null && l.recorded_at)
        .map((l) => ({
          user_id: l.user_id!,
          name: pmap.get(l.user_id!)?.full_name ?? '?',
          color: pmap.get(l.user_id!)?.color ?? '#0e7490',
          avatar: pmap.get(l.user_id!)?.avatar ?? null,
          lat: l.lat!,
          lng: l.lng!,
          recorded_at: l.recorded_at!,
          shift_open: !!l.shift_open,
          accuracy: l.accuracy,
        }))
        // Työpäivänsä päättäneen sijaintia ei näytetä kartalla.
        .filter((p) => p.shift_open),
    )
    setJobs((open.data ?? []) as unknown as OpenRow[])
    const ids = rows.map((r) => r.job?.id).filter(Boolean) as string[]
    if (ids.length) {
      const [r, t] = await Promise.all([
        supabase.from('job_readiness').select('job_id, readiness').in('job_id', ids),
        supabase.from('job_time_totals').select('job_id, minutes, running').in('job_id', ids),
      ])
      setReadiness(new Map((r.data ?? []).map((x) => [x.job_id!, x.readiness!])))
      setTimes(new Map((t.data ?? []).map((x) => [x.job_id!, { minutes: Number(x.minutes ?? 0), running: !!x.running }])))
    }
  }, [orgId, today])

  useEffect(() => {
    void load()
    const i = setInterval(load, 60_000) // päivittää myös sijaintien iän
    return () => clearInterval(i)
  }, [load])
  useRealtime('dashboard', ['jobs', 'job_visits', 'location_pings', 'time_entries', 'material_picks'], load)

  if (!visits) return <Spinner />

  // Työntekijäsuodatus: kartta, luvut ja listat vain valitun työntekijän töistä.
  const pickWorker = (id: string) => setParams(worker === id ? {} : { asentaja: id }, { replace: true })
  const selected = worker ? members.find((m) => m.user_id === worker) : undefined
  const shownVisits = worker ? visits.filter((v) => v.assigned_to === worker) : visits
  const shownJobs = worker ? jobs.filter((j) => j.job_visits.some((v) => v.assigned_to === worker && v.status !== 'cancelled')) : jobs
  const count = (status: string) => shownJobs.filter((j) => j.status === status).length
  const extra = shownJobs.filter((j) => j.job_extra_work.some((x) => x.status === 'pending')).length
  const doneToday = shownVisits.filter(visitDone).length
  const q = worker ? `&asentaja=${worker}` : ''

  const mapJobs: MapJob[] = shownVisits
    .filter((v) => v.job?.lat && v.job?.lng)
    .map((v) => ({
      id: v.job!.id,
      title: v.job!.title,
      address: v.job!.address,
      lat: v.job!.lat!,
      lng: v.job!.lng!,
      status: v.job!.status,
      assignee: members.find((i) => i.user_id === v.assigned_to)?.full_name,
    }))

  const team = members
    .filter((m) => (m.active && m.roles.includes('installer')) || visits.some((v) => v.assigned_to === m.user_id))
    // Töissä olevat ensin, muuten aakkosjärjestys säilyy.
    .sort((a, b) => Number(working.has(b.user_id)) - Number(working.has(a.user_id)))
  const atWork = team.filter((m) => working.has(m.user_id)).length
  const unassignedToday = visits.filter((v) => !v.assigned_to)

  return (
    <div>
      <PageHeader
        icon={<LayoutDashboard size={22} />}
        title="Tilannekuva"
        subtitle={new Date().toLocaleDateString('fi-FI', { weekday: 'long', day: 'numeric', month: 'long' })}
        actions={
          <LinkButton to="/hallinta/tyot/uusi" variant="primary">
            <Plus size={16} /> Uusi työ
          </LinkButton>
        }
      />

      <div className="-mx-4 mb-5 flex gap-3 overflow-x-auto px-4 pb-1 sm:mx-0 sm:grid sm:grid-cols-3 sm:overflow-visible sm:px-0 xl:grid-cols-5">
        <StatTile icon={<CalendarCheck2 size={20} />} tone="brand" label="Työt tänään" value={shownVisits.length} sub={`${doneToday} valmiina`} to={`/hallinta/tyot?tila=all&alku=${today}&loppu=${today}${q}`} />
        {worker ? (
          <StatTile icon={<CircleCheckBig size={20} />} tone="sky" label="Suunniteltu" value={count('scheduled') + count('in_progress')} to={`/hallinta/tyot?tila=planned${q}`} />
        ) : (
          <StatTile icon={<UserRoundX size={20} />} tone="amber" label="Delegoimatta" value={count('draft')} to="/hallinta/suunnittelu" />
        )}
        <StatTile icon={<Hammer size={20} />} tone="emerald" label="Käynnissä nyt" value={count('in_progress')} to={`/hallinta/tyot?tila=planned${q}`} />
        <StatTile icon={<Hourglass size={20} />} tone="rose" label="Odottaa" value={count('waiting')} to={`/hallinta/tyot?tila=waiting${q}`} />
        <StatTile icon={<PlusCircle size={20} />} tone="violet" label="Lisätyöt" value={extra} sub="Hyväksyttävänä" to={`/hallinta/tyot?tila=extra${q}`} />
      </div>

      {worker && (
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border-2 border-primary bg-brand-50 px-4 py-3">
          <span className="flex items-center gap-3">
            <PersonAvatar name={selected?.full_name ?? ''} image={selected?.avatar} color={selected?.color} size={40} />
            <span>
              <span className="block text-xs font-medium text-slate-600">Näytetään vain:</span>
              <span className="block text-lg font-bold leading-tight">{selected?.full_name ?? 'työntekijä'}</span>
            </span>
          </span>
          <button
            type="button"
            className="tap flex items-center gap-2 rounded-xl bg-primary px-5 font-bold text-white shadow-md transition hover:bg-primary-hover active:scale-95"
            onClick={() => setParams({}, { replace: true })}
          >
            <RotateCcw size={18} /> Näytä kaikki
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-[1fr_440px]">
        <div className="order-2 min-w-0 xl:order-none">
          <JobMap jobs={mapJobs} people={worker ? people.filter((p) => p.user_id === worker) : people} jobLink={(id) => `/hallinta/tyot/${id}`} height={560} />
          <p className="mt-1.5 text-xs text-slate-500">Sijainti näkyy vain töissä olevilta asentajilta. Harmaa kuva = sijainti yli {STALE_LOCATION_MIN} min vanha.</p>
        </div>
        <section aria-label="Asentajien tilanne" className="order-1 min-w-0 xl:order-none">
          <div className="mb-3 flex items-center justify-between gap-3">
            <h2 className="flex items-center gap-2 text-lg font-bold">
              <UsersRound size={20} className="text-brand-700" /> Asentajien tilanne
            </h2>
            <span className="rounded-full bg-white px-3 py-1 text-sm font-semibold text-slate-700 ring-1 ring-slate-200">
              {atWork}/{team.length} töissä
            </span>
          </div>
          <div className="flex flex-col">
            {team.map((m) => {
              const hidden = !!worker && worker !== m.user_id
              return (
                // Valittu nousee ylimmäksi; muut häivytetään ja kutistetaan pois liukuvasti.
                <div
                  key={m.user_id}
                  aria-hidden={hidden}
                  style={{ order: worker === m.user_id ? -1 : 0 }}
                  className={`grid transition-[grid-template-rows,opacity,margin] duration-300 ease-out ${hidden ? 'pointer-events-none mb-0 grid-rows-[0fr] opacity-0' : 'mb-3 grid-rows-[1fr] opacity-100'}`}
                >
                  <div className="min-h-0 overflow-hidden p-0.5">
              <WorkerCard
                name={m.full_name}
                avatar={m.avatar}
                color={m.color}
                working={working.has(m.user_id)}
                location={people.find((p) => p.user_id === m.user_id)}
                visits={visits.filter((v) => v.assigned_to === m.user_id)}
                readiness={readiness}
                times={times}
                selected={worker === m.user_id}
                onPick={() => pickWorker(m.user_id)}
              />
                  </div>
                </div>
              )
            })}
            {!worker && unassignedToday.length > 0 && (
              <div className="overflow-hidden rounded-2xl border border-amber-300 bg-white">
                <p className="flex items-center gap-2 bg-amber-50 px-4 py-3 font-bold text-amber-900">
                  <UserRoundX size={18} /> Ilman asentajaa
                </p>
                <VisitList visits={unassignedToday} readiness={readiness} times={times} />
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  )
}

type Times = Map<string, { minutes: number; running: boolean }>

function WorkerCard({
  name,
  avatar,
  color,
  working,
  location,
  visits,
  readiness,
  times,
  selected,
  onPick,
}: {
  name: string
  avatar: string | null
  color: string
  working: boolean
  location?: MapPerson
  visits: VisitRow[]
  readiness: Map<string, string>
  times: Times
  selected: boolean
  onPick: () => void
}) {
  const done = visits.filter(visitDone).length
  const stale = location && Date.now() - new Date(location.recorded_at).getTime() > STALE_LOCATION_MIN * 60000
  return (
    <article className={`overflow-hidden rounded-2xl border bg-white transition ${selected ? 'border-primary shadow-[0_14px_30px_-16px_var(--primary)] ring-2 ring-primary' : 'border-slate-200'}`}>
      <button type="button" aria-pressed={selected} aria-label={`Suodata: ${name}`} onClick={onPick} className="flex w-full items-center gap-3 px-4 py-3 text-left transition hover:bg-brand-50">
        <PersonAvatar name={name} image={avatar} color={color} size={44} />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-base font-bold leading-tight">{name}</span>
          <span className="mt-0.5 flex items-center gap-1 text-xs text-slate-500">
            {location ? (
              <span className={`flex items-center gap-1 ${stale ? 'text-amber-700' : ''}`}>
                <MapPin size={12} /> Sijainti {fmtAge(location.recorded_at)}
              </span>
            ) : working ? (
              'Ei sijaintia'
            ) : null}
          </span>
        </span>
        <WorkPill working={working} />
      </button>
      {visits.length > 0 ? (
        <>
          <div className="flex items-center gap-3 border-t border-slate-100 px-4 py-2">
            <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-100">
              <span className="block h-full rounded-full bg-emerald-500 transition-[width]" style={{ width: `${(done / visits.length) * 100}%` }} />
            </span>
            <span className="whitespace-nowrap text-xs font-semibold text-slate-600">
              {done}/{visits.length} valmiina
            </span>
          </div>
          {/* Työlista vain avatulla asentajalla; avautuu ja sulkeutuu liukuen. */}
          <div aria-hidden={!selected} className={`grid transition-[grid-template-rows,opacity] duration-300 ease-out ${selected ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0'}`}>
            <div className="min-h-0 overflow-hidden">
              <VisitList visits={visits} readiness={readiness} times={times} />
            </div>
          </div>
        </>
      ) : (
        <p className="border-t border-slate-100 px-4 py-2.5 text-sm text-slate-400">Ei töitä tänään</p>
      )}
    </article>
  )
}

/** Päivän työt: kello | työ ja osoite | tila, aina samoissa kohdissa. */
function VisitList({ visits, readiness, times }: { visits: VisitRow[]; readiness: Map<string, string>; times: Times }) {
  return (
    <ol className="divide-y divide-slate-100 border-t border-slate-100">
      {visits.map((v) => {
        if (!v.job) return null
        const j = v.job
        const done = visitDone(v)
        const start = visitRange(v.start_time, visitMinutes(v.duration_minutes, j.estimated_hours))?.split('–')[0]
        const time = times.get(j.id)
        const ready = readiness.get(j.id)
        const notes = !done && (j.priority === 'urgent' || (ready && !['ready', 'no_materials'].includes(ready)))
        return (
          <li key={v.id}>
            <Link to={`/hallinta/tyot/${j.id}`} className="grid grid-cols-[46px_1fr_auto] items-start gap-x-3 px-4 py-2.5 transition hover:bg-slate-50">
              <span className={`pt-px text-sm font-bold tabular-nums ${done ? 'text-slate-400' : 'text-brand-700'}`}>{start ?? '–'}</span>
              <span className="min-w-0">
                <span className={`block text-sm font-semibold leading-snug ${done ? 'text-slate-500' : ''}`}>{j.title}</span>
                <span className="block truncate text-xs text-slate-500">{j.address}</span>
                {notes && (
                  <span className="mt-1 flex flex-wrap gap-1">
                    <UrgentBadge priority={j.priority} />
                    <ReadinessBadge readiness={ready} jobStatus={j.status} />
                  </span>
                )}
              </span>
              <span className="flex flex-col items-end gap-1">
                <JobStatusBadge status={j.status} />
                {time && time.minutes > 0 && (
                  <span className={`flex items-center gap-1 text-xs ${time.running ? 'font-semibold text-emerald-700' : 'text-slate-500'}`}>
                    <Timer size={12} /> {fmtMinutes(time.minutes)}
                  </span>
                )}
              </span>
            </Link>
          </li>
        )
      })}
    </ol>
  )
}
