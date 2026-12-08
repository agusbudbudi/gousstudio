import { list, del } from "@vercel/blob";
import { all, syncList } from "../_lib/db.js";
import { isCmsAuthed } from "../_lib/auth.js";
import { listPortfolios, listPricelists, listServices, listFastwork } from "../_lib/content.js";

// CMS content lists: portfolio, pricelists (packages), services and Fastwork items.
//   GET  /api/cms/content?resource=<name>[&orderBy=servicename]  -> all rows (incl. hidden ones)
//   POST /api/cms/content?resource=<name>  { data }              -> replace the whole ordered list
// (One function for all four keeps the project under the Hobby plan's function limit.)

const PORTFOLIO_BLOB_PREFIX = "portfolio/";
// Skip recent blobs: they may be uploaded in a modal but not yet saved (e.g. another tab).
const ORPHAN_MIN_AGE_MS = 60 * 60 * 1000;

async function cleanupOrphanedPortfolioBlobs() {
  if (!process.env.BLOB_READ_WRITE_TOKEN) return;
  const rows = await all("portfolios", "SELECT image FROM portfolios WHERE image IS NOT NULL");
  const referenced = new Set(rows.map((r) => r.image));
  const cutoff = Date.now() - ORPHAN_MIN_AGE_MS;
  const orphans = [];
  let cursor;
  do {
    const page = await list({ prefix: PORTFOLIO_BLOB_PREFIX, cursor, limit: 1000 });
    for (const blob of page.blobs) {
      if (!referenced.has(blob.url) && new Date(blob.uploadedAt).getTime() < cutoff) orphans.push(blob.url);
    }
    cursor = page.hasMore ? page.cursor : undefined;
  } while (cursor);
  if (orphans.length > 0) await del(orphans);
}

const toIntOrNull = (v) =>
  v !== undefined && v !== null && String(v).trim() !== "" && String(v) !== "null" ? parseInt(v, 10) : null;

// Each resource: how to read it, and how to turn the CMS payload into table rows.
const RESOURCES = {
  portfolio: {
    table: "portfolios",
    get: () => listPortfolios(),
    // Payload is { [serviceId | "none"]: items[] }; order_index is the position within the service
    toRows: (data) =>
      Object.entries(data).flatMap(([serviceKey, items]) =>
        items.map((item, index) => ({
          ...(item.id ? { id: item.id } : {}),
          title: item.title,
          description: item.description,
          service_id: serviceKey === "none" ? null : parseInt(serviceKey, 10),
          tags: item.tags || [],
          imgalt: item.imgalt || item.imgAlt || "",
          linkurl: item.linkurl || item.linkUrl || "",
          image: item.image,
          role: item.role,
          tools: item.tools || [],
          order_index: index,
          pricelist_id: toIntOrNull(item.pricelist_id),
        })),
      ),
    afterSave: async () => {
      // Remove orphaned blobs (replaced images, deleted items, abandoned uploads). Best-effort.
      try { await cleanupOrphanedPortfolioBlobs(); } catch (e) { console.error("Blob cleanup error:", e); }
    },
  },

  pricelists: {
    table: "pricelists",
    get: (req) => listPricelists({ orderBy: req.query.orderBy }),
    toRows: (data) =>
      data.map((item, index) => ({
        ...(item.id ? { id: item.id } : {}),
        slug: item.slug,
        servicename: item.servicename,
        description: item.description,
        retailprice: item.retailprice,
        finalprice: item.finalprice,
        duration: item.duration,
        isrevisionunlimited: item.isrevisionunlimited,
        totalrevision: item.totalrevision,
        deliverables: item.deliverables || [],
        order_index: index,
        is_show_to_customer: item.is_show_to_customer ?? item.isShowToCustomer ?? false,
        service_id: toIntOrNull(item.service_id),
      })),
  },

  services: {
    table: "services",
    get: () => listServices(),
    toRows: (data) =>
      data.map((item, index) => ({
        ...(item.id ? { id: item.id } : {}),
        slug: item.slug,
        title: item.title,
        description: item.description,
        icon: item.icon,
        category: item.category,
        color: item.color,
        included: item.included || [],
        order_index: index,
      })),
  },

  fastwork: {
    table: "fastwork_items",
    get: () => listFastwork(),
    toRows: (data) =>
      data.map((item, index) => ({
        ...(item.id ? { id: item.id } : {}),
        title: item.title,
        url: item.url,
        image: item.image,
        rating: item.rating,
        rehire: item.rehire,
        installment: item.installment,
        delay: item.delay,
        order_index: index,
      })),
  },
};

export default async function handler(req, res) {
  if (!isCmsAuthed(req)) return res.status(401).json({ message: "Unauthorized" });

  const resource = RESOURCES[req.query.resource];
  if (!resource) return res.status(400).json({ message: "Invalid resource" });

  try {
    if (req.method === "GET") {
      return res.status(200).json({ success: true, data: await resource.get(req) });
    }
    if (req.method === "POST") {
      const { data } = req.body || {};
      if (!data || typeof data !== "object") return res.status(400).json({ message: "data is required" });
      await syncList(resource.table, resource.toRows(data));
      await resource.afterSave?.();
      return res.status(200).json({ success: true });
    }
    return res.status(405).json({ message: "Method not allowed" });
  } catch (e) {
    console.error(`CMS ${req.query.resource} error:`, e);
    return res.status(500).json({ message: e.message });
  }
}
