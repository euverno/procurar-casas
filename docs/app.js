/* Meus Achados — app estático (PWA).
 * Os dados vêm de data.enc.json, criptografados com AES-256-GCM.
 * A chave é derivada do PIN no próprio navegador (PBKDF2); nada é enviado.
 */
const $ = (sel) => document.querySelector(sel);
const DATA_URL = "./data.enc.json";
const LS_SEEN = "pc_seen_v1";
const LS_FAV = "pc_fav_v1";
const LS_PIN = "pc_pin_v1";

const esc = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const brl = (v) =>
  v == null ? "preço não informado" : v.toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 });
const siteName = (s) => (s === "olx" ? "OLX" : s === "facebook" ? "Marketplace" : s);
const shortSearch = (s) => String(s ?? "").split(" — ")[0];

function b64buf(b64) {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function decrypt(payload, pin) {
  const enc = new TextEncoder();
  const baseKey = await crypto.subtle.importKey("raw", enc.encode(pin), "PBKDF2", false, ["deriveKey"]);
  const key = await crypto.subtle.deriveKey(
    { name: "PBKDF2", salt: b64buf(payload.salt), iterations: payload.iter, hash: "SHA-256" },
    baseKey,
    { name: "AES-GCM", length: 256 },
    false,
    ["decrypt"],
  );
  const data = b64buf(payload.data);
  const tag = b64buf(payload.tag);
  const joined = new Uint8Array(data.length + tag.length);
  joined.set(data);
  joined.set(tag, data.length);
  const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: b64buf(payload.iv), tagLength: 128 }, key, joined);
  return JSON.parse(new TextDecoder().decode(plain));
}

async function fetchPayload() {
  const res = await fetch(`${DATA_URL}?t=${Date.now()}`, { cache: "no-store" });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

function readSet(key) {
  try {
    return new Set(JSON.parse(localStorage.getItem(key) || "[]"));
  } catch {
    return new Set();
  }
}
function writeSet(key, set) {
  try {
    localStorage.setItem(key, JSON.stringify([...set]));
  } catch {}
}

const state = {
  data: null,
  seen: readSet(LS_SEEN),
  fav: readSet(LS_FAV),
  filter: "all",
  site: "all",
  q: "",
  pin: "",
};

function timeAgo(iso) {
  const t = new Date(iso).getTime();
  if (!Number.isFinite(t)) return "";
  const diff = Date.now() - t;
  const h = Math.floor(diff / 3600000);
  if (h < 1) return "agora há pouco";
  if (h < 24) return `há ${h}h`;
  const d = Math.floor(h / 24);
  if (d === 1) return "ontem";
  if (d < 7) return `há ${d} dias`;
  return new Date(t).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" });
}

function currentListings() {
  const all = state.data?.listings ?? [];
  const q = state.q.trim().toLowerCase();
  return all.filter((l) => {
    if (state.site !== "all" && l.site !== state.site) return false;
    if (state.filter === "new" && state.seen.has(l.id)) return false;
    if (state.filter === "fav" && !state.fav.has(l.id)) return false;
    if (q) {
      const hay = `${l.title} ${l.location ?? ""} ${l.search ?? ""} ${siteName(l.site)}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

function cardHtml(l) {
  const seen = state.seen.has(l.id);
  const fav = state.fav.has(l.id);
  const isNew = !seen;
  const img = l.image
    ? `<img src="${esc(l.image)}" loading="lazy" referrerpolicy="no-referrer" alt="">`
    : `<div class="ph">🏠</div>`;
  const meta = [brl(l.price), l.location ? esc(l.location) : null].filter(Boolean).join(" • ");
  return `
  <article class="card ${isNew ? "is-new" : ""}" data-id="${esc(l.id)}">
    <a class="thumb" href="${esc(l.url)}" target="_blank" rel="noopener" data-open>
      ${img}
      <span class="badge site-${esc(l.site)}">${esc(siteName(l.site))}</span>
      ${isNew ? '<span class="badge new">NOVO</span>' : ""}
    </a>
    <div class="body">
      <h2>${esc(l.title)}</h2>
      <p class="meta">${meta || "preço não informado"}</p>
      <p class="when">${esc(timeAgo(l.at))}${l.search ? ` • ${esc(shortSearch(l.search))}` : ""}</p>
      <div class="card-actions">
        <a class="primary" href="${esc(l.url)}" target="_blank" rel="noopener" data-open>Ver anúncio</a>
        <button class="icon ${fav ? "on" : ""}" data-fav title="${fav ? "Remover dos favoritos" : "Favoritar"}">${fav ? "★" : "☆"}</button>
        <button class="icon ${seen ? "on" : ""}" data-seen title="${seen ? "Marcar como novo" : "Já vi"}">${seen ? "✓" : "○"}</button>
      </div>
    </div>
  </article>`;
}

function render() {
  const all = state.data?.listings ?? [];
  const visible = currentListings();
  $("#c-all").textContent = String(all.length);
  $("#c-new").textContent = String(all.filter((l) => !state.seen.has(l.id)).length);
  $("#c-fav").textContent = String(all.filter((l) => state.fav.has(l.id)).length);
  $("#count").textContent = `${visible.length} de ${all.length}`;
  const updated = state.data?.updatedAt;
  $("#updated").textContent = updated ? `último achado ${timeAgo(updated)}` : "sem achados ainda";
  $("#grid").innerHTML = visible.map(cardHtml).join("");
  $("#empty").hidden = visible.length > 0;

  for (const img of document.querySelectorAll(".thumb img")) {
    img.addEventListener("error", () => img.closest(".thumb")?.classList.add("noimg"), { once: true });
  }
}

function showApp() {
  $("#lock").hidden = true;
  $("#app").hidden = false;
  render();
}

function showLock(message) {
  $("#app").hidden = true;
  $("#lock").hidden = false;
  if (message) {
    const el = $("#pin-error");
    el.textContent = message;
    el.hidden = false;
  }
}

function savePin(pin, remember) {
  try {
    localStorage.removeItem(LS_PIN);
    sessionStorage.removeItem(LS_PIN);
    (remember ? localStorage : sessionStorage).setItem(LS_PIN, pin);
  } catch {}
}

function storedPin() {
  try {
    return localStorage.getItem(LS_PIN) || sessionStorage.getItem(LS_PIN) || "";
  } catch {
    return "";
  }
}

async function unlock(pin, { remember = true, silent = false } = {}) {
  if (!pin) return false;
  let payload;
  try {
    payload = await fetchPayload();
  } catch (err) {
    if (!silent) {
      $("#pin-error").textContent = `Não consegui carregar os dados (${err.message}). Verifique a internet.`;
      $("#pin-error").hidden = false;
    }
    return false;
  }
  try {
    state.data = await decrypt(payload, pin);
    state.pin = pin;
    savePin(pin, remember);
    $("#pin-error").hidden = true;
    showApp();
    return true;
  } catch {
    if (!silent) {
      $("#pin-error").textContent = "PIN incorreto. Tente de novo.";
      $("#pin-error").hidden = false;
    }
    return false;
  }
}

$("#pin-form").addEventListener("submit", async (ev) => {
  ev.preventDefault();
  const pin = $("#pin").value.trim();
  const remember = $("#remember").checked;
  if (!(await unlock(pin, { remember }))) $("#pin").select();
});

$("#logout").addEventListener("click", () => {
  try {
    localStorage.removeItem(LS_PIN);
    sessionStorage.removeItem(LS_PIN);
  } catch {}
  state.data = null;
  state.pin = "";
  $("#pin").value = "";
  showLock();
});

$("#refresh").addEventListener("click", async () => {
  const btn = $("#refresh");
  btn.disabled = true;
  btn.textContent = "…";
  const ok = await unlock(state.pin || storedPin(), { silent: true });
  btn.disabled = false;
  btn.textContent = "⟳";
  if (!ok) showLock("PIN expirado? Entre de novo.");
});

$("#q").addEventListener("input", (ev) => {
  state.q = ev.target.value;
  render();
});

$("#site").addEventListener("change", (ev) => {
  state.site = ev.target.value;
  render();
});

document.querySelectorAll(".chip").forEach((chip) => {
  chip.addEventListener("click", () => {
    document.querySelectorAll(".chip").forEach((c) => c.classList.remove("active"));
    chip.classList.add("active");
    state.filter = chip.dataset.filter;
    render();
  });
});

$("#grid").addEventListener("click", (ev) => {
  const open = ev.target.closest("[data-open]");
  const card = ev.target.closest(".card");
  if (!card) return;
  const id = card.dataset.id;
  const listing = state.data?.listings.find((l) => l.id === id);
  if (!listing) return;

  if (open) {
    state.seen.add(id);
    writeSet(LS_SEEN, state.seen);
    render();
    return;
  }
  const favBtn = ev.target.closest("[data-fav]");
  if (favBtn) {
    if (state.fav.has(id)) state.fav.delete(id);
    else state.fav.add(id);
    writeSet(LS_FAV, state.fav);
    render();
    return;
  }
  const seenBtn = ev.target.closest("[data-seen]");
  if (seenBtn) {
    if (state.seen.has(id)) state.seen.delete(id);
    else state.seen.add(id);
    writeSet(LS_SEEN, state.seen);
    render();
  }
});

// ---------- instalação (PWA) ----------
let installEvent = null;
window.addEventListener("beforeinstallprompt", (ev) => {
  ev.preventDefault();
  installEvent = ev;
  $("#install").hidden = false;
});
$("#install").addEventListener("click", async () => {
  if (!installEvent) return;
  installEvent.prompt();
  await installEvent.userChoice.catch(() => {});
  installEvent = null;
  $("#install").hidden = true;
});

if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./sw.js").catch(() => {});
  });
}

// ---------- inicialização ----------
(async function init() {
  const pin = storedPin();
  if (pin && (await unlock(pin, { remember: localStorage.getItem(LS_PIN) !== null, silent: true }))) return;
  showLock();

  // Atualiza os dados de tempos em tempos sem atrapalhar.
  setInterval(() => {
    if (!state.data || !state.pin || document.hidden) return;
    unlock(state.pin, { remember: localStorage.getItem(LS_PIN) !== null, silent: true });
  }, 5 * 60 * 1000);
})();
