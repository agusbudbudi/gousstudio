import { all, insert, update, getDb } from "../_lib/db.js";
import { isCmsAuthed } from "../_lib/auth.js";

export default async function handler(req, res) {
  const { action } = req.query;

  // Validate Auth
  if (!isCmsAuthed(req)) {
    return res.status(401).json({ message: "Unauthorized" });
  }

  switch (action) {
    case "get":
      try {
        const data = await all("testimonials", "SELECT * FROM testimonials ORDER BY order_index, id");
        return res.status(200).json({ success: true, data });
      } catch (e) {
        return res.status(500).json({ message: e.message });
      }

    case "create":
      if (req.method !== "POST")
        return res.status(405).json({ message: "Method not allowed" });
      try {
        const data = await insert("testimonials", req.body.payload);
        return res.status(200).json({ success: true, data });
      } catch (e) {
        return res.status(500).json({ message: e.message });
      }

    case "update":
      if (req.method !== "POST")
        return res.status(405).json({ message: "Method not allowed" });
      try {
        const data = await update(
          "testimonials",
          { ...req.body.updates, updated_at: new Date().toISOString() },
          "id = ?",
          [req.body.id],
        );
        return res.status(200).json({ success: true, data });
      } catch (e) {
        return res.status(500).json({ message: e.message });
      }

    case "delete":
      if (req.method !== "POST")
        return res.status(405).json({ message: "Method not allowed" });
      try {
        await getDb().execute({ sql: "DELETE FROM testimonials WHERE id = ?", args: [req.body.id] });
        return res.status(200).json({ success: true, message: "Deleted" });
      } catch (e) {
        return res.status(500).json({ message: e.message });
      }

    case "reorder":
      if (req.method !== "POST")
        return res.status(405).json({ message: "Method not allowed" });
      try {
        const { items } = req.body;
        await getDb().batch(
          items.map((item, index) => ({
            sql: "UPDATE testimonials SET order_index = ? WHERE id = ?",
            args: [index, item.id],
          })),
          "write",
        );
        return res.status(200).json({ success: true });
      } catch (e) {
        return res.status(500).json({ message: e.message });
      }

    default:
      return res.status(400).json({ message: "Invalid action" });
  }
}
