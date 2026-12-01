import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2.119.0'

export const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

export function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })
}

export function fail(message: string, status = 400) {
  return json({ error: message }, status)
}

const URL_ = Deno.env.get('SUPABASE_URL')!
const ANON = Deno.env.get('SUPABASE_ANON_KEY') ?? Deno.env.get('SUPABASE_PUBLISHABLE_KEY') ?? ''
const SERVICE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? Deno.env.get('SUPABASE_SECRET_KEY') ?? ''

/** Palvelinavain: vain Edge Functionissa, ei koskaan selaimeen. */
export function adminClient(): SupabaseClient {
  return createClient(URL_, SERVICE, { auth: { persistSession: false } })
}

/**
 * Kutsujan tunnistus. Palauttaa käyttäjän oikeuksilla toimivan clientin (RLS pätee) ja
 * käyttäjän id:n. Organisaatio tarkistetaan aina tietokannasta, ei luoteta pyynnön arvoon.
 */
export async function requireUser(req: Request) {
  const auth = req.headers.get('Authorization') ?? ''
  const client = createClient(URL_, ANON, { global: { headers: { Authorization: auth } }, auth: { persistSession: false } })
  const { data, error } = await client.auth.getUser(auth.replace(/^Bearer\s+/i, ''))
  if (error || !data.user) throw new HttpError('Kirjaudu sisään', 401)
  return { client, userId: data.user.id }
}

export type Perm = 'member' | 'admin' | 'quote' | 'dispatch' | 'office' | 'field' | 'platform'
const PERM_RPC: Record<Perm, string> = {
  member: 'is_member',
  admin: 'is_admin',
  quote: 'can_quote',
  dispatch: 'can_dispatch',
  office: 'is_office',
  field: 'is_field',
  platform: 'is_platform_admin',
}

/**
 * Oikeustarkistus samoilla SQL-apureilla kuin RLS: yritys, moduulilisenssi ja rooli.
 * Useampi oikeus = riittää, että jokin niistä täyttyy.
 */
export async function requirePerm(client: SupabaseClient, orgId: string, ...perms: Perm[]) {
  if (perms.length === 0) perms = ['member']
  for (const perm of perms) {
    const { data } = await client.rpc(PERM_RPC[perm], perm === 'platform' ? {} : { p_org: orgId })
    if (data === true) return
  }
  throw new HttpError('Ei oikeutta tai moduuli ei ole käytössä', 403)
}

export const FEATURE_PLAN: Record<string, string> = {
  branding: 'Pro',
  own_mail: 'Pro',
  online_acceptance: 'Pro',
  channels_netlify: 'Pro',
  channels_email: 'Pro',
  word_template: 'Brändi',
  own_domain: 'Brändi',
}

/** Pakettiin sidottu ominaisuus. Tarkistetaan aina palvelimella, ei vain valikoissa. */
export async function requireFeature(client: SupabaseClient, orgId: string, feature: string) {
  const { data } = await client.rpc('has_feature', { p_org: orgId, p_feature: feature })
  if (data !== true) throw new HttpError(`Ominaisuus kuuluu ${FEATURE_PLAN[feature] ?? 'laajempaan'}-pakettiin. Pääkäyttäjä voi pyytää päivitystä asetuksista.`, 403)
}

/** Palvelinavaimella: onko yrityksellä ominaisuus (esim. brändätty sähköposti tai julkinen sivu). */
export async function orgHasFeature(db: SupabaseClient, orgId: string, feature: string): Promise<boolean> {
  const { data } = await db.rpc('has_feature', { p_org: orgId, p_feature: feature })
  return data === true
}

export class HttpError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message)
  }
}

/** Yhteinen käsittelijä: CORS, POST-tarkistus ja virheiden muotoilu. */
export function handler(fn: (req: Request, body: Record<string, unknown>) => Promise<Response>) {
  return async (req: Request) => {
    if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
    if (req.method !== 'POST') return fail('Vain POST', 405)
    try {
      const body = (await req.json().catch(() => ({}))) as Record<string, unknown>
      return await fn(req, body)
    } catch (e) {
      if (e instanceof HttpError) return fail(e.message, e.status)
      console.error(e)
      return fail('Palvelinvirhe', 500)
    }
  }
}

/** Kuten handler, mutta runkoa ei jäsennetä (multipart, binääri). */
export function rawHandler(fn: (req: Request) => Promise<Response>) {
  return async (req: Request) => {
    if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
    if (req.method !== 'POST') return fail('Vain POST', 405)
    try {
      return await fn(req)
    } catch (e) {
      if (e instanceof HttpError) return fail(e.message, e.status)
      console.error(e)
      return fail('Palvelinvirhe', 500)
    }
  }
}

/**
 * Selaimen tavoittama osoite tallennustilan URL:lle. Paikallisesti funktiot näkevät Supabasen
 * sisäisen osoitteen (http://kong:8000), jota selain ei tavoita.
 */
export function publicUrl(u: string): string {
  const pub = Deno.env.get('PUBLIC_SUPABASE_URL') ?? (URL_.includes('kong') ? 'http://127.0.0.1:44321' : URL_)
  return u.replace(/^https?:\/\/[^/]+/, pub.replace(/\/$/, ''))
}

/** SHA-256 heksana (dokumenttien eheys, tokenit). */
export async function sha256Hex(data: Uint8Array | string): Promise<string> {
  const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : data
  const hash = await crypto.subtle.digest('SHA-256', bytes)
  return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

/** Kutsujan IP:n tiiviste (ei tallenneta selväkielisenä). */
export async function ipHash(req: Request): Promise<string> {
  const ip = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? req.headers.get('x-real-ip') ?? 'unknown'
  return (await sha256Hex(`${ip}|${Deno.env.get('SUPABASE_URL')}`)).slice(0, 32)
}

export function str(v: unknown, max: number): string {
  return typeof v === 'string' ? v.trim().slice(0, max) : ''
}
