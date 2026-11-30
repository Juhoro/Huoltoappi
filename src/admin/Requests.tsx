import { Inbox, Globe, Mail, MessageSquare, Mic, Phone, Paperclip } from 'lucide-react'
import { Fragment, useCallback, useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useOrg } from '../auth/AuthProvider'
import { Avatar, Badge, Button, Card, CardHeader, Empty, ListCard, ErrorBox, Field, Input, Modal, PageHeader, Spinner, Textarea } from '../components/ui'
import { VoiceInput } from '../components/VoiceInput'
import { parseRequest } from '../lib/ai'
import { errorMessage, fmtDateTime, joinDot, place, QUOTE_STATUS, REQUEST_STATUS, SOURCE_LABEL } from '../lib/format'
import { supabase, type Tables } from '../lib/supabase'
import { useRealtime } from './data'

export function Requests() {
  const { orgId, org } = useOrg()
  const navigate = useNavigate()
  const [requests, setRequests] = useState<Tables<'quote_requests'>[] | null>(null)
  const [showClosed, setShowClosed] = useState(false)
  const [newOpen, setNewOpen] = useState(false)

  const load = useCallback(async () => {
    const { data } = await supabase.from('quote_requests').select('*').eq('organization_id', orgId).order('created_at', { ascending: false }).limit(200)
    setRequests(data ?? [])
  }, [orgId])

  useEffect(() => {
    void load()
  }, [load])
  useRealtime('requests', ['quote_requests'], load)

  if (!requests) return <Spinner />
  const shown = requests.filter((r) => showClosed || ['new', 'in_progress'].includes(r.status))
  const formUrl = `${location.origin}/pyynto/${org.slug}`

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader
        icon={<Inbox size={22} />}
        title="Pyynnöt"
        subtitle="Saapuneet tarjous- ja huoltopyynnöt"
        actions={
          <>
            <Button variant="secondary" onClick={() => setShowClosed(!showClosed)}>
              {showClosed ? 'Piilota käsitellyt' : 'Näytä käsitellyt'}
            </Button>
            <Button onClick={() => setNewOpen(true)}>+ Uusi pyyntö</Button>
          </>
        }
      />
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm">
        <span className="text-slate-500">Julkinen lomake nettisivuille:</span>
        <a href={formUrl} target="_blank" rel="noreferrer" className="min-w-0 truncate font-semibold text-brand-700 underline">
          {formUrl}
        </a>
        <button className="ml-auto text-xs font-semibold text-slate-600 hover:text-ink" onClick={() => void navigator.clipboard?.writeText(formUrl)}>
          Kopioi linkki
        </button>
      </div>

      <div className="mt-4">
        <section>
          {shown.length === 0 ? (
            <Empty title="Ei avoimia pyyntöjä" icon={<Inbox size={22} />}>Uudet pyynnöt tulevat tähän julkiselta lomakkeelta tai lisäät ne itse.</Empty>
          ) : (
            <div className="stagger grid grid-cols-1 gap-2">
              {shown.map((r) => {
                const SrcIcon = r.source === 'phone' ? Phone : r.source === 'email' ? Mail : r.source === 'form' ? Globe : r.source === 'voice' ? Mic : MessageSquare
                return (
                  <ListCard
                    key={r.id}
                    to={`/hallinta/pyynnot/${r.id}`}
                    accent={r.urgent ? 'bg-rose-500' : r.status === 'new' ? 'bg-brand-500' : undefined}
                    leading={<Avatar tone={r.status === 'new' ? 'brand' : 'slate'} icon={<SrcIcon size={18} />} />}
                    title={r.contact_name}
                    meta={joinDot(SOURCE_LABEL[r.source], fmtDateTime(r.created_at), r.city)}
                    trailing={
                      <span className="flex gap-1">
                        {r.urgent && <Badge className="bg-rose-600 text-white">Kiire</Badge>}
                        <Badge className={REQUEST_STATUS[r.status].cls}>{REQUEST_STATUS[r.status].label}</Badge>
                      </span>
                    }
                  >
                    <span className="mt-1 line-clamp-2 block text-sm text-slate-600">{r.description}</span>
                  </ListCard>
                )
              })}
            </div>
          )}
        </section>
      </div>

      <NewRequestModal
        open={newOpen}
        orgId={orgId}
        onClose={() => setNewOpen(false)}
        onCreated={(id) => {
          setNewOpen(false)
          navigate(`/hallinta/pyynnot/${id}`)
        }}
      />
    </div>
  )
}

/** Uusi pyyntö puhelun aikana: sanele tai kirjoita, tekoäly poimii kentät (valinnainen). */
function NewRequestModal({ open, orgId, onClose, onCreated }: { open: boolean; orgId: string; onClose: () => void; onCreated: (id: string) => void }) {
  const empty = { contact_name: '', phone: '', email: '', address: '', city: '', description: '', urgent: false }
  const [f, setF] = useState(empty)
  const [dictation, setDictation] = useState('')
  const [uncertain, setUncertain] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  async function extract() {
    setBusy(true)
    setNote(null)
    const r = await parseRequest(orgId, dictation)
    setBusy(false)
    if (!r.ok) {
      setNote(`Kenttiä ei poimittu automaattisesti (${r.reason}). Täytä ne käsin – sanelu on kopioitu kuvaukseen.`)
      setF((x) => ({ ...x, description: x.description || dictation }))
      return
    }
    const d = r.data
    setF({ contact_name: d.contact_name, phone: d.phone, email: d.email, address: d.address, city: d.city, description: d.description || dictation, urgent: d.urgent })
    setUncertain(d.uncertain_fields)
  }

  async function save() {
    setError(null)
    const { data, error } = await supabase
      .from('quote_requests')
      .insert({ organization_id: orgId, ...f, source: dictation ? 'voice' : 'phone' })
      .select('id')
      .single()
    if (error) setError(errorMessage(error))
    else {
      setF(empty)
      setDictation('')
      setUncertain([])
      onCreated(data.id)
    }
  }

  const hl = (k: string) => (uncertain.includes(k) ? 'border-amber-400 bg-amber-50' : '')
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value })

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Uusi tarjouspyyntö"
      description="Sanele puhelun aikana tai täytä kentät käsin."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Peruuta
          </Button>
          <Button disabled={!f.contact_name.trim() || !f.description.trim()} onClick={() => void save()}>
            Tallenna pyyntö
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <div className="rounded-xl bg-slate-50 p-3">
          <VoiceInput value={dictation} onChange={setDictation} rows={2} big={false} placeholder="Nimi, numero, osoite ja mitä tarvitaan" />
          {dictation.trim() && (
            <Button variant="secondary" className="mt-2 w-full" disabled={busy} onClick={() => void extract()}>
              {busy ? 'Poimitaan…' : '✨ Täytä kentät sanelusta'}
            </Button>
          )}
        </div>
        {note && <p className="text-sm text-amber-800">{note}</p>}
        {uncertain.length > 0 && <p className="text-xs text-amber-800">Keltaiset kentät ovat epävarmoja – tarkista.</p>}
        <div className="grid gap-2 sm:grid-cols-2">
          <Field label="Nimi *">
            <Input className={hl('contact_name')} value={f.contact_name} onChange={set('contact_name')} />
          </Field>
          <Field label="Puhelin">
            <Input className={hl('phone')} value={f.phone} onChange={set('phone')} />
          </Field>
          <Field label="Osoite">
            <Input className={hl('address')} value={f.address} onChange={set('address')} />
          </Field>
          <Field label="Kaupunki">
            <Input className={hl('city')} value={f.city} onChange={set('city')} />
          </Field>
        </div>
        <Field label="Sähköposti">
          <Input className={hl('email')} value={f.email} onChange={set('email')} />
        </Field>
        <Field label="Kuvaus *">
          <Textarea className={hl('description')} rows={3} value={f.description} onChange={set('description')} />
        </Field>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" className="h-4 w-4" checked={f.urgent} onChange={(e) => setF({ ...f, urgent: e.target.checked })} /> Kiireellinen
        </label>
        <ErrorBox error={error} />
      </div>
    </Modal>
  )
}

export function RequestView() {
  const { id } = useParams<{ id: string }>()
  const { orgId, perms } = useOrg()
  const navigate = useNavigate()
  const [r, setR] = useState<Tables<'quote_requests'> | null>(null)
  const [quotes, setQuotes] = useState<Tables<'quotes'>[]>([])
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    void Promise.all([
      supabase.from('quote_requests').select('*').eq('id', id!).maybeSingle(),
      perms.quote ? supabase.from('quotes').select('*').eq('quote_request_id', id!) : Promise.resolve({ data: [] as Tables<'quotes'>[] }),
    ]).then(([a, b]) => {
      setR(a.data)
      setQuotes(b.data ?? [])
    })
  }, [id, perms.quote])

  if (!r) return <Spinner />

  /** Asiakas luodaan pyynnön tiedoista, jos sitä ei vielä ole. */
  async function ensureCustomer(): Promise<string> {
    if (r!.customer_id) return r!.customer_id
    const { data, error } = await supabase
      .from('customers')
      .insert({ organization_id: orgId, name: r!.contact_name, phone: r!.phone, email: r!.email, address: r!.address, city: r!.city })
      .select('id')
      .single()
    if (error) throw error
    await supabase.from('quote_requests').update({ customer_id: data.id }).eq('id', r!.id)
    return data.id
  }

  async function makeQuote() {
    try {
      const customerId = await ensureCustomer()
      const { data, error } = await supabase
        .from('quotes')
        .insert({
          organization_id: orgId,
          quote_request_id: r!.id,
          customer_id: customerId,
          title: r!.description.split(/[.!?\n]/)[0].slice(0, 80),
          description: r!.description,
          address: r!.address,
          city: r!.city,
          valid_until: new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10),
        })
        .select('id')
        .single()
      if (error) throw error
      await supabase.from('quote_requests').update({ status: 'in_progress' }).eq('id', r!.id)
      navigate(`/hallinta/tarjoukset/${data.id}`)
    } catch (e) {
      setError(errorMessage(e))
    }
  }

  async function setStatus(status: string) {
    await supabase.from('quote_requests').update({ status }).eq('id', r!.id)
    setR({ ...r!, status })
  }

  const openQuote = quotes.find((q) => ['draft', 'sent'].includes(q.status))
  const closed = ['accepted', 'rejected'].includes(r.status)

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <Link to="/hallinta/pyynnot" className="inline-block text-sm font-semibold text-brand-700">
        ← Pyynnöt
      </Link>
      <Card>
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-2xl font-bold leading-tight">{r.contact_name}</h1>
            <p className="text-sm text-slate-500">{joinDot(SOURCE_LABEL[r.source], fmtDateTime(r.created_at))}</p>
          </div>
          <span className="flex shrink-0 gap-1">
            {r.urgent && <Badge className="bg-rose-600 text-white">Kiire</Badge>}
            <Badge className={REQUEST_STATUS[r.status].cls}>{REQUEST_STATUS[r.status].label}</Badge>
          </span>
        </div>
        <p className="mt-3 whitespace-pre-wrap">{r.description}</p>
        <dl className="mt-3 grid gap-x-4 gap-y-1 border-t border-slate-100 pt-3 text-sm sm:grid-cols-[auto_1fr]">
          {place(r.address, r.city) && (
            <>
              <dt className="text-slate-500">Osoite</dt>
              <dd>{place(r.address, r.city)}</dd>
            </>
          )}
          {r.phone && (
            <>
              <dt className="text-slate-500">Puhelin</dt>
              <dd>
                <a className="text-brand-700 underline" href={`tel:${r.phone.replace(/\s/g, '')}`}>
                  {r.phone}
                </a>
              </dd>
            </>
          )}
          {r.email && (
            <>
              <dt className="text-slate-500">Sähköposti</dt>
              <dd>
                <a className="text-brand-700 underline" href={`mailto:${r.email}`}>
                  {r.email}
                </a>
              </dd>
            </>
          )}
        </dl>
        <RequestExtras request={r} />
      </Card>
      <ErrorBox error={error} />

      {!closed && (
        <Card>
          <CardHeader title="Seuraava vaihe" />
          <div className="flex flex-wrap gap-2">
            {perms.quote &&
              (openQuote ? (
                <Button onClick={() => navigate(`/hallinta/tarjoukset/${openQuote.id}`)}>Jatka tarjousta →</Button>
              ) : (
                <Button onClick={() => void makeQuote()}>Tee tarjous</Button>
              ))}
            {perms.dispatch && (
              <Button variant={perms.quote ? 'secondary' : 'primary'} onClick={() => navigate('/hallinta/tyot/uusi', { state: { request: r } })}>
                Luo työ suoraan
              </Button>
            )}
            <Button variant="ghost" className="text-rose-700 hover:bg-rose-50 sm:ml-auto" onClick={() => confirm('Hylätäänkö pyyntö?') && void setStatus('rejected')}>
              Hylkää pyyntö
            </Button>
          </div>
          {perms.quote && perms.dispatch && (
            <p className="mt-2 text-xs text-slate-500">Suora työ sopii pieniin ja kiireellisiin keikkoihin, joihin ei tarvita tarjousta.</p>
          )}
        </Card>
      )}

      {quotes.length > 0 && (
        <Card>
          <CardHeader title="Tarjoukset" />
          <ul className="divide-y divide-slate-100">
            {quotes.map((q) => (
              <li key={q.id}>
                <Link to={`/hallinta/tarjoukset/${q.id}`} className="flex items-center justify-between gap-2 py-2 hover:text-brand-700">
                  <span className="font-semibold">{q.title}</span>
                  <Badge className={QUOTE_STATUS[q.status].cls}>{QUOTE_STATUS[q.status].label}</Badge>
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  )
}


/** Kanavan lisätiedot (lomakkeen muut kentät) ja liitteet. */
function RequestExtras({ request: r }: { request: Tables<'quote_requests'> }) {
  const [files, setFiles] = useState<{ id: string; filename: string; url: string | null; size_bytes: number | null }[]>([])
  const [channel, setChannel] = useState<string | null>(null)
  useEffect(() => {
    void (async () => {
      const { data } = await supabase.from('quote_request_attachments').select('id, filename, path, size_bytes').eq('request_id', r.id)
      if (data?.length) {
        const { data: signed } = await supabase.storage.from('request-files').createSignedUrls(
          data.map((d) => d.path),
          600,
        )
        setFiles(data.map((d, i) => ({ id: d.id, filename: d.filename, size_bytes: d.size_bytes, url: signed?.[i]?.signedUrl ?? null })))
      }
      if (r.channel_id) {
        const { data: ch } = await supabase.from('request_channels').select('name').eq('id', r.channel_id).maybeSingle()
        setChannel(ch?.name ?? null)
      }
    })()
  }, [r.id, r.channel_id])
  const extra = Object.entries((r.extra ?? {}) as Record<string, string>)
  if (!extra.length && !files.length && !channel) return null
  return (
    <div className="mt-3 space-y-3 border-t border-slate-100 pt-3 text-sm">
      {channel && (
        <p className="text-xs text-slate-500">
          Kanava: <span className="font-semibold text-slate-700">{channel}</span>
        </p>
      )}
      {extra.length > 0 && (
        <dl className="grid gap-x-4 gap-y-1 sm:grid-cols-[auto_1fr]">
          {extra.map(([k, v]) => (
            <Fragment key={k}>
              <dt className="text-slate-500">{k}</dt>
              <dd className="whitespace-pre-wrap">{v}</dd>
            </Fragment>
          ))}
        </dl>
      )}
      {files.length > 0 && (
        <div>
          <p className="mb-1 text-xs font-semibold uppercase text-slate-500">Liitteet</p>
          <ul className="flex flex-wrap gap-2">
            {files.map((f) => (
              <li key={f.id}>
                <a href={f.url ?? '#'} target="_blank" rel="noreferrer" className="flex items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 py-1.5 text-sm font-medium hover:border-slate-400">
                  <Paperclip size={14} /> {f.filename}
                  {f.size_bytes ? <span className="text-xs text-slate-400">{Math.max(1, Math.round(f.size_bytes / 1024))} kt</span> : null}
                </a>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}
