import * as maps from "./maps.js";
import { pick, randomInt, shuffle } from "../lib/random.js";

const chip = {
  forward: ["frem()", "frem();"],
  right: ["højre()", "højre();"],
  left: ["venstre()", "venstre();"],
  for: ["for", "for (let i = 0; i < 1; i++) {\n  \n}"],
  while: ["while", "while () {\n  \n}"],
  if: ["if", "if () {\n  \n}"],
  ifElse: ["if / else", "if () {\n  \n} else {\n  \n}"],
};

const LEVEL_DATA = [
  {
    title: "Første tur",
    concept: "Kommandoer",
    from: "Disponent Hanne",
    story: "Kør lastbilen fra København til Hamborg.",
    explain: [
      "Koden læses oppefra og ned, én linje ad gangen.",
      "frem(); kører lastbilen ét felt frem.",
      "højre(); og venstre(); drejer lastbilen, men flytter den ikke.",
      "Hver kommando slutter med ();",
    ],
    example: "// Fx: to felter frem, så drej til venstre\nfrem();\nfrem();\nvenstre();",
    par: 10,
    chips: [chip.forward, chip.right, chip.left],
    starter: "// Skriv én kommando pr. linje.\n",
    hint: "6gVqGkEy2s3OSOJRS3kL/XiGlTkRrRIkeS9v6BWs+TtuI9zzMX9ks+Py2mA7ZwhDedXAm4GPCk3jDNrypOQ/faiHdgMtZrLngZv4GpQNDxlApJk6RzwMo+iM6c4N0Ol8P4hMwsIzb6SgxhGRaumwCvIoEpCEql8j1RW2",
    createMap: () => maps.firstTrip(),
    testMaps: () => [],
  },
  {
    title: "Motorvejen",
    concept: "for-løkke",
    from: "Disponent Hanne",
    story:
      "Vejen går lige ud, rigtig langt. I stedet for at skrive frem(); igen og igen kan computeren gentage den for dig.",
    explain: [
      "En løkke gentager kode, så du ikke skal skrive den mange gange.",
      "Alt mellem { og } bliver gentaget.",
      "Tallet efter i < bestemmer, hvor mange gange.",
    ],
    example: "// Drej en hel omgang rundt\nfor (let i = 0; i < 4; i++) {\n  højre();\n}",
    par: 2,
    chips: [chip.forward, chip.for],
    starter: "// Brug en for-løkke.\n",
    hint: "C42dSxS2Mu1TtprYb2QbrJFVXzJ5tMa54jBWZmaRNCroidzy4/Xp0Q8gTBoy3PmXtGKCBHb6N0Tp3WEfocMPdDMGtqlkWLfkJe2iUuIcHh3tvg==",
    createMap: () => maps.motorway(),
    testMaps: () => [],
  },
  {
    title: "Vejarbejde",
    concept: "while-løkke",
    from: "Trafikchef Ali",
    story: "Vejen har en ny længde, hver gang du trykker Kør. Derfor virker et fast tal ikke.",
    explain: [
      "while gentager koden i { }, så længe betingelsen er sand.",
      "iMål() er sand, når lastbilen er i mål.",
      "! betyder ikke. while (!iMål()) betyder: så længe vi ikke er i mål.",
    ],
    example: "// Hæld, så længe glasset ikke er fuldt\nwhile (!glasFuldt()) {\n  hæld();\n}",
    par: 2,
    chips: [chip.forward, ["iMål()", "iMål()"], chip.while],
    starter: "// Brug en while-løkke.\n",
    hint: "u0oProiarDWqoatCMdg3GzT/y8chUoz5+kk0O4K+oBk73r/CJnpXc7Qs51DDfCnOovsKsPWawkGWw4cCOOPylz1cqWO8c4wIGQ==",
    random: true,
    createMap: () => maps.roadworks(randomInt(4, 11)),
    testMaps: () => [4, 7, 11].map(maps.roadworks),
  },
  {
    title: "Brennerpasset",
    concept: "if",
    from: "Trafikchef Ali",
    story:
      "Vejen gennem Alperne snor sig, og svingene ligger et nyt sted hver gang. Alle sving går til højre.",
    explain: [
      "if betyder hvis. Koden i { } kører kun, hvis betingelsen er sand.",
      "vægForan() er sand, når der er en væg lige foran lastbilen.",
      "Så: hvis der er en væg foran, så drej til højre.",
    ],
    example: "// Hvis det regner, så tag en paraply\nif (detRegner()) {\n  tagParaply();\n}",
    par: 4,
    chips: [chip.forward, chip.right, ["vægForan()", "vægForan()"], chip.while, chip.if],
    starter: "// Brug if inde i en løkke.\n",
    hint: "1aotvpXzcHaNfyg4qxncFh+bieQA13K/u4DaVEz+lH1gamEMO9ByivNYv3TA+IRbxOrwG+372g==",
    random: true,
    createMap: () => maps.brennerPass(pick(maps.SPIRALS)),
    testMaps: () => maps.SPIRALS.map(maps.brennerPass),
  },
  {
    title: "Ringvejen",
    concept: "if / else",
    from: "Trafikchef Ali",
    story: "Rundt om Paris går svingene både til højre og til venstre. Lastbilen skal selv vælge.",
    explain: [
      "else betyder ellers. Koden i else kører, når if ikke er sand.",
      "vejTilHøjre() er sand, når der er vej til højre for lastbilen.",
      "Brug vægForan() til at finde svingene og vejTilHøjre() til at vælge retning.",
    ],
    example:
      "// Weekend? Så sov længe. Ellers stå op.\nif (erWeekend()) {\n  sovLænge();\n} else {\n  ståOp();\n}",
    par: 5,
    chips: [
      chip.forward,
      chip.right,
      chip.left,
      ["vægForan()", "vægForan()"],
      ["vejTilHøjre()", "vejTilHøjre()"],
      chip.while,
      chip.if,
      chip.ifElse,
    ],
    starter: "// Brug if og else.\n",
    hint: "OyCL/+OfOnXLD0vdqwdXll1uMHcdTj0nxId7kFjD15DS3ty3lVY9IHU07j2b4QCS8fdcclw+SKtT+i68b8C4BMAziC1dLAGNZy1n+ZMWqjlPxk74hnct/ZdbXBzG1ktFplrGJvwLMrGJkX5Waw==",
    random: true,
    createMap: () => maps.ringRoad(),
    testMaps: () => Array.from({ length: 4 }, maps.ringRoad),
  },
  {
    title: "Optælling",
    concept: "variabel",
    from: "Lagerchef Mette",
    story:
      "Der ligger pakker på vejen til Göteborg. Tæl dem undervejs, og send tallet til lageret til sidst.",
    explain: [
      "En variabel er en kasse, der husker et tal.",
      "let antal = 0; laver kassen og lægger 0 i den.",
      "antal++; lægger 1 til tallet i kassen.",
      "pakkeHer() er sand, når lastbilen holder på en pakke.",
      "rapport(antal); sender tallet til lageret. Den skal stå til sidst.",
    ],
    example: "let point = 0;\npoint++;   // nu er point 1\npoint++;   // nu er point 2",
    par: 5,
    chips: [
      chip.forward,
      ["pakkeHer()", "pakkeHer()"],
      ["let antal", "let antal = 0;"],
      ["antal++", "antal++;"],
      ["rapport(antal)", "rapport(antal);"],
      chip.while,
      chip.if,
    ],
    starter: "// Tæl pakkerne på vejen.\n",
    hint: "HXolGuGF/CXNvFlu71O/vK4EePbnEZMYQiQxV9pGRKdowcfslTUPMvCw1WZkssoXLg5wBaZEfyaDc94igSPxl0qQZjJe/97w1SsKuaDOLugRuMUy",
    random: true,
    createMap: () => maps.packageRoad(),
    testMaps: () => Array.from({ length: 4 }, maps.packageRoad),
  },
  {
    title: "Bompenge",
    concept: "switch",
    from: "Økonomichef Sofie",
    story:
      "Tre lande, tre bomme. Hver bom skal betales i landets egen valuta, og rækkefølgen skifter hver gang.",
    explain: [
      'bomForan() er sand ved en lukket bom. betal("EUR"); betaler den.',
      "switch hopper til den case, der passer.",
      'land() giver landet for bommen foran, fx "DE".',
      "break; stopper switch.",
    ],
    example: 'switch (dag()) {\n  case "lørdag": sov(); break;\n  case "mandag": skole(); break;\n}',
    currencyTable: maps.TOLL_COUNTRIES,
    par: 7,
    chips: [
      chip.forward,
      ["bomForan()", "bomForan()"],
      ["land()", "land()"],
      ["betal()", 'betal("");'],
      chip.while,
      chip.if,
      ["switch", "switch () {\n  \n}"],
      ["case", 'case "": break;'],
    ],
    starter: "// Betal hver bom i den rigtige valuta.\n",
    hint: "QT3QKAKPQk60BuLXWpOJsaVWS35qvYLEyCFLqC3j98Fk1jmH0rN1Y9I3QdebUVhk7w0BnF3J93GvgLVCrlXkc5Az6Ie2j3dT1dKrVaEQFUJqWo3bokczXfgTuQ2kjZI0KFRN79X+Ns4Q+24x7WIzqo7WuwvMrccfXVXpNDf3ZG1L1sseToMIHcRL6TE/ZmVkOBE811By0jSDEhJULYjVKFyKMxc6",
    random: true,
    createMap: () => maps.tollRoad(shuffle(maps.TOLL_COUNTRIES)),
    testMaps: () =>
      [
        ["DE", "SE", "PL"],
        ["SE", "PL", "DE"],
        ["PL", "DE", "SE"],
      ].map(maps.tollRoad),
  },
  {
    title: "GDPR-transporten",
    concept: "og / ikke",
    from: "Jurist Karim",
    story:
      "Finalen. Lastbilen har måske persondata med. I spillet gælder en simpel regel: persondata må ikke køre ud af EU.",
    explain: [
      "Persondata er oplysninger om personer, fx navne og adresser.",
      "Lande med en stjerne på kortet er i EU. iEU() er sand, hvis landet foran er i EU.",
      "&& betyder og: begge dele skal være sande.",
      "Har du persondata, og er landet foran ikke i EU, så aflever() først.",
    ],
    example:
      "// Billet, og er toget ikke kørt? Så stig på.\nif (harBillet() && !togetKørt()) {\n  stigPå();\n}",
    par: 4,
    chips: [
      chip.forward,
      ["persondata()", "persondata()"],
      ["iEU()", "iEU()"],
      ["aflever()", "aflever();"],
      chip.while,
      chip.if,
    ],
    starter: "// Brug && og ! i en if.\n",
    hint: "1YRW+XLZAAKq1iuhUSjlgbIQUN4SKWxtSsEIOQYrERE0OQYyXlVBXLF8LWe7NH9je/y6jN3j87pb6TMOO44SYRaz2Uu/",
    random: true,
    createMap: () => {
      const [countries, carrying] = pick(maps.GDPR_ROUTES);
      return maps.gdprRoad(countries, Math.random() < 0.7 ? true : carrying);
    },
    testMaps: () => maps.GDPR_ROUTES.map(([countries, carrying]) => maps.gdprRoad(countries, carrying)),
  },
];

export const LEVELS = Object.freeze(LEVEL_DATA.map((level, i) => Object.freeze({ id: i + 1, ...level })));

export const LEVEL_COUNT = LEVELS.length;

export const hintSalt = (level) => `hint/${level.id}`;
