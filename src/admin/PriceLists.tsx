import { Tags } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useOrg } from '../auth/AuthProvider'
import { Badge, Button, Card, CardHeader, Empty, ErrorBox, Field, Input, Modal, Notice, PageHeader, Select, Spinner } from '../components/ui'
import { PriceImport } from '../components/PriceDrop'
import { errorMessage, fmtDateTime, fmtEur, joinDot } from '../lib/format'
import { supabase, type Tables } from '../lib/supabase'
import { useRealtime } from './data'

type Version = Tables<'price_list_versions'>
type ListRow = Tables<'price_lists'> & { customers: { name: string } | null; price_list_versions: Pick<Version, 'id' | 'version' | 'status' | 'row_count' | 'activated_at'>[] }

export const VERSION_STATUS: Record<string, { label: string; cls: string }> = {
  validating: { label: 'Tarkistetaan…', cls: 'bg-sky-100 text-sky-800' },
  ready: { label: 'Tarkistettu – odottaa käyttöönottoa', cls: 'bg-amber-100 text-amber-800' },
  failed: { label: 'Tarkistus epäonnistui', cls: 'bg-rose-100 text-rose-800' },
  active: { label: 'Käytössä', cls: 'bg-emerald-100 text-emerald-800' },
  archived: { label: 'Arkistoitu', cls: 'bg-slate-100 text-slate-600' },
}
const KIND_LABEL: Record<string, string> = { purchase: 'Ostohinnasto', sales: 'Myyntihinnasto' }

export function PriceLists() {
  const { orgId, perms } = useOrg()
  const navigate = useNavigate()
  const [rows, setRows] = useState<ListRow[] | null>(null)
  const [newOpen, setNewOpen] = useState(false)

  const load = useCallback(async () => {
    const { data } = await supabase
      .from('price_lists')
      .select('*, customers(name), price_list_versions(id, version, status, row_count, activated_at)')
      .eq('organization_id', orgId)
      .order('name')
    setRows((data ?? []) as unknown as ListRow[])
  }, [orgId])
  useEffect(() => {
    void load()
  }, [load])

  if (!rows) return <Spinner />
  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader icon={<Tags size={22} />} title="Tukun hinnastot" subtitle="Tuotteet ja hinnat tukulta saaduista tiedostoista" actions={<Button onClick={() => setNewOpen(true)}>+ Uusi hinnasto</Button>} />
      <div className="mb-4">
        <PriceImport />
      </div>
      {perms.quote && <Notice>
        Hinta valitaan järjestyksessä: <b>asiakashinnasto → myyntihinnasto → tuotteen oma hinta → ostohinta + kate</b>. Kustannus tulee halvimmasta käytössä olevasta
        ostohinnastosta. Jo lähetettyjen tarjousten hinnat eivät muutu.
      </Notice>}
      <div className="mt-4">
        {rows.length === 0 ? (
          <Empty title="Ei hinnastoja">Luo hinnasto ja tuo tukun hintatiedosto (CSV tai Excel).</Empty>
        ) : (
          <ul className="space-y-2">
            {rows.map((l) => {
              const active = l.price_list_versions.find((v) => v.status === 'active')
              const pending = l.price_list_versions.find((v) => v.status === 'ready' || v.status === 'validating')
              return (
                <li key={l.id}>
                  <Link to={`/hallinta/hinnastot/${l.id}`} className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-200 bg-white p-3 shadow-sm hover:border-slate-400">
                    <span>
                      <span className="block font-semibold">{l.name}</span>
                      <span className="block text-sm text-slate-500">
                        {joinDot(KIND_LABEL[l.kind], l.supplier, l.customers?.name && `asiakas: ${l.customers.name}`, active && `versio ${active.version} · ${active.row_count} riviä`)}
                      </span>
                    </span>
                    <span className="flex gap-1">
                      {pending && <Badge className={VERSION_STATUS[pending.status].cls}>Uusi versio odottaa</Badge>}
                      {active ? <Badge className={VERSION_STATUS.active.cls}>Käytössä</Badge> : <Badge className="bg-slate-100 text-slate-600">Ei käytössä</Badge>}
                    </span>
                  </Link>
                </li>
              )
            })}
          </ul>
        )}
      </div>
      <NewListModal open={newOpen} orgId={orgId} sales={perms.quote} onClose={() => setNewOpen(false)} onCreated={(id) => navigate(`/hallinta/hinnastot/${id}`)} />
    </div>
  )
}

function NewListModal({ open, orgId, sales, onClose, onCreated }: { open: boolean; sales: boolean; orgId: string; onClose: () => void; onCreated: (id: string) => void }) {
  const [f, setF] = useState({ name: '', supplier: '', kind: 'purchase', customer_id: '' })
  const [customers, setCustomers] = useState<Pick<Tables<'customers'>, 'id' | 'name'>[]>([])
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    if (open && f.kind === 'sales' && customers.length === 0)
      void supabase.from('customers').select('id, name').eq('organization_id', orgId).order('name').then(({ data }) => setCustomers(data ?? []))
  }, [open, f.kind, orgId, customers.length])
  async function create() {
    setError(null)
    const { data, error } = await supabase
      .from('price_lists')
      .insert({ organization_id: orgId, name: f.name.trim(), supplier: f.supplier || null, kind: f.kind, customer_id: f.kind === 'sales' && f.customer_id ? f.customer_id : null })
      .select('id')
      .single()
    if (error) return setError(errorMessage(error))
    onCreated(data.id)
  }
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Uusi hinnasto"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Peruuta
          </Button>
          <Button disabled={!f.name.trim()} onClick={() => void create()}>
            Luo hinnasto
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <Field label="Nimi">
          <Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="Esim. Sähkötukku 2026" />
        </Field>
        <Field label="Tyyppi">
          <Select value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })}>
            <option value="purchase">Ostohinnasto (kustannus ja kate)</option>
            {sales && <option value="sales">Myyntihinnasto (tarjoushinnat)</option>}
          </Select>
        </Field>
        {f.kind === 'purchase' ? (
          <Field label="Toimittaja">
            <Input value={f.supplier} onChange={(e) => setF({ ...f, supplier: e.target.value })} placeholder="Esim. Demo-tukku" />
          </Field>
        ) : (
          <Field label="Asiakas" hint="Tyhjä = yleinen myyntihinnasto kaikille asiakkaille">
            <Select value={f.customer_id} onChange={(e) => setF({ ...f, customer_id: e.target.value })}>
              <option value="">Kaikki asiakkaat</option>
              {customers.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </Select>
          </Field>
        )}
        <ErrorBox error={error} />
      </div>
    </Modal>
  )
}

export function PriceListView() {
  const { id } = useParams<{ id: string }>()
  const [list, setList] = useState<Tables<'price_lists'> | null>(null)
  const [versions, setVersions] = useState<Version[]>([])
  const [selected, setSelected] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    const [l, v] = await Promise.all([
      supabase.from('price_lists').select('*').eq('id', id!).maybeSingle(),
      supabase.from('price_list_versions').select('*').eq('price_list_id', id!).order('version', { ascending: false }),
    ])
    setList(l.data)
    setVersions(v.data ?? [])
    setSelected((s) => s ?? v.data?.[0]?.id ?? null)
  }, [id])
  useEffect(() => {
    void load()
  }, [load])
  useRealtime(`pl-${id}`, ['price_list_versions'], load)
  // Varmistus, jos realtime ei ole käytössä: tarkistetaan tilaa, kunnes tarkistus valmistuu.
  const validating = versions.some((v) => v.status === 'validating')
  useEffect(() => {
    if (!validating) return
    const t = setInterval(() => void load(), 2000)
    return () => clearInterval(t)
  }, [validating, load])
  // Taustakäsittely voi katketa: jos tehtävä on jumissa, käynnistetään se uudelleen (käsittely on idempotentti).
  useEffect(() => {
    if (!validating) return
    const t = setInterval(async () => {
      const ids = versions.filter((v) => v.status === 'validating').map((v) => v.id)
      const { data: tasks } = await supabase.from('background_tasks').select('id, status, created_at, started_at, payload').eq('kind', 'price_list_import').in('status', ['queued', 'running', 'failed'])
      const now = Date.now()
      for (const task of tasks ?? []) {
        if (!ids.includes((task.payload as { version_id?: string }).version_id ?? '')) continue
        const since = new Date(task.started_at ?? task.created_at).getTime()
        if ((task.status === 'running' && now - since > 95_000) || (task.status === 'queued' && now - since > 20_000)) {
          void supabase.functions.invoke('process-price-list', { body: { taskId: task.id } })
        }
      }
    }, 15_000)
    return () => clearInterval(t)
  }, [validating, versions])

  if (!list) return <Spinner />

  const sel = versions.find((v) => v.id === selected) ?? null

  return (
    <div className="mx-auto max-w-4xl space-y-4">
      <Link to="/hallinta/hinnastot" className="inline-block text-sm font-semibold text-brand-700">
        ← Hinnastot
      </Link>
      <PageHeader title={list.name} subtitle={joinDot(KIND_LABEL[list.kind], list.supplier)} />
      <ErrorBox error={error} />

      <Card>
        <CardHeader title="Tuo uusi versio" sub="Pudota tukulta saatu tiedosto. Uusi versio otetaan käyttöön vasta, kun hyväksyt tarkistuksen." />
        <PriceImport
          fixedList={list}
          onStarted={() => {
            setSelected(null)
            void load()
          }}
        />
        <p className="mt-2 text-xs text-slate-500">
          Sarakkeet: <b>tuotenumero</b> (tai sähkö-/LVI-numero) ja <b>nimi</b>, lisäksi <b>hinta</b>, yksikkö, ale-% ja EAN. Ilman hintaa tiedosto käy tuotelistaukseksi.{' '}
          <a href="/hinnasto_esimerkki.csv" download className="font-semibold text-brand-700 underline">
            Esimerkkitiedosto
          </a>
        </p>
      </Card>

      {versions.length > 0 && (
        <Card className="p-0">
          <ul className="divide-y divide-slate-100">
            {versions.map((v) => (
              <li key={v.id}>
                <button onClick={() => setSelected(v.id)} className={`flex w-full flex-wrap items-center justify-between gap-2 px-4 py-3 text-left ${selected === v.id ? 'bg-slate-50' : 'hover:bg-slate-50'}`}>
                  <span>
                    <span className="block font-semibold">Versio {v.version}</span>
                    <span className="block text-sm text-slate-500">
                      {joinDot(v.file_name, fmtDateTime(v.created_at), v.status !== 'validating' && `${v.row_count} riviä`, v.status !== 'validating' && `${v.matched_count} tuotteeseen liitetty`)}
                    </span>
                  </span>
                  <Badge className={VERSION_STATUS[v.status].cls}>{VERSION_STATUS[v.status].label}</Badge>
                </button>
              </li>
            ))}
          </ul>
        </Card>
      )}

      {sel && <VersionDetail key={sel.id} version={sel} onChanged={load} setError={setError} />}
    </div>
  )
}

function VersionDetail({ version: v, onChanged, setError }: { version: Version; onChanged: () => Promise<void>; setError: (e: string | null) => void }) {
  const [items, setItems] = useState<Tables<'price_list_items'>[]>([])
  const [q, setQ] = useState('')
  const [category, setCategory] = useState('sähkö')
  const [busy, setBusy] = useState(false)
  const errors = (v.errors as { row: number; message: string }[] | null) ?? []
  const unmatched = v.row_count - v.matched_count

  useEffect(() => {
    if (v.status === 'validating') return
    let query = supabase.from('price_list_items').select('*').eq('version_id', v.id).order('sku').limit(100)
    if (q.trim()) query = query.or(`sku.ilike.%${q.trim()}%,name.ilike.%${q.trim()}%`)
    void query.then(({ data }) => setItems(data ?? []))
  }, [v.id, v.status, v.matched_count, q])

  async function rpc(p: PromiseLike<{ error: unknown }>) {
    setBusy(true)
    setError(null)
    const { error } = await p
    setBusy(false)
    if (error) setError(errorMessage(error))
    await onChanged()
  }

  return (
    <Card className="space-y-3">
      <CardHeader
        title={`Versio ${v.version}`}
        actions={
          v.status === 'ready' && (
            <Button variant="success" disabled={busy} onClick={() => void rpc(supabase.rpc('activate_price_list_version', { p_version_id: v.id }))}>
              ✓ Ota käyttöön
            </Button>
          )
        }
      />
      {v.status === 'validating' && <Notice>Tiedostoa tarkistetaan taustalla. Voit sulkea sivun – tarkistus jatkuu.</Notice>}
      {v.status === 'ready' && <Notice tone="ok">Tarkistus onnistui. Tarkista rivit ja ota versio käyttöön. Aiempi versio arkistoidaan.</Notice>}
      {v.status === 'active' && v.activated_at && <Notice tone="ok">Käytössä {fmtDateTime(v.activated_at)} alkaen.</Notice>}
      {errors.length > 0 && (
        <details className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-900" open={v.status === 'failed'}>
          <summary className="cursor-pointer font-semibold">{errors.length} virhettä tai ohitettua riviä</summary>
          <ul className="mt-1 max-h-48 list-disc overflow-y-auto pl-5">
            {errors.map((e, i) => (
              <li key={i}>
                {e.row > 0 && `Rivi ${e.row}: `}
                {e.message}
              </li>
            ))}
          </ul>
        </details>
      )}
      {unmatched > 0 && (v.status === 'ready' || v.status === 'active') && (
        <div className="flex flex-col gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900 sm:flex-row sm:items-center">
          <span className="sm:mr-auto">{unmatched} tuotenumeroa ei löydy tuoterekisteristä.</span>
          <select aria-label="Kategoria" className="rounded-lg border border-amber-300 bg-white px-2 py-1.5" value={category} onChange={(e) => setCategory(e.target.value)}>
            <option value="sähkö">Sähkö</option>
            <option value="lvi">LVI</option>
            <option value="muu">Muu</option>
          </select>
          <Button variant="secondary" disabled={busy} onClick={() => void rpc(supabase.rpc('create_products_from_price_list', { p_version_id: v.id, p_category: category }))}>
            Lisää tuotteiksi
          </Button>
          {v.status === 'ready' && (
            <Button
              disabled={busy}
              onClick={() =>
                void rpc(
                  (async () => {
                    const a = await supabase.rpc('create_products_from_price_list', { p_version_id: v.id, p_category: category })
                    return a.error ? a : supabase.rpc('activate_price_list_version', { p_version_id: v.id })
                  })(),
                )
              }
            >
              Lisää tuotteet ja ota käyttöön
            </Button>
          )}
        </div>
      )}
      {v.status !== 'validating' && v.row_count > 0 && (
        <>
          <Input placeholder="Hae tuotenumerolla tai nimellä" value={q} onChange={(e) => setQ(e.target.value)} />
          <div className="divide-y divide-slate-100 text-sm">
            {items.map((i) => (
              <div key={i.id} className="flex items-center justify-between gap-3 py-1.5">
                <span className="min-w-0">
                  <span className="font-mono text-xs text-slate-500">{i.sku}</span> {i.name}
                  {!i.product_id && <Badge className="ml-1 bg-amber-100 text-amber-800">Ei tuotteessa</Badge>}
                </span>
                <span className="whitespace-nowrap text-right">
                  {i.price === null ? 'ei hintaa' : fmtEur(Number(i.price) * (1 - Number(i.discount_pct) / 100))}
                  <span className="text-slate-500">/{i.unit}</span>
                  {Number(i.discount_pct) > 0 && (
                    <span className="block text-xs text-slate-500">
                      {fmtEur(Number(i.price))} −{Number(i.discount_pct).toLocaleString('fi-FI')} %
                    </span>
                  )}
                </span>
              </div>
            ))}
            {v.row_count > items.length && !q && <p className="pt-2 text-xs text-slate-500">Näytetään {items.length} / {v.row_count} riviä. Hae nähdäksesi muut.</p>}
          </div>
        </>
      )}
    </Card>
  )
}
