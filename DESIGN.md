# ROUTE//EU · Design

## Idé
Et stramt arbejdsværktøj. Lys, neutral flade, én blå accent og tynde linjer, ligesom en kodeeditor. Skriften er **IBM Plex Sans** med tabel-tal overalt. Koden står i **IBM Plex Mono**. EU-stjerneringen er logoet og står i accentfarven.

På en computer (fra 1000 px bredde, uanset højde) passer alt på én skærm uden at rulle. Spillet står i tre kolonner: opgave | kort + log | editor, så editoren får hele højden. På lave skærme strammes opgaveteksten og menulinjerne lidt (`max-height: 760px` og `640px` i `css/responsive.css`).

## Fanen og favicon
Fanen hedder **Oliver & Idas oplæg** på alle sider (`<title>` i `index.html`). Faviconet er et accentblåt felt med 12 stjerner og ligger i `assets/favicon.svg`.

## Låseskærme
Pause, slut, vent og "åben i en anden fane" bruger samme opbygning som PAUSE: stjernering, stor overskrift og én linje tekst nederst til venstre.
- **Accentflade:** pause og slut. Det er de øjeblikke, hvor hele klassen skal kigge op.
- **Neutral flade:** vent på start, vent på næste bane, anden fane og ingen forbindelse.
- Kun pausens "Kig op" pulserer.

## Regler
- **Én accent:** blå (`--accent`) bruges kun til primær knap, valgt fane/bane, færdig-status, førerpladsen, logoet og de to accent-låseskærme. Rød og orange er signaler, ikke pynt: kun fejl/slet, "sidder fast" og markeringer i panelet.
- **Hjørner:** `--r` (2 px) på alt med en kant. Paneler er flader uden hjørner.
- **Linjer, ikke skygger:** paneler skilles med 1 px linjer. Kun det, der svæver (vinder-boksen, fejlboksen), har `--shadow-float`.
- **Hierarki:** det vigtigste er klart størst: titlen på login, banens navn, scoreboardets point. Etiketter er 12 px versaler i `--text-3`.
- **Afstande:** kun `--s-1` … `--s-8` (4/8/12/16/24/32/48/64).
- **Ingen pynt:** ingen gradienter, prikgitter, emojis eller ikoner i cirkler.
- **Bevægelse:** én kort indgang, lastbilen, konfetti ved levering og pulsen på PAUSE.
- **Tal:** tider står i Plex Mono, så de ikke hopper, mens de tæller.

## Filer

| Fil | Indhold |
|---|---|
| `css/tokens.css` | Alle variabler |
| `css/base.css` | Nulstilling, skrift og små hjælpeklasser |
| `css/components.css` | Knapper, status, felter |
| `css/login.css`, `app.css`, `game.css`, `board.css`, `panel.css`, `lock.css` | Én fil pr. visning |
| `css/responsive.css` | Én skærm på desktop, lave og smalle skærme, reduceret bevægelse |

## Variabler (`css/tokens.css`)

| Variabel | Bruges til |
|---|---|
| `--bg` / `--surface` / `--surface-2` | Side og felter / paneler / hover |
| `--line` / `--line-strong` | Streger / kanter på knapper og felter |
| `--text` / `--text-2` / `--text-3` | Primær, sekundær og hjælpetekst |
| `--accent`, `--accent-hover`, `--on-accent` | Accent og tekst på accent |
| `--warn` / `--bad` | Sidder fast / fejl, slet og markeringer (`--ok` peger på accenten) |
| `--code-*` | Syntaksfarver i editoren |
| `--map-*` | Alle farver på kortet (canvas læser dem ved start) |
| `--font-ui` / `--font-mono` | Skrift |
| `--fs-*`, `--w-*` | Skriftstørrelser og -vægte |
| `--s-1` … `--s-8` | Afstande |
| `--r`, `--bw`, `--bw-mark`, `--h-*`, `--mark-*` | Hjørner, linjer, højder, logostørrelser |
| `--z-*` | Lag: menulinje, låseskærm, fejlboks |

## Skift til de endelige farver
1. Ret `--accent` og `--accent-hover` i `css/tokens.css`. Hold kontrasten mod hvid på mindst 4,5:1.
2. Vil I have et andet kort, så ret `--map-hue`, `--map-land-s`, `--map-land-l` og `--map-road`.
3. Vil I bruge AAU's skrift, så skift `--font-ui` og linket til Google Fonts i `index.html`.
4. Kortboksens padding må højst være 20 px, fordi `MapView.layout()` i `src/game/map-view.js` trækker 40 px fra bredden.
