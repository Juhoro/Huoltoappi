// Ensiasennus (oma asennus tai uusi yhteinen palvelu): luo ensimmäisen yrityksen, pääkäyttäjän
// ja moduulit. Vaatii asennusavaimen (SETUP_TOKEN) ja toimii vain tyhjään tietokantaan.
// shared-tilassa pääkäyttäjästä tulee myös ohjelman ylläpitäjä (lisenssit, paketit).
import { adminClient, fail, handler, HttpError, json, sha256Hex, str } from '../_shared/http.ts'

const MODULES = ['quotes', 'service']

async function sameSecret(a: string, b: string) {
  // Vertailu tiivisteinä, ettei pituus tai aikaero paljasta avainta.
  return (await sha256Hex(a)) === (await sha256Hex(b))
}

Deno.serve(
  handler(async (_req, body) => {
    const db = adminClient()
    const mode = Deno.env.get('DEPLOYMENT_MODE') === 'single' ? 'single' : 'shared'
    const { count } = await db.from('organizations').select('id', { count: 'exact', head: true })
    const { data: done } = await db.from('app_setup').select('id').eq('id', 1).maybeSingle()
    const required = !done && (count ?? 0) === 0

    if (str(body.action, 10) !== 'run') return json({ required, mode })
    if (!required) throw new HttpError('Asennus on jo tehty.', 409)

    const expected = Deno.env.get('SETUP_TOKEN') ?? ''
    if (expected.length < 16) throw new HttpError('Asennusavainta (SETUP_TOKEN) ei ole asetettu palvelimelle.', 403)
    if (!(await sameSecret(str(body.token, 200), expected))) throw new HttpError('Asennusavain on väärä.', 403)

    const orgName = str(body.org_name, 120)
    const slug = str(body.slug, 40).toLowerCase()
    const fullName = str(body.full_name, 120)
    const email = str(body.email, 200).toLowerCase()
    const password = typeof body.password === 'string' ? body.password : ''
    const modules = (Array.isArray(body.modules) ? body.modules : []).filter((m) => MODULES.includes(String(m))) as string[]
    if (!orgName || !/^[a-z0-9-]{3,40}$/.test(slug)) return fail('Tarkista yrityksen nimi ja tunnus (3–40 merkkiä a–z, 0–9, -).')
    if (!fullName || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return fail('Tarkista pääkäyttäjän nimi ja sähköposti.')
    if (password.length < 10) return fail('Salasanan pitää olla vähintään 10 merkkiä.')
    if (modules.length === 0) return fail('Valitse vähintään yksi moduuli.')

    // Lukko: vain yksi asennus voi onnistua.
    const lock = await db.from('app_setup').insert({ id: 1, mode })
    if (lock.error) throw new HttpError('Asennus on jo käynnissä tai tehty.', 409)

    try {
      const plan = Deno.env.get('SETUP_PLAN') || 'brandi'
      const { data: org, error: oErr } = await db.from('organizations').insert({ name: orgName, slug, plan_key: plan }).select('id').single()
      if (oErr) throw oErr
      await db.from('module_entitlements').insert(modules.map((m) => ({ organization_id: org.id, module: m, note: 'Ensiasennus' })))

      const { data: created, error: uErr } = await db.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { full_name: fullName } })
      if (uErr) throw uErr
      const uid = created.user.id
      await db.from('profiles').upsert({ id: uid, full_name: fullName })
      const roles = ['admin', ...(modules.includes('service') && body.installer === true ? ['installer'] : [])]
      const { error: mErr } = await db.from('organization_members').insert({ organization_id: org.id, user_id: uid, roles })
      if (mErr) throw mErr
      if (mode === 'shared') await db.from('platform_admins').insert({ user_id: uid })
      await db.from('app_setup').update({ organization_id: org.id }).eq('id', 1)
      await db.from('audit_events').insert({ organization_id: org.id, actor: uid, action: 'setup', entity: 'organization', entity_id: org.id, data: { mode, modules, plan } })
      return json({ ok: true })
    } catch (e) {
      // Epäonnistunut asennus vapauttaa lukon, jotta sen voi korjata ja yrittää uudelleen.
      await db.from('organizations').delete().eq('slug', slug)
      await db.from('app_setup').delete().eq('id', 1)
      const msg = e instanceof Error ? e.message : String(e)
      return fail(msg.includes('already') ? 'Sähköpostilla on jo käyttäjä.' : `Asennus epäonnistui: ${msg}`, 400)
    }
  }),
)
