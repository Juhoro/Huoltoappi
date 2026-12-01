import { useCallback, useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useOrg } from '../auth/AuthProvider'
import { Badge, Button, Card, CardHeader, ErrorBox, Field, Input, Notice, Spinner } from '../components/ui'
import { errorMessage, fmtDateTime } from '../lib/format'
import { invokeIdempotent } from '../lib/functions'
import { supabase } from '../lib/supabase'

type Conn = {
  provider: 'microsoft' | 'google' | 'smtp'
  sender_email: string
  smtp_host: string | null
  smtp_port: number | null
  smtp_secure: boolean
  smtp_username: string | null
  bcc_self: boolean
  status: 'active' | 'needs_reauth' | 'error' | 'disconnected'
  connected_at: string
  last_success_at: string | null
  last_test_at: string | null
  last_error: string | null
  dns_check: { domain: string; spf?: boolean; dmarc?: boolean; dkim?: string | null; error?: string } | null
}

const PROVIDER_LABEL = { microsoft: 'Microsoft 365 / Outlook', google: 'Gmail / Google Workspace', smtp: 'Oma palvelin (SMTP)' }
const STATUS: Record<Conn['status'], { label: string; cls: string }> = {
  active: { label: 'Toiminnassa', cls: 'bg-emerald-100 text-emerald-800' },
  needs_reauth: { label: 'Yhdistä uudelleen', cls: 'bg-amber-100 text-amber-800' },
  error: { label: 'Virhe', cls: 'bg-rose-100 text-rose-800' },
  disconnected: { label: 'Ei yhteyttä', cls: 'bg-slate-100 text-slate-600' },
}

async function call<T>(body: Record<string, unknown>): Promise<T> {
  // Testiviestiä ei toisteta automaattisesti; muut toiminnot ovat idempotentteja.
  const { data, error } = body.action === 'test' ? await supabase.functions.invoke('mail-connect', { body }) : await invokeIdempotent<{ error?: string }>('mail-connect', body)
  if (error || data?.error) {
    let msg = data?.error ?? errorMessage(error)
    try {
      const j = await (error as { context?: Response })?.context?.json()
      if (j?.error) msg = j.error
    } catch {
      /* ohitetaan */
    }
    throw new Error(msg)
  }
  return data as T
}

/** Asetukset → Sähköposti. Yhteys kuuluu yritykselle: kuka tahansa pääkäyttäjä voi testata, vaihtaa tai irrottaa sen. */
export function MailSettings() {
  const { orgId, org } = useOrg()
  const [params, setParams] = useSearchParams()
  const [state, setState] = useState<{ connection: Conn | null; oauth: { microsoft: boolean; google: boolean } } | null>(null)
  const [mode, setMode] = useState<'view' | 'smtp'>('view')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(params.get('virhe'))
  const [ok, setOk] = useState<string | null>(params.get('yhdistetty') ? 'Sähköposti yhdistetty.' : null)

  const load = useCallback(async () => {
    try {
      setState(await call({ action: 'status', orgId }))
    } catch (e) {
      setError(errorMessage(e))
    }
  }, [orgId])
  useEffect(() => {
    void load()
    if (params.get('virhe') || params.get('yhdistetty')) setParams({ osio: 'sahkoposti' }, { replace: true })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [load])

  async function act(body: Record<string, unknown>, success?: string) {
    setBusy(true)
    setError(null)
    setOk(null)
    try {
      const r = await call<{ ok?: boolean; error?: string; url?: string }>({ orgId, ...body })
      if (r.url) {
        location.href = r.url
        return
      }
      if (r.ok === false) setError(r.error ?? 'Epäonnistui')
      else if (success) setOk(success)
      await load()
      return true
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setBusy(false)
    }
  }

  if (!state) return <Spinner />
  const c = state.connection && state.connection.status !== 'disconnected' ? state.connection : null
  const dns = c?.dns_check

  return (
    <div className="space-y-4">
      {ok && <Notice tone="ok">{ok}</Notice>}
      <ErrorBox error={error} />

      {c && mode === 'view' && (
        <Card className="space-y-3">
          <CardHeader title="Lähetysyhteys" actions={<Badge className={STATUS[c.status].cls}>{STATUS[c.status].label}</Badge>} />
          <dl className="grid gap-x-4 gap-y-1 text-sm sm:grid-cols-[auto_1fr]">
            <dt className="text-slate-500">Viestit lähtevät</dt>
            <dd className="font-semibold">
              {org.mail_from_name || org.name} &lt;{c.sender_email}&gt;
            </dd>
            <dt className="text-slate-500">Vastaukset</dt>
            <dd>{org.mail_reply_to || c.sender_email}</dd>
            <dt className="text-slate-500">Palvelu</dt>
            <dd>
              {PROVIDER_LABEL[c.provider]}
              {c.provider === 'smtp' && ` · ${c.smtp_host}:${c.smtp_port}`}
            </dd>
            <dt className="text-slate-500">Viimeisin onnistunut</dt>
            <dd>{c.last_success_at ? fmtDateTime(c.last_success_at) : 'Ei vielä'}</dd>
          </dl>
          {c.status !== 'active' && c.last_error && <Notice tone="warn">{c.last_error}</Notice>}
          {dns && !dns.error && (!dns.spf || !dns.dmarc || !dns.dkim) && (
            <Notice tone="warn">
              Verkkotunnuksen <b>{dns.domain}</b> asetuksista puuttuu {[!dns.spf && 'SPF', !dns.dkim && 'DKIM', !dns.dmarc && 'DMARC'].filter(Boolean).join(', ')}. Viestit voivat päätyä
              roskapostiin – pyydä sähköpostin ylläpitäjää tarkistamaan asetukset.
            </Notice>
          )}
          {dns && !dns.error && dns.spf && dns.dmarc && dns.dkim && <p className="text-xs text-emerald-700">SPF, DKIM ja DMARC ovat kunnossa ({dns.domain}).</p>}
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" className="h-4 w-4 accent-primary" checked={c.bcc_self} onChange={(e) => void act({ action: 'bcc', bcc_self: e.target.checked })} />
            Lähetä kopio omaan postilaatikkoon (suositus SMTP:llä, jos Lähetetyt-kansio ei päivity)
          </label>
          <div className="flex flex-col-reverse gap-2 border-t border-slate-100 pt-3 sm:flex-row sm:justify-end">
            <Button variant="ghost" className="text-rose-700 hover:bg-rose-50" disabled={busy} onClick={() => confirm('Irrotetaanko sähköpostiyhteys? Tarjouksia voi silti ladata ja lähettää omasta sähköpostiohjelmasta.') && void act({ action: 'disconnect' }, 'Yhteys irrotettu.')}>
              Irrota
            </Button>
            {c.provider === 'smtp' ? (
              <Button variant="secondary" onClick={() => setMode('smtp')}>
                Muokkaa
              </Button>
            ) : (
              <Button variant="secondary" disabled={busy} onClick={() => void act({ action: 'oauth_start', provider: c.provider })}>
                Yhdistä uudelleen
              </Button>
            )}
            <Button disabled={busy} onClick={() => void act({ action: 'test' }, `Testiviesti lähetetty osoitteeseen ${c.sender_email}.`)}>
              {busy ? 'Lähetetään…' : 'Lähetä testiviesti'}
            </Button>
          </div>
        </Card>
      )}

      {!c && mode === 'view' && (
        <Card className="space-y-3">
          <CardHeader title="Yhdistä yrityksen sähköposti" sub="Tarjoukset ja raportit lähtevät yrityksen omasta osoitteesta, ja vastaukset tulevat omaan postiin." />
          <div className="grid gap-2 sm:grid-cols-3">
            <ProviderButton title="Microsoft 365" sub="Outlook, Exchange" disabled={!state.oauth.microsoft || busy} onClick={() => void act({ action: 'oauth_start', provider: 'microsoft' })} />
            <ProviderButton title="Google" sub="Gmail, Workspace" disabled={!state.oauth.google || busy} onClick={() => void act({ action: 'oauth_start', provider: 'google' })} />
            <ProviderButton title="Muu palvelu" sub="SMTP-tunnuksilla" onClick={() => setMode('smtp')} />
          </div>
          {(!state.oauth.microsoft || !state.oauth.google) && (
            <p className="text-xs text-slate-500">Microsoft- ja Google-yhdistäminen otetaan käyttöön, kun ohjelman toimittaja on rekisteröinyt sovelluksen. SMTP toimii jo nyt.</p>
          )}
          <Notice>
            Suositus: käytä yhteistä osoitetta, esim. <b>tarjoukset@{org.email?.split('@')[1] ?? 'yritys.fi'}</b>, jotta lähetys ei riipu yhdestä työntekijästä.
            <br />
            Ilman yhteyttäkin tarjouksen voi aina ladata PDF:nä tai avata omassa sähköpostiohjelmassa.
          </Notice>
        </Card>
      )}

      {mode === 'smtp' && (
        <SmtpForm
          initial={c?.provider === 'smtp' ? c : null}
          busy={busy}
          onCancel={() => setMode('view')}
          onSave={async (f) => {
            if (await act({ action: 'smtp', ...f }, 'Tallennettu. Lähetä testiviesti varmistaaksesi, että tunnukset toimivat.')) setMode('view')
          }}
        />
      )}
    </div>
  )
}

function ProviderButton({ title, sub, onClick, disabled }: { title: string; sub: string; onClick: () => void; disabled?: boolean }) {
  return (
    <button disabled={disabled} onClick={onClick} className="rounded-xl border border-slate-300 bg-white px-4 py-3 text-left hover:border-slate-500 disabled:cursor-not-allowed disabled:opacity-50">
      <span className="block font-semibold">{title}</span>
      <span className="block text-xs text-slate-500">{sub}</span>
    </button>
  )
}

function SmtpForm({ initial, busy, onCancel, onSave }: { initial: Conn | null; busy: boolean; onCancel: () => void; onSave: (f: Record<string, unknown>) => void }) {
  const [f, setF] = useState({
    sender_email: initial?.sender_email ?? '',
    host: initial?.smtp_host ?? '',
    port: String(initial?.smtp_port ?? 465),
    secure: initial?.smtp_secure ?? true,
    username: initial?.smtp_username ?? '',
    password: '',
  })
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value })
  return (
    <Card className="space-y-3">
      <CardHeader title="SMTP-palvelin" sub="Lähtevän postin tiedot saat sähköpostipalvelusi ohjeista (esim. Zoner, Louhi, Webhotelli)." />
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Lähettäjän osoite">
          <Input type="email" value={f.sender_email} onChange={set('sender_email')} placeholder="tarjoukset@yritys.fi" />
        </Field>
        <Field label="Käyttäjätunnus" hint="Yleensä sama kuin osoite">
          <Input value={f.username} onChange={set('username')} autoComplete="off" />
        </Field>
        <Field label="Palvelin">
          <Input value={f.host} onChange={set('host')} placeholder="smtp.yritys.fi" />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Portti">
            <Input inputMode="numeric" value={f.port} onChange={set('port')} />
          </Field>
          <label className="mt-7 flex items-center gap-2 text-sm">
            <input type="checkbox" className="h-4 w-4 accent-primary" checked={f.secure} onChange={(e) => setF({ ...f, secure: e.target.checked, port: e.target.checked ? '465' : '587' })} />
            SSL/TLS
          </label>
        </div>
        <div className="sm:col-span-2">
          <Field label="Salasana" hint={initial ? 'Jätä tyhjäksi, jos salasana ei muutu. Tallennettua salasanaa ei näytetä koskaan.' : 'Suositus: erillinen sovellussalasana. Tallennetaan salattuna.'}>
            <Input type="password" value={f.password} onChange={set('password')} autoComplete="new-password" />
          </Field>
        </div>
      </div>
      <div className="flex flex-col-reverse gap-2 border-t border-slate-100 pt-3 sm:flex-row sm:justify-end">
        <Button variant="secondary" onClick={onCancel}>
          Peruuta
        </Button>
        <Button disabled={busy || !f.sender_email || !f.host} onClick={() => onSave({ ...f, port: Number(f.port) })}>
          Tallenna
        </Button>
      </div>
    </Card>
  )
}
