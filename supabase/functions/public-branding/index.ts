// Kirjautumissivun brändi osoitteen perusteella (alidomain tai oma domain).
// Palauttaa vain nimen, värin ja kuvien osoitteet – ei tunnisteita eikä yhteystietoja.
import { adminClient, corsHeaders, handler, publicUrl, str } from '../_shared/http.ts'

Deno.serve(
  handler(async (_req, body) => {
    const host = str(body.host, 253).toLowerCase()
    const empty = new Response(JSON.stringify(null), { headers: { ...corsHeaders, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } })
    if (!host || !/^[a-z0-9.-]+$/.test(host)) return empty
    const db = adminClient()
    const { data } = await db.rpc('_branding_by_host', { p_host: host })
    const b = (Array.isArray(data) ? data[0] : data) as { name: string; logo_path: string | null; icon_path: string | null; brand_color: string; font: string } | undefined
    if (!b) return empty
    const url = (p: string | null) => (p ? publicUrl(db.storage.from('branding').getPublicUrl(p).data.publicUrl) : null)
    return new Response(JSON.stringify({ name: b.name, brand_color: b.brand_color, font: b.font, logo_url: url(b.logo_path), icon_url: url(b.icon_path) }), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json', 'Cache-Control': 'private, max-age=60', Vary: 'Host, Origin' },
    })
  }),
)
