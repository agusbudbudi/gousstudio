import { all, one, insert, update, getDb, placeholders } from "../_lib/db.js";
import { isCmsAuthed } from "../_lib/auth.js";
import { buildRevisionEntry } from "../_lib/orders.js";

const STALE_STATUS_MESSAGE = 'Status order sudah berubah (mis. klien baru minta revisi). Muat ulang lalu coba lagi.';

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
        const data = await all('orders', 'SELECT * FROM orders ORDER BY created_at DESC');
        return res.status(200).json({ success: true, data });
      } catch (e) { return res.status(500).json({ message: e.message }); }

    case 'create':
      if (req.method !== 'POST') return res.status(405).json({ message: 'Method not allowed' });
      try {
        const data = await insert('orders', req.body.payload);
        return res.status(200).json({ success: true, data });
      } catch (e) { return res.status(500).json({ message: e.message }); }

    case 'update':
      if (req.method !== 'POST') return res.status(405).json({ message: 'Method not allowed' });
      try {
        const { id, updates, expectedStatus } = req.body;
        // Status transitions are guarded on the status the admin saw, so they can't silently
        // override something the client (or a webhook) did while the CMS view was open
        const [data] = expectedStatus
          ? await update('orders', updates, 'id = ? AND status = ?', [id, expectedStatus])
          : await update('orders', updates, 'id = ?', [id]);
        if (!data) {
          return expectedStatus
            ? res.status(409).json({ message: STALE_STATUS_MESSAGE })
            : res.status(404).json({ message: 'Order not found' });
        }

        // If payment is manually confirmed, mark the associated voucher as used
        if (updates.paid_amount !== undefined && data.referral_id) {
          await update('referral_codes', { is_used: true }, 'id = ?', [data.referral_id]);
        }

        // If an unpaid order reverts to DRAFT or is CANCELLED, release the voucher. A paid order
        // keeps it used: the payment is still held (or awaiting a manual refund).
        if ((updates.status === 'DRAFT' || updates.status === 'CANCELLED') && data.referral_id && !data.paid_at) {
          await update('referral_codes', { is_used: false }, 'id = ?', [data.referral_id]);
        }

        return res.status(200).json({ success: true, data });
      } catch (e) { return res.status(500).json({ message: e.message }); }

    case 'log-revision':
      if (req.method !== 'POST') return res.status(405).json({ message: 'Method not allowed' });
      try {
        // Admin-logged REVIEWED → REVISION. Built from the current row (not the CMS's copy) so a
        // revision the client just submitted isn't overwritten or counted twice.
        const { id, notes, deadline } = req.body || {};
        const order = await one(
          'orders',
          'SELECT id, status, revision_count, revision_notes, review_url, package_details, selected_package FROM orders WHERE id = ?',
          [id],
        );
        if (!order) return res.status(404).json({ message: 'Order not found' });
        if (order.status !== 'REVIEWED') return res.status(409).json({ message: STALE_STATUS_MESSAGE });

        const { round, revisionNotes } = await buildRevisionEntry(order, {
          notes: typeof notes === 'string' ? notes.trim() : '',
          source: 'admin',
        });
        const [data] = await update(
          'orders',
          {
            status: 'REVISION',
            revision_count: round,
            revision_notes: revisionNotes,
            approved_at: null,
            ...(deadline ? { deadline } : {}),
          },
          "id = ? AND status = 'REVIEWED'",
          [order.id],
        );
        if (!data) return res.status(409).json({ message: STALE_STATUS_MESSAGE });
        return res.status(200).json({ success: true, data });
      } catch (e) { return res.status(500).json({ message: e.message }); }

    case 'delete':
      if (req.method !== 'POST') return res.status(405).json({ message: 'Method not allowed' });
      try {
        const orderToDelete = await one('orders', 'SELECT referral_id FROM orders WHERE id = ?', [req.body.id]);
        await getDb().execute({ sql: 'DELETE FROM orders WHERE id = ?', args: [req.body.id] });

        // Automatically release bound voucher when order is wiped
        if (orderToDelete && orderToDelete.referral_id) {
          await update('referral_codes', { is_used: false }, 'id = ?', [orderToDelete.referral_id]);
        }

        return res.status(200).json({ success: true, message: 'Deleted' });
      } catch (e) { return res.status(500).json({ message: e.message }); }

    case 'list-referrals':
      if (req.method !== 'GET') return res.status(405).json({ message: 'Method not allowed' });
      try {
        const rows = await all(
          'referral_codes',
          `SELECT r.*, o.order_number AS _o_order_number, o.full_name AS _o_full_name
           FROM referral_codes r LEFT JOIN orders o ON o.id = r.order_id
           ORDER BY r.created_at DESC`,
        );
        const data = rows.map(({ _o_order_number, _o_full_name, ...ref }) => ({
          ...ref,
          orders: _o_order_number == null && _o_full_name == null ? null : { order_number: _o_order_number, full_name: _o_full_name },
        }));

        const usedReferralIds = data.filter(d => d.is_used).map(d => d.id);
        if (usedReferralIds.length > 0) {
          const usedOrders = await all(
            'orders',
            `SELECT order_number, referral_id FROM orders WHERE referral_id IN (${placeholders(usedReferralIds)})`,
            usedReferralIds,
          );
          data.forEach(ref => {
            if (ref.is_used) {
              const usedBy = usedOrders.find(o => o.referral_id === ref.id);
              if (usedBy) ref.used_on_order = usedBy.order_number;
            }
          });
        }

        return res.status(200).json({ success: true, data });
      } catch (e) { return res.status(500).json({ message: e.message }); }

    default:
      return res.status(400).json({ message: 'Invalid action' });
  }
}
