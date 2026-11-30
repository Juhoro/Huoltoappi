// Yrityksen valittavat fontit. Tiedostot tulevat sovelluksen mukana (@fontsource), joten selain ei
// hae mitään ulkopuolisesta palvelusta. Fontti ladataan vasta, kun sitä käytetään.
// Avaimet vastaavat organizations.font -rajoitetta.

export type FontKey = 'system' | 'inter' | 'roboto' | 'open-sans' | 'lato' | 'montserrat' | 'poppins' | 'nunito' | 'merriweather'

export const FONTS: { key: FontKey; name: string; text: string }[] = [
  { key: 'system', name: 'Oletus', text: 'Laitteen oma fontti' },
  { key: 'inter', name: 'Inter', text: 'Selkeä ja moderni' },
  { key: 'roboto', name: 'Roboto', text: 'Neutraali' },
  { key: 'open-sans', name: 'Open Sans', text: 'Helppolukuinen' },
  { key: 'lato', name: 'Lato', text: 'Pehmeä' },
  { key: 'montserrat', name: 'Montserrat', text: 'Leveä ja näyttävä' },
  { key: 'poppins', name: 'Poppins', text: 'Pyöreä' },
  { key: 'nunito', name: 'Nunito', text: 'Ystävällinen' },
  { key: 'merriweather', name: 'Merriweather', text: 'Perinteinen päätteellinen' },
]
export const FONT_SCALES: { value: number; label: string }[] = [
  { value: 0.94, label: 'Pieni' },
  { value: 1, label: 'Normaali' },
  { value: 1.1, label: 'Suuri' },
  { value: 1.2, label: 'Erittäin suuri' },
]

export const toFont = (v: string | null | undefined): FontKey => FONTS.find((f) => f.key === v)?.key ?? 'system'

const FILES = import.meta.glob<string>('/node_modules/@fontsource/{inter,roboto,open-sans,lato,montserrat,poppins,nunito,merriweather}/files/*-latin-{400,600,700}-normal.{woff,woff2}', {
  query: '?url',
  import: 'default',
})
const fileUrl = (key: FontKey, weight: number, ext: 'woff' | 'woff2') => FILES[`/node_modules/@fontsource/${key}/files/${key}-latin-${weight}-normal.${ext}`]?.()

/** PDF tarvitsee woff-tiedostot (tavallinen ja lihavoitu). */
export async function pdfFontFiles(key: FontKey): Promise<{ regular: string; bold: string } | null> {
  if (key === 'system') return null
  const [regular, bold] = await Promise.all([fileUrl(key, 400, 'woff'), fileUrl(key, 700, 'woff')])
  return regular && bold ? { regular, bold } : null
}

const family = (key: FontKey) => `hp-${key}`
const loading = new Map<FontKey, Promise<void>>()

/** Lataa fontin selaimeen. Epäonnistuessa käytetään laitteen omaa fonttia. */
export function loadFont(key: FontKey): Promise<void> {
  if (key === 'system') return Promise.resolve()
  const old = loading.get(key)
  if (old) return old
  const p = Promise.all(
    [400, 600, 700].map(async (w) => {
      const url = await fileUrl(key, w, 'woff2')
      if (!url) return
      const face = new FontFace(family(key), `url(${url}) format('woff2')`, { weight: String(w), display: 'swap' })
      document.fonts.add(await face.load())
    }),
  )
    .then(() => undefined)
    .catch(() => {
      loading.delete(key) // yritetään uudelleen seuraavalla kerralla
    })
  loading.set(key, p)
  return p
}

export const fontStack = (key: FontKey) => (key === 'system' ? "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif" : `'${family(key)}', ${key === 'merriweather' ? 'Georgia, serif' : 'system-ui, sans-serif'}`)

/** Asettaa sovelluksen fontin ja tekstin koon. Ilman arvoja palautetaan oletus. */
export function applyFont(key?: string | null, scale?: number | null) {
  const f = toFont(key)
  const root = document.documentElement
  root.style.setProperty('--app-font', fontStack(f))
  root.style.fontSize = scale && Number(scale) !== 1 ? `${Number(scale) * 100}%` : ''
  void loadFont(f)
}
