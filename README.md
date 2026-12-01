# Huoltoputki

Sähkö- ja LVI-huoltoyrityksen työnohjaus PWA-sovelluksena: tarjouspyyntö → tarjous → työ → asentaja → tukkukeräily (viivakoodit) → ääniraportti ja tunnit → laskutus. Työnjohto seuraa töitä kartalla ja asentajien päivälistoilla.

**Tila: toimiva prototyyppi.** Ennen tuotantokäyttöä tarvitaan testaus oikeilla laitteilla, tietoturvakatselmus ja sijaintiseurannan tietosuojadokumentaatio (ks. alla).

## Käynnistys paikallisesti

Tarvitset Node 20+ ja Docker Desktopin.

```bash
npm install
npx supabase start          # paikallinen tietokanta + migraatio + demodata
cp .env.example .env.local  # täytä VITE_SUPABASE_ANON_KEY `supabase start` -tulosteesta (ANON_KEY)
npm run dev                 # http://localhost:5180
```

Demotunnukset (salasana `huolto123`):

| Tunnus | Yritys / moduulit | Roolit |
|---|---|---|
| `johtaja@demo.fi` | Demo Sähkö & LVI Oy – molemmat | pääkäyttäjä |
| `myyja@demo.fi` | 〃 | myyjä |
| `sanna@demo.fi` | 〃 | asentaja + myyjä |
| `mikko@demo.fi`, `olli@demo.fi` | 〃 | asentaja |
| `tarjous@demo.fi` | Tarjous Oy – vain Tarjouslaskenta | pääkäyttäjä |
| `huolto@demo.fi` | Huolto Oy – vain Huoltoputki | pääkäyttäjä + asentaja |
| `yllapito@demo.fi` | ohjelman toimittaja (`/yllapito`) | lisenssien hallinta |

## Moduulit ja oikeudet

Ohjelmassa on kaksi erikseen ostettavaa moduulia: **Tarjouslaskenta** (`quotes`) ja **Huoltoputki** (`service`). Kirjautuminen, asiakas- ja kohderekisteri ja tuotteet ovat yhteisiä. Lisenssit ovat taulussa `module_entitlements`, ja niitä muutetaan vain ylläpitonäkymästä (`set_entitlement`).

Käyttäjällä voi olla useita rooleja: `admin` (pääkäyttäjä), `dispatcher` (työnjohto), `sales` (myyjä) ja `installer` (asentaja). Oikeus syntyy roolin ja ostetun moduulin yhdistelmästä (`can_quote`, `can_dispatch`, `is_field`, `is_office`). Sama tarkistus on RLS-säännöissä, RPC:issä ja Edge Functioneissa, joten suljettua moduulia ei voi käyttää suoralla rajapintakutsullakaan. Selaimen `src/lib/perms.ts` valitsee vain näkyvät valikot.

Edge Functionit (tekoäly, geokoodaus, julkinen lomake, käyttäjien lisäys):

```bash
cp supabase/functions/.env.example supabase/functions/.env   # lisää ANTHROPIC_API_KEY halutessasi
npx supabase functions serve --env-file supabase/functions/.env
```

### Puhelimella testaus

Kamera, mikrofoni ja sijainti vaativat HTTPS-yhteyden. Käynnistä `HTTPS=1 npm run dev -- --host` ja avaa näytetty verkko-osoite puhelimessa (hyväksy itse allekirjoitettu varmenne). Supabasen osoitteen pitää myös näkyä puhelimelle: vaihda `.env.local`-tiedostoon koneen lähiverkko-IP. Vaihtoehtoisesti julkaise sovellus Cloudflare Pagesiin.

Testiviivakoodit: `/testikoodit` (tulosta tai näytä toiselta näytöltä).

## Testit

```bash
npm test           # yksikkötestit: hinnoittelu, hinnastotiedosto, oikeudet, teema, kuvat, sähköpostiviesti
npm run test:db    # pgTAP: RLS, yritysten eristys, lisenssit, Vault, muuttumattomat dokumentit, hyväksyntä
npm run test:e2e   # Playwright: koko ketju, moduulit, brändäys ja sähköposti (paikallinen Mailpit)
```

E2E-testit herättävät ensin kaikki Edge Functionit (`e2e/global-setup.ts`). Sähköpostitestit lähettävät paikalliseen Mailpit-testipalvelimeen (http://127.0.0.1:44324), eikä mitään lähde oikeasti.

## Brändäys ja sähköposti

**Brändi** (Asetukset → Ilme): logo (PNG/JPEG/WebP, enintään 1 Mt), sovellusikoni (neliö-PNG) ja pääväri. Tyyppi tarkistetaan tiedoston sisällöstä, SVG:tä ei hyväksytä. Liian vaalea väri tummennetaan automaattisesti luettavaksi (kontrasti vähintään 4.5:1). Väri, logo ja yrityksen tiedot näkyvät sovelluksessa, tarjous- ja raportti-PDF:issä, sähköposteissa ja asiakkaan tarjoussivulla.

**Asiakirjat:** tarjous lukitaan lähetyksessä, ja PDF luodaan lukitusta versiokuvasta. Palvelin laskee PDF:n SHA-256-tarkisteen ja tallentaa sen muuttumattomana (`documents`-taulu ja -bucket). Uusi versio = uusi PDF, eikä vanhaa voi korvata. Tarkisteen voi todentaa tarjouksen lähetyshistoriasta ("Tarkista eheys").

**Lähetys** (tarjouksen tai raportin "Lähetä…"):
- *Yrityksen sähköpostista*: Microsoft 365, Google tai mikä tahansa SMTP-palvelu (Asetukset → Sähköposti). Viesti lähtee yrityksen omasta osoitteesta, ja vastaukset menevät sen omaan postiin. Yhteys kuuluu yritykselle, ei yksittäiselle käyttäjälle. Suositus on yhteinen osoite, esim. `tarjoukset@yritys.fi`.
- *Omasta sähköpostiohjelmasta*: avaa valmiin viestin, ja PDF ladataan liitettäväksi. Ei asetuksia.
- *Lataa PDF ja lähetä itse*: versio lukitaan ja kirjataan lähetetyksi.

Jokaisella lähetyksellä on idempotency-avain: uudelleenyritys tai tuplaklikkaus ei lähetä toista viestiä. Tila `sent` tarkoittaa, että palveluntarjoaja hyväksyi viestin. Jos yhteys katkeaa kesken lähetyksen, tilaksi tulee `unknown`, eikä viestiä lähetetä automaattisesti uudelleen.

**Asiakkaan tarjoussivu** `/tarjous/<token>`: brändätty, ei kirjautumista. Asiakas voi hyväksyä tai hylätä tarjouksen nimellään. Vastaus on atominen, sitä voi antaa vain yhden per versio ja vain nykyiseen versioon, eikä vanhentuneeseen tarjoukseen voi vastata. Hyväksynnästä tallentuvat tapahtumatunnus, aika (UTC), nimi, versio ja hyväksytyn PDF:n tarkiste. Linkin tokenista tallennetaan vain tiiviste.

### Microsoft 365 -yhdistäminen (kerran, ohjelman toimittaja)
1. Avaa Azure-portaali → Microsoft Entra ID → App registrations → New registration.
2. Valitse tilityypiksi *Accounts in any organizational directory* (monta asiakasyritystä).
3. Lisää Redirect URI (Web): `https://<projekti>.supabase.co/functions/v1/mail-connect`.
4. Lisää API permissions → Microsoft Graph → Delegated: `Mail.Send`, `offline_access`, `openid`, `email`, `User.Read`.
5. Luo Certificates & secrets → New client secret.
6. `npx supabase secrets set MS_CLIENT_ID=… MS_CLIENT_SECRET=… OAUTH_REDIRECT_URL=… OAUTH_STATE_SECRET=… APP_URL=https://…`

Jos asiakasyritys sallii sovellukset vain ylläpitäjän luvalla, sen IT-ylläpitäjä hyväksyy sovelluksen kerran. Luvan voi perua milloin tahansa Microsoftin hallinnasta.

### Google-yhdistäminen
1. Google Cloud Console → APIs & Services → ota käyttöön Gmail API.
2. Määritä OAuth consent screen (External) ja lisää scope `gmail.send`.
3. Credentials → OAuth client ID (Web), redirect URI kuten yllä.
4. `npx supabase secrets set GOOGLE_CLIENT_ID=… GOOGLE_CLIENT_SECRET=…`

Ennen kuin Google on tarkistanut sovelluksen, se toimii enintään 100 erikseen lisätylle testikäyttäjälle.

### SMTP
Lähtevän postin palvelin, portti (465 SSL tai 587 STARTTLS), tunnus ja salasana. Salasana tallennetaan Supabase Vaultiin, eikä sitä palauteta selaimeen koskaan. Supabasen pilvessä osa SMTP-porteista voi olla estetty Edge Functioneilta, joten tarkista ennen tuotantoa ja käytä tarvittaessa porttia 465 tai OAuth-tapaa. Asetukset tarkistavat SPF-, DKIM- ja DMARC-tietueet ja varoittavat puutteista.

### Oma osoite (valmius)
Sovellus tunnistaa yrityksen osoitteesta (`<tunnus>.teidanfirma.fi` tai Asetukset → Oma osoite) ja näyttää sen logon, värin ja ikonin jo kirjautumissivulla. Paikallisesti voit kokeilla osoitetta http://demo-huolto.localhost:5180. Tuotannossa tarvitaan wildcard-DNS tai CNAME ja varmenne hostingissa. Yrityskohtainen asennettava PWA-manifest on tekemättä.

## Arkkitehtuuri lyhyesti

- **Frontend:** Vite + React + TypeScript + Tailwind, PWA. `src/installer` = asentajan mobiilinäkymä, `src/admin` = työnjohto.
- **Tietokanta:** `supabase/migrations/…_init.sql`. Jokaisessa rivissä on `organization_id`, ja RLS rajaa näkyvyyden yrityksen ja roolin mukaan. Kriittiset tapahtumat ajetaan idempotentteina RPC-funktioina (`event_id`), esim. `create_job_from_quote`, `record_pick`, `start_work`, `complete_job` ja `approve_billing`.
- **Materiaalit:** tarve (`job_materials`), haettu (`material_picks`) ja käytetty (`material_usage`) ovat erillisiä. Skannaus on tapahtuma, ja pakkauskoodin kerroin hoitaa laatikot.
- **Offline:** ajanotto, raporttiluonnos ja kirjaukset tallentuvat IndexedDB:hen (`src/lib/offline.ts`), ja jono lähettää ne, kun yhteys palaa.
- **Tekoäly on lisäominaisuus:** `structure-report`, `parse-request` ja `suggest-quote` kutsuvat Claudea. Ilman avainta kaikki toimii, ja raportti tallentuu raakatekstinä. Malli asetetaan `CLAUDE_MODEL`-muuttujalla.
- **Puhe → teksti:** selaimen Web Speech API (`src/lib/transcriber.ts`). Vaihdettavissa esim. Whisperiin saman rajapinnan takana.

## Paketit ja lisäosat

Ominaisuudet kytketään yrityskohtaisesti pakettien avulla (`plans`, `organizations.plan_key`). Lisäosat ja poikkeukset ovat kentässä `feature_overrides`. Paketteja ja niiden sisältöä muokataan ylläpitonäkymässä (`/yllapito` → Paketit), ei koodissa.

| Ominaisuus (`features`) | Perus | Pro | Brändi |
|---|---|---|---|
| Sisäänrakennettu tarjous-PDF, PDF-lataus | ✓ | ✓ | ✓ |
| `branding`: logo, väri ja ikoni sovelluksessa, PDF:ssä ja sähköpostissa | | ✓ | ✓ |
| `own_mail`: lähetys yrityksen omasta sähköpostista | | ✓ | ✓ |
| `online_acceptance`: asiakkaan tarjoussivu ja verkkohyväksyntä | | ✓ | ✓ |
| `channels_netlify`, `channels_email`: Netlify- ja sähköpostikanavat | | ✓ | ✓ |
| `channel_limit`: pyyntökanavien enimmäismäärä | 1 | 3 | rajaton |
| `word_template`: oma Word-tarjouspohja | | | ✓ |
| `own_domain`: oma osoite ja kirjautumissivu yrityksen ilmeellä | | | ✓ |

- **Tarkistus:** paketti tarkistetaan aina palvelimella (`has_feature`/`feature_limit` SQL:ssä ja `requireFeature` Edge Functioneissa). Selain vain näyttää lukitun ominaisuuden merkillä ja "Pyydä päivitystä" -napilla (`upgrade_requests`). Hintoja ei näytetä sovelluksessa.
- **Siirtyminen halvempaan pakettiin** ei poista tietoja:
  - logo jää talteen
  - Word-pohja jää arkistoon, ja tilalle tulee oletuspohja
  - ylimääräiset kanavat pysähtyvät
  - lähetetyt PDF:t pysyvät ennallaan

**Hinnoitteluehdotus** (alv 0, viitteellinen):
- moduuli Tarjouslaskenta 39 €/kk, Huoltoputki 59 €/kk, molemmat 85 €/kk; sisältää 3 toimistokäyttäjää
- lisäkäyttäjät: toimisto 12 €/kk, asentaja 6 €/kk
- paketti kertoo moduulihinnan: Perus ×1, Pro ×1,5, Brändi ×2
- kertapalvelut: Word-pohjan teko 250–450 €, kanavien kytkentä sivustoon 100–200 €
- oma asennus: käyttöönotto 1 500–3 000 € ja vuosiylläpito

## Pyyntökanavat (tarjouspyynnöt sivustoilta ja sähköpostista)

Asetukset → **Pyyntökanavat** (pääkäyttäjä) tai `/yllapito` → yrityskortti → Pyyntökanavat (ohjelman toimittaja). Pyynnöt menevät Pyynnöt-listaan riippumatta siitä, mitkä moduulit yrityksellä on. Verkkosivu voi myös olla kytkemättä sovellukseen: Netlify Forms lähettää silloin pyynnöt vain sähköpostiin omalla ilmoituksellaan.

Kanavan avain tai salaisuus näytetään vain luontihetkellä. Uuden avaimen saa toiminnolla "Luo uusi avain". Kaikki kanavat menevät funktioon `inbound-request` (`verify_jwt = false`, oma tunnistus ja nopeusraja).

| Kanava | Kytkentä |
|---|---|
| **Netlify Forms** | Netlify → Site → Forms → Form notifications → *Outgoing webhook*: URL ja *JWS secret* sovelluksesta. Allekirjoitus (`X-Webhook-Signature`) tarkistetaan, ja Netlifyn lähetystunnus estää tuplat. |
| **Muu sivusto / Zapier / Make** | `POST <URL>?c=<kanava>&t=<avain>` (tai `Authorization: Bearer <avain>`), runko JSON tai lomake. Kentät tunnistetaan suomeksi ja englanniksi (nimi/name, puhelin/phone, email, osoite/address, kaupunki/city, viesti/message, kiire/urgent). Muut kentät tallentuvat lisätietoihin. |
| **Sähköposti** | Kanava saa osoitteen `pyynnot+<tunniste>@<INBOUND_EMAIL_DOMAIN>`. Yritys tekee omaan postiinsa edelleenlähetyssäännön (Outlook/Gmail), ja ohje näkyy sovelluksessa. Liitteet tallentuvat, ja edelleenlähetetyn viestin alkuperäinen lähettäjä tunnistetaan. |

**Sähköpostin vastaanotto (kerran, ohjelman toimittaja):**
1. Ota käyttöön oma vastaanottodomain, esim. `pyynnot.teidanfirma.fi`. MX-tietue osoittaa vastaanottopalveluun.
2. Aseta palvelun webhookiksi
   `https://<projekti>.supabase.co/functions/v1/inbound-request?provider=postmark&k=<INBOUND_WEBHOOK_TOKEN>`.
   `provider` on `postmark` (Postmark Inbound, JSON), `mailgun` (Routes → forward) tai `cloudflare` (Email Worker, ks. alla).
3. `npx supabase secrets set INBOUND_EMAIL_DOMAIN=pyynnot.teidanfirma.fi INBOUND_WEBHOOK_TOKEN=<pitkä satunnainen>`

Cloudflare Email Worker (parsii viestin esim. `postal-mime`-kirjastolla ja postaa JSONin):

```js
import PostalMime from 'postal-mime'
export default {
  async email(message, env) {
    const m = await new PostalMime().parse(message.raw)
    const b64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf)))
    await fetch(`${env.INBOUND_URL}?provider=cloudflare&k=${env.INBOUND_TOKEN}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        messageId: m.messageId, from: message.from, to: message.to, replyTo: m.replyTo?.[0]?.address,
        subject: m.subject, text: m.text, html: m.html,
        attachments: (m.attachments ?? []).map((a) => ({ filename: a.filename, contentType: a.mimeType, content: b64(a.content) })),
      }),
    })
  },
}
```

Paikallisesti kanavia voi kokeilla kanavan "Lähetä testipyyntö" -napilla (sähköpostidomain `pyynnot.localhost`).

## Tarjouspohja: sisäänrakennettu tai oma Word-pohja

Oletuksena tarjous-PDF tehdään sisäänrakennetulla pohjalla (`src/documents/pdf.tsx`), jossa ovat yrityksen tiedot ja Pro-paketissa myös logo ja väri. Brändi-paketissa yritys voi ottaa käyttöön oman Word-pohjan kohdassa Asetukset → Tarjouspohja:

1. Lataa **esimerkkipohja** (`public/tarjouspohja-esimerkki.docx`, luodaan skriptillä `scripts/make_sample_template.py`) ja muokkaa sen ulkoasu Wordissa. Logo ja fontit kuuluvat pohjaan. Upota fontit: Tiedosto → Asetukset → Tallenna → "Upota fontit tiedostoon".
2. Kirjoita tietojen paikalle **paikkamerkit**, esim. `{asiakas}`, `{yhteensa}`. Rivitaulukossa taulukon rivi on silmukka: `{#rivit}{kuvaus}` ensimmäiseen soluun ja `{rivisumma}{/rivit}` viimeiseen. Ehdollisia osia ovat `{#on_kotitalousvahennys}…{/on_kotitalousvahennys}` ja `{#on_ale}…{/on_ale}`. Koko luettelo on sovelluksessa (Paikkamerkit) ja tiedostossa `supabase/functions/_shared/templateData.ts`.
3. **Lataa pohja:** sovellus tarkistaa rakenteen (sulkemattomat silmukat) ja tuntemattomat paikkamerkit kirjoitusvirhe-ehdotuksineen ("`{asiakkas}` – tarkoititko `{asiakas}`?").
4. **Esikatsele** esimerkkidatalla ja valitse **Ota käyttöön**. Vanhat versiot jäävät talteen, ja oletuspohjaan pääsee takaisin yhdellä napilla.

**Toteutus:**
- Pohja täytetään selaimessa (`src/documents/wordTemplate.ts`, docxtemplater) tarjouksen lukitusta versiokuvasta, kuten sisäänrakennettukin PDF.
- Palvelin (`render-document`) tarkistaa oikeudet, paketin ja aktiivisen pohjan, muuntaa .docx:n PDF:ksi **Gotenbergillä** (LibreOffice) ja tallentaa sen muuttumattomana (SHA-256). Dokumenttiin tallentuu pohjan tunnus (`documents.template_id`).
- Lähetys, julkinen tarjoussivu ja hyväksyntä toimivat samoin pohjasta riippumatta.

**Gotenberg:**
- paikallisesti `npm run gotenberg` (Docker, portti 3010) ja `GOTENBERG_URL=http://host.docker.internal:3010`
- tuotannossa erillinen kontti kuvasta `gotenberg/gotenberg:8` (esim. Fly.io, Railway, Cloud Run tai oma palvelin); laita se HTTPS:n ja basic authin taakse (`GOTENBERG_USER`/`GOTENBERG_PASSWORD`)
- yksi palvelu riittää kaikille yrityksille
- jos `GOTENBERG_URL` puuttuu tai palvelu ei vastaa, käyttäjä saa selkeän virheen ja voi palata oletuspohjaan

## Käyttötavat: yhteinen palvelu tai oma asennus

Sama koodi toimii kahdella tavalla. Asennuskohtaiset tiedot tulevat ympäristömuuttujista:

| | `shared` (oletus) | `single` |
|---|---|---|
| Yrityksiä | monta, ohjelman toimittaja hallitsee (`/yllapito`) | yksi, ylläpitonäkymä piilossa |
| Frontend | `VITE_DEPLOYMENT_MODE=shared` | `VITE_DEPLOYMENT_MODE=single` |
| Funktiot | `DEPLOYMENT_MODE=shared` | `DEPLOYMENT_MODE=single`, `SETUP_PLAN=brandi` |

RLS ja oikeustarkistukset ovat samat molemmissa tiloissa. Sovelluksen nimen ja iskulauseen voi vaihtaa muuttujilla `VITE_APP_NAME` ja `VITE_APP_TAGLINE` (sivun otsikko ja PWA-manifesti buildissä).

### Uusi asennus (oma Supabase + oma hosting)

Tilit luodaan asiakkaan (tai teidän) nimiin: Supabase-projekti (EU-alue) ja Cloudflare Pages. Tämän jälkeen:

```bash
npx supabase login
npm run install:cloud              # = node scripts/install.mjs  (--dry-run näyttää vain komennot)
```

Skripti kysyy projektin tunnuksen, käyttötavan, nimen, osoitteen, paketin, `GOTENBERG_URL`:n ja vastaanottodomainin. Sen jälkeen se ajaa nämä:
1. `supabase link`
2. `db push`: migraatiot ilman demodataa
3. `secrets set`: luo `SETUP_TOKEN`in, OAuth-salaisuuden ja vastaanottoavaimen
4. `functions deploy`
5. kirjoittaa frontendille `.env.production`-tiedoston

Sitten:
1. Julkaise frontend Cloudflare Pagesiin: Workers & Pages → Create → Pages → yhdistä GitHub-repo.
   - Build command `npm run build`, output directory `dist`. Node-versio tulee tiedostosta `.nvmrc`.
   - Lisää `.env.production`-tiedoston `VITE_*`-muuttujat kohtaan Settings → Variables and Secrets (Production; esikatseluille omat staging-arvot). `.env.production` ei mene gitiin.
   - Otsakkeet tulevat tiedostosta `public/_headers`. SPA-ohjaus toimii ilman erillistä asetusta, kunhan `dist/`-kansiossa ei ole `404.html`:ää.
   - Lisää oma domain kohdassa Custom domains.
   - `netlify.toml` ja `vercel.json` jäävät vaihtoehdoiksi muille hostingeille.
2. Lisää Supabasessa Authentication → URL Configuration -kohtaan sovelluksen osoite.
3. Avaa `https://<sovellus>/asennus` ja syötä skriptin tulostama asennusavain. Sivu luo yrityksen ja pääkäyttäjän (`shared`-tilassa myös ohjelman ylläpitäjän) ja sulkeutuu pysyvästi, kun ensimmäinen yritys on olemassa.

Valinnaiset salaisuudet voi lisätä myöhemmin, esim. `npx supabase secrets set ANTHROPIC_API_KEY=... NOMINATIM_USER_AGENT="Sovellus/1.0 (yhteystieto)"`.

### Päivitys uuteen versioon

```bash
git pull
npx supabase db push                 # migraatiot ovat taaksepäin yhteensopivia
npx supabase functions deploy
npm run build                        # ja julkaise dist/
```

### Mitä asiakkaan järjestelmiin tarvitaan

- **Yhteinen palvelu:**
  - Asiakkaan järjestelmiin ei tehdä mitään.
  - Sähköpostipyynnöissä asiakas tekee vain edelleenlähetyssäännön.
  - Vastaanottodomain, Postmark ja Gotenberg ovat teidän ja yhteisiä kaikille.
- **Oma asennus:** asiakkaan nimiin Supabase-projekti ja hosting. Vastaanottopalvelua ja Gotenbergiä voidaan käyttää teidän palveluistanne, tai ne asennetaan asiakkaalle erikseen.
- **Netlify-lomake:** asetus tehdään Netlifyssä, jonka te ylläpidätte.

## Tunnetut rajoitukset

- **Sijainti** päivittyy vain, kun sovellus on auki (PWA, etenkin iOS). Kartta näyttää sijainnin iän ja merkitsee vanhan sijainnin. Taustaseuranta vaatisi natiivikääreen (Capacitor).
- **Tietosuoja:** sijaintia kerätään vain vuoron aikana, ja historia poistetaan 30 päivän jälkeen (`maintenance_cleanup`, pg_cron). Ennen käyttöönottoa dokumentoi käyttötarkoitus ja hoida työelämän tietosuojalain mukainen menettely. Juristin arvio on suositeltava.
- **Web Speech API** käsittelee äänen selaimen valmistajan palvelimella, ja suomen kielen laatu vaihtelee. Selaintuki: Chrome/Edge/Android ja Safari.
- **Laskutus** on CSV-vienti, ei integraatiota laskutusohjelmaan.
- **Tuotekatalogi** on demodataa. Oikeat sähkö- ja LVI-numerot sekä EAN-koodit tuodaan tukun hinnastosta.
