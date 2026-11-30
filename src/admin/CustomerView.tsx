import { ClipboardList, FileText, Inbox, Mail, MapPin, Pencil, Phone, Receipt, User } from 'lucide-react'
import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useOrg } from '../auth/AuthProvider'
import { JobStatusBadge } from '../components/StatusBadge'
import { Badge, Button, Card, ErrorBox, LinkButton, PageHeader, Spinner, StatRow, StatTile } from '../components/ui'
import { errorMessage, fmtDate, isoDate, joinDot, place, QUOTE_STATUS, REQUEST_STATUS } from '../lib/format'
import { supabase, type Tables } from '../lib/supabase'
import { CustomerModal } from './Customers'
import { useRealtime } from './data'

type Job = Pick<Tables<'jobs'>, 'id' | 'title' | 'status' | 'address' | 'city' | 'created_at' | 'completed_at'> & { job_visits: { visit_date: string; status: string }[] }
type Data = {
  customer: Tables<'customers'>
  sites: Tables<'sites'>[]
  quotes: Pick<Tables<'quotes'>, 'id' | 'title' | 'status' | 'created_at' | 'valid_until' | 'revision'>[]
  requests: Pick<Tables<'quote_requests'>, 'id' | 'description' | 'status' | 'created_at'>[]
  jobs: Job[]
}

const FINISHED = ['done', 'billable', 'invoiced']

/** Asiakkaan kaikki tiedot yhdessä näkymässä. Osiot näkyvät käyttäjän oikeuksien mukaan (RLS rajaa myös tietokannassa). */
export function CustomerView() {
  const { id } = useParams<{ id: string }>()
  const { orgId, perms } = useOrg()
  const [d, setD] = useState<Data | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [edit, setEdit] = useState(false)

  const load = useCallback(async () => {
    const none = Promise.resolve({ data: [], error: null })
    const [c, s, q, r, j] = await Promise.all([
      supabase.from('customers').select('*').eq('id', id!).eq('organization_id', orgId).maybeSingle(),
      supabase.from('sites').select('*').eq('customer_id', id!).order('address'),
      perms.quote ? supabase.from('quotes').select('id, title, status, created_at, valid_until, revision').eq('customer_id', id!).order('created_at', { ascending: false }) : none,
      perms.requests ? supabase.from('quote_requests').select('id, description, status, created_at').eq('customer_id', id!).order('created_at', { ascending: false }) : none,
      perms.dispatch || perms.billing
        ? supabase.from('jobs').select('id, title, status, address, city, created_at, completed_at, job_visits(visit_date, status)').eq('customer_id', id!).order('created_at', { ascending: false })
        : none,
    ])
    const err = c.error ?? s.error ?? q.error ?? r.error ?? j.error
    if (err || !c.data) return setError(err ? errorMessage(err) : 'Asiakasta ei löydy')
    setD({ customer: c.data, sites: s.data ?? [], quotes: q.data ?? [], requests: r.data ?? [], jobs: (j.data ?? []) as Job[] })
  }, [id, orgId, perms.quote, perms.requests, perms.dispatch, perms.billing])
  useEffect(() => {
    void load()
  }, [load])
  useRealtime(`customer-${id}`, ['jobs', 'job_visits'], load)

  if (!d) return error ? <ErrorBox error={error} /> : <Spinner />
  const c = d.customer
  const openJobs = d.jobs.filter((j) => !FINISHED.includes(j.status))
  const doneJobs = d.jobs.filter((j) => FINISHED.includes(j.status))
  const openQuotes = d.quotes.filter((q) => ['draft', 'sent'].includes(q.status))
  const openRequests = d.requests.filter((r) => ['new', 'in_progress'].includes(r.status))
  const showJobs = perms.dispatch || perms.billing

  return (
    <div className="mx-auto max-w-5xl space-y-4">
      <Link to="/hallinta/asiakkaat" className="inline-block text-sm font-semibold text-brand-700">
        ← Asiakkaat
      </Link>
      <PageHeader
        icon={<User size={22} />}
        title={c.name}
        subtitle={place(c.address, c.city)}
        actions={
          <>
            {perms.dispatch && (
              <LinkButton to="/hallinta/tyot/uusi" variant="primary">
                + Uusi työ
              </LinkButton>
            )}
            <Button variant="secondary" onClick={() => setEdit(true)}>
              <Pencil size={15} /> Muokkaa
            </Button>
          </>
        }
      />
      <ErrorBox error={error} />
      <StatRow>
        {perms.requests && <StatTile icon={<Inbox size={20} />} label="Avoimet pyynnöt" value={openRequests.length} />}
        {perms.quote && <StatTile icon={<FileText size={20} />} label="Avoimet tarjoukset" value={openQuotes.length} tone="brand" />}
        {perms.dispatch && <StatTile icon={<ClipboardList size={20} />} label="Avoimet työt" value={openJobs.length} tone="amber" />}
        {showJobs && <StatTile icon={<Receipt size={20} />} label="Valmiit työt" value={doneJobs.length} tone="emerald" />}
      </StatRow>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Section title="Yhteystiedot">
          <div className="space-y-2 text-sm">
            <p className="flex items-center gap-2">
              <Phone size={15} className="text-slate-400" /> {c.phone ? <a className="text-brand-700" href={`tel:${c.phone}`}>{c.phone}</a> : 'Ei puhelinta'}
            </p>
            <p className="flex items-center gap-2">
              <Mail size={15} className="text-slate-400" /> {c.email ? <a className="break-all text-brand-700" href={`mailto:${c.email}`}>{c.email}</a> : 'Ei sähköpostia'}
            </p>
            <p className="flex items-center gap-2">
              <MapPin size={15} className="text-slate-400" /> {place(c.address, c.city) || 'Ei osoitetta'}
            </p>
          </div>
        </Section>
        <Section title={`Kohteet (${d.sites.length})`} empty={!d.sites.length && 'Ei kohteita'}>
          {d.sites.map((s) => (
            <p key={s.id} className="py-1.5 text-sm">
              {s.name && <b>{s.name}: </b>}
              {place(s.address, s.city)}
            </p>
          ))}
        </Section>
        {perms.dispatch && (
          <Section title={`Avoimet työt (${openJobs.length})`} empty={!openJobs.length && 'Ei avoimia töitä'}>
            {openJobs.map((j) => (
              <JobRow key={j.id} j={j} link />
            ))}
          </Section>
        )}
        {perms.quote && (
          <Section title={`Tarjoukset (${d.quotes.length})`} empty={!d.quotes.length && 'Ei tarjouksia'}>
            {d.quotes.map((q) => (
              <Row key={q.id} to={`/hallinta/tarjoukset/${q.id}`} title={q.title} meta={joinDot(fmtDate(q.created_at), q.valid_until && `voimassa ${fmtDate(q.valid_until)}`)}>
                <Badge className={QUOTE_STATUS[q.status].cls}>{QUOTE_STATUS[q.status].label}</Badge>
              </Row>
            ))}
          </Section>
        )}
        {perms.requests && (
          <Section title={`Pyynnöt (${d.requests.length})`} empty={!d.requests.length && 'Ei pyyntöjä'}>
            {d.requests.map((r) => (
              <Row key={r.id} to={`/hallinta/pyynnot/${r.id}`} title={r.description} meta={fmtDate(r.created_at)}>
                <Badge className={REQUEST_STATUS[r.status].cls}>{REQUEST_STATUS[r.status].label}</Badge>
              </Row>
            ))}
          </Section>
        )}
        {showJobs && (
          <Section title={`Valmiit ja laskutetut työt (${doneJobs.length})`} empty={!doneJobs.length && 'Ei valmiita töitä'}>
            {doneJobs.map((j) => (
              <JobRow key={j.id} j={j} link={perms.dispatch} />
            ))}
          </Section>
        )}
      </div>
      {edit && (
        <CustomerModal
          id={c.id}
          orgId={orgId}
          onClose={() => {
            setEdit(false)
            void load() // kohteet tallentuvat heti, vaikka ikkuna suljettaisiin
          }}
          onSaved={load}
        />
      )}
    </div>
  )
}

function Section({ title, empty, children }: { title: string; empty?: string | false; children?: ReactNode }) {
  return (
    <Card>
      <h2 className="mb-2 font-bold">{title}</h2>
      {empty ? <p className="text-sm text-slate-500">{empty}</p> : <div className="max-h-80 divide-y divide-slate-100 overflow-y-auto">{children}</div>}
    </Card>
  )
}

function Row({ to, title, meta, children }: { to?: string; title: string; meta: string; children: ReactNode }) {
  const body = (
    <>
      <span className="min-w-0">
        <span className="block truncate font-semibold">{title}</span>
        <span className="block text-xs text-slate-500">{meta}</span>
      </span>
      <span className="shrink-0">{children}</span>
    </>
  )
  const cls = 'flex items-center justify-between gap-3 px-1 py-2 text-sm'
  return to ? (
    <Link to={to} className={`${cls} rounded-lg hover:bg-slate-50`}>
      {body}
    </Link>
  ) : (
    <div className={cls}>{body}</div>
  )
}

function JobRow({ j, link }: { j: Job; link: boolean }) {
  const next = j.job_visits
    .filter((v) => v.status === 'planned' && v.visit_date >= isoDate())
    .map((v) => v.visit_date)
    .sort()[0]
  return (
    <Row
      to={link ? `/hallinta/tyot/${j.id}` : undefined}
      title={j.title}
      meta={joinDot(place(j.address, j.city), FINISHED.includes(j.status) ? `valmis ${fmtDate(j.completed_at)}` : next ? `käynti ${fmtDate(next)}` : 'ei tulevaa käyntiä')}
    >
      <JobStatusBadge status={j.status} />
    </Row>
  )
}
