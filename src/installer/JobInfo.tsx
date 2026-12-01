import { Info } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Modal, Spinner } from '../components/ui'
import { fmtQty } from '../lib/format'
import { supabase, type Views } from '../lib/supabase'

/** Työn kuvaus ja tarvikkeet otsikon viereisestä napista (työn sivu ja loppuraportti). */
export function JobInfoButton({ jobId, title, description }: { jobId: string; title: string; description: string }) {
  const [open, setOpen] = useState(false)
  const [materials, setMaterials] = useState<Views<'job_material_status'>[] | null>(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    if (!open) return
    let live = true
    void supabase
      .from('job_material_status')
      .select('*')
      .eq('job_id', jobId)
      .order('description')
      .then(({ data, error }) => {
        if (!live) return
        setFailed(!!error)
        if (!error) setMaterials(data)
      })
    return () => {
      live = false
    }
  }, [open, jobId])

  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className="tap flex shrink-0 items-center gap-1.5 rounded-2xl bg-white px-3 text-sm font-semibold text-brand-700 shadow-[0_0_0_1px_rgba(15,23,42,0.08)] transition active:scale-95">
        <Info size={18} /> Tiedot
      </button>
      <Modal open={open} onClose={() => setOpen(false)} title={title}>
        <div className="space-y-5">
          <section>
            <h3 className="mb-1 font-bold">Työn kuvaus</h3>
            <p className="whitespace-pre-wrap text-slate-700">{description || 'Ei kuvausta.'}</p>
          </section>
          <section>
            <div className="mb-1 flex items-center justify-between">
              <h3 className="font-bold">Tarvikkeet</h3>
              <Link to="/asentaja/tukku" className="text-sm font-semibold text-brand-700">
                Keräilylistaan →
              </Link>
            </div>
            {failed && !materials ? (
              <p className="text-sm text-rose-700">Tarvikkeita ei saatu ladattua. Tarkista verkkoyhteys.</p>
            ) : !materials ? (
              <Spinner />
            ) : materials.length === 0 ? (
              <p className="text-sm text-slate-500">Ei tarvikkeita kirjattu.</p>
            ) : (
              <ul className="divide-y divide-slate-100">
                {materials.map((m) => {
                  const ok = Number(m.qty_picked) >= Number(m.qty_needed)
                  return (
                    <li key={m.id} className="flex items-center justify-between gap-2 py-2">
                      <span className={m.missing ? 'text-rose-700' : ''}>
                        {m.description}
                        {m.missing && ' · puuttuu'}
                      </span>
                      <span className={`whitespace-nowrap text-sm font-semibold ${ok ? 'text-emerald-700' : 'text-slate-600'}`}>
                        {fmtQty(m.qty_picked)} / {fmtQty(m.qty_needed)} {m.unit} {ok && '✓'}
                      </span>
                    </li>
                  )
                })}
              </ul>
            )}
          </section>
        </div>
      </Modal>
    </>
  )
}
