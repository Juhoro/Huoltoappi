import { Camera, UserRound } from 'lucide-react'
import { useRef, useState } from 'react'
import { errorMessage } from '../lib/format'
import { supabase } from '../lib/supabase'

/** Henkilön profiilikuva. Ilman kuvaa henkilökuvake (ei nimikirjaimia). Väri on henkilön tunnusväri. */
export function PersonAvatar({ name, image, color, size = 40 }: { name: string; image?: string | null; color?: string; size?: number }) {
  const ring = size >= 32 ? 2.5 : 2
  return (
    <span
      title={name}
      className="inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-slate-200 text-slate-500"
      style={{ width: size, height: size, boxShadow: color ? `0 0 0 ${ring}px ${color}` : undefined, margin: color ? ring : 0 }}
    >
      {image ? <img src={image} alt="" className="h-full w-full object-cover" /> : <UserRound size={Math.round(size * 0.6)} />}
    </span>
  )
}

/** Keskeltä rajattu 256 px neliö JPEG:nä. */
async function squareImage(file: File): Promise<string> {
  let bmp: ImageBitmap
  try {
    bmp = await createImageBitmap(file)
  } catch {
    throw new Error('Kuvaa ei voitu lukea. Käytä JPEG- tai PNG-kuvaa.')
  }
  const s = Math.min(bmp.width, bmp.height)
  const c = document.createElement('canvas')
  c.width = c.height = 256
  const ctx = c.getContext('2d')!
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, 256, 256)
  ctx.drawImage(bmp, (bmp.width - s) / 2, (bmp.height - s) / 2, s, s, 0, 0, 256, 256)
  bmp.close()
  return c.toDataURL('image/jpeg', 0.85)
}

/** Profiilikuvan vaihto: oma kuva tai pääkäyttäjänä tiimin jäsenen kuva. */
export function AvatarEditor({ userId, name, image, color, size = 72, vertical = false, onSaved }: { userId: string; name: string; image: string | null | undefined; color?: string; size?: number; vertical?: boolean; onSaved: () => Promise<void> | void }) {
  const ref = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function save(avatar: string | null) {
    const { error } = await supabase.rpc('set_avatar', { p_user: userId, p_avatar: avatar as string })
    if (error) throw error
    await onSaved()
  }
  async function run(fn: () => Promise<void>) {
    setBusy(true)
    setError(null)
    try {
      await fn()
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className={`flex items-center gap-3 ${vertical ? 'flex-col gap-1.5' : ''}`}>
      <input
        ref={ref}
        type="file"
        accept="image/*"
        aria-label={`Profiilikuva: ${name}`}
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0]
          e.target.value = ''
          if (f) void run(async () => save(await squareImage(f)))
        }}
      />
      <button type="button" disabled={busy} onClick={() => ref.current?.click()} aria-label={`Vaihda profiilikuva: ${name}`} className={`group relative shrink-0 rounded-full transition active:scale-95 ${busy ? 'animate-pulse' : ''}`}>
        <PersonAvatar name={name} image={image} color={color} size={size} />
        <span className="absolute -bottom-0.5 -right-0.5 flex h-6 w-6 items-center justify-center rounded-full bg-primary text-white ring-2 ring-white">
          <Camera size={12} />
        </span>
      </button>
      <div className="text-xs">
        {image && (
          <button type="button" disabled={busy} className="font-semibold text-slate-500 hover:text-rose-700" onClick={() => void run(() => save(null))}>
            Poista kuva
          </button>
        )}
        {error && <p className="text-rose-700">{error}</p>}
      </div>
    </div>
  )
}
