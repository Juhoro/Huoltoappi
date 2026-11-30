import { UsersRound } from 'lucide-react'
import { AvatarEditor, PersonAvatar } from '../components/PersonAvatar'
import { useState } from 'react'
import { useAuth, useOrg } from '../auth/AuthProvider'
import { Badge, Button, Card, ErrorBox, Field, Input, Modal, Notice, PageHeader } from '../components/ui'
import { errorMessage } from '../lib/format'
import { MODULE_LABEL, ROLE_HINT, ROLE_LABEL, ROLE_MODULE, type Module, type Role } from '../lib/perms'
import { supabase } from '../lib/supabase'
import { useMembers, type Member } from './data'

const ALL_ROLES: Role[] = ['admin', 'dispatcher', 'sales', 'installer']
const EMPTY = { full_name: '', email: '', phone: '', password: '', roles: ['installer'] as Role[] }

/** Roolien valinta. Rooli, jonka moduulia yritys ei ole ostanut, näkyy harmaana. */
function RoleChecklist({ value, onChange, modules }: { value: Role[]; onChange: (r: Role[]) => void; modules: Record<Module, boolean> }) {
  return (
    <fieldset className="space-y-2">
      <legend className="mb-1 text-sm font-medium text-slate-700">Roolit (voi valita useita)</legend>
      {ALL_ROLES.map((r) => {
        const needs = ROLE_MODULE[r]
        const available = !needs || modules[needs]
        const checked = value.includes(r)
        return (
          <label
            key={r}
            className={`flex items-start gap-3 rounded-xl border px-3 py-2.5 ${checked ? 'border-primary bg-brand-50' : 'border-slate-200'} ${available ? 'cursor-pointer' : 'cursor-not-allowed opacity-50'}`}
          >
            <input
              type="checkbox"
              className="mt-0.5 h-5 w-5 accent-primary"
              checked={checked}
              disabled={!available}
              onChange={(e) => onChange(e.target.checked ? [...value, r] : value.filter((x) => x !== r))}
            />
            <span>
              <span className="block font-semibold">{ROLE_LABEL[r]}</span>
              <span className="block text-xs text-slate-500">
                {available ? ROLE_HINT[r] : `Vaatii ${MODULE_LABEL[needs!]}-moduulin, jota yrityksellä ei ole`}
              </span>
            </span>
          </label>
        )
      })}
    </fieldset>
  )
}

function RoleBadges({ roles }: { roles: string[] }) {
  return (
    <span className="flex flex-wrap gap-1">
      {roles.map((r) => (
        <Badge key={r} className={r === 'admin' ? 'bg-primary text-white' : 'bg-slate-100 text-slate-700'}>
          {ROLE_LABEL[r as Role] ?? r}
        </Badge>
      ))}
    </span>
  )
}

export function Team() {
  const { orgId, userId, perms } = useOrg()
  const { members, reload } = useMembers(orgId)
  const { reload: reloadProfile } = useAuth()
  const [f, setF] = useState(EMPTY)
  const [error, setError] = useState<string | null>(null)
  const [ok, setOk] = useState<string | null>(null)
  const [addOpen, setAddOpen] = useState(false)
  const [editing, setEditing] = useState<Member | null>(null)

  async function invite(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    setOk(null)
    if (f.roles.length === 0) {
      setError('Valitse vähintään yksi rooli.')
      return false
    }
    const { data, error } = await supabase.functions.invoke('invite-member', { body: { ...f, orgId } })
    if (error || data?.error) {
      let msg = data?.error ?? errorMessage(error)
      try {
        const j = await (error as { context?: Response })?.context?.json()
        if (j?.error) msg = j.error
      } catch {
        /* ohitetaan */
      }
      setError(msg)
      return false
    }
    setOk(`${f.full_name} lisätty. Kirjautuminen: ${f.email} ja antamasi salasana.`)
    setF(EMPTY)
    await reload()
    return true
  }

  async function update(uid: string, patch: { roles?: string[]; active?: boolean }) {
    setError(null)
    const { error } = await supabase.from('organization_members').update(patch).eq('organization_id', orgId).eq('user_id', uid)
    if (error) setError(errorMessage(error))
    await reload()
    return !error
  }

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <PageHeader
        icon={<UsersRound size={22} />}
        title="Tiimi"
        subtitle={`${members.filter((m) => m.active).length} käyttäjää`}
        actions={
          <Button
            onClick={() => {
              setError(null)
              setAddOpen(true)
            }}
          >
            + Lisää käyttäjä
          </Button>
        }
      />
      {!addOpen && !editing && <ErrorBox error={error} />}
      {ok && <Notice tone="ok">{ok}</Notice>}
      <Card className="p-0">
        <ul className="divide-y divide-slate-100">
          {members.map((m) => (
            <li key={m.user_id} className={`flex flex-wrap items-center justify-between gap-x-3 gap-y-2 px-4 py-3 ${m.active ? '' : 'opacity-60'}`}>
              <span className="flex min-w-0 items-start gap-2.5">
                <PersonAvatar name={m.full_name} image={m.avatar} color={m.color} size={44} />
                <span className="min-w-0 space-y-1">
                  <span className="block font-semibold">
                    {m.full_name} {m.user_id === userId && <span className="font-normal text-slate-500">(sinä)</span>}{' '}
                    {!m.active && <Badge className="bg-slate-200 text-slate-600">Ei käytössä</Badge>}
                  </span>
                  <RoleBadges roles={m.roles} />
                  {m.phone && <span className="block text-sm text-slate-500">{m.phone}</span>}
                </span>
              </span>
              {m.user_id === userId ? (
                <Button
                  variant="secondary"
                  onClick={() => {
                    setError(null)
                    setEditing(m)
                  }}
                >
                  Vaihda kuva
                </Button>
              ) : (
                <span className="flex items-center gap-1">
                  {m.active && (
                    <Button
                      variant="secondary"
                      onClick={() => {
                        setError(null)
                        setEditing(m)
                      }}
                    >
                      Muokkaa
                    </Button>
                  )}
                  <Button
                    variant="ghost"
                    className={`whitespace-nowrap ${m.active ? 'text-rose-700 hover:bg-rose-50' : ''}`}
                    onClick={() => (m.active ? confirm(`Poistetaanko ${m.full_name} käytöstä? Hän ei voi enää kirjautua.`) : true) && void update(m.user_id, { active: !m.active })}
                  >
                    {m.active ? 'Poista käytöstä' : 'Palauta'}
                  </Button>
                </span>
              )}
            </li>
          ))}
        </ul>
      </Card>

      <Modal
        open={addOpen}
        onClose={() => setAddOpen(false)}
        title="Lisää käyttäjä"
        description="Käyttäjä kirjautuu sähköpostilla ja antamallasi alkusalasanalla."
        footer={
          <>
            <Button variant="secondary" onClick={() => setAddOpen(false)}>
              Peruuta
            </Button>
            <Button type="submit" form="invite-form">
              Lisää käyttäjä
            </Button>
          </>
        }
      >
        <form
          id="invite-form"
          onSubmit={async (e) => {
            if (await invite(e)) setAddOpen(false)
          }}
          className="grid gap-3 sm:grid-cols-2"
        >
          <Field label="Nimi">
            <Input required value={f.full_name} onChange={(e) => setF({ ...f, full_name: e.target.value })} />
          </Field>
          <Field label="Puhelin">
            <Input type="tel" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} />
          </Field>
          <Field label="Sähköposti">
            <Input required type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} />
          </Field>
          <Field label="Alkusalasana" hint="Vähintään 8 merkkiä">
            <Input required minLength={8} value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} />
          </Field>
          <div className="sm:col-span-2">
            <RoleChecklist value={f.roles} onChange={(roles) => setF({ ...f, roles })} modules={perms.modules} />
          </div>
          <div className="sm:col-span-2">
            <ErrorBox error={error} />
          </div>
        </form>
      </Modal>

      {editing && (
        <RolesModal
          member={members.find((m) => m.user_id === editing.user_id) ?? editing}
          self={editing.user_id === userId}
          onPhoto={async () => {
            await reload()
            if (editing.user_id === userId) await reloadProfile()
          }}
          modules={perms.modules}
          error={error}
          onClose={() => setEditing(null)}
          onSave={async (roles) => {
            if (roles.length === 0) return setError('Valitse vähintään yksi rooli.')
            if (await update(editing.user_id, { roles })) setEditing(null)
          }}
        />
      )}
    </div>
  )
}

function RolesModal({
  member,
  self,
  onPhoto,
  modules,
  error,
  onClose,
  onSave,
}: {
  member: Member
  self: boolean
  onPhoto: () => Promise<void>
  modules: Record<Module, boolean>
  error: string | null
  onClose: () => void
  onSave: (roles: Role[]) => void
}) {
  const [roles, setRoles] = useState<Role[]>(member.roles as Role[])
  return (
    <Modal
      open
      onClose={onClose}
      title={member.full_name}
      description={self ? 'Oma profiilikuvasi.' : 'Profiilikuva ja roolit. Henkilöllä voi olla useita rooleja.'}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Peruuta
          </Button>
          {!self && (
            <Button onClick={() => onSave(roles)} disabled={roles.length === 0}>
              Tallenna
            </Button>
          )}
        </>
      }
    >
      <div className="mb-4">
        <AvatarEditor userId={member.user_id} name={member.full_name} image={member.avatar} color={member.color} onSaved={onPhoto} />
      </div>
      {!self && <RoleChecklist value={roles} onChange={setRoles} modules={modules} />}
      <div className="mt-3">
        <ErrorBox error={error} />
      </div>
    </Modal>
  )
}
