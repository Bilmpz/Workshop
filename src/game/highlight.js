import { escapeHtml } from "../lib/dom.js";
import { COMMAND_NAMES } from "../engine/commands.js";

const KEYWORDS = new Set([
  "while",
  "for",
  "if",
  "else",
  "switch",
  "case",
  "break",
  "default",
  "let",
  "const",
  "var",
  "function",
  "return",
  "true",
  "false",
  "do",
]);

const TOKEN =
  /(\/\/[^\n]*|\/\*[\s\S]*?\*\/)|("(?:[^"\\\n]|\\.)*"?|'(?:[^'\\\n]|\\.)*'?)|(\d+)|([A-Za-zÆØÅæøåÖöÄä_$][\wÆØÅæøåÖöÄä$]*)/g;

const CODE_PHRASE =
  /(while \(!iMål\(\)\)|let antal = 0;|antal\+\+;|rapport\(antal\);|betal\("[A-Z]{3}"\);|break;|i <|\{ og \}|&&|![A-Za-zÆØÅæøå]+\(\)|[A-Za-zÆØÅæøå]+\(\);?|"[A-Z]{2}"|\b(?:if|else|while|switch|case)\b|!(?= betyder))/g;

function tokenClass([, comment, string, number, word]) {
  if (comment) return "c";
  if (string) return "s";
  if (number) return "n";
  if (word && KEYWORDS.has(word)) return "k";
  if (word && COMMAND_NAMES.has(word)) return "f";
  return null;
}

export function highlight(source) {
  let out = "";
  let last = 0;
  for (const match of source.matchAll(TOKEN)) {
    out += escapeHtml(source.slice(last, match.index));
    const kind = tokenClass(match);
    out += kind ? `<span class="t-${kind}">${escapeHtml(match[0])}</span>` : escapeHtml(match[0]);
    last = match.index + match[0].length;
  }
  return out + escapeHtml(source.slice(last));
}

/** Wraps the code fragments of an explanation line in <code>. */
export function codeify(text) {
  let out = "";
  let last = 0;
  for (const match of text.matchAll(CODE_PHRASE)) {
    out += `${escapeHtml(text.slice(last, match.index))}<code>${escapeHtml(match[0])}</code>`;
    last = match.index + match[0].length;
  }
  return out + escapeHtml(text.slice(last));
}
