import { CheckCircle2, FileText, PenLine, Plus, Send, TrendingUp } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useOrg } from '../auth/AuthProvider'
import { CustomerSitePicker, emptyCustomerSite, ensureCustomer } from '../components/CustomerSitePicker'
import { Avatar, Badge, Button, Empty, ErrorBox, Field, Input, ListCard, Modal, PageHeader, Spinner, StatRow, StatTile, Textarea } from '../components/ui'
import { Segmented } from '../components/Segmented'
import { errorMessage, fmtDate, fmtEur, joinDot, place, QUOTE_STATUS } from '../lib/format'
import { quoteTotals } from '../lib/pricing'
import { supabase, type Tables } from '../lib/supabase'
import { useRealtime } from './data'

type Row = Tables<'quotes'> & {
  customers: { name: string } | null
  quote_lines: { qty: number; unit_price: number; vat_rate: number; discount_pct: number; unit_cost: number | null }[]
}

const TABS = [
  { key: 'open', label: 'Avoimet', match: (s: string) => s === 'draft' || s === 'sent' },
  { key: 'accepted', label: 'Hyväksytyt', match: (s: string) => s === 'accepted' },
  { key: 'rejected', label: 'Hylätyt', match: (s: string) => s === 'rejected' },
  { key: 'all', label: 'Kaikki', match: () => true },
] as const

export function Quotes() {
  const { orgId } = useOrg()
  const navigate = useNavigate()
  const [rows, setRows] = useState<Row[] | null>(null)
  const [tab, setTab] = useState<(typeof TABS)[number]['key']>('open')
  const [newOpen, setNewOpen] = useState(false)

  const load = useCallback(async () => {
    const { data } = await supabase
      .from('quotes')
      .select('*, customers(name), quote_lines(qty, unit_price, vat_rate, discount_pct, unit_cost)')
      .eq('organization_id', orgId)
      .order('created_at', { ascending: false })
      .limit(300)
    setRows((data ?? []) as unknown as Row[])
  }, [orgId])
  useEffect(() => {
    void load()
  }, [load])
  useRealtime('quotes', ['quotes'], load)

  if (!rows) return <Spinner />
  const t = TABS.find((x) => x.key === tab)!
  const shown = rows.filter((r) => t.match(r.status))
  const sum = (st: string[]) => rows.filter((r) => st.includes(r.status)).reduce((a, r) => a + quoteTotals(r.quote_lines).net, 0)
  const cnt = (st: string[]) => rows.filter((r) => st.includes(r.status)).length
  const margins = rows.filter((r) => r.status !== 'rejected').map((r) => quoteTotals(r.quote_lines).marginPct).filter((m): m is number => m != null)
  const avgMargin = margins.length ? Math.round((margins.reduce((a, b) => a + b, 0) / margins.length) * 10) / 10 : null
  const ACCENT: Record<string, string> = { draft: 'bg-slate-300', sent: 'bg-sky-500', accepted: 'bg-emerald-500', rejected: 'bg-rose-400' }

  return (
    <div>
      <PageHeader
        title="Tarjoukset"
        icon={<FileText size={22} />}
        subtitle={`${cnt(['draft', 'sent'])} avointa tarjousta`}
        actions={
          <Button onClick={() => setNewOpen(true)}>
            <Plus size={16} /> Uusi tarjous
          </Button>
        }
      />
      <StatRow>
        <StatTile icon={<PenLine size={20} />} label="Luonnokset" value={cnt(['draft'])} sub={fmtEur(sum(['draft'])) + ' + alv'} tone="slate" onClick={() => setTab('open')} active={tab === 'open'} />
        <StatTile icon={<Send size={20} />} label="Odottaa vastausta" value={fmtEur(sum(['sent']))} sub={`${cnt(['sent'])} lähetettyä`} tone="sky" onClick={() => setTab('open')} />
        <StatTile icon={<CheckCircle2 size={20} />} label="Hyväksytyt" value={fmtEur(sum(['accepted']))} sub={`${cnt(['accepted'])} tarjousta`} tone="emerald" onClick={() => setTab('accepted')} active={tab === 'accepted'} />
        <StatTile icon={<TrendingUp size={20} />} label="Keskimääräinen kate" value={avgMargin == null ? '–' : `${avgMargin.toLocaleString('fi-FI')} %`} sub="Ei näy asiakkaalle" tone="violet" />
      </StatRow>
      <div className="mb-4">
        <Segmented label="Tarjousten tila" items={TABS.map((x) => ({ key: x.key, label: x.label, count: rows.filter((r) => x.match(r.status)).length }))} value={tab} onChange={setTab} />
      </div>
      {shown.length === 0 ? (
        <Empty title="Ei tarjouksia" icon={<FileText size={22} />}>
          Tee tarjous saapuneesta pyynnöstä tai suoraan uudella tarjouksella.
        </Empty>
      ) : (
        <div className="stagger grid grid-cols-1 gap-2 xl:grid-cols-2">
          {shown.map((r) => {
            const tot = quoteTotals(r.quote_lines)
            return (
              <ListCard
                key={r.id}
                to={`/hallinta/tarjoukset/${r.id}`}
                accent={ACCENT[r.status]}
                leading={<Avatar tone="brand" icon={<FileText size={19} />} />}
                title={r.title}
                meta={joinDot(r.customers?.name, place(r.address, r.city), r.revision > 1 && `versio ${r.revision}`, r.sent_at && `lähetetty ${fmtDate(r.sent_at)}`)}
                trailing={
                  <>
                    <span className="font-bold">{fmtEur(tot.net)}</span>
                    <span className="flex items-center gap-1.5">
                      {tot.marginPct != null && <span className="text-xs text-slate-500">kate {tot.marginPct.toLocaleString('fi-FI')} %</span>}
                      <Badge className={QUOTE_STATUS[r.status].cls}>{QUOTE_STATUS[r.status].label}</Badge>
                    </span>
                  </>
                }
              />
            )
          })}
        </div>
      )}
      <NewQuoteModal open={newOpen} orgId={orgId} onClose={() => setNewOpen(false)} onCreated={(id) => navigate(`/hallinta/tarjoukset/${id}`)} />
    </div>
  )
}

function NewQuoteModal({ open, orgId, onClose, onCreated }: { open: boolean; orgId: string; onClose: () => void; onCreated: (id: string) => void }) {
  const [cs, setCs] = useState(emptyCustomerSite())
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  async function create() {
    setSaving(true)
    setError(null)
    try {
      const customerId = await ensureCustomer(orgId, cs)
      if (!customerId) throw new Error('Valitse tai kirjoita asiakas')
      const { data, error } = await supabase
        .from('quotes')
        .insert({
          organization_id: orgId,
          customer_id: customerId,
          site_id: cs.site_id,
          title: title.trim(),
          description,
          address: cs.address || null,
          city: cs.city || null,
          valid_until: new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10),
        })
        .select('id')
        .single()
      if (error) throw error
      onCreated(data.id)
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Uusi tarjous"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Peruuta
          </Button>
          <Button disabled={saving || !title.trim() || !cs.name.trim()} onClick={() => void create()}>
            {saving ? 'Luodaan…' : 'Luo tarjous'}
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <Field label="Otsikko">
          <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Esim. Kylpyhuoneen sähkötyöt" />
        </Field>
        <CustomerSitePicker orgId={orgId} value={cs} onChange={setCs} />
        <Field label="Työn kuvaus" hint="Tekoälyluonnos käyttää tätä kuvausta.">
          <Textarea rows={3} value={description} onChange={(e) => setDescription(e.target.value)} />
        </Field>
        <ErrorBox error={error} />
      </div>
    </Modal>
  )
}
