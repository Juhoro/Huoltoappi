import { defineConfig } from '@playwright/test'
import { existsSync, readFileSync } from 'node:fs'

// Funktioiden paikalliset salaisuudet testien käyttöön. Luetaan tässä (ennen funktioiden herättämistä),
// koska Windowsilla `functions serve` käynnistyy uudelleen, kun funktiohakemiston tiedostoja avataan.
if (existsSync('supabase/functions/.env')) {
  for (const m of readFileSync('supabase/functions/.env', 'utf8').matchAll(/^(INBOUND_WEBHOOK_TOKEN|SETUP_TOKEN)=(.*)$/gm)) process.env[`E2E_${m[1]}`] ??= m[2].trim()
}

export default defineConfig({
  testDir: 'e2e',
  globalSetup: './e2e/global-setup.ts',
  timeout: 120_000,
  // Yksi kerrallaan: paikallinen Edge-ajoympäristö (Docker) ylittää CPU-rajat rinnakkaisilla kylmäkäynnistyksillä.
  workers: 1,
  expect: { timeout: 10_000 },
  use: { baseURL: 'http://localhost:5180', viewport: { width: 400, height: 860 }, acceptDownloads: true },
  reporter: 'list',
})
