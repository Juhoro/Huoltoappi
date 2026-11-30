import { AlertTriangle, Check, Copy, Globe, Inbox, Lock, Mail, Plus, Send, Zap } from 'lucide-react'
import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { PlanBadge } from '../components/FeatureGate'
import { Avatar, Badge, Button, Empty, ErrorBox, Field, Input, ListCard, Modal, Notice, Spinner } from '../components/ui'
import { errorMessage, fmtDateTime, joinDot } from '../lib/format'
import { NO_FEATURES, type Features } from '../lib/perms'
import { supabase, type Tables } from '../lib/supabase'

type Channel = Tables<'request_channels'>
type Kind = 'webhook' | 'netlify' | 'email'
type Secrets = { url?: string; secret?: string; address?: string }

const KIND: Record<Kind, { label: string; icon: ReactNode; text: string; feature?: 'channels_netlify' | 'channels_email' }> = {
  webhook: { label: 'Verkkosivun lomake', icon: <Globe size={18} />, text: 'Mikä tahansa sivusto, WordPress, Zapier tai oma koodi lähettää pyynnöt osoitteeseen.' },
  netlify: { label: 'Netlify Forms', icon: <Zap size={18} />, text: 'Netlify-sivuston lomakkeen pyynnöt suoraan, allekirjoitus tarkistetaan.', feature: 'channels_netlify' },
  email: { label: 'Sähköposti', icon: <Mail size={18} />, text: 'Oma vastaanotto-osoite: tarjouspyynnöt ohjataan sinne yrityksen postista säännöllä.', feature: 'channels_email' },
}
const TARGETS: { value: string; label: string }[] = [
  { value: '', label: 'Lisätieto' },
  { value: 'contact_name', label: 'Nimi' },
  { value: 'phone', label: 'Puhelin' },
  { value: 'email', label: 'Sähköposti' },
  { value: 'address', label: 'Osoite' },
  { value: 'city', label: 'Kaupunki' },
  { value: 'description', label: 'Kuvaus' },
  { value: 'urgent', label: 'Kiireellinen' },
]

async function call<T>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke('channel-admin', { body })
  if (error) {
    let msg = errorMessage(error)
    try {
      msg = (await (error as { context?: Response }).context?.json())?.error ?? msg
    } catch {
      /* ohitetaan */
    }
    throw new Error(msg)
  }
  return data as T
}

function CopyField({ label, value, hint }: { label: string; value: string; hint?: ReactNode }) {
  const [ok, setOk] = useState(false)
  return (
    <Field label={label} hint={hint}>
      <div className="flex gap-2">
        <Input readOnly value={value} onFocus={(e) => e.target.select()} className="font-mono text-sm" />
        <Button
          variant="secondary"
          onClick={() => {
            void navigator.clipboard?.writeText(value)
            setOk(true)
            setTimeout(() => setOk(false), 1500)
          }}
          aria-label={`Kopioi ${label}`}
        >
          {ok ? <Check size={16} /> : <Copy size={16} />}
        </Button>
      </div>
    </Field>
  )
}

function Steps({ items }: { items: ReactNode[] }) {
  return (
    <ol className="space-y-2 text-sm text-slate-700">
      {items.map((s, i) => (
        <li key={i} className="flex gap-3">
          <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-slate-100 text-xs font-bold">{i + 1}</span>
          <span>{s}</span>
        </li>
      ))}
    </ol>
  )
}

/** Ohjeet ja kertaalleen näytettävät tunnukset kanavan tyypin mukaan. */
function Instructions({ kind, s, slug }: { kind: Kind; s: Secrets; slug: string }) {
  if (kind === 'email')
    return (
      <div className="space-y-3">
        <CopyField label="Vastaanotto-osoite" value={s.address ?? ''} />
        <Steps
          items={[
            <>Tee yrityksen sähköpostiin sääntö, joka <b>uudelleenohjaa</b> tarjouspyynnöt tähän osoitteeseen (Outlook: Säännöt → Uudelleenohjaa; Gmail: Edelleenlähetys + suodatin).</>,
            <>Gmail lähettää ensin vahvistusviestin – se näkyy sovelluksen Pyynnöt-listassa, josta saat vahvistuskoodin.</>,
            <>Uudelleenohjaus säilyttää asiakkaan osoitteen lähettäjänä. Tavallinen edelleenlähetys toimii myös: alkuperäinen lähettäjä poimitaan viestistä.</>,
          ]}
        />
      </div>
    )
  return (
    <div className="space-y-3">
      {s.url && <CopyField label={kind === 'netlify' ? 'URL to notify' : 'Vastaanotto-osoite (URL)'} value={s.url} hint="Sisältää avaimen: näytetään vain nyt. Uuden saat Luo uusi avain -toiminnolla." />}
      {s.secret && <CopyField label="JWS secret token" value={s.secret} />}
      {kind === 'netlify' ? (
        <Steps
          items={[
            <>Netlify → sivusto → <b>Site configuration → Forms → Form notifications</b>.</>,
            <>
              <b>Add notification → Outgoing webhook</b>, tapahtuma <i>New form submission</i> ja haluttu lomake.
            </>,
            <>Liitä yllä oleva URL kohtaan <i>URL to notify</i> ja salaisuus kohtaan <i>JWS secret token</i>. Tallenna.</>,
            <>Lähetä lomake sivulta – pyyntö ilmestyy Pyynnöt-listaan. Lomakkeen kentät tunnistetaan nimistä automaattisesti.</>,
          ]}
        />
      ) : (
        <>
          <Steps
            items={[
              <>Lähetä lomakkeen tiedot POST-pyyntönä yllä olevaan osoitteeseen (JSON tai lomakemuoto).</>,
              <>Kentät tunnistetaan nimistä (nimi/name, puhelin/phone, sähköposti/email, osoite, kaupunki, viesti/message). Muut kentät tallentuvat lisätietoina.</>,
              <>Valinnainen <code>id</code>-kenttä estää saman lähetyksen tallentumisen kahdesti.</>,
            ]}
          />
          {s.url && (
            <pre className="overflow-x-auto rounded-xl bg-slate-900 p-3 text-xs text-slate-100">{`fetch('${s.url}', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ nimi, puhelin, sahkoposti, osoite, viesti }),
})`}</pre>
          )}
          <p className="text-xs text-slate-500">
            Jos sivulla ei ole omaa lomaketta, voit upottaa valmiin lomakkeen: <code className="break-all">{`<iframe src="${location.origin}/pyynto/${slug}" style="width:100%;height:760px;border:0"></iframe>`}</code>
          </p>
        </>
      )}
    </div>
  )
}

/** Yrityksen pyyntökanavat. Käytetään Asetuksissa ja ohjelman ylläpidossa. */
export function ChannelsPanel({ orgId, slug }: { orgId: string; slug: string }) {
  const [channels, setChannels] = useState<Channel[] | null>(null)
  const [features, setFeatures] = useState<Features>(NO_FEATURES)
  const [error, setError] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)
  const [reveal, setReveal] = useState<{ kind: Kind; secrets: Secrets; name: string } | null>(null)
  const [open, setOpen] = useState<Channel | null>(null)

  const load = useCallback(async () => {
    const [c, f] = await Promise.all([
      supabase.from('request_channels').select('*').eq('organization_id', orgId).order('created_at'),
      supabase.rpc('my_features', { p_org: orgId }),
    ])
    setChannels(c.data ?? [])
    if (f.data) setFeatures({ ...NO_FEATURES, ...(f.data as Partial<Features>) })
  }, [orgId])
  useEffect(() => {
    void load()
  }, [load])

  if (!channels) return <Spinner />
  const enabled = channels.filter((c) => c.enabled)
  const limit = features.channel_limit
  const activeIds = new Set(
    enabled
      .filter((c) => (c.kind === 'netlify' ? features.channels_netlify : c.kind === 'email' ? features.channels_email : true))
      .slice(0, limit ?? undefined)
      .map((c) => c.id),
  )

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-slate-600">
          Pyynnöt tulevat suoraan Pyynnöt-listaan. Käytössä {enabled.length} / {limit == null ? '∞' : limit} kanavaa.
        </p>
        <Button onClick={() => setAdding(true)}>
          <Plus size={16} /> Lisää kanava
        </Button>
      </div>
      <ErrorBox error={error} />
      {channels.length === 0 ? (
        <Empty title="Ei kanavia" icon={<Inbox size={22} />}>
          Lisää kanava, niin verkkosivun lomakkeen tai sähköpostin tarjouspyynnöt tulevat suoraan sovellukseen.
        </Empty>
      ) : (
        <div className="stagger grid grid-cols-1 gap-2">
          {channels.map((c) => {
            const active = activeIds.has(c.id)
            return (
              <ListCard
                key={c.id}
                onClick={() => setOpen(c)}
                accent={c.last_error ? 'bg-rose-500' : active ? 'bg-emerald-500' : 'bg-slate-300'}
                leading={<Avatar tone={active ? 'brand' : 'slate'} icon={KIND[c.kind as Kind].icon} />}
                title={c.name}
                meta={joinDot(KIND[c.kind as Kind].label, `${c.received_count} pyyntöä`, c.last_received_at && `viimeksi ${fmtDateTime(c.last_received_at)}`)}
                trailing={
                  !c.enabled ? (
                    <Badge className="bg-slate-100 text-slate-600">Pois käytöstä</Badge>
                  ) : active ? (
                    <Badge className="bg-emerald-100 text-emerald-800">Käytössä</Badge>
                  ) : (
                    <Badge className="bg-amber-100 text-amber-800">Pysähtynyt – paketti</Badge>
                  )
                }
              >
                {c.last_error && (
                  <span className="mt-1 flex items-center gap-1 text-xs text-rose-700">
                    <AlertTriangle size={12} /> {c.last_error}
                  </span>
                )}
              </ListCard>
            )
          })}
        </div>
      )}

      {adding && (
        <AddChannelModal
          features={features}
          onClose={() => setAdding(false)}
          onCreate={async (kind, name) => {
            try {
              const r = await call<Secrets & { channel: Channel }>({ action: 'create', orgId, kind, name })
              setAdding(false)
              setReveal({ kind, secrets: r, name: r.channel.name })
              await load()
            } catch (e) {
              setError(errorMessage(e))
              setAdding(false)
            }
          }}
        />
      )}
      {reveal && (
        <Modal open onClose={() => setReveal(null)} title={`Kanava luotu: ${reveal.name}`} description="Kopioi tiedot nyt – avaimet näytetään vain kerran." footer={<Button onClick={() => setReveal(null)}>Valmis</Button>}>
          <Instructions kind={reveal.kind} s={reveal.secrets} slug={slug} />
        </Modal>
      )}
      {open && (
        <ChannelModal
          channel={open}
          slug={slug}
          onClose={() => setOpen(null)}
          onChanged={async () => {
            await load()
          }}
        />
      )}
    </div>
  )
}

function AddChannelModal({ features, onClose, onCreate }: { features: Features; onClose: () => void; onCreate: (kind: Kind, name: string) => void }) {
  const [kind, setKind] = useState<Kind>('webhook')
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const allowed = (k: Kind) => !KIND[k].feature || features[KIND[k].feature!]
  return (
    <Modal
      open
      onClose={onClose}
      title="Lisää pyyntökanava"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Peruuta
          </Button>
          <Button
            disabled={busy || !allowed(kind)}
            onClick={() => {
              setBusy(true)
              onCreate(kind, name)
            }}
          >
            {busy ? 'Luodaan…' : 'Luo kanava'}
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        {(Object.keys(KIND) as Kind[]).map((k) => (
          <label key={k} className={`flex gap-3 rounded-xl border px-3 py-2.5 transition ${kind === k ? 'border-primary bg-brand-50' : 'border-slate-200'} ${allowed(k) ? 'cursor-pointer' : 'opacity-60'}`}>
            <input type="radio" className="mt-1 accent-primary" checked={kind === k} onChange={() => setKind(k)} />
            <span className="mt-0.5 text-slate-600">{KIND[k].icon}</span>
            <span className="min-w-0 flex-1">
              <span className="flex flex-wrap items-center gap-2 font-semibold">
                {KIND[k].label} {!allowed(k) && <PlanBadge feature={KIND[k].feature!} />}
              </span>
              <span className="block text-xs text-slate-500">{KIND[k].text}</span>
            </span>
          </label>
        ))}
        {!allowed(kind) && (
          <Notice tone="warn">
            <Lock size={14} className="mr-1 inline" /> Tämä kanava kuuluu Pro-pakettiin. Pääkäyttäjä voi pyytää päivitystä asetuksista.
          </Notice>
        )}
        <Field label="Nimi" hint="Esim. sivuston osoite tai lomakkeen nimi">
          <Input value={name} onChange={(e) => setName(e.target.value)} placeholder={KIND[kind].label} />
        </Field>
      </div>
    </Modal>
  )
}

function ChannelModal({ channel: c, slug, onClose, onChanged }: { channel: Channel; slug: string; onClose: () => void; onChanged: () => Promise<void> }) {
  const [map, setMap] = useState<Record<string, string>>((c.field_map ?? {}) as Record<string, string>)
  const [name, setName] = useState(c.name)
  const [error, setError] = useState<string | null>(null)
  const [ok, setOk] = useState<string | null>(null)
  const [secrets, setSecrets] = useState<Secrets | null>(c.kind === 'email' ? null : null)
  const [busy, setBusy] = useState(false)

  async function run(body: Record<string, unknown>, success?: string) {
    setBusy(true)
    setError(null)
    setOk(null)
    try {
      const r = await call<Secrets>({ id: c.id, ...body })
      if (success) setOk(success)
      await onChanged()
      return r
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={c.name}
      description={KIND[c.kind as Kind].label}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Sulje
          </Button>
          <Button disabled={busy} onClick={() => void run({ action: 'update', name, field_map: map }, 'Tallennettu.')}>
            Tallenna
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Field label="Nimi">
          <Input value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        {c.kind === 'email' && (
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" className="h-4 w-4 accent-primary" defaultChecked={c.parse_with_ai} onChange={(e) => void run({ action: 'update', parse_with_ai: e.target.checked })} />
            Poimi nimi, puhelin ja osoite viestistä tekoälyllä (jos käytössä)
          </label>
        )}
        {c.last_fields.length > 0 && (
          <div>
            <p className="mb-1 text-sm font-semibold">Lomakkeen kentät</p>
            <p className="mb-2 text-xs text-slate-500">Viimeisimmän pyynnön kentät. Valitse, mihin kukin tallennetaan (tyhjä = tunnistetaan automaattisesti tai lisätietona).</p>
            <div className="space-y-1.5">
              {c.last_fields.map((f) => (
                <div key={f} className="flex items-center gap-2 text-sm">
                  <span className="min-w-0 flex-1 truncate font-mono text-xs">{f}</span>
                  <select aria-label={`Kenttä ${f}`} className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-sm" value={map[f] ?? ''} onChange={(e) => setMap({ ...map, [f]: e.target.value })}>
                    {TARGETS.map((t) => (
                      <option key={t.value} value={t.value}>
                        {t.label}
                      </option>
                    ))}
                  </select>
                </div>
              ))}
            </div>
          </div>
        )}
        {secrets && <Instructions kind={c.kind as Kind} s={secrets} slug={slug} />}
        <div className="flex flex-wrap gap-2 border-t border-slate-100 pt-3">
          <Button variant="secondary" disabled={busy} onClick={() => void run({ action: 'test' }, 'Testipyyntö lisätty Pyynnöt-listaan.')}>
            <Send size={16} /> Lähetä testipyyntö
          </Button>
          <Button
            variant="secondary"
            disabled={busy}
            onClick={async () => {
              if (!confirm(c.kind === 'email' ? 'Luodaanko uusi osoite? Vanha osoite lakkaa toimimasta.' : 'Luodaanko uusi avain? Vanha osoite lakkaa toimimasta, ja se pitää vaihtaa sivustolle.')) return
              const r = await run({ action: 'rotate' })
              if (r) setSecrets(r)
            }}
          >
            {c.kind === 'email' ? 'Uusi osoite' : 'Luo uusi avain'}
          </Button>
          <Button variant="ghost" disabled={busy} onClick={() => void run({ action: 'update', enabled: !c.enabled }, c.enabled ? 'Kanava poistettu käytöstä.' : 'Kanava otettu käyttöön.')}>
            {c.enabled ? 'Poista käytöstä' : 'Ota käyttöön'}
          </Button>
          <Button
            variant="ghost"
            className="text-rose-700 hover:bg-rose-50"
            disabled={busy}
            onClick={async () => {
              if (!confirm('Poistetaanko kanava? Jo saapuneet pyynnöt säilyvät.')) return
              await run({ action: 'delete' })
              onClose()
            }}
          >
            Poista
          </Button>
        </div>
        {ok && <Notice tone="ok">{ok}</Notice>}
        <ErrorBox error={error} />
      </div>
    </Modal>
  )
}
