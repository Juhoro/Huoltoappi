import { CheckCircle2, Rocket } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Button, ErrorBox, Field, Input, Notice, Spinner } from '../components/ui'
import { APP_NAME } from '../lib/config'
import { invokeIdempotent } from '../lib/functions'
import { MODULE_LABEL, type Module } from '../lib/perms'
import { supabase } from '../lib/supabase'

type Status = { required: boolean; mode: 'shared' | 'single' }

const slugify = (n: string) =>
  n
    .toLowerCase()
    .replace(/[åä]/g, 'a')
    .replace(/ö/g, 'o')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 40)

/** Ensiasennus tyhjään tietokantaan: yritys, pääkäyttäjä ja moduulit. Sulkeutuu pysyvästi asennuksen jälkeen. */
export function Setup() {
  const [status, setStatus] = useState<Status | null>(null)
  const [f, setF] = useState({ token: '', org_name: '', slug: '', full_name: '', email: '', password: '', installer: false })
  const [modules, setModules] = useState<Module[]>(['quotes', 'service'])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState(false)

  useEffect(() => {
    void invokeIdempotent<Status>('setup', { action: 'status' }).then(({ data }) => setStatus(data ?? { required: false, mode: 'shared' }))
  }, [])

  async function run(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    const { data, error } = await supabase.functions.invoke('setup', { body: { action: 'run', ...f, slug: f.slug || slugify(f.org_name), modules } })
    let msg = (data as { error?: string } | null)?.error ?? null
    if (error) {
      try {
        msg = (await (error as { context?: Response }).context?.json())?.error ?? 'Asennus epäonnistui'
      } catch {
        msg = 'Asennus epäonnistui'
      }
    }
    setBusy(false)
    if (msg) setError(msg)
    else setDone(true)
  }

  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value })
  return (
    <div className="flex min-h-screen items-center justify-center bg-primary p-4">
      <div className="animate-pop-in w-full max-w-lg rounded-3xl bg-white p-6 shadow-2xl">
        <span className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-brand-50 text-brand-700">
          <Rocket size={24} />
        </span>
        <h1 className="text-2xl font-bold">{APP_NAME} – ensiasennus</h1>
        {!status ? (
          <Spinner />
        ) : done ? (
          <div className="mt-4 space-y-3">
            <Notice tone="ok">
              <CheckCircle2 size={16} className="mr-1 inline" /> Asennus valmis. Kirjaudu pääkäyttäjän tunnuksilla ja lisää muut käyttäjät Tiimi-sivulta.
            </Notice>
            <Link to="/kirjaudu" className="block rounded-xl bg-primary px-4 py-3 text-center font-semibold text-white">
              Kirjautumiseen →
            </Link>
          </div>
        ) : !status.required ? (
          <div className="mt-4 space-y-3">
            <p className="text-sm text-slate-600">Asennus on jo tehty. Uusia yrityksiä lisätään ohjelman ylläpidosta tai pääkäyttäjän kautta.</p>
            <Link to="/kirjaudu" className="font-semibold text-brand-700 underline">
              Kirjautumiseen
            </Link>
          </div>
        ) : (
          <form onSubmit={(e) => void run(e)} className="mt-4 space-y-3">
            <p className="text-sm text-slate-600">
              {status.mode === 'single'
                ? 'Oma asennus yhdelle yritykselle. Luo yritys ja sen pääkäyttäjä.'
                : 'Yhteinen palvelu: ensimmäisestä käyttäjästä tulee myös ohjelman ylläpitäjä (yritykset, paketit ja lisenssit).'}
            </p>
            <Field label="Asennusavain" hint="SETUP_TOKEN asennuksen ympäristömuuttujista">
              <Input required type="password" value={f.token} onChange={set('token')} autoComplete="off" />
            </Field>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Yrityksen nimi">
                <Input required value={f.org_name} onChange={set('org_name')} />
              </Field>
              <Field label="Tunnus" hint="Osoitteissa, esim. lomakkeen polku">
                <Input value={f.slug} placeholder={slugify(f.org_name)} onChange={set('slug')} />
              </Field>
            </div>
            <fieldset>
              <legend className="mb-1 text-sm font-medium text-slate-700">Moduulit</legend>
              <div className="flex flex-wrap gap-2">
                {(['quotes', 'service'] as Module[]).map((m) => (
                  <label key={m} className="flex items-center gap-2 rounded-xl border border-slate-200 px-3 py-2 text-sm">
                    <input type="checkbox" className="h-5 w-5 accent-primary" checked={modules.includes(m)} onChange={(e) => setModules(e.target.checked ? [...modules, m] : modules.filter((x) => x !== m))} />
                    {MODULE_LABEL[m]}
                  </label>
                ))}
              </div>
            </fieldset>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Pääkäyttäjän nimi">
                <Input required value={f.full_name} onChange={set('full_name')} />
              </Field>
              <Field label="Sähköposti">
                <Input required type="email" value={f.email} onChange={set('email')} />
              </Field>
            </div>
            <Field label="Salasana" hint="Vähintään 10 merkkiä">
              <Input required type="password" minLength={10} value={f.password} onChange={set('password')} autoComplete="new-password" />
            </Field>
            {modules.includes('service') && (
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" className="h-4 w-4 accent-primary" checked={f.installer} onChange={(e) => setF({ ...f, installer: e.target.checked })} />
                Pääkäyttäjä tekee myös asennustöitä (asentajan rooli)
              </label>
            )}
            <ErrorBox error={error} />
            <Button big type="submit" className="w-full" disabled={busy}>
              {busy ? 'Asennetaan…' : 'Asenna'}
            </Button>
          </form>
        )}
      </div>
    </div>
  )
}
