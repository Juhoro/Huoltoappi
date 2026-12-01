import { CheckCircle2, ChevronDown, Download, Eye, FileText, Upload } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useOrg } from '../auth/AuthProvider'
import { downloadTemplate } from '../documents/documents'
import { FeatureGate } from '../components/FeatureGate'
import { Badge, Button, Card, CardHeader, ErrorBox, Notice, Spinner } from '../components/ui'
import { errorMessage, fmtDateTime } from '../lib/format'
import { invokeIdempotent } from '../lib/functions'
import { supabase, type Tables } from '../lib/supabase'

import { QuoteTemplatePicker } from './QuoteTemplatePicker'

type Template = Tables<'document_templates'>

// Paikkamerkit ohjeeksi (vastaa palvelimen _shared/templateData.ts -luetteloa).
const TAG_GROUPS: { title: string; tags: [string, string][] }[] = [
  { title: 'Tarjous', tags: [['tarjousnumero', 'Tarjouksen numero'], ['versio', 'Versio'], ['paivays', 'Päiväys'], ['voimassa', 'Voimassa asti'], ['otsikko', 'Otsikko'], ['kuvaus', 'Työn kuvaus'], ['ehdot', 'Ehdot']] },
  { title: 'Asiakas ja kohde', tags: [['asiakas', 'Asiakkaan nimi'], ['asiakas_osoite', 'Asiakkaan osoite'], ['asiakas_puhelin', 'Puhelin'], ['asiakas_sahkoposti', 'Sähköposti'], ['kohde', 'Kohteen osoite']] },
  { title: 'Summat', tags: [['veroton', 'Veroton'], ['alv', 'ALV'], ['yhteensa', 'Yhteensä'], ['kotitalousvahennys', 'Kotitalousvähennyksen osuus']] },
  { title: 'Yritys', tags: [['yritys', 'Nimi'], ['y_tunnus', 'Y-tunnus'], ['yritys_osoite', 'Osoite'], ['puhelin', 'Puhelin'], ['sahkoposti', 'Sähköposti'], ['verkkosivu', 'Verkkosivu'], ['iban', 'IBAN'], ['bic', 'BIC'], ['allekirjoittaja', 'Allekirjoittaja'], ['titteli', 'Titteli']] },
  { title: 'Rivitaulukko', tags: [['#rivit', 'Silmukan alku (taulukon rivin 1. solu)'], ['/rivit', 'Silmukan loppu (rivin viimeinen solu)'], ['kuvaus', 'Rivin kuvaus'], ['maara', 'Määrä'], ['yksikko', 'Yksikkö'], ['a_hinta', 'À-hinta'], ['ale', 'Alennus'], ['rivisumma', 'Rivin summa']] },
  { title: 'Ehdot', tags: [['#on_kotitalousvahennys', '…{/on_kotitalousvahennys} näkyy vain, jos tarjouksessa on työtä'], ['#on_ale', '…{/on_ale} näkyy vain, jos jollain rivillä on alennus']] },
]

async function call<T>(body: Record<string, unknown> | FormData): Promise<T> {
  // Esikatselu ei muuta mitään, joten tilapäinen palvelinvirhe (kylmäkäynnistys, PDF-palvelu) yritetään uudelleen.
  const preview = body instanceof FormData && body.get('action') === 'preview'
  const { data, error } = preview ? await invokeIdempotent('template-admin', body) : await supabase.functions.invoke('template-admin', { body })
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

/** Tarjouspohja: sisäänrakennettu (oletus) tai yrityksen oma Word-pohja (Brändi-paketti). */
export function WordTemplates() {
  const { orgId, perms } = useOrg()
  const [active, setActive] = useState<string | null>(null)
  const [showCustom, setShowCustom] = useState(false)
  const loadActive = useCallback(async () => {
    const { data } = await supabase.from('document_templates').select('name').eq('organization_id', orgId).eq('kind', 'quote').eq('status', 'active').maybeSingle()
    setActive(perms.features.word_template ? (data?.name ?? null) : null)
  }, [orgId, perms.features.word_template])
  useEffect(() => {
    void loadActive()
  }, [loadActive])
  return (
    <>
      <QuoteTemplatePicker wordActive={active} onChanged={() => void loadActive()} />
      <div className="rounded-2xl border border-slate-200/80 bg-white">
        <button type="button" aria-expanded={showCustom} onClick={() => setShowCustom(!showCustom)} className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left">
          <span>
            <span className="block font-bold">Mukautettu pohja (Word)</span>
            <span className="block text-sm text-slate-500">{active ? `Käytössä: ${active}` : 'Tee halutessasi täysin oma pohja Wordilla.'}</span>
          </span>
          <ChevronDown size={18} className={`text-slate-500 transition ${showCustom ? 'rotate-180' : ''}`} />
        </button>
      </div>
      {showCustom && (
        <FeatureGate feature="word_template">
          <WordTemplatesInner key={active ?? 'none'} onChanged={() => void loadActive()} />
        </FeatureGate>
      )}
    </>
  )
}

function WordTemplatesInner({ onChanged }: { onChanged: () => void }) {
  const { orgId, org } = useOrg()
  const [rows, setRows] = useState<Template[] | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [check, setCheck] = useState<{ errors: string[]; warnings: string[]; tags: string[] } | null>(null)
  const [showTags, setShowTags] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)

  const load = useCallback(async () => {
    const { data } = await supabase.from('document_templates').select('*').eq('organization_id', orgId).eq('kind', 'quote').order('version', { ascending: false })
    setRows(data ?? [])
  }, [orgId])
  useEffect(() => {
    void load()
  }, [load])

  async function run<T>(label: string, body: Record<string, unknown> | FormData | (() => Promise<Record<string, unknown> | FormData>)) {
    setBusy(label)
    setError(null)
    try {
      return await call<T>(typeof body === 'function' ? await body() : body)
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setBusy(null)
      await load()
      onChanged()
    }
  }

  if (!rows) return <Spinner />
  const active = rows.find((r) => r.status === 'active')
  const drafts = rows.filter((r) => r.status !== 'active')

  return (
    <Card className="space-y-4">
      <CardHeader
        title="Oma Word-pohja"
        sub={active ? `Käytössä oma Word-pohja: ${active.name} (versio ${active.version})` : 'Käytössä valmis pohja.'}
        actions={
          active && (
            <Button variant="secondary" disabled={!!busy} onClick={() => confirm('Palataanko valmiiseen pohjaan? Word-pohja jää talteen.') && void run('builtin', { action: 'use_builtin', orgId })}>
              Käytä valmista pohjaa
            </Button>
          )
        }
      />
      <div className="flex flex-col gap-2 rounded-xl bg-slate-50 p-3 text-sm sm:flex-row sm:items-center">
        <span className="flex-1 text-slate-600">
          Tee pohja Wordissa omalla ulkoasullasi ja kirjoita tietojen paikalle paikkamerkit, esim. <code>{'{asiakas}'}</code> ja <code>{'{yhteensa}'}</code>. Logo ja fontit kuuluvat pohjaan.
        </span>
        <a href="/tarjouspohja-esimerkki.docx" download className="inline-flex items-center gap-1.5 font-semibold text-brand-700">
          <Download size={16} /> Esimerkkipohja
        </a>
        <button className="font-semibold text-brand-700" onClick={() => setShowTags(!showTags)}>
          {showTags ? 'Piilota paikkamerkit' : 'Paikkamerkit'}
        </button>
      </div>
      {showTags && (
        <div className="grid gap-3 text-sm sm:grid-cols-2">
          {TAG_GROUPS.map((g) => (
            <div key={g.title}>
              <p className="mb-1 font-semibold">{g.title}</p>
              <ul className="space-y-0.5">
                {g.tags.map(([t, d]) => (
                  <li key={t} className="flex gap-2">
                    <button className="font-mono text-xs text-brand-700" title="Kopioi" onClick={() => void navigator.clipboard?.writeText(`{${t}}`)}>{`{${t}}`}</button>
                    <span className="text-slate-500">{d}</span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
          <p className="text-xs text-slate-500 sm:col-span-2">Fontit: Wordissa Tiedosto → Asetukset → Tallenna → "Upota fontit tiedostoon", niin PDF näyttää samalta kuin Wordissa.</p>
        </div>
      )}

      <div>
        <input
          ref={fileRef}
          type="file"
          accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
          className="hidden"
          aria-label="Word-pohja"
          onChange={async (e) => {
            const file = e.target.files?.[0]
            if (!file) return
            // Tarkistus selaimessa: rakennevirheellistä pohjaa ei tallenneta.
            setError(null)
            setBusy('upload')
            let result: { tags: string[]; errors: string[]; warnings: string[] }
            try {
              const { inspectTemplate } = await import('../documents/wordTemplate')
              result = inspectTemplate(new Uint8Array(await file.arrayBuffer()))
            } catch (err) {
              result = { tags: [], errors: [errorMessage(err)], warnings: [] }
            }
            setBusy(null)
            setCheck(result)
            if (result.errors.length === 0) {
              const form = new FormData()
              form.set('action', 'upload')
              form.set('orgId', orgId)
              form.set('name', file.name.replace(/\.docx$/i, ''))
              form.set('tags', JSON.stringify(result.tags))
              form.set('warnings', JSON.stringify(result.warnings))
              form.set('file', file)
              await run('upload', form)
            }
            if (fileRef.current) fileRef.current.value = ''
          }}
        />
        <Button disabled={!!busy} onClick={() => fileRef.current?.click()}>
          <Upload size={16} /> {busy === 'upload' ? 'Tarkistetaan…' : 'Lataa Word-pohja'}
        </Button>
      </div>
      {check && (
        <div className="space-y-2">
          {check.errors.length > 0 ? (
            <ErrorBox error={`Pohjassa on virheitä: ${check.errors.join(' · ')}`} />
          ) : (
            <Notice tone="ok">
              <CheckCircle2 size={14} className="mr-1 inline" /> Pohja tarkistettu: {check.tags.length} paikkamerkkiä. Esikatsele ja ota käyttöön alta.
            </Notice>
          )}
          {check.warnings.map((w) => (
            <Notice key={w} tone="warn">
              {w}
            </Notice>
          ))}
        </div>
      )}
      <ErrorBox error={error} />

      {rows.length > 0 && (
        <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200 text-sm">
          {[...(active ? [active] : []), ...drafts].map((t) => (
            <li key={t.id} className="flex flex-wrap items-center gap-2 px-3 py-2.5">
              <FileText size={16} className="text-slate-500" />
              <span className="min-w-0 flex-1">
                <span className="font-semibold">{t.name}</span> <span className="text-slate-500">· versio {t.version} · {fmtDateTime(t.created_at)}</span>
                {(t.warnings as string[]).length > 0 && <span className="block text-xs text-amber-700">{(t.warnings as string[]).length} huomautusta</span>}
              </span>
              {t.status === 'active' ? (
                <Badge className="bg-emerald-100 text-emerald-800">Käytössä</Badge>
              ) : t.status === 'archived' ? (
                <Badge className="bg-slate-100 text-slate-600">Arkistoitu</Badge>
              ) : (
                <Badge className="bg-amber-100 text-amber-800">Luonnos</Badge>
              )}
              <Button
                variant="ghost"
                disabled={!!busy}
                onClick={async () => {
                  // Ikkuna avataan heti klikkauksesta (muuten selain estää ponnahdusikkunan), osoite kun PDF on valmis.
                  const win = window.open('', '_blank')
                  const r = await run<{ url: string | null }>(`preview-${t.id}`, async () => {
                    const [{ fillSample }, bytes] = await Promise.all([import('../documents/wordTemplate'), downloadTemplate(t.id)])
                    const form = new FormData()
                    form.set('action', 'preview')
                    form.set('templateId', t.id)
                    form.set('file', new File([fillSample(bytes, org)], 'esikatselu.docx'))
                    return form
                  })
                  if (r?.url && win) win.location.href = r.url
                  else if (r?.url) window.open(r.url, '_blank')
                  else win?.close()
                }}
              >
                <Eye size={16} /> {busy === `preview-${t.id}` ? 'Luodaan…' : 'Esikatsele'}
              </Button>
              {t.status !== 'active' && (
                <Button variant="secondary" disabled={!!busy} onClick={() => void run('activate', { action: 'activate', templateId: t.id })}>
                  Ota käyttöön
                </Button>
              )}
              {t.status !== 'active' && (
                <Button variant="ghost" className="text-rose-700 hover:bg-rose-50" disabled={!!busy} onClick={() => confirm('Poistetaanko pohja?') && void run('delete', { action: 'delete', templateId: t.id })}>
                  Poista
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
    </Card>
  )
}
