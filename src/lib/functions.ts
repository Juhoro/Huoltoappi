import { supabase } from './supabase'

/**
 * Edge Function -kutsu, joka yrittää tilapäisen palvelinvirheen (5xx, esim. kylmäkäynnistys tai
 * resurssiraja) jälkeen kerran uudelleen. Käytä vain idempotenteille kutsuille: toisto ei saa
 * aiheuttaa tuplavaikutusta (esim. lähetys idempotency-avaimella, tallennus, luku).
 */
export async function invokeIdempotent<T = unknown>(fn: string, body: Record<string, unknown> | FormData) {
  let res = await supabase.functions.invoke<T>(fn, { body })
  for (let attempt = 1; attempt <= 2 && res.error && ((res.error as { context?: Response }).context?.status ?? 0) >= 500; attempt++) {
    await new Promise((r) => setTimeout(r, 1200 * attempt))
    res = await supabase.functions.invoke<T>(fn, { body })
  }
  return res
}
