import { JOB_STATUS, READINESS, type JobStatus } from '../lib/format'
import { Badge } from './ui'

export function JobStatusBadge({ status }: { status: string }) {
  const s = JOB_STATUS[status as JobStatus] ?? JOB_STATUS.draft
  return <Badge className={s.cls}>{s.label}</Badge>
}

/** Tarviketilanne ei enää koske valmista työtä. */
export function ReadinessBadge({ readiness, jobStatus }: { readiness: string | null | undefined; jobStatus: string }) {
  if (!readiness || readiness === 'no_materials' || ['done', 'billable', 'invoiced'].includes(jobStatus)) return null
  const r = READINESS[readiness]
  return <Badge className={r.cls}>{r.label}</Badge>
}

export function UrgentBadge({ priority }: { priority: string | null | undefined }) {
  if (priority !== 'urgent') return null
  return <Badge className="bg-rose-50 text-rose-700">Kiireellinen</Badge>
}

/** Onko henkilö töissä (päivä aloitettu). */
export function WorkPill({ working }: { working: boolean }) {
  return (
    <span className={`inline-flex shrink-0 items-center gap-2 whitespace-nowrap rounded-lg px-2.5 py-1.5 text-xs font-semibold leading-none ${working ? 'bg-emerald-50 text-emerald-800' : 'bg-slate-100 text-slate-600'}`}>
      <span className={`h-2 w-2 rounded-full ${working ? 'animate-pulse bg-emerald-500' : 'bg-slate-400'}`} />
      {working ? 'Töissä' : 'Ei töissä'}
    </span>
  )
}
