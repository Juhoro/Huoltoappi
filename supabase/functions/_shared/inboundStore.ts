// Saapuneen pyynnön tallennus (yhteinen vastaanotolle ja kanavan testipyynnölle).
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2.119.0'
import type { InboundRequest } from './inbound.ts'

const MAX_FILES = 10
const MAX_BYTES = 10 * 1024 * 1024

export type Channel = {
  id: string
  organization_id: string
  kind: 'webhook' | 'netlify' | 'email'
  name: string
  enabled: boolean
  field_map: Record<string, string>
  parse_with_ai: boolean
  received_count: number
}

function b64ToBytes(b64: string) {
  const bin = atob(b64)
  return Uint8Array.from(bin, (c) => c.charCodeAt(0))
}

/** Tallentaa pyynnön; sama external_id samasta kanavasta ei luo toista pyyntöä. */
export async function storeInbound(db: SupabaseClient, ch: Channel, r: InboundRequest, source: 'form' | 'email') {
  const { data: row, error } = await db
    .from('quote_requests')
    .insert({
      organization_id: ch.organization_id,
      channel_id: ch.id,
      external_id: r.external_id,
      contact_name: r.contact_name.slice(0, 120),
      phone: r.phone,
      email: r.email,
      address: r.address,
      city: r.city,
      description: r.description,
      urgent: r.urgent,
      extra: r.extra,
      source,
    })
    .select('id')
    .single()
  if (error) {
    if (error.code === '23505') return { duplicate: true as const, id: null }
    throw error
  }

  // Liitteet talteen heti (lomakepalvelujen linkit vanhenevat).
  for (const f of r.files.slice(0, MAX_FILES)) {
    try {
      let bytes: Uint8Array | null = null
      if (f.base64) bytes = b64ToBytes(f.base64)
      else if (f.url && /^https:\/\//.test(f.url)) {
        const res = await fetch(f.url, { signal: AbortSignal.timeout(15_000) })
        if (res.ok) bytes = new Uint8Array(await res.arrayBuffer())
      }
      if (!bytes || bytes.length === 0 || bytes.length > MAX_BYTES) continue
      const safe = f.filename.replace(/[^\w.\-]+/g, '_').slice(-80) || 'liite'
      const path = `${ch.organization_id}/${row.id}/${crypto.randomUUID()}-${safe}`
      const up = await db.storage.from('request-files').upload(path, bytes, { contentType: f.contentType ?? 'application/octet-stream', upsert: false })
      if (up.error) continue
      await db.from('quote_request_attachments').insert({
        organization_id: ch.organization_id,
        request_id: row.id,
        path,
        filename: f.filename.slice(0, 200),
        content_type: f.contentType,
        size_bytes: bytes.length,
      })
    } catch {
      // Yksittäinen liite ei saa estää pyynnön tallennusta.
    }
  }

  await db
    .from('request_channels')
    .update({ last_received_at: new Date().toISOString(), last_error: null, received_count: ch.received_count + 1, ...(r.fields.length ? { last_fields: r.fields.slice(0, 50) } : {}) })
    .eq('id', ch.id)
  return { duplicate: false as const, id: row.id as string }
}

export async function channelError(db: SupabaseClient, channelId: string, message: string) {
  await db.from('request_channels').update({ last_error: message.slice(0, 300) }).eq('id', channelId)
}
