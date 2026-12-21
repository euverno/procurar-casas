// Utilidades gerais: preço, texto, url, tempo.

/** Converte "R$ 1.234,56" / "R$1.200" / "1.200/mês" em número. */
export function parsePrice(text) {
  if (!text) return null;
  const m = String(text).match(/R\$\s*([\d.]+)(?:,(\d{2}))?/i);
  if (!m) return null;
  const inteiro = Number(m[1].replace(/\./g, ""));
  const centavos = m[2] ? Number(m[2]) / 100 : 0;
  const total = inteiro + centavos;
  return Number.isFinite(total) && total > 0 ? total : null;
}

/** Preço formatado em pt-BR. */
export function brl(value) {
  if (value == null) return "preço não informado";
  return value.toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 });
}

export function clean(str) {
  return String(str ?? "")
    .replace(/\u00a0/g, " ")
    .replace(/[ \t]+/g, " ")
    .trim();
}

/** Quebra um bloco de texto em linhas não vazias e sem duplicatas seguidas. */
export function lines(text) {
  const out = [];
  for (const raw of String(text ?? "").split("\n")) {
    const l = clean(raw);
    if (!l) continue;
    if (out[out.length - 1] === l) continue;
    out.push(l);
  }
  return out;
}

/** Extrai o id estável de um anúncio a partir da URL. */
export function idFromUrl(url) {
  if (!url) return null;
  const patterns = [
    /\/item\/(\d+)/, // facebook
    /-(\d{6,})(?:\?|$)/, // olx: ...-1234567890
    /(\d{8,})/, // fallback: qualquer sequência longa de dígitos
  ];
  for (const re of patterns) {
    const m = url.match(re);
    if (m) return m[1];
  }
  return null;
}

export function absolutize(href, base) {
  if (!href) return null;
  try {
    return new URL(href, base).toString().split("#")[0];
  } catch {
    return null;
  }
}

/** Quantidade de quartos a partir do texto do anúncio. */
export function parseBedrooms(text) {
  const t = String(text ?? "");
  const patterns = [
    /(\d+)\s*(?:quartos?|qto?s?|qts?|dormit[oó]rios?|dorms?)\b/i,
    /(\d+)\s*(?:q|d)\b(?!\w)/i,
  ];
  for (const re of patterns) {
    const m = t.match(re);
    if (m) return Number(m[1]);
  }
  return null;
}

export function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

/** Data/hora legível em pt-BR. */
export function nowBr() {
  return new Date().toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" });
}
