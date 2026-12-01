import { FileUp } from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import { useOrg } from '../auth/AuthProvider'
import { errorMessage } from '../lib/format'
import type { PdfTable } from '../lib/pdfTable'
import { PRICE_ACCEPT, isPdf, startImport, toUpload } from '../lib/priceImport'
import { supabase } from '../lib/supabase'
import { Button, ErrorBox, Field, Input, Modal, Notice, Select, Spinner } from './ui'

/** Raahaa ja pudota -kenttä. Tiedoston voi pudottaa suoraan esim. sähköpostiohjelmasta. */
export function DropZone({ onFile, disabled, children }: { onFile: (f: File) => void; disabled?: boolean; children?: ReactNode }) {
  const [over, setOver] = useState(false)
  const ref = useRef<HTMLInputElement>(null)
  return (
    <div
      data-testid="dropzone"
      onDragOver={(e) => {
        e.preventDefault()
        if (!disabled) setOver(true)
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault()
        setOver(false)
        const f = e.dataTransfer.files[0]
        if (f && !disabled) onFile(f)
      }}
      className={`flex flex-col items-center gap-2 rounded-2xl border-2 border-dashed px-4 py-6 text-center transition ${over ? 'border-primary bg-brand-50' : 'border-slate-300 bg-white'} ${disabled ? 'opacity-60' : ''}`}
    >
      <FileUp size={28} className="text-brand-700" />
      <p className="font-semibold">Pudota tukun tiedosto tähän</p>
      <p className="text-xs text-slate-500">PDF, Excel tai CSV</p>
      <input
        ref={ref}
        type="file"
        accept={PRICE_ACCEPT}
        className="hidden"
        disabled={disabled}
        onChange={(e) => {
          const f = e.target.files?.[0]
          e.target.value = ''
          if (f) onFile(f)
        }}
      />
      <Button variant="secondary" disabled={disabled} onClick={() => ref.current?.click()}>
        Valitse tiedosto
      </Button>
      {children}
    </div>
  )
}

type List = { id: string; name: string; kind: string }

/**
 * Tukun tiedoston tuonti yhdellä pudotuksella: PDF luetaan selaimessa ja näytetään esikatselu,
 * sitten valitaan hinnasto (tai luodaan uusi). Käytetään hinnastoissa ja tuotteissa.
 */
export function PriceImport({ fixedList, onStarted }: { fixedList?: List; onStarted?: () => void }) {
  const { orgId } = useOrg()
  const navigate = useNavigate()
  const [file, setFile] = useState<File | null>(null)
  const [pdf, setPdf] = useState<PdfTable | null>(null)
  const [progress, setProgress] = useState<string | null>(null)
  const [lists, setLists] = useState<List[]>([])
  const [target, setTarget] = useState('')
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!file || fixedList) return
    void supabase.from('price_lists').select('id, name, kind').eq('organization_id', orgId).eq('kind', 'purchase').order('name').then(({ data }) => setLists(data ?? []))
  }, [file, fixedList, orgId])

  async function take(f: File) {
    setError(null)
    setPdf(null)
    if (!/\.(pdf|csv|txt|xlsx|xls)$/i.test(f.name)) return setError('Tiedostomuoto ei kelpaa. Käytä PDF-, Excel- tai CSV-tiedostoa.')
    if (f.size > 20 * 1024 * 1024) return setError('Tiedosto on liian suuri (enintään 20 Mt).')
    setFile(f)
    setTarget(fixedList?.id ?? '')
    setName(f.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' '))
    if (!isPdf(f)) return
    setProgress('Luetaan PDF:ää…')
    try {
      const { readPdfTable } = await import('../lib/pdfRead')
      setPdf(await readPdfTable(f, (n, t) => setProgress(`Luetaan PDF:ää… sivu ${n}/${t}`)))
    } catch (e) {
      setFile(null)
      setError(errorMessage(e))
    } finally {
      setProgress(null)
    }
  }

  async function run() {
    if (!file) return
    setBusy(true)
    setError(null)
    try {
      let listId = target
      if (!listId) {
        const { data, error } = await supabase.from('price_lists').insert({ organization_id: orgId, name: name.trim(), kind: 'purchase' }).select('id').single()
        if (error) throw error
        listId = data.id
        setTarget(listId) // uusintayritys ei luo toista hinnastoa
      }
      await startImport(orgId, listId, toUpload(file, pdf), file.name)
      setFile(null)
      onStarted?.()
      navigate(`/hallinta/hinnastot/${listId}`)
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <DropZone onFile={(f) => void take(f)} disabled={busy} />
      {!file && <ErrorBox error={error} />}
      <Modal
        open={!!file}
        onClose={() => !busy && setFile(null)}
        title="Tuo tukun tiedosto"
        description={file?.name}
        footer={
          <>
            <Button variant="secondary" disabled={busy} onClick={() => setFile(null)}>
              Peruuta
            </Button>
            <Button disabled={busy || !!progress || (!target && !name.trim()) || pdf?.method === 'none'} onClick={() => void run()}>
              {busy ? 'Tuodaan…' : 'Tuo ja tarkista'}
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          {progress && (
            <div className="text-center text-sm text-slate-500">
              <Spinner /> {progress}
            </div>
          )}
          {pdf && pdf.method === 'none' && <Notice tone="warn">PDF:stä ei löytynyt tuoterivejä. Pyydä tukulta Excel- tai CSV-tiedosto.</Notice>}
          {pdf && pdf.method !== 'none' && (
            <>
              <Notice tone={pdf.method === 'header' ? 'ok' : 'warn'}>
                Löytyi {pdf.rows.length} tuoteriviä.{' '}
                {pdf.method === 'guess' && 'Sarakeotsikoita ei löytynyt, joten rivit on tulkittu automaattisesti. Tarkista erityisesti hinnat.'}
              </Notice>
              <div className="overflow-x-auto rounded-xl border border-slate-200">
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 text-left text-slate-500">
                    <tr>
                      {['Numero', 'Nimi', 'Yks.', 'Hinta'].map((h) => (
                        <th key={h} className="px-2 py-1.5">
                          {h}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {pdf.rows.slice(0, 8).map((r, i) => (
                      <tr key={i} className="border-t border-slate-100">
                        {r.slice(0, 4).map((c, j) => (
                          <td key={j} className="px-2 py-1">
                            {c || '–'}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {pdf.skipped.length > 0 && (
                <details className="text-xs text-slate-500">
                  <summary className="cursor-pointer">{pdf.skipped.length} riviä jätettiin pois</summary>
                  <ul className="max-h-32 list-disc overflow-y-auto pl-5">
                    {pdf.skipped.slice(0, 50).map((x, i) => (
                      <li key={i}>{x}</li>
                    ))}
                  </ul>
                </details>
              )}
            </>
          )}
          {!fixedList && (
            <>
              <Field label="Mihin hinnastoon?">
                <Select value={target} onChange={(e) => setTarget(e.target.value)}>
                  <option value="">Uusi hinnasto</option>
                  {lists.map((l) => (
                    <option key={l.id} value={l.id}>
                      Päivitä: {l.name}
                    </option>
                  ))}
                </Select>
              </Field>
              {!target && (
                <Field label="Hinnaston nimi">
                  <Input value={name} onChange={(e) => setName(e.target.value)} />
                </Field>
              )}
            </>
          )}
          <p className="text-xs text-slate-500">Tiedosto tarkistetaan ensin. Hinnat ja tuotteet otetaan käyttöön vasta, kun hyväksyt ne.</p>
          <ErrorBox error={error} />
        </div>
      </Modal>
    </>
  )
}
