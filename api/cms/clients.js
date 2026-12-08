import { all, insert, update, getDb } from "../_lib/db.js";
import { isCmsAuthed } from "../_lib/auth.js";

export default async function handler(req, res) {
  const { action } = req.query;

  // Validate Auth
  if (!isCmsAuthed(req)) {
    return res.status(401).json({ message: 'Unauthorized' });
  }

  switch (action) {
    case 'get':
      if (req.method !== 'GET') return res.status(405).json({ message: 'Method not allowed' });
      try {
        const data = await all('clients', 'SELECT * FROM clients ORDER BY created_at DESC');
        return res.status(200).json({ success: true, data });
      } catch (e) { return res.status(500).json({ message: e.message }); }

    case 'create':
      if (req.method !== 'POST') return res.status(405).json({ message: 'Method not allowed' });
      try {
        const data = await insert('clients', req.body.payload);
        return res.status(200).json({ success: true, data });
      } catch (e) { return res.status(500).json({ message: e.message }); }

    case 'update':
      if (req.method !== 'POST') return res.status(405).json({ message: 'Method not allowed' });
      try {
        const { id, updates } = req.body;
        await update('clients', updates, 'id = ?', [id]);

        if (updates.full_name || updates.phone_number) {
          const cascade = {};
          if (updates.full_name) cascade.full_name = updates.full_name;
          if (updates.phone_number !== undefined) cascade.phone_number = updates.phone_number;
          await update('orders', cascade, 'client_id = ?', [id]);
        }
        return res.status(200).json({ success: true });
      } catch (e) { return res.status(500).json({ message: e.message }); }

    case 'delete':
      if (req.method !== 'POST') return res.status(405).json({ message: 'Method not allowed' });
      try {
        await getDb().execute({ sql: 'DELETE FROM clients WHERE id = ?', args: [req.body.id] });
        return res.status(200).json({ success: true });
      } catch (e) { return res.status(500).json({ message: e.message }); }

    default:
      return res.status(400).json({ message: 'Invalid action' });
  }
}
