# ROUTE//EU

Et programmeringsspil til workshops: eleverne skriver JavaScript, der kører en lastbil gennem Europa. Otte baner, ca. 60 minutter, ingen erfaring nødvendig.

Lavet af Ida Langkjær og Oliver Løbel.

## Sådan kører en workshop

Alt styres fra **Panel** (kræver PIN-koden fra tabellen `admin_secret`).

1. **Ryd runden**, før en ny klasse starter. Det sletter spillere og point og låser alle baner.
2. Eleverne går ind på linket og skriver deres navn. De venter på en skærm, indtil du starter.
3. **Start spillet** åbner bane 1. **Lås bane N op** åbner næste bane. Elever, der er færdige med de åbne baner, venter på en skærm, og panelet viser, hvor mange der venter.
4. **Sæt pause** låser alle skærme. Spillet kan ikke bruges, før du trykker **Fortsæt spillet**.
5. **Afslut spillet** stopper alle ure og viser top 3 på scoreboardet.

## Point og tid

- Hver bane giver op til 100 point: −10 pr. linje over par, −30 for hint, mindst 20.
- Hver elev har et ur, der kun kører, når eleven har en åben bane, som ikke er løst. Det står stille under pause, mens eleven venter på næste bane, og når eleven er færdig.
- Scoreboardet sorterer efter point. Ved lige mange point vinder den, der nåede sine point på kortest tid.

## Snydsikring

| Forsøg | Hvad der sker |
| --- | --- |
| Fjerne eller skjule pauseskærmen i udviklerværktøjerne | Skærmen kommer straks igen, siden er låst (`inert`), editoren er skrivebeskyttet, og eleven bliver markeret i panelet. |
| Gå offline for ikke at få pausen | Hver kørsel tjekker først med serveren. Uden forbindelse låses skærmen. |
| Falske resultater fra elevkoden (`postMessage`) | Koden kører i en worker pr. rute. Siden afspiller selv ruten på en frisk kopi af kortet, og kun det tæller. |
| Ændre point i `localStorage` | Fremskridtet er signeret. Ændrede data nulstilles, og eleven bliver markeret. |
| Skrive point direkte i databasen | Rækken er signeret og tjekkes mod spillets regler. Ugyldige point bliver markeret i panelet og vises ikke på scoreboardet. |
| Spille i to faner | Kun én fane ad gangen kan være spilleren. |
| Skifte fane, fx til ChatGPT | Panelet viser, hvor mange gange og hvor længe eleven har forladt spillet. |
| Læse løsningerne i kildekoden | Hints er skeletter med huller og ligger kodet i kilden. |

Ingen snydsikring i en browser er 100 %, fordi koden kører på elevens computer. Målet er, at snyd ikke kan betale sig, og at du kan se, hvem der prøver.

Databasen er uændret. Uden ændringer i databasen kan en elev stadig skrive direkte i `players`-tabellen. Det bliver opdaget, men ikke blokeret.

## Struktur

```
index.html            sideopbygning
assets/               favicon
css/                  tokens, komponenter og én fil pr. visning
src/
  main.js             starter appen og binder delene sammen
  config.js           Supabase og rundekode
  content/            lande, kort og de otte baner
  engine/             kortets regler, sandkasse (worker) og afspilning af ruter
  game/               spillerens session, fremskridt, ur, editor, kort og spilvisning
  net/                datalag: Supabase (live) eller localStorage (lokal)
  security/           låseskærm, signering, revision af point, kodede hints
  ui/                 login, topbjælke, scoreboard, panel og låseskærmenes tekster
tests/                enhedstests (node --test)
tools/hint.mjs        koder og afkoder hints
supabase-setup.sql    databaseopsætning (uændret)
```

## Kør lokalt

Siden bruger ES-moduler, så den skal køre fra en webserver. Det virker ikke at dobbeltklikke på `index.html`.

```sh
npm start             # eller: python3 -m http.server 8080
npm test
```

Med en tom `supabase.url` i `src/config.js` kører spillet i lokal tilstand. Data deles så kun mellem faner i samme browser, og PIN-koden er `2026`.

## Supabase

`supabase-setup.sql` er ikke ændret. Spillets tilstand ligger som ekstra rækker i den eksisterende `rooms`-tabel, som kun underviseren kan skrive i:

| `session` | `paused` betyder |
| --- | --- |
| `AAU` | pause |
| `AAU-bane-N` | `false` = bane N er låst op |
| `AAU-slut` | `true` = spillet er afsluttet |

Tid, markeringer og signatur ligger i den eksisterende `best`-kolonne (JSON) i `players`.

## Hints

```sh
node tools/hint.mjs list
node tools/hint.mjs lock 4 "while (!iMål()) {\n  ___\n}"
```

`lock` giver den kodede tekst, der skal stå i `hint` i `src/content/levels.js`.

## Udgivelse

GitHub Pages udgiver `main` direkte. Der er intet build-trin, og `.nojekyll` sørger for, at filerne bliver udgivet, som de er.
