# Instagram ir Facebook Konkursų Laimėtojo Rinkimo Sistema

Projektą sudaro dvi atskiros dalys:
1. **Lokalus tik skaitymo (`GET-only`) parsiuntimo skriptas (`fetch_comments.py`)** — veikia tik jūsų kompiuteryje, naudoja `.env` failą ir parsiunčia pasirinkto Instagram arba Facebook įrašo komentarus per Meta Graph API (`v27.0`), išsaugodamas juos **tik lokaliai** (`ig_komentarai.json`, `fb_komentarai.json`, `data/konkursai.json`).
2. **Viešas puslapis (`https://konkursas.bubiai.eu`)** — statinė GitHub Pages aplikacija su prisijungimo apsauga, be jokių API raktų ir be jokių dalyvių duomenų GitHub repozitorijoje. Prisijungus, vietinį JSON/CSV failą galite nutempti arba pasirinkti tiesiai naršyklėje.

---

## 1. Saugumas

- Visos užklausos į Meta Graph API yra griežtai **TIK `GET`** (skaityti [AGENTS.md](AGENTS.md)).
- `.env`, prieigos raktai, `local_admin/` ir visi dalyvių sąrašai (`data/`, `*konkursai*.json`, `*komentarai*.json`, `*komentarai*.csv`) yra įtraukti į `.gitignore` ir **niekada nekeliami į GitHub** (saugomi tik lokaliai šiame kompiuteryje).

---

## 2. Lokalaus skripto naudojimas

1. Šalia `fetch_comments.py` turi būti `.env` failas (šablono pavyzdys):
   ```dotenv
   META_ACCESS_TOKEN=jūsų_meta_access_token
   IG_ACCOUNT_ID=jūsų_ig_business_account_id
   FB_PAGE_ID=jūsų_fb_page_id
   META_API_VERSION=v27.0
   ```
2. Paleiskite skriptą terminale:
   ```bash
   python fetch_comments.py
   ```
3. Pasirinkite platformą (`[1] Instagram` arba `[2] Facebook`) ir konkretų konkurso įrašą. Skriptas išsaugos dalyvių sąrašus tik jūsų kompiuteryje (`ig_komentarai.json` / `fb_komentarai.json` ir `data/konkursai.json`).

---

## 3. Laimėtojo rinkimas per GitHub Pages

1. Atverkite https://konkursas.bubiai.eu ir prisijunkite.
2. Bloke **„Įkelti failą arba įklijuoti sąrašą“** įkelkite lokalų `ig_komentarai.json`, `fb_komentarai.json` ar `data/konkursai.json` failą (arba įklijuokite tekstą).
3. Pritaikykite filtrus (*dublikatų šalinimas*, *konkretaus vartotojo/puslapio pašalinimas*, *`@` žymėjimo reikalavimas*).
4. Paspauskite **„Pereiti į 9:16 (Stories) režimą →“** ir sukite laimės ratą arba ruletę!
