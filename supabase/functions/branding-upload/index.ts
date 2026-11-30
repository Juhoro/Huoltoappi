// Pääkäyttäjä lataa yrityksen logon tai sovellusikonin. Tyyppi ja mitat tarkistetaan tiedoston
// sisällöstä (ei luoteta tiedostonimeen tai selaimen ilmoittamaan tyyppiin). SVG hylätään.
// Polku sisältää version, joten välimuisti ei koskaan näytä vanhaa tai toisen yrityksen kuvaa.
import { adminClient, HttpError, json, rawHandler, requireFeature, requirePerm, requireUser } from '../_shared/http.ts'
import { validateBranding, type BrandingKind } from '../_shared/image.ts'

Deno.serve(
  rawHandler(async (req) => {
    const { client } = await requireUser(req)
    const form = await req.formData().catch(() => null)
    if (!form) throw new HttpError('Lähetä kuva lomakkeena', 400)
    const orgId = String(form.get('orgId') ?? '')
    const kind = String(form.get('kind') ?? '') as BrandingKind
    const file = form.get('file')
    if (kind !== 'logo' && kind !== 'icon') throw new HttpError('Tuntematon kuvatyyppi', 400)
    await requirePerm(client, orgId, 'admin')
    await requireFeature(client, orgId, 'branding')

    const db = adminClient()
    if (form.get('remove') === '1') {
      await db.from('organizations').update({ [`${kind}_path`]: null }).eq('id', orgId)
      return json({ ok: true })
    }
    if (!(file instanceof File)) throw new HttpError('Kuva puuttuu', 400)
    const bytes = new Uint8Array(await file.arrayBuffer())
    const v = validateBranding(kind, bytes)
    if ('error' in v) throw new HttpError(v.error, 400)

    const { data: org } = await db.from('organizations').select('brand_version').eq('id', orgId).single()
    const version = (org?.brand_version ?? 1) + 1
    const ext = v.info.type === 'jpeg' ? 'jpg' : v.info.type
    const path = `${orgId}/${version}/${kind}.${ext}`
    const contentType = v.info.type === 'jpeg' ? 'image/jpeg' : `image/${v.info.type}`
    const up = await db.storage.from('branding').upload(path, bytes, { contentType, cacheControl: '31536000', upsert: false })
    if (up.error) throw up.error
    const { error } = await db.from('organizations').update({ [`${kind}_path`]: path, brand_version: version }).eq('id', orgId)
    if (error) throw error
    return json({ ok: true, path, width: v.info.width, height: v.info.height })
  }),
)
