import { ClipboardPlus } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { useOrg } from '../auth/AuthProvider'
import { Button, Card, ErrorBox, Field, IconButton, Input, LinkButton, PageHeader, Select, Stepper } from '../components/ui'
import { CustomerSitePicker, emptyCustomerSite } from '../components/CustomerSitePicker'
import { VoiceInput } from '../components/VoiceInput'
import { geocode } from '../lib/ai'
import { errorMessage, isoDate, uuid } from '../lib/format'
import { supabase, type Tables } from '../lib/supabase'
import { useMembers } from './data'
import { ProductSearch } from './ProductSearch'

type Line = { product_id: string | null; description: string; unit: string; qty: number }

/**
 * Suora työn luonti (esim. kiireellinen vikakeikka) ilman tarjousta. Lomakkeen event_id
 * pysyy samana, joten tuplaklikkaus tai uudelleenyritys ei luo kahta työtä.
 */
export function NewJob() {
  const { orgId } = useOrg()
  const navigate = useNavigate()
  const state = useLocation().state as { request?: Tables<'quote_requests'>; parent?: Tables<'jobs'> } | null
  const prefill = state?.request
  const parent = state?.parent
  const { installers } = useMembers(orgId)
  const eventId = useMemo(() => uuid(), [])

  const [f, setF] = useState({
    title: parent ? `Jatko: ${parent.title.replace(/^Jatko: /, '')}` : '',
    description: prefill?.description ?? parent?.waiting_reason ?? '',
    priority: prefill?.urgent ? 'urgent' : 'normal',
    estimated_hours: '',
    assigned_to: '',
    visit_date: isoDate(),
    start_time: '',
  })
  const [cs, setCs] = useState(
    emptyCustomerSite({
      customer_id: prefill?.customer_id ?? parent?.customer_id ?? null,
      name: prefill?.contact_name ?? parent?.contact_name ?? '',
      phone: prefill?.phone ?? parent?.contact_phone ?? '',
      address: prefill?.address ?? parent?.address ?? '',
      city: prefill?.city ?? parent?.city ?? '',
    }),
  )
  const [lines, setLines] = useState<Line[]>([])
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value })

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setSaving(true)
    setError(null)
    const { data, error } = await supabase.rpc('create_direct_job', {
      p_org: orgId,
      p_event_id: eventId,
      p_title: f.title,
      p_description: f.description,
      p_customer_id: cs.customer_id || undefined,
      p_customer_name: cs.customer_id ? undefined : cs.name || undefined,
      p_address: cs.address || undefined,
      p_city: cs.city || undefined,
      p_contact_name: cs.name || undefined,
      p_contact_phone: cs.phone || undefined,
      p_priority: f.priority,
      p_assigned_to: f.assigned_to || undefined,
      p_visit_date: f.assigned_to ? f.visit_date : undefined,
      p_materials: lines.map((l) => ({ product_id: l.product_id, description: l.description, unit: l.unit, qty: l.qty })),
      p_estimated_hours: f.estimated_hours ? Number(f.estimated_hours.replace(',', '.')) : undefined,
    })
    setSaving(false)
    if (error) {
      setError(errorMessage(error))
      return
    }
    if (parent) {
      const { error: linkError } = await supabase.rpc('link_follow_up', { p_job_id: data as string, p_parent_id: parent.id })
      if (linkError) return setError(`Työ luotiin, mutta sitä ei voitu liittää alkuperäiseen: ${errorMessage(linkError)}`)
    }
    // Valittu kellonaika käynnille (ilman sitä käynti saa seuraavan vapaan ajan).
    if (f.assigned_to && f.start_time) {
      const { data: v } = await supabase.from('job_visits').select('id').eq('job_id', data).limit(1).maybeSingle()
      if (v) await supabase.rpc('set_visit_time', { p_visit_id: v.id, p_start_time: f.start_time, p_duration_minutes: null as unknown as number })
    }
    if (prefill) await supabase.from('quote_requests').update({ status: 'accepted' }).eq('id', prefill.id)
    // Karttasijainti haetaan taustalla, jotta tallennus ei odota hidasta osoitehakua.
    if (cs.address) {
      const jobId = data as string
      void geocode(cs.address, cs.city).then((g) => {
        if (g.ok && g.data) void supabase.from('jobs').update({ lat: g.data.lat, lng: g.data.lng }).eq('id', jobId)
      })
    }
    navigate(`/hallinta/tyot/${data}`, { replace: true })
  }

  return (
    <form onSubmit={(e) => void submit(e)} className="mx-auto max-w-3xl space-y-4">
      <Link to="/hallinta/tyot" className="inline-block text-sm font-semibold text-brand-700">
        ← Työt
      </Link>
      <PageHeader icon={<ClipboardPlus size={22} />} title="Uusi työ" subtitle="Suora työ ilman tarjousta, esim. vikakeikka." />
      <Card className="space-y-3">
        <h2 className="font-bold">1. Mitä tehdään?</h2>
        <Field label="Otsikko *">
          <Input required value={f.title} onChange={set('title')} placeholder="Esim. Vikavirtasuojan laukeaminen" />
        </Field>
        <Field label="Kuvaus">
          <VoiceInput value={f.description} onChange={(v) => setF({ ...f, description: v })} rows={3} big={false} />
        </Field>
        <div>
          <span className="mb-1 block text-sm font-medium text-slate-700">Kiireellisyys</span>
          <div className="inline-flex overflow-hidden rounded-xl border border-slate-300 bg-white text-sm font-semibold">
            {(['normal', 'urgent'] as const).map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => setF({ ...f, priority: p })}
                className={`px-4 py-2 ${p === 'urgent' ? 'border-l border-slate-300' : ''} ${f.priority === p ? (p === 'urgent' ? 'bg-rose-600 text-white' : 'bg-primary text-white') : 'hover:bg-slate-50'}`}
              >
                {p === 'urgent' ? 'Kiireellinen' : 'Normaali'}
              </button>
            ))}
          </div>
        </div>
      </Card>

      <Card className="space-y-3">
        <h2 className="font-bold">2. Missä ja kenelle?</h2>
        <CustomerSitePicker orgId={orgId} value={cs} onChange={setCs} />
      </Card>

      <Card className="space-y-3">
        <h2 className="font-bold">
          3. Tarvikkeet <span className="font-normal text-slate-500">(valinnainen)</span>
        </h2>
        {lines.map((l, i) => (
          <div key={i} className="flex items-center gap-2">
            <span className="flex-1 text-sm">
              {l.description} <span className="text-slate-500">({l.unit})</span>
            </span>
            <Stepper value={l.qty} onChange={(v) => setLines(lines.map((x, j) => (j === i ? { ...x, qty: v } : x)))} />
            <IconButton label="Poista tarvike" onClick={() => setLines(lines.filter((_, j) => j !== i))}>
              ✕
            </IconButton>
          </div>
        ))}
        <ProductSearch onPick={(p) => setLines([...lines, { product_id: p.id, description: p.name, unit: p.unit, qty: 1 }])} />
      </Card>

      <Card className="grid gap-3 sm:grid-cols-4">
        <h2 className="font-bold sm:col-span-4">4. Kuka ja milloin?</h2>
        <Field label="Asentaja">
          <Select value={f.assigned_to} onChange={set('assigned_to')}>
            <option value="">Myöhemmin</option>
            {installers.map((m) => (
              <option key={m.user_id} value={m.user_id}>
                {m.full_name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Päivä">
          <Input type="date" value={f.visit_date} onChange={set('visit_date')} disabled={!f.assigned_to} />
        </Field>
        <Field label="Klo" hint="Tyhjä = seuraava vapaa">
          <Input type="time" step={900} value={f.start_time} onChange={set('start_time')} disabled={!f.assigned_to} />
        </Field>
        <Field label="Kesto (h)">
          <Input inputMode="decimal" value={f.estimated_hours} onChange={set('estimated_hours')} />
        </Field>

      </Card>

      <ErrorBox error={error} />
      <div className="flex flex-col-reverse gap-2 pb-6 sm:flex-row sm:justify-end">
        <LinkButton to="/hallinta/tyot" variant="ghost">
          Peruuta
        </LinkButton>
        <Button type="submit" big disabled={saving || !f.title.trim()}>
          {saving ? 'Tallennetaan…' : 'Luo työ'}
        </Button>
      </div>
    </form>
  )
}
