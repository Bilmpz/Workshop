# ROUTE//EU

Et programmeringsspil til workshops: eleverne skriver JavaScript, der kører en lastbil gennem Europa. Otte baner, ca. 60 minutter, ingen erfaring nødvendig.

Lavet af Ida Langkjær og Oliver Løbel.

## Sådan kører en workshop

Alt styres fra **Panel**. Log ind med PIN-koden fra tabellen `admin_secret`. Browseren husker adgangen i 12 timer, og PIN-koden gemmes ikke.

1. **Ryd runden**, før en ny klasse starter. Det sletter spillere og point og låser alle baner.
2. Eleverne går ind på linket og skriver deres navn. De venter på en skærm, indtil du starter.
3. **Start spillet** åbner bane 1. **Lås bane N op** åbner den næste. Elever, der er færdige med de åbne baner, venter på en skærm og kan forbedre deres point imens.
4. **Sæt pause** låser alle skærme, og databasen afviser alle kørsler, indtil du trykker **Fortsæt spillet**.
5. **Afslut spillet** stopper alle ure og viser top 3 på scoreboardet.

## Point og tid

- Hver bane giver op til 100 point: −10 pr. linje over par, −30 for hint, mindst 20.
- Hver elev har et ur, der kun kører, når eleven har en åben bane, som ikke er klaret. Det står stille under pause, mens eleven venter på næste bane, og når spillet er slut.
- Scoreboardet sorterer efter point. Ved lige mange point vinder den, der nåede sine point på kortest tid.

## Databasen bestemmer

Siden må kun læse tabellerne. Alt, der ændrer noget, går gennem funktionerne `route_*` i databasen, og de afgør selv, om det er tilladt:

1. Eleven trykker **Kør**. Databasen vælger kortene (ruten og de skjulte testruter) og giver en billet, der kan bruges én gang i 15 minutter.
2. Browseren kører elevens kode på kortene og sender ordrerne (frem, drej, betal …) tilbage.
3. Databasen kører ordrerne igen efter spillets regler og afgør, om lastbilen nåede frem på alle ruterne. Den tæller linjerne, giver point, stopper og starter uret og skriver i scoreboardet.

| Forsøg på snyd | Hvad der sker |
| --- | --- |
| Skrive point, tid eller navne direkte i tabellerne | Afvist. Eleverne har kun læseadgang. |
| Spille under pause, før start, efter slut eller på en låst bane | Afvist af databasen, uanset hvad der sker i browseren. |
| Fjerne pauseskærmen i udviklerværktøjerne | Skærmen kommer straks igen, og eleven bliver markeret i panelet. Kørsler afvises alligevel. |
| Sende en falsk rute eller en påstået sejr | Databasen kører ruten igen på sine egne kort. Kun det, der holder, tæller. |
| Snyde på baner med tilfældige ruter | Testruterne vælges af databasen ved hver kørsel. |
| Spille som en anden elev | Hver elev har en hemmelig nøgle. Uden den afvises alt. |
| Gætte underviserens PIN | Højst 20 forkerte forsøg pr. netværk pr. 10 minutter. En underviser, der allerede er logget ind, kan ikke låses ude. |
| Læse hints eller svar i sidens kode | Hints ligger kun i databasen og koster point, når de hentes. |
| Skifte fane, fx til ChatGPT | Panelet viser, hvor mange gange og hvor længe eleven har forladt spillet. |

## Struktur

```
index.html            sideopbygning
css/                  tokens, komponenter og én fil pr. visning
src/
  main.js             starter appen og binder delene sammen
  config.js           Supabase og rundekode
  content/            lande, kort og de otte baner
  engine/             kortets regler, sandkasse (worker) og afspilning af ruter
  game/               spillerens session og tilstand, editor, kort og spilvisning
  net/                forbindelsen til databasen
  security/           låseskærm og fravær
  ui/                 login, topbjælke, scoreboard, panel og låseskærmenes tekster
supabase/
  setup.sql           den oprindelige opsætning
  migrations/         ændringerne siden, i rækkefølge
  checks.sql          tjek, der skal bestå, før en opdatering gemmes
  hints.json          hints, gemt kodet
dev/                  hele spillet lokalt med en rigtig Postgres (PGlite)
tests/                enhedstests og tests af databasen (node --test)
tools/                kort- og hintværktøjer
.github/              test, automatisk opdatering af databasen og udgivelse
```

## Kør lokalt

```sh
npm install
npm run dev           # http://localhost:8787, underviser-PIN 1234
npm test
```

`npm run dev` starter en Postgres i hukommelsen med `supabase/setup.sql` og alle migrationer, så spillet kører præcis som på Supabase.

## Opdatering og udgivelse

GitHub Pages udgiver `main` direkte. Der er intet build-trin.

Workflowet **Udgiv** (`.github/workflows/release.yml`) kører hver time, når hemmeligheden `SUPABASE_ACCESS_TOKEN` (eller `SUPABASE_DB_URL`) findes under *Settings → Secrets and variables → Actions*. Det

1. finder en åben pull request fra en `release/`-gren,
2. kører alle tests,
3. venter, hvis en klasse har spillet inden for 45 minutter,
4. lægger nye migrationer i Supabase i én transaktion sammen med `supabase/checks.sql`, så intet ændres, hvis et tjek fejler,
5. tjekker det rigtige spil udefra og udgiver siden.

## Baner og hints

```sh
npm run maps                                   # byg kortene til databasen efter ændringer i src/content
node tools/hint.mjs list
node tools/hint.mjs set 4 "while (!iMål()) {\n  ___\n}"
```

Kør `npm run maps` efter en hintændring, og læg ændringen i en ny migration.
