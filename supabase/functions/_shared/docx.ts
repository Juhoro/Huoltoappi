// Word-tiedoston tarkistus ja PDF-muunnos (Gotenberg). Pohjan täyttö tehdään selaimessa
// (src/documents/wordTemplate.ts), jotta Edge Function pysyy kevyenä ja CPU-rajojen alla.
import { HttpError } from './http.ts'

const MAX = 5 * 1024 * 1024

/** .docx = ZIP-arkisto, jossa on word/document.xml. */
export function assertDocx(bytes: Uint8Array) {
  if (bytes.length === 0 || bytes.length > MAX) throw new HttpError('Tiedoston koko ei kelpaa (enintään 5 Mt).', 400)
  if (bytes[0] !== 0x50 || bytes[1] !== 0x4b || bytes[2] !== 0x03 || bytes[3] !== 0x04) throw new HttpError('Tiedosto ei ole Word-tiedosto (.docx).', 400)
  const head = new TextDecoder('latin1').decode(bytes.subarray(0, Math.min(bytes.length, 2_000_000)))
  if (!head.includes('word/document.xml')) throw new HttpError('Tiedostosta puuttuu Word-dokumentti.', 400)
}

/** .docx -> PDF Gotenbergillä (LibreOffice). */
export async function docxToPdf(docx: Uint8Array): Promise<Uint8Array> {
  const base = Deno.env.get('GOTENBERG_URL')
  if (!base) throw new HttpError('Word-pohjien PDF-palvelua ei ole otettu käyttöön tässä asennuksessa (GOTENBERG_URL).', 503)
  const form = new FormData()
  form.append('files', new Blob([docx], { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' }), 'tarjous.docx')
  const headers: Record<string, string> = {}
  const user = Deno.env.get('GOTENBERG_USER')
  if (user) headers.Authorization = `Basic ${btoa(`${user}:${Deno.env.get('GOTENBERG_PASSWORD') ?? ''}`)}`
  let res: Response
  try {
    res = await fetch(`${base.replace(/\/$/, '')}/forms/libreoffice/convert`, { method: 'POST', body: form, headers, signal: AbortSignal.timeout(120_000) })
  } catch {
    throw new HttpError('PDF-palvelu ei vastaa. Yritä hetken päästä uudelleen tai vaihda oletuspohjaan.', 503)
  }
  if (!res.ok) throw new HttpError(`PDF-muunnos epäonnistui (${res.status}). Tarkista pohja tai yritä uudelleen.`, 502)
  const pdf = new Uint8Array(await res.arrayBuffer())
  if (new TextDecoder().decode(pdf.subarray(0, 5)) !== '%PDF-') throw new HttpError('PDF-muunnos epäonnistui', 502)
  return pdf
}
