const fs = require("node:fs");
const path = require("node:path");
const Database = require("better-sqlite3");

const dbPath = process.env.DATABASE_PATH || "./data/deals.sqlite";
fs.mkdirSync(path.dirname(path.resolve(dbPath)), { recursive: true });
const db = new Database(dbPath);
db.pragma("journal_mode = WAL");
db.exec(`
  CREATE TABLE IF NOT EXISTS deals (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    guild_id TEXT NOT NULL,
    channel_id TEXT,
    creator_id TEXT NOT NULL,
    type TEXT NOT NULL CHECK(type IN ('SELL','BUY')),
    amount_m REAL NOT NULL,
    price REAL NOT NULL,
    creator_ign TEXT NOT NULL,
    other_ign TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'PENDING',
    creator_confirmed INTEGER NOT NULL DEFAULT 0,
    other_confirmed INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE TABLE IF NOT EXISTS panel_messages (
    guild_id TEXT PRIMARY KEY,
    channel_id TEXT NOT NULL,
    message_id TEXT NOT NULL
  );
`);

module.exports = {
  db,
  createDeal(data) {
    const result = db.prepare(`INSERT INTO deals
      (guild_id, creator_id, type, amount_m, price, creator_ign, other_ign)
      VALUES (@guild_id, @creator_id, @type, @amount_m, @price, @creator_ign, @other_ign)`).run(data);
    return db.prepare("SELECT * FROM deals WHERE id = ?").get(result.lastInsertRowid);
  },
  getDeal(id) { return db.prepare("SELECT * FROM deals WHERE id = ?").get(id); },
  updateDeal(id, fields) {
    const allowed = ["channel_id", "status", "creator_confirmed", "other_confirmed"];
    const entries = Object.entries(fields).filter(([key]) => allowed.includes(key));
    if (!entries.length) return;
    const sql = entries.map(([key]) => key + " = @" + key).join(", ");
    db.prepare("UPDATE deals SET " + sql + ", updated_at = CURRENT_TIMESTAMP WHERE id = @id")
      .run({ id, ...Object.fromEntries(entries) });
    return this.getDeal(id);
  },
  stats(guildId) {
    return db.prepare(`SELECT
      COUNT(*) AS total,
      SUM(status='COMPLETED') AS completed,
      SUM(status='PENDING' OR status='AWAITING_STAFF') AS pending,
      SUM(status='CANCELLED') AS cancelled,
      SUM(status='DISPUTED') AS disputed
      FROM deals WHERE guild_id = ?`).get(guildId);
  },
  recent(guildId, limit = 10) {
    return db.prepare("SELECT * FROM deals WHERE guild_id = ? ORDER BY id DESC LIMIT ?").all(guildId, limit);
  }
};
