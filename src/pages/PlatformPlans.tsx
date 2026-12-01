import { Check, Plus, Sparkles, X } from 'lucide-react'
import { useState } from 'react'
import { Badge, Button, Card, ErrorBox, Field, Input, Select } from '../components/ui'
import { errorMessage, fmtDate, fmtDateTime } from '../lib/format'
import { FEATURE_INFO, type Feature } from '../lib/perms'
import { supabase, type Tables } from '../lib/supabase'

export type Plan = Tables<'plans'>
export type Override = Tables<'feature_overrides'>
export type UpgradeRequest = Tables<'upgrade_requests'>
export const FEATURES = Object.keys(FEATURE_INFO) as Feature[]

const featureOn = (p: Plan, f: string) => (p.features as Record<string, unknown>)[f] === true
const limitOf = (p: Plan) => {
  const v = (p.features as Record<string, unknown>).channel_limit
  return v === null ? '' : String(v ?? 0)
}

/** Pakettien sisältö: mitkä ominaisuudet kuuluvat mihinkin pakettiin. Muutos vaikuttaa heti. */
export function PlansPanel({ plans, onChanged }: { plans: Plan[]; onChanged: () => void }) {
  const [error, setError] = useState<string | null>(null)
  async function save(p: Plan, features: Record<string, unknown>) {
    setError(null)
    const { error } = await supabase.rpc('save_plan', { p_key: p.key, p_name: p.name, p_description: p.description, p_features: features as never, p_sort: p.sort })
    if (error) setError(errorMessage(error))
    onChanged()
  }
  return (
    <Card className="overflow-x-auto p-0">
      <ErrorBox error={error} />
      <table className="w-full min-w-[560px] text-sm">
        <thead>
          <tr className="border-b border-slate-100 text-left">
            <th className="px-4 py-3 font-semibold text-slate-500">Ominaisuus</th>
            {plans.map((p) => (
              <th key={p.key} className="px-4 py-3 text-center font-bold">
                {p.name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {FEATURES.map((f) => (
            <tr key={f}>
              <td className="px-4 py-2.5">
                <span className="font-medium">{FEATURE_INFO[f].title}</span>
              </td>
              {plans.map((p) => (
                <td key={p.key} className="px-4 py-2.5 text-center">
                  <input
                    type="checkbox"
                    aria-label={`${p.name}: ${FEATURE_INFO[f].title}`}
                    className="h-5 w-5 accent-primary"
                    checked={featureOn(p, f)}
                    onChange={(e) => void save(p, { ...(p.features as object), [f]: e.target.checked })}
                  />
                </td>
              ))}
            </tr>
          ))}
          <tr>
            <td className="px-4 py-2.5 font-medium">Pyyntökanavia enintään</td>
            {plans.map((p) => (
              <td key={p.key} className="px-4 py-2.5 text-center">
                <input
                  className="w-16 rounded-lg border border-slate-200 px-2 py-1 text-center"
                  defaultValue={limitOf(p)}
                  placeholder="∞"
                  aria-label={`${p.name}: kanavaraja`}
                  onBlur={(e) => {
                    const v = e.target.value.trim()
                    void save(p, { ...(p.features as object), channel_limit: v === '' ? null : Math.max(0, Number(v) || 0) })
                  }}
                />
              </td>
            ))}
          </tr>
        </tbody>
      </table>
      <p className="px-4 pb-3 pt-1 text-xs text-slate-500">Tyhjä kanavaraja = rajaton. Muutos koskee heti kaikkia paketin yrityksiä; tietoja ei poisteta, vaikka ominaisuus poistuu.</p>
    </Card>
  )
}

/** Yrityksen paketti ja lisäosat. */
export function OrgPlanSection({ orgId, planKey, plans, overrides, onChanged }: { orgId: string; planKey: string; plans: Plan[]; overrides: Override[]; onChanged: () => void }) {
  const [adding, setAdding] = useState(false)
  const [f, setF] = useState<Feature>('word_template')
  const [until, setUntil] = useState('')
  const [error, setError] = useState<string | null>(null)
  async function rpc(p: PromiseLike<{ error: unknown }>) {
    setError(null)
    const { error } = await p
    if (error) setError(errorMessage(error))
    onChanged()
  }
  return (
    <div className="mt-3 rounded-xl border border-slate-200 p-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm font-semibold">Paketti</span>
        <select
          aria-label="Paketti"
          className="rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-sm"
          value={planKey}
          onChange={(e) => void rpc(supabase.rpc('set_plan', { p_org: orgId, p_plan: e.target.value }))}
        >
          {plans.map((p) => (
            <option key={p.key} value={p.key}>
              {p.name}
            </option>
          ))}
        </select>
        {overrides.map((o) => (
          <Badge key={o.feature} className="bg-violet-100 text-violet-800">
            <Sparkles size={11} className="mr-1" />
            {FEATURE_INFO[o.feature as Feature]?.title ?? o.feature}
            {o.valid_until && ` → ${fmtDate(o.valid_until)}`}
            <button className="ml-1" aria-label="Poista lisäosa" onClick={() => void rpc(supabase.rpc('set_feature_override', { p_org: orgId, p_feature: o.feature, p_value: null as never }))}>
              <X size={12} />
            </button>
          </Badge>
        ))}
        <Button variant="ghost" className="ml-auto" onClick={() => setAdding(!adding)}>
          <Plus size={16} /> Lisäosa
        </Button>
      </div>
      {adding && (
        <div className="mt-3 grid gap-2 sm:grid-cols-[1fr_160px_auto]">
          <Field label="Ominaisuus">
            <Select value={f} onChange={(e) => setF(e.target.value as Feature)}>
              {FEATURES.map((x) => (
                <option key={x} value={x}>
                  {FEATURE_INFO[x].title}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Voimassa asti">
            <Input type="date" value={until} onChange={(e) => setUntil(e.target.value)} />
          </Field>
          <Button
            className="self-end"
            onClick={() => {
              setAdding(false)
              void rpc(supabase.rpc('set_feature_override', { p_org: orgId, p_feature: f, p_value: true as never, p_valid_until: until || undefined }))
            }}
          >
            Lisää
          </Button>
        </div>
      )}
      <ErrorBox error={error} />
    </div>
  )
}

/** Yritysten päivityspyynnöt. */
export function UpgradeRequestsPanel({ requests, orgName, onChanged }: { requests: UpgradeRequest[]; orgName: (id: string) => string; onChanged: () => void }) {
  const open = requests.filter((r) => r.status === 'open')
  if (open.length === 0) return <p className="text-sm text-slate-500">Ei avoimia päivityspyyntöjä.</p>
  return (
    <div className="space-y-2">
      {open.map((r) => (
        <Card key={r.id} className="flex flex-wrap items-center gap-3">
          <span className="min-w-0 flex-1">
            <span className="block font-semibold">
              {orgName(r.organization_id)} · {FEATURE_INFO[r.feature as Feature]?.title ?? r.feature}
            </span>
            <span className="block text-xs text-slate-500">{fmtDateTime(r.created_at)}</span>
          </span>
          <Button
            variant="success"
            onClick={async () => {
              await supabase.rpc('set_feature_override', { p_org: r.organization_id, p_feature: r.feature, p_value: true as never })
              onChanged()
            }}
          >
            <Check size={16} /> Lisää lisäosaksi
          </Button>
          <Button
            variant="ghost"
            onClick={async () => {
              await supabase.rpc('close_upgrade_request', { p_id: r.id, p_status: 'declined' })
              onChanged()
            }}
          >
            Sulje
          </Button>
        </Card>
      ))}
    </div>
  )
}
