import { useCallback, useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { CircleCheckBig, Navigation, Pause, Phone, Play, Plus } from 'lucide-react'
import { Attachments } from '../components/Attachments'
import { ReportView } from '../components/ReportView'
import { JobStatusBadge, UrgentBadge } from '../components/StatusBadge'
import { Button, Card, ErrorBox, Modal, Notice, Spinner, Textarea } from '../components/ui'
import { VoiceInput } from '../components/VoiceInput'
import { errorMessage, fmtDateTime, isoDate, place, uuid } from '../lib/format'
import { runOrQueue } from '../lib/offline'
import { supabase, type Tables } from '../lib/supabase'
import { mapsUrl } from './data'
import { useInstaller } from './InstallerLayout'
import { JobInfoButton } from './JobInfo'

const WAIT_REASONS = ['Osa puuttuu', 'Odottaa asiakkaan hyväksyntää', 'Tarvitaan jatkokäynti']

export function JobDetail() {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const { timer } = useInstaller()
  const [job, setJob] = useState<Tables<'jobs'> | null>(null)
  const [reports, setReports] = useState<Tables<'job_reports'>[]>([])
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [waitOpen, setWaitOpen] = useState(false)
  const [extraOpen, setExtraOpen] = useState(false)
  const [photoKey, setPhotoKey] = useState(0)
  const [notice, setNotice] = useState<string | null>(null)

  const load = useCallback(async () => {
    const [j, r] = await Promise.all([
      supabase.from('jobs').select('*').eq('id', id!).maybeSingle(),
      supabase.from('job_reports').select('*').eq('job_id', id!).order('version', { ascending: false }),
    ])
    if (j.error) setError(errorMessage(j.error))
    else if (!j.data) setError('Työtä ei löydy tai sinulla ei ole siihen oikeutta.')
    setJob(j.data)
    setReports(r.data ?? [])
  }, [id])

  useEffect(() => {
    void load()
  }, [load])

  if (error) return <ErrorBox error={error} />
  if (!job) return <Spinner />

  const running = timer.active?.jobId === job.id
  const otherRunning = timer.active && !running
  const finished = ['done', 'billable', 'invoiced'].includes(job.status)

  async function act(fn: () => Promise<{ queued: boolean }>, okText: string) {
    setBusy(true)
    setError(null)
    try {
      const r = await fn()
      setNotice(r.queued ? `${okText} (tallennettu puhelimeen, lähetetään kun yhteys palaa)` : okText)
      await load()
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-4">
      <Link to="/asentaja" className="inline-block text-sm font-semibold text-brand-700">
        ← Takaisin
      </Link>
      <div>
        <div className="flex items-start justify-between gap-3">
          <h1 className="text-2xl font-bold leading-tight">{job.title}</h1>
          <JobInfoButton jobId={job.id} title={job.title} description={job.description} />
        </div>
        <p className="text-slate-600">{place(job.address, job.city)}</p>
        {job.contact_name && <p className="text-sm text-slate-500">Yhteyshenkilö: {job.contact_name}</p>}
        <div className="mt-2 flex flex-wrap gap-1.5">
          <UrgentBadge priority={job.priority} />
          <JobStatusBadge status={job.status} />
        </div>
      </div>

      {notice && <Notice tone="ok">{notice}</Notice>}
      {job.status === 'waiting' && job.waiting_reason && <Notice tone="warn">Odottaa: {job.waiting_reason}</Notice>}

      <div className={`grid gap-2 ${job.contact_phone ? 'grid-cols-2' : 'grid-cols-1'}`}>
        <a href={mapsUrl(job.address, job.city)} target="_blank" rel="noreferrer" className="tap flex items-center justify-center gap-2 rounded-2xl bg-white font-semibold shadow-[0_0_0_1px_rgba(15,23,42,0.08)] transition active:scale-[0.97]">
          <Navigation size={18} /> Navigoi
        </a>
        {job.contact_phone && (
          <a href={`tel:${job.contact_phone.replace(/\s/g, '')}`} className="tap flex items-center justify-center gap-2 rounded-2xl bg-white font-semibold shadow-[0_0_0_1px_rgba(15,23,42,0.08)] transition active:scale-[0.97]">
            <Phone size={18} /> Soita
          </a>
        )}
      </div>

      {!finished && (
        <div className="space-y-2">
          {running ? (
            <div className="rounded-3xl bg-amber-100 p-4">
              <div className="mb-3 flex items-baseline justify-between">
                <p className="text-sm font-semibold text-amber-900">Työaika käynnissä</p>
                <p className="text-3xl font-bold tabular-nums text-amber-950">{timer.elapsedLabel}</p>
              </div>
              <Button big variant="success" className="w-full" onClick={() => navigate(`/asentaja/tyo/${job.id}/valmis`)}>
                <CircleCheckBig size={22} /> Päätä työ – kirjaa ja raportoi
              </Button>
            </div>
          ) : (
            <>
              <Button big className="w-full" disabled={busy} onClick={() => act(() => timer.start(job.id, job.title), 'Työ aloitettu')}>
                <Play size={20} fill="currentColor" /> Aloita työ
              </Button>
              {otherRunning && <p className="text-center text-xs text-slate-500">Aloittaminen lopettaa käynnissä olevan työn: {timer.active!.jobTitle}</p>}
            </>
          )}
          <div className={`grid gap-2 ${running ? 'grid-cols-2' : 'grid-cols-3'}`}>
            {!running && (
              <Button variant="secondary" className="tap flex-col gap-1 py-2 text-xs sm:flex-row sm:text-sm" onClick={() => navigate(`/asentaja/tyo/${job.id}/valmis`)}>
                <CircleCheckBig size={17} /> Päätä työ
              </Button>
            )}
            <Button variant="secondary" className="tap flex-col gap-1 py-2 text-xs sm:flex-row sm:text-sm" onClick={() => setWaitOpen(true)}>
              <Pause size={17} /> Jää kesken
            </Button>
            <Button variant="secondary" className="tap flex-col gap-1 py-2 text-xs sm:flex-row sm:text-sm" onClick={() => setExtraOpen(true)}>
              <Plus size={17} /> Lisätyö
            </Button>
          </div>
        </div>
      )}

      {job.status === 'done' && job.completed_at && isoDate(new Date(job.completed_at)) === isoDate() && (
        <Button
          variant="secondary"
          className="tap w-full"
          disabled={busy}
          onClick={() => confirm('Palautetaanko työ työn alle?') && void act(() => runOrQueue('reopen_own_job', { p_job_id: job.id }, `Palautus: ${job.title}`), 'Työ palautettu työn alle')}
        >
          ↩ Palauta työn alle
        </Button>
      )}

      <ErrorBox error={error} />

      <Card>
        <h2 className="mb-2 font-bold">Kuvat</h2>
        <Attachments key={photoKey} orgId={job.organization_id} jobId={job.id} canUpload={!finished} />
      </Card>

      {reports.length > 0 && (
        <Card>
          <h2 className="mb-2 font-bold">Raportti</h2>
          {reports.slice(0, 1).map((r) => (
            <div key={r.id} className="border-t border-slate-100 py-2 first:border-0">
              <p className="mb-1 text-xs text-slate-500">
                Versio {r.version} · {r.confirmed_at ? `vahvistettu ${fmtDateTime(r.confirmed_at)}` : 'luonnos'}
              </p>
              <ReportView structured={r.structured} raw={r.raw_text} />
            </div>
          ))}
        </Card>
      )}

      <WaitModal
        open={waitOpen}
        orgId={job.organization_id}
        jobId={job.id}
        onClose={() => {
          setWaitOpen(false)
          setPhotoKey((k) => k + 1)
        }}
        onSubmit={async (reason) => {
          setWaitOpen(false)
          setPhotoKey((k) => k + 1)
          if (running) await timer.stop()
          await act(() => runOrQueue('set_job_waiting', { p_job_id: job.id, p_reason: reason }, `Kesken: ${job.title}`), 'Työ merkitty keskeneräiseksi')
        }}
      />
      <ExtraWorkModal
        open={extraOpen}
        onClose={() => setExtraOpen(false)}
        onSubmit={async (text) => {
          setExtraOpen(false)
          await act(
            () => runOrQueue('add_extra_work', { p_job_id: job.id, p_event_id: uuid(), p_description: text }, `Lisätyö: ${job.title}`),
            'Lisätyö kirjattu työnjohdon hyväksyttäväksi',
          )
        }}
      />
    </div>
  )
}

function WaitModal({ open, orgId, jobId, onClose, onSubmit }: { open: boolean; orgId: string; jobId: string; onClose: () => void; onSubmit: (reason: string) => void }) {
  const [reason, setReason] = useState(WAIT_REASONS[0])
  const [detail, setDetail] = useState('')
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Miksi työ jää kesken?"
      footer={
        <>
          <Button variant="secondary" className="tap flex-col gap-1 py-2 text-xs sm:flex-row sm:text-sm" onClick={onClose}>
            Peruuta
          </Button>
          <Button className="tap" onClick={() => onSubmit(detail.trim() ? `${reason}: ${detail.trim()}` : reason)}>
            Merkitse kesken
          </Button>
        </>
      }
    >
      <div className="space-y-2">
        {WAIT_REASONS.map((r) => (
          <button
            key={r}
            type="button"
            onClick={() => setReason(r)}
            className={`tap flex w-full items-center gap-3 rounded-xl border px-4 text-left font-semibold ${reason === r ? 'border-primary bg-brand-50 ring-1 ring-primary' : 'border-slate-300 bg-white'}`}
          >
            <span className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2 ${reason === r ? 'border-primary' : 'border-slate-300'}`}>
              {reason === r && <span className="h-2.5 w-2.5 rounded-full bg-primary" />}
            </span>
            {r}
          </button>
        ))}
        <Textarea rows={2} placeholder="Tarkenna (esim. mikä osa puuttuu)" value={detail} onChange={(e) => setDetail(e.target.value)} />
        <p className="pt-2 text-sm font-semibold text-slate-700">Kuvat</p>
        <Attachments orgId={orgId} jobId={jobId} canUpload />
      </div>
    </Modal>
  )
}

function ExtraWorkModal({ open, onClose, onSubmit }: { open: boolean; onClose: () => void; onSubmit: (text: string) => void }) {
  const [text, setText] = useState('')
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Lisätyö"
      description="Työnjohto hyväksyy lisätyön ennen laskutusta."
      footer={
        <>
          <Button variant="secondary" className="tap flex-col gap-1 py-2 text-xs sm:flex-row sm:text-sm" onClick={onClose}>
            Peruuta
          </Button>
          <Button
            className="tap"
            disabled={!text.trim()}
            onClick={() => {
              onSubmit(text.trim())
              setText('')
            }}
          >
            Lähetä
          </Button>
        </>
      }
    >
      <VoiceInput value={text} onChange={setText} rows={3} big={false} placeholder="Esim. kattovalaisimen kupu haljennut, vaihdettava" />
    </Modal>
  )
}
