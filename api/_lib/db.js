import { createClient } from "@libsql/client";

// Turso (libSQL) access for the API routes.
//
// Column types come from the declared types in db/schema.sql (read via PRAGMA table_info):
//   JSON_TEXT -> stored as JSON text, returned parsed (objects / arrays)
//   BOOLEAN   -> stored as 0/1, returned as true/false
// Everything else is returned as-is. Write helpers only accept columns that exist on the table,
// so request bodies can't inject column names into SQL.

let client;
export function getDb() {
  if (!client) {
    const { TURSO_DATABASE_URL, TURSO_AUTH_TOKEN } = process.env;
    if (!TURSO_DATABASE_URL) throw new Error("Server configuration missing (TURSO_DATABASE_URL)");
    client = createClient({ url: TURSO_DATABASE_URL, authToken: TURSO_AUTH_TOKEN });
  }
  return client;
}

const columnCache = new Map();

/** { name -> 'json' | 'bool' | 'plain' } for a table, cached per function instance. */
async function columnsOf(table) {
  if (columnCache.has(table)) return columnCache.get(table);
  if (!/^[a-z_]+$/.test(table)) throw new Error(`Invalid table: ${table}`);
  const { rows } = await getDb().execute(`PRAGMA table_info(${table})`);
  if (rows.length === 0) throw new Error(`Unknown table: ${table}`);
  const cols = new Map(
    rows.map((r) => {
      const type = String(r.type).toUpperCase();
      return [r.name, type === "JSON_TEXT" ? "json" : type === "BOOLEAN" ? "bool" : "plain"];
    }),
  );
  columnCache.set(table, cols);
  return cols;
}

function decodeValue(kind, value) {
  if (value === null || value === undefined) return null;
  if (kind === "bool") return Boolean(Number(value));
  if (kind === "json") {
    if (typeof value !== "string") return value;
    try { return JSON.parse(value); } catch { return value; }
  }
  return typeof value === "bigint" ? Number(value) : value;
}

function encodeValue(kind, value) {
  if (value === undefined || value === null) return null;
  if (kind === "bool") return value ? 1 : 0;
  if (kind === "json") return JSON.stringify(value);
  if (typeof value === "boolean") return value ? 1 : 0;
  if (typeof value === "object") return JSON.stringify(value);
  return value;
}

/** Turns libSQL rows into plain objects with JSON/boolean columns decoded. */
export async function decodeRows(table, rows) {
  const cols = await columnsOf(table);
  return rows.map((row) => {
    const out = {};
    for (const [key, value] of Object.entries(row)) {
      out[key] = decodeValue(cols.get(key) ?? "plain", value);
    }
    return out;
  });
}

/** Runs a SELECT and returns decoded rows (decoding uses `table`'s column types). */
export async function all(table, sql, args = []) {
  const { rows } = await getDb().execute({ sql, args });
  return decodeRows(table, rows);
}

/** First decoded row of a SELECT, or null. */
export async function one(table, sql, args = []) {
  const rows = await all(table, sql, args);
  return rows[0] ?? null;
}

async function encodeRecord(table, record) {
  const cols = await columnsOf(table);
  const entries = Object.entries(record).filter(([, v]) => v !== undefined);
  const unknown = entries.filter(([k]) => !cols.has(k)).map(([k]) => k);
  if (unknown.length) throw new Error(`Unknown column(s) for ${table}: ${unknown.join(", ")}`);
  return {
    names: entries.map(([k]) => k),
    values: entries.map(([k, v]) => encodeValue(cols.get(k), v)),
  };
}

/** INSERT one row, returning the stored row. */
export async function insert(table, record) {
  const { names, values } = await encodeRecord(table, record);
  const sql = names.length
    ? `INSERT INTO ${table} (${names.join(", ")}) VALUES (${names.map(() => "?").join(", ")}) RETURNING *`
    : `INSERT INTO ${table} DEFAULT VALUES RETURNING *`;
  return one(table, sql, values);
}

/** INSERT many rows in one transaction. */
export async function insertMany(table, records) {
  if (!records.length) return;
  const stmts = [];
  for (const record of records) {
    const { names, values } = await encodeRecord(table, record);
    stmts.push({
      sql: `INSERT INTO ${table} (${names.join(", ")}) VALUES (${names.map(() => "?").join(", ")})`,
      args: values,
    });
  }
  await getDb().batch(stmts, "write");
}

/**
 * UPDATE rows matching `where` (a SQL fragment with `?` placeholders), returning updated rows.
 * Example: update('orders', { status: 'DONE' }, 'id = ? AND status = ?', [id, 'REVIEWED'])
 */
export async function update(table, changes, where, whereArgs = []) {
  const { names, values } = await encodeRecord(table, changes);
  if (!names.length) return all(table, `SELECT * FROM ${table} WHERE ${where}`, whereArgs);
  const sql = `UPDATE ${table} SET ${names.map((n) => `${n} = ?`).join(", ")} WHERE ${where} RETURNING *`;
  return all(table, sql, [...values, ...whereArgs]);
}

/** `?, ?, ?` for an IN (...) list. */
export const placeholders = (list) => list.map(() => "?").join(", ");

/**
 * Replaces a whole ordered list (CMS "save" of portfolio / pricelists / services / fastwork):
 * rows missing from `items` are deleted, items with an id are updated, the rest inserted.
 * All in one transaction.
 */
export async function syncList(table, items) {
  const db = getDb();
  const { rows } = await db.execute(`SELECT id FROM ${table}`);
  // Ids are integers on some tables and UUID text on others: compare as strings
  const incomingIds = new Set(items.filter((i) => i.id).map((i) => String(i.id)));
  const deletedIds = rows.map((r) => r.id).filter((id) => !incomingIds.has(String(id)));

  const stmts = [];
  if (deletedIds.length) {
    stmts.push({ sql: `DELETE FROM ${table} WHERE id IN (${placeholders(deletedIds)})`, args: deletedIds });
  }
  for (const item of items) {
    const { id, ...data } = item;
    const { names, values } = await encodeRecord(table, data);
    if (id) {
      stmts.push({
        sql: `UPDATE ${table} SET ${names.map((n) => `${n} = ?`).join(", ")} WHERE id = ?`,
        args: [...values, id],
      });
    } else {
      stmts.push({
        sql: `INSERT INTO ${table} (${names.join(", ")}) VALUES (${names.map(() => "?").join(", ")})`,
        args: values,
      });
    }
  }
  if (stmts.length) await db.batch(stmts, "write");
}
