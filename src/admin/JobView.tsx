import { useCallback, useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useOrg } from '../auth/AuthProvider'
import { Attachments } from '../components/Attachments'
import { ReportView } from '../components/ReportView'
import { DocumentHistory, SendDocumentModal } from '../components/SendDocument'
import { JobStatusBadge, ReadinessBadge, UrgentBadge } from '../components/StatusBadge'
import { Badge, Button, Card, CardHeader, ErrorBox, Field, IconButton, Input, Modal, Notice, Select, Spinner, Textarea } from '../components/ui'
import { geocode } from '../lib/ai'
import {
  errorMessage,
  fmtDate,
  fmtDateTime,
  fmtEur,
  fmtMinutes,
  fmtQty,
  isoDate,
  JOB_STATUS,
  joinDot,
  minToInput,
  place,
  timeToMin,
  visitMinutes,
  visitRange,
  type JobStatus,
} from '../lib/format'
import { lineCost, quoteTotals } from '../lib/pricing'
import { supabase, type Tables, type Views } from '../lib/supabase'
import { useMembers, useRealtime } from './data'
import { ProductSearch } from './ProductSearch'

type Visit = Omit<Tables<'job_visits'>, 'visit_duration'>

const VISIT_STATUS: Record<string, string> = { planned: 'suunniteltu', in_progress: 'käynnissä', done: 'tehty', cancelled: 'peruttu' }
const MAT_GRID = 'sm:grid-cols-[1fr_120px_64px_64px_36px]'

export function JobView() {
  const { id } = useParams<{ id: string }>()
  const { orgId, org, perms } = useOrg()
  const { installers, members } = useMembers(orgId)
  const [job, setJob] = useState<Tables<'jobs'> | null>(null)
  const [visits, setVisits] = useState<Visit[]>([])
  const [mats, setMats] = useState<Views<'job_material_status'>[]>([])
  const [usage, setUsage] = useState<Tables<'material_usage'>[]>([])
  const [times, setTimes] = useState<Tables<'time_entries'>[]>([])
  const [reports, setReports] = useState<Tables<'job_reports'>[]>([])
  const [extra, setExtra] = useState<Tables<'job_extra_work'>[]>([])
  const [events, setEvents] = useState<Tables<'job_status_events'>[]>([])
  const [readiness, setReadiness] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [assignOpen, setAssignOpen] = useState<{ visitId?: string } | null>(null)
  const [correct, setCorrect] = useState<Tables<'time_entries'> | null>(null)
  const [reopenOpen, setReopenOpen] = useState(false)
  const [reportBusy, setReportBusy] = useState(false)
  const [reportSend, setReportSend] = useState(false)
  const [reportTo, setReportTo] = useState('')
  const [histKey, setHistKey] = useState(0)
  const [family, setFamily] = useState<{ id: string; title: string; minutes: number }[]>([])

  const load = useCallback(async () => {
    const [j, v, m, u, t, r, x, e, rd] = await Promise.all([
      supabase.from('jobs').select('*').eq('id', id!).maybeSingle(),
      supabase.from('job_visits').select('*').eq('job_id', id!).order('visit_date').order('start_time'),
      supabase.from('job_material_status').select('*').eq('job_id', id!).order('description'),
      supabase.from('material_usage').select('*').eq('job_id', id!),
      supabase.from('time_entries').select('*').eq('job_id', id!).order('started_at'),
      supabase.from('job_reports').select('*').eq('job_id', id!).order('version', { ascending: false }),
      supabase.from('job_extra_work').select('*').eq('job_id', id!).order('created_at'),
      supabase.from('job_status_events').select('*').eq('job_id', id!).order('created_at', { ascending: false }),
      supabase.from('job_readiness').select('readiness').eq('job_id', id!).maybeSingle(),
    ])
    if (!j.data) setError('Työtä ei löydy')
    setJob(j.data)
    setVisits(v.data ?? [])
    setMats(m.data ?? [])
    setUsage(u.data ?? [])
    setTimes(t.data ?? [])
    setReports(r.data ?? [])
    setExtra(x.data ?? [])
    setEvents(e.data ?? [])
    if (j.data) {
      // Alkuperäinen työ ja sen jatkot: käytetty aika yhteensä.
      const root = j.data.parent_job_id ?? j.data.id
      const { data: fam } = await supabase.from('jobs').select('id, title').or(`id.eq.${root},parent_job_id.eq.${root}`).order('created_at')
      if (fam && fam.length > 1) {
        const { data: tot } = await supabase.from('job_time_totals').select('job_id, minutes').in('job_id', fam.map((x) => x.id))
        setFamily(fam.map((x) => ({ ...x, minutes: Number(tot?.find((y) => y.job_id === x.id)?.minutes ?? 0) })))
      } else setFamily([])
    }
    setReadiness(rd.data?.readiness ?? null)
  }, [id])

  useEffect(() => {
    void load()
  }, [load])
  useRealtime(`job-${id}`, ['jobs', 'job_visits', 'material_picks', 'time_entries', 'job_reports'], load)

  if (error && !job) return <ErrorBox error={error} />
  if (!job) return <Spinner />

  const name = (uid: string | null) => members.find((m) => m.user_id === uid)?.full_name ?? '–'
  const entryMin = (t: Tables<'time_entries'>) =>
    t.corrected_minutes ?? (t.ended_at ? (new Date(t.ended_at).getTime() - new Date(t.started_at).getTime()) / 60000 : null)
  // Käyntikerta = henkilö ja päivä, jolle on aikakirjaus.
  const workDays = new Set(times.map((x) => `${x.user_id}:${isoDate(new Date(x.started_at))}`)).size
  const totalMin = times.reduce((s, t) => s + (entryMin(t) ?? 0), 0)
  const unlinkedUsage = usage.filter((u) => !u.job_material_id)
  const contact = joinDot(job.contact_name, job.contact_phone)
  const activeVisits = visits.filter((v) => v.status !== 'cancelled')
  const editableMats = !['billable', 'invoiced'].includes(job.status)
  const latest = reports[0]

  async function reportPdf() {
    setReportBusy(true)
    setError(null)
    try {
      const d = await import('../documents/documents')
      const { doc } = await d.ensureReportDocument(org, job!.id)
      window.open(await d.documentUrl(doc.id, true), '_blank')
      setHistKey((k) => k + 1)
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setReportBusy(false)
    }
  }

  async function rpc(fn: () => PromiseLike<{ error: unknown }>) {
    setError(null)
    const { error } = await fn()
    if (error) setError(errorMessage(error))
    await load()
  }

  return (
    <div className="mx-auto max-w-6xl space-y-4">
      <Link to="/hallinta/tyot" className="inline-block text-sm font-semibold text-brand-700">
        ← Työt
      </Link>

      <Card>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-2xl font-bold leading-tight">{job.title}</h1>
            <p className="mt-1 text-slate-600">{place(job.address, job.city) || 'Ei osoitetta'}</p>
            {contact && <p className="text-sm text-slate-500">{contact}</p>}
            <div className="mt-2 flex flex-wrap items-center gap-1.5">
              <UrgentBadge priority={job.priority} />
              <JobStatusBadge status={job.status} />
              <ReadinessBadge readiness={readiness} jobStatus={job.status} />
              {job.quote_id && perms.quote && (
                <Link to={`/hallinta/tarjoukset/${job.quote_id}`} className="ml-1 text-xs font-semibold text-brand-700 underline">
                  Näytä tarjous
                </Link>
              )}
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            {!job.lat && job.address && (
              <Button
                variant="ghost"
                onClick={async () => {
                  const g = await geocode(job.address!, job.city ?? '')
                  if (g.ok && g.data) await rpc(() => supabase.from('jobs').update({ lat: g.data!.lat, lng: g.data!.lng }).eq('id', job.id))
                  else setError('Osoitetta ei löytynyt kartalta')
                }}
              >
                📍 Paikanna kartalle
              </Button>
            )}
            {['done', 'waiting', 'billable'].includes(job.status) && (
              <Button variant="secondary" onClick={() => setReopenOpen(true)}>
                Avaa uudelleen
              </Button>
            )}
            {job.status === 'done' && (
              <Button variant="success" onClick={() => void rpc(() => supabase.rpc('approve_billing', { p_job_id: job.id }))}>
                ✓ Hyväksy laskutettavaksi
              </Button>
            )}
          </div>
        </div>
        {job.description && <p className="mt-3 whitespace-pre-wrap border-t border-slate-100 pt-3 text-sm text-slate-700">{job.description}</p>}
      </Card>

      <ErrorBox error={error} />
      {job.status === 'waiting' && <Notice tone="warn">Odottaa: {job.waiting_reason}</Notice>}
      {extra.some((x) => x.status === 'pending') && <Notice tone="warn">Työssä on lisätöitä odottamassa hyväksyntää – katso alta.</Notice>}

      <div className="grid gap-4 lg:grid-cols-[1fr_360px]">
        <div className="min-w-0 space-y-4">
          <Card>
            <CardHeader title="Tarvikkeet" sub="Tarve · haettu tukusta · käytetty kohteessa" />
            {mats.length === 0 && unlinkedUsage.length === 0 ? (
              <p className="text-sm text-slate-500">Ei tarvikkeita.</p>
            ) : (
              <div className="divide-y divide-slate-100">
                <div className={`hidden gap-2 pb-1 text-xs font-semibold uppercase text-slate-500 sm:grid ${MAT_GRID}`}>
                  <span>Tuote</span>
                  <span className="text-right">Tarve</span>
                  <span className="text-right">Haettu</span>
                  <span className="text-right">Käytetty</span>
                  <span />
                </div>
                {mats.map((m) => {
                  const enough = Number(m.qty_picked) >= Number(m.qty_needed)
                  const canDelete = editableMats && Number(m.qty_picked) === 0
                  return (
                    <div key={m.id} className={`grid grid-cols-[1fr_auto] items-center gap-x-2 gap-y-1 py-2 text-sm ${MAT_GRID}`}>
                      <span className="min-w-0">
                        {m.description} {m.missing && <Badge className="bg-rose-100 text-rose-800">puuttuu</Badge>}
                      </span>
                      <span className="flex items-center justify-end gap-1">
                        <span className="text-xs text-slate-500 sm:hidden">Tarve</span>
                        <input
                          className="w-16 rounded-lg border border-slate-200 px-2 py-1 text-right disabled:border-transparent disabled:bg-transparent"
                          defaultValue={String(m.qty_needed).replace('.', ',')}
                          disabled={!editableMats}
                          aria-label={`Tarve: ${m.description}`}
                          onBlur={(e) => {
                            const n = Number(e.target.value.replace(',', '.'))
                            if (!Number.isNaN(n) && n !== Number(m.qty_needed)) void rpc(() => supabase.from('job_materials').update({ qty_needed: n }).eq('id', m.id!))
                          }}
                        />
                        <span className="w-7 text-slate-500">{m.unit}</span>
                      </span>
                      <span className="col-span-2 flex items-center justify-end gap-4 text-slate-600 sm:col-span-1 sm:block sm:text-right">
                        <span className={enough ? 'font-semibold text-emerald-700' : ''}>
                          <span className="text-xs font-normal text-slate-500 sm:hidden">Haettu </span>
                          {fmtQty(m.qty_picked)}
                        </span>
                        <span className="text-slate-600 sm:hidden">
                          <span className="text-xs text-slate-500">Käytetty </span>
                          {fmtQty(m.qty_used)}
                        </span>
                        {canDelete && (
                          <IconButton label="Poista tarvike" className="sm:hidden" onClick={() => void rpc(() => supabase.from('job_materials').delete().eq('id', m.id!))}>
                            ✕
                          </IconButton>
                        )}
                      </span>
                      <span className="hidden text-right text-slate-600 sm:block">{fmtQty(m.qty_used)}</span>
                      <span className="hidden justify-end sm:flex">
                        {canDelete && (
                          <IconButton label="Poista tarvike" onClick={() => void rpc(() => supabase.from('job_materials').delete().eq('id', m.id!))}>
                            ✕
                          </IconButton>
                        )}
                      </span>
                    </div>
                  )
                })}
                {unlinkedUsage.map((u) => (
                  <div key={u.id} className="flex items-center justify-between gap-2 py-2 text-sm text-slate-600">
                    <span>
                      {u.description} <span className="text-xs text-slate-400">· lisätty kohteessa</span>
                    </span>
                    <span>
                      <span className="text-xs text-slate-500">Käytetty </span>
                      {fmtQty(u.qty)} {u.unit}
                    </span>
                  </div>
                ))}
              </div>
            )}
            {editableMats && (
              <div className="mt-3">
                <ProductSearch
                  onPick={(p) =>
                    void rpc(() =>
                      supabase.from('job_materials').insert({ organization_id: orgId, job_id: job.id, product_id: p.id, description: p.name, unit: p.unit, qty_needed: 1 }),
                    )
                  }
                />
              </div>
            )}
          </Card>

          {extra.length > 0 && (
            <Card>
              <CardHeader title="Lisätyöt" />
              <ul className="divide-y divide-slate-100 text-sm">
                {extra.map((x) => (
                  <li key={x.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                    <span className="min-w-0 flex-1">
                      {x.description}
                      <span className="block text-xs text-slate-500">{name(x.created_by)}</span>
                    </span>
                    {x.status === 'pending' ? (
                      <span className="flex gap-2">
                        <Button variant="secondary" onClick={() => void rpc(() => supabase.rpc('decide_extra_work', { p_id: x.id, p_approve: false }))}>
                          Hylkää
                        </Button>
                        <Button variant="success" onClick={() => void rpc(() => supabase.rpc('decide_extra_work', { p_id: x.id, p_approve: true }))}>
                          Hyväksy
                        </Button>
                      </span>
                    ) : (
                      <Badge className={x.status === 'approved' ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-200 text-slate-600'}>
                        {x.status === 'approved' ? 'Hyväksytty' : 'Hylätty'}
                      </Badge>
                    )}
                  </li>
                ))}
              </ul>
            </Card>
          )}

          <Card>
            <CardHeader
              title="Raportti"
              sub={
                latest
                  ? joinDot(name(latest.created_by), latest.confirmed_at ? `vahvistettu ${fmtDateTime(latest.confirmed_at)}` : 'luonnos', latest.ai_used && 'muotoiltu tekoälyllä')
                  : undefined
              }
              actions={
                latest?.confirmed_at && (
                  <span className="flex gap-1">
                    <Button variant="secondary" disabled={reportBusy} onClick={() => void reportPdf()}>
                      {reportBusy ? 'Luodaan…' : '⬇ PDF'}
                    </Button>
                    <Button
                      variant="secondary"
                      onClick={async () => {
                        const { data: c } = job.customer_id ? await supabase.from('customers').select('email').eq('id', job.customer_id).maybeSingle() : { data: null }
                        setReportTo(c?.email ?? '')
                        setReportSend(true)
                      }}
                    >
                      Lähetä…
                    </Button>
                  </span>
                )
              }
            />
            {!latest ? (
              <p className="text-sm text-slate-500">Asentaja ei ole vielä raportoinut.</p>
            ) : (
              <>
                <ReportView structured={latest.structured} raw={latest.raw_text} />
                {latest.structured != null && (
                  <details className="mt-3 text-sm text-slate-500">
                    <summary className="cursor-pointer font-medium">Alkuperäinen sanelu</summary>
                    <p className="mt-1 whitespace-pre-wrap">{latest.raw_text}</p>
                  </details>
                )}
                {reports.length > 1 && (
                  <details className="mt-3 text-sm">
                    <summary className="cursor-pointer font-medium text-slate-500">Aiemmat versiot ({reports.length - 1})</summary>
                    {reports.slice(1).map((r) => (
                      <div key={r.id} className="mt-2 rounded-xl bg-slate-50 p-3">
                        <p className="mb-1 text-xs text-slate-500">
                          Versio {r.version} · {name(r.created_by)} · {r.confirmed_at ? fmtDateTime(r.confirmed_at) : 'luonnos'}
                        </p>
                        <ReportView structured={r.structured} raw={r.raw_text} />
                      </div>
                    ))}
                  </details>
                )}
              </>
            )}
            <div className="mt-4 border-t border-slate-100 pt-3">
              <p className="mb-2 text-sm font-semibold">Kuvat</p>
              <Attachments orgId={orgId} jobId={job.id} canUpload />
            </div>
          </Card>
        </div>

        <div className="order-first space-y-4 lg:order-none">
          <Card>
            <CardHeader
              title="Aikataulu"
              actions={
                !['done', 'billable', 'invoiced'].includes(job.status) &&
                !activeVisits.some((v) => v.status === 'planned' || v.status === 'in_progress') && (
                  <Button variant="secondary" onClick={() => setAssignOpen({})}>
                    {activeVisits.length ? 'Delegoi uudelleen' : 'Delegoi'}
                  </Button>
                )
              }
            />
            {activeVisits.length === 0 ? (
              <Notice tone="warn">Työtä ei ole vielä delegoitu.</Notice>
            ) : (
              <ul className="space-y-2">
                {activeVisits.map((v) => {
                  const range = visitRange(v.start_time, visitMinutes(v.duration_minutes, job.estimated_hours))
                  return (
                    <li key={v.id} className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 px-3 py-2 text-sm">
                      <span className="min-w-0">
                        <span className="block font-semibold">
                          {fmtDate(v.visit_date)}
                          {range && <span className="font-normal text-slate-600"> klo {range}</span>}
                        </span>
                        <span className="text-slate-600">
                          <span className="font-medium text-ink">{name(v.assigned_to)}</span> · {VISIT_STATUS[v.status]}
                        </span>
                      </span>
                      {v.status === 'planned' && (
                        <Button variant="ghost" onClick={() => setAssignOpen({ visitId: v.id })}>
                          Muuta
                        </Button>
                      )}
                    </li>
                  )
                })}
              </ul>
            )}
            {job.status === 'waiting' && (
              <Link to="/hallinta/tyot/uusi" state={{ parent: job }} className="mt-3 block text-sm font-semibold text-brand-700 hover:underline">
                Tee jatko uutena työnä →
              </Link>
            )}
          </Card>

          {family.length > 1 && (
            <Card>
              <CardHeader title="Työ ja jatkot yhteensä" actions={<span className="text-lg font-bold">{fmtMinutes(family.reduce((a, f) => a + f.minutes, 0))}</span>} />
              <ul className="divide-y divide-slate-100 text-sm">
                {family.map((f) => (
                  <li key={f.id} className="flex items-center justify-between gap-3 py-1.5">
                    {f.id === job.id ? (
                      <b className="min-w-0 truncate">{f.title}</b>
                    ) : (
                      <Link to={`/hallinta/tyot/${f.id}`} className="min-w-0 truncate text-brand-700 hover:underline">
                        {f.title}
                      </Link>
                    )}
                    <span className="shrink-0 text-slate-600">{fmtMinutes(f.minutes)}</span>
                  </li>
                ))}
              </ul>
            </Card>
          )}

          <Card>
            <CardHeader title="Työaika" sub={workDays > 1 ? `${workDays} käyntikertaa yhteensä` : undefined} actions={<span className="text-lg font-bold">{fmtMinutes(totalMin)}</span>} />
            {times.length === 0 ? (
              <p className="text-sm text-slate-500">Ei aikakirjauksia.</p>
            ) : (
              <ul className="divide-y divide-slate-100 text-sm">
                {times.map((t) => (
                  <li key={t.id} className="flex items-center justify-between gap-2 py-2">
                    <span className="min-w-0">
                      <span className="block">{name(t.user_id)}</span>
                      <span className="text-xs text-slate-500">
                        {fmtDateTime(t.started_at)}–
                        {t.ended_at ? new Date(t.ended_at).toLocaleTimeString('fi-FI', { hour: '2-digit', minute: '2-digit' }) : 'käynnissä'}
                      </span>
                      {t.correction_reason && <span className="block text-xs text-amber-700">Korjattu: {t.correction_reason}</span>}
                    </span>
                    <span className="flex items-center gap-1 whitespace-nowrap">
                      <b>{fmtMinutes(entryMin(t))}</b>
                      {t.ended_at && (
                        <IconButton label="Korjaa työaika" className="hover:bg-slate-100 hover:text-ink" onClick={() => setCorrect(t)}>
                          ✎
                        </IconButton>
                      )}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          {latest?.confirmed_at && <DocumentHistory entity="report" entityId={job.id} reloadKey={histKey} />}
          {job.quote_id && perms.quote && <QuoteComparison quoteId={job.quote_id} minutes={totalMin} usage={usage} laborCost={Number(org.labor_cost_rate)} />}

          <Card>
            <details>
              <summary className="cursor-pointer font-bold">Historia ({events.length})</summary>
              <ul className="mt-3 space-y-2 text-sm text-slate-700">
                {events.map((e) => (
                  <li key={e.id}>
                    <span className="block text-xs text-slate-400">
                      {fmtDateTime(e.created_at)} · {name(e.actor)}
                    </span>
                    {e.from_status === e.to_status ? e.note : `${JOB_STATUS[e.to_status as JobStatus]?.label ?? e.to_status}${e.note ? ` – ${e.note}` : ''}`}
                  </li>
                ))}
              </ul>
            </details>
          </Card>
        </div>
      </div>

      <SendDocumentModal
        open={reportSend}
        onClose={() => setReportSend(false)}
        onDone={() => setHistKey((k) => k + 1)}
        entity="report"
        entityId={job.id}
        prepare={async () => {
          const d = await import('../documents/documents')
          const { doc, version } = await d.ensureReportDocument(org, job.id)
          return { documentId: doc.id, revision: version, sha256: doc.sha256 }
        }}
        defaults={{
          to: reportTo,
          subject: `Huoltoraportti: ${job.title}`,
          message: `Hei,

ohessa huoltoraportti työstä "${job.title}"${job.address ? ` (${place(job.address, job.city)})` : ''}.

Ystävällisin terveisin
${org.name}`,
        }}
      />
      <AssignModal
        open={!!assignOpen}
        installers={installers}
        current={visits.find((v) => v.id === assignOpen?.visitId)}
        onClose={() => setAssignOpen(null)}
        onSave={async (userId, date, time) => {
          const visitId = assignOpen?.visitId
          setAssignOpen(null)
          await rpc(() => supabase.rpc('assign_visit', { p_job_id: job.id, p_user_id: userId, p_date: date, p_visit_id: visitId, p_start_time: time || undefined }))
        }}
        onCancelVisit={async (visitId) => {
          setAssignOpen(null)
          await rpc(() => supabase.rpc('cancel_visit', { p_visit_id: visitId }))
        }}
      />
      <CorrectModal
        entry={correct}
        onClose={() => setCorrect(null)}
        onSave={async (min, reason) => {
          const e = correct!
          setCorrect(null)
          await rpc(() => supabase.rpc('correct_time', { p_entry_id: e.id, p_minutes: min, p_reason: reason }))
        }}
      />
      <ReasonModal
        open={reopenOpen}
        title="Avaa työ uudelleen"
        description="Työ palaa työn alle. Syy tallentuu työn historiaan."
        placeholder="Esim. asiakas ilmoitti uudesta viasta"
        confirmLabel="Avaa uudelleen"
        onClose={() => setReopenOpen(false)}
        onSubmit={async (reason) => {
          setReopenOpen(false)
          await rpc(() => supabase.rpc('reopen_job', { p_job_id: job.id, p_reason: reason }))
        }}
      />
    </div>
  )
}

function ReasonModal({
  open,
  title,
  description,
  placeholder,
  confirmLabel,
  onClose,
  onSubmit,
}: {
  open: boolean
  title: string
  description: string
  placeholder: string
  confirmLabel: string
  onClose: () => void
  onSubmit: (reason: string) => void
}) {
  const [reason, setReason] = useState('')
  useEffect(() => setReason(''), [open])
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      description={description}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Peruuta
          </Button>
          <Button disabled={!reason.trim()} onClick={() => onSubmit(reason.trim())}>
            {confirmLabel}
          </Button>
        </>
      }
    >
      <Field label="Syy">
        <Textarea rows={2} autoFocus placeholder={placeholder} value={reason} onChange={(e) => setReason(e.target.value)} />
      </Field>
    </Modal>
  )
}

function AssignModal({
  open,
  installers,
  current,
  onClose,
  onSave,
  onCancelVisit,
}: {
  open: boolean
  installers: { user_id: string; full_name: string }[]
  current?: Visit
  onClose: () => void
  onSave: (userId: string, date: string, time: string) => void
  onCancelVisit: (visitId: string) => void
}) {
  const [userId, setUserId] = useState('')
  const [date, setDate] = useState(isoDate())
  const [time, setTime] = useState('')
  useEffect(() => {
    setUserId(current?.assigned_to ?? '')
    setDate(current?.visit_date ?? isoDate())
    const s = timeToMin(current?.start_time)
    setTime(s === null ? '' : minToInput(s))
  }, [current, open])
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={current ? 'Muuta käyntiä' : 'Delegoi käynti'}
      footer={
        <>
          {current && (
            <Button variant="ghost" className="text-rose-700 hover:bg-rose-50 sm:mr-auto" onClick={() => confirm('Perutaanko käynti?') && onCancelVisit(current.id)}>
              Peru käynti
            </Button>
          )}
          <Button variant="secondary" onClick={onClose}>
            Peruuta
          </Button>
          <Button disabled={!userId} onClick={() => onSave(userId, date, time)}>
            Tallenna
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <Field label="Asentaja">
          <Select value={userId} onChange={(e) => setUserId(e.target.value)}>
            <option value="">Valitse asentaja</option>
            {installers.map((m) => (
              <option key={m.user_id} value={m.user_id}>
                {m.full_name}
              </option>
            ))}
          </Select>
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Päivä">
            <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </Field>
          <Field label="Kellonaika" hint="Tyhjä = seuraava vapaa">
            <Input type="time" step={900} value={time} onChange={(e) => setTime(e.target.value)} />
          </Field>
        </div>
      </div>
    </Modal>
  )
}

function CorrectModal({ entry, onClose, onSave }: { entry: Tables<'time_entries'> | null; onClose: () => void; onSave: (min: number, reason: string) => void }) {
  const [min, setMin] = useState('')
  const [reason, setReason] = useState('')
  useEffect(() => {
    setMin(entry?.corrected_minutes ? String(entry.corrected_minutes) : '')
    setReason('')
  }, [entry])
  return (
    <Modal
      open={!!entry}
      onClose={onClose}
      title="Korjaa työaika"
      description="Alkuperäinen kirjaus säilyy. Korjaus ja syy näkyvät työn tiedoissa."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Peruuta
          </Button>
          <Button disabled={!min || !reason.trim()} onClick={() => onSave(Number(min), reason.trim())}>
            Tallenna korjaus
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <Field label="Kesto minuutteina">
          <Input inputMode="numeric" value={min} onChange={(e) => setMin(e.target.value.replace(/\D/g, ''))} />
        </Field>
        <Field label="Korjauksen syy">
          <Input placeholder="Esim. ajastin jäi päälle" value={reason} onChange={(e) => setReason(e.target.value)} />
        </Field>
      </div>
    </Modal>
  )
}

/** Tarjottu vs. toteutunut: tarjouksen sovitut hinnat pysyvät, kustannuksia verrataan toteutuneeseen. */
function QuoteComparison({ quoteId, minutes, usage, laborCost }: { quoteId: string; minutes: number; usage: Tables<'material_usage'>[]; laborCost: number }) {
  const [lines, setLines] = useState<Tables<'quote_lines'>[] | null>(null)
  const [extraCost, setExtraCost] = useState<Map<string, number>>(new Map())
  useEffect(() => {
    void supabase
      .from('quote_lines')
      .select('*')
      .eq('quote_id', quoteId)
      .then(({ data }) => setLines(data ?? []))
  }, [quoteId])
  // Tuotteet, joita tarjouksessa ei ollut: kustannus nykyisistä hinnastoista.
  useEffect(() => {
    if (!lines) return
    const inQuote = new Set(lines.map((l) => l.product_id))
    const missing = [...new Set(usage.map((u) => u.product_id).filter((p): p is string => !!p && !inQuote.has(p)))]
    void Promise.all(
      missing.map(async (p) => {
        const { data } = await supabase.rpc('price_for', { p_org: usage[0].organization_id, p_product: p })
        return [p, Number((data as { unit_cost: number | null }[] | null)?.[0]?.unit_cost ?? 0)] as const
      }),
    ).then((pairs) => setExtraCost(new Map(pairs)))
  }, [lines, usage])
  if (!lines) return null

  const t = quoteTotals(lines)
  const offeredHours = lines.filter((l) => l.kind === 'labor').reduce((s, l) => s + Number(l.qty), 0)
  const offeredLaborCost = lines.filter((l) => l.kind === 'labor').reduce((s, l) => s + (lineCost(l) ?? 0), 0)
  const offeredMatCost = lines.filter((l) => l.kind !== 'labor').reduce((s, l) => s + (lineCost(l) ?? 0), 0)
  const costByProduct = new Map(lines.filter((l) => l.product_id && l.unit_cost != null).map((l) => [l.product_id!, Number(l.unit_cost)]))
  const actualMatCost = usage.reduce((s, u) => s + Number(u.qty) * (costByProduct.get(u.product_id ?? '') ?? extraCost.get(u.product_id ?? '') ?? 0), 0)
  const actualHours = minutes / 60
  const actualLaborCost = actualHours * laborCost
  const offeredMargin = t.net - offeredMatCost - offeredLaborCost
  const actualMargin = t.net - actualMatCost - actualLaborCost
  const pctOf = (m: number) => (t.net > 0 ? `${((m / t.net) * 100).toLocaleString('fi-FI', { maximumFractionDigits: 1 })} %` : '–')
  const h = (n: number) => `${n.toLocaleString('fi-FI', { maximumFractionDigits: 1 })} h`
  const rows: [string, string, string, boolean][] = [
    ['Työtunnit', h(offeredHours), h(actualHours), actualHours > offeredHours * 1.1],
    ['Tarvikekustannus', fmtEur(offeredMatCost), fmtEur(actualMatCost), actualMatCost > offeredMatCost * 1.1],
    ['Työkustannus', fmtEur(offeredLaborCost), fmtEur(actualLaborCost), actualLaborCost > offeredLaborCost * 1.1],
  ]
  return (
    <Card>
      <CardHeader title="Tarjottu vs. toteutunut" sub={`Myynti ${fmtEur(t.net)} + alv (sovittu)`} />
      <table className="w-full text-sm">
        <thead className="text-xs uppercase text-slate-500">
          <tr>
            <th className="pb-1 text-left font-semibold" />
            <th className="pb-1 text-right font-semibold">Tarjottu</th>
            <th className="pb-1 text-right font-semibold">Toteutunut</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {rows.map(([label, a, b, over]) => (
            <tr key={label}>
              <td className="py-1.5 text-slate-600">{label}</td>
              <td className="py-1.5 text-right">{a}</td>
              <td className={`py-1.5 text-right font-semibold ${over ? 'text-rose-700' : ''}`}>{b}</td>
            </tr>
          ))}
          <tr>
            <td className="py-1.5 font-bold">Kate</td>
            <td className="py-1.5 text-right">
              {fmtEur(offeredMargin)}
              <span className="block text-xs text-slate-500">{pctOf(offeredMargin)}</span>
            </td>
            <td className={`py-1.5 text-right font-bold ${actualMargin < offeredMargin ? 'text-rose-700' : 'text-emerald-700'}`}>
              {fmtEur(actualMargin)}
              <span className="block text-xs font-normal">{pctOf(actualMargin)}</span>
            </td>
          </tr>
        </tbody>
      </table>
    </Card>
  )
}
