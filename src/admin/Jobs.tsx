import { CalendarRange, CheckCircle2, ClipboardList, Clock, HardHat, PauseCircle, Plus, Search, UserX, X } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useOrg } from '../auth/AuthProvider'
import { PersonAvatar } from '../components/PersonAvatar'
import { Segmented } from '../components/Segmented'
import { JobStatusBadge, ReadinessBadge, UrgentBadge } from '../components/StatusBadge'
import { Avatar, Empty, Input, LinkButton, ListCard, PageHeader, Spinner, StatRow, StatTile } from '../components/ui'
import { addDays, fmtDate, fmtWeekday, isoDate, joinDot, mondayOf, place, type JobStatus } from '../lib/format'
import { supabase, type Tables } from '../lib/supabase'
import { useMembers, useRealtime } from './data'

type JobRow = Tables<'jobs'> & { job_visits: { assigned_to: string | null; visit_date: string; start_time: string | null; status: string }[]; job_extra_work: { status: string }[] }

// Vaiheet työn elinkaaren järjestyksessä. Laskutus hoidetaan Tarjouslaskennan puolella.
const FILTERS: { key: string; label: string; match: (j: JobRow) => boolean }[] = [
  { key: 'draft', label: 'Delegoimatta', match: (j) => j.status === 'draft' },
  { key: 'planned', label: 'Suunniteltu', match: (j) => j.status === 'scheduled' || j.status === 'in_progress' },
  { key: 'waiting', label: 'Odottaa', match: (j) => j.status === 'waiting' },
  { key: 'done', label: 'Valmiit', match: (j) => ['done', 'billable', 'invoiced'].includes(j.status) },
  { key: 'extra', label: 'Lisätyö hyväksyttävänä', match: (j) => j.job_extra_work.some((x) => x.status === 'pending') },
  { key: 'all', label: 'Kaikki', match: () => true },
]
const ACTIVE: JobStatus[] = ['draft', 'scheduled', 'in_progress', 'waiting']
const FINISHED: JobStatus[] = ['done', 'billable', 'invoiced']

export function Jobs() {
  const { orgId } = useOrg()
  const { members } = useMembers(orgId)
  const [params, setParams] = useSearchParams()
  const from = params.get('alku') ?? ''
  const to = params.get('loppu') ?? ''
  const worker = params.get('asentaja') ?? ''
  const filter = FILTERS.find((f) => f.key === params.get('tila')) ?? (from ? FILTERS[5] : FILTERS[1])
  const [jobs, setJobs] = useState<JobRow[] | null>(null)
  const [readiness, setReadiness] = useState<Map<string, string>>(new Map())
  const [q, setQ] = useState('')

  const load = useCallback(async () => {
    const sel = '*, job_visits(assigned_to, visit_date, start_time, status), job_extra_work(status)'
    const get = (statuses: JobStatus[]) =>
      supabase.from('jobs').select(sel).eq('organization_id', orgId).in('status', statuses).order('created_at', { ascending: false }).limit(1000)
    const [a, b] = await Promise.all([get(ACTIVE), get(FINISHED)])
    const rows = [...(a.data ?? []), ...(b.data ?? [])] as unknown as JobRow[]
    setJobs(rows)
    const ids = (a.data ?? []).map((j) => j.id)
    if (ids.length) {
      const { data: r } = await supabase.from('job_readiness').select('job_id, readiness').in('job_id', ids.slice(0, 200))
      setReadiness(new Map((r ?? []).map((x) => [x.job_id!, x.readiness!])))
    }
  }, [orgId])

  useEffect(() => {
    void load()
  }, [load])
  useRealtime('jobs-list', ['jobs', 'job_visits'], load)

  const byId = useMemo(() => new Map(members.map((m) => [m.user_id, m])), [members])
  const set = (patch: Record<string, string | null>) => {
    const p = new URLSearchParams(params)
    for (const [k, v] of Object.entries(patch)) if (v) p.set(k, v)
      else p.delete(k)
    setParams(p, { replace: true })
  }
  // Delegoimattomalla työllä ei ole päivää: päivän valinta näyttää silloin kaikki päivän työt.
  const pickDates = (a: string, b: string) => set({ alku: a || null, loppu: b || null, tila: a && filter.key === 'draft' ? 'all' : params.get('tila') })
  const pick = (key: string) => set({ tila: key, ...(key === 'draft' ? { alku: null, loppu: null } : {}) })

  const visitMatches = (v: JobRow['job_visits'][number], a: string, b: string) =>
    v.status !== 'cancelled' && (!a || v.visit_date >= a) && (!b || v.visit_date <= b) && (!worker || v.assigned_to === worker)
  const inScope = (j: JobRow, a = from, b = to) => (!a && !b && !worker) || j.job_visits.some((v) => visitMatches(v, a, b))
  const scoped = (jobs ?? []).filter((j) => inScope(j))
  const n = (key: string) => scoped.filter(FILTERS.find((f) => f.key === key)!.match).length
  const s = q.trim().toLowerCase()
  const shown = scoped.filter((j) => filter.match(j) && (!s || `${j.title} ${j.address} ${j.city} ${j.contact_name}`.toLowerCase().includes(s)))
  const dayCount = (a: string, b: string) => (jobs ?? []).filter((j) => filterForCount(j) && j.job_visits.some((v) => visitMatches(v, a, b))).length
  const filterForCount = (j: JobRow) => filter.key === 'draft' || filter.match(j)

  const liveVisits = (j: JobRow) => j.job_visits.filter((v) => v.status !== 'cancelled').sort((a, b) => (a.visit_date < b.visit_date ? 1 : -1))

  // Usean päivän rajauksessa (viikko tai oma väli) työt ryhmitellään päivittäin. Usean käynnin työ näkyy jokaisena käyntipäivänään.
  const groups = byDay()
  function byDay() {
    if (!from || from === to) return null
    const map = new Map<string, { j: JobRow; v: JobRow['job_visits'][number] }[]>()
    for (const j of shown)
      for (const v of j.job_visits)
        if (visitMatches(v, from, to)) {
          const day = map.get(v.visit_date) ?? []
          if (!day.some((x) => x.j.id === j.id)) day.push({ j, v })
          map.set(v.visit_date, day)
        }
    return [...map.entries()]
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([date, rows]) => ({ date, rows: rows.sort((a, b) => (a.v.start_time ?? '99').localeCompare(b.v.start_time ?? '99')) }))
  }

  const card = (j: JobRow, v: JobRow['job_visits'][number] | undefined, key: string) => {
    const who = v?.assigned_to ? byId.get(v.assigned_to) : undefined
    const n = liveVisits(j).length
    return (
      <ListCard
        key={key}
        to={`/hallinta/tyot/${j.id}`}
        leading={who ? <PersonAvatar name={who.full_name} image={who.avatar} color={who.color} /> : <Avatar tone="amber" icon={<HardHat size={18} />} />}
        title={j.title}
        meta={joinDot(place(j.address, j.city), j.contact_name)}
        trailing={
          <>
            <span className="flex flex-wrap justify-end gap-1">
              <UrgentBadge priority={j.priority} />
              <JobStatusBadge status={j.status} />
            </span>
            <span className="flex items-center gap-1 text-xs text-slate-500">
              {v && (
                <>
                  <Clock size={12} /> {joinDot(v.start_time?.slice(0, 5).replace(':', '.'), who?.full_name.split(' ')[0], !groups && fmtDate(v.visit_date), n > 1 && `${n} käyntikertaa`)}
                </>
              )}
            </span>
          </>
        }
      >
        <span className="mt-1.5 flex gap-1">
          <ReadinessBadge readiness={readiness.get(j.id)} jobStatus={j.status} />
        </span>
      </ListCard>
    )
  }

  return (
    <div>
      <PageHeader
        title="Työt"
        icon={<ClipboardList size={22} />}
        subtitle={from ? (from === to ? fmtWeekday(from) : `${fmtDate(from)}–${to ? fmtDate(to) : ''}`) : 'Kaikki päivät'}
        actions={
          <LinkButton to="/hallinta/tyot/uusi" variant="primary">
            <Plus size={16} /> Uusi työ
          </LinkButton>
        }
      />
      <StatRow>
        <StatTile icon={<UserX size={20} />} label="Delegoimatta" value={(jobs ?? []).filter(FILTERS[0].match).length} tone="amber" onClick={() => pick('draft')} active={filter.key === 'draft'} />
        <StatTile icon={<ClipboardList size={20} />} label="Suunniteltu" value={n('planned')} tone="brand" onClick={() => pick('planned')} active={filter.key === 'planned'} />
        <StatTile icon={<PauseCircle size={20} />} label="Odottaa" value={n('waiting')} sub="Osa puuttuu tai jatkokäynti" tone="rose" onClick={() => pick('waiting')} active={filter.key === 'waiting'} />
        <StatTile icon={<CheckCircle2 size={20} />} label="Valmiit" value={n('done')} tone="emerald" onClick={() => pick('done')} active={filter.key === 'done'} />
      </StatRow>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[220px_1fr]">
        <DateFilter from={from} to={to} onPick={pickDates} count={dayCount} />
        <div className="min-w-0">
          <div className="mb-4 flex flex-col gap-2 xl:flex-row xl:items-center">
            <div className="flex min-w-0 flex-wrap items-center gap-1.5">
              <Segmented label="Työn tila" size="sm" items={FILTERS.map((f) => ({ key: f.key, label: f.label }))} value={filter.key} onChange={pick} />
              {worker && (
                <button onClick={() => set({ asentaja: null })} className="flex items-center gap-1 rounded-xl bg-brand-100 px-3 py-2 text-sm font-semibold text-brand-700">
                  {byId.get(worker)?.full_name ?? 'Työntekijä'} <X size={14} />
                </button>
              )}
            </div>
            <div className="relative xl:ml-auto xl:w-60 xl:shrink-0">
              <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <Input className="pl-9" placeholder="Hae työtä, osoitetta tai asiakasta" value={q} onChange={(e) => setQ(e.target.value)} />
            </div>
          </div>

          {!jobs ? (
            <Spinner />
          ) : shown.length === 0 ? (
            <Empty title="Ei töitä tällä suodattimella" icon={<ClipboardList size={22} />} />
          ) : (
            groups ? (
              <div className="space-y-6">
                {groups.map((g) => (
                  <section key={g.date} aria-label={fmtWeekday(g.date)}>
                    <h2 className={`mb-2 flex items-center gap-2 border-b pb-1.5 font-bold first-letter:uppercase ${g.date === isoDate() ? 'border-primary text-primary' : 'border-slate-200'}`}>
                      {dayTitle(g.date)}
                      <span className="rounded-full bg-slate-200/70 px-2 text-xs leading-5 text-slate-600">{g.rows.length}</span>
                    </h2>
                    <div className="grid grid-cols-1 gap-2 2xl:grid-cols-2">{g.rows.map(({ j, v }) => card(j, v, `${j.id}-${g.date}`))}</div>
                  </section>
                ))}
              </div>
            ) : (
              <div className="stagger grid grid-cols-1 gap-2 2xl:grid-cols-2">
                {shown.slice(0, 300).map((j) => {
                  const live = liveVisits(j)
                  // Rajauksen mukainen käynti näytetään ensin, jotta kortin päivä vastaa valintaa.
                  return card(j, live.find((x) => visitMatches(x, from, to)) ?? live[0], j.id)
                })}
                {shown.length > 300 && <p className="text-sm text-slate-500">Näytetään 300 / {shown.length}. Rajaa päivällä tai haulla.</p>}
              </div>
            )
          )}
        </div>
      </div>
    </div>
  )
}

/** "Torstai 26.11." ja lisäksi Tänään / Huomenna. */
function dayTitle(d: string) {
  const label = new Date(d + 'T00:00:00').toLocaleDateString('fi-FI', { weekday: 'long', day: 'numeric', month: 'numeric' })
  return d === isoDate() ? `Tänään · ${label}` : d === addDays(isoDate(), 1) ? `Huomenna · ${label}` : label
}

/** Päiväsuodatin: yksi napautus päivään, viikkoon tai vapaaseen väliin. */
function DateFilter({ from, to, onPick, count }: { from: string; to: string; onPick: (from: string, to: string) => void; count: (from: string, to: string) => number }) {
  const today = isoDate()
  const week = mondayOf(today)
  const next = addDays(week, 7)
  const item = (label: string, a: string, b: string) => {
    const active = from === a && to === b
    const c = a ? count(a, b) : 0
    return (
      <button
        key={label}
        onClick={() => onPick(active && a ? '' : a, active && a ? '' : b)}
        aria-pressed={active}
        className={`flex shrink-0 items-center justify-between gap-2 rounded-xl px-3 text-left font-semibold transition-all duration-200 active:scale-[0.98] py-2.5 text-sm ${
          active ? 'bg-primary text-white' : 'text-slate-700 hover:bg-brand-50'
        }`}
      >
        <span className="whitespace-nowrap">{label}</span>
        {c > 0 && <span className={`rounded-full px-1.5 text-xs leading-5 ${active ? 'bg-white/25' : 'bg-slate-100 text-slate-600'}`}>{c}</span>}
      </button>
    )
  }
  const custom = !!from && from !== to && !(from === week && to === addDays(week, 6)) && !(from === next && to === addDays(next, 6))
  return (
    <aside aria-label="Päiväsuodatin" className="self-start rounded-2xl border border-slate-200/80 bg-white p-2 lg:sticky lg:top-20">
      <div className="flex gap-1 overflow-x-auto lg:flex-col">
        {item('Kaikki päivät', '', '')}
        {item('Tänään', today, today)}
        {item('Huomenna', addDays(today, 1), addDays(today, 1))}
        {item('Tämä viikko', week, addDays(week, 6))}
        {item('Ensi viikko', next, addDays(next, 6))}
      </div>
      <div className={`mt-1 space-y-1.5 border-t border-slate-100 px-2 py-2 ${custom ? 'rounded-lg bg-brand-50' : ''}`}>
        <p className="flex items-center gap-1.5 text-sm font-semibold text-slate-700">
          <CalendarRange size={14} /> Oma aikaväli
        </p>
        <div className="grid grid-cols-2 gap-1.5 lg:grid-cols-1">
          <Input type="date" aria-label="Aikavälin alku" value={from} onChange={(e) => onPick(e.target.value, to && to >= e.target.value ? to : e.target.value)} />
          <Input type="date" aria-label="Aikavälin loppu" value={to} min={from} onChange={(e) => onPick(from && from <= e.target.value ? from : e.target.value, e.target.value)} />
        </div>
      </div>
    </aside>
  )
}
