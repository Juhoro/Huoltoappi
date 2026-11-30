import { ShieldCheck } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { useAuth } from '../auth/AuthProvider'
import { Badge, Button, Card, ErrorBox, Field, Input, Modal, Notice, PageHeader, Spinner } from '../components/ui'
import { errorMessage, fmtDate } from '../lib/format'
import { MODULE_LABEL, type Module } from '../lib/perms'
import { Segmented } from '../components/Segmented'
import { supabase, type Tables } from '../lib/supabase'
import { ChannelsPanel } from '../admin/Channels'
import { OrgPlanSection, PlansPanel, UpgradeRequestsPanel, type Override, type Plan, type UpgradeRequest } from './PlatformPlans'

type Org = Tables<'organizations'> & {
  module_entitlements: Tables<'module_entitlements'>[]
  organization_members: { user_id: string; active: boolean }[]
}
const MODULES: Module[] = ['quotes', 'service']
const today = () => new Date().toISOString().slice(0, 10)
const isActive = (e?: Tables<'module_entitlements'>) => !!e && e.valid_from <= today() && (!e.valid_until || e.valid_until >= today())

async function fnError(error: unknown, data: { error?: string } | null) {
  let msg = data?.error ?? errorMessage(error)
  try {
    const j = await (error as { context?: Response })?.context?.json()
    if (j?.error) msg = j.error
  } catch {
    /* ohitetaan */
  }
  return msg
}

/** Ohjelman toimittajan ylläpito: asiakasyritykset ja niiden moduulilisenssit. */
export function Platform() {
  const { signOut, profile } = useAuth()
  const [orgs, setOrgs] = useState<Org[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [newOpen, setNewOpen] = useState(false)
  const [adminFor, setAdminFor] = useState<Org | null>(null)
  const [channelsFor, setChannelsFor] = useState<Org | null>(null)
  const [tab, setTab] = useState<'orgs' | 'plans' | 'requests'>('orgs')
  const [plans, setPlans] = useState<Plan[]>([])
  const [overrides, setOverrides] = useState<Override[]>([])
  const [requests, setRequests] = useState<UpgradeRequest[]>([])

  const load = useCallback(async () => {
    const [o, p, f, r] = await Promise.all([
      supabase.from('organizations').select('*, module_entitlements(*), organization_members(user_id, active)').order('name'),
      supabase.from('plans').select('*').order('sort'),
      supabase.from('feature_overrides').select('*'),
      supabase.from('upgrade_requests').select('*').order('created_at', { ascending: false }),
    ])
    if (o.error) setError(errorMessage(o.error))
    setOrgs((o.data ?? []) as Org[])
    setPlans(p.data ?? [])
    setOverrides(f.data ?? [])
    setRequests(r.data ?? [])
  }, [])
  useEffect(() => {
    void load()
  }, [load])

  async function setModule(org: Org, m: Module, enabled: boolean, validUntil?: string | null) {
    setError(null)
    const { error } = await supabase.rpc('set_entitlement', { p_org: org.id, p_module: m, p_enabled: enabled, p_valid_until: validUntil || undefined })
    if (error) setError(errorMessage(error))
    await load()
  }

  if (!orgs) return <Spinner />
  return (
    <div className="mx-auto max-w-4xl p-4 lg:p-8">
      <PageHeader
        icon={<ShieldCheck size={22} />}
        title="Ylläpito"
        subtitle={`Asiakasyritykset ja lisenssit · ${profile?.full_name ?? ''}`}
        actions={
          <>
            <Button variant="ghost" onClick={() => void signOut()}>
              Kirjaudu ulos
            </Button>
            <Button onClick={() => setNewOpen(true)}>+ Uusi yritys</Button>
          </>
        }
      />
      <Notice>Moduuli otetaan käyttöön tai suljetaan heti. Suljettua moduulia ei voi käyttää edes suoralla rajapintakutsulla.</Notice>
      <ErrorBox error={error} />
      <div className="mt-4">
        <Segmented
          label="Ylläpidon osiot"
          value={tab}
          onChange={setTab}
          items={[
            { key: 'orgs', label: 'Yritykset' },
            { key: 'plans', label: 'Paketit' },
            { key: 'requests', label: 'Päivityspyynnöt', count: requests.filter((r) => r.status === 'open').length || undefined },
          ]}
        />
      </div>
      {tab === 'plans' && (
        <div className="mt-4">
          <PlansPanel plans={plans} onChanged={() => void load()} />
        </div>
      )}
      {tab === 'requests' && (
        <div className="mt-4">
          <UpgradeRequestsPanel requests={requests} orgName={(id) => orgs.find((o) => o.id === id)?.name ?? '?'} onChanged={() => void load()} />
        </div>
      )}
      {tab === 'orgs' && (
      <div className="mt-4 space-y-3">
        {orgs.map((o) => (
          <Card key={o.id}>
            <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
              <div>
                <p className="text-lg font-bold">{o.name}</p>
                <p className="text-sm text-slate-500">
                  {o.slug} · {o.organization_members.filter((m) => m.active).length} käyttäjää
                </p>
              </div>
              <span className="flex gap-2">
                <Button variant="secondary" onClick={() => setChannelsFor(o)}>
                  Pyyntökanavat
                </Button>
                <Button variant="secondary" onClick={() => setAdminFor(o)}>
                  + Pääkäyttäjä
                </Button>
              </span>
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              {MODULES.map((m) => {
                const e = o.module_entitlements.find((x) => x.module === m)
                const on = isActive(e)
                return (
                  <div key={m} className={`rounded-xl border p-3 ${on ? 'border-emerald-200 bg-emerald-50' : 'border-slate-200'}`}>
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold">{MODULE_LABEL[m]}</span>
                      <Badge className={on ? 'bg-emerald-600 text-white' : 'bg-slate-200 text-slate-600'}>{on ? 'Käytössä' : e ? 'Päättynyt' : 'Ei käytössä'}</Badge>
                    </div>
                    <div className="mt-2 flex flex-wrap items-end gap-2">
                      {e && (
                        <label className="text-xs text-slate-600">
                          Voimassa asti
                          <input
                            type="date"
                            className="mt-0.5 block rounded-lg border border-slate-300 bg-white px-2 py-1 text-sm"
                            defaultValue={e.valid_until ?? ''}
                            min={e.valid_from}
                            onBlur={(ev) => ev.target.value !== (e.valid_until ?? '') && void setModule(o, m, true, ev.target.value || null)}
                          />
                        </label>
                      )}
                      <Button
                        variant={on ? 'ghost' : 'success'}
                        className={`ml-auto ${on ? 'text-rose-700 hover:bg-rose-50' : ''}`}
                        onClick={() =>
                          on
                            ? confirm(`Suljetaanko ${MODULE_LABEL[m]} yritykseltä ${o.name}? Käyttäjät menettävät pääsyn heti.`) && void setModule(o, m, false)
                            : void setModule(o, m, true, null)
                        }
                      >
                        {on ? 'Sulje moduuli' : e ? 'Jatka toistaiseksi' : 'Ota käyttöön'}
                      </Button>
                    </div>
                    {e && <p className="mt-1 text-xs text-slate-500">Alkaen {fmtDate(e.valid_from)}{e.valid_until ? ` · päättyy ${fmtDate(e.valid_until)}` : ''}</p>}
                  </div>
                )
              })}
            </div>
            <OrgPlanSection orgId={o.id} planKey={o.plan_key} plans={plans} overrides={overrides.filter((x) => x.organization_id === o.id)} onChanged={() => void load()} />
          </Card>
        ))}
      </div>
      )}
      {channelsFor && (
        <Modal open onClose={() => setChannelsFor(null)} title={`Pyyntökanavat: ${channelsFor.name}`} description="Kytke yrityksen verkkosivujen lomakkeet ja sähköposti suoraan sovellukseen.">
          <ChannelsPanel orgId={channelsFor.id} slug={channelsFor.slug} />
        </Modal>
      )}
      <NewOrgModal
        open={newOpen}
        onClose={() => setNewOpen(false)}
        onCreated={async () => {
          setNewOpen(false)
          await load()
        }}
      />
      {adminFor && (
        <AdminModal
          org={adminFor}
          onClose={() => setAdminFor(null)}
          onDone={async () => {
            setAdminFor(null)
            await load()
          }}
        />
      )}
    </div>
  )
}

function NewOrgModal({ open, onClose, onCreated }: { open: boolean; onClose: () => void; onCreated: () => void }) {
  const [name, setName] = useState('')
  const [slug, setSlug] = useState('')
  const [modules, setModules] = useState<Module[]>(['quotes', 'service'])
  const [error, setError] = useState<string | null>(null)
  const autoSlug = (n: string) =>
    n
      .toLowerCase()
      .replace(/[åä]/g, 'a')
      .replace(/ö/g, 'o')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 40)
  async function create() {
    setError(null)
    const { error } = await supabase.rpc('create_organization', { p_name: name, p_slug: slug || autoSlug(name), p_modules: modules })
    if (error) return setError(error.code === '23505' ? 'Tunnus on jo käytössä.' : errorMessage(error))
    setName('')
    setSlug('')
    onCreated()
  }
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Uusi asiakasyritys"
      description="Lisää yrityksen pääkäyttäjä luonnin jälkeen."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Peruuta
          </Button>
          <Button disabled={!name.trim()} onClick={() => void create()}>
            Luo yritys
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <Field label="Yrityksen nimi">
          <Input value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        <Field label="Tunnus" hint="Julkisen lomakkeen osoite: /pyynto/tunnus">
          <Input value={slug} placeholder={autoSlug(name)} onChange={(e) => setSlug(e.target.value)} />
        </Field>
        <fieldset>
          <legend className="mb-1 text-sm font-medium text-slate-700">Ostetut moduulit</legend>
          <div className="flex flex-wrap gap-3">
            {MODULES.map((m) => (
              <label key={m} className="flex items-center gap-2 rounded-xl border border-slate-200 px-3 py-2">
                <input type="checkbox" className="h-5 w-5 accent-primary" checked={modules.includes(m)} onChange={(e) => setModules(e.target.checked ? [...modules, m] : modules.filter((x) => x !== m))} />
                {MODULE_LABEL[m]}
              </label>
            ))}
          </div>
        </fieldset>
        <ErrorBox error={error} />
      </div>
    </Modal>
  )
}

function AdminModal({ org, onClose, onDone }: { org: Org; onClose: () => void; onDone: () => void }) {
  const [f, setF] = useState({ full_name: '', email: '', password: '' })
  const [error, setError] = useState<string | null>(null)
  async function invite() {
    setError(null)
    const { data, error } = await supabase.functions.invoke('invite-member', { body: { ...f, orgId: org.id, roles: ['admin'] } })
    if (error || data?.error) return setError(await fnError(error, data))
    onDone()
  }
  return (
    <Modal
      open
      onClose={onClose}
      title={`Pääkäyttäjä: ${org.name}`}
      description="Pääkäyttäjä lisää muut käyttäjät ja heidän roolinsa itse."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Peruuta
          </Button>
          <Button disabled={!f.full_name || !f.email || f.password.length < 8} onClick={() => void invite()}>
            Lisää
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <Field label="Nimi">
          <Input value={f.full_name} onChange={(e) => setF({ ...f, full_name: e.target.value })} />
        </Field>
        <Field label="Sähköposti">
          <Input type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} />
        </Field>
        <Field label="Alkusalasana" hint="Vähintään 8 merkkiä">
          <Input value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} />
        </Field>
        <ErrorBox error={error} />
      </div>
    </Modal>
  )
}
