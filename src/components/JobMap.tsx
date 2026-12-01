import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import { useEffect, useMemo, useState } from 'react'
import { MapContainer, Marker, Popup, TileLayer, useMap } from 'react-leaflet'
import { Link } from 'react-router-dom'
import { fmtAge, JOB_STATUS, STALE_LOCATION_MIN, type JobStatus } from '../lib/format'

export type MapJob = { id: string; title: string; address: string | null; lat: number; lng: number; status: string; assignee?: string | null }
export type MapPerson = { user_id: string; name: string; color: string; avatar: string | null; lat: number; lng: number; recorded_at: string; shift_open: boolean; accuracy: number | null }

// Leafletin merkki on HTML-merkkijono: vain tunnetun muotoinen kuvaosoite kelpaa.
const SAFE_IMAGE = /^(data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/]+=*|\/avatars\/[a-z0-9-]+\.svg)$/
const PERSON = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="2.2" stroke-linecap="round"><circle cx="12" cy="8" r="5"/><path d="M20 21a8 8 0 0 0-16 0"/></svg>'

function personIcon(avatar: string | null, color: string, stale: boolean) {
  const inner = avatar && SAFE_IMAGE.test(avatar) ? `<img src="${avatar}" alt="" style="width:100%;height:100%;object-fit:cover"/>` : PERSON
  return L.divIcon({
    className: '',
    iconSize: [42, 42],
    iconAnchor: [21, 21],
    html: `<div style="box-sizing:border-box;width:42px;height:42px;border-radius:50%;overflow:hidden;background:${stale ? '#94a3b8' : color};display:flex;align-items:center;justify-content:center;border:3px solid ${stale ? '#94a3b8' : color};box-shadow:0 0 0 2px white,0 2px 6px rgba(0,0,0,.35);opacity:${stale ? 0.75 : 1}">${inner}</div>`,
  })
}

// Karttapinni työn tilan värillä; valmiissa väkänen, muissa jakoavain.
const DONE_PATH = '<path d="M12.5 17.5l3 3 6-6.5" fill="none" stroke="VARI" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>'
const WORK_PATH = '<path d="M20.6 12.4a3.6 3.6 0 0 0-4.7 4.6l-3.6 3.6a1.4 1.4 0 0 0 2 2l3.6-3.6a3.6 3.6 0 0 0 4.6-4.7l-2.1 2.1-1.9-.5-.5-1.9z" fill="VARI"/>'
function pinIcon(color: string, status: string) {
  const glyph = (['done', 'billable', 'invoiced'].includes(status) ? DONE_PATH : WORK_PATH).replace('VARI', color)
  return L.divIcon({
    className: '',
    iconSize: [34, 44],
    iconAnchor: [17, 43],
    popupAnchor: [0, -38],
    html: `<svg width="34" height="44" viewBox="0 0 34 44" style="filter:drop-shadow(0 3px 3px rgba(15,23,42,.35))"><path d="M17 43S32 27.5 32 17A15 15 0 0 0 2 17c0 10.500 15 26 15 26z" fill="${color}" stroke="white" stroke-width="2.500"/><circle cx="17" cy="17" r="9.500" fill="white"/>${glyph}</svg>`,
  })
}

/** Kartan lähdemerkintä (OpenStreetMapin lisenssi edellyttää sen) pienen napin takana. */
function MapInfo() {
  const [open, setOpen] = useState(false)
  return (
    <div className="absolute bottom-1.5 right-1.5 z-[500] flex items-center gap-1">
      {open && (
        <span className="rounded-md bg-white/95 px-2 py-0.5 text-[10px] text-slate-600 shadow-sm">
          ©{' '}
          <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer" className="underline">
            OpenStreetMap-tekijät
          </a>{' '}
          · Leaflet
        </span>
      )}
      <button type="button" aria-label="Kartan tiedot" aria-expanded={open} onClick={() => setOpen(!open)} className="flex h-5 w-5 items-center justify-center rounded-full bg-white/80 text-[11px] font-semibold text-slate-500 shadow-sm hover:text-slate-800">
        i
      </button>
    </div>
  )
}

function FitBounds({ points }: { points: [number, number][] }) {
  const map = useMap()
  const key = points.map((p) => p.join(',')).join(';')
  useEffect(() => {
    if (points.length === 0) return
    map.fitBounds(L.latLngBounds(points), { padding: [40, 40], maxZoom: 14 })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])
  return null
}

export function JobMap({ jobs, people, height = 480, jobLink }: { jobs: MapJob[]; people: MapPerson[]; height?: number; jobLink: (id: string) => string }) {
  const points = useMemo(() => [...jobs.map((j) => [j.lat, j.lng] as [number, number]), ...people.map((p) => [p.lat, p.lng] as [number, number])], [jobs, people])
  const now = Date.now()

  return (
    <div className="relative isolate overflow-hidden rounded-2xl border border-slate-200" style={{ height }}>
      <MapContainer attributionControl={false} center={[60.2, 24.94]} zoom={11} style={{ height: '100%', width: '100%' }} scrollWheelZoom>
        <TileLayer url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" />
        <FitBounds points={points} />
        {jobs.map((j) => {
          const s = JOB_STATUS[j.status as JobStatus] ?? JOB_STATUS.draft
          return (
            <Marker key={j.id} position={[j.lat, j.lng]} icon={pinIcon(s.color, j.status)} title={j.title}>
              <Popup>
                <b>{j.title}</b>
                <br />
                {j.address}
                <br />
                {s.label}
                {j.assignee ? ` · ${j.assignee}` : ''}
                <br />
                <Link to={jobLink(j.id)}>Avaa työ →</Link>
              </Popup>
            </Marker>
          )
        })}
        {people.map((p) => {
          const stale = !p.shift_open || now - new Date(p.recorded_at).getTime() > STALE_LOCATION_MIN * 60000
          return (
            <Marker key={p.user_id} position={[p.lat, p.lng]} icon={personIcon(p.avatar, p.color, stale)} zIndexOffset={1000}>
              <Popup>
                <b>{p.name}</b>
                <br />
                Sijainti {fmtAge(p.recorded_at, now)}
                {p.accuracy ? ` (±${Math.round(p.accuracy)} m)` : ''}
                <br />
                {!p.shift_open ? 'Ei töissä' : stale ? 'Sijainti vanhentunut' : 'Töissä'}
              </Popup>
            </Marker>
          )
        })}
      </MapContainer>
      <MapInfo />
    </div>
  )
}
