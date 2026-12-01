// PDF:n tekstin luku selaimessa (ladataan vain tarvittaessa). Tiedosto ei lähde ulkopuoliseen palveluun.
import * as pdfjs from 'pdfjs-dist'
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import { tableFromPages, type PdfCell, type PdfTable } from './pdfTable'

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl

export async function readPdfTable(file: File, onProgress?: (done: number, total: number) => void): Promise<PdfTable> {
  const task = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) })
  try {
    const doc = await task.promise
    const pages: PdfCell[][] = []
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n)
      const text = await page.getTextContent()
      const cells: PdfCell[] = []
      for (const i of text.items) if ('str' in i) cells.push({ x: i.transform[4], y: i.transform[5], w: i.width, str: i.str })
      pages.push(cells)
      page.cleanup()
      onProgress?.(n, doc.numPages)
    }
    if (pages.every((p) => p.every((c) => !c.str.trim()))) throw new Error('PDF on skannattu kuva, eikä siinä ole luettavaa tekstiä. Pyydä tukulta Excel-, CSV- tai tekstimuotoinen PDF.')
    return tableFromPages(pages)
  } finally {
    await task.destroy()
  }
}

/** PDF:n ensimmäinen sivu kuvana (esikatselut). */
export async function pdfToImage(blob: Blob, width: number): Promise<string> {
  const task = pdfjs.getDocument({ data: new Uint8Array(await blob.arrayBuffer()) })
  try {
    const page = await (await task.promise).getPage(1)
    const viewport = page.getViewport({ scale: width / page.getViewport({ scale: 1 }).width })
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(viewport.width)
    canvas.height = Math.round(viewport.height)
    await page.render({ canvas, viewport }).promise
    return canvas.toDataURL('image/png')
  } finally {
    await task.destroy()
  }
}

/** PDF:n teksti yhtenä merkkijonona. */
export async function pdfText(blob: Blob): Promise<string> {
  const task = pdfjs.getDocument({ data: new Uint8Array(await blob.arrayBuffer()) })
  try {
    const doc = await task.promise
    let out = ''
    for (let n = 1; n <= doc.numPages; n++) for (const i of (await (await doc.getPage(n)).getTextContent()).items) if ('str' in i) out += i.str + ' '
    return out
  } finally {
    await task.destroy()
  }
}
