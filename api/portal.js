import { all, one } from "./_lib/db.js";

export default async function handler(req, res) {
  const { action } = req.query;

  switch (action) {
    case 'get-by-token':
      if (req.method !== 'GET') return res.status(405).json({ message: 'Method not allowed' });
      try {
        const { token } = req.query;
        if (!token) return res.status(400).json({ message: 'Token is required' });

        // 1. Fetch Client
        const client = await one(
          'clients',
          'SELECT id, full_name, company, photo_url, magic_link_token FROM clients WHERE magic_link_token = ?',
          [token],
        );
        if (!client) {
          return res.status(404).json({ message: 'Invalid or expired magic link' });
        }

        // 2. Fetch all Orders for this client
        const orders = await all(
          'orders',
          `SELECT id, order_number, design_category, selected_package,
                  status, price, final_price, created_at,
                  payment_proof_url, deliverables_url, review_url
           FROM orders WHERE client_id = ? ORDER BY created_at DESC`,
          [client.id],
        );

        // 3. Fetch available vouchers for this client
        const vouchers = await all(
          'referral_codes',
          `SELECT id, code, discount_value, discount_type, created_at
           FROM referral_codes WHERE client_id = ? AND is_used = 0 ORDER BY created_at DESC`,
          [client.id],
        );

        return res.status(200).json({
          success: true,
          client: {
            id: client.id,
            full_name: client.full_name,
            company: client.company,
            photo_url: client.photo_url
          },
          orders,
          vouchers
        });
      } catch (e) {
        return res.status(500).json({ message: e.message });
      }

    default:
      return res.status(400).json({ message: 'Invalid action' });
  }
}
