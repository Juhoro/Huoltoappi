// Yksi dokumenttipohja tarjouksille ja huoltoraporteille. Yrityksen tiedot, logo ja väri täytetään
// pohjaan. Kustannuksia tai katetta ei koskaan tulosteta.
// Tämä moduuli ladataan vain tarvittaessa (dynaaminen import), jotta asentajan sovellus pysyy kevyenä.
import { Document, Font, Image, Page, pdf, StyleSheet, Text, View } from '@react-pdf/renderer'
import type { ReactElement, ReactNode } from 'react'
import { pdfFontFiles, toFont } from '../lib/fonts'
import { accessibleBrand } from '../lib/theme'
import type { QuoteDesign } from './quoteDesigns'

export type DocOrg = {
  name: string
  business_id: string | null
  street: string | null
  postal_code: string | null
  postal_city: string | null
  phone: string | null
  email: string | null
  website: string | null
  iban: string | null
  bic: string | null
  brand_color: string
  logo: string | null // data-URL (PNG/JPEG)
  /** Rekisteröity fonttipari (ks. registerFont); null = pohjan oma fontti */
  fonts: PdfFonts | null
  quote_terms: string | null
  quote_signer_name: string | null
  quote_signer_title: string | null
  report_footer: string | null
}

export type QuoteLine = { description: string; qty: number; unit: string; unit_price: number; vat_rate: number; discount_pct?: number | null; kind?: string }
export type QuoteData = {
  title: string
  description: string
  address: string | null
  city: string | null
  valid_until: string | null
  date: string | null
  revision: number | null // null = luonnos
  customer: { name: string; address: string | null; city: string | null } | null
  lines: QuoteLine[]
}

export type ReportData = {
  title: string
  address: string | null
  city: string | null
  customer: string | null
  date: string
  version: number
  workers: string[]
  minutes: number
  summary: string | null
  actions: string[]
  issues: string[]
  follow_up: string[]
  customer_notes: string | null
  raw: string | null
  materials: { description: string; qty: number; unit: string }[]
  photos: { src: string; caption: string | null }[] // data-URL:t, upotetaan dokumenttiin
}

// Helvetica (WinAnsi): korvataan merkit, joita fontissa ei ole.
const t = (s: string | null | undefined) => (s ?? '').replace(/−/g, '-').replace(/ /g, ' ').replace(/[✓✔]/g, '')
const eur = (n: number) => t(n.toLocaleString('fi-FI', { style: 'currency', currency: 'EUR' }))
const num = (n: number) => t(n.toLocaleString('fi-FI', { maximumFractionDigits: 2 }))
const date = (d: string | null) => (d ? new Date(d.length === 10 ? d + 'T00:00:00' : d).toLocaleDateString('fi-FI') : '-')
const join = (...p: (string | null | undefined | false)[]) => p.filter(Boolean).join(', ')

export type PdfFonts = { regular: string; bold: string }
const HELVETICA: PdfFonts = { regular: 'Helvetica', bold: 'Helvetica-Bold' }
const registered = new Map<string, PdfFonts>()

/** Rekisteröi yrityksen fontin PDF:ään. Jos tiedostoa ei saada, käytetään vakiofonttia. */
export async function registerFont(key: string): Promise<PdfFonts | null> {
  const f = toFont(key)
  const old = registered.get(f)
  if (old) return old
  try {
    const files = await pdfFontFiles(f)
    if (!files) return null
    // data-URL: renderöinti ei voi katketa kesken verkkovirheeseen.
    const [a, b] = await Promise.all([toDataUrl(files.regular), toDataUrl(files.bold)])
    const pair = { regular: `hp-${f}`, bold: `hp-${f}-bold` }
    Font.register({ family: pair.regular, src: a })
    Font.register({ family: pair.bold, src: b })
    registered.set(f, pair)
    return pair
  } catch {
    return null
  }
}

async function toDataUrl(url: string): Promise<string> {
  const res = await fetch(url)
  if (!res.ok) throw new Error('fontti')
  const bytes = new Uint8Array(await res.arrayBuffer())
  let bin = ''
  for (let i = 0; i < bytes.length; i += 8192) bin += String.fromCharCode(...bytes.subarray(i, i + 8192))
  return `data:font/woff;base64,${btoa(bin)}`
}

const makeStyles = (F: PdfFonts) => StyleSheet.create({
  page: { paddingTop: 36, paddingBottom: 70, paddingHorizontal: 40, fontSize: 9.5, fontFamily: F.regular, color: '#0f172a' },
  // Riviväli ei saa olla sivulla: react-pdf pudottaa silloin dynaamisen alatunnisteen (sivunumeron) kokonaan.
  body: { lineHeight: 1.35 },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 22, lineHeight: 1.35 },
  logo: { maxHeight: 48, maxWidth: 170, objectFit: 'contain' },
  orgName: { fontSize: 14, fontFamily: F.bold },
  docTitle: { fontSize: 20, lineHeight: 1.2, fontFamily: F.bold, textAlign: 'right' },
  muted: { color: '#64748b' },
  h1: { fontSize: 13, fontFamily: F.bold, marginBottom: 4 },
  h2: { fontSize: 10.5, fontFamily: F.bold, marginTop: 12, marginBottom: 4 },
  row: { flexDirection: 'row', borderBottomWidth: 0.5, borderBottomColor: '#e2e8f0', paddingVertical: 4 },
  th: { flexDirection: 'row', borderBottomWidth: 1.2, paddingBottom: 3, fontFamily: F.bold },
  footer: { position: 'absolute', bottom: 24, left: 40, right: 40, borderTopWidth: 0.5, borderTopColor: '#cbd5e1', paddingTop: 6, fontSize: 7.5, color: '#64748b', flexDirection: 'row', justifyContent: 'space-between' },
  bullet: { flexDirection: 'row', marginBottom: 2 },
  photoBox: { width: 165, marginRight: 8, marginBottom: 8 },
  photo: { width: 165, height: 124, objectFit: 'cover' },
})

type Styles = ReturnType<typeof makeStyles>
const styleCache = new Map<string, Styles>()
function stylesFor(F: PdfFonts | null): Styles {
  const f = F ?? HELVETICA
  if (!styleCache.has(f.regular)) styleCache.set(f.regular, makeStyles(f))
  return styleCache.get(f.regular)!
}

/** Yhteinen kehys: ylätunniste (logo/nimi + otsikko) ja alatunniste (yritystiedot, sivunumero). */
export function DocumentShell({ org, title, meta, children }: { org: DocOrg; title: string; meta: string[]; children: ReactNode }) {
  const s = stylesFor(org.fonts)
  const F = org.fonts ?? HELVETICA
  const brand = accessibleBrand(org.brand_color).color
  return (
    <Document title={`${title} – ${org.name}`} author={org.name} creator={org.name}>
      <Page size="A4" style={s.page}>
        <View style={[s.header, { borderBottomWidth: 2, borderBottomColor: brand, paddingBottom: 10 }]} fixed>
          <View>
            {org.logo ? <Image src={org.logo} style={s.logo} /> : <Text style={[s.orgName, { color: brand }]}>{t(org.name)}</Text>}
          </View>
          <View>
            <Text style={[s.docTitle, { color: brand }]}>{t(title)}</Text>
            {meta.map((m) => (
              <Text key={m} style={{ textAlign: 'right' }}>
                {t(m)}
              </Text>
            ))}
          </View>
        </View>
        <View style={s.body}>{children}</View>
        <View style={s.footer} fixed>
          <View>
            <Text style={{ fontFamily: F.bold, color: '#334155' }}>{t(org.name)}</Text>
            <Text>{t(join(org.street, [org.postal_code, org.postal_city].filter(Boolean).join(' ')))}</Text>
            <Text>{t(join(org.phone, org.email, org.website))}</Text>
          </View>
          <View style={{ alignItems: 'flex-end' }}>
            {org.business_id && <Text>Y-tunnus {org.business_id}</Text>}
            {org.iban && <Text>{t(`IBAN ${org.iban}${org.bic ? ` · BIC ${org.bic}` : ''}`)}</Text>}
            <Text render={({ pageNumber, totalPages }) => `Sivu ${pageNumber}/${totalPages}`} />
          </View>
        </View>
      </Page>
    </Document>
  )
}

function lineNet(l: QuoteLine) {
  return Math.round(l.qty * l.unit_price * (1 - (l.discount_pct ?? 0) / 100) * 100) / 100
}

type Parts = { org: DocOrg; q: QuoteData; brand: string; meta: string[] }

/** Tarjouksen kehys pohjan mukaan. Klassinen käyttää samaa kehystä kuin huoltoraportti. */
function QuoteShell({ design, org, q, brand, meta, children }: Parts & { design: QuoteDesign; children: ReactNode }) {
  const s = stylesFor(org.fonts)
  const F = org.fonts ?? HELVETICA
  if (design === 'klassinen') {
    return (
      <DocumentShell org={org} title="TARJOUS" meta={meta}>
        {children}
      </DocumentShell>
    )
  }
  const side = design === 'sivupalkki'
  const serif = design === 'perinteinen'
  const font = serif && !org.fonts ? 'Times-Roman' : F.regular
  const bold = serif && !org.fonts ? 'Times-Bold' : F.bold
  const logo = org.logo ? <Image src={org.logo} style={s.logo} /> : null
  const address = join(org.street, [org.postal_code, org.postal_city].filter(Boolean).join(' '))
  const pageStyle = [
    s.page,
    { fontFamily: font },
    design === 'moderni' ? { paddingTop: 0 } : {},
    design === 'pelkistetty' ? { paddingTop: 52, paddingHorizontal: 56 } : {},
    serif ? { fontSize: 10.5 } : {},
    side ? { paddingLeft: 196, paddingBottom: 44 } : {},
  ]
  return (
    <Document title={`TARJOUS – ${org.name}`} author={org.name} creator={org.name}>
      <Page size="A4" style={pageStyle}>
        {design === 'moderni' && (
          <>
            <View style={{ height: 26 }} fixed />
            <View style={{ marginTop: -26, marginHorizontal: -40, marginBottom: 22, paddingHorizontal: 40, paddingVertical: 24, backgroundColor: brand, color: '#ffffff', flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', lineHeight: 1.35 }}>
              {logo ? <View style={{ backgroundColor: '#ffffff', borderRadius: 6, padding: 8 }}>{logo}</View> : <Text style={{ fontSize: 17, fontFamily: bold, maxWidth: 280 }}>{t(org.name)}</Text>}
              <View>
                <Text style={{ fontSize: 24, lineHeight: 1.2, fontFamily: bold, textAlign: 'right' }}>Tarjous</Text>
                {meta.map((m) => (
                  <Text key={m} style={{ textAlign: 'right' }}>
                    {t(m)}
                  </Text>
                ))}
              </View>
            </View>
          </>
        )}
        {design === 'pelkistetty' && (
          <View style={{ marginBottom: 34, lineHeight: 1.35 }}>
            {logo ?? <Text style={{ fontSize: 11, fontFamily: bold }}>{t(org.name)}</Text>}
            <Text style={{ fontSize: 26, lineHeight: 1.2, marginTop: 26, color: brand }}>Tarjous</Text>
            <Text style={s.muted}>{t(meta.join('   |   '))}</Text>
          </View>
        )}
        {serif && (
          <View style={{ alignItems: 'center', marginBottom: 20, lineHeight: 1.35 }}>
            {logo ?? <Text style={{ fontSize: 17, fontFamily: bold }}>{t(org.name)}</Text>}
            {address ? <Text style={[s.muted, { marginTop: 4 }]}>{t(address)}</Text> : null}
            <View style={{ alignSelf: 'stretch', borderTopWidth: 1.5, borderBottomWidth: 0.5, borderColor: brand, height: 4, marginTop: 10, marginBottom: 12 }} />
            <Text style={{ fontSize: 20, lineHeight: 1.2, fontFamily: bold, letterSpacing: 3, color: brand }}>TARJOUS</Text>
            <Text style={{ marginTop: 4 }}>{t(meta.join(' - '))}</Text>
          </View>
        )}
        {side && (
          <View style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: 168, backgroundColor: brand, color: '#ffffff', padding: 20, paddingTop: 36 }} fixed>
            {org.logo ? (
              <View style={{ backgroundColor: '#ffffff', borderRadius: 6, padding: 8, marginBottom: 18 }}>
                <Image src={org.logo} style={{ maxHeight: 44, maxWidth: 110, objectFit: 'contain' }} />
              </View>
            ) : (
              <Text style={{ fontSize: 14, fontFamily: bold, marginBottom: 18 }}>{t(org.name)}</Text>
            )}
            <SideBlock bold={bold} label="Tarjous">{meta}</SideBlock>
            <SideBlock bold={bold} label="Asiakas">{[q.customer?.name, q.customer?.address, q.customer?.city]}</SideBlock>
            <SideBlock bold={bold} label="Kohde">{[q.address, q.city]}</SideBlock>
            <SideBlock bold={bold} label={org.name}>
              {[org.street, [org.postal_code, org.postal_city].filter(Boolean).join(' '), org.phone, org.email, org.website, org.business_id && `Y-tunnus ${org.business_id}`, org.iban && `IBAN ${org.iban}`, org.bic && `BIC ${org.bic}`]}
            </SideBlock>
          </View>
        )}
        <View style={s.body}>{children}</View>
        {side ? (
          <Text style={{ position: 'absolute', bottom: 20, right: 40, fontSize: 7.5, color: '#64748b' }} fixed render={({ pageNumber, totalPages }) => `Sivu ${pageNumber}/${totalPages}`} />
        ) : (
          <View style={[s.footer, design === 'pelkistetty' ? { left: 56, right: 56, borderTopWidth: 0 } : {}, serif ? { fontSize: 8.5 } : {}]} fixed>
            <View>
              <Text style={{ fontFamily: bold, color: '#334155' }}>{t(org.name)}</Text>
              <Text>{t(address)}</Text>
              <Text>{t(join(org.phone, org.email, org.website))}</Text>
            </View>
            <View style={{ alignItems: 'flex-end' }}>
              {org.business_id && <Text>Y-tunnus {org.business_id}</Text>}
              {org.iban && <Text>{t(`IBAN ${org.iban}${org.bic ? ` · BIC ${org.bic}` : ''}`)}</Text>}
              <Text render={({ pageNumber, totalPages }) => `Sivu ${pageNumber}/${totalPages}`} />
            </View>
          </View>
        )}
      </Page>
    </Document>
  )
}

function SideBlock({ bold, label, children }: { bold: string; label: string; children: (string | null | undefined | false | '')[] }) {
  const rows = children.filter((x): x is string => !!x)
  if (!rows.length) return null
  return (
    <View style={{ marginBottom: 16, fontSize: 8.5, lineHeight: 1.35 }}>
      <Text style={{ fontFamily: bold, marginBottom: 2 }}>{t(label)}</Text>
      {rows.map((r, i) => (
        <Text key={i}>{t(r)}</Text>
      ))}
    </View>
  )
}

export function QuoteDocument({ org, q, design = 'klassinen' }: { org: DocOrg; q: QuoteData; design?: QuoteDesign }) {
  const s = stylesFor(org.fonts)
  const F = org.fonts ?? HELVETICA
  const brand = accessibleBrand(org.brand_color).color
  const net = q.lines.reduce((a, l) => a + lineNet(l), 0)
  const vatByRate = new Map<number, number>()
  for (const l of q.lines) vatByRate.set(l.vat_rate, (vatByRate.get(l.vat_rate) ?? 0) + Math.round(((lineNet(l) * l.vat_rate) / 100) * 100) / 100)
  const vat = [...vatByRate.values()].reduce((a, b) => a + b, 0)
  const hasDiscount = q.lines.some((l) => Number(l.discount_pct) > 0)
  const labor = q.lines.filter((l) => l.kind === 'labor').reduce((a, l) => a + lineNet(l) * (1 + l.vat_rate / 100), 0)
  const bold = design === 'perinteinen' && !org.fonts ? 'Times-Bold' : F.bold
  const modern = design === 'moderni'
  const grid = design === 'perinteinen'
  const narrow = design === 'sivupalkki'
  const pad = modern ? { paddingHorizontal: 6 } : {}
  const g = grid ? { borderRightWidth: 0.5, borderRightColor: '#94a3b8', paddingHorizontal: 5, paddingVertical: 3 } : {}
  const right = { textAlign: 'right' as const }
  const col = {
    desc: { flex: 1, ...g },
    qty: { width: narrow ? 48 : 60, ...right, ...g },
    price: { width: narrow ? 58 : 64, ...right, ...g },
    disc: { width: narrow ? 32 : 40, ...right, ...g },
    sum: { width: narrow ? 62 : 74, ...right, ...g, borderRightWidth: 0 },
  }
  const head = modern
    ? { backgroundColor: brand, color: '#ffffff', borderBottomWidth: 0, paddingVertical: 5, ...pad }
    : grid
      ? { borderWidth: 0.5, borderColor: '#94a3b8', backgroundColor: '#f1f5f9', paddingBottom: 0 }
      : { borderBottomColor: brand, ...(design === 'pelkistetty' ? { borderBottomWidth: 0.7 } : {}) }
  const rowStyle = (i: number) =>
    modern
      ? { borderBottomWidth: 0, paddingVertical: 5, backgroundColor: i % 2 ? '#f1f5f9' : '#ffffff', ...pad }
      : grid
        ? { borderWidth: 0.5, borderTopWidth: 0, borderColor: '#94a3b8', paddingVertical: 0 }
        : design === 'pelkistetty'
          ? { paddingVertical: 6 }
          : {}
  const meta = [q.revision ? `Versio ${q.revision}` : 'LUONNOS', `Päivämäärä ${date(q.date)}`, `Voimassa ${date(q.valid_until)} asti`]
  return (
    <QuoteShell design={design} org={org} q={q} brand={brand} meta={meta}>
      {!narrow && (
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 16 }}>
          <View style={{ maxWidth: 240 }}>
            <Text style={s.muted}>Asiakas</Text>
            <Text style={{ fontFamily: bold }}>{t(q.customer?.name)}</Text>
            <Text>{t(join(q.customer?.address, q.customer?.city))}</Text>
          </View>
          {(q.address || q.city) && (
            <View style={{ maxWidth: 240 }}>
              <Text style={s.muted}>Kohde</Text>
              <Text>{t(join(q.address, q.city))}</Text>
            </View>
          )}
        </View>
      )}
      <Text style={[s.h1, { fontFamily: bold }, narrow ? { fontSize: 17, lineHeight: 1.2, color: brand, marginBottom: 8 } : {}]}>{t(q.title)}</Text>
      {q.description ? <Text style={{ marginBottom: 12 }}>{t(q.description)}</Text> : null}
      <View style={[s.th, { fontFamily: bold }, head]}>
        <Text style={col.desc}>Kuvaus</Text>
        <Text style={col.qty}>Määrä</Text>
        <Text style={col.price}>À-hinta</Text>
        {hasDiscount && <Text style={col.disc}>Ale</Text>}
        <Text style={col.sum}>Yhteensä</Text>
      </View>
      {q.lines.map((l, i) => (
        <View key={i} style={[s.row, rowStyle(i)]} wrap={false}>
          <Text style={col.desc}>{t(l.description)}</Text>
          <Text style={col.qty}>{t(`${num(l.qty)} ${l.unit}`)}</Text>
          <Text style={col.price}>{eur(l.unit_price)}</Text>
          {hasDiscount && <Text style={col.disc}>{l.discount_pct ? `${num(l.discount_pct)} %` : ''}</Text>}
          <Text style={col.sum}>{eur(lineNet(l))}</Text>
        </View>
      ))}
      <View style={{ marginLeft: 'auto', width: 220, marginTop: 10 }} wrap={false}>
        <View style={pad}>
          <Row label="Veroton yhteensä" value={eur(net)} />
          {[...vatByRate.entries()].map(([rate, v]) => (
            <Row key={rate} label={`ALV ${num(rate)} %`} value={eur(v)} />
          ))}
        </View>
        <View
          style={[
            { flexDirection: 'row', justifyContent: 'space-between', marginTop: 4 },
            modern ? { backgroundColor: brand, color: '#ffffff', borderRadius: 4, paddingVertical: 7, paddingHorizontal: 8 } : { borderTopWidth: design === 'pelkistetty' ? 0.7 : 1.2, borderTopColor: brand, paddingTop: 4 },
          ]}
        >
          <Text style={{ fontFamily: bold, fontSize: modern ? 12 : 11 }}>Yhteensä</Text>
          <Text style={{ fontFamily: bold, fontSize: modern ? 12 : 11 }}>{eur(net + vat)}</Text>
        </View>
        {labor > 0 && <Text style={[s.muted, { marginTop: 4, fontSize: 8 }]}>{t(`Kotitalousvähennykseen oikeuttava työn osuus ${eur(labor)} (sis. alv)`)}</Text>}
      </View>
      {org.quote_terms ? (
        <View wrap={false}>
          <Text style={[s.h2, { fontFamily: bold }]}>Ehdot</Text>
          <Text>{t(org.quote_terms)}</Text>
        </View>
      ) : null}
      {org.quote_signer_name ? (
        <View style={{ marginTop: 22 }} wrap={false}>
          <Text>Ystävällisin terveisin</Text>
          <Text style={{ fontFamily: bold, marginTop: 8 }}>{t(org.quote_signer_name)}</Text>
          {org.quote_signer_title ? <Text>{t(org.quote_signer_title)}</Text> : null}
          <Text>{t(org.name)}</Text>
        </View>
      ) : null}
    </QuoteShell>
  )
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
      <Text>{t(label)}</Text>
      <Text>{value}</Text>
    </View>
  )
}

function Bullets({ s, title, items }: { s: Styles; title: string; items: string[] }) {
  if (!items.length) return null
  return (
    <View wrap={false}>
      <Text style={s.h2}>{t(title)}</Text>
      {items.map((x, i) => (
        <View key={i} style={s.bullet}>
          <Text style={{ width: 10 }}>-</Text>
          <Text style={{ flex: 1 }}>{t(x)}</Text>
        </View>
      ))}
    </View>
  )
}

export function ServiceReportDocument({ org, r }: { org: DocOrg; r: ReportData }) {
  const s = stylesFor(org.fonts)
  const F = org.fonts ?? HELVETICA
  const brand = accessibleBrand(org.brand_color).color
  const h = Math.floor(r.minutes / 60)
  const m = r.minutes % 60
  return (
    <DocumentShell org={org} title="HUOLTORAPORTTI" meta={[`Päivämäärä ${date(r.date)}`, `Versio ${r.version}`]}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 14 }}>
        <View>
          <Text style={s.muted}>Asiakas</Text>
          <Text style={{ fontFamily: F.bold }}>{t(r.customer)}</Text>
          <Text>{t(join(r.address, r.city))}</Text>
        </View>
        <View style={{ alignItems: 'flex-end' }}>
          <Text style={s.muted}>Tekijät</Text>
          <Text>{t(r.workers.join(', ') || '-')}</Text>
          {r.minutes > 0 && <Text>{t(`Työaika ${h} h ${m} min`)}</Text>}
        </View>
      </View>
      <Text style={s.h1}>{t(r.title)}</Text>
      {r.summary ? <Text style={{ marginBottom: 6 }}>{t(r.summary)}</Text> : null}
      <Bullets s={s} title="Tehdyt toimenpiteet" items={r.actions} />
      {r.materials.length > 0 && (
        <View>
          <Text style={s.h2}>Käytetyt tarvikkeet</Text>
          <View style={[s.th, { borderBottomColor: brand }]}>
            <Text style={{ flex: 1 }}>Tarvike</Text>
            <Text style={{ width: 80, textAlign: 'right' }}>Määrä</Text>
          </View>
          {r.materials.map((x, i) => (
            <View key={i} style={s.row} wrap={false}>
              <Text style={{ flex: 1 }}>{t(x.description)}</Text>
              <Text style={{ width: 80, textAlign: 'right' }}>{t(`${num(x.qty)} ${x.unit}`)}</Text>
            </View>
          ))}
        </View>
      )}
      <Bullets s={s} title="Havainnot ja poikkeamat" items={r.issues} />
      <Bullets s={s} title="Suositellut jatkotoimenpiteet" items={r.follow_up} />
      {r.customer_notes ? (
        <View wrap={false}>
          <Text style={s.h2}>Asiakkaalle</Text>
          <Text>{t(r.customer_notes)}</Text>
        </View>
      ) : null}
      {!r.summary && !r.actions.length && r.raw ? (
        <View>
          <Text style={s.h2}>Raportti</Text>
          <Text>{t(r.raw)}</Text>
        </View>
      ) : null}
      {r.photos.length > 0 && (
        <View>
          <Text style={s.h2}>Kuvat</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
            {r.photos.map((p, i) => (
              <View key={i} style={s.photoBox} wrap={false}>
                <Image src={p.src} style={s.photo} />
                {p.caption ? <Text style={{ fontSize: 8, marginTop: 2 }}>{t(p.caption)}</Text> : null}
              </View>
            ))}
          </View>
        </View>
      )}
      {org.report_footer ? <Text style={[s.muted, { marginTop: 16 }]}>{t(org.report_footer)}</Text> : null}
    </DocumentShell>
  )
}

export async function renderPdf(el: ReactElement): Promise<Blob> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return pdf(el as any).toBlob()
}
