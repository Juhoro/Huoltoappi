// Dokumentin lataus: oikeus tarkistetaan joka kerta (RLS käyttäjän oikeuksilla) ja palautetaan
// 5 minuutin allekirjoitettu osoite. verify = lasketaan tarkiste uudelleen ja verrataan tallennettuun.
import { adminClient, handler, HttpError, json, publicUrl, requireUser, sha256Hex, str } from '../_shared/http.ts'

Deno.serve(
  handler(async (req, body) => {
    const { client } = await requireUser(req)
    const id = str(body.documentId, 64)
    const { data: doc } = await client.from('documents').select('id, entity, revision, storage_path, sha256').eq('id', id).maybeSingle()
    if (!doc) throw new HttpError('Dokumenttia ei löydy tai ei oikeutta', 404)
    const db = adminClient()
    if (body.verify === true) {
      const { data: file, error } = await db.storage.from('documents').download(doc.storage_path)
      if (error || !file) throw new HttpError('Tiedostoa ei voitu lukea', 500)
      const actual = await sha256Hex(new Uint8Array(await file.arrayBuffer()))
      return json({ ok: actual === doc.sha256, sha256: doc.sha256, actual })
    }
    const name = `${doc.entity === 'quote' ? 'tarjous' : 'huoltoraportti'}-v${doc.revision}.pdf`
    const { data, error } = await db.storage.from('documents').createSignedUrl(doc.storage_path, 300, body.download === true ? { download: name } : undefined)
    if (error) throw error
    return json({ url: publicUrl(data.signedUrl) })
  }),
)
