import { Camera } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useOrg } from '../auth/AuthProvider'
import { Button, ErrorBox, Input, Modal, Notice, Select, Spinner, Stepper } from '../components/ui'
import { recognizeProducts, type SeenProduct } from '../lib/ai'
import { errorMessage } from '../lib/format'
import { remaining, type Need } from '../lib/picking'
import { supabase } from '../lib/supabase'

export type PickProduct = { id: string; name: string; sku: string | null; unit: string }
export type JobOption = { id: string; title: string }
/** Vahvistettu rivi: joko tarvelistan rivi tai työlle lisättävä tuote. */
export type ConfirmedPick = { need: Need; qty: number } | { jobId: string; product: PickProduct; qty: number }

type Row = { key: number; label: string; qty: number; uncertain: boolean; on: boolean; product: PickProduct | null; options: PickProduct[]; needId: string; jobId: string; saved: boolean }

/** Kuva pienennettynä JPEG-base64:ksi (asentajan yhteydet ja palvelimen raja). */
async function toJpegBase64(file: File, max = 1600): Promise<string> {
  const bmp = await createImageBitmap(file)
  const k = Math.min(1, max / Math.max(bmp.width, bmp.height))
  const c = document.createElement('canvas')
  c.width = Math.round(bmp.width * k)
  c.height = Math.round(bmp.height * k)
  c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height)
  bmp.close()
  return c.toDataURL('image/jpeg', 0.82).split(',')[1]
}

/** Tuotteen haku tukun tuotelistasta (palvelinhaku: toimii isoillakin listoilla). */
export function CatalogSearch({ onPick }: { onPick: (p: PickProduct) => void }) {
  const { orgId } = useOrg()
  const [q, setQ] = useState('')
  const [hits, setHits] = useState<PickProduct[]>([])
  useEffect(() => {
    const s = q.trim().replace(/[,()%*"\\]/g, ' ').trim()
    if (s.length < 2) return setHits([])
    let live = true
    const t = setTimeout(async () => {
      const { data } = await supabase.from('products').select('id, name, sku, unit').eq('organization_id', orgId).eq('active', true).or(`name.ilike.%${s}%,sku.ilike.${s}%`).order('name').limit(12)
      if (live) setHits(data ?? [])
    }, 250)
    return () => {
      live = false
      clearTimeout(t)
    }
  }, [q, orgId])
  return (
    <div className="space-y-1">
      <Input placeholder="Tuotteen nimi tai sähkö/LVI-numero" value={q} onChange={(e) => setQ(e.target.value)} />
      {hits.map((p) => (
        <button
          key={p.id}
          type="button"
          className="tap w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-left text-sm"
          onClick={() => {
            onPick(p)
            setQ('')
          }}
        >
          {p.name} <span className="text-xs text-slate-500">{p.sku}</span>
        </button>
      ))}
    </div>
  )
}

/** Haettujen tavaroiden kuvaus: tekoäly ehdottaa, asentaja vahvistaa ja kohdistaa työlle. */
export function PhotoPick({ needs, jobs, onSave }: { needs: Need[]; jobs: JobOption[]; onSave: (p: ConfirmedPick) => Promise<void> }) {
  const { orgId } = useOrg()
  const ref = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const [rows, setRows] = useState<Row[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const open = needs.filter((n) => remaining(n) > 0)

  const needFor = (productId: string | undefined) => open.find((n) => productId && n.product_id === productId)
  function toRow(it: SeenProduct, key: number): Row {
    const byIndex = it.need_index != null ? open[it.need_index] : undefined
    const product = it.exact ? it.products[0] : byIndex?.product_id ? null : (it.products[0] ?? null)
    const need = (it.exact ? needFor(product?.id) : undefined) ?? byIndex ?? needFor(product?.id)
    return { key, label: it.label, qty: it.qty, uncertain: it.uncertain, on: !!(need || product), product, options: it.products, needId: need?.job_material_id ?? '', jobId: need?.job_id ?? jobs[0]?.id ?? '', saved: false }
  }

  async function take(file: File) {
    setBusy(true)
    setError(null)
    try {
      const image = await toJpegBase64(file)
      const r = await recognizeProducts(orgId, image, open.slice(0, 150).map((n) => `${n.description} (${remaining(n)} ${n.unit}, ${n.job_title})`))
      if (!r.ok) setError(`Kuvaa ei voitu tunnistaa: ${r.reason}. Valitse tuotteet listasta tai skannaa viivakoodi.`)
      else if (r.data.items.length === 0) setError('Kuvasta ei löytynyt tuotteita. Ota uusi kuva lähempää.')
      else setRows(r.data.items.map(toRow))
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setBusy(false)
    }
  }

  const patch = (key: number, p: Partial<Row>) => setRows((rs) => rs!.map((r) => (r.key === key ? { ...r, ...p } : r)))
  const ready = (r: Row) => r.on && !r.saved && r.qty > 0 && (!!r.needId || (!!r.product && !!r.jobId))

  async function save() {
    setBusy(true)
    setError(null)
    try {
      for (const r of rows!.filter(ready)) {
        const need = open.find((n) => n.job_material_id === r.needId)
        await onSave(need ? { need, qty: r.qty } : { jobId: r.jobId, product: r.product!, qty: r.qty })
        patch(r.key, { saved: true }) // jo kirjattu ei kirjaudu uudelleen, jos seuraava epäonnistuu
      }
      setRows(null)
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <input
        ref={ref}
        type="file"
        accept="image/*"
        capture="environment"
        className="hidden"
        aria-label="Kuva haetuista tavaroista"
        onChange={(e) => {
          const f = e.target.files?.[0]
          e.target.value = ''
          if (f) void take(f)
        }}
      />
      <Button big className="w-full" disabled={busy} onClick={() => ref.current?.click()}>
        {busy && !rows ? 'Tunnistetaan tuotteita…' : <>
            <Camera size={22} /> Kuvaa haetut tavarat
          </>}
      </Button>
      {busy && !rows && <Spinner />}
      {!rows && <ErrorBox error={error} />}
      <Modal
        open={!!rows}
        onClose={() => !busy && setRows(null)}
        title="Tarkista haetut tuotteet"
        footer={
          <Button big variant="success" className="w-full" disabled={busy || !rows?.some(ready)} onClick={() => void save()}>
            {busy ? 'Kirjataan…' : `Kirjaa ${rows?.filter(ready).length ?? 0} tuotetta`}
          </Button>
        }
      >
        <div className="space-y-3">
          <Notice>Tekoälyn ehdotus kuvasta. Tarkista tuote, määrä ja työ ennen kirjaamista.</Notice>
          {rows?.map((r) => {
            const need = open.find((n) => n.job_material_id === r.needId)
            return (
              <div key={r.key} className={`space-y-2 rounded-2xl border p-3 ${r.saved ? 'border-emerald-300 bg-emerald-50' : r.on ? 'border-slate-300 bg-white' : 'border-slate-200 bg-slate-50 opacity-70'}`}>
                <label className="flex items-start gap-3">
                  <input type="checkbox" className="mt-1 h-5 w-5 accent-primary" checked={r.on} disabled={r.saved} onChange={(e) => patch(r.key, { on: e.target.checked })} />
                  <span className="min-w-0 flex-1">
                    <span className="block font-semibold">{need?.description ?? r.product?.name ?? 'Valitse tuote'}</span>
                    <span className="block text-xs text-slate-500">
                      Kuvassa: {r.label}
                      {r.uncertain && <b className="ml-1 text-amber-700">· tarkista</b>}
                      {r.saved && <b className="ml-1 text-emerald-700">· kirjattu</b>}
                    </span>
                  </span>
                </label>
                {r.on && !r.saved && (
                  <>
                    <Select
                      aria-label={`Kohdistus: ${r.label}`}
                      value={r.needId ? `n:${r.needId}` : r.product ? `p:${r.product.id}` : ''}
                      onChange={(e) => {
                        const [k, id] = [e.target.value.slice(0, 1), e.target.value.slice(2)]
                        if (k === 'n') patch(r.key, { needId: id })
                        else patch(r.key, { needId: '', product: r.options.find((p) => p.id === id) ?? null })
                      }}
                    >
                      <option value="">Valitse tuote…</option>
                      <optgroup label="Tarvelistalta">
                        {open.map((n) => (
                          <option key={n.job_material_id} value={`n:${n.job_material_id}`}>
                            {n.description} → {n.job_title}
                          </option>
                        ))}
                      </optgroup>
                      {r.options.length > 0 && (
                        <optgroup label="Tukun tuotelistasta">
                          {r.options.map((p) => (
                            <option key={p.id} value={`p:${p.id}`}>
                              {p.name} {p.sku ?? ''}
                            </option>
                          ))}
                        </optgroup>
                      )}
                    </Select>
                    {!r.needId && !r.product && <CatalogSearch onPick={(p) => patch(r.key, { product: p, options: [p, ...r.options] })} />}
                    {!r.needId && r.product && (
                      <Select aria-label={`Työ: ${r.label}`} value={r.jobId} onChange={(e) => patch(r.key, { jobId: e.target.value })}>
                        {jobs.map((j) => (
                          <option key={j.id} value={j.id}>
                            Työlle: {j.title}
                          </option>
                        ))}
                      </Select>
                    )}
                    <div className="flex items-center justify-between text-sm">
                      <span className="font-semibold">Määrä ({need?.unit ?? r.product?.unit ?? 'kpl'})</span>
                      <Stepper value={r.qty} onChange={(v) => patch(r.key, { qty: v })} />
                    </div>
                  </>
                )}
              </div>
            )
          })}
          <ErrorBox error={error} />
        </div>
      </Modal>
    </>
  )
}

/** Tuote tukun listasta työlle, kun sitä ei ole tarvelistalla. */
export function CatalogPick({ jobs, onSave }: { jobs: JobOption[]; onSave: (p: ConfirmedPick) => Promise<void> }) {
  const [product, setProduct] = useState<PickProduct | null>(null)
  const [jobId, setJobId] = useState(jobs[0]?.id ?? '')
  const [qty, setQty] = useState(1)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  if (!product) return <CatalogSearch onPick={setProduct} />
  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <p className="font-semibold">{product.name}</p>
        <button className="text-sm font-semibold text-brand-700" onClick={() => setProduct(null)}>
          Vaihda
        </button>
      </div>
      <Select aria-label="Työ" value={jobId} onChange={(e) => setJobId(e.target.value)}>
        {jobs.map((j) => (
          <option key={j.id} value={j.id}>
            Työlle: {j.title}
          </option>
        ))}
      </Select>
      <div className="flex items-center justify-between">
        <span className="font-semibold">Määrä ({product.unit})</span>
        <Stepper value={qty} onChange={setQty} />
      </div>
      <ErrorBox error={error} />
      <Button
        big
        variant="success"
        className="w-full"
        disabled={busy || qty <= 0 || !jobId}
        onClick={async () => {
          setBusy(true)
          try {
            await onSave({ jobId, product, qty })
          } catch (e) {
            setError(errorMessage(e))
          } finally {
            setBusy(false)
          }
        }}
      >
        Kirjaa haetuksi
      </Button>
    </div>
  )
}
