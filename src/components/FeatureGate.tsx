import { Lock, Sparkles } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { useOrg } from '../auth/AuthProvider'
import { errorMessage } from '../lib/format'
import { FEATURE_INFO, type Feature } from '../lib/perms'
import { supabase } from '../lib/supabase'
import { Badge, Button, Card } from './ui'

/** Pieni paketin merkki lukitun ominaisuuden viereen. */
export function PlanBadge({ feature }: { feature: Feature }) {
  return (
    <Badge className="bg-violet-100 text-violet-800">
      <Lock size={11} className="mr-1" />
      {FEATURE_INFO[feature].plan}
    </Badge>
  )
}

/** Päivityspyyntö ohjelman ylläpidolle (näkyy Ylläpito-näkymässä). Vain pääkäyttäjä. */
export function UpgradeButton({ feature }: { feature: Feature }) {
  const { orgId, perms } = useOrg()
  const [state, setState] = useState<'idle' | 'busy' | 'sent' | string>('idle')
  if (!perms.admin) return <p className="text-xs text-slate-500">Pyydä pääkäyttäjää tilaamaan ominaisuus.</p>
  if (state === 'sent') return <p className="text-sm font-semibold text-emerald-700">✓ Pyyntö lähetetty – olemme yhteydessä.</p>
  return (
    <div className="space-y-1">
      <Button
        variant="secondary"
        disabled={state === 'busy'}
        onClick={async () => {
          setState('busy')
          const { error } = await supabase.rpc('request_upgrade', { p_org: orgId, p_feature: feature })
          setState(error ? errorMessage(error) : 'sent')
        }}
      >
        <Sparkles size={16} /> Pyydä päivitystä
      </Button>
      {!['idle', 'busy', 'sent'].includes(state) && <p className="text-xs text-rose-700">{state}</p>}
    </div>
  )
}

/**
 * Pakettiin sidottu osio: näytetään sisältö, tai lukittu kortti, jossa kerrotaan mitä
 * paketti tuo. Varsinainen suojaus on aina palvelimella (has_feature).
 */
export function FeatureGate({ feature, children }: { feature: Feature; children: ReactNode }) {
  const { perms } = useOrg()
  if (perms.features[feature]) return <>{children}</>
  const info = FEATURE_INFO[feature]
  return (
    <Card className="animate-fade-in flex flex-col gap-4 sm:flex-row sm:items-center">
      <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-violet-50 text-violet-700">
        <Lock size={22} />
      </span>
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-center gap-2 font-bold">
          {info.title} <PlanBadge feature={feature} />
        </p>
        <p className="mt-0.5 text-sm text-slate-600">{info.text}</p>
      </div>
      <UpgradeButton feature={feature} />
    </Card>
  )
}
