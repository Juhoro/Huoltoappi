// Tarjouksen PDF yrityksen Word-pohjalla. Selain täyttää käytössä olevan pohjan lukitusta
// versiokuvasta (kuten sisäänrakennetun PDF:n); täällä muunnos Gotenbergillä ja muuttumaton tallennus
// (SHA-256, sama polku kuin store-document). Sama versio = sama dokumentti.
import { adminClient, HttpError, json, rawHandler, requireFeature, requirePerm, requireUser, sha256Hex, str } from '../_shared/http.ts'
import { assertDocx, docxToPdf } from '../_shared/docx.ts'

Deno.serve(
  rawHandler(async (req) => {
    const { client, userId } = await requireUser(req)
    const form = await req.formData().catch(() => null)
    if (!form) throw new HttpError('Lähetä täytetty pohja lomakkeena', 400)
    const quoteId = str(form.get('quoteId'), 64)
    const revision = Number(form.get('revision'))
    const templateId = str(form.get('templateId'), 64)

    // Versio käyttäjän oikeuksilla (RLS): näkyvyys = oikeus.
    const { data: rev } = await client.from('quote_revisions').select('organization_id').eq('quote_id', quoteId).eq('revision', revision).maybeSingle()
    if (!rev) throw new HttpError('Versiota ei löydy tai sitä ei ole lukittu', 404)
    const orgId = rev.organization_id as string
    await requirePerm(client, orgId, 'quote')
    await requireFeature(client, orgId, 'word_template')

    const db = adminClient()
    const { data: existing } = await db.from('documents').select('id, sha256, size_bytes, created_at').eq('entity', 'quote').eq('entity_id', quoteId).eq('revision', revision).maybeSingle()
    if (existing) return json(existing)

    // Täytetyn tiedoston pitää perustua yrityksen käytössä olevaan pohjaan.
    const { data: tpl } = await db.from('document_templates').select('id').eq('organization_id', orgId).eq('kind', 'quote').eq('status', 'active').maybeSingle()
    if (!tpl || tpl.id !== templateId) throw new HttpError('Käytössä oleva pohja on vaihtunut. Yritä uudelleen.', 409)

    const file = form.get('file')
    if (!(file instanceof File)) throw new HttpError('Tiedosto puuttuu', 400)
    const docx = new Uint8Array(await file.arrayBuffer())
    assertDocx(docx)
    const pdf = await docxToPdf(docx)

    const sha = await sha256Hex(pdf)
    const path = `${orgId}/quote/${quoteId}/${crypto.randomUUID()}.pdf`
    const up = await db.storage.from('documents').upload(path, pdf, { contentType: 'application/pdf', upsert: false })
    if (up.error) throw up.error
    const { data: doc, error } = await db.rpc('_register_document', {
      p_org: orgId,
      p_entity: 'quote',
      p_entity_id: quoteId,
      p_revision: revision,
      p_path: path,
      p_sha256: sha,
      p_size: pdf.length,
      p_user: userId,
    })
    if (error) throw error
    const d = doc as { id: string; sha256: string; size_bytes: number; created_at: string; storage_path: string }
    if (d.storage_path !== path) await db.storage.from('documents').remove([path])
    else await db.rpc('_set_document_template', { p_document: d.id, p_template: tpl.id })
    return json({ id: d.id, sha256: d.sha256, size_bytes: d.size_bytes, created_at: d.created_at })
  }),
)
