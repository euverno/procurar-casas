import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";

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
    `);
    this._has = this.db.prepare("SELECT 1 FROM listings WHERE uid = ?");
    this._isChecked = this.db.prepare("SELECT 1 FROM checked WHERE uid = ?");
    this._markChecked = this.db.prepare(
      "INSERT INTO checked (uid, site, checked_at) VALUES (?, ?, ?) ON CONFLICT(uid) DO NOTHING",
    );
    this._insert = this.db.prepare(`
      INSERT INTO listings (uid, site, search, title, url, price, location, image, first_seen)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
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
    );
    return res.changes > 0;
  }

  startRun() {
    const r = this.db.prepare("INSERT INTO runs (started_at) VALUES (?)").run(new Date().toISOString());
    return Number(r.lastInsertRowid);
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
