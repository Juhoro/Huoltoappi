// Asiakkaan brändätty tarjoussivu ilman kirjautumista. Tunnistus pelkällä tokenilla (ei evästeitä,
// joten CSRF ei ole mahdollinen). Vastaus käsitellään atomisesti tietokannassa: kerran per versio,
// vain nykyiseen versioon, ei vanhentuneeseen tarjoukseen.
import { adminClient, corsHeaders, fail, handler, HttpError, ipHash, json, orgHasFeature, publicUrl, str } from '../_shared/http.ts'

const ERR: Record<string, string> = {
  outdated: 'Tästä tarjouksesta on lähetetty uudempi versio. Avaa uusin sähköpostiin tullut linkki.',
  not_open: 'Tarjous on jo käsitelty.',
  expired: 'Tarjouksen voimassaolo on päättynyt. Ota yhteyttä lähettäjään.',
  name_required: 'Kirjoita nimesi.',
  no_document: 'Tarjouksen asiakirja puuttuu. Ota yhteyttä lähettäjään.',
  invalid_decision: 'Virheellinen vastaus.',
}

// Vastauksesta asiakkaalle näytettävät kentät (tapahtumatunniste, aika, versio, tarkiste).
const publicResponse = (r: Record<string, unknown> | null | undefined) =>
  r ? { id: r.id, revision: r.revision, decision: r.decision, responder_name: r.responder_name, note: r.note, responded_at: r.responded_at, document_sha256: r.document_sha256 } : null

type Line = { description: string; qty: number; unit: string; unit_price: number; vat_rate: number; discount_pct?: number; kind: string; sort?: number }

async function rateLimit(db: ReturnType<typeof adminClient>, ip: string, max: number) {
  const since = new Date(Date.now() - 10 * 60_000).toISOString()
  const { count } = await db.from('public_request_log').select('id', { count: 'exact', head: true }).eq('ip_hash', ip).gte('created_at', since)
  if ((count ?? 0) >= max) throw new HttpError('Liian monta pyyntöä. Yritä hetken kuluttua uudelleen.', 429)
  await db.from('public_request_log').insert({ ip_hash: ip })
}

Deno.serve(
  handler(async (req, body) => {
    if (!(req.headers.get('content-type') ?? '').includes('application/json')) return fail('Virheellinen pyyntö', 415)
    const token = str(body.token, 64)
    if (!/^[A-Za-z0-9_-]{43}$/.test(token)) throw new HttpError('Linkki ei ole voimassa', 404)
    const db = adminClient()
    const ip = await ipHash(req)
    const action = str(body.action, 10) || 'view'
    await rateLimit(db, ip, action === 'respond' ? 20 : 120)

    const { data } = await db.rpc('_quote_by_token', { p_token: token })
    const q = (Array.isArray(data) ? data[0] : data) as
      | { link_id: string; organization_id: string; quote_id: string; revision: number; current_revision: number; status: string; valid_until: string | null; snapshot: Record<string, unknown>; document_id: string | null; response: Record<string, unknown> | null }
      | undefined
    if (!q) throw new HttpError('Linkki ei ole voimassa', 404)

    if (action === 'respond') {
      const decision = str(body.decision, 10)
      const { data: res, error } = await db.rpc('customer_respond_quote', {
        p_token: token,
        p_decision: decision,
        p_name: str(body.name, 120),
        p_note: str(body.note, 2000),
        p_ip_hash: ip,
        p_user_agent: str(req.headers.get('user-agent'), 300),
      })
      if (error) return fail(ERR[error.message] ?? 'Vastausta ei voitu tallentaa.', 409)
      const r = res as { status: string; response: Record<string, unknown> }
      return json({ status: r.status, response: publicResponse(r.response) })
    }

    if (action === 'pdf') {
      if (!q.document_id) throw new HttpError('Asiakirjaa ei löydy', 404)
      const { data: doc } = await db.from('documents').select('storage_path').eq('id', q.document_id).single()
      const { data: signed } = await db.storage.from('documents').createSignedUrl(doc!.storage_path, 300, { download: `Tarjous-${q.revision}.pdf` })
      return json({ url: signed ? publicUrl(signed.signedUrl) : null })
    }

    // Avaus kirjataan (asiakas avasi tarjouksen), mutta korkeintaan kerran 10 minuutissa per IP.
    const since = new Date(Date.now() - 10 * 60_000).toISOString()
    const { count } = await db.from('quote_page_views').select('id', { count: 'exact', head: true }).eq('quote_id', q.quote_id).eq('ip_hash', ip).gte('viewed_at', since)
    if (!count) await db.from('quote_page_views').insert({ organization_id: q.organization_id, quote_id: q.quote_id, revision: q.revision, link_id: q.link_id, ip_hash: ip })

    const { data: org } = await db
      .from('organizations')
      .select('name, brand_color, font, logo_path, business_id, street, postal_code, postal_city, phone, email, website, quote_terms, quote_signer_name, quote_signer_title')
      .eq('id', q.organization_id)
      .single()
    // Aiemmin lähetetyt linkit toimivat aina; ilme vain, jos brändäys kuuluu pakettiin.
    const branded = await orgHasFeature(db, q.organization_id, 'branding')
    const { data: doc } = q.document_id ? await db.from('documents').select('sha256, size_bytes, created_at').eq('id', q.document_id).single() : { data: null }
    const snap = q.snapshot as { quote: Record<string, unknown>; customer: Record<string, unknown> | null; lines: Line[] }
    // Vain asiakkaalle kuuluvat tiedot: ei kustannuksia, katetta, hinnan lähdettä eikä sisäisiä tunnisteita.
    const lines = (snap.lines ?? []).map((l) => ({ description: l.description, qty: l.qty, unit: l.unit, unit_price: l.unit_price, vat_rate: l.vat_rate, discount_pct: l.discount_pct ?? 0, kind: l.kind }))
    const pick = (o: Record<string, unknown> | null, keys: string[]) => (o ? Object.fromEntries(keys.map((k) => [k, o[k] ?? null])) : null)
    return new Response(
      JSON.stringify({
        org: {
          ...org,
          brand_color: branded ? org?.brand_color : '#0e7490',
          logo_url: branded && org?.logo_path ? publicUrl(db.storage.from('branding').getPublicUrl(org.logo_path).data.publicUrl) : null,
          font: branded ? org?.font : 'system',
          logo_path: undefined,
        },
        quote: pick(snap.quote, ['title', 'description', 'address', 'city', 'valid_until', 'sent_at']),
        customer: pick(snap.customer, ['name', 'address', 'city']),
        lines,
        revision: q.revision,
        current_revision: q.current_revision,
        status: q.status,
        valid_until: q.valid_until,
        response: publicResponse(q.response),
        document: doc,
      }),
      { headers: { ...corsHeaders, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } },
    )
  }),
)
