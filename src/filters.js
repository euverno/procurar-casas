import { parseBedrooms } from "./util.js";
import { classifyListing } from "./classify.js";

/** minúsculas e sem acento, para comparar "Setúbal" com "setubal". */
function fold(str) {
  return String(str ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

/**
 * Casa do termo como palavra inteira: "pina" NÃO pode casar com "campina".
 * (só exige fronteira no início; o fim fica livre para plurais etc.)
 */
function hasTerm(haystackFolded, term) {
  const t = fold(term).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  if (!t) return false;
  return new RegExp(`(^|[^a-z0-9])${t}`).test(haystackFolded);
}

/**
 * Aplica os filtros da busca a um anúncio já normalizado.
 * Retorna { ok: boolean, reason?: string }.
 */
export function matchesFilters(listing, filters = {}) {
  const {
    minPrice = 0,
    maxPrice = Infinity,
    minBedrooms = null,
    kitMinBedrooms = 1,
    mustInclude = [],
    mustExclude = [],
    allowedTypes = null,
  } = filters;

  const haystack = fold(`${listing.title} ${listing.description ?? ""} ${listing.location ?? ""}`);

  for (const term of mustExclude) {
    if (hasTerm(haystack, term)) {
      return { ok: false, reason: `contém termo bloqueado "${term}"` };
    }
  }

  if (mustInclude.length) {
    const hit = mustInclude.some((term) => hasTerm(haystack, term));
    if (!hit) return { ok: false, reason: "não contém nenhum termo obrigatório" };
  }

  // Preço: se o anúncio não traz preço, deixamos passar (alguns só mostram no anúncio).
  if (listing.price != null) {
    if (listing.price < minPrice) return { ok: false, reason: `preço abaixo do mínimo (${listing.price})` };
    if (listing.price > maxPrice) return { ok: false, reason: `preço acima do máximo (${listing.price})` };
  }

  const type = listing.type ?? classifyListing(listing);
  if (Array.isArray(allowedTypes) && allowedTypes.length && !allowedTypes.includes(type)) {
    return { ok: false, reason: `tipo não aceito nesta busca (${type})` };
  }

  // Kitnet/studio aceita menos quartos que casa/apartamento (ex.: 1º).
  const minBeds = type === "kit" ? kitMinBedrooms : minBedrooms;
  if (minBeds != null) {
    const q = listing.bedrooms ?? parseBedrooms(haystack);
    // Só reprova quando temos certeza de que é menor.
    if (q != null && q < minBeds) return { ok: false, reason: `menos de ${minBeds} quartos (${q})` };
  }

  return { ok: true };
}

/** Remove duplicados dentro da mesma execução (mesma url). */
export function dedupeWithinRun(listings) {
  const seen = new Set();
  const out = [];
  for (const l of listings) {
    const key = l.url ?? l.uid;
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(l);
  }
  return out;
}
