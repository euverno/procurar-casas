#!/usr/bin/env node
/**
 * Gera o app (PWA) com os imóveis achados, criptografado com o PIN.
 *
 * - Lê data/state.db (anúncios já encontrados).
 * - Criptografa tudo com AES-256-GCM e chave derivada do PIN (PBKDF2).
 * - Escreve docs/data.enc.json, que o GitHub Pages publica.
 *
 * O PIN fica só no secret APP_PIN (GitHub) e em data/app-pin.txt (local).
 * Uso: APP_PIN="123456" npm run app:build
 */
import { createCipheriv, createHash, pbkdf2Sync } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { Store } from "../src/db.js";
import { classifyListing } from "../src/classify.js";

const OUT = resolve("./docs/data.enc.json");
const ITERATIONS = 150000;

function pin() {
  const env = process.env.APP_PIN;
  if (env) return env.trim();
  const file = resolve("./data/app-pin.txt");
  if (existsSync(file)) return readFileSync(file, "utf8").trim();
  console.error("Defina o PIN: APP_PIN=\"123456\" npm run app:build (ou crie data/app-pin.txt).");
  process.exit(1);
}

const secret = pin();
if (secret.length < 4) {
  console.error("O PIN precisa ter pelo menos 4 caracteres.");
  process.exit(1);
}

const store = new Store("./data/state.db");
const rows = store.allListings(2000);
store.close();

const listings = rows
  .filter((r) => r.url && r.title && !/^\(\d+\)\s*Marketplace\b/i.test(r.title))
  .map((r) => ({
    id: r.uid,
    site: r.site,
    title: r.title,
    price: r.price,
    location: r.location,
    url: r.url,
    image: r.image,
    search: r.search,
    type: r.type || classifyListing(r),
    at: r.first_seen,
  }));

const plain = JSON.stringify({ v: 1, count: listings.length, updatedAt: listings[0]?.at ?? null, listings });

// Salt fixo do app + IV derivado do conteúdo: o arquivo só muda quando os
// imóveis mudam (evita um commit novo a cada 30 min).
const salt = createHash("sha256").update("procurar-casas-app-v1").digest().subarray(0, 16);
const iv = createHash("sha256").update(plain).digest().subarray(0, 12);
const key = pbkdf2Sync(secret, salt, ITERATIONS, 32, "sha256");
const cipher = createCipheriv("aes-256-gcm", key, iv);
const enc = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
const tag = cipher.getAuthTag();

const out = {
  v: 1,
  kdf: "PBKDF2-SHA256",
  iter: ITERATIONS,
  salt: salt.toString("base64"),
  iv: iv.toString("base64"),
  tag: tag.toString("base64"),
  data: enc.toString("base64"),
  count: listings.length,
  updatedAt: listings[0]?.at ?? null,
};
const json = JSON.stringify(out, null, 2);

mkdirSync(resolve("./docs"), { recursive: true });
if (existsSync(OUT) && readFileSync(OUT, "utf8") === json) {
  console.log(`app: sem mudanças (${listings.length} imóvel(is)).`);
} else {
  writeFileSync(OUT, json, { mode: 0o644 });
  console.log(`✔ app: ${listings.length} imóvel(is) criptografados → docs/data.enc.json`);
}
