// Tarjouksen tai huoltoraportin lähetys asiakkaalle. Idempotentti: sama idempotency-avain ei koskaan
// lähetä toista viestiä. Tilat: created -> sending -> sent | failed | unknown.
//   sent    = palveluntarjoaja hyväksyi lähetyksen (ei tarkoita, että asiakas on lukenut sen)
//   unknown = yhteys katkesi kesken lähetyksen; ei automaattista uudelleenlähetystä
// Tavat: mail (yrityksen yhteys), client (käyttäjän oma sähköpostiohjelma), download (PDF itse lähetettäväksi).
import { adminClient, handler, HttpError, json, orgHasFeature, publicUrl, requireFeature, requirePerm, requireUser, str } from '../_shared/http.ts'
import { brandedHtml, ERROR_TEXT, isEmail, messageIdFor } from '../_shared/mail.ts'
import { MailError, sendMail, type Connection } from '../_shared/mail_send.ts'

const list = (v: unknown) =>
  (Array.isArray(v) ? v : [])
    .map((x) => String(x).trim().toLowerCase())
    .filter(Boolean)
    .slice(0, 10)

Deno.serve(
  handler(async (req, body) => {
    const { client, userId } = await requireUser(req)
    const key = str(body.idempotencyKey, 64)
    const entity = str(body.entity, 10)
    const entityId = str(body.entityId, 64)
    const revision = Number(body.revision)
    const documentId = str(body.documentId, 64)
    const method = str(body.method, 10) as 'mail' | 'client' | 'download'
    const delivery = (entity === 'report' ? 'pdf' : str(body.delivery, 10)) as 'pdf' | 'link' | 'both'
    if (!/^[0-9a-f-]{36}$/.test(key) || !['quote', 'report'].includes(entity) || !['mail', 'client', 'download'].includes(method) || !['pdf', 'link', 'both'].includes(delivery)) {
      throw new HttpError('Virheellinen pyyntö', 400)
    }
    const to = list(body.to)
    const cc = list(body.cc)
    if (method === 'mail' && (to.length === 0 || ![...to, ...cc].every(isEmail))) throw new HttpError('Tarkista vastaanottajan sähköpostiosoite', 400)

    // Kohde ja dokumentti käyttäjän oikeuksilla (RLS).
    const { data: doc } = await client.from('documents').select('id, organization_id, entity, entity_id, revision, storage_path, sha256').eq('id', documentId).maybeSingle()
    if (!doc || doc.entity !== entity || doc.entity_id !== entityId || doc.revision !== revision) throw new HttpError('Dokumenttia ei löydy', 404)
    const orgId = doc.organization_id as string
    await requirePerm(client, orgId, entity === 'quote' ? 'quote' : 'dispatch')
    if (method === 'mail') await requireFeature(client, orgId, 'own_mail')
    if (entity === 'quote' && delivery !== 'pdf') await requireFeature(client, orgId, 'online_acceptance')

    const db = adminClient()
    const { data: org } = await db.from('organizations').select('*').eq('id', orgId).single()
    const { data: conn } = await db.from('mail_connections').select('*').eq('organization_id', orgId).neq('status', 'disconnected').maybeSingle()
    const provider = method === 'mail' ? (conn?.provider ?? null) : method
    if (method === 'mail' && !conn) throw new HttpError(ERROR_TEXT.config, 400)

    // 1. Lähetys kirjataan kerran avaimella. Toisto palauttaa saman rivin.
    await db.from('outbound_messages').upsert(
      {
        organization_id: orgId,
        idempotency_key: key,
        entity,
        entity_id: entityId,
        revision,
        document_id: doc.id,
        provider,
        sender_email: method === 'mail' ? conn!.sender_email : null,
        to_emails: to,
        cc_emails: cc,
        subject: str(body.subject, 300),
        delivery,
        sent_by: userId,
      },
      { onConflict: 'idempotency_key', ignoreDuplicates: true },
    )
    const { data: row } = await db.from('outbound_messages').select('*').eq('idempotency_key', key).single()
    if (row.organization_id !== orgId || row.entity_id !== entityId) throw new HttpError('Avain on jo käytössä', 409)
    if (['sent', 'opened_client', 'downloaded'].includes(row.status)) return json({ status: row.status, message: row })

    // 2. Linkki asiakkaan tarjoussivulle (oma token jokaiselle yritykselle; tietokantaan vain tiiviste).
    let linkUrl: string | null = null
    if (entity === 'quote' && delivery !== 'pdf') {
      const { data: tok, error } = await db.rpc('_issue_quote_link', { p_quote_id: entityId, p_revision: revision, p_user: userId })
      if (error) throw error
      const base = org.custom_domain ? `https://${org.custom_domain}` : (Deno.env.get('APP_URL') ?? req.headers.get('origin') ?? 'http://localhost:5180')
      linkUrl = `${base.replace(/\/$/, '')}/tarjous/${tok}`
      const { data: link } = await db.from('quote_links').select('id').eq('token_hash', await sha(tok as string)).single()
      await db.from('outbound_messages').update({ link_id: link?.id ?? null }).eq('id', row.id)
    }

    const subject = str(body.subject, 300)
    const text = str(body.message, 5000)

    // 3a. Käyttäjän oma sähköpostiohjelma tai PDF-lataus: ei lähetetä palvelimelta.
    if (method !== 'mail') {
      const { data: signed } = await db.storage.from('documents').createSignedUrl(doc.storage_path, 300, { download: `${entity === 'quote' ? 'tarjous' : 'huoltoraportti'}-v${revision}.pdf` })
      await db
        .from('outbound_messages')
        .update({ status: method === 'client' ? 'opened_client' : 'downloaded', started_at: new Date().toISOString(), finished_at: new Date().toISOString(), attempts: row.attempts + 1 })
        .eq('id', row.id)
      return json({ status: method === 'client' ? 'opened_client' : 'downloaded', linkUrl, pdfUrl: signed ? publicUrl(signed.signedUrl) : null })
    }

    // 3b. Vain yksi pyyntö kerrallaan pääsee lähettämään (created/failed -> sending).
    const { data: claimed } = await db.rpc('_claim_outbound', { p_id: row.id })
    if (!claimed) {
      const { data: cur } = await db.from('outbound_messages').select('*').eq('id', row.id).single()
      return json({ status: cur.status, message: cur, error: cur.status === 'sending' ? 'Lähetys on jo käynnissä.' : cur.error })
    }

    try {
      const attachments = []
      if (delivery !== 'link') {
        const { data: file, error } = await db.storage.from('documents').download(doc.storage_path)
        if (error || !file) throw new MailError('unknown', 'PDF:ää ei voitu lukea')
        attachments.push({ filename: `${entity === 'quote' ? 'Tarjous' : 'Huoltoraportti'}-${revision}.pdf`, contentType: 'application/pdf', content: new Uint8Array(await file.arrayBuffer()) })
      }
      const branded = await orgHasFeature(db, orgId, 'branding')
      const logo = branded && org.logo_path ? publicUrl(db.storage.from('branding').getPublicUrl(org.logo_path).data.publicUrl) : null
      const footer = [org.name, org.business_id && `Y-tunnus ${org.business_id}`, org.phone, org.email].filter(Boolean).join(' · ')
      const fullText = linkUrl ? `${text}\n\nAvaa tarjous: ${linkUrl}` : text
      const providerId = await sendMail(db, conn as Connection, {
        from: { name: org.mail_from_name || org.name, email: conn!.sender_email },
        replyTo: org.mail_reply_to || null,
        to,
        cc,
        bcc: [],
        subject,
        text: `${fullText}\n\n--\n${footer}`,
        html: brandedHtml({ text, brandColor: branded ? org.brand_color : '#0e7490', logoUrl: logo, orgName: org.name, footer, linkUrl, linkLabel: 'Avaa tarjous ja vastaa' }),
        attachments,
        messageId: messageIdFor(key, conn!.sender_email),
      })
      const now = new Date().toISOString()
      await db.from('outbound_messages').update({ status: 'sent', finished_at: now, provider_message_id: providerId }).eq('id', row.id)
      await db.from('mail_connections').update({ last_success_at: now, status: 'active', last_error: null, last_error_code: null }).eq('organization_id', orgId)
      return json({ status: 'sent' })
    } catch (e) {
      const code = e instanceof MailError ? e.code : 'unknown'
      const detail = e instanceof Error ? e.message.slice(0, 300) : String(e)
      await db.from('outbound_messages').update({ status: 'failed', finished_at: new Date().toISOString(), error_code: code, error: ERROR_TEXT[code] }).eq('id', row.id)
      if (code === 'auth_expired') await db.from('mail_connections').update({ status: 'needs_reauth', last_error_code: code, last_error: ERROR_TEXT[code] }).eq('organization_id', orgId)
      return json({ status: 'failed', error_code: code, error: ERROR_TEXT[code], detail })
    }
  }),
)

async function sha(s: string) {
  const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s))
  return [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

