#!/usr/bin/env node
// Ohjattu asennus asiakkaan omaan Supabase-projektiin (tai uuteen yhteiseen palveluun).
//   node scripts/install.mjs            ohjattu asennus
//   node scripts/install.mjs --dry-run  näyttää vain komennot
// Edellyttää: `npx supabase login` tehty ja asiakkaan Supabase-projekti luotu (asiakkaan tilillä,
// johon teidät on kutsuttu jäseneksi). Demodataa ei viedä: asennus alkaa tyhjästä sivulta /asennus.
import { spawnSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { copyFileSync, existsSync, writeFileSync } from 'node:fs'
import { createInterface } from 'node:readline'

const DRY = process.argv.includes('--dry-run')
// Rivijono: toimii sekä näppäimistöltä että putkesta syötettynä (automaatio, testit).
const rl = createInterface({ input: process.stdin, terminal: false })
const lines = []
const waiting = []
rl.on('line', (l) => (waiting.length ? waiting.shift()(l) : lines.push(l)))
rl.on('close', () => waiting.splice(0).forEach((w) => w('')))
const ask = async (q, def = '') => {
  process.stdout.write(def ? `${q} [${def}]: ` : `${q}: `)
  const l = lines.length ? lines.shift() : await new Promise((r) => waiting.push(r))
  if (!process.stdin.isTTY) process.stdout.write(`${l}
`)
  return l.trim() || def
}
const secret = () => randomBytes(32).toString('base64url')

function run(args, { capture = false } = {}) {
  const shown = args.map((a) => (/(TOKEN|SECRET|KEY)=/.test(a) ? a.replace(/=.*/, '=***') : a)).join(' ')
  console.log(`\n$ npx ${shown}`)
  if (DRY) return ''
  const r = spawnSync('npx', args, { stdio: capture ? ['inherit', 'pipe', 'inherit'] : 'inherit', shell: process.platform === 'win32', encoding: 'utf8' })
  if (r.status !== 0) {
    console.error(`\nKomento epäonnistui (${r.status}). Korjaa ja aja skripti uudelleen – vaiheet ovat turvallisia toistaa.`)
    process.exit(1)
  }
  return r.stdout ?? ''
}

console.log('Asennus omaan Supabase-projektiin\n')
const ref = await ask('Supabase-projektin tunnus (Project ref, esim. abcdefghijklmnop)')
if (!/^[a-z0-9]{20}$/.test(ref) && !DRY) {
  console.error('Tunnus on 20 merkkiä (Supabase → Project Settings → General → Reference ID).')
  process.exit(1)
}
const mode = (await ask('Käyttötapa: single = yksi yritys, shared = monta yritystä', 'single')) === 'shared' ? 'shared' : 'single'
const appName = await ask('Sovelluksen nimi', 'Huoltoputki')
const appUrl = (await ask('Sovelluksen osoite (frontend), esim. https://tarjoukset.yritys.fi')).replace(/\/$/, '')
const plan = await ask('Paketti (perus / pro / brandi)', 'brandi')
const gotenberg = await ask('Word-pohjien PDF-palvelun osoite GOTENBERG_URL (tyhjä = ei käytössä)')
const inboundDomain = await ask('Sähköpostipyyntöjen vastaanottodomain INBOUND_EMAIL_DOMAIN (tyhjä = ei käytössä)')
rl.close()

const supabaseUrl = `https://${ref}.supabase.co`
const setupToken = secret()

console.log('\n1/5 Yhdistetään projektiin (kysyy tietokannan salasanan)')
run(['supabase', 'link', '--project-ref', ref])

console.log('\n2/5 Tietokanta (migraatiot, ei demodataa)')
run(['supabase', 'db', 'push'])

console.log('\n3/5 Palvelimen asetukset')
const secrets = {
  DEPLOYMENT_MODE: mode,
  APP_URL: appUrl,
  SETUP_TOKEN: setupToken,
  SETUP_PLAN: plan,
  OAUTH_STATE_SECRET: secret(),
  OAUTH_REDIRECT_URL: `${supabaseUrl}/functions/v1/mail-connect`,
  ...(gotenberg ? { GOTENBERG_URL: gotenberg } : {}),
  ...(inboundDomain ? { INBOUND_EMAIL_DOMAIN: inboundDomain } : {}),
}
run(['supabase', 'secrets', 'set', '--project-ref', ref, ...Object.entries(secrets).map(([k, v]) => `${k}=${v}`)])

console.log('\n4/5 Palvelinfunktiot')
run(['supabase', 'functions', 'deploy', '--project-ref', ref])

console.log('\n5/5 Frontendin asetukset (.env.production)')
let anon = '<anon key: Supabase → Project Settings → API>'
const keys = run(['supabase', 'projects', 'api-keys', '--project-ref', ref, '-o', 'json'], { capture: true })
try {
  anon = JSON.parse(keys).find((k) => k.name === 'anon')?.api_key ?? anon
} catch {
  /* täytetään käsin */
}
const envFile = [
  `VITE_SUPABASE_URL=${supabaseUrl}`,
  `VITE_SUPABASE_ANON_KEY=${anon}`,
  `VITE_DEPLOYMENT_MODE=${mode}`,
  `VITE_APP_NAME=${appName}`,
  '',
].join('\n')
if (!DRY) {
  if (existsSync('.env.production')) copyFileSync('.env.production', '.env.production.bak')
  writeFileSync('.env.production', envFile)
}

console.log(`
Valmis. Seuraavaksi:
  1. Supabase → Authentication → URL Configuration: Site URL = ${appUrl}
  2. Julkaise frontend Cloudflare Pagesiin (build: npm run build, output: dist) ja lisää
     .env.production-tiedoston VITE_-muuttujat Pagesin ympäristömuuttujiksi
  3. Avaa ${appUrl}/asennus ja anna asennusavain:

     ${DRY ? '<luodaan oikeassa ajossa>' : setupToken}

     Tallenna avain turvallisesti. Asennussivu sulkeutuu pysyvästi ensimmäisen asennuksen jälkeen.
`)
