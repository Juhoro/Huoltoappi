import { useEffect, useState } from 'react'
import { Navigate, useNavigate } from 'react-router-dom'
import { useAuth } from '../auth/AuthProvider'
import { Button, ErrorBox, Field, Input } from '../components/ui'
import { fetchPublicBranding, type PublicBranding } from '../lib/branding'
import { APP_NAME, APP_TAGLINE } from '../lib/config'
import { invokeIdempotent } from '../lib/functions'
import { supabase, supabaseConfigured } from '../lib/supabase'
import { applyFont } from '../lib/fonts'
import { applyFavicon, applyTheme } from '../lib/theme'

// Demotunnukset kehitysympäristössä: ryhmitelty yrityksittäin, roolit näkyvissä.
const DEMO = import.meta.env.DEV
  ? [
      {
        group: 'Demo Sähkö & LVI Oy · molemmat moduulit',
        users: [
          { name: 'Jussi Johtaja', email: 'johtaja@demo.fi', roles: ['Pääkäyttäjä'] },
          { name: 'Maija Myyjä', email: 'myyja@demo.fi', roles: ['Myyjä'] },
          { name: 'Sanna Putkonen', email: 'sanna@demo.fi', roles: ['Asentaja', 'Myyjä'] },
          { name: 'Mikko Virtanen', email: 'mikko@demo.fi', roles: ['Asentaja'] },
        ],
      },
      {
        group: 'Muut demoyritykset',
        users: [
          { name: 'Tarjous Oy', email: 'tarjous@demo.fi', roles: ['Vain Tarjouslaskenta'] },
          { name: 'Huolto Oy', email: 'huolto@demo.fi', roles: ['Vain Huoltoputki'] },
          { name: 'Ohjelman ylläpito', email: 'yllapito@demo.fi', roles: ['Lisenssit'] },
        ],
      },
    ]
  : []

export function Login() {
  const { session, loading } = useAuth()
  const navigate = useNavigate()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [brand, setBrand] = useState<PublicBranding | null>(null)

  // Tyhjä asennus -> ensiasennukseen.
  useEffect(() => {
    void invokeIdempotent<{ required: boolean }>('setup', { action: 'status' }).then(({ data }) => {
      if (data?.required) navigate('/asennus', { replace: true })
    })
  }, [navigate])

  // Yrityksen oma osoite (alidomain tai oma domain) -> sen logo ja väri jo kirjautumissivulla.
  useEffect(() => {
    void fetchPublicBranding().then((b) => {
      setBrand(b)
      if (b) {
        applyTheme(b.brand_color)
        applyFont(b.font)
        applyFavicon(b.icon_url)
        document.title = b.name
      }
    })
  }, [])

  if (session && !loading) return <Navigate to="/" replace />

  async function login(e: string, p: string) {
    setBusy(true)
    setError(null)
    const { error } = await supabase.auth.signInWithPassword({ email: e, password: p })
    setBusy(false)
    if (error) setError(error.message === 'Invalid login credentials' ? 'Väärä sähköposti tai salasana' : error.message)
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-primary bg-[radial-gradient(ellipse_at_top,color-mix(in_oklab,var(--brand)_45%,transparent),transparent_60%)] p-4">
      <div className="animate-pop-in w-full max-w-sm rounded-3xl bg-white p-6 shadow-2xl">
        {brand ? (
          <>
            {brand.logo_url ? <img src={brand.logo_url} alt={brand.name} className="mb-3 max-h-16 max-w-[220px] object-contain" /> : null}
            <h1 className="text-2xl font-bold">{brand.name}</h1>
            <p className="mb-5 text-sm text-slate-500">Kirjaudu sisään</p>
          </>
        ) : (
          <>
            <p className="text-3xl">⚡</p>
            <h1 className="text-2xl font-bold">{APP_NAME}</h1>
            <p className="mb-5 text-sm text-slate-500">{APP_TAGLINE}</p>
          </>
        )}
        {!supabaseConfigured && <ErrorBox error="Supabase-yhteyttä ei ole määritetty (.env.local: VITE_SUPABASE_URL ja VITE_SUPABASE_ANON_KEY)." />}
        <form
          className="space-y-3"
          onSubmit={(ev) => {
            ev.preventDefault()
            void login(email, password)
          }}
        >
          <Field label="Sähköposti">
            <Input type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required />
          </Field>
          <Field label="Salasana">
            <Input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
          </Field>
          <ErrorBox error={error} />
          <Button big type="submit" className="w-full" disabled={busy}>
            {busy ? 'Kirjaudutaan…' : 'Kirjaudu'}
          </Button>
        </form>
        {DEMO.length > 0 && (
          <div className="mt-5 space-y-4 border-t border-slate-100 pt-4">
            <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">Demo · kirjaudu yhdellä klikkauksella</p>
            {DEMO.map((g) => (
              <div key={g.group}>
                <p className="mb-1.5 text-xs font-medium text-slate-500">{g.group}</p>
                <div className="grid gap-1.5">
                  {g.users.map((d) => (
                    <button
                      key={d.email}
                      disabled={busy}
                      onClick={() => void login(d.email, 'huolto123')}
                      className="group flex items-center justify-between gap-3 rounded-xl border border-slate-200 px-3 py-2 text-left transition hover:-translate-y-0.5 hover:border-slate-300 hover:shadow-sm active:translate-y-0 disabled:opacity-50"
                    >
                      <span className="truncate text-sm font-semibold">{d.name}</span>
                      <span className="flex shrink-0 gap-1">
                        {d.roles.map((r) => (
                          <span key={r} className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600 group-hover:bg-slate-200">
                            {r}
                          </span>
                        ))}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
