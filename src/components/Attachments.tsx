import { Camera, Images } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useAuth } from '../auth/AuthProvider'
import { errorMessage, uuid } from '../lib/format'
import { supabase } from '../lib/supabase'
import { Button, ErrorBox, Textarea } from './ui'

type Photo = { id: string; url: string; caption: string; mine: boolean }

/** Pienentää puhelimen kuvan ennen lähetystä. Jos selain ei osaa lukea muotoa, lähetetään alkuperäinen. */
async function shrink(file: File): Promise<{ blob: Blob; ext: string }> {
  try {
    const bmp = await createImageBitmap(file)
    const k = Math.min(1, 2000 / Math.max(bmp.width, bmp.height))
    const c = document.createElement('canvas')
    c.width = Math.round(bmp.width * k)
    c.height = Math.round(bmp.height * k)
    const ctx = c.getContext('2d')!
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, c.width, c.height)
    ctx.drawImage(bmp, 0, 0, c.width, c.height)
    bmp.close()
    const blob = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/jpeg', 0.85))
    if (blob) return { blob, ext: 'jpg' }
  } catch {
    /* alkuperäinen */
  }
  return { blob: file, ext: file.name.split('.').pop()?.toLowerCase() || 'jpg' }
}

/**
 * Työn kuvat kuvauksineen yksityisessä Storage-bucketissa (polku <org>/<job>/<tiedosto>).
 * Kuvia voi lisätä missä työn vaiheessa tahansa; kuvauksen voi kirjoittaa tai sanella. Vaatii verkkoyhteyden.
 */
export function Attachments({ orgId, jobId, canUpload }: { orgId: string; jobId: string; canUpload: boolean }) {
  const { userId, perms } = useAuth()
  const [photos, setPhotos] = useState<Photo[]>([])
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const camera = useRef<HTMLInputElement>(null)
  const gallery = useRef<HTMLInputElement>(null)

  const load = useCallback(async () => {
    const { data } = await supabase.from('job_attachments').select('id, path, caption, created_by').eq('job_id', jobId).order('created_at')
    if (!data?.length) return setPhotos([])
    const { data: signed } = await supabase.storage.from('attachments').createSignedUrls(
      data.map((d) => d.path),
      3600,
    )
    setPhotos(data.map((d, i) => ({ id: d.id, url: signed?.[i]?.signedUrl ?? '', caption: d.caption ?? '', mine: d.created_by === userId })).filter((x) => x.url))
  }, [jobId, userId])

  useEffect(() => {
    void load()
  }, [load])

  async function upload(files: File[]) {
    setError(null)
    try {
      for (const [i, file] of files.entries()) {
        setBusy(files.length > 1 ? `Lähetetään ${i + 1}/${files.length}…` : 'Lähetetään…')
        const { blob, ext } = await shrink(file)
        const path = `${orgId}/${jobId}/${uuid()}.${ext}`
        const { error: e1 } = await supabase.storage.from('attachments').upload(path, blob, { contentType: blob.type || 'image/jpeg' })
        if (e1) throw e1
        const { error: e2 } = await supabase.from('job_attachments').insert({ organization_id: orgId, job_id: jobId, path, created_by: userId! })
        if (e2) throw e2
      }
    } catch (e) {
      setError(`Kuvan lähetys epäonnistui: ${errorMessage(e)}`)
    } finally {
      await load()
      setBusy(null)
    }
  }

  const input = (ref: typeof camera, cam: boolean, label: string) => (
    <input
      ref={ref}
      type="file"
      accept="image/*"
      aria-label={label}
      {...(cam ? { capture: 'environment' as const } : { multiple: true })}
      className="hidden"
      onChange={(e) => {
        const f = [...(e.target.files ?? [])]
        e.target.value = ''
        if (f.length) void upload(f)
      }}
    />
  )

  return (
    <div className="space-y-3">
      {photos.map((p) => (
        <PhotoRow key={p.id} photo={p} canEdit={p.mine || perms.dispatch} onError={setError} />
      ))}
      {canUpload && (
        <>
          {input(camera, true, 'Ota kuva')}
          {input(gallery, false, 'Valitse kuvia')}
          <div className="grid grid-cols-2 gap-2">
            <Button type="button" variant="secondary" className="tap" disabled={!!busy} onClick={() => camera.current?.click()}>
              <Camera size={17} /> {busy ?? 'Ota kuva'}
            </Button>
            <Button type="button" variant="secondary" className="tap" disabled={!!busy} onClick={() => gallery.current?.click()}>
              <Images size={17} /> Valitse kuvia
            </Button>
          </div>
        </>
      )}
      <ErrorBox error={error} />
    </div>
  )
}

function PhotoRow({ photo, canEdit, onError }: { photo: Photo; canEdit: boolean; onError: (e: string | null) => void }) {
  const [text, setText] = useState(photo.caption)
  const [state, setState] = useState<'' | 'saving' | 'saved'>('')
  const saved = useRef(photo.caption)
  const latest = useRef(text)
  latest.current = text

  const save = useCallback(async () => {
    const value = latest.current.trim()
    if (value === saved.current) return
    setState('saving')
    const { error } = await supabase.rpc('set_attachment_caption', { p_id: photo.id, p_caption: value })
    if (error) {
      setState('')
      onError(errorMessage(error))
    } else {
      saved.current = value
      setState('saved')
    }
  }, [photo.id, onError])

  // Tallennus kirjoituksen tai sanelun tauotessa, ja viimeistään kun näkymä suljetaan.
  useEffect(() => {
    if (text.trim() === saved.current) return
    const t = setTimeout(() => void save(), 900)
    return () => clearTimeout(t)
  }, [text, save])
  useEffect(() => () => void save(), [save])

  return (
    <div className="flex gap-3" data-testid="photo">
      <a href={photo.url} target="_blank" rel="noreferrer" className="shrink-0">
        <img src={photo.url} alt={photo.caption || 'Työkuva'} className="h-24 w-24 rounded-xl object-cover" />
      </a>
      <div className="min-w-0 flex-1">
        {canEdit ? (
          <>
            <Textarea rows={2} maxLength={1000} aria-label="Kuvan kuvaus" placeholder="Kuvaile kuvaa tai sanele" value={text} onChange={(e) => setText(e.target.value)} onBlur={() => void save()} />
            <p className="h-4 text-xs text-slate-500">{state === 'saving' ? 'Tallennetaan…' : state === 'saved' ? '✓ Tallennettu' : ''}</p>
          </>
        ) : (
          <p className="text-sm text-slate-600">{photo.caption || 'Ei kuvausta'}</p>
        )}
      </div>
    </div>
  )
}
