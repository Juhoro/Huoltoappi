import { describe, expect, it } from 'vitest'
import { imageInfo, validateBranding } from '../../supabase/functions/_shared/image'
import { accessibleBrand, contrast } from './theme'

function png(w: number, h: number, size = 64) {
  const b = new Uint8Array(size)
  b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52])
  new DataView(b.buffer).setUint32(16, w)
  new DataView(b.buffer).setUint32(20, h)
  return b
}
function jpeg(w: number, h: number) {
  // SOI, APP0 (len 16), SOF0 (len 17)
  const b = new Uint8Array(2 + 18 + 19)
  b.set([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10], 0)
  b.set([0xff, 0xc0, 0x00, 0x11, 0x08, h >> 8, h & 255, w >> 8, w & 255], 20)
  return b
}

describe('teema', () => {
  it('laskee WCAG-kontrastin', () => {
    expect(contrast('#000000', '#ffffff')).toBe(21)
    expect(contrast('#ffffff', '#ffffff')).toBe(1)
  })
  it('tummentaa liian vaalean värin luettavaksi', () => {
    const r = accessibleBrand('#ffe600')
    expect(r.adjusted).toBe(true)
    expect(r.ratio).toBeGreaterThanOrEqual(4.5)
    expect(accessibleBrand('#0e7490').adjusted).toBe(false)
  })
})

describe('brändikuvat', () => {
  it('tunnistaa PNG:n ja JPEG:n mitat tiedoston alusta', () => {
    expect(imageInfo(png(400, 120))).toEqual({ type: 'png', width: 400, height: 120 })
    expect(imageInfo(jpeg(800, 600))).toEqual({ type: 'jpeg', width: 800, height: 600 })
  })
  it('hylkää SVG:n ja muut tiedostot', () => {
    const svg = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>')
    expect(validateBranding('logo', svg)).toEqual({ error: expect.stringContaining('ei ole PNG') })
  })
  it('valvoo koon ja ikonin muodon', () => {
    expect('info' in validateBranding('logo', png(400, 120))).toBe(true)
    expect(validateBranding('logo', png(5000, 100))).toHaveProperty('error')
    expect(validateBranding('icon', png(400, 120))).toHaveProperty('error')
    expect(validateBranding('icon', jpeg(512, 512))).toHaveProperty('error')
    expect('info' in validateBranding('icon', png(512, 512))).toBe(true)
    expect(validateBranding('logo', png(100, 100, 2 * 1024 * 1024))).toHaveProperty('error')
  })
})
