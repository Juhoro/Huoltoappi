// Word-pohjien hallinta (pääkäyttäjä, Brändi-paketti). Pohjan tarkistus ja täyttö tehdään selaimessa;
// täällä tallennus, käyttöönotto, lataus täyttöä varten, esikatselun PDF-muunnos ja poisto.
//   multipart: action=upload (file, name, tags, warnings) | action=preview (file = esimerkkidatalla täytetty pohja)
//   JSON:      action=download | activate | use_builtin | delete
import { adminClient, corsHeaders, fail, HttpError, json, publicUrl, requireFeature, requirePerm, requireUser, str } from '../_shared/http.ts'
import { assertDocx, docxToPdf } from '../_shared/docx.ts'

const strList = (v: unknown, max: number) => {
  try {
    const a = JSON.parse(String(v ?? '[]'))
    return Array.isArray(a) ? a.map((x) => String(x).slice(0, 200)).slice(0, max) : []
  } catch {
    return []
  }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  if (req.method !== 'POST') return fail('Vain POST', 405)
  try {
    const { client, userId } = await requireUser(req)
    const db = adminClient()
    const form = (req.headers.get('content-type') ?? '').includes('multipart/form-data') ? await req.formData() : null
    const body: Record<string, unknown> = form ? Object.fromEntries([...form.entries()].filter(([, v]) => typeof v === 'string')) : await req.json().catch(() => ({}))
    const action = str(body.action, 20)

    let orgId = str(body.orgId, 64)
    let tpl: Record<string, unknown> | null = null
    if (body.templateId) {
      const { data } = await db.from('document_templates').select('*').eq('id', str(body.templateId, 64)).maybeSingle()
      if (!data) throw new HttpError('Pohjaa ei löydy', 404)
      tpl = data
      orgId = data.organization_id
    }
    // Lataus täyttöä varten: myös tarjouksia tekevät tarvitsevat käytössä olevan pohjan.
    if (action === 'download') await requirePerm(client, orgId, 'admin', 'quote')
    else await requirePerm(client, orgId, 'admin')
    if (action !== 'use_builtin') await requireFeature(client, orgId, 'word_template')
    const file = form?.get('file')
    const bytesOf = async () => {
      if (!(file instanceof File)) throw new HttpError('Tiedosto puuttuu', 400)
      const b = new Uint8Array(await file.arrayBuffer())
      assertDocx(b)
      return b
    }

    if (action === 'upload') {
      const bytes = await bytesOf()
      const { data: last } = await db.from('document_templates').select('version').eq('organization_id', orgId).eq('kind', 'quote').order('version', { ascending: false }).limit(1).maybeSingle()
      const version = (last?.version ?? 0) + 1
      const path = `${orgId}/quote/v${version}-${crypto.randomUUID()}.docx`
      const up = await db.storage.from('templates').upload(path, bytes, { contentType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' })
      if (up.error) throw up.error
      const { data: created, error } = await db
        .from('document_templates')
        .insert({
          organization_id: orgId,
          kind: 'quote',
          name: str(body.name, 120) || (file as File).name,
          version,
          storage_path: path,
          file_name: (file as File).name.slice(0, 200),
          size_bytes: bytes.length,
          tags: strList(body.tags, 200),
          warnings: strList(body.warnings, 50),
          created_by: userId,
        })
        .select('*')
        .single()
      if (error) throw error
      return json({ ok: true, template: created })
    }

    if (action === 'preview') {
      const pdf = await docxToPdf(await bytesOf())
      const path = `${orgId}/preview/${crypto.randomUUID()}.pdf`
      await db.storage.from('templates').upload(path, pdf, { contentType: 'application/pdf' })
      const { data: signed } = await db.storage.from('templates').createSignedUrl(path, 600)
      return json({ url: signed ? publicUrl(signed.signedUrl) : null })
    }

    if (action === 'use_builtin') {
      await db.from('document_templates').update({ status: 'archived' }).eq('organization_id', orgId).eq('kind', 'quote').eq('status', 'active')
      await db.from('audit_events').insert({ organization_id: orgId, actor: userId, action: 'template_builtin', entity: 'organization', entity_id: orgId })
      return json({ ok: true })
    }

    if (!tpl) throw new HttpError('Pohja puuttuu', 400)

    if (action === 'download') {
      const { data: signed } = await db.storage.from('templates').createSignedUrl(String(tpl.storage_path), 300)
      return json({ url: signed ? publicUrl(signed.signedUrl) : null, id: tpl.id })
    }

    if (action === 'activate') {
      await db.from('document_templates').update({ status: 'archived' }).eq('organization_id', orgId).eq('kind', tpl.kind).eq('status', 'active')
      const { error } = await db.from('document_templates').update({ status: 'active', activated_at: new Date().toISOString() }).eq('id', tpl.id)
      if (error) throw error
      await db.from('audit_events').insert({ organization_id: orgId, actor: userId, action: 'template_activate', entity: 'document_template', entity_id: tpl.id as string })
      return json({ ok: true })
    }

    if (action === 'delete') {
      if (tpl.status === 'active') throw new HttpError('Käytössä olevaa pohjaa ei voi poistaa. Vaihda ensin toiseen pohjaan.', 400)
      const { count } = await db.from('documents').select('id', { count: 'exact', head: true }).eq('template_id', tpl.id)
      if (count) await db.from('document_templates').update({ status: 'archived' }).eq('id', tpl.id) // käytetty pohja säilytetään
      else {
        await db.storage.from('templates').remove([String(tpl.storage_path)])
        await db.from('document_templates').delete().eq('id', tpl.id)
      }
      return json({ ok: true })
    }

    throw new HttpError('Tuntematon toiminto', 400)
  } catch (e) {
    if (e instanceof HttpError) return fail(e.message, e.status)
    console.error(e)
    return fail('Palvelinvirhe', 500)
  }
})
