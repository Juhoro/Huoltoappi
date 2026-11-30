import { Package } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { useOrg } from '../auth/AuthProvider'
import { Button, Card, Empty, ErrorBox, Field, IconButton, Input, Modal, PageHeader, Spinner, Textarea } from '../components/ui'
import { errorMessage, fmtEur, joinDot } from '../lib/format'
import { supabase, type Tables } from '../lib/supabase'
import { useProducts } from './data'
import { ProductSearch } from './ProductSearch'

type Pkg = Tables<'work_packages'> & { work_package_items: Tables<'work_package_items'>[] }

/** Toistuvat työkokonaisuudet (tuotteet + tunnit), jotka lisätään tarjoukseen yhdellä valinnalla. */
export function WorkPackages() {
  const { orgId, org } = useOrg()
  const products = useProducts(orgId)
  const [rows, setRows] = useState<Pkg[] | null>(null)
  const [open, setOpen] = useState<string | null>(null)
  const [newOpen, setNewOpen] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    const { data } = await supabase.from('work_packages').select('*, work_package_items(*)').eq('organization_id', orgId).order('name')
    setRows(((data ?? []) as Pkg[]).map((p) => ({ ...p, work_package_items: [...p.work_package_items].sort((a, b) => a.sort - b.sort) })))
  }, [orgId])
  useEffect(() => {
    void load()
  }, [load])

  async function run(p: PromiseLike<{ error: unknown }>) {
    setError(null)
    const { error } = await p
    if (error) setError(errorMessage(error))
    await load()
    return !error
  }

  if (!rows) return <Spinner />
  const byId = new Map(products.map((p) => [p.id, p]))
  const estimate = (p: Pkg) =>
    p.work_package_items.reduce(
      (s, i) => s + Number(i.qty) * (i.kind === 'labor' ? Number(org.hourly_rate) : i.kind === 'other' ? Number(i.unit_price ?? 0) : Number(byId.get(i.product_id ?? '')?.price ?? 0)),
      0,
    )

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <PageHeader icon={<Package size={22} />} title="Työpaketit" subtitle="Valmiit kokonaisuudet tarjouksiin, esim. pistorasian lisäys" actions={<Button onClick={() => setNewOpen(true)}>+ Uusi työpaketti</Button>} />
      <ErrorBox error={error} />
      {rows.length === 0 && <Empty title="Ei työpaketteja">Kokoa usein toistuvat työt paketeiksi, niin tarjous syntyy muutamalla valinnalla.</Empty>}
      {rows.map((p) => {
        const hours = p.work_package_items.filter((i) => i.kind === 'labor').reduce((s, i) => s + Number(i.qty), 0)
        const isOpen = open === p.id
        return (
          <Card key={p.id} className={p.active ? '' : 'opacity-60'}>
            <button className="flex w-full items-start justify-between gap-3 text-left" onClick={() => setOpen(isOpen ? null : p.id)}>
              <span>
                <span className="block font-bold">{p.name}</span>
                <span className="block text-sm text-slate-500">
                  {joinDot(`${p.work_package_items.length} riviä`, hours > 0 && `${hours.toLocaleString('fi-FI')} h`, `noin ${fmtEur(estimate(p))} + alv`, !p.active && 'ei käytössä')}
                </span>
              </span>
              <span className="text-slate-400">{isOpen ? '▲' : '▼'}</span>
            </button>
            {isOpen && (
              <div className="mt-3 space-y-3 border-t border-slate-100 pt-3">
                <Field label="Kuvaus">
                  <Textarea rows={2} defaultValue={p.description} onBlur={(e) => e.target.value !== p.description && void run(supabase.from('work_packages').update({ description: e.target.value }).eq('id', p.id))} />
                </Field>
                <div className="divide-y divide-slate-100 text-sm">
                  {p.work_package_items.map((i) => (
                    <div key={i.id} className="flex items-center gap-2 py-1.5">
                      <span className="min-w-0 flex-1">{i.description}</span>
                      <input
                        className="w-16 rounded-lg border border-slate-200 px-2 py-1 text-right"
                        inputMode="decimal"
                        aria-label="Määrä"
                        defaultValue={String(i.qty).replace('.', ',')}
                        onBlur={(e) => {
                          const n = Number(e.target.value.replace(',', '.'))
                          if (n > 0 && n !== Number(i.qty)) void run(supabase.from('work_package_items').update({ qty: n }).eq('id', i.id))
                        }}
                      />
                      <span className="w-8 text-slate-500">{i.unit}</span>
                      <IconButton label="Poista rivi" onClick={() => void run(supabase.from('work_package_items').delete().eq('id', i.id))}>
                        ✕
                      </IconButton>
                    </div>
                  ))}
                </div>
                <div className="flex flex-col gap-2 sm:flex-row">
                  <div className="flex-1">
                    <ProductSearch
                      onPick={(pr) =>
                        void run(
                          supabase.from('work_package_items').insert({
                            organization_id: orgId,
                            package_id: p.id,
                            kind: 'product',
                            product_id: pr.id,
                            description: pr.name,
                            unit: pr.unit,
                            qty: 1,
                            sort: (p.work_package_items.at(-1)?.sort ?? 0) + 1,
                          }),
                        )
                      }
                    />
                  </div>
                  <Button
                    variant="secondary"
                    onClick={() =>
                      void run(
                        supabase.from('work_package_items').insert({
                          organization_id: orgId,
                          package_id: p.id,
                          kind: 'labor',
                          description: 'Asennustyö',
                          unit: 'h',
                          qty: 1,
                          sort: (p.work_package_items.at(-1)?.sort ?? 0) + 1,
                        }),
                      )
                    }
                  >
                    + Työtunnit
                  </Button>
                </div>
                <div className="flex justify-end">
                  <Button variant="ghost" onClick={() => void run(supabase.from('work_packages').update({ active: !p.active }).eq('id', p.id))}>
                    {p.active ? 'Poista käytöstä' : 'Ota käyttöön'}
                  </Button>
                </div>
              </div>
            )}
          </Card>
        )
      })}
      <NewPackageModal
        open={newOpen}
        onClose={() => setNewOpen(false)}
        onCreate={async (name, description) => {
          const { data, error } = await supabase.from('work_packages').insert({ organization_id: orgId, name, description }).select('id').single()
          if (error) return setError(errorMessage(error))
          setNewOpen(false)
          await load()
          setOpen(data.id)
        }}
      />
    </div>
  )
}

function NewPackageModal({ open, onClose, onCreate }: { open: boolean; onClose: () => void; onCreate: (name: string, description: string) => void }) {
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Uusi työpaketti"
      description="Lisää tuotteet ja tunnit luonnin jälkeen."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Peruuta
          </Button>
          <Button disabled={!name.trim()} onClick={() => onCreate(name.trim(), description)}>
            Luo paketti
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <Field label="Nimi">
          <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Esim. Valaisinpisteen lisäys" />
        </Field>
        <Field label="Kuvaus">
          <Textarea rows={2} value={description} onChange={(e) => setDescription(e.target.value)} />
        </Field>
      </div>
    </Modal>
  )
}

