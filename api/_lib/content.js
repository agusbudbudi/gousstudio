import { all } from "./db.js";

// Shared read queries for the landing pages (api/content.js) and the CMS (api/cms/content.js).
// Rows keep the shape the frontend used with supabase-js, including the embedded parent
// `service: { id, slug, title, order_index }` (null when the row has no service).

const SERVICE_COLS = "s.id AS _s_id, s.slug AS _s_slug, s.title AS _s_title, s.order_index AS _s_order";

function nestService(rows) {
  return rows.map(({ _s_id, _s_slug, _s_title, _s_order, ...row }) => ({
    ...row,
    service: _s_id == null ? null : { id: _s_id, slug: _s_slug, title: _s_title, order_index: _s_order },
  }));
}

export async function listPortfolios({ pricelistId } = {}) {
  const where = pricelistId != null ? "WHERE p.pricelist_id = ?" : "";
  const rows = await all(
    "portfolios",
    `SELECT p.*, ${SERVICE_COLS} FROM portfolios p LEFT JOIN services s ON s.id = p.service_id
     ${where} ORDER BY p.order_index, p.id`,
    pricelistId != null ? [pricelistId] : [],
  );
  return nestService(rows);
}

export async function listPricelists({ visibleOnly = false, orderBy = "order_index" } = {}) {
  const order = orderBy === "servicename" ? "p.servicename" : "p.order_index, p.id";
  const rows = await all(
    "pricelists",
    `SELECT p.*, ${SERVICE_COLS} FROM pricelists p LEFT JOIN services s ON s.id = p.service_id
     ${visibleOnly ? "WHERE p.is_show_to_customer = 1" : ""} ORDER BY ${order}`,
  );
  return nestService(rows);
}

/** One package by slug, falling back to its name (rows without a slug). */
export async function getPricelist(slugOrName) {
  const rows = await all(
    "pricelists",
    `SELECT p.*, ${SERVICE_COLS} FROM pricelists p LEFT JOIN services s ON s.id = p.service_id
     WHERE p.slug = ? OR p.servicename = ? ORDER BY (p.slug = ?) DESC LIMIT 1`,
    [slugOrName, slugOrName, slugOrName],
  );
  return nestService(rows)[0] ?? null;
}

export const listServices = () => all("services", "SELECT * FROM services ORDER BY order_index, id");

export const listFastwork = () => all("fastwork_items", "SELECT * FROM fastwork_items ORDER BY order_index, id");
