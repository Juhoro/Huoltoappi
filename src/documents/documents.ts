// Dokumenttien kokoaminen ja tallennus. PDF luodaan aina lukitusta versiokuvasta, tallennetaan
// palvelimelle (joka laskee SHA-256:n itse) ja vasta sitten lähetetään. Sama versio = sama dokumentti.
import { brandUrl } from '../lib/branding'
import { errorMessage } from '../lib/format'
import { invokeIdempotent } from '../lib/functions'
import { supabase, type Tables } from '../lib/supabase'
import type { DocOrg, QuoteData, ReportData } from './pdf'
import { toDesign, type QuoteDesign } from './quoteDesigns'

export type StoredDocument = { id: string; sha256: string; size_bytes: number; created_at: string }
type Org = Tables<'organizations'>

const loadPdf = () => import('./pdf')

/** Kuva data-URL:ksi PNG/JPEG-muodossa (PDF ei tue WebP:tä), pienennettynä. */
export async function imageToDataUrl(url: string, maxPx = 1400, type: 'image/png' | 'image/jpeg' = 'image/png'): Promise<string | null> {
  try {
    const blob = await fetch(url).then((r) => (r.ok ? r.blob() : Promise.reject(new Error('kuva'))))
    const bmp = await createImageBitmap(blob)
    const scale = Math.min(1, maxPx / Math.max(bmp.width, bmp.height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(bmp.width * scale)
    canvas.height = Math.round(bmp.height * scale)
    const ctx = canvas.getContext('2d')!
    if (type === 'image/jpeg') {
      ctx.fillStyle = '#fff'
      ctx.fillRect(0, 0, canvas.width, canvas.height)
    }
    ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height)
    return canvas.toDataURL(type, 0.85)
  } catch {
    return null
  }
}

export async function docOrg(org: Org): Promise<DocOrg> {
  // Logo ja väri vain, jos brändäys kuuluu pakettiin; muuten yrityksen nimi ja oletusväri.
  const { data: branded } = await supabase.rpc('has_feature', { p_org: org.id, p_feature: 'branding' })
  const logoUrl = branded === true ? brandUrl(org.logo_path) : null
  return {
    name: org.name,
    business_id: org.business_id,
    street: org.street,
    postal_code: org.postal_code,
    postal_city: org.postal_city,
    phone: org.phone,
    email: org.email,
    website: org.website,
    iban: org.iban,
    bic: org.bic,
    brand_color: branded === true ? org.brand_color : '#0e7490',
    logo: logoUrl ? await imageToDataUrl(logoUrl, 600) : null,
    fonts: branded === true ? await (await loadPdf()).registerFont(org.font) : null,
    quote_terms: org.quote_terms,
    quote_signer_name: org.quote_signer_name,
    quote_signer_title: org.quote_signer_title,
    report_footer: org.report_footer,
  }
}

type Snapshot = {
  quote: Tables<'quotes'>
  customer: Tables<'customers'> | null
  lines: Tables<'quote_lines'>[]
}

export function quoteDataFrom(quote: Tables<'quotes'>, customer: Tables<'customers'> | null, lines: Tables<'quote_lines'>[], revision: number | null): QuoteData {
  return {
    title: quote.title,
    description: quote.description,
    address: quote.address,
    city: quote.city,
    valid_until: quote.valid_until,
    date: quote.sent_at ?? new Date().toISOString(),
    revision,
    customer: customer ? { name: customer.name, address: customer.address, city: customer.city } : null,
    lines: lines.map((l) => ({
      description: l.description,
      qty: Number(l.qty),
      unit: l.unit,
      unit_price: Number(l.unit_price),
      vat_rate: Number(l.vat_rate),
      discount_pct: Number(l.discount_pct ?? 0),
      kind: l.kind,
    })),
  }
}

async function invokeError(error: unknown, data: { error?: string } | null): Promise<string> {
  let msg = data?.error ?? errorMessage(error)
  try {
    const j = await (error as { context?: Response })?.context?.json()
    if (j?.error) msg = j.error
  } catch {
    /* ohitetaan */
  }
  return msg
}

async function store(entity: 'quote' | 'report', entityId: string, revision: number, blob: Blob): Promise<StoredDocument> {
  const form = new FormData()
  form.set('entity', entity)
  form.set('entityId', entityId)
  form.set('revision', String(revision))
  form.set('file', new File([blob], `${entity}-${revision}.pdf`, { type: 'application/pdf' }))
  // Tallennus on idempotentti (sama versio = sama dokumentti), joten tilapäinen palvelinvirhe yritetään kerran uudelleen.
  for (let attempt = 0; ; attempt++) {
    const { data, error } = await supabase.functions.invoke('store-document', { body: form })
    if (!error && !data?.error) return data as StoredDocument
    const status = (error as { context?: Response } | null)?.context?.status ?? 0
    if (attempt === 0 && status >= 500) {
      await new Promise((r) => setTimeout(r, 1500))
      continue
    }
    throw new Error(await invokeError(error, data))
  }
}

/** Word-pohjan tiedosto (allekirjoitettu lataus palvelimelta). */
export async function downloadTemplate(templateId: string): Promise<Uint8Array> {
  const { data, error } = await supabase.functions.invoke<{ url: string | null; error?: string }>('template-admin', { body: { action: 'download', templateId } })
  if (error || !data?.url) throw new Error(await invokeError(error, data))
  const res = await fetch(data.url)
  if (!res.ok) throw new Error('Pohjan lataus epäonnistui')
  return new Uint8Array(await res.arrayBuffer())
}

async function renderWithTemplate(org: Org, templateId: string, quoteId: string, revision: number, snapshot: unknown): Promise<StoredDocument> {
  const [{ fillTemplate }, bytes] = await Promise.all([import('./wordTemplate'), downloadTemplate(templateId)])
  const docx = fillTemplate(bytes, snapshot as Parameters<typeof fillTemplate>[1], org, revision)
  const form = new FormData()
  form.set('quoteId', quoteId)
  form.set('revision', String(revision))
  form.set('templateId', templateId)
  form.set('file', new File([docx], `tarjous-${revision}.docx`, { type: docx.type }))
  const { data, error } = await invokeIdempotent<StoredDocument & { error?: string }>('render-document', form)
  if (error || data?.error) throw new Error(await invokeError(error, data))
  return data as StoredDocument
}

/** Lähetetyn version dokumentti: olemassa oleva, tai luodaan versiokuvasta ja tallennetaan. */
export async function ensureQuoteDocument(org: Org, quoteId: string, revision: number): Promise<StoredDocument> {
  const { data: rev, error } = await supabase
    .from('quote_revisions')
    .select('revision, snapshot, document_id, documents(id, sha256, size_bytes, created_at)')
    .eq('quote_id', quoteId)
    .eq('revision', revision)
    .single()
  if (error) throw error
  const existing = rev.documents as unknown as StoredDocument | null
  if (existing) return existing
  // Yrityksen oma Word-pohja (jos käytössä ja paketissa): täytetään selaimessa samasta versiokuvasta,
  // palvelin muuntaa PDF:ksi ja tallentaa muuttumattomana.
  const { data: tpl } = await supabase.from('document_templates').select('id').eq('organization_id', org.id).eq('kind', 'quote').eq('status', 'active').maybeSingle()
  if (tpl) {
    const { data: word } = await supabase.rpc('has_feature', { p_org: org.id, p_feature: 'word_template' })
    if (word === true) return renderWithTemplate(org, tpl.id, quoteId, revision, rev.snapshot)
  }
  const snap = rev.snapshot as unknown as Snapshot
  const { QuoteDocument, renderPdf } = await loadPdf()
  const blob = await renderPdf(QuoteDocument({ org: await docOrg(org), design: toDesign(org.quote_template), q: quoteDataFrom(snap.quote, snap.customer, snap.lines, revision) }))
  return store('quote', quoteId, revision, blob)
}

/** Luonnoksen esikatselu (ei tallenneta). */
export async function previewQuotePdf(org: Org, quote: Tables<'quotes'>, customer: Tables<'customers'> | null, lines: Tables<'quote_lines'>[]): Promise<Blob> {
  const { QuoteDocument, renderPdf } = await loadPdf()
  return renderPdf(QuoteDocument({ org: await docOrg(org), design: toDesign(org.quote_template), q: quoteDataFrom(quote, customer, lines, null) }))
}

/** Esimerkkitarjous yrityksen omilla tiedoilla pohjan esikatseluun. */
export async function sampleQuotePdf(org: Org, design: QuoteDesign): Promise<Blob> {
  const { QuoteDocument, renderPdf } = await loadPdf()
  const now = new Date()
  const q: QuoteData = {
    title: 'Kylpyhuoneen sähkö- ja LVI-työt',
    description: 'Valaistuksen ja pistorasioiden uusiminen sekä suihkutermostaatin vaihto tarvikkeineen.',
    address: 'Esimerkkikatu 12 A 4',
    city: 'Helsinki',
    valid_until: new Date(now.getTime() + 30 * 86400_000).toISOString(),
    date: now.toISOString(),
    revision: 1,
    customer: { name: 'Maija Meikäläinen', address: 'Esimerkkikatu 12 A 4', city: 'Helsinki' },
    lines: [
      { description: 'LED-alasvalo 8 W, IP44', qty: 6, unit: 'kpl', unit_price: 34.9, vat_rate: 25.5, discount_pct: 10 },
      { description: 'Pistorasia 2-osainen, maadoitettu', qty: 3, unit: 'kpl', unit_price: 18.5, vat_rate: 25.5 },
      { description: 'Asennuskaapeli MMJ 3x1,5', qty: 25, unit: 'm', unit_price: 1.95, vat_rate: 25.5 },
      { description: 'Suihkutermostaatti', qty: 1, unit: 'kpl', unit_price: 189, vat_rate: 25.5 },
      { description: 'Asennustyö', qty: 8, unit: 'h', unit_price: 65, vat_rate: 25.5, kind: 'labor' },
    ],
  }
  return renderPdf(QuoteDocument({ org: await docOrg(org), design, q }))
}

/** Huoltoraportin dokumentti vahvistetusta raporttiversiosta. Kuvat upotetaan PDF:ään. */
export async function ensureReportDocument(org: Org, jobId: string): Promise<{ doc: StoredDocument; version: number }> {
  const [{ data: job }, { data: report }] = await Promise.all([
    supabase.from('jobs').select('*, customers(name)').eq('id', jobId).single(),
    supabase.from('job_reports').select('*').eq('job_id', jobId).not('confirmed_at', 'is', null).order('version', { ascending: false }).limit(1).maybeSingle(),
  ])
  if (!job) throw new Error('Työtä ei löydy')
  if (!report) throw new Error('Työllä ei ole vahvistettua raporttia')
  const { data: existing } = await supabase
    .from('documents')
    .select('id, sha256, size_bytes, created_at')
    .eq('entity', 'report')
    .eq('entity_id', jobId)
    .eq('revision', report.version)
    .maybeSingle()
  if (existing) return { doc: existing, version: report.version }

  const [{ data: times }, { data: usage }, { data: atts }] = await Promise.all([
    supabase.from('time_entries').select('user_id, started_at, ended_at, corrected_minutes').eq('job_id', jobId),
    supabase.from('material_usage').select('description, qty, unit').eq('job_id', jobId),
    supabase.from('job_attachments').select('path, caption').eq('job_id', jobId).order('created_at').limit(12),
  ])
  const userIds = [...new Set((times ?? []).map((t) => t.user_id))]
  const { data: people } = userIds.length ? await supabase.from('profiles').select('id, full_name').in('id', userIds) : { data: [] }
  const minutes = (times ?? []).reduce(
    (a, t) => a + (t.corrected_minutes ?? (t.ended_at ? Math.round((new Date(t.ended_at).getTime() - new Date(t.started_at).getTime()) / 60000) : 0)),
    0,
  )
  let photos: ReportData['photos'] = []
  if (atts?.length) {
    const { data: signed } = await supabase.storage.from('attachments').createSignedUrls(
      atts.map((a) => a.path),
      300,
    )
    const loaded = await Promise.all((signed ?? []).map(async (x, i) => ({ src: x.signedUrl ? await imageToDataUrl(x.signedUrl, 1000, 'image/jpeg') : null, caption: atts[i].caption })))
    photos = loaded.flatMap((x) => (x.src ? [{ src: x.src, caption: x.caption }] : []))
  }
  const st = (report.structured ?? {}) as Partial<{ summary: string; actions: string[]; issues: string[]; follow_up: string[]; customer_notes: string }>
  const data: ReportData = {
    title: job.title,
    address: job.address,
    city: job.city,
    customer: (job.customers as { name: string } | null)?.name ?? job.contact_name,
    date: report.confirmed_at ?? report.created_at,
    version: report.version,
    workers: (people ?? []).map((p) => p.full_name),
    minutes,
    summary: st.summary ?? null,
    actions: st.actions ?? [],
    issues: st.issues ?? [],
    follow_up: st.follow_up ?? [],
    customer_notes: st.customer_notes ?? null,
    raw: report.raw_text,
    materials: (usage ?? []).map((u) => ({ description: u.description, qty: Number(u.qty), unit: u.unit })),
    photos,
  }
  const { ServiceReportDocument, renderPdf } = await loadPdf()
  const blob = await renderPdf(ServiceReportDocument({ org: await docOrg(org), r: data }))
  return { doc: await store('report', jobId, report.version, blob), version: report.version }
}

/** Avaa tallennetun dokumentin lyhytikäisellä allekirjoitetulla osoitteella (oikeus tarkistetaan palvelimella). */
export async function documentUrl(documentId: string, download = false): Promise<string> {
  const { data, error } = await invokeIdempotent<{ url: string; error?: string }>('document-url', { documentId, download })
  if (error || data?.error) throw new Error(await invokeError(error, data))
  return (data as { url: string }).url
}

export async function verifyDocument(documentId: string): Promise<{ ok: boolean; sha256: string; actual: string }> {
  const { data, error } = await invokeIdempotent<{ ok: boolean; sha256: string; actual: string; error?: string }>('document-url', { documentId, verify: true })
  if (error || data?.error) throw new Error(await invokeError(error, data))
  return data as { ok: boolean; sha256: string; actual: string }
}

export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}
