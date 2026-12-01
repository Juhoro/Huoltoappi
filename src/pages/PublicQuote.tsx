import { useCallback, useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'
import { Button, ErrorBox, Field, Input, Modal, Notice, Spinner, Textarea } from '../components/ui'
import { errorMessage, fmtDate, fmtEur } from '../lib/format'
import { invokeIdempotent } from '../lib/functions'
import { applyFont } from '../lib/fonts'
import { accessibleBrand, applyTheme } from '../lib/theme'

type Line = { description: string; qty: number; unit: string; unit_price: number; vat_rate: number; discount_pct: number; kind: string }
type Resp = { id: string; revision: number; decision: 'accepted' | 'rejected'; responder_name: string; note: string | null; responded_at: string; document_sha256: string }
type Data = {
  org: {
    name: string
    brand_color: string
    font?: string
    logo_url: string | null
    business_id: string | null
    street: string | null
    postal_code: string | null
    postal_city: string | null
    phone: string | null
    email: string | null
    website: string | null
    quote_terms: string | null
    quote_signer_name: string | null
    quote_signer_title: string | null
  }
  quote: { title: string; description: string; address: string | null; city: string | null; valid_until: string | null; sent_at: string | null }
  customer: { name: string; address: string | null; city: string | null } | null
  lines: Line[]
  revision: number
  current_revision: number
  status: string
  valid_until: string | null
  response: Resp | null
  document: { sha256: string; size_bytes: number; created_at: string } | null
}

async function call<T>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await invokeIdempotent('public-quote', body)
  if (error) {
    let msg = 'Tarjousta ei voitu avata.'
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

const net = (l: Line) => Math.round(l.qty * l.unit_price * (1 - (l.discount_pct ?? 0) / 100) * 100) / 100
const place = (...p: (string | null | undefined)[]) => p.filter(Boolean).join(', ')

/** Asiakkaan tarjoussivu: ei kirjautumista, tunnistus linkin tokenilla. */
export function PublicQuote() {
  const { token } = useParams<{ token: string }>()
  const [d, setD] = useState<Data | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [confirm, setConfirm] = useState<'accepted' | 'rejected' | null>(null)

  const load = useCallback(async () => {
    try {
      const r = await call<Data>({ action: 'view', token })
      setD(r)
      applyTheme(r.org.brand_color)
      applyFont(r.org.font)
      document.title = `${r.quote.title} – ${r.org.name}`
    } catch (e) {
      setError(errorMessage(e))
    }
  }, [token])
  useEffect(() => {
    void load()
  }, [load])

  async function pdf() {
    try {
      const r = await call<{ url: string }>({ action: 'pdf', token })
      if (r.url) window.open(r.url, '_blank')
    } catch (e) {
      setError(errorMessage(e))
    }
  }

  if (error && !d) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-100 p-4">
        <div className="max-w-md rounded-2xl bg-white p-6 text-center shadow">
          <p className="text-lg font-bold">Tarjousta ei voitu avata</p>
          <p className="mt-1 text-sm text-slate-600">{error}</p>
        </div>
      </div>
    )
  }
  if (!d) return <Spinner />

  const brand = accessibleBrand(d.org.brand_color).color
  const total = d.lines.reduce((a, l) => a + net(l), 0)
  const vat = d.lines.reduce((a, l) => a + Math.round(((net(l) * l.vat_rate) / 100) * 100) / 100, 0)
  const outdated = d.revision !== d.current_revision
  const expired = !!d.valid_until && d.valid_until < new Date().toISOString().slice(0, 10)
  const canRespond = !d.response && !outdated && d.status === 'sent' && !expired
  const hasDiscount = d.lines.some((l) => l.discount_pct > 0)

  return (
    <div className="min-h-screen bg-slate-100 pb-28 sm:pb-10">
      <header className="bg-white" style={{ borderBottom: `3px solid ${brand}` }}>
        <div className="mx-auto flex max-w-3xl items-center justify-between gap-3 px-4 py-4">
          {d.org.logo_url ? <img src={d.org.logo_url} alt={d.org.name} className="max-h-12 max-w-[200px] object-contain" /> : <p className="text-xl font-bold" style={{ color: brand }}>{d.org.name}</p>}
          <p className="text-right text-xs text-slate-500">
            Tarjous · versio {d.revision}
            <br />
            {d.quote.sent_at && fmtDate(d.quote.sent_at)}
          </p>
        </div>
      </header>

      <main className="mx-auto max-w-3xl space-y-4 px-4 pt-5">
        {d.response && (
          <div className="rounded-2xl border p-4" style={{ borderColor: d.response.decision === 'accepted' ? '#86efac' : '#fecaca', background: d.response.decision === 'accepted' ? '#f0fdf4' : '#fef2f2' }}>
            <p className="text-lg font-bold">{d.response.decision === 'accepted' ? '✓ Tarjous hyväksytty' : 'Tarjous hylätty'}</p>
            <p className="text-sm">
              {d.response.responder_name} · {new Date(d.response.responded_at).toLocaleString('fi-FI')} (UTC {d.response.responded_at.slice(0, 19).replace('T', ' ')})
            </p>
            <dl className="mt-2 grid gap-x-3 text-xs text-slate-600 sm:grid-cols-[auto_1fr]">
              <dt>Tapahtumatunnus</dt>
              <dd className="font-mono">{d.response.id}</dd>
              <dt>Versio</dt>
              <dd>{d.response.revision}</dd>
              <dt>Asiakirjan tarkiste</dt>
              <dd className="break-all font-mono">SHA-256 {d.response.document_sha256}</dd>
            </dl>
            <Button variant="secondary" className="mt-3" onClick={() => void pdf()}>
              ⬇ Lataa {d.response.decision === 'accepted' ? 'hyväksytty ' : ''}tarjous (PDF)
            </Button>
          </div>
        )}
        {outdated && !d.response && <Notice tone="warn">Tästä tarjouksesta on lähetetty uudempi versio. Avaa uusin sähköpostiisi tullut linkki.</Notice>}
        {expired && !d.response && !outdated && <Notice tone="warn">Tarjouksen voimassaolo päättyi {fmtDate(d.valid_until)}. Ota yhteyttä, niin päivitämme tarjouksen.</Notice>}
        {d.status === 'rejected' && !d.response && <Notice tone="warn">Tarjous on suljettu.</Notice>}

        <section className="rounded-2xl bg-white p-5 shadow-sm">
          <h1 className="text-2xl font-bold leading-tight">{d.quote.title}</h1>
          <p className="mt-1 text-sm text-slate-500">
            {d.customer?.name}
            {place(d.quote.address, d.quote.city) && ` · ${place(d.quote.address, d.quote.city)}`}
            {d.valid_until && ` · voimassa ${fmtDate(d.valid_until)} asti`}
          </p>
          {d.quote.description && <p className="mt-3 whitespace-pre-wrap">{d.quote.description}</p>}

          <div className="mt-4 divide-y divide-slate-100 text-sm">
            {d.lines.map((l, i) => (
              <div key={i} className="flex items-start justify-between gap-3 py-2">
                <span className="min-w-0">
                  <span className="block">{l.description}</span>
                  <span className="text-xs text-slate-500">
                    {l.qty.toLocaleString('fi-FI')} {l.unit} × {fmtEur(l.unit_price)}
                    {hasDiscount && l.discount_pct > 0 && ` −${l.discount_pct.toLocaleString('fi-FI')} %`}
                  </span>
                </span>
                <span className="whitespace-nowrap font-semibold">{fmtEur(net(l))}</span>
              </div>
            ))}
          </div>
          <dl className="ml-auto mt-3 grid max-w-xs grid-cols-[1fr_auto] gap-x-6 gap-y-1 border-t border-slate-200 pt-3 text-sm">
            <dt className="text-slate-600">Veroton</dt>
            <dd className="text-right">{fmtEur(total)}</dd>
            <dt className="text-slate-600">ALV</dt>
            <dd className="text-right">{fmtEur(vat)}</dd>
            <dt className="font-bold">Yhteensä</dt>
            <dd className="text-right text-lg font-bold">{fmtEur(total + vat)}</dd>
          </dl>
          {d.org.quote_terms && (
            <div className="mt-4 rounded-xl bg-slate-50 p-3 text-xs text-slate-600">
              <p className="mb-1 font-semibold">Ehdot</p>
              <p className="whitespace-pre-wrap">{d.org.quote_terms}</p>
            </div>
          )}
          {!d.response && (
            <button className="mt-4 text-sm font-semibold underline" style={{ color: brand }} onClick={() => void pdf()}>
              ⬇ Lataa tarjous PDF:nä
            </button>
          )}
        </section>

        <footer className="pb-4 text-center text-xs text-slate-500">
          <p className="font-semibold text-slate-700">{d.org.name}</p>
          <p>{[d.org.street, [d.org.postal_code, d.org.postal_city].filter(Boolean).join(' ')].filter(Boolean).join(', ')}</p>
          <p>{[d.org.phone, d.org.email, d.org.business_id && `Y-tunnus ${d.org.business_id}`].filter(Boolean).join(' · ')}</p>
        </footer>
      </main>

      {canRespond && (
        <div className="fixed inset-x-0 bottom-0 border-t border-slate-200 bg-white/95 px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3 backdrop-blur sm:static sm:mx-auto sm:mt-2 sm:max-w-3xl sm:rounded-2xl sm:border sm:shadow-sm">
          <div className="flex gap-2 sm:justify-end">
            <Button variant="secondary" className="flex-1 sm:flex-none" onClick={() => setConfirm('rejected')}>
              Hylkää
            </Button>
            <button className="flex-[2] rounded-xl px-5 py-3 text-lg font-semibold text-white sm:flex-none" style={{ background: brand }} onClick={() => setConfirm('accepted')}>
              Hyväksy tarjous
            </button>
          </div>
        </div>
      )}

      {confirm && token && (
        <RespondModal
          decision={confirm}
          token={token}
          total={total + vat}
          brand={brand}
          onClose={() => setConfirm(null)}
          onDone={async () => {
            setConfirm(null)
            await load()
          }}
        />
      )}
      <ErrorBox error={d && error} />
    </div>
  )
}

function RespondModal({ decision, token, total, brand, onClose, onDone }: { decision: 'accepted' | 'rejected'; token: string; total: number; brand: string; onClose: () => void; onDone: () => void }) {
  const [name, setName] = useState('')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  async function submit() {
    setBusy(true)
    setError(null)
    try {
      await call({ action: 'respond', token, decision, name, note })
      onDone()
    } catch (e) {
      setError(errorMessage(e))
      setBusy(false)
    }
  }
  return (
    <Modal
      open
      onClose={onClose}
      title={decision === 'accepted' ? 'Hyväksy tarjous' : 'Hylkää tarjous'}
      description={decision === 'accepted' ? `Hyväksyt tarjouksen, yhteensä ${fmtEur(total)} (sis. alv). Hyväksyntä on sitova ja siitä tallennetaan aika, nimi ja asiakirjan tarkiste.` : 'Voit kertoa syyn, niin voimme parantaa tarjousta.'}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Peruuta
          </Button>
          <button disabled={busy || name.trim().length < 2} onClick={() => void submit()} className="rounded-xl px-4 py-2 text-sm font-semibold text-white disabled:opacity-50" style={{ background: decision === 'accepted' ? brand : '#e11d48' }}>
            {busy ? 'Tallennetaan…' : decision === 'accepted' ? 'Vahvista hyväksyntä' : 'Vahvista hylkäys'}
          </button>
        </>
      }
    >
      <div className="space-y-3">
        <Field label="Nimesi">
          <Input value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" />
        </Field>
        <Field label={decision === 'accepted' ? 'Viesti (valinnainen)' : 'Syy (valinnainen)'}>
          <Textarea rows={3} value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
        <ErrorBox error={error} />
      </div>
    </Modal>
  )
}
