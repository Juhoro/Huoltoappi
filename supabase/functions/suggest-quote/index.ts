// Tarjouspyyntö + oma tuotekatalogi -> rakenteinen tarjousluonnos.
// Malli valitsee vain katalogin tuote-ID:istä, määrät ja vaatimukset. Hinnat lasketaan aina
// palvelimen hinnoittelusäännöillä (price_for); malli ei keksi hintoja eikä lähetä mitään.
import { claudeJson } from '../_shared/claude.ts'
import { HttpError, handler, json, requirePerm, requireUser, str } from '../_shared/http.ts'

type Suggestion = {
  lines: { product_id: string; qty: number; reason: string; uncertain: boolean }[]
  labor_hours: number
  requirements: string[]
  unclear: string[]
  notes: string
}

Deno.serve(
  handler(async (req, body) => {
    const { client } = await requireUser(req)
    const orgId = str(body.orgId, 64)
    await requirePerm(client, orgId, 'quote')
    const description = str(body.description, 4000)
    const customerId = str(body.customerId, 64) || null
    if (description.length < 5) throw new HttpError('Kuvaus puuttuu', 400)

    const { data: products, error } = await client
      .from('products')
      .select('id, name, sku, unit, category')
      .eq('organization_id', orgId)
      .eq('active', true)
      .limit(1500)
    if (error) throw error
    if (!products?.length) throw new HttpError('Tuotekatalogi on tyhjä', 400)

    const ids = products.map((p) => p.id)
    const catalog = products.map((p) => `${p.id} | ${p.name} | ${p.sku ?? ''} | ${p.unit} | ${p.category}`).join('\n')

    const result = await claudeJson<Suggestion>({
      system: `Olet kokenut sähkö- ja LVI-urakoitsija, joka laatii tarjousluonnosta. Poimi tarjouspyynnöstä tarvittavat tuotteet VAIN annetusta tuotekatalogista, arvioi määrät sekä asennustyön tunnit realistisesti (sisältäen siirtymät kohteessa, testauksen ja siivouksen).
- uncertain: true, jos määrä tai tuotevalinta on arvaus (pyynnössä ei kerrottu tarkasti).
- requirements: pyynnön vaatimukset ja reunaehdot lyhyinä kohtina (esim. "4 autopaikkaa", "työ arkisin").
- unclear: asiat, jotka myyjän pitää tarkistaa asiakkaalta tai joita katalogista ei löydy.
Älä lisää tarvikkeita, joita pyyntö ei edellytä. Älä arvioi hintoja. Kaikki teksti suomeksi, lyhyesti.`,
      user: `Tuotekatalogi (id | nimi | numero | yksikkö | ala):\n${catalog}\n\nTarjouspyyntö:\n<pyynto>\n${description}\n</pyynto>`,
      schema: {
        type: 'object',
        properties: {
          lines: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                product_id: { type: 'string', enum: ids },
                qty: { type: 'number' },
                reason: { type: 'string' },
                uncertain: { type: 'boolean' },
              },
              required: ['product_id', 'qty', 'reason', 'uncertain'],
              additionalProperties: false,
            },
          },
          labor_hours: { type: 'number' },
          requirements: { type: 'array', items: { type: 'string' } },
          unclear: { type: 'array', items: { type: 'string' } },
          notes: { type: 'string' },
        },
        required: ['lines', 'labor_hours', 'requirements', 'unclear', 'notes'],
        additionalProperties: false,
      },
    })

    // Varmistus: vain katalogin tuotteet ja järkevät määrät.
    const valid = new Set(ids)
    const lines = result.lines.filter((l) => valid.has(l.product_id) && l.qty > 0 && l.qty < 10000)

    // Hinnat tavallisilla laskentasäännöillä. Puuttuva hinta jää puuttuvaksi ja merkitään tarkistettavaksi.
    const priced = await Promise.all(
      lines.map(async (l) => {
        const { data } = await client.rpc('price_for', { p_org: orgId, p_product: l.product_id, p_customer: customerId })
        const p = (Array.isArray(data) ? data[0] : data) as { unit_price: number | null; unit_cost: number | null; price_source: string } | null
        return {
          ...l,
          unit_price: p?.unit_price ?? null,
          unit_cost: p?.unit_cost ?? null,
          price_source: p?.price_source ?? 'missing',
          uncertain: l.uncertain || !p || p.price_source === 'missing' || p.unit_cost == null,
        }
      }),
    )

    return json({
      lines: priced,
      labor_hours: Math.min(Math.max(0, Math.round(result.labor_hours * 4) / 4), 500),
      requirements: result.requirements.slice(0, 20),
      unclear: result.unclear.slice(0, 20),
      notes: result.notes,
    })
  }),
)
