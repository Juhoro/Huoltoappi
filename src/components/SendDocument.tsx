import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useOrg } from '../auth/AuthProvider'
import { useRealtime } from '../admin/data'
import { Segmented } from './Segmented'
import { errorMessage, fmtDateTime, uuid } from '../lib/format'
import { supabase, type Tables } from '../lib/supabase'
import { Badge, Button, Card, CardHeader, ErrorBox, Field, Input, Modal, Notice, Textarea } from './ui'

type Entity = 'quote' | 'report'
type Method = 'mail' | 'client' | 'download'
type Delivery = 'pdf' | 'link' | 'both'
export type Prepared = { documentId: string; revision: number; sha256: string }

type MailStatus = { provider: string; sender_email: string; status: string; last_error: string | null }

/** Lähetys on idempotentti (sama avain ei lähetä toista viestiä), joten tilapäinen 5xx yritetään kerran uudelleen. */
async function invoke<T>(fn: string, body: Record<string, unknown>): Promise<T> {
  let { data, error } = await supabase.functions.invoke(fn, { body })
  if (error && ((error as { context?: Response }).context?.status ?? 0) >= 500) {
    await new Promise((r) => setTimeout(r, 1500))
    ;({ data, error } = await supabase.functions.invoke(fn, { body }))
  }
  if (error) {
    let msg = errorMessage(error)
    try {
      const j = await (error as { context?: Response })?.context?.json()
      if (j?.error) msg = j.error
    } catch {
      /* ohitetaan */
    }
    throw new Error(msg)
  }
  return data as T
}

const splitEmails = (s: string) =>
  s
    .split(/[,;\s]+/)
    .map((x) => x.trim())
    .filter(Boolean)

/**
 * Lähetys asiakkaalle: yrityksen sähköpostista, omasta sähköpostiohjelmasta tai PDF-latauksena.
 * Idempotency-avain luodaan, kun dialogi avataan: uudelleenyritys ei koskaan lähetä toista viestiä.
 */
export function SendDocumentModal({
  open,
  onClose,
  onDone,
  entity,
  entityId,
  prepare,
  defaults,
}: {
  open: boolean
  onClose: () => void
  onDone: () => void
  entity: Entity
  entityId: string
  prepare: () => Promise<Prepared>
  defaults: { to: string; subject: string; message: string }
}) {
  const { org, orgId, perms } = useOrg()
  const canMail = perms.features.own_mail
  const canLink = perms.features.online_acceptance
  const [mail, setMail] = useState<MailStatus | null | undefined>(undefined)
  const [key, setKey] = useState(uuid())
  const [method, setMethod] = useState<Method>('download')
  const [delivery, setDelivery] = useState<Delivery>(entity === 'report' || !perms.features.online_acceptance ? 'pdf' : (org.mail_default_delivery as Delivery))
  const [to, setTo] = useState(defaults.to)
  const [cc, setCc] = useState('')
  const [subject, setSubject] = useState(defaults.subject)
  const [message, setMessage] = useState(defaults.message)
  const [step, setStep] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [result, setResult] = useState<{ status: string; linkUrl?: string | null; pdfUrl?: string | null; error?: string } | null>(null)
  // Käyttäjän valitsema lähetystapa voittaa aina myöhässä saapuvan oletuksen.
  const chosen = useRef(false)

  useEffect(() => {
    if (!open) return
    setKey(uuid())
    setResult(null)
    setError(null)
    setTo(defaults.to)
    setSubject(defaults.subject)
    setMessage(defaults.message)
    chosen.current = false
    setMail(undefined)
    let cancelled = false
    void supabase.rpc('mail_status', { p_org: orgId }).then(({ data }) => {
      if (cancelled) return
      const m = (data as MailStatus[] | null)?.[0] ?? null
      setMail(m)
      if (!chosen.current) setMethod(canMail && m && m.status === 'active' ? 'mail' : 'download')
    })
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  async function send(useKey = key) {
    setError(null)
    setResult(null)
    try {
      setStep('Lukitaan versio ja luodaan PDF…')
      const doc = await prepare()
      setStep(method === 'mail' ? 'Lähetetään…' : 'Valmistellaan…')
      const r = await invoke<{ status: string; linkUrl?: string | null; pdfUrl?: string | null; error?: string; message?: { status: string; error: string | null } }>('send-document', {
        idempotencyKey: useKey,
        entity,
        entityId,
        revision: doc.revision,
        documentId: doc.documentId,
        method,
        delivery,
        to: splitEmails(to),
        cc: splitEmails(cc),
        subject,
        message,
      })
      const status = r.message?.status ?? r.status
      setResult({ status, linkUrl: r.linkUrl, pdfUrl: r.pdfUrl, error: r.error ?? r.message?.error ?? undefined })
      if (status === 'opened_client') {
        const body = r.linkUrl ? `${message}\n\nAvaa tarjous: ${r.linkUrl}` : message
        const q = new URLSearchParams({ subject, body, ...(cc ? { cc } : {}) }).toString().replace(/\+/g, '%20')
        if (delivery !== 'link' && r.pdfUrl) window.open(r.pdfUrl, '_blank')
        location.href = `mailto:${encodeURIComponent(splitEmails(to).join(','))}?${q}`
      }
      if (status === 'downloaded' && r.pdfUrl) window.open(r.pdfUrl, '_blank')
      if (['sent', 'opened_client', 'downloaded'].includes(status)) onDone()
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setStep(null)
    }
  }

  const done = result && ['sent', 'opened_client', 'downloaded'].includes(result.status)
  const mailReady = canMail && mail && mail.status === 'active'
  const option = (m: Method, title: string, sub: string, disabled = false) => (
    <label className={`flex gap-3 rounded-xl border px-3 py-2.5 ${method === m ? 'border-primary bg-brand-50' : 'border-slate-200'} ${disabled ? 'cursor-not-allowed opacity-50' : 'cursor-pointer'}`}>
      <input
        type="radio"
        className="mt-1 accent-primary"
        checked={method === m}
        disabled={disabled}
        onChange={() => {
          chosen.current = true
          setMethod(m)
        }}
      />
      <span>
        <span className="block font-semibold">{title}</span>
        <span className="block text-xs text-slate-500">{sub}</span>
      </span>
    </label>
  )

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={entity === 'quote' ? 'Lähetä tarjous asiakkaalle' : 'Lähetä huoltoraportti'}
      description={entity === 'quote' ? 'Versio lukitaan lähetyksessä. Muutokset tehdään sen jälkeen uutena versiona.' : 'Raportti lähetetään vahvistetusta versiosta.'}
      footer={
        done ? (
          <Button onClick={onClose}>Valmis</Button>
        ) : (
          <>
            <Button variant="secondary" onClick={onClose}>
              Peruuta
            </Button>
            {result?.status === 'failed' ? (
              <Button disabled={!!step} onClick={() => void send()}>
                Yritä uudelleen
              </Button>
            ) : result?.status === 'unknown' ? (
              <Button
                variant="danger"
                disabled={!!step}
                onClick={() => {
                  if (!confirm('Tarkistitko Lähetetyt-kansion? Jos viesti lähti jo, asiakas saa sen kahdesti.')) return
                  const k = uuid()
                  setKey(k)
                  void send(k)
                }}
              >
                Lähetä uudelleen silti
              </Button>
            ) : (
              <Button disabled={!!step || mail === undefined || (method === 'mail' && !splitEmails(to).length)} onClick={() => void send()}>
                {step ?? (method === 'mail' ? 'Lähetä' : method === 'client' ? 'Avaa sähköpostiohjelmassa' : 'Lataa PDF')}
              </Button>
            )}
          </>
        )
      }
    >
      {done ? (
        <div className="space-y-3">
          <Notice tone="ok">
            {result.status === 'sent' && <>Lähetetty osoitteeseen {to}. Palvelu hyväksyi viestin, ja se näkyy lähetyshistoriassa.</>}
            {result.status === 'opened_client' && <>Viesti avattiin sähköpostiohjelmassasi.{delivery !== 'link' && ' Liitä ladattu PDF viestiin ennen lähettämistä.'}</>}
            {result.status === 'downloaded' && <>PDF ladattu. Versio on lukittu ja kirjattu lähetyshistoriaan.</>}
          </Notice>
          {result.linkUrl && (
            <Field label="Asiakkaan linkki tarjoukseen" hint="Linkillä asiakas voi hyväksyä tai hylätä tarjouksen.">
              <div className="flex gap-2">
                <Input readOnly value={result.linkUrl} onFocus={(e) => e.target.select()} />
                <Button variant="secondary" onClick={() => void navigator.clipboard?.writeText(result.linkUrl!)}>
                  Kopioi
                </Button>
              </div>
            </Field>
          )}
        </div>
      ) : (
        <div className="space-y-3">
          {/* Vaihtoehdot näytetään vasta, kun yhteyden tila on tiedossa: oletus ei voi enää muuttua käyttäjän valinnan jälkeen. */}
          {mail === undefined ? (
            <p className="text-sm text-slate-500">Tarkistetaan sähköpostiyhteyttä…</p>
          ) : (
            <fieldset className="space-y-2">
              <legend className="mb-1 text-sm font-medium text-slate-700">Miten lähetetään?</legend>
              {option(
                'mail',
                'Yrityksen sähköpostista',
                !canMail ? 'Pro-paketissa: lähetys yrityksen omasta osoitteesta' : mailReady ? `Lähettäjä: ${org.mail_from_name || org.name} <${mail!.sender_email}>` : mail ? (mail.last_error ?? 'Yhteydessä on ongelma – katso Asetukset → Sähköposti') : 'Ei yhdistetty (Asetukset → Sähköposti)',
                !mailReady,
              )}
              {option('client', 'Omasta sähköpostiohjelmasta', 'Avaa valmiin viestin. PDF ladataan, ja liität sen itse.')}
              {option('download', 'Lataa PDF ja lähetä itse', 'Esim. Outlookista tai toisesta järjestelmästä. Kirjataan lähetetyksi.')}
            </fieldset>
          )}

          {entity === 'quote' && canLink && (
            <fieldset>
              <legend className="mb-1 text-sm font-medium text-slate-700">Mitä asiakas saa?</legend>
              <Segmented
                label="Toimitustapa"
                size="sm"
                value={delivery}
                onChange={setDelivery}
                items={[
                  { key: 'both', label: 'PDF ja linkki' },
                  { key: 'pdf', label: 'Vain PDF' },
                  { key: 'link', label: 'Vain linkki' },
                ]}
              />
              {delivery !== 'pdf' && <p className="mt-1 text-xs text-slate-500">Linkistä asiakas näkee tarjouksen ja voi hyväksyä tai hylätä sen.</p>}
            </fieldset>
          )}

          {method !== 'download' && (
            <>
              <Field label="Vastaanottaja" hint="Useampi pilkulla erotettuna">
                <Input type="text" value={to} onChange={(e) => setTo(e.target.value)} placeholder="asiakas@example.com" />
              </Field>
              <Field label="Kopio (valinnainen)">
                <Input value={cc} onChange={(e) => setCc(e.target.value)} />
              </Field>
              <Field label="Aihe">
                <Input value={subject} onChange={(e) => setSubject(e.target.value)} />
              </Field>
              <Field label="Viesti">
                <Textarea rows={6} value={message} onChange={(e) => setMessage(e.target.value)} />
              </Field>
            </>
          )}
          {result?.status === 'failed' && <ErrorBox error={result.error ?? 'Lähetys epäonnistui.'} />}
          {result?.status === 'unknown' && <Notice tone="warn">{result.error ?? 'Lähetyksen tila on epäselvä.'} Tarkista yrityksen Lähetetyt-kansio ennen uudelleenlähetystä.</Notice>}
          {result?.status === 'sending' && <Notice>Lähetys on jo käynnissä toisessa ikkunassa.</Notice>}
          <ErrorBox error={error} />
        </div>
      )}
    </Modal>
  )
}

type Event = { at: string; title: string; detail?: string; tone: 'ok' | 'warn' | 'err' | 'info' }
const SENT: Record<string, { label: string; tone: Event['tone'] }> = {
  sent: { label: 'Lähetetty', tone: 'ok' },
  sending: { label: 'Lähetetään', tone: 'info' },
  created: { label: 'Valmisteltu', tone: 'info' },
  failed: { label: 'Lähetys epäonnistui', tone: 'err' },
  unknown: { label: 'Lähetyksen tila epäselvä', tone: 'warn' },
  opened_client: { label: 'Avattu omassa sähköpostissa', tone: 'info' },
  downloaded: { label: 'Ladattu PDF:nä (lähetetty itse)', tone: 'info' },
}
const DELIVERY: Record<string, string> = { pdf: 'PDF', link: 'linkki', both: 'PDF ja linkki' }
const TONE = { ok: 'bg-emerald-500', warn: 'bg-amber-500', err: 'bg-rose-500', info: 'bg-slate-400' }

/** Yhteinen tapahtumahistoria: lähetykset, avaukset ja asiakkaan vastaus. */
export function DocumentHistory({ entity, entityId, reloadKey }: { entity: Entity; entityId: string; reloadKey?: unknown }) {
  const [rows, setRows] = useState<{
    out: Tables<'outbound_messages'>[]
    views: Tables<'quote_page_views'>[]
    responses: Tables<'quote_responses'>[]
    docs: Tables<'documents'>[]
  } | null>(null)
  const load = useCallback(async () => {
    const [o, v, r, d] = await Promise.all([
      supabase.from('outbound_messages').select('*').eq('entity', entity).eq('entity_id', entityId).order('created_at', { ascending: false }),
      entity === 'quote' ? supabase.from('quote_page_views').select('*').eq('quote_id', entityId).order('viewed_at', { ascending: false }).limit(50) : Promise.resolve({ data: [] }),
      entity === 'quote' ? supabase.from('quote_responses').select('*').eq('quote_id', entityId) : Promise.resolve({ data: [] }),
      supabase.from('documents').select('*').eq('entity', entity).eq('entity_id', entityId).order('revision', { ascending: false }),
    ])
    setRows({ out: o.data ?? [], views: (v.data ?? []) as Tables<'quote_page_views'>[], responses: (r.data ?? []) as Tables<'quote_responses'>[], docs: d.data ?? [] })
  }, [entity, entityId])
  useEffect(() => {
    void load()
  }, [load, reloadKey])
  useRealtime(`hist-${entityId}`, ['outbound_messages', 'quote_responses'], load)

  const events = useMemo<Event[]>(() => {
    if (!rows) return []
    const ev: Event[] = []
    for (const m of rows.out) {
      const s = SENT[m.status] ?? SENT.created
      ev.push({
        at: m.finished_at ?? m.created_at,
        title: `${s.label} · versio ${m.revision}`,
        detail: [
          m.to_emails.length ? `→ ${m.to_emails.join(', ')}` : null,
          m.sender_email ? `lähettäjä ${m.sender_email}` : null,
          DELIVERY[m.delivery],
          m.status === 'failed' || m.status === 'unknown' ? m.error : null,
        ]
          .filter(Boolean)
          .join(' · '),
        tone: s.tone,
      })
    }
    // Avaukset tiivistetään: ensimmäinen ja viimeisin
    if (rows.views.length) {
      const last = rows.views[0]
      const first = rows.views[rows.views.length - 1]
      ev.push({ at: first.viewed_at, title: 'Asiakas avasi tarjouksen', detail: `versio ${first.revision}`, tone: 'info' })
      if (rows.views.length > 1) ev.push({ at: last.viewed_at, title: `Avattu ${rows.views.length} kertaa`, detail: 'viimeksi', tone: 'info' })
    }
    for (const r of rows.responses) {
      ev.push({
        at: r.responded_at,
        title: r.decision === 'accepted' ? `Asiakas hyväksyi verkossa · versio ${r.revision}` : `Asiakas hylkäsi verkossa · versio ${r.revision}`,
        detail: [r.responder_name, r.note && `"${r.note}"`, `tunnus ${r.id.slice(0, 8)}`, `SHA-256 ${r.document_sha256.slice(0, 12)}…`].filter(Boolean).join(' · '),
        tone: r.decision === 'accepted' ? 'ok' : 'err',
      })
    }
    return ev.sort((a, b) => b.at.localeCompare(a.at))
  }, [rows])

  if (!rows || (events.length === 0 && rows.docs.length === 0)) return null
  return (
    <Card>
      <CardHeader title="Lähetyshistoria" />
      <ol className="space-y-2.5 text-sm">
        {events.map((e, i) => (
          <li key={i} className="flex gap-3">
            <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${TONE[e.tone]}`} />
            <span className="min-w-0">
              <span className="block font-semibold">{e.title}</span>
              <span className="block text-xs text-slate-500">
                {fmtDateTime(e.at)}
                {e.detail ? ` · ${e.detail}` : ''}
              </span>
            </span>
          </li>
        ))}
      </ol>
      {rows.docs.length > 0 && (
        <div className="mt-3 border-t border-slate-100 pt-3">
          <p className="mb-1 text-xs font-semibold uppercase text-slate-500">Lukitut asiakirjat</p>
          <ul className="space-y-1 text-xs text-slate-600">
            {rows.docs.map((d) => (
              <DocRow key={d.id} doc={d} />
            ))}
          </ul>
        </div>
      )}
    </Card>
  )
}

function DocRow({ doc }: { doc: Tables<'documents'> }) {
  const [check, setCheck] = useState<'ok' | 'bad' | 'busy' | null>(null)
  return (
    <li className="flex flex-wrap items-center gap-x-2 gap-y-1">
      <span className="font-semibold text-slate-800">Versio {doc.revision}</span>
      <span>
        {fmtDateTime(doc.created_at)} · {(doc.size_bytes / 1024).toFixed(0)} kt
      </span>
      <span className="font-mono" title={doc.sha256}>
        SHA-256 {doc.sha256.slice(0, 12)}…
      </span>
      <button
        className="font-semibold text-brand-700"
        onClick={async () => {
          const { documentUrl } = await import('../documents/documents')
          window.open(await documentUrl(doc.id, true), '_blank')
        }}
      >
        Lataa
      </button>
      <button
        className="font-semibold text-brand-700"
        disabled={check === 'busy'}
        onClick={async () => {
          setCheck('busy')
          const { verifyDocument } = await import('../documents/documents')
          const r = await verifyDocument(doc.id).catch(() => ({ ok: false }))
          setCheck(r.ok ? 'ok' : 'bad')
        }}
      >
        Tarkista eheys
      </button>
      {check === 'ok' && <Badge className="bg-emerald-100 text-emerald-800">Ehjä</Badge>}
      {check === 'bad' && <Badge className="bg-rose-100 text-rose-800">Ei täsmää!</Badge>}
    </li>
  )
}
