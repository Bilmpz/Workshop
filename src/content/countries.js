export const COUNTRIES = Object.freeze({
  DK: { name: "Danmark", currency: "DKK", eu: true, hue: 0 },
  DE: { name: "Tyskland", currency: "EUR", eu: true, hue: -10 },
  NL: { name: "Holland", currency: "EUR", eu: true, hue: 10 },
  BE: { name: "Belgien", currency: "EUR", eu: true, hue: -18 },
  FR: { name: "Frankrig", currency: "EUR", eu: true, hue: 4 },
  AT: { name: "Østrig", currency: "EUR", eu: true, hue: 16 },
  IT: { name: "Italien", currency: "EUR", eu: true, hue: -22 },
  PL: { name: "Polen", currency: "PLN", eu: true, hue: 6 },
  CZ: { name: "Tjekkiet", currency: "CZK", eu: true, hue: -14 },
  SE: { name: "Sverige", currency: "SEK", eu: true, hue: -4 },
  HU: { name: "Ungarn", currency: "HUF", eu: true, hue: 20 },
  NO: { name: "Norge", currency: "NOK", eu: false, hue: -28 },
  RS: { name: "Serbien", currency: "RSD", eu: false, hue: 30 },
  TR: { name: "Tyrkiet", currency: "TRY", eu: false, hue: -32 },
  AL: { name: "Albanien", currency: "ALL", eu: false, hue: 26 },
});

export const countryName = (code) => COUNTRIES[code]?.name ?? String(code);

export const isEu = (code) => Boolean(COUNTRIES[code]?.eu);
