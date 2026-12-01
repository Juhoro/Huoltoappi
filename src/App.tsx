import { lazy, Suspense, type ReactNode } from 'react'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { AuthProvider, useAuth } from './auth/AuthProvider'
import { IS_SINGLE } from './lib/config'
import { Button, Spinner } from './components/ui'
import { FinishJob } from './installer/FinishJob'
import { InstallerLayout } from './installer/InstallerLayout'
import { JobDetail } from './installer/JobDetail'
import { Me } from './installer/Me'
import { Today } from './installer/Today'
import { Wholesale } from './installer/Wholesale'
import { Login } from './pages/Login'
import { PublicRequest } from './pages/PublicRequest'

// Työnjohdon näkymät ladataan erikseen: asentajan puhelimelle ei tarvitse ladata karttaa ja hallintaa.
const named = <T extends Record<string, unknown>>(p: Promise<T>, name: keyof T) =>
  p.then((m) => ({ default: m[name] as React.ComponentType }))
const AdminLayout = lazy(() => named(import('./admin/AdminLayout'), 'AdminLayout'))
const Billing = lazy(() => named(import('./admin/Billing'), 'Billing'))
const Dashboard = lazy(() => named(import('./admin/Dashboard'), 'Dashboard'))
const Jobs = lazy(() => named(import('./admin/Jobs'), 'Jobs'))
const JobView = lazy(() => named(import('./admin/JobView'), 'JobView'))
const NewJob = lazy(() => named(import('./admin/NewJob'), 'NewJob'))
const Planner = lazy(() => named(import('./admin/Planner'), 'Planner'))
const Products = lazy(() => named(import('./admin/Products'), 'Products'))
const QuoteEditor = lazy(() => named(import('./admin/QuoteEditor'), 'QuoteEditor'))
const QuotePrint = lazy(() => named(import('./admin/QuoteEditor'), 'QuotePrint'))
const Requests = lazy(() => named(import('./admin/Requests'), 'Requests'))
const RequestView = lazy(() => named(import('./admin/Requests'), 'RequestView'))
const Team = lazy(() => named(import('./admin/Team'), 'Team'))
const TestCodes = lazy(() => named(import('./pages/TestCodes'), 'TestCodes'))
const Quotes = lazy(() => named(import('./admin/Quotes'), 'Quotes'))
const PriceLists = lazy(() => named(import('./admin/PriceLists'), 'PriceLists'))
const PriceListView = lazy(() => named(import('./admin/PriceLists'), 'PriceListView'))
const WorkPackages = lazy(() => named(import('./admin/WorkPackages'), 'WorkPackages'))
const Customers = lazy(() => named(import('./admin/Customers'), 'Customers'))
const CustomerView = lazy(() => named(import('./admin/CustomerView'), 'CustomerView'))
const Settings = lazy(() => named(import('./admin/Settings'), 'Settings'))
const Platform = lazy(() => named(import('./pages/Platform'), 'Platform'))
const PublicQuote = lazy(() => named(import('./pages/PublicQuote'), 'PublicQuote'))
const Setup = lazy(() => named(import('./pages/Setup'), 'Setup'))

type Need = 'office' | 'quote' | 'requests' | 'billing' | 'dispatch' | 'field' | 'admin' | 'platform'

function NoAccess({ text }: { text: string }) {
  const { signOut } = useAuth()
  return (
    <div className="mx-auto max-w-md p-8 text-center">
      <p className="mb-4">{text}</p>
      <Button onClick={() => void signOut()}>Kirjaudu ulos</Button>
    </div>
  )
}

/** Valikot ja reitit oikeuksien mukaan. Sama tarkistus tehdään aina myös tietokannassa. */
function RequireAuth({ children, need }: { children: ReactNode; need?: Need }) {
  const { session, loading, org, perms, platformAdmin } = useAuth()
  if (loading) return <Spinner />
  if (!session) return <Navigate to="/kirjaudu" replace />
  if (need === 'platform') return platformAdmin ? <>{children}</> : <Navigate to="/" replace />
  if (!org) {
    if (platformAdmin) return <Navigate to="/yllapito" replace />
    return <NoAccess text="Käyttäjätunnustasi ei ole liitetty mihinkään yritykseen. Pyydä pääkäyttäjää lisäämään sinut." />
  }
  if (!perms.office && !perms.field) {
    return <NoAccess text="Sinulla ei ole käyttöoikeutta yrityksen ostamiin moduuleihin. Pyydä pääkäyttäjää tarkistamaan roolisi tai lisenssi." />
  }
  if (need && !perms[need]) return <Navigate to="/" replace />
  return <>{children}</>
}

/** Ensimmäinen näkymä oikeuksien mukaan. */
function homePath(p: { dispatch: boolean; quote: boolean; office: boolean; field: boolean }) {
  // Työnjohto aloittaa tilannekuvasta, kentällä työskentelevä (myös asentaja + myyjä) omista töistään.
  if (p.dispatch) return '/hallinta'
  if (p.field) return '/asentaja'
  if (p.quote) return '/hallinta/tarjoukset'
  if (p.office) return '/hallinta/tiimi'
  return '/kirjaudu'
}

function Home() {
  const { perms } = useAuth()
  return <Navigate to={homePath(perms)} replace />
}

function OfficeHome() {
  const { perms } = useAuth()
  return perms.dispatch ? <Dashboard /> : <Navigate to={homePath({ ...perms, field: false })} replace />
}

const gate = (need: Need, el: ReactNode) => <RequireAuth need={need}>{el}</RequireAuth>

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Suspense fallback={<Spinner />}>
        <Routes>
          <Route path="/kirjaudu" element={<Login />} />
          <Route path="/pyynto/:slug" element={<PublicRequest />} />
          <Route path="/tarjous/:token" element={<PublicQuote />} />
          <Route path="/asennus" element={<Setup />} />
          <Route
            path="/"
            element={
              <RequireAuth>
                <Home />
              </RequireAuth>
            }
          />
          <Route
            path="/testikoodit"
            element={
              <RequireAuth>
                <TestCodes />
              </RequireAuth>
            }
          />
          {/* Ohjelman ylläpito vain yhteisessä palvelussa; omassa asennuksessa pääkäyttäjä hallitsee kaiken. */}
          {!IS_SINGLE && <Route path="/yllapito" element={gate('platform', <Platform />)} />}
          <Route path="/asentaja" element={gate('field', <InstallerLayout />)}>
            <Route index element={<Today />} />
            <Route path="tyo/:id" element={<JobDetail />} />
            <Route path="tyo/:id/valmis" element={<FinishJob />} />
            <Route path="tukku" element={<Wholesale />} />
            <Route path="mina" element={<Me />} />
          </Route>
          <Route path="/hallinta/tarjoukset/:id/tulosta" element={gate('quote', <QuotePrint />)} />
          <Route path="/hallinta" element={gate('office', <AdminLayout />)}>
            <Route index element={<OfficeHome />} />
            <Route path="suunnittelu" element={gate('dispatch', <Planner />)} />
            <Route path="tyot" element={gate('dispatch', <Jobs />)} />
            <Route path="tyot/uusi" element={gate('dispatch', <NewJob />)} />
            <Route path="tyot/:id" element={gate('dispatch', <JobView />)} />
            <Route path="laskutus" element={gate('billing', <Billing />)} />
            <Route path="pyynnot" element={gate('requests', <Requests />)} />
            <Route path="pyynnot/:id" element={gate('requests', <RequestView />)} />
            <Route path="tarjoukset" element={gate('quote', <Quotes />)} />
            <Route path="tarjoukset/:id" element={gate('quote', <QuoteEditor />)} />
            <Route path="hinnastot" element={gate('office', <PriceLists />)} />
            <Route path="hinnastot/:id" element={gate('office', <PriceListView />)} />
            <Route path="tyopaketit" element={gate('quote', <WorkPackages />)} />
            <Route path="asiakkaat" element={<Customers />} />
            <Route path="asiakkaat/:id" element={<CustomerView />} />
            <Route path="tuotteet" element={<Products />} />
            <Route path="tiimi" element={gate('admin', <Team />)} />
            <Route path="asetukset" element={gate('admin', <Settings />)} />
          </Route>
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
        </Suspense>
      </BrowserRouter>
    </AuthProvider>
  )
}
