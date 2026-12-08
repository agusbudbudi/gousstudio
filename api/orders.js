import crypto from "crypto";
import { handleUpload } from "@vercel/blob/client";
import { one, insert, update } from "./_lib/db.js";
import { buildRevisionEntry } from "./_lib/orders.js";

// Rate limiter
const ipRequests = new Map();
function isRateLimited(ip) {
  const windowMs = 60 * 1000;
  const maxRequests = 5;
  const now = Date.now();
  if (!ipRequests.has(ip)) ipRequests.set(ip, []);
  const requests = ipRequests.get(ip).filter(t => now - t < windowMs);
  requests.push(now);
  ipRequests.set(ip, requests);
  return requests.length > maxRequests;
}

// Public endpoints: never expose admin-only fields to whoever holds the order link.
// Notes on admin-logged revisions are internal summaries, so only the entry itself is kept.
function toPublicOrder(order) {
  const { internal_notes: _internal, ...rest } = order;
  if (Array.isArray(rest.revision_notes)) {
    rest.revision_notes = rest.revision_notes.map((n) => (n.source === 'admin' ? { ...n, notes: '' } : n));
  }
  return rest;
}

const PROOF_PREFIX = 'payment-proofs/';

export default async function handler(req, res) {
  const { action } = req.query;

  switch (action) {
    case 'create': // was save-order.js
      if (req.method !== 'POST') return res.status(405).json({ message: 'Method not allowed' });
      const ip = req.headers['x-forwarded-for'] || req.socket?.remoteAddress || 'unknown';
      if (isRateLimited(ip)) return res.status(429).json({ message: 'Too many requests' });

      try {
        const { orderData } = req.body;
        const now = new Date();
        const dateStr = now.toISOString().slice(2, 10).replace(/-/g, '');
        const orderNumber = `GS-${dateStr}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;

        // An order's design_category is the package's service title
        const priceRow = await one(
          'pricelists',
          `SELECT p.finalprice, s.title AS service_title FROM pricelists p
           LEFT JOIN services s ON s.id = p.service_id WHERE p.servicename = ?`,
          [orderData.selected_package],
        );
        if (!priceRow) return res.status(400).json({ message: 'Package not found' });

        const payload = {
          order_number: orderNumber,
          full_name: orderData.name,
          phone_number: orderData.whatsapp,
          design_category: orderData.design_category || priceRow.service_title || 'Lainnya',
          selected_package: orderData.selected_package,
          brief_detail: orderData.brief,
          deadline: orderData.deadline,
          price: priceRow.finalprice ?? 0,
          final_price: priceRow.finalprice ?? 0,
          source_order: 'web',
          status: 'DRAFT',
          voucher_code: orderData.voucher_code || null
        };

        const data = await insert('orders', payload);
        return res.status(200).json({ message: 'Success', order: data });
      } catch (e) { return res.status(500).json({ message: e.message }); }

    case 'get': // was get-order.js
      if (req.method !== 'GET') return res.status(405).json({ message: 'Method not allowed' });
      try {
        const { orderNumber } = req.query;
        const row = await one('orders', 'SELECT * FROM orders WHERE order_number = ?', [orderNumber]);
        if (!row) return res.status(404).json({ message: 'Not found' });
        const order = toPublicOrder(row);

        let priceData = order.package_details || null;
        if (!priceData && order.selected_package) {
          priceData = await one('pricelists', 'SELECT * FROM pricelists WHERE servicename = ?', [order.selected_package]);
        }

        // Check for existing referral code
        const referral = await one('referral_codes', 'SELECT code FROM referral_codes WHERE order_id = ?', [order.id]);

        return res.status(200).json({
          success: true,
          order,
          priceData,
          referralCode: referral?.code || null
        });
      } catch (e) { return res.status(500).json({ message: e.message }); }

    case 'status': // was transaction-status.js
      if (req.method !== 'GET') return res.status(405).json({ message: 'Method not allowed' });
      try {
        const { order_id } = req.query;
        const order = await one('orders', 'SELECT status, paid_at FROM orders WHERE order_number = ?', [order_id]);
        if (!order) return res.status(404).json({ message: 'Not found' });
        const isPaid = order.status === "IN PROGRESS" || order.status === "SUCCESS" || !!order.paid_at;
        return res.status(200).json({ status: isPaid ? "completed" : "pending", orderStatus: order.status });
      } catch (e) { return res.status(500).json({ message: e.message }); }

    case 'upload-proof':
      // Vercel Blob client-upload handshake for a payment proof (browser uploads straight to Blob).
      // Only issues a token for an order that is still waiting for payment.
      if (req.method !== 'POST') return res.status(405).json({ message: 'Method not allowed' });
      try {
        const jsonResponse = await handleUpload({
          body: req.body,
          request: req,
          onBeforeGenerateToken: async (pathname) => {
            const orderNumber = pathname.slice(PROOF_PREFIX.length).split('/')[0];
            if (!pathname.startsWith(PROOF_PREFIX) || pathname.includes('..') || !orderNumber) {
              throw new Error('Invalid upload path');
            }
            const order = await one('orders', 'SELECT status FROM orders WHERE order_number = ?', [orderNumber]);
            if (!order) throw new Error('Order not found');
            if (order.status !== 'WAITING FOR PAYMENT') {
              throw new Error('Bukti bayar hanya bisa diupload saat order menunggu pembayaran.');
            }
            return {
              allowedContentTypes: ['image/jpeg', 'image/png', 'application/pdf'],
              maximumSizeInBytes: 5 * 1024 * 1024,
              addRandomSuffix: true,
            };
          },
          // The order is updated by the update-proof action once the upload finishes
          onUploadCompleted: async () => {},
        });
        return res.status(200).json(jsonResponse);
      } catch (e) { return res.status(400).json({ message: e.message }); }

    case 'update-proof':
      if (req.method !== 'POST') return res.status(405).json({ message: 'Method not allowed' });
      try {
        const { orderNumber, paymentProofUrl } = req.body;
        if (!orderNumber || !paymentProofUrl) {
          return res.status(400).json({ message: 'Order number and proof URL are required' });
        }
        // Proof can only change while payment is still pending — not after it was confirmed
        const [data] = await update(
          'orders',
          { payment_proof_url: paymentProofUrl },
          'order_number = ? AND status = ?',
          [orderNumber, 'WAITING FOR PAYMENT'],
        );
        if (!data) return res.status(409).json({ message: 'Bukti bayar hanya bisa diupload saat order menunggu pembayaran.' });
        return res.status(200).json({
          success: true,
          order: { order_number: data.order_number, status: data.status, payment_proof_url: data.payment_proof_url },
        });
      } catch (e) { return res.status(500).json({ message: e.message }); }

    case 'request-revision':
      if (req.method !== 'POST') return res.status(405).json({ message: 'Method not allowed' });
      try {
        const ip = req.headers['x-forwarded-for'] || req.socket?.remoteAddress || 'unknown';
        if (isRateLimited(ip)) return res.status(429).json({ message: 'Terlalu banyak permintaan. Coba lagi sebentar.' });

        const { orderNumber } = req.body || {};
        const notes = typeof req.body?.notes === 'string' ? req.body.notes.trim() : '';
        if (!orderNumber) return res.status(400).json({ message: 'Order number is required' });
        if (notes.length < 10) return res.status(400).json({ message: 'Catatan revisi minimal 10 karakter.' });
        if (notes.length > 3000) return res.status(400).json({ message: 'Catatan revisi maksimal 3000 karakter.' });

        const order = await one(
          'orders',
          `SELECT id, status, revision_count, revision_notes, review_url, approved_at, package_details, selected_package
           FROM orders WHERE order_number = ?`,
          [orderNumber],
        );
        if (!order) return res.status(404).json({ message: 'Order not found' });
        if (order.status !== 'REVIEWED') {
          return res.status(400).json({ message: 'Revisi hanya bisa diminta saat draft sedang direview.' });
        }
        if (order.approved_at) {
          return res.status(400).json({ message: 'Draft ini sudah kamu setujui. Hubungi kami jika masih ada perubahan.' });
        }

        const { round, revisionNotes } = await buildRevisionEntry(order, { notes, source: 'client' });

        // Guard on status so a double submit (or an admin action meanwhile) can't count the same revision twice
        const [data] = await update(
          'orders',
          { status: 'REVISION', revision_count: round, revision_notes: revisionNotes },
          "id = ? AND status = 'REVIEWED' AND approved_at IS NULL",
          [order.id],
        );
        if (!data) return res.status(409).json({ message: 'Permintaan revisi sudah terkirim.' });

        return res.status(200).json({ success: true, order: toPublicOrder(data) });
      } catch (e) { return res.status(500).json({ message: e.message }); }

    case 'approve-draft':
      if (req.method !== 'POST') return res.status(405).json({ message: 'Method not allowed' });
      try {
        const ip = req.headers['x-forwarded-for'] || req.socket?.remoteAddress || 'unknown';
        if (isRateLimited(ip)) return res.status(429).json({ message: 'Terlalu banyak permintaan. Coba lagi sebentar.' });

        const { orderNumber } = req.body || {};
        if (!orderNumber) return res.status(400).json({ message: 'Order number is required' });

        // Marks the current draft as approved; the admin still completes the order (DONE + final files)
        const [data] = await update(
          'orders',
          { approved_at: new Date().toISOString() },
          "order_number = ? AND status = 'REVIEWED' AND approved_at IS NULL",
          [orderNumber],
        );
        if (!data) return res.status(409).json({ message: 'Draft hanya bisa disetujui saat sedang direview.' });

        return res.status(200).json({ success: true, order: toPublicOrder(data) });
      } catch (e) { return res.status(500).json({ message: e.message }); }

    case 'submit-feedback':
      if (req.method !== 'POST') return res.status(405).json({ message: 'Method not allowed' });
      try {
        const { orderNumber, rating, testimony } = req.body;
        if (!orderNumber || !rating || !testimony) {
          return res.status(400).json({ message: 'Missing required fields' });
        }

        // 1. Get order and client details
        const order = await one('orders', 'SELECT * FROM orders WHERE order_number = ?', [orderNumber]);
        if (!order) return res.status(404).json({ message: 'Order not found' });
        if (order.status !== 'DONE') return res.status(400).json({ message: 'Feedback only allowed for completed orders' });

        // 1.5. Prevent Double Claim
        const existingRef = await one('referral_codes', 'SELECT code FROM referral_codes WHERE order_id = ?', [order.id]);
        if (existingRef) {
          return res.status(200).json({
            success: true,
            message: 'Feedback already submitted',
            referralCode: existingRef.code
          });
        }

        // 2. Save Testimonial
        await insert('testimonials', {
          name: order.full_name,
          title: `Klien ${order.selected_package}`,
          rating: rating,
          testimony: testimony,
          is_show: false, // Pending review
          order_index: 0
        });

        // 3. Generate Referral Code: REFNAME1234
        const namePart = order.full_name.split(' ')[0].toUpperCase().replace(/[^A-Z0-9]/g, '');
        const randomPart = crypto.randomBytes(2).toString('hex').toUpperCase();
        const referralCode = `REF${namePart}${randomPart}`;

        // 4. Save Referral Code
        await insert('referral_codes', {
          code: referralCode,
          order_id: order.id,
          client_id: order.client_id,
          discount_value: 5,
          discount_type: 'percentage'
        });

        return res.status(200).json({
          success: true,
          message: 'Feedback submitted successfully',
          referralCode: referralCode
        });
      } catch (e) { return res.status(500).json({ message: e.message }); }

    case 'validate-voucher':
      if (req.method !== 'GET') return res.status(405).json({ message: 'Method not allowed' });
      try {
        const { code } = req.query;
        if (!code) return res.status(400).json({ message: 'Code is required' });

        const voucher = await one(
          'referral_codes',
          `SELECT r.*, o.full_name AS issuer_name FROM referral_codes r
           LEFT JOIN orders o ON o.id = r.order_id WHERE r.code = ?`,
          [code.toUpperCase()],
        );
        if (!voucher) return res.status(404).json({ message: 'Voucher tidak ditemukan' });
        if (voucher.is_used) return res.status(400).json({ message: 'Voucher sudah pernah digunakan' });

        return res.status(200).json({ success: true, voucher });
      } catch (e) { return res.status(500).json({ message: e.message }); }

    case 'apply-voucher':
      if (req.method !== 'POST') return res.status(405).json({ message: 'Method not allowed' });
      try {
        const { orderNumber, voucherCode } = req.body;
        if (!orderNumber || !voucherCode) return res.status(400).json({ message: 'Missing fields' });

        // 1. Validate voucher AGAIN (security)
        const voucher = await one('referral_codes', 'SELECT * FROM referral_codes WHERE code = ?', [voucherCode.toUpperCase()]);
        if (!voucher) return res.status(404).json({ message: 'Voucher tidak valid' });
        if (voucher.is_used) return res.status(400).json({ message: 'Voucher sudah digunakan' });

        // 2. Update Order
        await update(
          'orders',
          {
            discount_value: voucher.discount_value,
            discount_type: voucher.discount_type,
            referral_id: voucher.id,
            voucher_code: voucherCode.toUpperCase()
          },
          'order_number = ?',
          [orderNumber],
        );

        // 3. Mark Voucher as used
        await update('referral_codes', { is_used: true }, 'id = ?', [voucher.id]);

        return res.status(200).json({ success: true, message: 'Voucher berhasil diterapkan' });
      } catch (e) { return res.status(500).json({ message: e.message }); }

    default:
      return res.status(400).json({ message: 'Invalid action' });
  }
}
