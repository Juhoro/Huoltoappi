import { useCallback, useEffect, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { useOrg } from '../auth/AuthProvider'
import { Badge, Button, Card, CardHeader, ErrorBox, Field, IconButton, Input, LinkButton, Modal, Notice, PageHeader, Select, Spinner, Textarea } from '../components/ui'
import { DocumentHistory, SendDocumentModal } from '../components/SendDocument'
import { suggestQuote } from '../lib/ai'
import { errorMessage, fmtDate, fmtDateTime, fmtEur, joinDot, place, QUOTE_STATUS } from '../lib/format'
import { lineCost, lineNet, PRICE_SOURCE_LABEL, quoteTotals } from '../lib/pricing'
import { supabase, type Tables } from '../lib/supabase'

import { ProductSearch } from './ProductSearch'

const NL = String.fromCharCode(10)
type Line = Tables<'quote_lines'>
type Revision = Pick<Tables<'quote_revisions'>, 'id' | 'revision' | 'created_at'>

const pct = (n: number | null) => (n == null ? '–' : `${n.toLocaleString('fi-FI', { maximumFractionDigits: 1 })} %`)
const marginTone = (p: number | null) => (p == null ? 'text-slate-500' : p < 15 ? 'text-rose-700' : p < 25 ? 'text-amber-700' : 'text-emerald-700')

export function QuoteEditor() {
  const { id } = useParams<{ id: string }>()
  const { orgId, org, perms } = useOrg()
  const navigate = useNavigate()
  const [q, setQ] = useState<Tables<'quotes'> | null>(null)
  const [customer, setCustomer] = useState<Tables<'customers'> | null>(null)
  const [sites, setSites] = useState<Tables<'sites'>[]>([])
  const [lines, setLines] = useState<Line[]>([])
  const [revisions, setRevisions] = useState<Revision[]>([])
  const [jobId, setJobId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [aiBusy, setAiBusy] = useState(false)
  const [ai, setAi] = useState<{ note: string; requirements: string[]; unclear: string[] } | null>(null)
  const [packageOpen, setPackageOpen] = useState(false)
  const [sendOpen, setSendOpen] = useState(false)
  const [pdfBusy, setPdfBusy] = useState(false)
  const [historyKey, setHistoryKey] = useState(0)
  const [response, setResponse] = useState<Tables<'quote_responses'> | null>(null)

  const load = useCallback(async () => {
    const { data } = await supabase.from('quotes').select('*').eq('id', id!).maybeSingle()
    setQ(data)
    if (!data) return
    const [c, l, j, r, s] = await Promise.all([
      supabase.from('customers').select('*').eq('id', data.customer_id).maybeSingle(),
      supabase.from('quote_lines').select('*').eq('quote_id', id!).order('sort'),
      supabase.from('jobs').select('id').eq('quote_id', id!).maybeSingle(),
      supabase.from('quote_revisions').select('id, revision, created_at').eq('quote_id', id!).order('revision', { ascending: false }),
      supabase.from('sites').select('*').eq('customer_id', data.customer_id).order('address'),
    ])
    const { data: resp } = await supabase.from('quote_responses').select('*').eq('quote_id', id!).order('responded_at', { ascending: false }).limit(1).maybeSingle()
    setResponse(resp)
    setCustomer(c.data)
    setLines(l.data ?? [])
    setJobId(j.data?.id ?? null)
    setRevisions(r.data ?? [])
    setSites(s.data ?? [])
  }, [id])

  useEffect(() => {
    void load()
  }, [load])

  if (!q) return <Spinner />
  const editable = q.status === 'draft'
  const t = quoteTotals(lines)
  const canCreateJob = perms.modules.service

  async function run(p: PromiseLike<{ error: unknown }>) {
    setError(null)
    const { error } = await p
    if (error) setError(errorMessage(error))
    await load()
    return !error
  }

  const addLine = (args: { p_kind: 'product' | 'labor' | 'other'; p_product_id?: string; p_qty?: number; p_description?: string; p_needs_review?: boolean }) =>
    run(supabase.rpc('quote_add_line', { p_quote_id: q.id, p_qty: 1, ...args }))

  async function suggest() {
    setAiBusy(true)
    setAi(null)
    const r = await suggestQuote(orgId, `${q!.title}\n${q!.description}`)
    setAiBusy(false)
    if (!r.ok) {
      setAi({ note: `Luonnosta ei saatu (${r.reason}). Lisää rivit käsin.`, requirements: [], unclear: [] })
      return
    }
    // Rivit hinnoitellaan palvelimella samoilla säännöillä kuin käsin lisätyt.
    setError(null)
    for (const l of r.data.lines) {
      const res = await supabase.rpc('quote_add_line', { p_quote_id: q!.id, p_kind: 'product', p_product_id: l.product_id, p_qty: l.qty, p_needs_review: l.uncertain })
      if (res.error) setError(errorMessage(res.error))
    }
    if (r.data.labor_hours > 0) {
      await supabase.rpc('quote_add_line', { p_quote_id: q!.id, p_kind: 'labor', p_qty: r.data.labor_hours, p_needs_review: true })
      await supabase.from('quotes').update({ estimated_hours: r.data.labor_hours }).eq('id', q!.id)
    }
    const review = r.data.lines.filter((l) => l.uncertain).length
    setAi({
      note: `Luonnos: ${r.data.lines.length} tuoteriviä ja ${r.data.labor_hours.toLocaleString('fi-FI')} h työtä.${review ? ` ${review} riviä on merkitty tarkistettavaksi.` : ''}${r.data.notes ? ` ${r.data.notes}` : ''}`,
      requirements: r.data.requirements,
      unclear: r.data.unclear,
    })
    await load()
  }

  async function accept() {
    setError(null)
    const a = await supabase.rpc('accept_quote', { p_quote_id: q!.id })
    if (a.error) return setError(errorMessage(a.error))
    if (canCreateJob) return createJob()
    await load()
  }

  async function createJob() {
    const { data, error } = await supabase.rpc('create_job_from_quote', { p_quote_id: q!.id })
    if (error) return setError(errorMessage(error))
    if (perms.dispatch) navigate(`/hallinta/tyot/${data}`)
    else await load()
  }

  async function openPdf() {
    setPdfBusy(true)
    setError(null)
    try {
      const d = await import('../documents/documents')
      if (editable) {
        const blob = await d.previewQuotePdf(org, q!, customer, lines)
        window.open(URL.createObjectURL(blob), '_blank')
      } else {
        const doc = await d.ensureQuoteDocument(org, q!.id, q!.revision)
        window.open(await d.documentUrl(doc.id, true), '_blank')
        setHistoryKey((k) => k + 1)
      }
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setPdfBusy(false)
    }
  }

  const numInput = 'rounded-lg border border-slate-200 px-2 py-1 text-right'
  const GRID = perms.quote ? 'sm:grid-cols-[1fr_96px_92px_60px_92px_64px_36px]' : 'sm:grid-cols-[1fr_96px_92px_60px_92px_36px]'
  const needsReview = lines.filter((l) => l.needs_review).length

  return (
    <div className="mx-auto max-w-5xl space-y-4">
      <Link to="/hallinta/tarjoukset" className="inline-block text-sm font-semibold text-brand-700">
        ← Tarjoukset
      </Link>
      <PageHeader
        title={q.title}
        subtitle={
          <span className="flex flex-wrap items-center gap-2">
            <Badge className={`${QUOTE_STATUS[q.status].cls} ring-1 ring-inset ring-slate-300/60`}>{QUOTE_STATUS[q.status].label}</Badge>
            <Badge className="bg-slate-100 text-slate-700">Versio {q.revision}</Badge>
            {joinDot(customer?.name, place(q.address, q.city), q.valid_until && `voimassa ${fmtDate(q.valid_until)} asti`)}
          </span>
        }
        actions={
          <Button variant="secondary" disabled={pdfBusy || lines.length === 0} onClick={() => void openPdf()}>
            {pdfBusy ? 'Luodaan PDF…' : editable ? '👁 Esikatsele PDF' : '⬇ Lataa PDF'}
          </Button>
        }
      />
      <ErrorBox error={error} />
      {response && (
        <Notice tone={response.decision === 'accepted' ? 'ok' : 'warn'}>
          <b>
            Asiakas {response.decision === 'accepted' ? 'hyväksyi' : 'hylkäsi'} tarjouksen verkossa {fmtDateTime(response.responded_at)}
          </b>{' '}
          · {response.responder_name} · versio {response.revision}
          {response.note && <span className="block">"{response.note}"</span>}
        </Notice>
      )}

      {editable && (
        <Card className="grid gap-3 sm:grid-cols-[1fr_1fr_180px]">
          <Field label="Otsikko">
            <Input defaultValue={q.title} onBlur={(e) => e.target.value !== q.title && void run(supabase.from('quotes').update({ title: e.target.value }).eq('id', q.id))} />
          </Field>
          <Field label="Kohde">
            <Select
              value={q.site_id ?? ''}
              onChange={(e) => e.target.value && void run(supabase.from('quotes').update({ site_id: e.target.value }).eq('id', q.id))}
            >
              {!q.site_id && <option value="">{place(q.address, q.city) || 'Ei kohdetta'}</option>}
              {sites.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name ? `${s.name} – ` : ''}
                  {place(s.address, s.city)}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Voimassa asti">
            <Input type="date" defaultValue={q.valid_until ?? ''} onBlur={(e) => void run(supabase.from('quotes').update({ valid_until: e.target.value || null }).eq('id', q.id))} />
          </Field>
          <div className="sm:col-span-3">
            <Field label="Työn kuvaus (näkyy tarjouksessa)">
              <Textarea rows={2} defaultValue={q.description} onBlur={(e) => e.target.value !== q.description && void run(supabase.from('quotes').update({ description: e.target.value }).eq('id', q.id))} />
            </Field>
          </div>
          <p className="text-xs text-slate-500 sm:col-span-3">Muutokset tallentuvat automaattisesti.</p>
        </Card>
      )}

      <Card>
        <CardHeader
          title="Rivit"
          sub={joinDot(`${lines.length} riviä`, needsReview > 0 && `${needsReview} tarkistettavaa`)}
          actions={
            editable && (
              <Button variant="secondary" disabled={aiBusy} onClick={() => void suggest()}>
                {aiBusy ? 'Luonnostellaan…' : '✨ Tekoälyluonnos'}
              </Button>
            )
          }
        />
        {ai && (
          <div className="mb-3 space-y-2 rounded-xl border border-brand-100 bg-brand-50 p-3 text-sm">
            <p>{ai.note}</p>
            {ai.requirements.length > 0 && (
              <div>
                <p className="font-semibold">Vaatimukset</p>
                <ul className="list-disc pl-5">
                  {ai.requirements.map((r) => (
                    <li key={r}>{r}</li>
                  ))}
                </ul>
              </div>
            )}
            {ai.unclear.length > 0 && (
              <div>
                <p className="font-semibold text-amber-800">Tarkista asiakkaalta</p>
                <ul className="list-disc pl-5">
                  {ai.unclear.map((r) => (
                    <li key={r}>{r}</li>
                  ))}
                </ul>
              </div>
            )}
            <p className="text-xs text-slate-500">Hinnat on laskettu hinnastoista ja hinnoittelusäännöistä. Tekoäly ei lähetä tarjousta.</p>
          </div>
        )}
        <div className="divide-y divide-slate-100 text-sm">
          <div className={`hidden gap-2 pb-1 text-xs font-semibold uppercase text-slate-500 sm:grid ${GRID}`}>
            <span>Kuvaus</span>
            <span className="text-right">Määrä</span>
            <span className="text-right">À alv 0</span>
            <span className="text-right">Ale %</span>
            <span className="text-right">Yhteensä</span>
            {perms.quote && <span className="text-right">Kate</span>}
            <span />
          </div>
          {lines.length === 0 && <p className="py-4 text-center text-slate-500">Ei rivejä – lisää tuote, työtunnit tai työpaketti alta.</p>}
          {lines.map((l) => {
            const net = lineNet(l)
            const cost = lineCost(l)
            const m = cost == null || net === 0 ? null : Math.round(((net - cost) / net) * 1000) / 10
            return (
              <div key={l.id} className={`grid grid-cols-[1fr_auto] items-center gap-x-2 gap-y-1.5 py-2 ${GRID}`}>
                <span className="min-w-0">
                  {editable ? (
                    <input
                      className="w-full rounded-lg border border-transparent px-2 py-1 hover:border-slate-200 focus:border-slate-300"
                      defaultValue={l.description}
                      aria-label="Kuvaus"
                      onBlur={(e) => e.target.value !== l.description && void run(supabase.from('quote_lines').update({ description: e.target.value }).eq('id', l.id))}
                    />
                  ) : (
                    <span className="px-2">{l.description}</span>
                  )}
                  <span className="flex flex-wrap gap-1 px-2 text-[11px]">
                    {l.price_source && (
                      <span className={l.price_source === 'missing' ? 'font-semibold text-rose-700' : 'text-slate-500'}>{PRICE_SOURCE_LABEL[l.price_source] ?? l.price_source}</span>
                    )}
                    {l.kind === 'product' && l.unit_cost == null && <span className="font-semibold text-amber-700">· ostohinta puuttuu</span>}
                    {l.needs_review && (
                      <button
                        className="rounded bg-amber-100 px-1.5 font-semibold text-amber-800 disabled:cursor-default"
                        disabled={!editable}
                        title={editable ? 'Merkitse tarkistetuksi' : undefined}
                        onClick={() => void run(supabase.from('quote_lines').update({ needs_review: false }).eq('id', l.id))}
                      >
                        Tarkista{editable && ' ✓'}
                      </button>
                    )}
                  </span>
                </span>
                <span className="flex justify-end sm:order-last">
                  {editable && (
                    <IconButton label="Poista rivi" onClick={() => void run(supabase.from('quote_lines').delete().eq('id', l.id))}>
                      ✕
                    </IconButton>
                  )}
                </span>
                <span className="col-span-2 grid grid-cols-3 items-center gap-x-2 gap-y-1 pl-2 sm:contents">
                  <span className="flex items-center justify-end gap-1 whitespace-nowrap">
                    {editable ? (
                      <input
                        className={`w-14 ${numInput}`}
                        inputMode="decimal"
                        aria-label="Määrä"
                        defaultValue={String(l.qty).replace('.', ',')}
                        onBlur={(e) => {
                          const n = Number(e.target.value.replace(',', '.'))
                          if (n > 0 && n !== Number(l.qty)) void run(supabase.from('quote_lines').update({ qty: n }).eq('id', l.id))
                        }}
                      />
                    ) : (
                      Number(l.qty).toLocaleString('fi-FI')
                    )}
                    <span className="w-6 text-slate-500">{l.unit}</span>
                  </span>
                  <span className="flex items-center justify-end gap-1 whitespace-nowrap">
                    <span className="text-xs text-slate-400 sm:hidden">à</span>
                    {editable ? (
                      <input
                        className={`w-20 ${numInput}`}
                        inputMode="decimal"
                        aria-label="À-hinta"
                        defaultValue={String(l.unit_price).replace('.', ',')}
                        onBlur={(e) => {
                          const n = Number(e.target.value.replace(',', '.'))
                          if (n >= 0 && n !== Number(l.unit_price)) void run(supabase.from('quote_lines').update({ unit_price: n, price_source: 'manual' }).eq('id', l.id))
                        }}
                      />
                    ) : (
                      fmtEur(Number(l.unit_price))
                    )}
                  </span>
                  <span className="flex items-center justify-end gap-1 whitespace-nowrap">
                    <span className="text-xs text-slate-400 sm:hidden">ale</span>
                    {editable ? (
                      <input
                        className={`w-12 ${numInput}`}
                        inputMode="decimal"
                        aria-label="Alennus %"
                        defaultValue={Number(l.discount_pct) ? String(l.discount_pct).replace('.', ',') : ''}
                        placeholder="0"
                        onBlur={(e) => {
                          const n = Number(e.target.value.replace(',', '.') || 0)
                          if (n >= 0 && n <= 100 && n !== Number(l.discount_pct)) void run(supabase.from('quote_lines').update({ discount_pct: n }).eq('id', l.id))
                        }}
                      />
                    ) : Number(l.discount_pct) ? (
                      `${Number(l.discount_pct).toLocaleString('fi-FI')} %`
                    ) : (
                      '–'
                    )}
                  </span>
                  <span className="col-span-2 whitespace-nowrap font-semibold sm:col-span-1 sm:text-right">{fmtEur(net)}</span>
                  {perms.quote && <span className={`whitespace-nowrap text-right text-xs font-semibold ${marginTone(m)}`}>{pct(m)}</span>}
                </span>
              </div>
            )
          })}
        </div>
        {editable && (
          <div className="mt-3 flex flex-col gap-2 sm:flex-row">
            <div className="flex-1">
              <ProductSearch onPick={(p) => void addLine({ p_kind: 'product', p_product_id: p.id })} />
            </div>
            <Button variant="secondary" onClick={() => void addLine({ p_kind: 'labor' })}>
              + Työtunnit
            </Button>
            <Button variant="secondary" onClick={() => setPackageOpen(true)}>
              + Työpaketti
            </Button>
          </div>
        )}
        <div className="mt-4 flex flex-col-reverse gap-4 border-t border-slate-200 pt-3 sm:flex-row sm:items-start sm:justify-between">
          {perms.quote && (
            <div className="rounded-xl bg-slate-50 p-3 text-sm sm:min-w-[240px]">
              <p className="mb-1 text-xs font-semibold uppercase text-slate-500">Sisäinen · ei näy asiakkaalle</p>
              <dl className="grid grid-cols-[1fr_auto] gap-x-6 gap-y-0.5">
                <dt className="text-slate-600">Kustannus</dt>
                <dd className="text-right">{fmtEur(t.cost)}</dd>
                <dt className="text-slate-600">Kate</dt>
                <dd className={`text-right font-bold ${marginTone(t.marginPct)}`}>
                  {fmtEur(t.margin)} · {pct(t.marginPct)}
                </dd>
              </dl>
              {t.missingCost > 0 && <p className="mt-1 text-xs text-amber-700">{t.missingCost} rivillä ei ole kustannusta – kate on arvio.</p>}
            </div>
          )}
          <dl className="grid grid-cols-[1fr_auto] gap-x-6 gap-y-1 text-sm sm:ml-auto sm:min-w-[240px]">
            <dt className="text-slate-600">Veroton</dt>
            <dd className="text-right font-semibold">{fmtEur(t.net)}</dd>
            <dt className="text-slate-600">ALV</dt>
            <dd className="text-right">{fmtEur(t.vat)}</dd>
            <dt className="font-bold">Yhteensä</dt>
            <dd className="text-right text-lg font-bold">{fmtEur(t.gross)}</dd>
          </dl>
        </div>
      </Card>

      <Card className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <p className="text-sm font-semibold text-slate-700 sm:mr-auto">
          {q.status === 'draft' && (q.revision > 1 ? `Versio ${q.revision} on luonnos. Lähetä se asiakkaalle, kun rivit ovat valmiit.` : 'Kun rivit ovat valmiit, lähetä tarjous asiakkaalle.')}
          {q.status === 'sent' && `Versio ${q.revision} lähetetty ${fmtDate(q.sent_at)}. Odotetaan asiakkaan vastausta.`}
          {q.status === 'accepted' && (jobId ? 'Tarjous hyväksytty ja työmääräin luotu.' : 'Tarjous hyväksytty.')}
          {q.status === 'rejected' && 'Asiakas hylkäsi tarjouksen.'}
        </p>
        <div className="flex flex-col-reverse gap-2 sm:flex-row">
          {(q.status === 'draft' || q.status === 'sent') && (
            <Button variant="ghost" className="text-rose-700 hover:bg-rose-50" onClick={() => confirm('Merkitäänkö tarjous hylätyksi?') && void run(supabase.rpc('reject_quote', { p_quote_id: q.id }))}>
              Asiakas hylkäsi
            </Button>
          )}
          {q.status === 'sent' && (
            <Button variant="secondary" onClick={() => void run(supabase.rpc('revise_quote', { p_quote_id: q.id }))}>
              Muokkaa (uusi versio)
            </Button>
          )}
          {(q.status === 'draft' || q.status === 'sent') && (
            <Button
              variant="secondary"
              disabled={lines.length === 0}
              onClick={() => (q.status !== 'draft' || needsReview === 0 || confirm(`${needsReview} riviä on merkitty tarkistettavaksi. Lähetetäänkö silti?`)) && setSendOpen(true)}
            >
              {q.status === 'draft' ? 'Lähetä asiakkaalle…' : 'Lähetä uudelleen…'}
            </Button>
          )}
          {(q.status === 'draft' || q.status === 'sent') && (
            <Button variant="success" disabled={lines.length === 0} onClick={() => void accept()}>
              ✓ Asiakas hyväksyi{canCreateJob ? ' – luo työmääräin' : ''}
            </Button>
          )}
          {q.status === 'accepted' && !jobId && canCreateJob && <Button onClick={() => void createJob()}>Luo työmääräin</Button>}
          {jobId && perms.dispatch && (
            <LinkButton to={`/hallinta/tyot/${jobId}`} variant="primary">
              Avaa työ →
            </LinkButton>
          )}
        </div>
      </Card>

      <DocumentHistory entity="quote" entityId={q.id} reloadKey={historyKey} />

      <SendDocumentModal
        open={sendOpen}
        onClose={() => setSendOpen(false)}
        onDone={() => {
          setHistoryKey((k) => k + 1)
          void load()
        }}
        entity="quote"
        entityId={q.id}
        prepare={async () => {
          let rev = q.revision
          if (q.status === 'draft') {
            const { data, error } = await supabase.rpc('send_quote', { p_quote_id: q.id })
            if (error) throw error
            rev = data as number
          }
          const { ensureQuoteDocument } = await import('../documents/documents')
          const doc = await ensureQuoteDocument(org, q.id, rev)
          return { documentId: doc.id, revision: rev, sha256: doc.sha256 }
        }}
        defaults={{
          to: customer?.email ?? '',
          subject: `Tarjous: ${q.title}`,
          message: [
            `Hei${customer?.name ? ` ${customer.name}` : ''},`,
            '',
            `kiitos tarjouspyynnöstä. Ohessa tarjouksemme "${q.title}".${q.valid_until ? ` Tarjous on voimassa ${fmtDate(q.valid_until)} asti.` : ''}`,
            '',
            'Vastaamme mielellämme kysymyksiin.',
            '',
            'Ystävällisin terveisin',
            [org.quote_signer_name, org.name].filter(Boolean).join(NL),
          ].join(NL),
        }}
      />

      {revisions.length > 0 && (
        <Card>
          <CardHeader title="Lähetetyt versiot" sub="Lukittuja: hinnastomuutokset eivät vaikuta niihin." />
          <ul className="divide-y divide-slate-100 text-sm">
            {revisions.map((r) => (
              <li key={r.id} className="flex items-center justify-between py-2">
                <span>
                  Versio {r.revision} <span className="text-slate-500">· {fmtDate(r.created_at)}</span>
                </span>
                <Link to={`/hallinta/tarjoukset/${q.id}/tulosta?versio=${r.revision}`} className="font-semibold text-brand-700">
                  Näytä →
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <PackageModal
        open={packageOpen}
        orgId={orgId}
        onClose={() => setPackageOpen(false)}
        onAdd={async (packageId, multiplier) => {
          if (await run(supabase.rpc('quote_add_package', { p_quote_id: q.id, p_package_id: packageId, p_multiplier: multiplier }))) setPackageOpen(false)
        }}
        hourlyRate={Number(org.hourly_rate)}
      />
    </div>
  )
}

function PackageModal({
  open,
  orgId,
  onClose,
  onAdd,
  hourlyRate,
}: {
  open: boolean
  orgId: string
  onClose: () => void
  onAdd: (packageId: string, multiplier: number) => void
  hourlyRate: number
}) {
  const [packages, setPackages] = useState<(Tables<'work_packages'> & { work_package_items: { kind: string; qty: number }[] })[]>([])
  const [sel, setSel] = useState('')
  const [mult, setMult] = useState('1')
  useEffect(() => {
    if (!open) return
    void supabase
      .from('work_packages')
      .select('*, work_package_items(kind, qty)')
      .eq('organization_id', orgId)
      .eq('active', true)
      .order('name')
      .then(({ data }) => {
        setPackages(data ?? [])
        setSel((s) => s || data?.[0]?.id || '')
      })
  }, [open, orgId])
  const n = Number(mult.replace(',', '.'))
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Lisää työpaketti"
      description="Paketin tuotteet ja työtunnit lisätään riveiksi ajantasaisilla hinnoilla."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Peruuta
          </Button>
          <Button disabled={!sel || !(n > 0)} onClick={() => onAdd(sel, n)}>
            Lisää rivit
          </Button>
        </>
      }
    >
      {packages.length === 0 ? (
        <Notice>
          Työpaketteja ei ole vielä. <Link to="/hallinta/tyopaketit" className="font-semibold underline">Luo ensimmäinen</Link>
        </Notice>
      ) : (
        <div className="space-y-3">
          <div className="space-y-2">
            {packages.map((p) => {
              const hours = p.work_package_items.filter((i) => i.kind === 'labor').reduce((s, i) => s + Number(i.qty), 0)
              return (
                <label key={p.id} className={`flex cursor-pointer gap-3 rounded-xl border px-3 py-2.5 ${sel === p.id ? 'border-primary bg-brand-50' : 'border-slate-200'}`}>
                  <input type="radio" className="mt-1 accent-primary" checked={sel === p.id} onChange={() => setSel(p.id)} />
                  <span>
                    <span className="block font-semibold">{p.name}</span>
                    <span className="block text-xs text-slate-500">
                      {joinDot(`${p.work_package_items.length} riviä`, hours > 0 && `${hours.toLocaleString('fi-FI')} h (${fmtEur(hours * hourlyRate)})`)}
                    </span>
                  </span>
                </label>
              )
            })}
          </div>
          <Field label="Montako kertaa" hint="Esim. 3 pistorasiaa = 3">
            <Input inputMode="decimal" value={mult} onChange={(e) => setMult(e.target.value)} className="max-w-[120px]" />
          </Field>
        </div>
      )}
    </Modal>
  )
}

type Snapshot = {
  quote: Tables<'quotes'>
  customer: Tables<'customers'> | null
  lines: Line[]
}

/** Tuloste. Lähetetty tai hyväksytty tarjous tulostetaan lukitusta versiokuvasta, ei koskaan kustannuksia. */
export function QuotePrint() {
  const { id } = useParams<{ id: string }>()
  const [params] = useSearchParams()
  const { org } = useOrg()
  const [data, setData] = useState<{ q: Tables<'quotes'>; c: Tables<'customers'> | null; lines: Line[]; revision: number | null } | null>(null)
  useEffect(() => {
    void (async () => {
      const { data: q } = await supabase.from('quotes').select('*').eq('id', id!).single()
      if (!q) return
      const wanted = params.get('versio') ? Number(params.get('versio')) : q.status !== 'draft' ? q.revision : null
      if (wanted) {
        const { data: r } = await supabase.from('quote_revisions').select('revision, snapshot').eq('quote_id', id!).eq('revision', wanted).maybeSingle()
        if (r) {
          const s = r.snapshot as unknown as Snapshot
          setData({ q: { ...q, ...s.quote }, c: s.customer, lines: s.lines, revision: r.revision })
          return
        }
      }
      const [c, l] = await Promise.all([
        supabase.from('customers').select('*').eq('id', q.customer_id).maybeSingle(),
        supabase.from('quote_lines').select('*').eq('quote_id', id!).order('sort'),
      ])
      setData({ q, c: c.data, lines: l.data ?? [], revision: null })
    })()
  }, [id, params])
  if (!data) return <Spinner />
  const { q, c, lines, revision } = data
  const t = quoteTotals(lines)
  const hasDiscount = lines.some((l) => Number(l.discount_pct) > 0)
  return (
    <div className="mx-auto max-w-3xl bg-white p-8 text-sm print:p-0">
      <div className="no-print mb-4 flex flex-wrap items-center gap-2">
        <Button onClick={() => window.print()}>Tulosta / tallenna PDF</Button>
        <Link to={`/hallinta/tarjoukset/${q.id}`} className="px-3 py-2 text-brand-700 underline">
          Takaisin
        </Link>
        {revision == null && <Badge className="bg-amber-100 text-amber-800">Luonnos – ei vielä lukittu</Badge>}
      </div>
      <div className="flex justify-between">
        <div>
          <p className="text-xl font-bold">{org.name}</p>
        </div>
        <div className="text-right">
          <p className="text-2xl font-bold">TARJOUS</p>
          {revision != null && <p>Versio {revision}</p>}
          <p>Päivämäärä {fmtDate(q.sent_at ?? q.created_at)}</p>
          <p>Voimassa {fmtDate(q.valid_until)} asti</p>
        </div>
      </div>
      <div className="mt-6">
        <p className="font-semibold">{c?.name}</p>
        <p>{place(q.address ?? c?.address, q.city ?? c?.city)}</p>
      </div>
      <h1 className="mt-6 text-lg font-bold">{q.title}</h1>
      <p className="mt-1 whitespace-pre-wrap">{q.description}</p>
      <table className="mt-6 w-full">
        <thead className="border-b-2 border-slate-800 text-left">
          <tr>
            <th className="py-1">Kuvaus</th>
            <th className="py-1 text-right">Määrä</th>
            <th className="py-1 text-right">À-hinta</th>
            {hasDiscount && <th className="py-1 text-right">Ale</th>}
            <th className="py-1 text-right">Yhteensä</th>
          </tr>
        </thead>
        <tbody>
          {lines.map((l) => (
            <tr key={l.id} className="border-b border-slate-200">
              <td className="py-1">{l.description}</td>
              <td className="py-1 text-right">
                {Number(l.qty).toLocaleString('fi-FI')} {l.unit}
              </td>
              <td className="py-1 text-right">{fmtEur(Number(l.unit_price))}</td>
              {hasDiscount && <td className="py-1 text-right">{Number(l.discount_pct) ? `${Number(l.discount_pct).toLocaleString('fi-FI')} %` : ''}</td>}
              <td className="py-1 text-right">{fmtEur(lineNet(l))}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="ml-auto mt-4 w-64 space-y-1">
        <div className="flex justify-between">
          <span>Veroton</span>
          <span>{fmtEur(t.net)}</span>
        </div>
        <div className="flex justify-between">
          <span>ALV</span>
          <span>{fmtEur(t.vat)}</span>
        </div>
        <div className="flex justify-between border-t border-slate-800 pt-1 text-base font-bold">
          <span>Yhteensä</span>
          <span>{fmtEur(t.gross)}</span>
        </div>
      </div>
      <p className="mt-8 text-xs text-slate-500">Kotitalousvähennykseen oikeuttava työn osuus eritellään laskulla. Tarjous on voimassa yllä mainittuun päivään asti.</p>
    </div>
  )
}
