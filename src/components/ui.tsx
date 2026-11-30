import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode, SelectHTMLAttributes, TextareaHTMLAttributes } from 'react'
import { useEffect } from 'react'
import { createPortal } from 'react-dom'
import { Link } from 'react-router-dom'
import { MicTextarea } from './MicTextarea'

type Variant = 'primary' | 'secondary' | 'danger' | 'ghost' | 'success'

const VARIANTS: Record<Variant, string> = {
  primary: 'bg-primary text-white shadow-[0_1px_2px_rgba(15,23,42,0.16),inset_0_1px_0_rgba(255,255,255,0.14)] hover:bg-primary-hover hover:shadow-[0_6px_16px_-6px_var(--primary)] disabled:bg-slate-300 disabled:shadow-none',
  secondary: 'bg-white text-ink ring-1 ring-inset ring-slate-200 shadow-[0_1px_2px_rgba(15,23,42,0.05)] hover:ring-slate-300 hover:shadow-[0_4px_12px_-4px_rgba(15,23,42,0.18)] disabled:text-slate-400 disabled:shadow-none',
  danger: 'bg-rose-600 text-white shadow-[0_1px_2px_rgba(15,23,42,0.16),inset_0_1px_0_rgba(255,255,255,0.14)] hover:bg-rose-700 hover:shadow-[0_6px_16px_-6px_#e11d48] disabled:bg-rose-300 disabled:shadow-none',
  ghost: 'text-slate-700 hover:bg-slate-100',
  success: 'bg-emerald-700 text-white shadow-[0_1px_2px_rgba(15,23,42,0.16),inset_0_1px_0_rgba(255,255,255,0.14)] hover:bg-emerald-800 hover:shadow-[0_6px_16px_-6px_#047857] disabled:bg-emerald-300 disabled:shadow-none',
}
// Painallus tuntuu: pieni kutistuminen ja pehmeät siirtymät.
const PRESS =
  'transition-all duration-200 ease-out hover:-translate-y-px active:translate-y-0 active:scale-[0.97] disabled:translate-y-0 disabled:active:scale-100 [&_svg]:transition-transform [&_svg]:duration-200 hover:[&_svg]:scale-110 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600'

export function Button({
  variant = 'primary',
  big = false,
  className = '',
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; big?: boolean }) {
  return (
    <button
      className={`inline-flex items-center justify-center gap-2 rounded-xl font-semibold ${PRESS} disabled:cursor-not-allowed ${
        big ? 'tap px-5 py-3 text-lg' : 'px-3.5 py-2 text-sm'
      } ${VARIANTS[variant]} ${className}`}
      {...rest}
    />
  )
}

export function LinkButton({ to, variant = 'secondary', className = '', children }: { to: string; variant?: Variant; className?: string; children: ReactNode }) {
  return (
    <Link to={to} className={`inline-flex items-center justify-center gap-2 rounded-xl px-3.5 py-2 text-sm font-semibold ${PRESS} ${VARIANTS[variant]} ${className}`}>
      {children}
    </Link>
  )
}

export function Card({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <div className={`rounded-2xl bg-white p-4 shadow-[0_0_0_1px_rgba(15,23,42,0.06),0_1px_2px_rgba(15,23,42,0.04),0_8px_24px_-16px_rgba(15,23,42,0.14)] ${className}`}>{children}</div>
}

type Tone = 'slate' | 'brand' | 'amber' | 'emerald' | 'rose' | 'violet' | 'sky'
const TONES: Record<Tone, string> = {
  slate: 'bg-slate-100 text-slate-600',
  brand: 'bg-brand-50 text-brand-700',
  amber: 'bg-amber-50 text-amber-700',
  emerald: 'bg-emerald-50 text-emerald-700',
  rose: 'bg-rose-50 text-rose-700',
  violet: 'bg-violet-50 text-violet-700',
  sky: 'bg-sky-50 text-sky-700',
}

/** Tilastokortti listasivujen yläosaan: ikoni, arvo ja selite. Klikattava toimii suodattimena. */
export function StatTile({
  icon,
  label,
  value,
  sub,
  tone = 'slate',
  to,
  onClick,
  active,
}: {
  icon: ReactNode
  label: string
  value: ReactNode
  sub?: ReactNode
  tone?: Tone
  to?: string
  onClick?: () => void
  active?: boolean
}) {
  const inner = (
    <>
      <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${TONES[tone]}`}>{icon}</span>
      <span className="min-w-0">
        <span className="block text-xs font-medium text-slate-500">{label}</span>
        <span className="block truncate text-xl font-bold tracking-tight">{value}</span>
        {sub && <span className="block truncate text-xs text-slate-500">{sub}</span>}
      </span>
    </>
  )
  const cls = `flex min-w-[168px] items-center gap-3 rounded-2xl border bg-white p-3.5 text-left shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition-all duration-200 ease-out [&>span:first-child]:transition-transform [&>span:first-child]:duration-200 ${
    active ? 'border-primary ring-1 ring-primary' : 'border-slate-200/80'
  } ${to || onClick ? 'hover:-translate-y-0.5 hover:shadow-[0_10px_24px_-14px_rgba(15,23,42,0.3)] hover:[&>span:first-child]:scale-105 active:translate-y-0 active:scale-[0.99]' : ''}`
  if (to)
    return (
      <Link to={to} className={cls}>
        {inner}
      </Link>
    )
  if (onClick)
    return (
      <button type="button" onClick={onClick} className={cls} aria-pressed={active}>
        {inner}
      </button>
    )
  return <div className={cls}>{inner}</div>
}

/** Tilastokorttien rivi: puhelimella vieritettävä, isommalla ruudukko. */
export function StatRow({ children, cols = 4 }: { children: ReactNode; cols?: 3 | 4 }) {
  return (
    <div className={`stagger -mx-4 mb-5 flex gap-3 overflow-x-auto px-4 pb-1 sm:mx-0 sm:grid sm:overflow-visible sm:px-0 ${cols === 3 ? 'sm:grid-cols-3' : 'sm:grid-cols-2 lg:grid-cols-4'}`}>
      {children}
    </div>
  )
}

/** Rivikortti listoihin: tunnus, otsikko, lisätiedot ja oikean reunan sisältö. */
export function ListCard({
  to,
  onClick,
  leading,
  title,
  meta,
  trailing,
  accent,
  children,
}: {
  to?: string
  onClick?: () => void
  leading?: ReactNode
  title: ReactNode
  meta?: ReactNode
  trailing?: ReactNode
  /** Vasemman reunan väriraita tilan mukaan, esim. 'bg-amber-400' */
  accent?: string
  children?: ReactNode
}) {
  const body = (
    <>
      {accent && <span className={`absolute inset-y-3 left-0 w-1 rounded-r-full ${accent}`} />}
      {leading && <span className="shrink-0">{leading}</span>}
      <span className="min-w-0 flex-1">
        <span className="block truncate font-semibold text-slate-900">{title}</span>
        {meta && <span className="mt-0.5 block truncate text-sm text-slate-500">{meta}</span>}
        {children}
      </span>
      {trailing && <span className="flex shrink-0 flex-col items-end gap-1 text-right">{trailing}</span>}
    </>
  )
  const cls =
    'group relative flex w-full items-center gap-3 rounded-2xl border border-slate-200/80 bg-white px-4 py-3 text-left shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition-all duration-200 ease-out hover:-translate-y-0.5 hover:border-slate-300 hover:shadow-[0_10px_24px_-14px_rgba(15,23,42,0.3)] active:translate-y-0 active:scale-[0.995]'
  if (to)
    return (
      <Link to={to} className={cls}>
        {body}
      </Link>
    )
  if (onClick)
    return (
      <button type="button" onClick={onClick} className={cls}>
        {body}
      </button>
    )
  return <div className={cls}>{body}</div>
}

/** Pyöreä tunnus (nimikirjaimet tai ikoni) listariveille. */
export function Avatar({ name, color, icon, size = 40, tone }: { name?: string; color?: string; icon?: ReactNode; size?: number; tone?: Tone }) {
  const initials = (name ?? '')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join('')
  if (tone)
    return (
      <span className={`flex items-center justify-center rounded-xl ${TONES[tone]}`} style={{ width: size, height: size }}>
        {icon ?? initials}
      </span>
    )
  return (
    <span
      className="flex items-center justify-center rounded-xl text-sm font-bold text-white"
      style={{ width: size, height: size, background: color ?? 'linear-gradient(135deg, var(--brand), color-mix(in oklab, var(--brand) 55%, #0f172a))' }}
    >
      {icon ?? initials}
    </span>
  )
}


export function Badge({ children, className = '' }: { children: ReactNode; className?: string }) {
  // Kevyt tilamerkki: hento tausta ja väripiste. Täysväriset (valkoinen teksti) ilman pistettä.
  const solid = className.includes('text-white')
  return (
    <span
      className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg px-2 py-1 text-xs font-semibold leading-none ${className} ${
        solid ? '' : "before:h-1.5 before:w-1.5 before:shrink-0 before:rounded-full before:bg-current before:opacity-70 before:content-['']"
      }`}
    >
      {children}
    </span>
  )
}

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 block text-sm font-medium text-slate-700">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-slate-500">{hint}</span>}
    </label>
  )
}

const inputCls =
  'w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-base shadow-[0_1px_2px_rgba(15,23,42,0.04)] outline-none transition-[border-color,box-shadow] duration-150 hover:border-slate-300 focus:border-brand-600 focus:ring-4 focus:ring-brand-100'

export function Input(props: InputHTMLAttributes<HTMLInputElement>) {
  return <input {...props} className={`${inputCls} ${props.className ?? ''}`} />
}

/** Monirivinen kenttä; sanelu on aina mukana, ellei sitä poisteta (voice={false}). */
export function Textarea({ voice = true, ...props }: TextareaHTMLAttributes<HTMLTextAreaElement> & { voice?: boolean }) {
  const cls = `${inputCls} ${props.className ?? ''}`
  return voice ? <MicTextarea {...props} className={cls} /> : <textarea {...props} className={cls} />
}

export function Select(props: SelectHTMLAttributes<HTMLSelectElement>) {
  return <select {...props} className={`${inputCls} ${props.className ?? ''}`} />
}

export function Spinner({ label = 'Ladataan…' }: { label?: string }) {
  return (
    <div className="flex items-center justify-center gap-3 p-8 text-slate-500" role="status">
      <span className="h-5 w-5 animate-spin rounded-full border-2 border-slate-300 border-t-slate-700" />
      {label}
    </div>
  )
}

export function Empty({ title, children, icon }: { title: string; children?: ReactNode; icon?: ReactNode }) {
  return (
    <div className="animate-fade-in rounded-2xl border border-dashed border-slate-300 bg-white/60 p-8 text-center">
      {icon && <span className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-100 text-slate-500">{icon}</span>}
      <p className="font-semibold text-slate-700">{title}</p>
      {children && <div className="mt-1 text-sm text-slate-500">{children}</div>}
    </div>
  )
}

export function ErrorBox({ error }: { error: string | null | undefined }) {
  if (!error) return null
  return <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800" role="alert">{error}</div>
}

export function Notice({ children, tone = 'info' }: { children: ReactNode; tone?: 'info' | 'warn' | 'ok' }) {
  const cls = { info: 'border-sky-200 bg-sky-50 text-sky-900', warn: 'border-amber-200 bg-amber-50 text-amber-900', ok: 'border-emerald-200 bg-emerald-50 text-emerald-900' }[tone]
  return <div className={`rounded-xl border px-3 py-2 text-sm ${cls}`}>{children}</div>
}

export function PageHeader({ title, subtitle, actions, icon }: { title: string; subtitle?: ReactNode; actions?: ReactNode; icon?: ReactNode }) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
      <div className="flex min-w-0 items-center gap-3">
        {icon && (
          <span className="hidden h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-brand-100 text-brand-700 sm:flex">{icon}</span>
        )}
        <div className="min-w-0">
          <h1 className="text-2xl font-bold tracking-tight">{title}</h1>
          {subtitle && <p className="text-sm text-slate-500">{subtitle}</p>}
        </div>
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  )
}

export function Modal({
  open,
  onClose,
  title,
  description,
  footer,
  children,
}: {
  open: boolean
  onClose: () => void
  title: string
  description?: ReactNode
  /** Toimintopainikkeet: näytetään aina näkyvissä dialogin alareunassa. */
  footer?: ReactNode
  children: ReactNode
}) {
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      window.removeEventListener('keydown', onKey)
      document.body.style.overflow = prev
    }
  }, [open, onClose])
  if (!open) return null
  // Portaalina bodyyn: sivun siirtymäanimaatio rajaisi muuten taustan sivun alueelle.
  return createPortal(
    <div className="animate-fade-in fixed inset-0 z-[1000] flex items-end justify-center bg-slate-900/40 backdrop-blur-[2px] sm:items-center sm:p-4" onClick={onClose}>
      <div
        className="animate-sheet-up sm:animate-pop-in flex max-h-[92vh] w-full flex-col overflow-hidden rounded-t-3xl bg-white shadow-2xl sm:max-w-md sm:rounded-2xl"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label={title}
      >
        <div className="flex items-start justify-between gap-3 px-5 pt-5 pb-3">
          <div className="min-w-0">
            <h2 className="text-lg font-bold leading-snug">{title}</h2>
            {description && <p className="mt-0.5 text-sm text-slate-500">{description}</p>}
          </div>
          <button
            onClick={onClose}
            className="-mt-1 -mr-2 flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-2xl leading-none text-slate-400 hover:bg-slate-100 hover:text-slate-700"
            aria-label="Sulje"
          >
            ×
          </button>
        </div>
        <div className="flex-1 overflow-y-auto px-5 pb-5">{children}</div>
        {footer && <div className="flex gap-2 border-t border-slate-100 bg-slate-50 px-5 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))] sm:py-4 [&>*]:flex-1 sm:justify-end sm:[&>*]:flex-none">{footer}</div>}
      </div>
    </div>,
    document.body,
  )
}

/** Kortin otsikkorivi: otsikko vasemmalla, toiminnot oikealla. */
export function CardHeader({ title, actions, sub }: { title: ReactNode; actions?: ReactNode; sub?: ReactNode }) {
  return (
    <div className="mb-3 flex items-center justify-between gap-3">
      <div className="min-w-0">
        <h2 className="font-bold">{title}</h2>
        {sub && <p className="text-xs text-slate-500">{sub}</p>}
      </div>
      {actions && <div className="flex shrink-0 items-center gap-1">{actions}</div>}
    </div>
  )
}

/** Pieni ikoninappi (esim. rivin poisto), riittävän iso osua myös sormella. */
export function IconButton({ label, className = '', children, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-slate-400 transition hover:bg-rose-50 hover:text-rose-600 active:scale-90 disabled:opacity-40 ${className}`}
      {...rest}
    >
      {children}
    </button>
  )
}

export function Stepper({ value, onChange, step = 1, min = 0 }: { value: number; onChange: (v: number) => void; step?: number; min?: number }) {
  return (
    <div className="inline-flex items-center rounded-xl border border-slate-300 bg-white">
      <button type="button" className="tap w-12 text-2xl font-bold text-slate-700" onClick={() => onChange(Math.max(min, +(value - step).toFixed(3)))} aria-label="Vähennä">
        −
      </button>
      <input
        inputMode="decimal"
        className="w-16 border-x border-slate-200 py-2 text-center text-lg font-semibold outline-none"
        value={String(value).replace('.', ',')}
        onChange={(e) => {
          const n = Number(e.target.value.replace(',', '.'))
          if (!Number.isNaN(n)) onChange(Math.max(min, n))
        }}
      />
      <button type="button" className="tap w-12 text-2xl font-bold text-slate-700" onClick={() => onChange(+(value + step).toFixed(3))} aria-label="Lisää">
        +
      </button>
    </div>
  )
}
