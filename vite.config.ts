/// <reference types="vitest/config" />
import tailwindcss from '@tailwindcss/vite'
import basicSsl from '@vitejs/plugin-basic-ssl'
import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv, type Plugin } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'

// HTTPS=1 npm run dev -- --host  -> testaus puhelimella (kamera, mikrofoni ja sijainti vaativat HTTPS:n)
const https = process.env.HTTPS === '1'

// Sovelluksen nimi asennuksen ympäristömuuttujasta (oma kopio voi käyttää omaa nimeään).
const env = loadEnv(process.env.NODE_ENV === 'production' ? 'production' : 'development', process.cwd(), 'VITE_')
const APP_NAME = env.VITE_APP_NAME || 'Huoltoputki'
const htmlTitle: Plugin = { name: 'app-title', transformIndexHtml: (html) => html.replace(/<title>.*<\/title>/, `<title>${APP_NAME}</title>`) }

export default defineConfig({
  // PDF-kirjasto ladataan dynaamisesti; esioptimointi estää kehityspalvelimen kesken lähetyksen tekemän uudelleenlatauksen.
  optimizeDeps: { include: ['pdfjs-dist', 'docxtemplater', 'pizzip', '@react-pdf/renderer'] },
  plugins: [
    react(),
    htmlTitle,
    tailwindcss(),
    ...(https ? [basicSsl()] : []),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['favicon.svg'],
      manifest: {
        name: APP_NAME,
        short_name: APP_NAME,
        description: 'Sähkö- ja LVI-huollon työnohjaus',
        lang: 'fi',
        theme_color: '#0f172a',
        background_color: '#f8fafc',
        display: 'standalone',
        start_url: '/',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        navigateFallback: '/index.html',
        globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
        runtimeCaching: [
          {
            urlPattern: /^https:\/\/[abc]\.tile\.openstreetmap\.org\//,
            handler: 'CacheFirst',
            options: { cacheName: 'osm-tiles', expiration: { maxEntries: 500, maxAgeSeconds: 7 * 24 * 3600 } },
          },
        ],
      },
    }),
  ],
  server: { port: 5180, strictPort: true },
  test: { environment: 'node', include: ['src/**/*.test.ts'] },
})
