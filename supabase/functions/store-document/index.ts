// Tallentaa lukitun version PDF:n muuttumattomana. Palvelin laskee SHA-256:n ja koon itse.
// Sama versio palauttaa aina saman dokumentin: olemassa olevaa ei voi korvata.
import { adminClient, HttpError, json, rawHandler, requirePerm, requireUser, sha256Hex } from '../_shared/http.ts'

const MAX = 20 * 1024 * 1024

Deno.serve(
  rawHandler(async (req) => {
    const { client, userId } = await requireUser(req)
    const form = await req.formData().catch(() => null)
    if (!form) throw new HttpError('Lähetä dokumentti lomakkeena', 400)
    const entity = String(form.get('entity') ?? '')
    const entityId = String(form.get('entityId') ?? '')
    const revision = Number(form.get('revision'))
    const file = form.get('file')
    if (!['quote', 'report'].includes(entity) || !/^[0-9a-f-]{36}$/.test(entityId) || !Number.isInteger(revision) || revision < 1) {
      throw new HttpError('Virheellinen pyyntö', 400)
    }

    // Kohde haetaan käyttäjän oikeuksilla (RLS): näkyvyys = oikeus.
    let orgId: string
    if (entity === 'quote') {
      const { data: rev } = await client.from('quote_revisions').select('organization_id').eq('quote_id', entityId).eq('revision', revision).maybeSingle()
      if (!rev) throw new HttpError('Versiota ei löydy tai sitä ei ole lukittu', 404)
      orgId = rev.organization_id
      await requirePerm(client, orgId, 'quote')
    } else {
      const { data: rep } = await client.from('job_reports').select('organization_id, confirmed_at').eq('job_id', entityId).eq('version', revision).maybeSingle()
      if (!rep?.confirmed_at) throw new HttpError('Vahvistettua raporttia ei löydy', 404)
      orgId = rep.organization_id
      await requirePerm(client, orgId, 'dispatch', 'field')
    }

    const db = adminClient()
    const { data: existing } = await db.from('documents').select('id, sha256, size_bytes, created_at').eq('entity', entity).eq('entity_id', entityId).eq('revision', revision).maybeSingle()
    if (existing) return json(existing)

    if (!(file instanceof File)) throw new HttpError('Tiedosto puuttuu', 400)
    const bytes = new Uint8Array(await file.arrayBuffer())
    if (bytes.length === 0 || bytes.length > MAX) throw new HttpError('Tiedoston koko ei kelpaa', 400)
    if (new TextDecoder().decode(bytes.slice(0, 5)) !== '%PDF-') throw new HttpError('Tiedosto ei ole PDF', 400)

    const sha = await sha256Hex(bytes)
    const path = `${orgId}/${entity}/${entityId}/${crypto.randomUUID()}.pdf`
    const up = await db.storage.from('documents').upload(path, bytes, { contentType: 'application/pdf', upsert: false })
    if (up.error) throw up.error
    const { data: doc, error } = await db.rpc('_register_document', {
      p_org: orgId,
      p_entity: entity,
      p_entity_id: entityId,
      p_revision: revision,
      p_path: path,
      p_sha256: sha,
      p_size: bytes.length,
      p_user: userId,
    })
    if (error) throw error
    const d = doc as { id: string; sha256: string; size_bytes: number; created_at: string; storage_path: string }
    // Samanaikainen tallennus ehti ensin: poistetaan oma (käyttämätön) kopio.
    if (d.storage_path !== path) await db.storage.from('documents').remove([path])
    return json({ id: d.id, sha256: d.sha256, size_bytes: d.size_bytes, created_at: d.created_at })
  }),
)
