import { MapPin, UserRound, Users } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { useOrg } from '../auth/AuthProvider'
import { Avatar, Button, Empty, ListCard, ErrorBox, Field, IconButton, Input, Modal, PageHeader, Spinner } from '../components/ui'
import { errorMessage, joinDot, place } from '../lib/format'
import { supabase, type Tables } from '../lib/supabase'

type Row = Tables<'customers'> & { sites: { id: string }[] }

/** Yhteinen asiakas- ja kohderekisteri: tarjoukset ja työt viittaavat samoihin tietoihin. */
export function Customers() {
  const { orgId } = useOrg()
  const [rows, setRows] = useState<Row[] | null>(null)
  const [q, setQ] = useState('')
  const [open, setOpen] = useState(false)

  const load = useCallback(async () => {
    const { data } = await supabase.from('customers').select('*, sites(id)').eq('organization_id', orgId).order('name').limit(1000)
    setRows((data ?? []) as Row[])
  }, [orgId])
  useEffect(() => {
    void load()
  }, [load])

  if (!rows) return <Spinner />
  const needle = q.trim().toLowerCase()
  const shown = rows.filter((c) => !needle || [c.name, c.address, c.city, c.phone, c.email].some((v) => v?.toLowerCase().includes(needle)))

  return (
    <div className="mx-auto max-w-3xl space-y-3">
      <PageHeader icon={<Users size={22} />} title="Asiakkaat" subtitle={`${rows.length} asiakasta · yhteinen tarjouksille ja töille`} actions={<Button onClick={() => setOpen(true)}>+ Uusi asiakas</Button>} />
      <Input placeholder="Hae nimellä, osoitteella tai puhelinnumerolla" value={q} onChange={(e) => setQ(e.target.value)} />
      {shown.length === 0 ? (
        <Empty title="Ei asiakkaita" icon={<Users size={22} />} />
      ) : (
        <div className="stagger grid grid-cols-1 gap-2 lg:grid-cols-2">
          {shown.map((c) => (
            <ListCard
              key={c.id}
              to={`/hallinta/asiakkaat/${c.id}`}
              leading={<Avatar tone="brand" icon={<UserRound size={19} />} />}
              title={c.name}
              meta={joinDot(place(c.address, c.city), c.phone) || 'Ei yhteystietoja'}
              trailing={
                <span className="flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-600">
                  <MapPin size={12} /> {c.sites.length}
                </span>
              }
            />
          ))}
        </div>
      )}
      {open && <CustomerModal id={null} orgId={orgId} onClose={() => setOpen(false)} onSaved={load} />}
    </div>
  )
}

export function CustomerModal({ id, orgId, onClose, onSaved }: { id: string | null; orgId: string; onClose: () => void; onSaved: () => Promise<void> }) {
  const [c, setC] = useState({ name: '', phone: '', email: '', address: '', city: '' })
  const [sites, setSites] = useState<Tables<'sites'>[]>([])
  const [newSite, setNewSite] = useState({ name: '', address: '', city: '' })
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    if (!id) return
    const [a, s] = await Promise.all([
      supabase.from('customers').select('*').eq('id', id).single(),
      supabase.from('sites').select('*').eq('customer_id', id).order('address'),
    ])
    if (a.data) setC({ name: a.data.name, phone: a.data.phone ?? '', email: a.data.email ?? '', address: a.data.address ?? '', city: a.data.city ?? '' })
    setSites(s.data ?? [])
  }, [id])
  useEffect(() => {
    void load()
  }, [load])

  async function save() {
    setError(null)
    const patch = { name: c.name.trim(), phone: c.phone || null, email: c.email || null, address: c.address || null, city: c.city || null }
    const { data, error } = id
      ? await supabase.from('customers').update(patch).eq('id', id).select('id').single()
      : await supabase.from('customers').insert({ ...patch, organization_id: orgId }).select('id').single()
    if (error) return setError(errorMessage(error))
    // Laskutusosoite on myös kohde, jos kohteita ei vielä ole.
    if (!id && patch.address) await supabase.from('sites').insert({ organization_id: orgId, customer_id: data.id, address: patch.address, city: patch.city })
    await onSaved()
    onClose()
  }

  async function addSite() {
    setError(null)
    const { error } = await supabase
      .from('sites')
      .insert({ organization_id: orgId, customer_id: id!, name: newSite.name || null, address: newSite.address.trim(), city: newSite.city || null })
    if (error) return setError(error.code === '23505' ? 'Kohde on jo olemassa.' : errorMessage(error))
    setNewSite({ name: '', address: '', city: '' })
    await load()
  }

  const set = (k: keyof typeof c) => (e: { target: { value: string } }) => setC({ ...c, [k]: e.target.value })
  return (
    <Modal
      open
      onClose={onClose}
      title={id ? c.name || 'Asiakas' : 'Uusi asiakas'}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Peruuta
          </Button>
          <Button disabled={!c.name.trim()} onClick={() => void save()}>
            Tallenna
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <Field label="Nimi">
              <Input value={c.name} onChange={set('name')} />
            </Field>
          </div>
          <Field label="Puhelin">
            <Input type="tel" value={c.phone} onChange={set('phone')} />
          </Field>
          <Field label="Sähköposti">
            <Input type="email" value={c.email} onChange={set('email')} />
          </Field>
          <Field label="Laskutusosoite">
            <Input value={c.address} onChange={set('address')} />
          </Field>
          <Field label="Kaupunki">
            <Input value={c.city} onChange={set('city')} />
          </Field>
        </div>

        {id && (
          <section>
            <h3 className="mb-1 text-sm font-bold">Kohteet</h3>
            <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200 text-sm">
              {sites.length === 0 && <li className="px-3 py-2 text-slate-500">Ei kohteita</li>}
              {sites.map((s) => (
                <li key={s.id} className="flex items-center justify-between gap-2 px-3 py-2">
                  <span>
                    {s.name && <b>{s.name}: </b>}
                    {place(s.address, s.city)}
                  </span>
                  <IconButton
                    label="Poista kohde"
                    onClick={async () => {
                      const { error } = await supabase.from('sites').delete().eq('id', s.id)
                      if (error) setError('Kohdetta ei voi poistaa, koska siihen liittyy tarjouksia tai töitä.')
                      await load()
                    }}
                  >
                    ✕
                  </IconButton>
                </li>
              ))}
            </ul>
            <div className="mt-2 grid gap-2 sm:grid-cols-[1fr_1fr_110px_auto]">
              <Input placeholder="Nimi (valinnainen)" value={newSite.name} onChange={(e) => setNewSite({ ...newSite, name: e.target.value })} />
              <Input placeholder="Osoite" value={newSite.address} onChange={(e) => setNewSite({ ...newSite, address: e.target.value })} />
              <Input placeholder="Kaupunki" value={newSite.city} onChange={(e) => setNewSite({ ...newSite, city: e.target.value })} />
              <Button variant="secondary" disabled={!newSite.address.trim()} onClick={() => void addSite()}>
                Lisää
              </Button>
            </div>
          </section>
        )}

        <ErrorBox error={error} />
      </div>
    </Modal>
  )
}
