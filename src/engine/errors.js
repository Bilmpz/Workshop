export function describeError(error) {
  const message = String(error?.message ?? error);
  if (error?.name === "SyntaxError") {
    return `Koden kan ikke læses. Tjek at alle ( ) og { } passer sammen. (${message})`;
  }
  const missing = /^(.+?) is not defined/.exec(message) ?? /Can't find variable: (.+)/.exec(message);
  if (missing) {
    return `"${missing[1]}" findes ikke. Stavefejl? Kommandoerne står i banens beskrivelse.`;
  }
  const notCallable = /(.+?) is not a function/.exec(message);
  if (notCallable) return `"${notCallable[1]}" er ikke en kommando.`;
  return `Fejl i koden: ${message}`;
}
