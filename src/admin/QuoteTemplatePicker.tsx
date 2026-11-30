import { Check, Eye } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useAuth, useOrg } from '../auth/AuthProvider'
import { Badge, Button, Card, CardHeader, ErrorBox, Modal, Notice, Spinner } from '../components/ui'
import { QUOTE_DESIGNS, toDesign, type QuoteDesign } from '../documents/quoteDesigns'
import { errorMessage } from '../lib/format'
import { supabase } from '../lib/supabase'

/**
 * Valmiiden tarjouspohjien valitsin. Esikatselut ovat oikeita PDF-sivuja yrityksen omilla
 * tiedoilla, logolla ja värillä, eli juuri sitä mitä asiakas saa.
 */
export function QuoteTemplatePicker({ wordActive, onChanged }: { wordActive: string | null; onChanged: () => void }) {
  const { org } = useOrg()
  const { reload } = useAuth()
  const [images, setImages] = useState<Partial<Record<QuoteDesign, { small: string; pdf: Blob }>>>({})
  const [open, setOpen] = useState<QuoteDesign | null>(null)
  const [busy, setBusy] = useState<QuoteDesign | null>(null)
  const [error, setError] = useState<string | null>(null)
  const current = wordActive ? null : toDesign(org.quote_template)

  useEffect(() => {
    let live = true
    void (async () => {
      try {
        const [{ sampleQuotePdf }, { pdfToImage }] = await Promise.all([import('../documents/documents'), import('../lib/pdfRead')])
        for (const d of QUOTE_DESIGNS) {
          const pdf = await sampleQuotePdf(org, d.key)
          const small = await pdfToImage(pdf, 900)
          if (!live) return
          setImages((m) => ({ ...m, [d.key]: { small, pdf } }))
        }
      } catch (e) {
        if (live) setError(`Esikatselua ei voitu luoda: ${errorMessage(e)}`)
      }
    })()
    return () => {
      live = false
    }
  }, [org])

  async function choose(key: QuoteDesign) {
    setBusy(key)
    setError(null)
    try {
      const { error } = await supabase.from('organizations').update({ quote_template: key }).eq('id', org.id)
      if (error) throw error
      // Oma Word-pohja menisi valmiin edelle: valinta palauttaa valmiin pohjan (Word-pohja jää talteen).
      if (wordActive) {
        const r = await supabase.functions.invoke('template-admin', { body: { action: 'use_builtin', orgId: org.id } })
        if (r.error) throw r.error
      }
      await reload()
      onChanged()
      setOpen(null)
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setBusy(null)
    }
  }

  const shown = QUOTE_DESIGNS.find((d) => d.key === open)
  return (
    <Card className="space-y-4">
      <CardHeader title="Valitse tarjouspohja" sub="Esikatselussa ovat yrityksesi omat tiedot, logo ja väri. Valinta koskee uusia tarjouksia, lähetetyt eivät muutu." />
      {wordActive && <Notice>Käytössä on nyt mukautettu Word-pohja: {wordActive}. Valitse alta valmis pohja, jos haluat vaihtaa siihen.</Notice>}
      <ErrorBox error={error} />
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {QUOTE_DESIGNS.map((d) => {
          const active = current === d.key
          const img = images[d.key]
          return (
            <div key={d.key} data-testid={`design-${d.key}`} className={`flex flex-col overflow-hidden rounded-2xl border bg-white transition ${active ? 'border-primary ring-2 ring-primary' : 'border-slate-200 hover:border-slate-400'}`}>
              <button type="button" aria-label={`Esikatsele ${d.name}`} onClick={() => setOpen(d.key)} className="group relative block aspect-[210/297] w-full overflow-hidden border-b border-slate-100 bg-slate-50">
                {img ? <img src={img.small} alt={`Tarjouspohja ${d.name}`} className="h-full w-full object-cover object-top" /> : error ? null : <Spinner />}
                <span className="absolute bottom-2 right-2 flex items-center gap-1 rounded-full bg-white/95 px-2 py-1 text-xs font-semibold shadow-sm">
                  <Eye size={13} /> Suurenna
                </span>
              </button>
              <div className="flex flex-1 flex-col gap-2 p-3">
                <div className="flex items-center justify-between gap-2">
                  <p className="font-bold">{d.name}</p>
                  {active && (
                    <Badge className="bg-emerald-100 text-emerald-800">
                      <Check size={12} className="mr-0.5 inline" /> Käytössä
                    </Badge>
                  )}
                </div>
                <p className="flex-1 text-xs text-slate-500">{d.text}</p>
                {!active && (
                  <Button variant="secondary" disabled={!!busy} onClick={() => void choose(d.key)}>
                    {busy === d.key ? 'Vaihdetaan…' : 'Ota käyttöön'}
                  </Button>
                )}
              </div>
            </div>
          )
        })}
      </div>
      <Modal
        open={!!shown}
        onClose={() => setOpen(null)}
        title={shown ? `Tarjouspohja: ${shown.name}` : ''}
        footer={
          shown && (
            <>
              <Button
                variant="secondary"
                disabled={!images[shown.key]}
                onClick={() => {
                  const url = URL.createObjectURL(images[shown.key]!.pdf)
                  window.open(url, '_blank')
                  setTimeout(() => URL.revokeObjectURL(url), 60_000)
                }}
              >
                Avaa PDF
              </Button>
              <Button disabled={!!busy || current === shown.key} onClick={() => void choose(shown.key)}>
                {current === shown.key ? 'Käytössä' : busy ? 'Vaihdetaan…' : 'Ota käyttöön'}
              </Button>
            </>
          )
        }
      >
        {shown && (images[shown.key] ? <img src={images[shown.key]!.small} alt={`Esikatselu: ${shown.name}`} className="w-full rounded-lg border border-slate-200" /> : <Spinner />)}
      </Modal>
    </Card>
  )
}
