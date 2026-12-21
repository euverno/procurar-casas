#!/usr/bin/env node
/**
 * Empacota / restaura o estado do robô num arquivo criptografado.
 *
 * Serve para rodar no GitHub Actions (ou qualquer outra máquina) sem precisar
 * versionar nada sensível: config.json, banco de anúncios já vistos, sessão do
 * WhatsApp e cookies do Facebook vão juntos, cifrados com AES-256-GCM.
 *
 * A chave vem da variável de ambiente STATE_KEY (o mesmo valor vai no secret
 * STATE_KEY do GitHub e fica só com você — se perder, é só parear de novo).
 *
 * Uso:
 *   STATE_KEY="..." node scripts/state.js pack   [arquivo]   (padrão: data/state.enc)
 *   STATE_KEY="..." node scripts/state.js unpack [arquivo]   (padrão: data/state.enc)
 */
import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { gzipSync, gunzipSync } from "node:zlib";

const ROOT = resolve(".");
const MAGIC = Buffer.from("PCS1");
const FILES = ["config.json", "data/state.db", "data/fb-session.json"];
const DIRS = ["data/whatsapp-auth"];
const REQUIRED = ["config.json", "data/state.db"];

function key() {
  const k = process.env.STATE_KEY;
  if (!k || k.length < 12) {
    console.error("Defina STATE_KEY com uma senha longa (mínimo 12 caracteres), por exemplo:");
    console.error('  STATE_KEY="minha-senha-bem-longa-123" npm run state:pack');
    process.exit(1);
  }
  return k;
}

function walk(dir, base, out) {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    const st = statSync(full);
    if (st.isDirectory()) walk(full, base, out);
    else if (st.isFile()) out.push(relative(base, full).split(sep).join("/"));
  }
}

function pack(outPath) {
  const passphrase = key();
  const files = {};
  const missing = [];

  for (const rel of FILES) {
    const full = resolve(ROOT, rel);
    if (existsSync(full)) files[rel] = readFileSync(full).toString("base64");
    else missing.push(rel);
  }
  for (const dirRel of DIRS) {
    const dir = resolve(ROOT, dirRel);
    if (!existsSync(dir)) continue;
    const rels = [];
    walk(dir, ROOT, rels);
    for (const rel of rels) files[rel] = readFileSync(resolve(ROOT, rel)).toString("base64");
  }

  const absentRequired = REQUIRED.filter((f) => !files[f]);
  if (absentRequired.length) {
    console.error(`Não encontrei: ${absentRequired.join(", ")}. Nada foi empacotado.`);
    process.exit(1);
  }
  if (missing.length) console.warn(`Aviso: ausentes (serão pulados): ${missing.join(", ")}`);

  const salt = randomBytes(16);
  const iv = randomBytes(12);
  const keyBuf = scryptSync(passphrase, salt, 32, { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });
  const plain = gzipSync(Buffer.from(JSON.stringify({ v: 1, savedAt: new Date().toISOString(), files })), { level: 9 });
  const cipher = createCipheriv("aes-256-gcm", keyBuf, iv);
  const enc = Buffer.concat([cipher.update(plain), cipher.final()]);
  const tag = cipher.getAuthTag();

  const out = resolve(outPath ?? "./data/state.enc");
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, Buffer.concat([MAGIC, salt, iv, tag, enc]), { mode: 0o600 });

  const count = Object.keys(files).length;
  console.log(`✔ Estado empacotado: ${count} arquivo(s), ${(Buffer.concat([salt, iv, tag, enc]).length / 1024).toFixed(0)} KB → ${out}`);
}

function unpack(inPath) {
  const passphrase = key();
  const src = resolve(inPath ?? "./data/state.enc");
  if (!existsSync(src)) {
    console.error(`Arquivo de estado não encontrado: ${src}`);
    process.exit(1);
  }
  const buf = readFileSync(src);
  if (!buf.subarray(0, 4).equals(MAGIC)) {
    console.error("Arquivo de estado inválido (formato desconhecido).");
    process.exit(1);
  }
  const salt = buf.subarray(4, 20);
  const iv = buf.subarray(20, 32);
  const tag = buf.subarray(32, 48);
  const enc = buf.subarray(48);

  let data;
  try {
    const keyBuf = scryptSync(passphrase, salt, 32, { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });
    const decipher = createDecipheriv("aes-256-gcm", keyBuf, iv);
    decipher.setAuthTag(tag);
    const plain = Buffer.concat([decipher.update(enc), decipher.final()]);
    data = JSON.parse(gunzipSync(plain).toString("utf8"));
  } catch {
    console.error("Não consegui descriptografar: STATE_KEY errada ou arquivo corrompido.");
    process.exit(1);
  }

  const files = data?.files ?? {};
  // Limpa diretórios gerenciados antes de restaurar (evita arquivos antigos misturados).
  for (const dirRel of DIRS) rmSync(resolve(ROOT, dirRel), { recursive: true, force: true });
  for (const [rel, b64] of Object.entries(files)) {
    // Segurança: nunca escreve fora da pasta do projeto.
    const full = resolve(ROOT, rel);
    if (!full.startsWith(ROOT + sep)) {
      console.warn(`Ignorando caminho suspeito: ${rel}`);
      continue;
    }
    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(full, Buffer.from(b64, "base64"));
  }
  console.log(`✔ Estado restaurado: ${Object.keys(files).length} arquivo(s) (salvo em ${data.savedAt ?? "?"})`);
}

const [cmd, arg] = process.argv.slice(2);
if (cmd === "pack") pack(arg);
else if (cmd === "unpack") unpack(arg);
else {
  console.log("Uso: STATE_KEY=... node scripts/state.js pack|unpack [arquivo]");
  process.exit(1);
}
