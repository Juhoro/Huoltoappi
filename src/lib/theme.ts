// Yrityskohtainen väriteema. Yksi perusväri -> brand-50…700 (johdetaan CSS:ssä color-mixillä).
// Luettavuus: väri tummennetaan, kunnes kontrasti valkoista vasten on vähintään 4.5:1 (WCAG AA),
// koska brändiväriä käytetään linkeissä ja napeissa valkoisella pohjalla.

export const DEFAULT_BRAND = '#0e7490'

export function hexToRgb(hex: string): [number, number, number] | null {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim())
  if (!m) return null
  const n = parseInt(m[1], 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}

const toHex = (rgb: [number, number, number]) => '#' + rgb.map((c) => Math.round(c).toString(16).padStart(2, '0')).join('')

function luminance([r, g, b]: [number, number, number]) {
  const ch = (c: number) => {
    const s = c / 255
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * ch(r) + 0.7152 * ch(g) + 0.0722 * ch(b)
}

export function contrast(a: string, b: string): number {
  const ra = hexToRgb(a)
  const rb = hexToRgb(b)
  if (!ra || !rb) return 1
  const [l1, l2] = [luminance(ra), luminance(rb)].sort((x, y) => y - x)
  return Math.round(((l1 + 0.05) / (l2 + 0.05)) * 100) / 100
}

/** Tummentaa väriä, kunnes kontrasti taustaa vasten riittää. */
export function accessibleBrand(hex: string, background = '#ffffff', min = 4.5): { color: string; adjusted: boolean; ratio: number } {
  const rgb = hexToRgb(hex) ?? hexToRgb(DEFAULT_BRAND)!
  let cur: [number, number, number] = [...rgb]
  let ratio = contrast(toHex(cur), background)
  let steps = 0
  while (ratio < min && steps < 40) {
    cur = cur.map((c) => c * 0.92) as [number, number, number]
    ratio = contrast(toHex(cur), background)
    steps++
  }
  return { color: toHex(cur), adjusted: steps > 0, ratio }
}

/** Asettaa teeman sivulle. null palauttaa oletusteeman (esim. uloskirjautuessa). */
export function applyTheme(hex: string | null | undefined) {
  if (typeof document === 'undefined') return
  const root = document.documentElement
  if (!hex) {
    root.style.removeProperty('--brand')
    delete root.dataset.branded
    themeColorMeta('#0f172a')
    return
  }
  const { color } = accessibleBrand(hex)
  root.style.setProperty('--brand', color)
  root.dataset.branded = ''
  themeColorMeta(color)
}

/** Puhelimen selaimen / asennetun sovelluksen yläreunan väri. */
function themeColorMeta(color: string) {
  document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')?.setAttribute('content', color)
}

/** Vaihtaa selaimen välilehden ikonin (yrityksen ikoni tai oletus). */
export function applyFavicon(url: string | null) {
  if (typeof document === 'undefined') return
  for (const rel of ['icon', 'apple-touch-icon']) {
    let el = document.querySelector<HTMLLinkElement>(`link[rel="${rel}"]`)
    if (!el) {
      el = document.createElement('link')
      el.rel = rel
      document.head.appendChild(el)
    }
    if (!el.dataset.default) el.dataset.default = el.href
    el.href = url ?? el.dataset.default
    if (url) el.type = 'image/png'
  }
}
