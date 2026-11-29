# Projekto saugumo taisyklės (`AGENTS.md`)

## 1. Griežtas Meta Graph API „tik skaitymo“ režimas (Strict Read-Only)
- Visos užklausos į Meta Graph API (`graph.facebook.com`) gali būti **TIK `GET`** (strict read-only).
- **GRIEŽTAI DRAUDŽIAMA** naudoti `POST`, `PUT`, `PATCH` ar `DELETE` užklausas prieš Meta Graph API.
- Draudžiama trinti ar slėpti komentarus, rašyti atsakymus, kurti įrašus ar bet kokiu būdu keisti duomenis Instagram / Facebook paskyrose.
- Skriptas gali tik perskaityti įrašus, paimti puslapio prieigos raktą atmintyje (per `GET /me/accounts`) ir parsisiųsti komentarus.

## 2. Slaptų raktų ir dalyvių duomenų apsauga
- `.env` failas, visi prieigos raktai (`META_ACCESS_TOKEN`, Page Access Token, `*.key`, `*.pem`, `secrets/`), lokalaus valdymo failai (`local_admin/`, `paleisti_valdyma.bat`) ir **VISI dalyvių / konkursų sąrašai** (`data/`, `*konkursai*.json`, `*komentarai*.json`, `*komentarai*.csv`) **NIEKADA** negali patekti į GitHub repozitoriją ar git istoriją — visi dalyvių vardai ir komentarai saugomi **TIK lokaliai** šiame kompiuteryje.
- Viešoji aplikacija (`index.html`, `app.js`, `parser.js` ir kt.) neturi turėti jokių API raktų, jokių dalyvių vardų ir nesijungia prie Meta / Facebook / Instagram API. Dalyvių sąrašai (`ig_komentarai.json`, `fb_komentarai.json`, `data/konkursai.json` ir kt.) įkeliami tik tiesiogiai naršyklėje (Drag & Drop arba failo pasirinkimu) ir lieka tik vartotojo naršyklėje.

## 3. Cloudflare talpyklos ir versijų atnaujinimo taisyklė
- Kiekvieną kartą keičiant CSS ar JS failus (`styles.css`, `parser.js`, `sound.js`, `confetti.js`, `wheel.js`, `roulette.js`, `app.js`), **PRIVALOMA** faile `index.html` atnaujinti jų `?v=` versijos parametrą (pvz., `?v=20261129-2`), kad Cloudflare proxy ir naršyklės visada užkrautų naujausius stilius bei skriptus.
