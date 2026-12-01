// Kuvatiedoston tunnistus tiedoston alusta (magic bytes) ja mittojen luku.
// Puhdas TypeScript: testataan Vitestillä (src/lib/brandingFiles.test.ts).
// SVG:tä ei hyväksytä lainkaan, koska se voi sisältää skriptejä.

export type ImageInfo = { type: 'png' | 'jpeg' | 'webp'; width: number; height: number }

const u16be = (b: Uint8Array, i: number) => (b[i] << 8) | b[i + 1]
const u32be = (b: Uint8Array, i: number) => ((b[i] << 24) >>> 0) + (b[i + 1] << 16) + (b[i + 2] << 8) + b[i + 3]
const u16le = (b: Uint8Array, i: number) => b[i] | (b[i + 1] << 8)
const u24le = (b: Uint8Array, i: number) => b[i] | (b[i + 1] << 8) | (b[i + 2] << 16)

export function imageInfo(b: Uint8Array): ImageInfo | null {
  // PNG: 89 50 4E 47 0D 0A 1A 0A, IHDR leveys/korkeus tavuissa 16–23
  if (b.length > 24 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 && b[4] === 0x0d && b[5] === 0x0a) {
    return { type: 'png', width: u32be(b, 16), height: u32be(b, 20) }
  }
  // JPEG: FF D8 FF, mitat SOF-segmentistä
  if (b.length > 4 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) {
    let i = 2
    while (i + 9 < b.length) {
      if (b[i] !== 0xff) return null
      const marker = b[i + 1]
      const len = u16be(b, i + 2)
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
        return { type: 'jpeg', height: u16be(b, i + 5), width: u16be(b, i + 7) }
      }
      i += 2 + len
    }
    return null
  }
  // WEBP: RIFF....WEBP
  if (b.length > 30 && String.fromCharCode(...b.slice(0, 4)) === 'RIFF' && String.fromCharCode(...b.slice(8, 12)) === 'WEBP') {
    const chunk = String.fromCharCode(...b.slice(12, 16))
    if (chunk === 'VP8X') return { type: 'webp', width: u24le(b, 24) + 1, height: u24le(b, 27) + 1 }
    if (chunk === 'VP8 ') return { type: 'webp', width: u16le(b, 26) & 0x3fff, height: u16le(b, 28) & 0x3fff }
    if (chunk === 'VP8L') {
      const bits = b[21] | (b[22] << 8) | (b[23] << 16) | (b[24] << 24)
      return { type: 'webp', width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 }
    }
  }
  return null
}

export type BrandingKind = 'logo' | 'icon'
export const BRANDING_LIMITS = {
  logo: { maxBytes: 1024 * 1024, maxPx: 2000, types: ['png', 'jpeg', 'webp'] },
  icon: { maxBytes: 512 * 1024, maxPx: 1024, types: ['png'] },
} as const

/** Palauttaa virheviestin tai null, jos kuva kelpaa. */
export function validateBranding(kind: BrandingKind, bytes: Uint8Array): { error: string } | { info: ImageInfo } {
  const lim = BRANDING_LIMITS[kind]
  if (bytes.length > lim.maxBytes) return { error: `Tiedosto on liian suuri (enintään ${Math.round(lim.maxBytes / 1024)} kt).` }
  const info = imageInfo(bytes)
  if (!info) return { error: 'Tiedosto ei ole PNG-, JPEG- tai WebP-kuva.' }
  if (!(lim.types as readonly string[]).includes(info.type)) return { error: 'Ikonin pitää olla PNG-kuva.' }
  if (info.width < 16 || info.height < 16 || info.width > lim.maxPx || info.height > lim.maxPx) {
    return { error: `Kuvan koko ${info.width}×${info.height} px ei kelpaa (enintään ${lim.maxPx} px).` }
  }
  if (kind === 'icon' && (info.width !== info.height || info.width < 192)) return { error: 'Ikonin pitää olla neliö, vähintään 192×192 px.' }
  return { info }
}
