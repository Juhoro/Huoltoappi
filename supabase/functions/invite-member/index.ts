// Pääkäyttäjä (tai ohjelman ylläpito uuden yrityksen ensimmäiselle käyttäjälle) lisää käyttäjän.
// Käyttäjällä voi olla useita rooleja. Vaatii palvelinavaimen, joten tehdään täällä eikä selaimessa.
import { adminClient, fail, handler, json, requirePerm, requireUser, str } from '../_shared/http.ts'

const ROLES = ['admin', 'dispatcher', 'sales', 'installer'] as const

Deno.serve(
  handler(async (req, body) => {
    const { client } = await requireUser(req)
    const orgId = str(body.orgId, 64)
    await requirePerm(client, orgId, 'admin', 'platform')

    const full_name = str(body.full_name, 120)
    const email = str(body.email, 200).toLowerCase()
    const phone = str(body.phone, 40)
    const password = typeof body.password === 'string' ? body.password : ''
    const roles = Array.isArray(body.roles) ? ROLES.filter((r) => (body.roles as unknown[]).includes(r)) : []
    if (!full_name || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return fail('Tarkista nimi ja sähköposti.')
    if (password.length < 8) return fail('Salasanan pitää olla vähintään 8 merkkiä.')
    if (roles.length === 0) return fail('Valitse vähintään yksi rooli.')

    const db = adminClient()
    const { data: org } = await db.from('organizations').select('id').eq('id', orgId).maybeSingle()
    if (!org) return fail('Yritystä ei löydy', 404)

    const { data: created, error } = await db.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { full_name } })
    if (error) return fail(error.message.includes('already') ? 'Sähköpostilla on jo käyttäjä.' : error.message)

    const uid = created.user.id
    await db.from('profiles').upsert({ id: uid, full_name, phone: phone || null })
    const { error: mErr } = await db.from('organization_members').insert({ organization_id: orgId, user_id: uid, roles })
    if (mErr) throw mErr
    await db.from('audit_events').insert({ organization_id: orgId, action: 'invite_member', entity: 'profile', entity_id: uid, data: { roles } })
    return json({ ok: true, user_id: uid })
  }),
)
