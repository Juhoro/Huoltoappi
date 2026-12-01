import { invokeIdempotent } from './functions'
import { supabase } from './supabase'

/** Julkisen brändikuvan osoite (polku sisältää version, joten välimuisti on turvallinen). */
export const brandUrl = (path: string | null | undefined) => (path ? supabase.storage.from('branding').getPublicUrl(path).data.publicUrl : null)

export type PublicBranding = { name: string; brand_color: string; font?: string; logo_url: string | null; icon_url: string | null }

/** Kirjautumissivun brändi osoitteesta, esim. demo-huolto.localhost tai oma domain. */
export async function fetchPublicBranding(host = location.hostname): Promise<PublicBranding | null> {
  if (!host.includes('.') || /^[\d.]+$/.test(host)) return null
  try {
    const { data } = await invokeIdempotent('public-branding', { host })
    return (data as PublicBranding | null) ?? null
  } catch {
    return null
  }
}
