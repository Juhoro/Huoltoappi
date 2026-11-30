import { useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react'

type Box = { x: number; y: number; w: number; h: number }

/** Valitun kohdan sijainti, jotta korostus voi liukua valinnasta toiseen. */
export function useIndicator(ref: RefObject<HTMLElement | null>, selector: string, dep: unknown): Box | null {
  const [box, setBox] = useState<Box | null>(null)
  useLayoutEffect(() => {
    const root = ref.current
    if (!root) return
    const measure = () => {
      const el = root.querySelector<HTMLElement>(selector)
      if (!el) return setBox(null)
      const a = root.getBoundingClientRect()
      const b = el.getBoundingClientRect()
      const next = { x: b.left - a.left + root.scrollLeft, y: b.top - a.top + root.scrollTop, w: b.width, h: b.height }
      setBox((old) => (old && old.x === next.x && old.y === next.y && old.w === next.w && old.h === next.h ? old : next))
    }
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(root)
    for (const c of root.children) ro.observe(c)
    return () => ro.disconnect()
  }, [ref, selector, dep])
  return box
}

/** Liukuva korostus. Ensimmäinen sijainti asetetaan ilman liikettä. */
export function Indicator({ box, className }: { box: Box | null; className: string }) {
  const seen = useRef(false)
  const animate = seen.current
  useLayoutEffect(() => {
    if (box) seen.current = true
  }, [box])
  if (!box) return null
  return (
    <span
      aria-hidden
      className={`pointer-events-none absolute left-0 top-0 ${animate ? 'transition-[transform,width,height] duration-300 ease-[cubic-bezier(0.3,0.9,0.3,1)]' : ''} ${className}`}
      style={{ transform: `translate(${box.x}px, ${box.y}px)`, width: box.w, height: box.h }}
    />
  )
}

export type SegmentItem<K extends string> = { key: K; label: ReactNode; count?: number }

/** Välilehdet ja suodattimet: korostus liukuu valittuun. Kapealla näytöllä vieritettävä. */
export function Segmented<K extends string>({ items, value, onChange, label, size = 'md' }: { items: readonly SegmentItem<K>[]; value: K; onChange: (k: K) => void; label: string; size?: 'sm' | 'md' }) {
  const ref = useRef<HTMLDivElement>(null)
  const box = useIndicator(ref, '[data-active="true"]', `${value}:${items.length}`)
  return (
    <div role="group" aria-label={label} className="-mx-1 max-w-full overflow-x-auto px-1 py-1 [scrollbar-width:none]">
      <div ref={ref} className="relative inline-flex gap-0.5 rounded-2xl bg-slate-200/60 p-1">
        <Indicator box={box} className="rounded-xl bg-white shadow-[0_1px_3px_rgba(15,23,42,0.12)]" />
        {items.map((i) => {
          const active = i.key === value
          return (
            <button
              key={i.key}
              type="button"
              data-active={active}
              aria-pressed={active}
              onClick={() => onChange(i.key)}
              className={`relative whitespace-nowrap rounded-xl font-semibold transition-colors duration-200 active:scale-[0.97] ${size === 'sm' ? 'px-3 py-1.5 text-sm' : 'px-3.5 py-2 text-sm'} ${active ? 'text-primary' : 'text-slate-600 hover:text-ink'}`}
            >
              {i.label}
              {i.count !== undefined && <span className="ml-1.5 text-xs font-medium opacity-60">{i.count}</span>}
            </button>
          )
        })}
      </div>
    </div>
  )
}
