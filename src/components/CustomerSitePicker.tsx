import { useEffect, useState } from 'react'
import { place } from '../lib/format'
import { supabase, type Tables } from '../lib/supabase'
import { Field, Input } from './ui'

export type CustomerSiteValue = {
  customer_id: string | null
  name: string
  phone: string
  address: string
  city: string
  site_id: string | null
}

export const emptyCustomerSite = (p: Partial<CustomerSiteValue> = {}): CustomerSiteValue => ({
  customer_id: null,
  name: '',
  phone: '',
  address: '',
  city: '',
  site_id: null,
  ...p,
})

/**
 * Yhteinen asiakas- ja kohderekisteri: hae olemassa oleva asiakas ja valitse sen kohde,
 * tai kirjoita uusi. Sama asiakas ja kohde tallennetaan näin vain kerran.
 */
export function CustomerSitePicker({ orgId, value, onChange }: { orgId: string; value: CustomerSiteValue; onChange: (v: CustomerSiteValue) => void }) {
  const [matches, setMatches] = useState<Tables<'customers'>[]>([])
  const [sites, setSites] = useState<Tables<'sites'>[]>([])
  const [focus, setFocus] = useState(false)

  useEffect(() => {
    const q = value.name.trim()
    if (value.customer_id || q.length < 2) return setMatches([])
    const t = setTimeout(() => {
      void supabase
        .from('customers')
        .select('*')
        .eq('organization_id', orgId)
        .ilike('name', `%${q.replace(/[%_]/g, '')}%`)
        .order('name')
        .limit(6)
        .then(({ data }) => setMatches(data ?? []))
    }, 200)
    return () => clearTimeout(t)
  }, [orgId, value.name, value.customer_id])

  useEffect(() => {
    if (!value.customer_id) return setSites([])
    void supabase
      .from('sites')
      .select('*')
      .eq('customer_id', value.customer_id)
      .order('address')
      .then(({ data }) => setSites(data ?? []))
  }, [value.customer_id])

  function pickCustomer(c: Tables<'customers'>) {
    setMatches([])
    onChange({
      customer_id: c.id,
      name: c.name,
      phone: c.phone ?? value.phone,
      address: c.address ?? '',
      city: c.city ?? '',
      site_id: null,
    })
  }

  const chip = (active: boolean) =>
    `rounded-full border px-3 py-1 text-sm ${active ? 'border-primary bg-primary text-white' : 'border-slate-300 bg-white hover:border-slate-500'}`

  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <div className="relative">
        <Field label="Asiakas / yhteyshenkilö">
          <Input
            value={value.name}
            autoComplete="off"
            onFocus={() => setFocus(true)}
            onBlur={() => setTimeout(() => setFocus(false), 150)}
            onChange={(e) => onChange({ ...value, name: e.target.value, customer_id: null, site_id: null })}
          />
        </Field>
        {value.customer_id ? (
          <p className="mt-1 text-xs text-emerald-700">✓ Asiakasrekisterissä</p>
        ) : (
          value.name.trim().length > 1 && matches.length === 0 && <p className="mt-1 text-xs text-slate-500">Uusi asiakas tallennetaan rekisteriin.</p>
        )}
        {focus && matches.length > 0 && (
          <ul className="absolute inset-x-0 z-30 mt-1 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-lg">
            {matches.map((c) => (
              <li key={c.id}>
                <button type="button" className="block w-full px-3 py-2 text-left hover:bg-slate-50" onMouseDown={(e) => e.preventDefault()} onClick={() => pickCustomer(c)}>
                  <span className="block text-sm font-semibold">{c.name}</span>
                  <span className="block text-xs text-slate-500">{place(c.address, c.city) || c.phone}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      <Field label="Puhelin">
        <Input type="tel" value={value.phone} onChange={(e) => onChange({ ...value, phone: e.target.value })} />
      </Field>
      {sites.length > 0 && (
        <div className="sm:col-span-2">
          <span className="mb-1 block text-sm font-medium text-slate-700">Kohde</span>
          <div className="flex flex-wrap gap-2">
            {sites.map((s) => (
              <button
                key={s.id}
                type="button"
                className={chip(value.site_id === s.id || (!value.site_id && s.address === value.address && (s.city ?? '') === value.city))}
                onClick={() => onChange({ ...value, site_id: s.id, address: s.address, city: s.city ?? '' })}
              >
                {s.name ? `${s.name}: ` : ''}
                {place(s.address, s.city)}
              </button>
            ))}
            <button type="button" className={chip(false)} onClick={() => onChange({ ...value, site_id: null, address: '', city: '' })}>
              + Uusi kohde
            </button>
          </div>
        </div>
      )}
      <Field label="Osoite">
        <Input value={value.address} onChange={(e) => onChange({ ...value, address: e.target.value, site_id: null })} />
      </Field>
      <Field label="Kaupunki">
        <Input value={value.city} onChange={(e) => onChange({ ...value, city: e.target.value, site_id: null })} />
      </Field>
    </div>
  )
}

/** Palauttaa asiakkaan id:n; uusi asiakas luodaan rekisteriin. Kohde linkittyy automaattisesti osoitteesta. */
export async function ensureCustomer(orgId: string, v: CustomerSiteValue): Promise<string | null> {
  if (v.customer_id) return v.customer_id
  if (!v.name.trim()) return null
  const { data, error } = await supabase
    .from('customers')
    .insert({ organization_id: orgId, name: v.name.trim(), phone: v.phone || null, address: v.address || null, city: v.city || null })
    .select('id')
    .single()
  if (error) throw error
  return data.id
}
