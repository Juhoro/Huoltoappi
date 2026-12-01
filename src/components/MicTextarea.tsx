import { Mic, Square } from 'lucide-react'
import { useEffect, useRef, useState, type TextareaHTMLAttributes } from 'react'
import { createTranscriber } from '../lib/transcriber'

// Mikrofoni on yhdellä kentällä kerrallaan: uuden sanelun aloitus lopettaa edellisen.
let stopCurrent: (() => void) | null = null

/** Asettaa arvon niin, että React saa tavallisen onChange-tapahtuman (toimii myös defaultValue-kentillä). */
function setNativeValue(el: HTMLTextAreaElement, value: string) {
  Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(el, value)
  el.dispatchEvent(new Event('input', { bubbles: true }))
}

/** Tekstikenttä, jonka kulmassa on mikrofoni. Puhe lisätään tekstin perään ja sitä voi muokata. */
export function MicTextarea({ className = '', ...props }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  const ref = useRef<HTMLTextAreaElement>(null)
  const rec = useRef(createTranscriber())
  const [listening, setListening] = useState(false)
  const [interim, setInterim] = useState('')
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    const t = rec.current
    return () => t.stop()
  }, [])

  function toggle() {
    if (listening) return rec.current.stop()
    stopCurrent?.()
    setError(null)
    setListening(true)
    const stop = () => rec.current.stop()
    stopCurrent = stop
    rec.current.start({
      onFinal: (text) => {
        const el = ref.current
        if (!el || !text) return
        const sep = el.value && !/\s$/.test(el.value) ? ' ' : ''
        const next = el.value + sep + text
        setNativeValue(el, el.maxLength > 0 ? next.slice(0, el.maxLength) : next)
      },
      onInterim: setInterim,
      onError: setError,
      onEnd: () => {
        setListening(false)
        setInterim('')
        if (stopCurrent === stop) stopCurrent = null
        // Kentät, jotka tallentuvat poistuttaessa (onBlur), tallentuvat myös sanelun jälkeen.
        const el = ref.current
        if (el) {
          el.focus({ preventScroll: true })
          el.blur()
        }
      },
    })
  }

  const available = rec.current.supported && !props.disabled && !props.readOnly
  return (
    <span className="relative block">
      <textarea ref={ref} {...props} className={`${className} ${available ? 'pr-14' : ''}`} />
      {available && (
        <button
          type="button"
          onClick={(e) => {
            e.preventDefault() // kenttä on usein <label>-elementin sisällä
            toggle()
          }}
          aria-pressed={listening}
          aria-label={listening ? 'Lopeta sanelu' : 'Sanele'}
          title={listening ? 'Lopeta sanelu' : 'Sanele'}
          className={`absolute right-2 top-2 flex h-10 w-10 items-center justify-center rounded-full transition active:scale-90 ${listening ? 'animate-pulse bg-rose-600 text-white' : 'bg-brand-100 text-brand-700 hover:bg-brand-50'}`}
        >
          {listening ? <Square size={16} /> : <Mic size={19} />}
        </button>
      )}
      {listening && <span className="mt-1 block text-sm italic text-slate-500">{interim || 'Kuuntelen…'}</span>}
      {error && <span className="mt-1 block text-sm text-rose-700">{error}</span>}
    </span>
  )
}
