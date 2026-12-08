import { all } from "./_lib/db.js";
import { listPortfolios, listPricelists, getPricelist, listServices } from "./_lib/content.js";

// Public, read-only site content for the landing pages (replaces the browser's direct
// supabase-js reads). GET /api/content?resource=<name>

export default async function handler(req, res) {
  if (req.method !== "GET") return res.status(405).json({ message: "Method not allowed" });

  try {
    let data;
    switch (req.query.resource) {
      case "portfolios":
        data = await listPortfolios();
        break;

      case "packages":
        data = (await listPricelists({ visibleOnly: true })).filter((p) => p.servicename !== "Custom Package");
        break;

      case "package": {
        const slug = String(req.query.slug || "");
        if (!slug) return res.status(400).json({ message: "slug is required" });
        const pkg = await getPricelist(slug);
        data = { pkg, works: pkg ? await listPortfolios({ pricelistId: pkg.id }) : [] };
        break;
      }

      case "services":
        data = (await listServices()).map(({ id, slug, title, description, included }) => ({ id, slug, title, description, included }));
        break;

      case "client-logos":
        data = await all(
          "clients",
          "SELECT full_name, photo_url FROM clients WHERE photo_url IS NOT NULL AND photo_url != '' ORDER BY created_at",
        );
        break;

      case "testimonials":
        data = await all("testimonials", "SELECT * FROM testimonials WHERE is_show = 1 ORDER BY order_index, id");
        break;

      case "fastwork":
        data = await all("fastwork_items", "SELECT * FROM fastwork_items ORDER BY id");
        break;

      default:
        return res.status(400).json({ message: "Invalid resource" });
    }

    // Content changes rarely: let the CDN serve it for a minute, then revalidate in the background
    res.setHeader("Cache-Control", "public, s-maxage=60, stale-while-revalidate=600");
    return res.status(200).json({ success: true, data });
  } catch (e) {
    console.error("Content error:", e);
    return res.status(500).json({ message: e.message });
  }
}
