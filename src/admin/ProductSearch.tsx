import { useEffect, useState } from 'react'
import { useOrg } from '../auth/AuthProvider'
import { Input } from '../components/ui'
import { fmtEur } from '../lib/format'
import { supabase } from '../lib/supabase'
import type { ProductLite } from './data'

/** Tuotehaku nimellä tai sähkö-/LVI-numerolla (palvelinhaku: toimii isoillakin tukun listoilla). */
export function ProductSearch({ onPick, placeholder = 'Lisää tuote: nimi tai sähkö/LVI-numero' }: { onPick: (p: ProductLite) => void; placeholder?: string }) {
  const [q, setQ] = useState('')
  const { orgId } = useOrg()
  const [hits, setHits] = useState<ProductLite[]>([])
  useEffect(() => {
    const s = q.trim().replace(/[,()%*"\\]/g, ' ').trim()
    if (s.length < 2) return setHits([])
    let live = true
    const t = setTimeout(async () => {
      const { data } = await supabase
        .from('products')
        .select('id, name, sku, sku_type, unit, price, category')
        .eq('organization_id', orgId)
        .eq('active', true)
        .or(`name.ilike.%${s}%,sku.ilike.${s}%`)
        .order('name')
        .limit(12)
      if (live) setHits(data ?? [])
    }, 200)
    return () => {
      live = false
      clearTimeout(t)
    }
  }, [q, orgId])

  return (
    <div className="relative">
      <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder={placeholder} />
      {hits.length > 0 && (
        <ul className="absolute z-30 mt-1 max-h-72 w-full overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-lg">
          {hits.map((p) => (
            <li key={p.id}>
              <button
                type="button"
                className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-sm hover:bg-slate-50"
                onClick={() => {
                  onPick(p)
                  setQ('')
                }}
              >
                <span>
                  {p.name} <span className="text-xs text-slate-500">{p.sku}</span>
                </span>
                <span className="whitespace-nowrap text-xs text-slate-500">
                  {fmtEur(Number(p.price))}/{p.unit}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
