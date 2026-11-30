import { Boxes } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { PriceImport } from '../components/PriceDrop'
import { useOrg } from '../auth/AuthProvider'
import { Button, ErrorBox, Field, Input, Modal, PageHeader, Select, Spinner } from '../components/ui'
import { normalizeBarcode } from '../lib/barcode'
import { errorMessage, fmtEur } from '../lib/format'
import { supabase, type Tables } from '../lib/supabase'

type Product = Tables<'products'> & { product_barcodes: Pick<Tables<'product_barcodes'>, 'id' | 'code' | 'multiplier'>[] }

const skuLabel = (p: Pick<Product, 'sku_type' | 'sku'>) =>
  p.sku ? `${p.sku_type === 'sahkonumero' ? 'Sähkönro' : p.sku_type === 'lvinumero' ? 'LVI-nro' : 'Nro'} ${p.sku}` : ''

export function Products() {
  const { orgId } = useOrg()
  const [products, setProducts] = useState<Product[] | null>(null)
  const [q, setQ] = useState('')
  const [edit, setEdit] = useState<Partial<Product> | null>(null)
  const [barcodeFor, setBarcodeFor] = useState<Product | null>(null)
  const [error, setError] = useState<string | null>(null)

  const [total, setTotal] = useState(0)
  // Haku palvelimelta: tukun tuotelistassa voi olla kymmeniä tuhansia rivejä.
  const load = useCallback(async () => {
    const s = q.trim().replace(/[,()%*"\\]/g, ' ').trim()
    const base = () => supabase.from('products').select('*, product_barcodes(id, code, multiplier)', { count: 'exact' }).eq('organization_id', orgId).order('name').limit(200)
    let res = s ? await base().or(`name.ilike.%${s}%,sku.ilike.%${s}%`) : await base()
    if (s && !res.data?.length && /^\d{6,}$/.test(s)) {
      const { data: b } = await supabase.from('product_barcodes').select('product_id').eq('organization_id', orgId).eq('normalized_code', normalizeBarcode(s)).limit(5)
      if (b?.length) res = await base().in('id', b.map((x) => x.product_id))
    }
    setProducts((res.data ?? []) as Product[])
    setTotal(res.count ?? 0)
  }, [orgId, q])
  useEffect(() => {
    const t = setTimeout(() => void load(), 200)
    return () => clearTimeout(t)
  }, [load])

  if (!products) return <Spinner />
  const shown = products

  return (
    <div>
      <PageHeader
        icon={<Boxes size={22} />}
        title="Tuotteet"
        subtitle={`${total} tuotetta${total > shown.length ? `, näytetään ${shown.length}` : ''}`}
        actions={<Button onClick={() => setEdit({ sku_type: 'sahkonumero', unit: 'kpl', pack_size: 1, price: 0, category: 'sähkö', active: true })}>+ Uusi tuote</Button>}
      />
      <div className="mb-4">
        <PriceImport />
      </div>
      <Input className="mb-3 sm:max-w-sm" type="search" placeholder="Hae nimellä, numerolla tai viivakoodilla" value={q} onChange={(e) => setQ(e.target.value)} />
      <ErrorBox error={error} />
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-left text-xs uppercase text-slate-500">
            <tr>
              <th className="px-3 py-2">Tuote</th>
              <th className="hidden px-3 py-2 md:table-cell">Numero</th>
              <th className="px-3 py-2 text-right">Hinta alv 0</th>
              <th className="hidden px-3 py-2 lg:table-cell">Viivakoodit</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((p) => (
              <tr key={p.id} onClick={() => setEdit(p)} className={`cursor-pointer border-t border-slate-100 hover:bg-slate-50 ${p.active ? '' : 'opacity-50'}`}>
                <td className="px-3 py-2.5">
                  <span className="font-semibold">{p.name}</span>
                  <span className="block text-xs text-slate-500 md:hidden">{skuLabel(p)}</span>
                </td>
                <td className="hidden px-3 py-2.5 text-slate-600 md:table-cell">{skuLabel(p)}</td>
                <td className="whitespace-nowrap px-3 py-2.5 text-right">
                  {fmtEur(Number(p.price))}
                  <span className="text-slate-500">/{p.unit}</span>
                </td>
                <td className="hidden px-3 py-2.5 text-xs text-slate-600 lg:table-cell">
                  {p.product_barcodes.map((b) => (
                    <span key={b.id} className="mr-1 inline-block rounded bg-slate-100 px-1.5 py-0.5 font-mono">
                      {b.code}
                      {Number(b.multiplier) !== 1 && ` ×${b.multiplier}`}
                    </span>
                  ))}
                </td>
              </tr>
            ))}
            {shown.length === 0 && (
              <tr>
                <td colSpan={4} className="px-3 py-6 text-center text-slate-500">
                  Ei hakua vastaavia tuotteita.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <p className="mt-2 text-xs text-slate-500">Napauta tuotetta muokataksesi sitä tai lisätäksesi viivakoodin.</p>

      <ProductModal
        product={edit}
        onClose={() => setEdit(null)}
        onAddBarcode={(p) => {
          setEdit(null)
          setBarcodeFor(p)
        }}
        onSave={async (p) => {
          const row = {
            organization_id: orgId,
            name: p.name!,
            sku_type: p.sku_type!,
            sku: p.sku || null,
            unit: p.unit!,
            pack_size: Number(p.pack_size) || 1,
            price: Number(String(p.price).replace(',', '.')) || 0,
            cost: p.cost === null || p.cost === undefined || String(p.cost).trim() === '' ? null : Number(String(p.cost).replace(',', '.')),
            category: p.category!,
            active: p.active ?? true,
          }
          const { error } = p.id ? await supabase.from('products').update(row).eq('id', p.id) : await supabase.from('products').insert(row)
          if (error) setError(errorMessage(error))
          else setEdit(null)
          await load()
        }}
      />
      <BarcodeModal
        product={barcodeFor}
        onClose={() => setBarcodeFor(null)}
        onSave={async (code, mult) => {
          const p = barcodeFor!
          setBarcodeFor(null)
          const { error } = await supabase
            .from('product_barcodes')
            .insert({ organization_id: orgId, product_id: p.id, code, normalized_code: normalizeBarcode(code), multiplier: mult })
          if (error) setError(errorMessage(error))
          await load()
        }}
      />
    </div>
  )
}

function ProductModal({
  product,
  onClose,
  onSave,
  onAddBarcode,
}: {
  product: Partial<Product> | null
  onClose: () => void
  onSave: (p: Partial<Product>) => void
  onAddBarcode: (p: Product) => void
}) {
  const [p, setP] = useState<Partial<Product>>({})
  useEffect(() => setP(product ?? {}), [product])
  const set = (k: keyof Product) => (e: { target: { value: string } }) => setP({ ...p, [k]: e.target.value })
  const barcodes = product?.product_barcodes ?? []
  return (
    <Modal
      open={!!product}
      onClose={onClose}
      title={p.id ? 'Muokkaa tuotetta' : 'Uusi tuote'}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Peruuta
          </Button>
          <Button disabled={!p.name?.trim()} onClick={() => onSave(p)}>
            Tallenna
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <Field label="Nimi">
          <Input value={p.name ?? ''} onChange={set('name')} />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Numerotyyppi">
            <Select value={p.sku_type ?? 'other'} onChange={set('sku_type')}>
              <option value="sahkonumero">Sähkönumero</option>
              <option value="lvinumero">LVI-numero</option>
              <option value="other">Muu</option>
            </Select>
          </Field>
          <Field label="Numero">
            <Input value={p.sku ?? ''} onChange={set('sku')} />
          </Field>
          <Field label="Oma myyntihinta alv 0 (€)" hint="0 = hinta hinnastosta tai ostohinta + lisä">
            <Input inputMode="decimal" value={String(p.price ?? '')} onChange={set('price')} />
          </Field>
          <Field label="Ostohinta alv 0 (€)" hint="Käytetään, jos ostohinnastossa ei ole tuotetta">
            <Input inputMode="decimal" value={p.cost == null ? '' : String(p.cost)} onChange={set('cost')} />
          </Field>
          <Field label="Yksikkö">
            <Select value={p.unit ?? 'kpl'} onChange={set('unit')}>
              {['kpl', 'm', 'pkt', 'rll', 'l', 'kg'].map((u) => (
                <option key={u}>{u}</option>
              ))}
            </Select>
          </Field>
          <Field label="Pakkauskoko">
            <Input inputMode="decimal" value={String(p.pack_size ?? 1)} onChange={set('pack_size')} />
          </Field>
          <Field label="Ala">
            <Select value={p.category ?? 'sähkö'} onChange={set('category')}>
              <option value="sähkö">Sähkö</option>
              <option value="lvi">LVI</option>
              <option value="muu">Muu</option>
            </Select>
          </Field>
        </div>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" className="h-4 w-4" checked={p.active ?? true} onChange={(e) => setP({ ...p, active: e.target.checked })} /> Käytössä
        </label>
        {p.id && (
          <div className="border-t border-slate-100 pt-3">
            <div className="mb-2 flex items-center justify-between">
              <p className="text-sm font-semibold">Viivakoodit</p>
              <Button variant="ghost" onClick={() => onAddBarcode(product as Product)}>
                + Lisää viivakoodi
              </Button>
            </div>
            {barcodes.length === 0 ? (
              <p className="text-sm text-slate-500">Ei viivakoodeja.</p>
            ) : (
              <div className="flex flex-wrap gap-1.5">
                {barcodes.map((b) => (
                  <span key={b.id} className="rounded-lg bg-slate-100 px-2 py-1 font-mono text-xs">
                    {b.code}
                    {Number(b.multiplier) !== 1 && <span className="text-slate-500"> ×{b.multiplier}</span>}
                  </span>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </Modal>
  )
}

function BarcodeModal({ product, onClose, onSave }: { product: Product | null; onClose: () => void; onSave: (code: string, mult: number) => void }) {
  const [code, setCode] = useState('')
  const [mult, setMult] = useState('1')
  useEffect(() => {
    setCode('')
    setMult('1')
  }, [product])
  return (
    <Modal
      open={!!product}
      onClose={onClose}
      title="Lisää viivakoodi"
      description={product?.name}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Peruuta
          </Button>
          <Button disabled={!code.trim()} onClick={() => onSave(code.trim(), Number(mult.replace(',', '.')) || 1)}>
            Lisää
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <Field label="Viivakoodi">
          <Input autoFocus inputMode="numeric" value={code} onChange={(e) => setCode(e.target.value)} placeholder="Esim. 6417000000000" />
        </Field>
        <Field label="Yksikköä yhdessä skannauksessa" hint="Esim. 10, jos koodi on 10 kpl pakkauksessa.">
          <Input inputMode="decimal" value={mult} onChange={(e) => setMult(e.target.value)} />
        </Field>
      </div>
    </Modal>
  )
}
