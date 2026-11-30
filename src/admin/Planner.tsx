import { CalendarDays, RotateCcw } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useOrg } from '../auth/AuthProvider'
import { PersonAvatar } from '../components/PersonAvatar'
import { JobStatusBadge, UrgentBadge } from '../components/StatusBadge'
import { Button, ErrorBox, Field, Input, Modal, Notice, PageHeader, Select, Spinner } from '../components/ui'
import {
  addDays,
  byVisitTime,
  errorMessage,
  fmtDate,
  fmtWeekday,
  isoDate,
  joinDot,
  minToInput,
  mondayOf,
  overlappingIds,
  timeToMin,
  visitMinutes,
  visitRange,
} from '../lib/format'
import { supabase } from '../lib/supabase'
import { useMembers, useRealtime, type Member } from './data'

type Visit = {
  id: string
  job_id: string
  assigned_to: string | null
  visit_date: string
  start_time: string | null
  duration_minutes: number | null
  sort: number
  status: string
  job: { title: string; status: string; priority: string; city: string | null; estimated_hours: number | null } | null
}
type OpenJob = { id: string; title: string; status: string; priority: string; city: string | null; waiting_reason: string | null; estimated_hours: number | null; /** aiemmat käyntikerrat */ done: number }

type Dragged = { kind: 'job'; jobId: string } | { kind: 'visit'; visitId: string; jobId: string }

const DURATIONS = [30, 60, 90, 120, 180, 240, 300, 360, 480]
const durLabel = (m: number) => (m < 60 ? `${m} min` : `${(m / 60).toString().replace('.', ',')} h`)
const minutesOf = (v: Visit) => visitMinutes(v.duration_minutes, v.job?.estimated_hours)
const startLabel = (v: Visit) => visitRange(v.start_time, minutesOf(v))?.split('–')[0] ?? null

/**
 * Viikkosuunnittelu kellonajoilla. Vedä työ asentajan päivälle (saa seuraavan vapaan ajan),
 * napsauta käyntiä muuttaaksesi aikaa/kestoa. Kosketusnäytöllä: valitse työ ja napauta asentajaa.
 * Puhelimessa näytetään yksi päivä kerrallaan.
 */
export function Planner() {
  const { orgId } = useOrg()
  const { installers } = useMembers(orgId)
  const [week, setWeek] = useState(mondayOf(isoDate()))
  const [day, setDay] = useState(isoDate())
  const [visits, setVisits] = useState<Visit[] | null>(null)
  const [open, setOpen] = useState<OpenJob[]>([])
  const [overdue, setOverdue] = useState<Visit[]>([])
  const [overList, setOverList] = useState(false)
  const [selected, setSelected] = useState<Dragged | null>(null)
  const [editing, setEditing] = useState<Visit | null>(null)
  const [error, setError] = useState<string | null>(null)
  const days = Array.from({ length: 6 }, (_, i) => addDays(week, i)) // ma–la
  const mobileDay = days.includes(day) ? day : days[0]
  const today = isoDate()

  const load = useCallback(async () => {
    const fields = 'id, job_id, assigned_to, visit_date, start_time, duration_minutes, sort, status, job:jobs(title, status, priority, city, estimated_hours)'
    const [v, j, o] = await Promise.all([
      supabase.from('job_visits').select(fields).eq('organization_id', orgId).gte('visit_date', week).lte('visit_date', addDays(week, 6)).neq('status', 'cancelled'),
      supabase
        .from('jobs')
        .select('id, title, status, priority, city, waiting_reason, estimated_hours, job_visits(status)')
        .eq('organization_id', orgId)
        .in('status', ['draft', 'waiting', 'scheduled', 'in_progress']),
      supabase.from('job_visits').select(fields).eq('organization_id', orgId).eq('status', 'planned').lt('visit_date', mondayOf(isoDate())).order('visit_date').limit(100),
    ])
    const err = v.error ?? j.error ?? o.error
    if (err) setError(errorMessage(err))
    setVisits((v.data ?? []) as unknown as Visit[])
    setOverdue(((o.data ?? []) as unknown as Visit[]).filter((x) => x.job && !['done', 'billable', 'invoiced'].includes(x.job.status)))
    // Listassa ovat työt, joilla ei ole aikataulua: uudet ja uudelleen delegoitavat (jatkokäynti).
    setOpen(
      ((j.data ?? []) as unknown as (OpenJob & { job_visits: { status: string }[] })[])
        .filter((x) => x.status !== 'in_progress' && !x.job_visits.some((v) => v.status === 'planned' || v.status === 'in_progress'))
        .map((x) => ({ ...x, done: x.job_visits.filter((v) => v.status === 'done').length }))
        .sort((a, b) => Number(b.priority === 'urgent') - Number(a.priority === 'urgent')),
    )
  }, [orgId, week])

  useEffect(() => {
    void load()
  }, [load])
  useRealtime('planner', ['jobs', 'job_visits'], load)

  async function call(p: PromiseLike<{ error: unknown }>) {
    setError(null)
    const { error } = await p
    if (error) setError(errorMessage(error))
    await load()
  }

  async function drop(target: { userId: string; date: string }, d: Dragged | null) {
    if (!d) return
    setSelected(null)
    await call(
      d.kind === 'visit'
        ? supabase.rpc('assign_visit', { p_job_id: d.jobId, p_user_id: target.userId, p_date: target.date, p_visit_id: d.visitId })
        : supabase.rpc('plan_job', { p_job_id: d.jobId, p_user_id: target.userId, p_date: target.date }),
    )
  }

  async function unplan(visitId: string) {
    setSelected(null)
    setEditing(null)
    await call(supabase.rpc('cancel_visit', { p_visit_id: visitId }))
  }

  const parse = (e: React.DragEvent): Dragged | null => {
    try {
      return JSON.parse(e.dataTransfer.getData('application/json'))
    } catch {
      return null
    }
  }

  if (!visits) return <Spinner />

  const cellOf = (userId: string, d: string) => visits.filter((v) => v.assigned_to === userId && v.visit_date === d).sort(byVisitTime)

  return (
    <div>
      <PageHeader
        icon={<CalendarDays size={22} />}
        title="Suunnittelu"
        subtitle={`Viikko ${fmtDate(week)}–${fmtDate(addDays(week, 5))}`}
        actions={
          <div className="inline-flex items-center gap-0.5 rounded-2xl bg-slate-200/60 p-1 text-sm font-semibold">
            <button className="rounded-xl px-3 py-2 transition hover:bg-white active:scale-95" onClick={() => setWeek(addDays(week, -7))} aria-label="Edellinen viikko">
              ←
            </button>
            <button className="rounded-xl bg-white px-3.5 py-2 shadow-sm transition active:scale-95" onClick={() => setWeek(mondayOf(isoDate()))}>
              Tämä viikko
            </button>
            <button className="rounded-xl px-3 py-2 transition hover:bg-white active:scale-95" onClick={() => setWeek(addDays(week, 7))} aria-label="Seuraava viikko">
              →
            </button>
          </div>
        }
      />
      <ErrorBox error={error} />
      <div className="grid gap-4 xl:grid-cols-[260px_1fr]">
        <div>
          <h2 className="mb-2 text-sm font-bold uppercase text-slate-500">Delegoimatta ({open.length})</h2>
          <div
            data-testid="unplanned"
            onDragOver={(e) => {
              e.preventDefault()
              setOverList(true)
            }}
            onDragLeave={() => setOverList(false)}
            onDrop={(e) => {
              e.preventDefault()
              setOverList(false)
              const d = parse(e)
              if (d?.kind === 'visit') void unplan(d.visitId)
            }}
            onClick={() => selected?.kind === 'visit' && void unplan(selected.visitId)}
            className={`rounded-2xl transition ${overList || selected?.kind === 'visit' ? 'cursor-pointer bg-brand-50 p-2 outline-2 outline-dashed outline-brand-600' : ''}`}
          >
            {(overList || selected?.kind === 'visit') && <p className="mb-2 text-center text-sm font-semibold text-brand-700">Palauta delegoimattomiin</p>}
            <ul className="space-y-2">
              {open.map((j) => {
                const isSel = selected?.kind === 'job' && selected.jobId === j.id
                return (
                  <li
                    key={j.id}
                    data-testid="open-job"
                    draggable
                    onDragStart={(e) => e.dataTransfer.setData('application/json', JSON.stringify({ kind: 'job', jobId: j.id }))}
                    onClick={(e) => {
                      if (selected?.kind === 'visit') return
                      e.stopPropagation()
                      setSelected(isSel ? null : { kind: 'job', jobId: j.id })
                    }}
                    className={`rounded-xl border bg-white p-3 text-sm shadow-sm cursor-grab ${isSel ? 'border-primary ring-2 ring-primary' : 'border-slate-200 hover:border-slate-400'}`}
                  >
                    <p className="font-semibold leading-snug">{j.title}</p>
                    <p className="mt-0.5 text-xs text-slate-500">{joinDot(j.city, j.estimated_hours ? `arvio ${durLabel(Math.round(Number(j.estimated_hours) * 60))}` : null)}</p>
                    {(j.priority === 'urgent' || !['scheduled', 'draft'].includes(j.status)) && (
                      <div className="mt-1.5 flex flex-wrap gap-1">
                        <UrgentBadge priority={j.priority} />
                        {!['scheduled', 'draft'].includes(j.status) && <JobStatusBadge status={j.status} />}
                      </div>
                    )}
                    {j.waiting_reason && <p className="mt-1 text-xs text-rose-700">{j.waiting_reason}</p>}
                    {j.done > 0 && (
                      <p className="mt-2 flex items-center gap-1.5 rounded-lg bg-brand-50 px-2 py-1 text-xs font-semibold text-brand-700">
                        <RotateCcw size={12} /> Delegoidaan uudelleen · {j.done} {j.done === 1 ? 'käynti' : 'käyntiä'} tehty
                      </p>
                    )}
                  </li>
                )
              })}
              {open.length === 0 && <li className="text-sm text-slate-400">Kaikki työt on suunniteltu 👍</li>}
            </ul>
          </div>
          {overdue.length > 0 && (
            <>
              <h2 className="mb-2 mt-5 text-sm font-bold uppercase text-rose-700">Aiemmilta viikoilta ({overdue.length})</h2>
              <ul className="space-y-2">
                {overdue.map((v) => {
                  const isSel = selected?.kind === 'visit' && selected.visitId === v.id
                  return (
                    <li
                      key={v.id}
                      draggable
                      onDragStart={(e) => e.dataTransfer.setData('application/json', JSON.stringify({ kind: 'visit', visitId: v.id, jobId: v.job_id }))}
                      onClick={() => setSelected(isSel ? null : { kind: 'visit', visitId: v.id, jobId: v.job_id })}
                      className={`cursor-grab rounded-xl border bg-white p-3 text-sm shadow-sm ${isSel ? 'border-primary ring-2 ring-primary' : 'border-rose-200'}`}
                    >
                      <p className="font-semibold leading-snug">{v.job?.title}</p>
                      <p className="text-xs text-rose-700">Suunniteltu {fmtDate(v.visit_date)}, ei aloitettu</p>
                    </li>
                  )
                })}
              </ul>
            </>
          )}
          <p className="mt-3 text-xs text-slate-500">
            <span className="hidden md:inline">Vedä työ asentajan päivälle – se saa päivän seuraavan vapaan ajan. Vedä työ takaisin tähän listaan, niin se palaa delegoimattomiin. </span>
            <span className="md:hidden">Napauta työtä ja sitten asentajaa siirtääksesi sen valitulle päivälle. </span>
            Napauta käyntiä muuttaaksesi aikaa.
          </p>
        </div>

        <div className="min-w-0">
          {/* Puhelin: päivä kerrallaan */}
          <div className="md:hidden">
            <div className="mb-3 grid grid-cols-6 gap-1">
              {days.map((d) => {
                const [wd, dm] = fmtWeekday(d).split(' ')
                return (
                  <button
                    key={d}
                    onClick={() => setDay(d)}
                    className={`rounded-lg py-1.5 text-xs font-semibold ${
                      d === mobileDay ? 'bg-primary text-white' : d === today ? 'bg-white text-brand-700 ring-1 ring-brand-600' : 'bg-white text-slate-600'
                    }`}
                  >
                    {wd}
                    <span className="block font-normal">{dm}</span>
                  </button>
                )
              })}
            </div>
            <div className="space-y-3">
              {installers.map((m) => {
                const cell = cellOf(m.user_id, mobileDay)
                const total = cell.reduce((s, v) => s + minutesOf(v), 0)
                return (
                  <div
                    key={m.user_id}
                    onClick={() => selected && void drop({ userId: m.user_id, date: mobileDay }, selected)}
                    className={`rounded-2xl border p-3 ${selected ? 'cursor-pointer border-sky-300 bg-sky-50' : 'border-slate-200 bg-white'}`}
                  >
                    <div className="mb-2 flex items-center justify-between text-sm">
                      <span className="flex items-center gap-1.5 font-semibold">
                        <PersonAvatar name={m.full_name} image={m.avatar} color={m.color} size={28} />
                        {m.full_name}
                      </span>
                      <span className={`text-xs ${total > 8 * 60 ? 'font-semibold text-rose-700' : 'text-slate-500'}`}>{total > 0 ? `yht. ${durLabel(total)}` : 'vapaa'}</span>
                    </div>
                    {selected ? (
                      <p className="text-sm font-semibold text-sky-800">Napauta siirtääksesi tänne</p>
                    ) : cell.length === 0 ? (
                      <p className="text-sm text-slate-400">Ei käyntejä</p>
                    ) : (
                      <div className="space-y-1.5">
                        {cell.map((v) => (
                          <button
                            key={v.id}
                            onClick={(e) => {
                              e.stopPropagation()
                              setEditing(v)
                            }}
                            className={`flex w-full items-center gap-3 rounded-xl border px-3 py-2 text-left text-sm ${v.status === 'done' ? 'opacity-50' : ''} ${
                              v.job?.priority === 'urgent' ? 'border-rose-300' : 'border-slate-200'
                            }`}
                          >
                            <span className={`w-11 shrink-0 font-bold ${startLabel(v) ? 'text-brand-700' : 'text-slate-400'}`}>{startLabel(v) ?? '–'}</span>
                            <span className="min-w-0">
                              <span className="block truncate font-semibold">{v.job?.title}</span>
                              <span className="text-xs text-slate-500">{joinDot(v.job?.city, durLabel(minutesOf(v)), v.status === 'done' && 'tehty ✓')}</span>
                            </span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          </div>

          {/* Työpöytä: viikkoruudukko */}
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full min-w-[880px] table-fixed border-separate border-spacing-1 text-sm">
              <thead>
                <tr>
                  <th className="w-32" />
                  {days.map((d) => (
                    <th key={d} className={`rounded-lg py-1 text-xs font-semibold ${d === today ? 'bg-primary text-white' : 'text-slate-600'}`}>
                      {fmtWeekday(d)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {installers.map((m) => (
                  <tr key={m.user_id}>
                    <td className="align-top">
                      <div className="flex items-center gap-1.5 py-2 font-semibold">
                        <PersonAvatar name={m.full_name} image={m.avatar} color={m.color} size={28} />
                        <span className="truncate">{m.full_name}</span>
                      </div>
                    </td>
                    {days.map((d) => {
                      const cell = cellOf(m.user_id, d)
                      const overlaps = overlappingIds(cell.map((v) => ({ id: v.id, start: timeToMin(v.start_time), minutes: minutesOf(v) })))
                      const total = cell.reduce((s, v) => s + minutesOf(v), 0)
                      return (
                        <td
                          key={d}
                          onDragOver={(e) => e.preventDefault()}
                          onDrop={(e) => {
                            e.preventDefault()
                            void drop({ userId: m.user_id, date: d }, parse(e))
                          }}
                          onClick={() => selected && void drop({ userId: m.user_id, date: d }, selected)}
                          className={`h-24 rounded-lg align-top ${selected ? 'cursor-pointer bg-sky-50 hover:bg-sky-100' : 'bg-slate-100'}`}
                        >
                          <div className="space-y-1 p-1">
                            {cell.map((v) => {
                              const range = visitRange(v.start_time, minutesOf(v))
                              const overlap = overlaps.has(v.id)
                              return (
                                <div
                                  key={v.id}
                                  draggable={v.status === 'planned'}
                                  onDragStart={(e) => e.dataTransfer.setData('application/json', JSON.stringify({ kind: 'visit', visitId: v.id, jobId: v.job_id }))}
                                  onClick={(e) => {
                                    if (selected) return
                                    e.stopPropagation()
                                    setEditing(v)
                                  }}
                                  title={overlap ? 'Päällekkäinen aika' : undefined}
                                  className={`cursor-pointer rounded-md border bg-white px-1.5 py-1 text-xs shadow-sm hover:border-slate-400 ${v.status === 'done' ? 'opacity-50' : ''} ${
                                    selected?.kind === 'visit' && selected.visitId === v.id ? 'ring-2 ring-primary' : ''
                                  } ${overlap ? 'border-amber-500 bg-amber-50' : v.job?.priority === 'urgent' ? 'border-rose-400' : 'border-slate-200'}`}
                                >
                                  <p className={`font-bold ${range ? 'text-brand-700' : 'text-slate-400'}`}>
                                    {range ?? 'ei aikaa'}
                                    {overlap && <span className="ml-1 text-amber-700">⚠</span>}
                                  </p>
                                  <p className="font-semibold leading-tight">{v.job?.title}</p>
                                  <p className="text-slate-500">
                                    {v.job?.city} {v.status === 'done' ? '✓' : ''}
                                  </p>
                                </div>
                              )
                            })}
                            {total > 0 && (
                              <p className={`px-1 text-right text-[11px] font-semibold ${total > 8 * 60 ? 'text-rose-700' : overlaps.size ? 'text-amber-700' : 'text-slate-500'}`}>
                                {overlaps.size > 0 ? '⚠ päällekkäin · ' : ''}
                                {durLabel(total)}
                              </p>
                            )}
                          </div>
                        </td>
                      )
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {selected && (
            <div className="sticky bottom-3 z-10 mt-3 flex items-center justify-between gap-3 rounded-xl bg-sky-900 px-4 py-3 text-sm text-white shadow-lg">
              <span>Valittu – napauta asentajan päivää{selected.kind === 'visit' && ' tai Delegoimatta-listaa'} siirtääksesi.</span>
              <button className="font-semibold underline" onClick={() => setSelected(null)}>
                Peru
              </button>
            </div>
          )}
        </div>
      </div>

      <VisitModal
        visit={editing}
        installers={installers}
        onClose={() => setEditing(null)}
        onSave={async (v, f) => {
          setEditing(null)
          if (f.userId !== v.assigned_to || f.date !== v.visit_date) {
            await call(supabase.rpc('assign_visit', { p_job_id: v.job_id, p_user_id: f.userId, p_date: f.date, p_visit_id: v.id }))
          }
          await call(supabase.rpc('set_visit_time', { p_visit_id: v.id, p_start_time: (f.time || null) as string, p_duration_minutes: (f.duration ?? null) as number }))
        }}
        onMove={(v) => {
          setEditing(null)
          setSelected({ kind: 'visit', visitId: v.id, jobId: v.job_id })
        }}
        onCancel={(v) => void unplan(v.id)}
      />
    </div>
  )
}

function VisitModal({
  visit,
  installers,
  onClose,
  onSave,
  onMove,
  onCancel,
}: {
  visit: Visit | null
  installers: Member[]
  onClose: () => void
  onSave: (v: Visit, f: { userId: string; date: string; time: string; duration: number | null }) => void
  onMove: (v: Visit) => void
  onCancel: (v: Visit) => void
}) {
  const [userId, setUserId] = useState('')
  const [date, setDate] = useState('')
  const [time, setTime] = useState('')
  const [duration, setDuration] = useState<number | null>(null)

  useEffect(() => {
    if (!visit) return
    setUserId(visit.assigned_to ?? '')
    setDate(visit.visit_date)
    const s = timeToMin(visit.start_time)
    setTime(s === null ? '' : minToInput(s))
    setDuration(visit.duration_minutes)
  }, [visit])

  if (!visit) return null
  const estimate = visitMinutes(null, visit.job?.estimated_hours)
  const editable = visit.status === 'planned'

  return (
    <Modal
      open
      onClose={onClose}
      title={visit.job?.title ?? 'Käynti'}
      description={time ? `${fmtDate(date)} klo ${visitRange(time, duration ?? estimate)}` : `${fmtDate(date)} · ei kellonaikaa`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Peruuta
          </Button>
          <Button disabled={!userId || !date} onClick={() => onSave(visit, { userId, date, time, duration })}>
            Tallenna
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        {!editable && <Notice>Käynti on jo aloitettu tai tehty – aikaa voi muuttaa, mutta käyntiä ei voi siirtää.</Notice>}
        <div className="grid grid-cols-2 gap-3">
          <Field label="Alkaa klo">
            <Input type="time" step={900} value={time} onChange={(e) => setTime(e.target.value)} />
          </Field>
          <Field label="Kesto">
            <Select value={duration ?? ''} onChange={(e) => setDuration(e.target.value ? Number(e.target.value) : null)}>
              <option value="">Arvio ({durLabel(estimate)})</option>
              {DURATIONS.map((d) => (
                <option key={d} value={d}>
                  {durLabel(d)}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Asentaja">
            <Select value={userId} onChange={(e) => setUserId(e.target.value)} disabled={!editable}>
              {installers.map((m) => (
                <option key={m.user_id} value={m.user_id}>
                  {m.full_name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Päivä">
            <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} disabled={!editable} />
          </Field>
        </div>
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-slate-100 pt-3 text-sm font-semibold">
          <Link to={`/hallinta/tyot/${visit.job_id}`} className="text-brand-700 hover:underline">
            Avaa työ →
          </Link>
          {editable && (
            <>
              <button className="text-slate-700 hover:underline" onClick={() => onMove(visit)}>
                Siirrä napauttamalla
              </button>
              <button className="text-slate-700 hover:underline" onClick={() => onCancel(visit)}>
                Palauta delegoimattomiin
              </button>
            </>
          )}
        </div>
      </div>
    </Modal>
  )
}
