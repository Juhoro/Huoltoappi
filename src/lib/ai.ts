// Edge Function -kutsut. AI on aina lisäominaisuus: virheessä palautetaan null ja
// käyttöliittymä jatkaa ilman ehdotusta.

import { supabase } from './supabase'

export type StructuredReport = {
  summary: string
  actions: string[]
  materials: { name: string; qty: string }[]
  issues: string[]
  follow_up: string[]
  customer_notes: string
}

export type ParsedRequest = {
  contact_name: string
  phone: string
  email: string
  address: string
  city: string
  description: string
  urgent: boolean
  uncertain_fields: string[]
}

export type QuoteSuggestion = {
  lines: {
    product_id: string
    qty: number
    reason: string
    uncertain: boolean
    /** Palvelimen hinnoittelusäännöillä (price_for), ei tekoälyn arvio. */
    unit_price: number | null
    unit_cost: number | null
    price_source: string
  }[]
  labor_hours: number
  requirements: string[]
  unclear: string[]
  notes: string
}

export type AiResult<T> = { ok: true; data: T } | { ok: false; reason: string }

const TIMEOUT_MS = 25_000

async function call<T>(fn: string, body: Record<string, unknown>, timeoutMs = TIMEOUT_MS): Promise<AiResult<T>> {
  try {
    // Aikaraja: kentällä ei jäädä odottamaan vastausta, jota ei tule (katkennut yhteys tai palvelu).
    const timeout = new Promise<{ data: null; error: Error }>((res) => setTimeout(() => res({ data: null, error: new Error('timeout') }), timeoutMs))
    const { data, error } = await Promise.race([supabase.functions.invoke(fn, { body }), timeout])
    if (error instanceof Error && error.message === 'timeout') return { ok: false, reason: 'Tekoälypalvelu ei vastannut ajoissa' }
    if (error) {
      let reason = 'Tekoälypalvelu ei vastannut'
      try {
        const ctx = (error as { context?: Response }).context
        const j = ctx ? await ctx.json() : null
        if (j?.error) reason = j.error
      } catch {
        /* ohitetaan */
      }
      return { ok: false, reason }
    }
    if (data?.error) return { ok: false, reason: data.error }
    return { ok: true, data: data as T }
  } catch {
    return { ok: false, reason: 'Ei yhteyttä tekoälypalveluun' }
  }
}

export const structureReport = (orgId: string, text: string, jobTitle: string) =>
  call<StructuredReport>('structure-report', { orgId, text, jobTitle })

export const parseRequest = (orgId: string, text: string) => call<ParsedRequest>('parse-request', { orgId, text })

export const suggestQuote = (orgId: string, description: string) =>
  call<QuoteSuggestion>('suggest-quote', { orgId, description })

export type SeenProduct = { label: string; qty: number; uncertain: boolean; need_index: number | null; exact: boolean; products: { id: string; name: string; sku: string | null; unit: string }[] }
/** Tukkuhaun valokuva -> tuote-ehdotukset. Kuvan käsittely kestää muita kutsuja kauemmin. */
export const recognizeProducts = (orgId: string, image: string, needs: string[]) => call<{ items: SeenProduct[] }>('recognize-products', { orgId, image, needs }, 60_000)

export const geocode = (address: string, city: string) =>
  call<{ lat: number; lng: number; display_name: string } | null>('geocode', { address, city })
