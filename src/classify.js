/**
 * Classifica o imóvel em "casa", "apartamento" ou "kit" a partir do anúncio.
 * O título manda; a descrição só entra quando o título não diz o tipo.
 */

const fold = (s) =>
  String(s ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();

// Ordem importa: kit/studio primeiro; "flat" entra como kit.
const KIT_RE =
  /\b(kitnet|kit\s*net|kitinete|quitinete|quitnete|kit|studio|estudio|loft|monoambiente|quarto\s*e\s*sala|qto\s*e\s*sala|quarto\s+sala|quarto\/sala|flat)\b/;
const APT_RE = /\b(apartamento|apartamentos|apto|aptos|ape|apes|apt)\b/;
const CASA_RE = /\b(casa|casas|sobrado|sobrados|chacara|chacaras|sitio|sitios)\b/;
const APT_HINT_RE = /\b(residencial|edificio|edificios|bloco|torre|andar)\b/;

export const PROPERTY_TYPES = ["casa", "apartamento", "kit"];

function firstMatch(text) {
  const kit = KIT_RE.exec(text);
  const apt = APT_RE.exec(text);
  const casa = CASA_RE.exec(text);
  const hits = [
    kit && { type: "kit", index: kit.index },
    apt && { type: "apartamento", index: apt.index },
    casa && { type: "casa", index: casa.index },
  ].filter(Boolean);
  if (!hits.length) return null;
  hits.sort((a, b) => a.index - b.index);
  return hits[0].type;
}

export function classifyListing(listing = {}) {
  const title = fold(listing.title);
  const byTitle = firstMatch(title);
  if (byTitle) return byTitle;

  const body = fold(listing.description);
  const byBody = firstMatch(body);
  if (byBody) return byBody;

  if (APT_HINT_RE.test(`${title} ${body}`)) return "apartamento";
  return "apartamento";
}

export function typeLabel(type) {
  return type === "casa" ? "Casa" : type === "kit" ? "Kit" : "Apartamento";
}
