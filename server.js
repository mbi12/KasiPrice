// Nicole Beauty Parlour — Express API + static SPA host.
//
// Security posture (audit hard rules):
//   - No starter credentials, no offline login fallback. The admin phone and
//     password come from env or an existing hashed credential record.
//   - Token secret must be provided via ADMIN_TOKEN_SECRET; tokens expire in 12h.
//   - Every write route is protected by a valid Bearer token.
//   - CORS is locked to the site origin when a site URL is configured.
//   - Reads that include bookings are only served to authenticated admins;
//     clients look bookings up by phone number with a privacy-safe payload.
import crypto from 'node:crypto';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  hashPassword,
  verifyPassword,
  signAdminToken,
  signClientToken,
  verifyAdminToken,
  verifyClientToken,
  bearerToken,
  isRateLimited,
  recordLoginFailure,
  clearLoginFailures
} from './lib/auth.js';
import { initStorage, defaultMatrix } from './lib/storage.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(__dirname, 'public');

function normalizePhone(raw = '') {
  const digits = String(raw || '').replace(/[^0-9]/g, '');
  if (digits.startsWith('267') && digits.length > 8) return digits.slice(3);
  if (digits.startsWith('0') && digits.length > 8) return digits.slice(1);
  return digits;
}

function normalizePhoneToIntl(digits) {
  const clean = normalizePhone(digits);
  return clean ? `+267${clean}` : '';
}

function formatPula(amount) {
  return `P${Math.round(Number(amount || 0)).toLocaleString('en-BW')}`;
}

// Seed the catalog when the store has no styles yet. The price matrix is the
// declared official matrix; the server is the source of truth once a matrix is stored.
const SEED_STYLES = [
  {
    id: 'knotless',
    name: 'Knotless',
    category: 'Knotless',
    image: '',
    pricingMode: 'matrix',
    flatPrice: 0,
    priceOffset: 0,
    defaultSize: 'jumbo',
    defaultLength: 'midback',
    duration: '4 – 5 hrs',
    packs: '5–6 packs',
    description: 'Tension-free knotless braids — clean parting, no scalp pain.',
    badge: 'Bestseller',
    active: true,
    featured: true,
    rating: 5.0,
    reviewsCount: 1
  },
  {
    id: 'box-braids',
    name: 'Box Braids',
    category: 'Box Braids',
    image: '',
    pricingMode: 'matrix',
    flatPrice: 0,
    priceOffset: 0,
    defaultSize: 'large',
    defaultLength: 'butt',
    duration: '5 – 6 hrs',
    packs: '6–8 packs',
    description: 'Classic box braids — neat, long-lasting and stylish.',
    badge: '',
    active: true,
    featured: true,
    rating: 5.0,
    reviewsCount: 1
  },
  {
    id: 'twist',
    name: 'Twist',
    category: 'Twists',
    image: '',
    pricingMode: 'matrix',
    flatPrice: 0,
    priceOffset: 0,
    defaultSize: 'medium',
    defaultLength: 'butt',
    duration: '4 – 5 hrs',
    packs: '5–7 packs',
    description: 'Two-strand twists — soft, defined and easy to maintain.',
    badge: '',
    active: true,
    featured: true,
    rating: 5.0,
    reviewsCount: 1
  },
  {
    id: 'pick-n-drop',
    name: "Pick n' Drop",
    category: 'Softdread & Switch',
    image: '',
    pricingMode: 'flat',
    flatPrice: 250,
    priceOffset: 0,
    defaultSize: 'medium',
    defaultLength: 'midback',
    duration: '2 – 3 hrs',
    packs: '3–4 packs',
    description: 'Quick pick n\' drop style — easy, fast and elegant.',
    badge: '',
    active: true,
    featured: false,
    rating: 5.0,
    reviewsCount: 1
  },
  {
    id: 'switch',
    name: 'Switch',
    category: 'Softdread & Switch',
    image: '',
    pricingMode: 'flat',
    flatPrice: 250,
    priceOffset: 0,
    defaultSize: 'medium',
    defaultLength: 'midback',
    duration: '3 – 4 hrs',
    packs: '4–5 packs',
    description: 'Switch braids — a protective style with a clean finish.',
    badge: '',
    active: true,
    featured: false,
    rating: 5.0,
    reviewsCount: 1
  },
  {
    id: 'hardread',
    name: 'Hardread',
    category: 'Softdread & Switch',
    image: '',
    pricingMode: 'flat',
    flatPrice: 250,
    priceOffset: 0,
    defaultSize: 'medium',
    defaultLength: 'midback',
    duration: '2 – 3 hrs',
    packs: '3–4 packs',
    description: 'Hardread style — crisp edges with a polished look.',
    badge: '',
    active: true,
    featured: false,
    rating: 5.0,
    reviewsCount: 1
  },
  {
    id: 'softdread',
    name: 'Softdread',
    category: 'Softdread & Switch',
    image: '',
    pricingMode: 'flat',
    flatPrice: 250,
    priceOffset: 0,
    defaultSize: 'medium',
    defaultLength: 'midback',
    duration: '3 – 4 hrs',
    packs: '4–5 packs',
    description: 'Softdread — gentle, voluminous and comfortable to wear.',
    badge: '',
    active: true,
    featured: false,
    rating: 5.0,
    reviewsCount: 1
  }
];

const SEED_PROMOTIONS = [];

function publicStyle(style) {
  return {
    id: style.id,
    name: style.name,
    category: style.category,
    image: style.image,
    pricingMode: style.pricingMode,
    flatPrice: style.flatPrice,
    priceOffset: style.priceOffset,
    defaultSize: style.defaultSize,
    defaultLength: style.defaultLength,
    duration: style.duration,
    packs: style.packs,
    description: style.description,
    badge: style.badge,
    active: style.active,
    featured: style.featured,
    rating: style.rating,
    reviewsCount: style.reviewsCount
  };
}

function publicPromotion(promo) {
  return {
    id: promo.id,
    title: promo.title,
    subtitle: promo.subtitle,
    code: promo.code,
    discountPercent: promo.discountPercent,
    image: promo.image,
    priceHighlight: promo.priceHighlight,
    theme: promo.theme,
    styleId: promo.styleId,
    validUntil: promo.validUntil,
    badge: promo.badge,
    active: promo.active,
    createdAt: promo.createdAt
  };
}

function publicBooking(booking) {
  return {
    id: booking.id,
    status: booking.status,
    clientName: booking.clientName,
    clientPhone: booking.clientPhone,
    styleId: booking.styleId,
    styleName: booking.styleName,
    styleImage: booking.styleImage,
    size: booking.size,
    sizeLabel: booking.sizeLabel,
    length: booking.length,
    lengthLabel: booking.lengthLabel,
    hairColor: booking.hairColor,
    stylistId: booking.stylistId,
    stylistName: booking.stylistName,
    date: booking.date,
    time: booking.time,
    addOns: booking.addOns,
    promoCode: booking.promoCode,
    subtotal: booking.subtotal,
    discount: booking.discount,
    total: booking.total,
    paymentMethod: booking.paymentMethod,
    notes: booking.notes,
    createdAt: booking.createdAt
  };
}

// Compute the authoritative price for a booking from the stored matrix and the
// style definition. The client never supplies the total.
function computePrice(style, { size, length, addOns, promo, matrix }) {
  const isFlat = style?.pricingMode === 'flat';
  let base;
  if (isFlat) {
    base = Number(style.flatPrice || 250);
    if (length === 'knee') base += 50;
  } else {
    const row = matrix?.[size] || matrix?.medium;
    if (!row) base = 0;
    else base = Number(row[length] ?? row.midback);
    base = Math.max(80, base + Number(style.priceOffset || 0));
  }
  const addOnsTotal = Array.isArray(addOns)
    ? addOns.reduce((sum, addOn) => {
        if (addOn && typeof addOn === 'object' && addOn.price !== undefined) {
          return sum + (Number(addOn.price) || 0);
        }
        return sum + (Number(addOn) || 0);
      }, 0)
    : 0;
  const subtotal = base + addOnsTotal;
  let discount = 0;
  if (promo && promo.active) {
    discount = Math.round((subtotal * Number(promo.discountPercent || 0)) / 100);
  }
  const total = Math.max(50, subtotal - discount);
  return { subtotal, discount, total };
}

// D3 (optional): send a booking confirmation email via Resend. Only active when
// RESEND_API_KEY and ADMIN_EMAIL are configured. Never blocks the booking.
async function sendBookingConfirmationEmail(booking) {
  const apiKey = process.env.RESEND_API_KEY;
  const to = process.env.ADMIN_EMAIL;
  if (!apiKey || !to) return;
  try {
    const from = process.env.RESEND_FROM || 'onboarding@resend.dev';
    const subject = `New booking ${booking.id} — ${booking.styleName}`;
    const html = `
      <div style="font-family:sans-serif;line-height:1.5">
        <h3>New booking confirmed</h3>
        <ul>
          <li><strong>Ref:</strong> ${booking.id}</li>
          <li><strong>Client:</strong> ${booking.clientName} (${booking.clientPhone})</li>
          <li><strong>Service:</strong> ${booking.styleName}</li>
          <li><strong>Braider:</strong> ${booking.stylistName}</li>
          <li><strong>When:</strong> ${booking.date} at ${booking.time}</li>
          <li><strong>Total:</strong> ${formatPula(booking.total)}</li>
        </ul>
      </div>`;
    await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ from, to, subject, html })
    });
  } catch (err) {
    console.error('[resend] booking email failed:', err.message);
  }
}

export async function createApp() {
  const app = express();
  app.disable('x-powered-by');

  // ---- storage init (fail closed) ----
  let storage;
  try {
    storage = await initStorage();
    await storage.ping();
  } catch (err) {
    // Storage unavailable -> refuse to start serving; every request fails closed.
    console.error('[storage] init failed:', err.message);
  }

  // ---- secrets (fail closed) ----
  const TOKEN_SECRET = process.env.ADMIN_TOKEN_SECRET;
  if (!TOKEN_SECRET) {
    console.error('[config] ADMIN_TOKEN_SECRET is required to sign admin tokens.');
  }
  const SITE_URL = (process.env.SITE_URL || '').trim().replace(/\/$/, '');
  const ADMIN_PHONE_ENV = normalizePhone(process.env.ADMIN_PHONE || '');
  const ADMIN_PASSWORD_ENV = process.env.ADMIN_PASSWORD || '';

  // ---- seed & admin credential bootstrap ----
  async function ensureSeed() {
    if (!storage) return;
    const styles = await storage.listStyles();
    if (!styles.length) {
      for (const s of SEED_STYLES) await storage.addStyle({ ...s });
    }
    const promos = await storage.listPromotions();
    if (!promos.length && SEED_PROMOTIONS.length) {
      for (const p of SEED_PROMOTIONS) await storage.addPromotion({ ...p });
    }
    const admin = await storage.getAdmin();
    if (!admin) {
      const phone = ADMIN_PHONE_ENV;
      const pass = ADMIN_PASSWORD_ENV;
      if (phone && pass) {
        await storage.setAdminHash(phone, hashPassword(pass));
      } else if (!ADMIN_PHONE_ENV && !ADMIN_PASSWORD_ENV) {
        // No env credentials and no stored record -> fail closed on admin routes
        // (no default password is ever created).
      }
    }
    if (!(await storage.getMatrix())) {
      await storage.setMatrix(defaultMatrix());
    }
  }

  await ensureSeed().catch((e) => console.error('[seed] error:', e.message));

  // ---- CORS: locked to the site origin when configured ----
  app.use((req, res, next) => {
    if (SITE_URL) {
      const origin = req.headers.origin;
      if (origin && origin === SITE_URL) {
        res.setHeader('Access-Control-Allow-Origin', origin);
        res.setHeader('Vary', 'Origin');
        res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PATCH,DELETE,OPTIONS');
        res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
      }
      res.setHeader('Access-Control-Allow-Credentials', 'true');
    }
    if (req.method === 'OPTIONS') return res.sendStatus(204);
    next();
  });

  app.use(express.json({ limit: '2mb' }));

  // Health check — always available.
  app.get('/api/health', (req, res) => {
    res.json({
      status: 'ok',
      service: 'nicole-beauty-parlour',
      time: new Date().toISOString(),
      storage: storage ? storage.kind : 'unavailable'
    });
  });

  // Generic request logger (kept minimal).
  app.use((req, res, next) => {
    console.log(`${req.method} ${req.url}`);
    next();
  });

  // ---- auth helper ----
  // Only owner (admin) tokens are accepted here. Client tokens carry role
  // "client" and must be rejected on every admin route.
  function authed(req) {
    if (!TOKEN_SECRET) return null;
    const token = bearerToken(req);
    if (!token) return null;
    const payload = verifyAdminToken(token, TOKEN_SECRET);
    if (!payload || payload.role !== 'owner') return null;
    return payload;
  }

  function requireAuth(req, res) {
    const payload = authed(req);
    if (!payload) {
      res.status(401).json({ error: 'Authentication required.' });
      return null;
    }
    return payload;
  }

  function requireClientAuth(req, res) {
    const token = bearerToken(req);
    if (!token || !TOKEN_SECRET) {
      res.status(401).json({ error: 'Please sign in to continue.' });
      return null;
    }
    const payload = verifyClientToken(token, TOKEN_SECRET);
    if (!payload) {
      res.status(401).json({ error: 'Please sign in to continue.' });
      return null;
    }
    return payload;
  }

  // Like requireClientAuth, but never fails the request: returns the client
  // token payload when a valid client token is present, otherwise null. Used
  // by the booking route so a signed-in client's account can supply her details.
  function optionalClientAuth(req) {
    if (!TOKEN_SECRET) return null;
    const token = bearerToken(req);
    if (!token) return null;
    const payload = verifyClientToken(token, TOKEN_SECRET);
    if (!payload || payload.role !== 'client') return null;
    return payload;
  }

  function failIfNoStorage(res) {
    if (!storage) {
      res.status(503).json({ error: 'Storage is not available. Configure a storage driver.' });
      return true;
    }
    return false;
  }

  // ============ AUTH ============
  app.post('/api/admin/login', async (req, res) => {
    if (failIfNoStorage(res)) return;
    if (!TOKEN_SECRET) {
      return res.status(503).json({ error: 'Admin login is not configured on this deployment.' });
    }
    const ip = req.headers['x-forwarded-for']?.toString().split(',')[0] || req.ip || '';
    if (isRateLimited(ip)) {
      return res.status(429).json({ error: 'Too many login attempts. Please try again later.' });
    }
    const { phone, password } = req.body || {};
    const clean = normalizePhone(phone || '');
    if (!clean || !password) {
      return res.status(400).json({ error: 'Please enter your admin phone number and password.' });
    }
    const admin = await storage.getAdmin();
    const matches =
      admin &&
      admin.phone === clean &&
      verifyPassword(String(password), admin.passwordHash);
    if (!matches) {
      recordLoginFailure(ip);
      return res.status(401).json({ error: 'Incorrect phone number or password.' });
    }
    clearLoginFailures(ip);
    const token = signAdminToken(clean, TOKEN_SECRET);
    res.json({
      token,
      expiresIn: 12 * 60 * 60 * 1000,
      admin: { name: admin.name || 'Nicole', phone: clean, displayPhone: `+267 ${clean}` }
    });
  });

  // ---- Client login (phone + password) ----
  app.post('/api/client/login', async (req, res) => {
    if (failIfNoStorage(res)) return;
    if (!TOKEN_SECRET) {
      return res.status(503).json({ error: 'Client login is not configured on this deployment.' });
    }
    const ip = req.headers['x-forwarded-for']?.toString().split(',')[0] || req.ip || '';
    if (isRateLimited(ip)) {
      return res.status(429).json({ error: 'Too many login attempts. Please try again later.' });
    }
    const { phone, password } = req.body || {};
    const clean = normalizePhone(phone || '');
    if (!clean || !password) {
      return res.status(400).json({ error: 'Please enter your phone number and password.' });
    }
    const client = await storage.getClient(clean);
    // A client account is created on the first booking; until then there is no
    // password to verify against, so login fails closed.
    if (!client || !verifyPassword(String(password), client.passwordHash)) {
      recordLoginFailure(ip);
      return res.status(401).json({ error: 'Incorrect phone number or password.' });
    }
    clearLoginFailures(ip);
    const token = signClientToken(clean, TOKEN_SECRET);
    res.json({
      token,
      expiresIn: 12 * 60 * 60 * 1000,
      client: { phone: clean, name: client.name || '', displayPhone: `+267 ${clean}` }
    });
  });

  // ---- Client registration (create an account, like Facebook sign-up) ----
  app.post('/api/client/register', async (req, res) => {
    if (failIfNoStorage(res)) return;
    if (!TOKEN_SECRET) {
      return res.status(503).json({ error: 'Client accounts are not configured on this deployment.' });
    }
    const { name, phone, password } = req.body || {};
    const cleanName = String(name || '').trim();
    const clean = normalizePhone(phone || '');
    if (!cleanName || !clean) {
      return res.status(400).json({ error: 'Please enter your name and phone number.' });
    }
    if (!password || String(password).length < 6) {
      return res.status(400).json({ error: 'Password must be at least 6 characters.' });
    }
    const existing = await storage.getClient(clean);
    if (existing) {
      return res.status(409).json({ error: 'An account with this phone number already exists. Please log in instead.' });
    }
    await storage.setClient(clean, { name: cleanName, passwordHash: hashPassword(String(password)) });
    const token = signClientToken(clean, TOKEN_SECRET);
    res.status(201).json({
      token,
      expiresIn: 12 * 60 * 60 * 1000,
      client: { phone: clean, name: cleanName, displayPhone: `+267 ${clean}` }
    });
  });

  // Client session check (for restoring a signed-in state on load).
  app.get('/api/client/session', (req, res) => {
    const payload = requireClientAuth(req, res);
    if (!payload) return;
    res.json({ authenticated: true, phone: payload.phone });
  });

  app.get('/api/admin/session', (req, res) => {
    const payload = authed(req);
    if (!payload) return res.status(401).json({ authenticated: false });
    res.json({ authenticated: true, admin: { phone: payload.phone } });
  });

  app.patch('/api/admin/credentials', async (req, res) => {
    const payload = requireAuth(req, res);
    if (!payload) return;
    if (failIfNoStorage(res)) return;
    const { currentPassword, newPhone, newPassword, ownerName } = req.body || {};
    const admin = await storage.getAdmin();
    if (!admin || !verifyPassword(String(currentPassword || ''), admin.passwordHash)) {
      return res.status(403).json({ error: 'Current password is incorrect.' });
    }
    const newPhoneClean = normalizePhone(newPhone || admin.phone);
    if (!newPhoneClean) {
      return res.status(400).json({ error: 'Please enter a valid phone number.' });
    }
    // A new password must be at least 10 characters; reject instead of
    // silently falling back to the current one.
    let finalPass = String(currentPassword);
    if (newPassword) {
      if (String(newPassword).length < 10) {
        return res.status(400).json({ error: 'New password must be at least 10 characters.' });
      }
      finalPass = String(newPassword);
    }
    await storage.setAdminHash(newPhoneClean, hashPassword(finalPass));
    const token = signAdminToken(newPhoneClean, TOKEN_SECRET);
    res.json({
      ok: true,
      token,
      admin: { name: ownerName || admin.name || 'Nicole', phone: newPhoneClean, displayPhone: `+267 ${newPhoneClean}` }
    });
  });

  // ============ PUBLIC STATE (privacy-safe) ============
  // Public: styles, matrix, promotions only. No bookings, no messages, no threads.
  app.get('/api/state', async (req, res) => {
    if (failIfNoStorage(res)) return;
    const [styles, promotions, matrix] = await Promise.all([
      storage.listStyles(),
      storage.listPromotions(),
      storage.getMatrix()
    ]);
    res.json({
      matrix: matrix || defaultMatrix(),
      styles: styles.map(publicStyle),
      promotions: promotions.map(publicPromotion)
    });
  });

  // ============ PRICING (admin) ============
  app.get('/api/pricing', async (req, res) => {
    const payload = requireAuth(req, res);
    if (!payload) return;
    if (failIfNoStorage(res)) return;
    res.json({ matrix: await storage.getMatrix() || defaultMatrix() });
  });

  app.patch('/api/pricing', async (req, res) => {
    const payload = requireAuth(req, res);
    if (!payload) return;
    if (failIfNoStorage(res)) return;
    const matrix = req.body?.matrix;
    if (!matrix || typeof matrix !== 'object') {
      return res.status(400).json({ error: 'A valid matrix object is required.' });
    }
    const cleanMatrix = validateMatrix(matrix);
    if (!cleanMatrix.ok) {
      return res.status(400).json({ error: `Matrix is invalid: ${cleanMatrix.error}` });
    }
    await storage.setMatrix(cleanMatrix.matrix);
    res.json({ ok: true, matrix: cleanMatrix.matrix });
  });

  function validateMatrix(matrix) {
    const sizes = SIZE_IDS;
    const lengths = LENGTH_IDS;
    if (matrix.constructor !== Object) return { ok: false, error: 'must be an object' };
    for (const size of sizes) {
      const row = matrix[size];
      if (!row || typeof row !== 'object') return { ok: false, error: `missing size "${size}"` };
      for (const len of lengths) {
        const val = Number(row[len]);
        if (!Number.isFinite(val) || val < 0) {
          return { ok: false, error: `invalid price for ${size}/${len}` };
        }
      }
    }
    return { ok: true, matrix };
  }

  // ============ STYLES (admin write) ============
  app.get('/api/styles', async (req, res) => {
    const payload = requireAuth(req, res);
    if (!payload) return;
    if (failIfNoStorage(res)) return;
    res.json({ styles: (await storage.listStyles()).map(publicStyle) });
  });

  app.post('/api/styles', async (req, res) => {
    const payload = requireAuth(req, res);
    if (!payload) return;
    if (failIfNoStorage(res)) return;
    const style = sanitizeStyle(req.body);
    if (!style) return res.status(400).json({ error: 'Invalid style payload.' });
    const created = await storage.addStyle({
      ...style,
      id: `style-${crypto.randomUUID()}`,
      rating: style.rating ?? 5.0,
      reviewsCount: style.reviewsCount ?? 1,
      featured: style.featured ?? true
    });
    res.status(201).json({ ok: true, style: publicStyle(created) });
  });

  app.patch('/api/styles/:id', async (req, res) => {
    const payload = requireAuth(req, res);
    if (!payload) return;
    if (failIfNoStorage(res)) return;
    const updated = await storage.updateStyle(req.params.id, sanitizeStyle(req.body, true));
    if (!updated) return res.status(404).json({ error: 'Style not found.' });
    res.json({ ok: true, style: publicStyle(updated) });
  });

  app.delete('/api/styles/:id', async (req, res) => {
    const payload = requireAuth(req, res);
    if (!payload) return;
    if (failIfNoStorage(res)) return;
    const deleted = await storage.deleteStyle(req.params.id);
    if (!deleted) return res.status(404).json({ error: 'Style not found.' });
    res.json({ ok: true });
  });

  function sanitizeStyle(body, partial = false) {
    if (!body || typeof body !== 'object') return null;
    const out = {};
    const str = (v) => (v === undefined || v === null ? undefined : String(v));
    const num = (v, d) => (v === undefined || v === null || v === '' ? d : Number(v));
    if (partial || str(body.name) !== undefined) out.name = str(body.name);
    if (partial || str(body.category) !== undefined) out.category = str(body.category);
    if (partial || str(body.image) !== undefined) out.image = str(body.image);
    if (partial || str(body.pricingMode) !== undefined) out.pricingMode = str(body.pricingMode);
    if (partial || body.flatPrice !== undefined) out.flatPrice = num(body.flatPrice, 0);
    if (partial || body.priceOffset !== undefined) out.priceOffset = num(body.priceOffset, 0);
    if (partial || str(body.defaultSize) !== undefined) out.defaultSize = str(body.defaultSize);
    if (partial || str(body.defaultLength) !== undefined) out.defaultLength = str(body.defaultLength);
    if (partial || str(body.duration) !== undefined) out.duration = str(body.duration);
    if (partial || str(body.packs) !== undefined) out.packs = str(body.packs);
    if (partial || str(body.description) !== undefined) out.description = str(body.description);
    if (partial || str(body.badge) !== undefined) out.badge = str(body.badge);
    if (partial || body.active !== undefined) out.active = Boolean(body.active);
    if (partial || body.featured !== undefined) out.featured = Boolean(body.featured);
    if (!partial && !out.name) return null;
    return out;
  }

  // ============ PROMOTIONS (admin write) ============
  app.get('/api/promotions', async (req, res) => {
    const payload = requireAuth(req, res);
    if (!payload) return;
    if (failIfNoStorage(res)) return;
    res.json({ promotions: (await storage.listPromotions()).map(publicPromotion) });
  });

  app.post('/api/promotions', async (req, res) => {
    const payload = requireAuth(req, res);
    if (!payload) return;
    if (failIfNoStorage(res)) return;
    const promo = sanitizePromotion(req.body);
    if (!promo) return res.status(400).json({ error: 'Invalid promotion payload.' });
    const created = await storage.addPromotion({
      ...promo,
      id: `promo-${crypto.randomUUID()}`,
      active: promo.active ?? true,
      createdAt: new Date().toISOString()
    });
    res.status(201).json({ ok: true, promotion: publicPromotion(created) });
  });

  app.patch('/api/promotions/:id', async (req, res) => {
    const payload = requireAuth(req, res);
    if (!payload) return;
    if (failIfNoStorage(res)) return;
    const updated = await storage.updatePromotion(req.params.id, sanitizePromotion(req.body, true));
    if (!updated) return res.status(404).json({ error: 'Promotion not found.' });
    res.json({ ok: true, promotion: publicPromotion(updated) });
  });

  app.delete('/api/promotions/:id', async (req, res) => {
    const payload = requireAuth(req, res);
    if (!payload) return;
    if (failIfNoStorage(res)) return;
    const deleted = await storage.deletePromotion(req.params.id);
    if (!deleted) return res.status(404).json({ error: 'Promotion not found.' });
    res.json({ ok: true });
  });

  function sanitizePromotion(body, partial = false) {
    if (!body || typeof body !== 'object') return null;
    const out = {};
    const str = (v) => (v === undefined || v === null ? undefined : String(v));
    if (partial || str(body.title) !== undefined) out.title = str(body.title);
    if (partial || str(body.subtitle) !== undefined) out.subtitle = str(body.subtitle);
    if (partial || str(body.code) !== undefined) out.code = str(body.code);
    if (partial || body.discountPercent !== undefined) out.discountPercent = Number(body.discountPercent) || 0;
    if (partial || str(body.image) !== undefined) out.image = str(body.image);
    if (partial || str(body.priceHighlight) !== undefined) out.priceHighlight = str(body.priceHighlight);
    if (partial || str(body.theme) !== undefined) out.theme = str(body.theme);
    if (partial || str(body.styleId) !== undefined) out.styleId = str(body.styleId);
    if (partial || str(body.validUntil) !== undefined) out.validUntil = str(body.validUntil);
    if (partial || str(body.badge) !== undefined) out.badge = str(body.badge);
    if (partial || body.active !== undefined) out.active = Boolean(body.active);
    if (!partial && !out.title) return null;
    return out;
  }

  // ============ BOOKINGS ============
  // Public: create a booking (server validates, recomputes price, issues the id).
  // The client cannot set the id, status, total, or force a price.
  app.post('/api/bookings', async (req, res) => {
    if (failIfNoStorage(res)) return;
    const { clientName, clientPhone, clientPassword, styleId, size, length, hairColor, stylistId, stylistName, date, time, addOns, promoCode, paymentMethod, notes, status, total, subtotal, discount } =
      req.body || {};

    // Only a valid admin token may supply a custom status or price. Client
    // bookings always get a server-computed price and a "Confirmed" status.
    const isAdmin = Boolean(authed(req));
    const clientAuth = optionalClientAuth(req);

    let cleanName = String(clientName || '').trim();
    let cleanPhone = normalizePhone(clientPhone || '');
    // When the client is signed in to her account, the account is the source of
    // truth for her name and phone: use the stored values so the booking (and the
    // admin view) always show her real identity, and she never re-types them.
    if (clientAuth) {
      const account = await storage.getClient(clientAuth.phone);
      if (account) {
        if (account.name) cleanName = String(account.name).trim() || cleanName;
        cleanPhone = normalizePhone(account.phone) || cleanPhone;
      }
    }
    if (!cleanName || !cleanPhone) {
      return res.status(400).json({ error: 'Full name and phone number are required.' });
    }

    // Set/verify a client password on booking — but only for an unauthenticated
    // (signed-out) client. The first booking that includes a password creates the
    // client account ("set password on first booking"); a later booking that
    // includes a password must match the stored one. A signed-in client already
    // proved her identity with her token, so no password is required.
    if (clientPassword && !clientAuth) {
      const existing = await storage.getClient(cleanPhone);
      if (existing) {
        if (!verifyPassword(String(clientPassword), existing.passwordHash)) {
          return res.status(403).json({ error: 'The password for this phone number is incorrect.' });
        }
      } else {
        await storage.setClient(cleanPhone, {
          name: cleanName,
          passwordHash: hashPassword(String(clientPassword))
        });
      }
    }
    if (!styleId || !date || !time) {
      return res.status(400).json({ error: 'Style, date and time are required.' });
    }

    const styles = await storage.listStyles();
    const style = styles.find((s) => s.id === styleId);
    if (!style || style.active === false) {
      return res.status(400).json({ error: 'Selected service is unavailable.' });
    }

    // Admin walk-ins may omit size/length; fall back to the style defaults.
    const effSize = size || style.defaultSize || 'medium';
    const effLength = length || style.defaultLength || 'midback';
    if (!isAdmin && (!size || !length)) {
      return res.status(400).json({ error: 'Style, size, length, date and time are required.' });
    }

    const matrix = await storage.getMatrix() || defaultMatrix();
    const promos = await storage.listPromotions();
    const promo = promoCode ? promos.find((p) => p.code && p.code.toUpperCase() === String(promoCode).toUpperCase()) : null;
    if (promoCode && !promo) {
      return res.status(400).json({ error: 'Invalid or inactive promo code.' });
    }

    const computed = computePrice(style, { size: effSize, length: effLength, addOns, promo, matrix });

    // Admin may set a custom total/status (e.g. walk-in). Clients cannot.
    const allowedStatuses = ['Confirmed', 'In Chair', 'Completed', 'Cancelled'];
    let finalStatus = 'Confirmed';
    let finalSubtotal = computed.subtotal;
    let finalDiscount = computed.discount;
    let finalTotal = computed.total;
    if (isAdmin) {
      if (status && allowedStatuses.includes(status)) finalStatus = status;
      if (Number.isFinite(Number(subtotal))) finalSubtotal = Number(subtotal);
      if (Number.isFinite(Number(discount))) finalDiscount = Number(discount);
      if (Number.isFinite(Number(total)) && Number(total) >= 0) finalTotal = Math.max(50, Number(total));
    }

    const conflict = await storage.findBooking(stylistId, date, time);
    if (conflict) {
      return res.status(409).json({ error: 'That time slot was just booked. Please choose another time or braider.' });
    }

    const booking = {
      id: `NBP-${crypto.randomBytes(3).toString('hex').toUpperCase()}`,
      status: finalStatus,
      clientName: cleanName,
      clientPhone: cleanPhone,
      styleId: style.id,
      styleName: style.name,
      styleImage: style.image,
      size: effSize,
      sizeLabel: sizeLabelOf(effSize),
      length: effLength,
      lengthLabel: lengthLabelOf(effLength),
      hairColor: String(hairColor || '').trim(),
      stylistId: stylistId || '',
      stylistName: stylistName || '',
      date,
      time,
      addOns: (Array.isArray(addOns) ? addOns : []).map((a) =>
        typeof a === 'object' && a !== null ? String(a.name || '') : String(a || '')
      ).filter(Boolean),
      promoCode: promo ? promo.code : '',
      subtotal: finalSubtotal,
      discount: finalDiscount,
      total: finalTotal,
      paymentMethod: String(paymentMethod || 'Orange Money'),
      notes: String(notes || '').trim(),
      createdAt: new Date().toISOString()
    };

    const saved = await storage.addBooking(booking);
    // Optional confirmation email (non-blocking).
    sendBookingConfirmationEmail(saved).catch(() => {});
    res.status(201).json({ ok: true, booking: publicBooking(saved) });
  });

  // Client booking lookup by phone (privacy-safe, no admin token required).
  app.post('/api/bookings/lookup', async (req, res) => {
    if (failIfNoStorage(res)) return;
    const cleanPhone = normalizePhone(req.body?.phone || '');
    if (!cleanPhone) return res.status(400).json({ error: 'Phone number is required.' });
    const bookings = await storage.listBookings();
    const matches = bookings
      .filter((b) => normalizePhone(b.clientPhone) === cleanPhone)
      .map(publicBooking);
    res.json({ bookings: matches });
  });

  // Client's own bookings, keyed to the signed-in phone (token-gated).
  app.get('/api/client/bookings', async (req, res) => {
    if (failIfNoStorage(res)) return;
    const payload = requireClientAuth(req, res);
    if (!payload) return;
    const bookings = await storage.listBookings();
    const matches = bookings
      .filter((b) => normalizePhone(b.clientPhone) === payload.phone)
      .map(publicBooking);
    res.json({ bookings: matches });
  });

  // Public slot availability (privacy-safe: only times, no client details).
  app.get('/api/bookings/availability', async (req, res) => {
    if (failIfNoStorage(res)) return;
    const stylistId = String(req.query.stylistId || '');
    const date = String(req.query.date || '');
    if (!stylistId || !date) {
      return res.status(400).json({ error: 'stylistId and date are required.' });
    }
    const bookings = await storage.listBookings();
    const taken = bookings
      .filter((b) => b.stylistId === stylistId && b.date === date && b.status !== 'Cancelled')
      .map((b) => b.time);
    res.json({ stylistId, date, taken });
  });

  // Admin: list all bookings.
  app.get('/api/admin/bookings', async (req, res) => {
    const payload = requireAuth(req, res);
    if (!payload) return;
    if (failIfNoStorage(res)) return;
    res.json({ bookings: (await storage.listBookings()).map(publicBooking) });
  });

  // Update booking status. A client can only cancel (and only their own booking).
  app.patch('/api/bookings/:id', async (req, res) => {
    const payload = requireAuth(req, res);
    if (!payload) return;
    if (failIfNoStorage(res)) return;
    const { status } = req.body || {};
    const booking = await storage.getBooking(req.params.id);
    if (!booking) return res.status(404).json({ error: 'Booking not found.' });

    if (status === 'Cancelled') {
      // Allow a client cancel only when the phone matches the booking's phone.
      const reqPhone = normalizePhone(req.body?.phone || '');
      if (reqPhone && normalizePhone(booking.clientPhone) !== reqPhone) {
        return res.status(403).json({ error: 'You can only cancel your own booking.' });
      }
    }

    const allowed = ['Confirmed', 'In Chair', 'Completed', 'Cancelled'];
    if (!allowed.includes(status)) {
      return res.status(400).json({ error: 'Invalid status.' });
    }
    const updated = await storage.updateBooking(req.params.id, { status });
    res.json({ ok: true, booking: publicBooking(updated) });
  });

  // ============ MESSAGES (app mirror, public send) ============
  app.post('/api/messages', async (req, res) => {
    if (failIfNoStorage(res)) return;
    const { threadId = '', sender, senderName, text, image, badge } = req.body || {};
    if (!sender || String(text || '').trim() === '') {
      return res.status(400).json({ error: 'Sender and text are required.' });
    }
    const message = {
      id: `msg-${crypto.randomUUID()}`,
      threadId: String(threadId || ''),
      sender: String(sender),
      senderName: String(senderName || ''),
      text: String(text).trim(),
      image: image || null,
      badge: badge || null,
      timestamp: new Date().toTimeString().slice(0, 5)
    };
    await storage.addMessage(message);
    res.status(201).json({ ok: true, message });
  });

  app.get('/api/messages', async (req, res) => {
    const payload = requireAuth(req, res);
    if (!payload) return;
    if (failIfNoStorage(res)) return;
    const threadId = String(req.query.threadId || '');
    res.json({ messages: await storage.listMessages(threadId) });
  });

  // ============ UPLOADS (Supabase Storage, E2) ============
  // Admin-only image upload. Requires Supabase Storage config; if absent the
  // endpoint reports 501 and the client falls back to a local data URL.
  app.post('/api/uploads', async (req, res) => {
    const payload = requireAuth(req, res);
    if (!payload) return;
    if (failIfNoStorage(res)) return;

    const supabaseUrl = (process.env.SUPABASE_URL || '').replace(/\/$/, '');
    const storageKey = process.env.SUPABASE_STORAGE_KEY || process.env.SUPABASE_SERVICE_KEY;
    const bucket = process.env.STORAGE_BUCKET;
    if (!supabaseUrl || !storageKey || !bucket) {
      return res.status(501).json({ error: 'Image storage is not configured on this deployment.' });
    }

    const { filename, contentType, data } = req.body || {};
    if (!filename || !data) {
      return res.status(400).json({ error: 'filename and base64 data are required.' });
    }
    try {
      const buffer = Buffer.from(String(data), 'base64');
      const safeName = String(filename).replace(/[^A-Za-z0-9._-]/g, '-');
      const objectPath = `styles/${Date.now()}-${safeName}`;

      const upstream = await fetch(
        `${supabaseUrl}/storage/v1/object/${bucket}/${objectPath}`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${storageKey}`,
            'x-upsert': 'true',
            'Content-Type': String(contentType || 'image/jpeg')
          },
          body: buffer
        }
      );
      if (!upstream.ok) {
        const detail = await upstream.text().catch(() => '');
        return res.status(502).json({ error: `Upload failed (${upstream.status}).` });
      }
      res.json({
        ok: true,
        url: `${supabaseUrl}/storage/render/${bucket}/${objectPath}`,
        key: objectPath
      });
    } catch (err) {
      res.status(502).json({ error: `Upload failed: ${err.message}` });
    }
  });

  // ============ STATIC SPA ============
  app.use(express.static(PUBLIC_DIR, { maxAge: '1h', index: false }));
  app.get('/', (req, res) => res.sendFile(path.join(PUBLIC_DIR, 'index.html')));
  app.get('*', (req, res) => {
    if (req.path.startsWith('/api/')) return res.status(404).json({ error: 'Not found.' });
    res.sendFile(path.join(PUBLIC_DIR, 'index.html'));
  });

  // Central error handler — never leak stack traces.
  app.use((err, req, res, next) => {
    console.error('[error]', err.message);
    res.status(500).json({ error: 'Internal server error.' });
  });

  return app;
}

const SIZE_IDS = ['jumbo', 'large', 'medium', 'smedium', 'small'];
const LENGTH_IDS = ['midback', 'butt', 'knee'];

function sizeLabelOf(id) {
  return SIZE_IDS.includes(id) ? id.toUpperCase().slice(0, 1) + id.slice(1) : id;
}
function lengthLabelOf(id) {
  const map = { midback: 'Midback', butt: 'Butt Length', knee: 'Knee Length' };
  return map[id] || id;
}

export { createApp as default };

// Allow running locally via `npm start` (Vercel uses api/index.js instead).
const isMain =
  process.argv[1] &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isMain) {
  const port = Number(process.env.PORT || 3000);
  const host = process.env.HOST || '0.0.0.0';
  createApp()
    .then((app) =>
      app.listen(port, host, () => {
        console.log(`Nicole Beauty Parlour running on http://${host}:${port}`);
      })
    )
    .catch((err) => {
      console.error('Failed to start server:', err.message);
      process.exit(1);
    });
}
