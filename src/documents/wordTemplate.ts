// Word-pohjan tarkistus ja täyttö selaimessa (docxtemplater). Palvelin saa valmiin .docx:n ja
// tekee vain PDF-muunnoksen (Gotenberg) sekä muuttumattoman tallennuksen. Ladataan vain tarvittaessa.
import Docxtemplater from 'docxtemplater'
import PizZip from 'pizzip'
import { KNOWN, LINE_TAGS, SAMPLE, suggestTag, templateData, type OrgInfo, type Snapshot } from '../../supabase/functions/_shared/templateData'

export type TemplateCheck = { tags: string[]; errors: string[]; warnings: string[] }

const decode = (t: string) => t.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&')

function open(bytes: Uint8Array) {
  if (bytes.length < 4 || bytes[0] !== 0x50 || bytes[1] !== 0x4b) throw new Error('Tiedosto ei ole Word-tiedosto (.docx).')
  try {
    return new PizZip(bytes)
  } catch {
    throw new Error('Word-tiedostoa ei voitu avata. Tallenna se Wordissa muodossa .docx.')
  }
}

/** Pohjan teksti (myös ylä- ja alatunnisteet). Word pilkkoo tekstiä osiin: yhdistetään ne. */
function templateText(zip: PizZip): string {
  return Object.keys(zip.files)
    .filter((n) => /^word\/(document|header\d*|footer\d*)\.xml$/.test(n))
    .map((n) => [...zip.file(n)!.asText().matchAll(/<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>/g)].map((m) => decode(m[1])).join(''))
    .join('\n')
}

/** Rakennevirheet (sulkematon {#rivit} …), tuntemattomat paikkamerkit ja kirjoitusvirheehdotukset. */
export function inspectTemplate(bytes: Uint8Array): TemplateCheck {
  const zip = open(bytes)
  if (!zip.file('word/document.xml')) return { tags: [], errors: ['Tiedostosta puuttuu Word-dokumentti.'], warnings: [] }
  try {
    new Docxtemplater(new PizZip(bytes), { paragraphLoop: true, linebreaks: true })
  } catch (e) {
    const list = ((e as { properties?: { errors?: { properties?: { explanation?: string } }[] } }).properties?.errors ?? []) as { properties?: { explanation?: string } }[]
    const errors = list.map((x) => x.properties?.explanation ?? 'Virhe pohjassa')
    return { tags: [], errors: errors.length ? errors : [(e as Error).message], warnings: [] }
  }
  const tags = new Set<string>()
  const warnings: string[] = []
  const stack: string[] = []
  for (const m of templateText(zip).matchAll(/\{([#/^]?)\s*([^{}]+?)\s*\}/g)) {
    const [, kind, name] = m
    if (kind === '/') {
      stack.pop()
      continue
    }
    tags.add(name)
    if (kind === '#' || kind === '^') {
      stack.push(name)
      continue
    }
    // {kuvaus} on sekä tarjouksen kuvaus että rivin kuvaus silmukassa.
    if (LINE_TAGS.includes(name) && name !== 'kuvaus' && stack.length === 0) warnings.push(`{${name}} on rivin kenttä: sen pitää olla silmukan {#rivit}…{/rivit} sisällä.`)
  }
  for (const t of tags) {
    if (KNOWN.has(t)) continue
    const s = suggestTag(t)
    warnings.push(s ? `{${t}} – tuntematon paikkamerkki. Tarkoititko {${s}}?` : `{${t}} – tuntematon paikkamerkki, jää tyhjäksi.`)
  }
  return { tags: [...tags], errors: [], warnings }
}

/** Täyttää pohjan. Tuntemattomat paikkamerkit jäävät tyhjiksi. */
export function fillTemplate(bytes: Uint8Array, snapshot: Snapshot, org: OrgInfo, revision: number): Blob {
  const doc = new Docxtemplater(open(bytes), { paragraphLoop: true, linebreaks: true, nullGetter: () => '' })
  doc.render(templateData(snapshot, org, revision))
  return doc.getZip().generate({ type: 'blob', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', compression: 'DEFLATE' }) as Blob
}

export const fillSample = (bytes: Uint8Array, org: OrgInfo) => fillTemplate(bytes, SAMPLE, org, 1)
