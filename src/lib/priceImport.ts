// Hinnastotiedoston vienti taustatarkistukseen (sama polku PDF:lle, Excelille ja CSV:lle).
import { uuid } from './format'
import { tableToCsv, type PdfTable } from './pdfTable'
import { supabase } from './supabase'

export const PRICE_ACCEPT = '.pdf,.csv,.txt,.xlsx,.xls'
export const isPdf = (f: File) => /\.pdf$/i.test(f.name)

/** PDF:stä luetut rivit viedään CSV:nä; muut tiedostot sellaisenaan. */
export function toUpload(file: File, pdf: PdfTable | null): File {
  if (!pdf) return file
  return new File([tableToCsv(pdf.rows)], file.name.replace(/\.pdf$/i, '.csv'), { type: 'text/csv' })
}

export async function startImport(orgId: string, listId: string, file: File, originalName: string): Promise<string> {
  const safe = file.name.normalize('NFD').replace(/[^\w.-]+/g, '_')
  const path = `${orgId}/${listId}/${uuid()}-${safe}`
  // Selain ei aina tunnista tyyppiä (esim. sähköpostista raahattu liite): päätellään päätteestä.
  const type = /\.(csv|txt)$/i.test(file.name) ? 'text/csv' : 'application/octet-stream'
  const up = await supabase.storage.from('price-lists').upload(path, file, { contentType: type })
  if (up.error) throw up.error
  const { data, error } = await supabase.rpc('start_price_list_import', { p_price_list_id: listId, p_file_path: path, p_file_name: isPdf({ name: originalName } as File) ? `${originalName} (luettu PDF:stä)` : originalName })
  if (error) throw error
  const r = data as { version_id: string; task_id: string }
  // Jos käynnistys katkeaa, hinnaston sivu käynnistää jumiutuneen tehtävän uudelleen.
  await supabase.functions.invoke('process-price-list', { body: { taskId: r.task_id } })
  return r.version_id
}
