import type { Session } from '@supabase/supabase-js'
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import { brandUrl } from '../lib/branding'
import { clearLocalData } from '../lib/offline'
import { activeModules, computePerms, NO_FEATURES, NO_PERMS, type Entitlement, type Features, type Perms } from '../lib/perms'
import { supabase, type Tables } from '../lib/supabase'
import { applyFont } from '../lib/fonts'
import { applyFavicon, applyTheme } from '../lib/theme'

type AuthState = {
  loading: boolean
  session: Session | null
  userId: string | null
  profile: Tables<'profiles'> | null
  org: Tables<'organizations'> | null
  perms: Perms
  entitlements: Entitlement[]
  /** Ohjelman toimittajan ylläpitäjä (lisenssit) */
  platformAdmin: boolean
  signOut: () => Promise<void>
  reload: () => Promise<void>
}

const Ctx = createContext<AuthState | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null)
  const [loading, setLoading] = useState(true)
  const [profile, setProfile] = useState<Tables<'profiles'> | null>(null)
  const [org, setOrg] = useState<Tables<'organizations'> | null>(null)
  const [perms, setPerms] = useState<Perms>(NO_PERMS)
  const [entitlements, setEntitlements] = useState<Entitlement[]>([])
  const [platformAdmin, setPlatformAdmin] = useState(false)

  async function loadMembership(userId: string) {
    const [{ data: p }, { data: m }, { data: pa }] = await Promise.all([
      supabase.from('profiles').select('*').eq('id', userId).maybeSingle(),
      supabase
        .from('organization_members')
        .select('roles, organizations(*)')
        .eq('user_id', userId)
        .eq('active', true)
        .order('created_at')
        .limit(1)
        .maybeSingle(),
      supabase.from('platform_admins').select('user_id').eq('user_id', userId).maybeSingle(),
    ])
    const o = (m?.organizations as Tables<'organizations'> | null) ?? null
    let ents: Entitlement[] = []
    if (o) {
      const { data: e } = await supabase.from('module_entitlements').select('module, valid_from, valid_until').eq('organization_id', o.id)
      ents = e ?? []
    }
    setProfile(p ?? null)
    setOrg(o)
    setEntitlements(ents)
    // Paketin ominaisuudet (brändi, oma posti, kanavat …) samalla säännöllä kuin palvelimella.
    let features = NO_FEATURES
    if (o) {
      const { data: f } = await supabase.rpc('my_features', { p_org: o.id })
      if (f) features = { ...NO_FEATURES, ...(f as Partial<Features>) }
    }
    setPerms(o ? computePerms(m?.roles ?? [], activeModules(ents), features) : NO_PERMS)
    setPlatformAdmin(!!pa)
    // Teema vaihtuu aina organisaation mukana; ilman organisaatiota palataan oletukseen.
    // Yrityksen ilme vain, jos brändäys kuuluu pakettiin (tiedot säilyvät, vaikka paketti vaihtuu).
    applyTheme(features.branding ? (o?.brand_color ?? null) : null)
    applyFont(features.branding ? o?.font : null, features.branding ? o?.font_scale : null)
    applyFavicon(features.branding ? brandUrl(o?.icon_path) : null)
  }

  useEffect(() => {
    let mounted = true
    supabase.auth.getSession().then(async ({ data }) => {
      if (!mounted) return
      setSession(data.session)
      if (data.session) await loadMembership(data.session.user.id)
      setLoading(false)
    })
    const { data: sub } = supabase.auth.onAuthStateChange((event, s) => {
      setSession(s)
      if (event === 'SIGNED_IN' && s) {
        setLoading(true)
        // Ei awaitia callbackissa (supabase-js:n lukitus); ladataan seuraavalla tikillä.
        setTimeout(() => void loadMembership(s.user.id).finally(() => setLoading(false)), 0)
      }
      if (event === 'SIGNED_OUT') {
        setProfile(null)
        setOrg(null)
        setPerms(NO_PERMS)
        setEntitlements([])
        setPlatformAdmin(false)
        applyTheme(null)
        applyFont()
        applyFavicon(null)
      }
    })
    return () => {
      mounted = false
      sub.subscription.unsubscribe()
    }
  }, [])

  const value: AuthState = {
    loading,
    session,
    userId: session?.user.id ?? null,
    profile,
    org,
    perms,
    entitlements,
    platformAdmin,
    signOut: async () => {
      await supabase.rpc('end_shift').then(
        () => undefined,
        () => undefined,
      )
      await clearLocalData()
      await supabase.auth.signOut()
    },
    reload: async () => {
      if (session) await loadMembership(session.user.id)
    },
  }

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export function useAuth(): AuthState {
  const v = useContext(Ctx)
  if (!v) throw new Error('useAuth AuthProviderin ulkopuolella')
  return v
}

/** Kirjautuneen käyttäjän organisaatio (sivuilla, jotka vaativat sen). */
export function useOrg() {
  const { org, userId, perms, profile, entitlements } = useAuth()
  if (!org || !userId) throw new Error('Organisaatio puuttuu')
  return { org, orgId: org.id, userId, perms, profile, entitlements }
}
