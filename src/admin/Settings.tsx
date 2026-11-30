import { Settings as SettingsIcon } from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useAuth, useOrg } from '../auth/AuthProvider'
import { Badge, Button, Card, CardHeader, ErrorBox, Field, Input, Notice, PageHeader, Select, Textarea } from '../components/ui'
import { brandUrl } from '../lib/branding'
import { invokeIdempotent } from '../lib/functions'
import { errorMessage, fmtDate } from '../lib/format'
import { MODULE_LABEL, type Module } from '../lib/perms'
import { supabase, type Tables } from '../lib/supabase'
import { applyFont, FONT_SCALES, FONTS, fontStack, loadFont, toFont } from '../lib/fonts'
import { Segmented } from '../components/Segmented'
import { accessibleBrand, applyTheme, contrast } from '../lib/theme'
import { FeatureGate } from '../components/FeatureGate'
import { ChannelsPanel } from './Channels'
import { MailSettings } from './MailSettings'
import { WordTemplates } from './WordTemplates'

const CATS = ['sähkö', 'lvi', 'muu'] as const
const num = (v: string) => Number(v.replace(',', '.'))
const TABS = [
  { key: 'yritys', label: 'Yritys' },
  { key: 'ilme', label: 'Ilme' },
  { key: 'pohja', label: 'Tarjouspohja' },
  { key: 'sahkoposti', label: 'Sähköposti' },
  { key: 'kanavat', label: 'Pyyntökanavat' },
  { key: 'hinnoittelu', label: 'Hinnoittelu' },
  { key: 'lisenssi', label: 'Lisenssi' },
  { key: 'osoite', label: 'Oma osoite' },
] as const
type Org = Tables<'organizations'>

/** Tallennus yhteen paikkaan: päivittää organisaation ja lataa sen uudelleen (teema päivittyy). */
function useSaveOrg() {
  const { org } = useOrg()
  const { reload } = useAuth()
  const [state, setState] = useState<{ saving: boolean; error: string | null; ok: boolean }>({ saving: false, error: null, ok: false })
  async function save(patch: Partial<Org>) {
    setState({ saving: true, error: null, ok: false })
    const { error } = await supabase.from('organizations').update(patch).eq('id', org.id)
    setState({ saving: false, error: error ? errorMessage(error) : null, ok: !error })
    if (!error) await reload()
    return !error
  }
  return { ...state, save }
}

function SaveBar({ s, onSave }: { s: ReturnType<typeof useSaveOrg>; onSave: () => void }) {
  return (
    <div className="flex flex-col gap-2 border-t border-slate-100 pt-3 sm:flex-row sm:items-center sm:justify-end">
      <div className="sm:mr-auto">
        <ErrorBox error={s.error} />
        {s.ok && <p className="text-sm font-semibold text-emerald-700">✓ Tallennettu</p>}
      </div>
      <Button disabled={s.saving} onClick={onSave}>
        {s.saving ? 'Tallennetaan…' : 'Tallenna'}
      </Button>
    </div>
  )
}

/** Pääkäyttäjän asetukset välilehdittäin. */
export function Settings() {
  const { org } = useOrg()
  const [params, setParams] = useSearchParams()
  const tab = (TABS.find((t) => t.key === params.get('osio')) ?? TABS[0]).key

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <PageHeader icon={<SettingsIcon size={22} />} title="Asetukset" subtitle={org.name} />
      <Segmented label="Asetusten osiot" items={TABS} value={tab} onChange={(k) => setParams({ osio: k }, { replace: true })} />
      {tab === 'yritys' && <CompanyTab />}
      {tab === 'ilme' && (
        <FeatureGate feature="branding">
          <BrandTab />
        </FeatureGate>
      )}
      {tab === 'pohja' && (
        <div className="space-y-4">
          <WordTemplates />
          <TemplateTab />
        </div>
      )}
      {tab === 'sahkoposti' && (
        <FeatureGate feature="own_mail">
          <MailSettings />
        </FeatureGate>
      )}
      {tab === 'kanavat' && <ChannelsPanel orgId={org.id} slug={org.slug} />}
      {tab === 'hinnoittelu' && <PricingTab />}
      {tab === 'lisenssi' && <LicenseTab />}
      {tab === 'osoite' && (
        <FeatureGate feature="own_domain">
          <DomainTab />
        </FeatureGate>
      )}
    </div>
  )
}

function useForm<K extends keyof Org>(org: Org, keys: K[]) {
  const [f, setF] = useState(() => Object.fromEntries(keys.map((k) => [k, org[k] == null ? '' : String(org[k])])) as Record<K, string>)
  const set = (k: K) => (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: e.target.value }))
  const patch = () => Object.fromEntries(keys.map((k) => [k, f[k].trim() === '' ? null : f[k].trim()])) as Partial<Org>
  return { f, set, patch }
}

function CompanyTab() {
  const { org } = useOrg()
  const s = useSaveOrg()
  const { f, set, patch } = useForm(org, ['business_id', 'street', 'postal_code', 'postal_city', 'phone', 'email', 'website', 'iban', 'bic'])
  const ytunnusOk = !f.business_id || /^\d{7}-\d$/.test(f.business_id)
  return (
    <Card className="space-y-3">
      <CardHeader title="Yrityksen tiedot" sub="Näkyvät tarjousten ja raporttien ylä- ja alatunnisteessa." />
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Y-tunnus" hint={ytunnusOk ? 'Muoto 1234567-8' : <span className="text-rose-700">Tarkista muoto: 1234567-8</span>}>
          <Input value={f.business_id} onChange={set('business_id')} placeholder="1234567-8" />
        </Field>
        <Field label="Puhelin">
          <Input type="tel" value={f.phone} onChange={set('phone')} />
        </Field>
        <div className="sm:col-span-2">
          <Field label="Katuosoite">
            <Input value={f.street} onChange={set('street')} />
          </Field>
        </div>
        <Field label="Postinumero">
          <Input inputMode="numeric" value={f.postal_code} onChange={set('postal_code')} />
        </Field>
        <Field label="Postitoimipaikka">
          <Input value={f.postal_city} onChange={set('postal_city')} />
        </Field>
        <Field label="Sähköposti">
          <Input type="email" value={f.email} onChange={set('email')} />
        </Field>
        <Field label="Verkkosivu">
          <Input value={f.website} onChange={set('website')} placeholder="yritys.fi" />
        </Field>
        <Field label="IBAN">
          <Input value={f.iban} onChange={set('iban')} placeholder="FI00 0000 0000 0000 00" />
        </Field>
        <Field label="BIC">
          <Input value={f.bic} onChange={set('bic')} />
        </Field>
      </div>
      <SaveBar s={s} onSave={() => ytunnusOk && void s.save(patch())} />
    </Card>
  )
}

function ImageUpload({ kind, label, hint, path }: { kind: 'logo' | 'icon'; label: string; hint: string; path: string | null }) {
  const { orgId } = useOrg()
  const { reload } = useAuth()
  const ref = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  async function send(form: FormData) {
    setBusy(true)
    setError(null)
    form.set('orgId', orgId)
    form.set('kind', kind)
    const { data, error } = await invokeIdempotent<{ error?: string }>('branding-upload', form)
    let msg = data?.error ?? (error ? errorMessage(error) : null)
    try {
      const j = await (error as { context?: Response })?.context?.json()
      if (j?.error) msg = j.error
    } catch {
      /* ohitetaan */
    }
    setBusy(false)
    if (msg) setError(msg)
    else await reload()
    if (ref.current) ref.current.value = ''
  }
  const url = brandUrl(path)
  return (
    <div className="space-y-2">
      <p className="text-sm font-medium text-slate-700">{label}</p>
      <div className="flex flex-wrap items-center gap-3">
        <div className={`flex items-center justify-center rounded-xl border border-dashed border-slate-300 bg-white ${kind === 'logo' ? 'h-20 w-48' : 'h-20 w-20'}`}>
          {url ? <img src={url} alt={label} className="max-h-16 max-w-[176px] object-contain" /> : <span className="text-xs text-slate-400">Ei kuvaa</span>}
        </div>
        <div className="flex flex-col gap-1">
          <input
            ref={ref}
            type="file"
            accept={kind === 'icon' ? 'image/png' : 'image/png,image/jpeg,image/webp'}
            className="hidden"
            aria-label={label}
            onChange={(e) => {
              const file = e.target.files?.[0]
              if (!file) return
              const form = new FormData()
              form.set('file', file)
              void send(form)
            }}
          />
          <Button variant="secondary" disabled={busy} onClick={() => ref.current?.click()}>
            {busy ? 'Ladataan…' : url ? 'Vaihda kuva' : 'Valitse kuva'}
          </Button>
          {url && (
            <button
              className="text-left text-xs font-semibold text-rose-700"
              onClick={() => {
                const form = new FormData()
                form.set('remove', '1')
                void send(form)
              }}
            >
              Poista
            </button>
          )}
        </div>
      </div>
      <p className="text-xs text-slate-500">{hint}</p>
      <ErrorBox error={error} />
    </div>
  )
}

function BrandTab() {
  const { org } = useOrg()
  const s = useSaveOrg()
  const [color, setColor] = useState(org.brand_color)
  const valid = /^#[0-9a-fA-F]{6}$/.test(color)
  const acc = accessibleBrand(valid ? color : org.brand_color)
  const [font, setFont] = useState(toFont(org.font))
  const [scale, setScale] = useState(Number(org.font_scale))
  const savedFont = useRef({ font: org.font, scale: Number(org.font_scale) })
  useEffect(() => {
    savedFont.current = { font: org.font, scale: Number(org.font_scale) }
  }, [org.font, org.font_scale])
  useEffect(() => applyFont(font, scale), [font, scale])
  useEffect(() => {
    for (const f of FONTS) void loadFont(f.key) // fonttien nimet näytetään omalla fontillaan
  }, [])
  // Väri näkyy koko sovelluksessa heti valitessa; tallentamaton valinta perutaan sivulta poistuttaessa.
  const saved = useRef(org.brand_color)
  useEffect(() => {
    saved.current = org.brand_color
  }, [org.brand_color])
  useEffect(() => {
    if (valid) applyTheme(color)
  }, [color, valid])
  useEffect(
    () => () => {
      // Uloskirjautuminen on jo palauttanut oletusteeman: ei aseteta väriä takaisin.
      if ('branded' in document.documentElement.dataset) {
        applyTheme(saved.current)
        applyFont(savedFont.current.font, savedFont.current.scale)
      }
    },
    [],
  )
  return (
    <Card className="space-y-5">
      <CardHeader title="Ilme" sub="Logo, sovellusikoni, väri ja fontti näkyvät sovelluksessa, tarjouksissa, raporteissa ja asiakkaan tarjoussivulla. Muutos näkyy heti kokeiltavaksi ja jää voimaan, kun tallennat." />
      <ImageUpload kind="logo" label="Logo" path={org.logo_path} hint="PNG, JPEG tai WebP, enintään 1 Mt ja 2000 px. Läpinäkyvä tausta näyttää parhaalta." />
      <ImageUpload kind="icon" label="Sovellusikoni" path={org.icon_path} hint="Neliön muotoinen PNG, vähintään 192×192 px ja enintään 512 kt." />
      <div className="space-y-2">
        <p className="text-sm font-medium text-slate-700">Pääväri</p>
        <div className="flex flex-wrap items-center gap-2">
          <input type="color" aria-label="Pääväri" value={valid ? color : '#000000'} onChange={(e) => setColor(e.target.value)} className="h-11 w-14 cursor-pointer rounded-lg border border-slate-300 bg-white p-1" />
          <Input value={color} onChange={(e) => setColor(e.target.value)} className="max-w-[140px] font-mono" aria-label="Värikoodi" />
          <span className="text-xs text-slate-500">Kontrasti valkoista vasten {valid ? contrast(color, '#ffffff').toLocaleString('fi-FI') : '–'}:1</span>
        </div>
        {valid && acc.adjusted && (
          <Notice tone="warn">
            Väri on liian vaalea luettavaksi valkoisella pohjalla. Linkeissä ja napeissa käytetään tummennettua sävyä{' '}
            <span className="inline-block h-3 w-3 rounded-sm align-middle" style={{ background: acc.color }} /> <span className="font-mono">{acc.color}</span>.
          </Notice>
        )}
        <div className="flex flex-wrap items-center gap-3 rounded-xl bg-slate-50 p-3 text-sm">
          <span className="text-slate-500">Esikatselu:</span>
          <span className="rounded-xl px-3.5 py-2 font-semibold text-white" style={{ background: acc.color }}>
            Hyväksy tarjous
          </span>
          <span className="font-semibold underline" style={{ color: acc.color }}>
            Näytä tarjous →
          </span>
        </div>
      </div>
      <div className="space-y-3 border-t border-slate-100 pt-4">
        <div>
          <p className="text-sm font-medium text-slate-700">Fontti</p>
          <p className="text-xs text-slate-500">Käytetään sovelluksessa, asiakkaan tarjoussivulla sekä valmiissa tarjous- ja raportti-PDF:issä.</p>
        </div>
        <div role="radiogroup" aria-label="Fontti" className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {FONTS.map((f) => (
            <button
              key={f.key}
              type="button"
              role="radio"
              aria-checked={font === f.key}
              onClick={() => setFont(f.key)}
              style={{ fontFamily: fontStack(f.key) }}
              className={`rounded-xl border px-3 py-2.5 text-left transition ${font === f.key ? 'border-primary bg-brand-50 ring-1 ring-primary' : 'border-slate-200 bg-white hover:border-slate-400'}`}
            >
              <span className="block text-lg font-bold leading-tight">{f.name}</span>
              <span className="block text-xs text-slate-500">{f.text}</span>
            </button>
          ))}
        </div>
        <p className="text-sm font-medium text-slate-700">Tekstin koko sovelluksessa</p>
        <div role="radiogroup" aria-label="Tekstin koko" className="flex flex-wrap gap-2">
          {FONT_SCALES.map((x) => (
            <button
              key={x.value}
              type="button"
              role="radio"
              aria-checked={scale === x.value}
              onClick={() => setScale(x.value)}
              className={`rounded-xl border px-3.5 py-2 text-sm font-semibold transition ${scale === x.value ? 'border-primary bg-primary text-white' : 'border-slate-200 bg-white hover:border-slate-400'}`}
            >
              {x.label}
            </button>
          ))}
        </div>
      </div>
      <SaveBar
        s={s}
        onSave={() =>
          valid &&
          void s.save({ brand_color: color.toLowerCase(), font, font_scale: scale }).then((ok) => {
            if (!ok) return
            saved.current = color.toLowerCase()
            savedFont.current = { font, scale }
            applyTheme(color)
          })
        }
      />
    </Card>
  )
}

function TemplateTab() {
  const { org } = useOrg()
  const s = useSaveOrg()
  const { f, set, patch } = useForm(org, ['quote_terms', 'quote_validity_days', 'quote_signer_name', 'quote_signer_title', 'report_footer', 'mail_from_name', 'mail_reply_to', 'mail_default_delivery'])
  return (
    <Card className="space-y-3">
      <CardHeader title="Tarjous- ja raporttipohja" sub="Vakiotekstit, jotka täytetään jokaiseen tarjoukseen ja raporttiin." />
      <Field label="Tarjouksen ehdot">
        <Textarea rows={4} value={f.quote_terms} onChange={set('quote_terms')} />
      </Field>
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Voimassa (päivää)">
          <Input inputMode="numeric" value={f.quote_validity_days} onChange={set('quote_validity_days')} />
        </Field>
        <Field label="Allekirjoittaja">
          <Input value={f.quote_signer_name} onChange={set('quote_signer_name')} />
        </Field>
        <Field label="Titteli">
          <Input value={f.quote_signer_title} onChange={set('quote_signer_title')} />
        </Field>
      </div>
      <Field label="Huoltoraportin alateksti">
        <Textarea rows={2} value={f.report_footer} onChange={set('report_footer')} />
      </Field>
      <h3 className="pt-2 text-sm font-bold">Lähettäjä</h3>
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Lähettäjän nimi" hint="Esim. Sähkö Oy">
          <Input value={f.mail_from_name} onChange={set('mail_from_name')} placeholder={org.name} />
        </Field>
        <Field label="Vastaukset osoitteeseen" hint="Reply-To">
          <Input type="email" value={f.mail_reply_to} onChange={set('mail_reply_to')} placeholder={org.email ?? ''} />
        </Field>
        <Field label="Oletustoimitustapa">
          <Select value={f.mail_default_delivery} onChange={set('mail_default_delivery')}>
            <option value="both">PDF ja linkki</option>
            <option value="pdf">Vain PDF-liite</option>
            <option value="link">Vain linkki</option>
          </Select>
        </Field>
      </div>
      <SaveBar
        s={s}
        onSave={() => {
          const p = patch()
          void s.save({ ...p, quote_validity_days: Number(f.quote_validity_days) || 30, mail_default_delivery: f.mail_default_delivery || 'both', quote_terms: f.quote_terms })
        }}
      />
    </Card>
  )
}

function PricingTab() {
  const { org } = useOrg()
  const s = useSaveOrg()
  const markup = (org.markup_pct ?? {}) as Record<string, number>
  const [f, setF] = useState({
    hourly_rate: String(org.hourly_rate),
    labor_cost_rate: String(org.labor_cost_rate),
    default_vat_rate: String(org.default_vat_rate),
    ...Object.fromEntries(CATS.map((c) => [`m_${c}`, String(markup[c] ?? 25)])),
  } as Record<string, string>)
  const set = (k: string) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value })
  const sale = num(f.hourly_rate)
  const cost = num(f.labor_cost_rate)
  return (
    <Card className="space-y-3">
      <CardHeader title="Hinnoittelu" sub="Käytetään uusiin tarjousriveihin. Lähetetyt tarjoukset eivät muutu." />
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Myyntihinta €/h">
          <Input inputMode="decimal" value={f.hourly_rate} onChange={set('hourly_rate')} />
        </Field>
        <Field label="Työn kustannus €/h" hint="Palkka + sivukulut">
          <Input inputMode="decimal" value={f.labor_cost_rate} onChange={set('labor_cost_rate')} />
        </Field>
        <Field label="ALV %">
          <Input inputMode="decimal" value={f.default_vat_rate} onChange={set('default_vat_rate')} />
        </Field>
      </div>
      {sale > 0 && cost >= 0 && (
        <p className="text-xs text-slate-500">
          Työn kate {(((sale - cost) / sale) * 100).toLocaleString('fi-FI', { maximumFractionDigits: 1 })} % ({(sale - cost).toLocaleString('fi-FI')} €/h)
        </p>
      )}
      <div>
        <p className="mb-1 text-sm font-medium text-slate-700">Hinnoittelulisä tarvikkeille, kun myyntihintaa ei ole</p>
        <div className="grid gap-3 sm:grid-cols-3">
          {CATS.map((c) => (
            <Field key={c} label={`${c[0].toUpperCase()}${c.slice(1)} %`}>
              <Input inputMode="decimal" value={f[`m_${c}`]} onChange={set(`m_${c}`)} />
            </Field>
          ))}
        </div>
        <p className="mt-1 text-xs text-slate-500">Myyntihinta = ostohinta × (1 + lisä %). Esim. 35 % lisä = noin 26 % kate.</p>
      </div>
      <SaveBar
        s={s}
        onSave={() =>
          void s.save({
            hourly_rate: num(f.hourly_rate),
            labor_cost_rate: num(f.labor_cost_rate),
            default_vat_rate: num(f.default_vat_rate),
            markup_pct: Object.fromEntries(CATS.map((c) => [c, num(f[`m_${c}`])])),
          })
        }
      />
    </Card>
  )
}

function LicenseTab() {
  const { entitlements, perms } = useOrg()
  return (
    <Card>
      <CardHeader title="Lisenssi" sub="Moduulit aktivoidaan sopimuksen perusteella. Muutokset: ohjelman toimittaja." />
      <ul className="grid gap-2 sm:grid-cols-2">
        {(['quotes', 'service'] as Module[]).map((m) => {
          const e = entitlements.find((x) => x.module === m)
          const on = perms.modules[m]
          return (
            <li key={m} className={`rounded-xl border p-3 ${on ? 'border-emerald-200 bg-emerald-50' : 'border-slate-200 bg-slate-50'}`}>
              <div className="flex items-center justify-between">
                <span className="font-semibold">{MODULE_LABEL[m]}</span>
                <Badge className={on ? 'bg-emerald-600 text-white' : 'bg-slate-200 text-slate-600'}>{on ? 'Käytössä' : e ? 'Päättynyt' : 'Ei tilattu'}</Badge>
              </div>
              <p className="mt-1 text-xs text-slate-600">
                {e ? (e.valid_until ? `Voimassa ${fmtDate(e.valid_until)} asti` : `Voimassa toistaiseksi (alkaen ${fmtDate(e.valid_from)})`) : 'Ota yhteyttä ohjelman toimittajaan.'}
              </p>
            </li>
          )
        })}
      </ul>
    </Card>
  )
}

function Step({ n, children }: { n: number; children: ReactNode }) {
  return (
    <li className="flex gap-3">
      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-slate-100 text-xs font-bold">{n}</span>
      <span>{children}</span>
    </li>
  )
}

function DomainTab() {
  const { org } = useOrg()
  const s = useSaveOrg()
  const [domain, setDomain] = useState(org.custom_domain ?? '')
  const valid = !domain || /^[a-z0-9.-]+\.[a-z]{2,}$/.test(domain.trim().toLowerCase())
  return (
    <Card className="space-y-3">
      <CardHeader title="Oma osoite" sub="Sovellus omalla osoitteella, esim. sahko-oy.teidanfirma.fi. Kirjautumissivu näyttää silloin yrityksen logon ja värin." />
      <Notice>
        Valmiina: <b>{org.slug}.teidanfirma.fi</b> toimii, kun palvelu on otettu käyttöön pilvessä. Paikallisesti voit kokeilla osoitetta{' '}
        <a className="font-semibold underline" href={`http://${org.slug}.localhost:${location.port || '5180'}/kirjaudu`}>
          {org.slug}.localhost
        </a>
        .
      </Notice>
      <Field label="Oma verkkotunnus (valinnainen)" hint={valid ? 'Esim. tarjoukset.sahko-oy.fi' : <span className="text-rose-700">Tarkista verkkotunnus</span>}>
        <Input value={domain} onChange={(e) => setDomain(e.target.value)} placeholder="tarjoukset.sahko-oy.fi" />
      </Field>
      <ol className="space-y-2 text-sm text-slate-600">
        <Step n={1}>Lisää verkkotunnuksen DNS-asetuksiin CNAME-tietue, joka osoittaa palvelun osoitteeseen (saat sen ohjelman toimittajalta).</Step>
        <Step n={2}>Ohjelman toimittaja lisää varmenteen (HTTPS). Tämä tehdään käyttöönoton yhteydessä.</Step>
        <Step n={3}>Kun osoite vastaa, kirjautumissivu ja sovellusikoni näkyvät yrityksen omina.</Step>
      </ol>
      <SaveBar s={s} onSave={() => valid && void s.save({ custom_domain: domain.trim().toLowerCase() || null })} />
    </Card>
  )
}
