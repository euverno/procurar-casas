import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { classifyListing } from "./classify.js";

/**
 * Guarda os anúncios já vistos para nunca notificar a mesma casa duas vezes.
 * Usa o SQLite nativo do Node (node:sqlite), sem dependências externas.
 */
export class Store {
  constructor(file) {
    mkdirSync(dirname(file), { recursive: true });
    this.db = new DatabaseSync(file);
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS listings (
        uid        TEXT PRIMARY KEY,
        site       TEXT NOT NULL,
        search     TEXT,
        title      TEXT,
        url        TEXT,
        price      REAL,
        location   TEXT,
        image      TEXT,
        first_seen TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_listings_site ON listings(site);
      CREATE TABLE IF NOT EXISTS checked (
        uid        TEXT PRIMARY KEY,
        site       TEXT NOT NULL,
        checked_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS runs (
        id         INTEGER PRIMARY KEY AUTOINCREMENT,
        started_at TEXT NOT NULL,
        finished_at TEXT,
        found      INTEGER DEFAULT 0,
        new_count  INTEGER DEFAULT 0,
        errors     TEXT
      );
      CREATE TABLE IF NOT EXISTS meta (
        key   TEXT PRIMARY KEY,
        value TEXT
      );
    `);

    // Colunas novas em bancos antigos (migração suave).
    const cols = this.db.prepare("PRAGMA table_info(listings)").all();
    if (!cols.some((c) => c.name === "type")) {
      this.db.exec("ALTER TABLE listings ADD COLUMN type TEXT");
    }

    // Limpa anúncios falsos que o Facebook às vezes devolve quando a página do
    // item não abre (título "(5) Marketplace", preço/local de outro anúncio).
    this.db.exec(
      `DELETE FROM listings WHERE site = 'facebook' AND title GLOB '([0-9])*Marketplace*'`,
    );

    // Preenche o tipo de imóvel de anúncios antigos (casa / apartamento / kit).
    const pendingType = this.db.prepare("SELECT uid, title FROM listings WHERE type IS NULL OR type = ''").all();
    if (pendingType.length) {
      const setType = this.db.prepare("UPDATE listings SET type = ? WHERE uid = ?");
      for (const row of pendingType) setType.run(classifyListing({ title: row.title }), row.uid);
    }

    this._has = this.db.prepare("SELECT 1 FROM listings WHERE uid = ?");
    this._isChecked = this.db.prepare("SELECT 1 FROM checked WHERE uid = ?");
    this._markChecked = this.db.prepare(
      "INSERT INTO checked (uid, site, checked_at) VALUES (?, ?, ?) ON CONFLICT(uid) DO NOTHING",
    );
    this._insert = this.db.prepare(`
      INSERT INTO listings (uid, site, search, title, url, price, location, image, first_seen, type)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(uid) DO NOTHING
    `);
  }

  has(uid) {
    return Boolean(this._has.get(uid));
  }

  /** Anúncio já conferido em detalhe e descartado (não precisa abrir de novo). */
  wasChecked(uid) {
    return Boolean(this._isChecked.get(uid));
  }

  markChecked(uid, site) {
    this._markChecked.run(uid, site ?? "facebook", new Date().toISOString());
  }

  /** Retorna true se o anúncio é novo (e o grava). */
  add(listing) {
    const res = this._insert.run(
      listing.uid,
      listing.site,
      listing.search ?? null,
      listing.title ?? null,
      listing.url ?? null,
      listing.price ?? null,
      listing.location ?? null,
      listing.image ?? null,
      new Date().toISOString(),
      listing.type ?? classifyListing(listing),
    );
    return res.changes > 0;
  }

  startRun() {
    const r = this.db.prepare("INSERT INTO runs (started_at) VALUES (?)").run(new Date().toISOString());
    return Number(r.lastInsertRowid);
  }

  getMeta(key) {
    return this.db.prepare("SELECT value FROM meta WHERE key = ?").get(key)?.value ?? null;
  }

  setMeta(key, value) {
    this.db
      .prepare("INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value")
      .run(key, String(value));
  }

  /** Anúncios achados desde uma data ISO (para resumo diário e app). */
  listingsSince(iso) {
    return this.db
      .prepare(
        `SELECT uid, site, title, price, location, url, image, search, type, first_seen
           FROM listings WHERE first_seen >= ? ORDER BY first_seen DESC`,
      )
      .all(iso);
  }

  /** Todos os anúncios (mais recentes primeiro), para montar o app. */
  allListings(limit = 1000) {
    return this.db
      .prepare(
        `SELECT uid, site, title, price, location, url, image, search, type, first_seen
           FROM listings ORDER BY first_seen DESC LIMIT ?`,
      )
      .all(limit);
  }

  finishRun(id, { found, newCount, errors }) {
    this.db
      .prepare("UPDATE runs SET finished_at = ?, found = ?, new_count = ?, errors = ? WHERE id = ?")
      .run(new Date().toISOString(), found, newCount, JSON.stringify(errors ?? []), id);
  }

  stats() {
    const total = this.db.prepare("SELECT COUNT(*) AS n FROM listings").get().n;
    const bySite = this.db.prepare("SELECT site, COUNT(*) AS n FROM listings GROUP BY site").all();
    const runs = this.db.prepare("SELECT COUNT(*) AS n FROM runs").get().n;
    return { total, bySite, runs };
  }

  close() {
    this.db.close();
  }
}
