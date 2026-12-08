import { one } from './_lib/db.js';

export default async function handler(req, res) {
  const { action } = req.query;
  const { PAKASIR_API_KEY, VITE_PAKASIR_SLUG } = process.env;

  // Note: simulate-payment is in api/simulate-payment.js (dev-only, excluded via .vercelignore)

  switch (action) {
    case 'create-qris':
      if (req.method !== 'POST') return res.status(405).json({ message: 'Method not allowed' });
      const { order_id } = req.body || {};
      if (!order_id) return res.status(400).json({ message: 'Missing order_id' });

      try {
        const order = await one('orders', 'SELECT price, final_price FROM orders WHERE order_number = ?', [order_id]);
        if (!order) {
          return res.status(404).json({ message: 'Order not found' });
        }

        const amount = order.final_price ?? order.price ?? 0;
        const response = await fetch('https://app.pakasir.com/api/transactioncreate/qris', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ project: VITE_PAKASIR_SLUG, order_id: String(order_id), amount, api_key: PAKASIR_API_KEY })
        });
        const resData = await response.json();
        if (!response.ok || !resData.payment) throw new Error(resData.message || 'Pakasir request failed');
        return res.status(200).json(resData.payment);
      } catch (e) { return res.status(500).json({ message: e.message }); }

    default:
      return res.status(400).json({ message: 'Invalid action' });
  }
}

