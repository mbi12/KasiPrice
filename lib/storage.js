// Nicole Beauty Parlour — storage layer.
//
// Two drivers, one small API:
//   - "postgres": production truth via the Supabase Postgres schema
//                 (see supabase/migrations/001_init.sql).
//   - "memory":   fallback used only when no DB driver is configured.
//                 All writes are also mirrored to a JSON file so a local
//                 `npm start` keeps data across restarts.
//
// When the driver is "postgres" but the driver cannot be loaded or the
// required env vars are missing, `initStorage` rejects -> the app must fail
// closed (server start returns 503) rather than silently losing writes.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.join(__dirname, '..', 'data');
// Tests may redirect persistence to a temp file so runs are isolated.
const DATA_FILE =
  process.env.NBP_DATA_FILE || path.join(DATA_DIR, 'runtime-db.json');

const MISSING = Symbol('missing');

// ---------- generic helpers ----------
function missing(field) {
  const out = {};
  for (const key of Object.keys(field)) out[key] = MISSING;
  return out;
}

function pick(source, keys) {
  const out = {};
  for (const key of keys) {
    out[key] = Object.prototype.hasOwnProperty.call(source, key) ? source[key] : undefined;
  }
  return out;
}

function toPgBool(value, fallback = false) {
  if (value === undefined || value === null || value === MISSING) return fallback;
  return Boolean(value);
}

function toPgNumber(value, fallback = null) {
  if (value === undefined || value === null || value === MISSING) return fallback;
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function toPgString(value, fallback = null) {
  if (value === undefined || value === null || value === MISSING) return fallback;
  return String(value);
}

function toNum(value, fallback = 0) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function toBool(value, fallback = false) {
  if (value === undefined || value === null || value === MISSING) return fallback;
  return Boolean(value);
}

function toStringOrNull(value) {
  return value === undefined || value === null || value === MISSING ? null : String(value);
}

// ---------- normalise incoming rows ----------
function rowToStyle(row) {
  return {
    id: row.id,
    name: row.name,
    category: row.category,
    image: row.image,
    pricingMode: row.pricing_mode || 'matrix',
    flatPrice: toNum(row.flat_price, 0),
    priceOffset: toNum(row.price_offset, 0),
    defaultSize: row.default_size,
    defaultLength: row.default_length,
    duration: row.duration,
    packs: row.packs,
    description: row.description,
    badge: row.badge,
    active: toBool(row.active, true),
    featured: toBool(row.featured, false),
    rating: toNum(row.rating, 0),
    reviewsCount: toNum(row.reviews_count, 0),
    updatedAt: row.updated_at
  };
}

function rowToPromotion(row) {
  return {
    id: row.id,
    title: row.title,
    subtitle: row.subtitle,
    code: row.code,
    discountPercent: toNum(row.discount_percent, 0),
    image: row.image,
    priceHighlight: row.price_highlight,
    theme: row.theme,
    styleId: row.style_id,
    validUntil: row.valid_until,
    badge: row.badge,
    active: toBool(row.active, false),
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

function rowToBooking(row) {
  return {
    id: row.id,
    status: row.status,
    clientName: row.client_name,
    clientPhone: row.client_phone,
    styleId: row.style_id,
    styleName: row.style_name,
    styleImage: row.style_image,
    size: row.size,
    sizeLabel: row.size_label,
    length: row.length,
    lengthLabel: row.length_label,
    hairColor: row.hair_color,
    stylistId: row.stylist_id,
    stylistName: row.stylist_name,
    date: row.date,
    time: row.time,
    addOns: row.add_ons,
    promoCode: row.promo_code,
    subtotal: toNum(row.subtotal, 0),
    discount: toNum(row.discount, 0),
    total: toNum(row.total, 0),
    paymentMethod: row.payment_method,
    notes: row.notes,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

function rowToMessage(row) {
  return {
    id: row.id,
    threadId: row.thread_id,
    sender: row.sender,
    senderName: row.sender_name,
    text: row.text,
    image: row.image,
    badge: row.badge,
    timestamp: row.timestamp,
    createdAt: row.created_at
  };
}

function rowToClient(row) {
  return {
    phone: row.phone,
    name: row.name,
    passwordHash: row.password_hash,
    createdAt: row.created_at
  };
}

// ---------- Postgres driver ----------
class PostgresDriver {
  constructor(pool) {
    this.pool = pool;
    this.kind = 'postgres';
  }

  async init() {
    await this.ensureSchema();
  }

  async ensureSchema() {
    // Idempotent schema creation so this works even if the migration was not
    // run on the Supabase project yet.
    await this.pool.query(`
      CREATE TABLE IF NOT EXISTS nbp_styles (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        category TEXT,
        image TEXT,
        pricing_mode TEXT NOT NULL DEFAULT 'matrix',
        flat_price DOUBLE PRECISION NOT NULL DEFAULT 0,
        price_offset DOUBLE PRECISION NOT NULL DEFAULT 0,
        default_size TEXT,
        default_length TEXT,
        duration TEXT,
        packs TEXT,
        description TEXT,
        badge TEXT,
        active BOOLEAN NOT NULL DEFAULT TRUE,
        featured BOOLEAN NOT NULL DEFAULT FALSE,
        rating DOUBLE PRECISION NOT NULL DEFAULT 0,
        reviews_count INTEGER NOT NULL DEFAULT 0,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS nbp_promotions (
        id TEXT PRIMARY KEY,
        title TEXT,
        subtitle TEXT,
        code TEXT,
        discount_percent DOUBLE PRECISION NOT NULL DEFAULT 0,
        image TEXT,
        price_highlight TEXT,
        theme TEXT,
        style_id TEXT,
        valid_until TEXT,
        badge TEXT,
        active BOOLEAN NOT NULL DEFAULT FALSE,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS nbp_bookings (
        id TEXT PRIMARY KEY,
        status TEXT NOT NULL DEFAULT 'Confirmed',
        client_name TEXT,
        client_phone TEXT,
        style_id TEXT,
        style_name TEXT,
        style_image TEXT,
        size TEXT,
        size_label TEXT,
        length TEXT,
        length_label TEXT,
        hair_color TEXT,
        stylist_id TEXT,
        stylist_name TEXT,
        date TEXT,
        time TEXT,
        add_ons TEXT[],
        promo_code TEXT,
        subtotal DOUBLE PRECISION NOT NULL DEFAULT 0,
        discount DOUBLE PRECISION NOT NULL DEFAULT 0,
        total DOUBLE PRECISION NOT NULL DEFAULT 0,
        payment_method TEXT,
        notes TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS nbp_settings (
        key TEXT PRIMARY KEY,
        value JSONB
      );

      CREATE TABLE IF NOT EXISTS nbp_messages (
        id TEXT PRIMARY KEY,
        thread_id TEXT NOT NULL DEFAULT '',
        sender TEXT NOT NULL,
        sender_name TEXT,
        text TEXT,
        image TEXT,
        badge TEXT,
        timestamp TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS nbp_clients (
        phone TEXT PRIMARY KEY,
        name TEXT,
        password_hash TEXT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      CREATE INDEX IF NOT EXISTS nbp_bookings_slot_idx ON nbp_bookings (stylist_id, date, time) WHERE status <> 'Cancelled';
    `);
  }

  async ping() {
    await this.pool.query('SELECT 1');
  }

  // ---- styles ----
  async listStyles() {
    const { rows } = await this.pool.query('SELECT * FROM nbp_styles ORDER BY "created_at" IS NULL, id');
    return rows.map(rowToStyle);
  }

  async getStyle(id) {
    const { rows } = await this.pool.query('SELECT * FROM nbp_styles WHERE id = $1', [id]);
    return rows[0] ? rowToStyle(rows[0]) : null;
  }

  async addStyle(style) {
    await this.pool.query(
      `INSERT INTO nbp_styles
        (id, name, category, image, pricing_mode, flat_price, price_offset, default_size, default_length, duration, packs, description, badge, active, featured, rating, reviews_count)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)`,
      [
        style.id,
        style.name,
        style.category,
        style.image,
        style.pricingMode,
        style.flatPrice,
        style.priceOffset,
        style.defaultSize,
        style.defaultLength,
        style.duration,
        style.packs,
        style.description,
        style.badge,
        style.active,
        style.featured,
        style.rating,
        style.reviewsCount
      ]
    );
    return this.getStyle(style.id);
  }

  async updateStyle(id, patch) {
    const existing = await this.getStyle(id);
    if (!existing) return null;
    const merged = {
      id,
      name: toStringOrNull(patch.name) ?? existing.name,
      category: toStringOrNull(patch.category) ?? existing.category,
      image: toStringOrNull(patch.image) ?? existing.image,
      pricingMode: toStringOrNull(patch.pricingMode) ?? existing.pricingMode,
      flatPrice: toPgNumber(patch.flatPrice, existing.flatPrice),
      priceOffset: toPgNumber(patch.priceOffset, existing.priceOffset),
      defaultSize: toStringOrNull(patch.defaultSize) ?? existing.defaultSize,
      defaultLength: toStringOrNull(patch.defaultLength) ?? existing.defaultLength,
      duration: toStringOrNull(patch.duration) ?? existing.duration,
      packs: toStringOrNull(patch.packs) ?? existing.packs,
      description: toStringOrNull(patch.description) ?? existing.description,
      badge: toStringOrNull(patch.badge) ?? existing.badge,
      active: patch.active === MISSING ? existing.active : Boolean(patch.active),
      featured: patch.featured === MISSING ? existing.featured : Boolean(patch.featured),
      rating: toPgNumber(patch.rating, existing.rating),
      reviewsCount: toPgNumber(patch.reviewsCount, existing.reviewsCount)
    };
    await this.pool.query(
      `UPDATE nbp_styles SET
        name=$1, category=$2, image=$3, pricing_mode=$4, flat_price=$5, price_offset=$6,
        default_size=$7, default_length=$8, duration=$9, packs=$10, description=$11,
        badge=$12, active=$13, featured=$14, rating=$15, reviews_count=$16, updated_at=NOW()
       WHERE id=$17`,
      [
        merged.name, merged.category, merged.image, merged.pricingMode, merged.flatPrice,
        merged.priceOffset, merged.defaultSize, merged.defaultLength, merged.duration,
        merged.packs, merged.description, merged.badge, merged.active, merged.featured,
        merged.rating, merged.reviewsCount, id
      ]
    );
    return this.getStyle(id);
  }

  async deleteStyle(id) {
    const res = await this.pool.query('DELETE FROM nbp_styles WHERE id = $1', [id]);
    return res.rowCount > 0;
  }

  // ---- promotions ----
  async listPromotions() {
    const { rows } = await this.pool.query('SELECT * FROM nbp_promotions ORDER BY created_at DESC');
    return rows.map(rowToPromotion);
  }

  async addPromotion(promo) {
    await this.pool.query(
      `INSERT INTO nbp_promotions
        (id, title, subtitle, code, discount_percent, image, price_highlight, theme, style_id, valid_until, badge, active)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
      [
        promo.id, promo.title, promo.subtitle, promo.code, promo.discountPercent,
        promo.image, promo.priceHighlight, promo.theme, promo.styleId, promo.validUntil,
        promo.badge, promo.active
      ]
    );
    return this.getPromotion(promo.id);
  }

  async getPromotion(id) {
    const { rows } = await this.pool.query('SELECT * FROM nbp_promotions WHERE id = $1', [id]);
    return rows[0] ? rowToPromotion(rows[0]) : null;
  }

  async updatePromotion(id, patch) {
    const existing = await this.getPromotion(id);
    if (!existing) return null;
    const merged = {
      id,
      title: toStringOrNull(patch.title) ?? existing.title,
      subtitle: toStringOrNull(patch.subtitle) ?? existing.subtitle,
      code: toStringOrNull(patch.code) ?? existing.code,
      discountPercent: toPgNumber(patch.discountPercent, existing.discountPercent),
      image: toStringOrNull(patch.image) ?? existing.image,
      priceHighlight: toStringOrNull(patch.priceHighlight) ?? existing.priceHighlight,
      theme: toStringOrNull(patch.theme) ?? existing.theme,
      styleId: toStringOrNull(patch.styleId) ?? existing.styleId,
      validUntil: toStringOrNull(patch.validUntil) ?? existing.validUntil,
      badge: toStringOrNull(patch.badge) ?? existing.badge,
      active: patch.active === MISSING ? existing.active : Boolean(patch.active)
    };
    await this.pool.query(
      `UPDATE nbp_promotions SET
        title=$1, subtitle=$2, code=$3, discount_percent=$4, image=$5, price_highlight=$6,
        theme=$7, style_id=$8, valid_until=$9, badge=$10, active=$11, updated_at=NOW()
       WHERE id=$12`,
      [
        merged.title, merged.subtitle, merged.code, merged.discountPercent, merged.image,
        merged.priceHighlight, merged.theme, merged.styleId, merged.validUntil, merged.badge,
        merged.active, id
      ]
    );
    return this.getPromotion(id);
  }

  async deletePromotion(id) {
    const res = await this.pool.query('DELETE FROM nbp_promotions WHERE id = $1', [id]);
    return res.rowCount > 0;
  }

  // ---- bookings ----
  async listBookings() {
    const { rows } = await this.pool.query('SELECT * FROM nbp_bookings ORDER BY created_at DESC');
    return rows.map(rowToBooking);
  }

  async getBooking(id) {
    const { rows } = await this.pool.query('SELECT * FROM nbp_bookings WHERE id = $1', [id]);
    return rows[0] ? rowToBooking(rows[0]) : null;
  }

  async findBooking(stylistId, date, time) {
    const { rows } = await this.pool.query(
      `SELECT * FROM nbp_bookings
        WHERE stylist_id = $1 AND date = $2 AND time = $3 AND status <> 'Cancelled'
        ORDER BY created_at DESC LIMIT 1`,
      [stylistId, date, time]
    );
    return rows[0] ? rowToBooking(rows[0]) : null;
  }

  async addBooking(booking) {
    await this.pool.query(
      `INSERT INTO nbp_bookings
        (id, status, client_name, client_phone, style_id, style_name, style_image, size, size_label,
         length, length_label, hair_color, stylist_id, stylist_name, date, time, add_ons, promo_code,
         subtotal, discount, total, payment_method, notes)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23)`,
      [
        booking.id, booking.status, booking.clientName, booking.clientPhone, booking.styleId,
        booking.styleName, booking.styleImage, booking.size, booking.sizeLabel, booking.length,
        booking.lengthLabel, booking.hairColor, booking.stylistId, booking.stylistName, booking.date,
        booking.time, booking.addOns, booking.promoCode, booking.subtotal, booking.discount,
        booking.total, booking.paymentMethod, booking.notes
      ]
    );
    return this.getBooking(booking.id);
  }

  async updateBooking(id, patch) {
    const existing = await this.getBooking(id);
    if (!existing) return null;
    const merged = {
      id,
      status: toStringOrNull(patch.status) ?? existing.status,
      clientName: toStringOrNull(patch.clientName) ?? existing.clientName,
      clientPhone: toStringOrNull(patch.clientPhone) ?? existing.clientPhone,
      size: toStringOrNull(patch.size) ?? existing.size,
      sizeLabel: toStringOrNull(patch.sizeLabel) ?? existing.sizeLabel,
      length: toStringOrNull(patch.length) ?? existing.length,
      lengthLabel: toStringOrNull(patch.lengthLabel) ?? existing.lengthLabel,
      hairColor: toStringOrNull(patch.hairColor) ?? existing.hairColor,
      stylistId: toStringOrNull(patch.stylistId) ?? existing.stylistId,
      stylistName: toStringOrNull(patch.stylistName) ?? existing.stylistName,
      date: toStringOrNull(patch.date) ?? existing.date,
      time: toStringOrNull(patch.time) ?? existing.time,
      addOns: patch.addOns === MISSING ? existing.addOns : patch.addOns,
      promoCode: toStringOrNull(patch.promoCode) ?? existing.promoCode,
      subtotal: toPgNumber(patch.subtotal, existing.subtotal),
      discount: toPgNumber(patch.discount, existing.discount),
      total: toPgNumber(patch.total, existing.total),
      paymentMethod: toStringOrNull(patch.paymentMethod) ?? existing.paymentMethod,
      notes: toStringOrNull(patch.notes) ?? existing.notes
    };
    await this.pool.query(
      `UPDATE nbp_bookings SET
        status=$1, client_name=$2, client_phone=$3, size=$4, size_label=$5, length=$6,
        length_label=$7, hair_color=$8, stylist_id=$9, stylist_name=$10, date=$11, time=$12,
        add_ons=$13, promo_code=$14, subtotal=$15, discount=$16, total=$17, payment_method=$18,
        notes=$19, updated_at=NOW()
       WHERE id=$20`,
      [
        merged.status, merged.clientName, merged.clientPhone, merged.size, merged.sizeLabel,
        merged.length, merged.lengthLabel, merged.hairColor, merged.stylistId, merged.stylistName,
        merged.date, merged.time, merged.addOns, merged.promoCode, merged.subtotal, merged.discount,
        merged.total, merged.paymentMethod, merged.notes, id
      ]
    );
    return this.getBooking(id);
  }

  // ---- settings (price matrix) ----
  async getMatrix() {
    const { rows } = await this.pool.query('SELECT value FROM nbp_settings WHERE key = $1', ['price_matrix']);
    if (rows[0] && rows[0].value) return rows[0].value;
    return null;
  }

  async setMatrix(matrix) {
    await this.pool.query(
      `INSERT INTO nbp_settings (key, value) VALUES ('price_matrix', $1::jsonb)
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`,
      [JSON.stringify(matrix)]
    );
    return matrix;
  }

  async setAdminHash(phone, hash) {
    await this.pool.query(
      `INSERT INTO nbp_settings (key, value) VALUES ('admin_credentials', $1::jsonb)
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`,
      [JSON.stringify({ phone, passwordHash: hash })]
    );
  }

  async getAdmin() {
    const { rows } = await this.pool.query(
      `SELECT value FROM nbp_settings WHERE key = 'admin_credentials'`
    );
    if (rows[0] && rows[0].value && rows[0].value.passwordHash) return rows[0].value;
    return null;
  }

  // ---- messages (server mirror of the conversation, used for the inbox view) ----
  async addMessage(message) {
    await this.pool.query(
      `INSERT INTO nbp_messages (id, thread_id, sender, sender_name, text, image, badge, timestamp)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
      [
        message.id, message.threadId, message.sender, message.senderName, message.text,
        message.image, message.badge, message.timestamp
      ]
    );
  }

  async listMessages(threadId = '') {
    const { rows } = await this.pool.query(
      `SELECT * FROM nbp_messages WHERE thread_id = $1 ORDER BY created_at ASC`,
      [threadId]
    );
    return rows.map(rowToMessage);
  }

  // ---- clients (phone + password accounts) ----
  async getClient(phone) {
    const { rows } = await this.pool.query(
      `SELECT * FROM nbp_clients WHERE phone = $1`,
      [phone]
    );
    return rows[0] ? rowToClient(rows[0]) : null;
  }

  async setClient(phone, { name, passwordHash }) {
    await this.pool.query(
      `INSERT INTO nbp_clients (phone, name, password_hash)
       VALUES ($1, $2, $3)
       ON CONFLICT (phone) DO UPDATE
         SET name = COALESCE(EXCLUDED.name, nbp_clients.name),
             password_hash = EXCLUDED.password_hash`,
      [phone, name || null, passwordHash]
    );
    return this.getClient(phone);
  }

  async listClients() {
    const { rows } = await this.pool.query(
      `SELECT phone, name, created_at FROM nbp_clients ORDER BY created_at DESC`
    );
    return rows.map((r) => ({ phone: r.phone, name: r.name, createdAt: r.created_at }));
  }
}

// ---------- Memory driver ----------
function defaultMatrix() {
  return {
    jumbo: { midback: 130, butt: 160, knee: 200 },
    large: { midback: 160, butt: 200, knee: 250 },
    medium: { midback: 180, butt: 250, knee: 300 },
    smedium: { midback: 200, butt: 300, knee: 400 },
    small: { midback: 250, butt: 350, knee: 500 }
  };
}

class MemoryDriver {
  constructor() {
    this.data = this.readFromDisk();
    this.kind = 'memory';
  }

  readFromDisk() {
    try {
      if (fs.existsSync(DATA_FILE)) {
        return JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
      }
    } catch {
      // Corrupt file -> start fresh
    }
    return { styles: [], promotions: [], bookings: [], clients: [], settings: {}, messages: [] };
  }

  persist() {
    try {
      if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
      fs.writeFileSync(DATA_FILE, JSON.stringify(this.data, null, 2), 'utf8');
    } catch {
      // Read-only FS (e.g. some serverless sandboxes): continue in memory.
    }
  }

  async init() {}
  async ping() {}

  async listStyles() {
    return this.data.styles.map((s) => ({ ...s }));
  }
  async getStyle(id) {
    const s = this.data.styles.find((x) => x.id === id);
    return s ? { ...s } : null;
  }
  async addStyle(style) {
    this.data.styles.unshift({ ...style });
    this.persist();
    return this.getStyle(style.id);
  }
  async updateStyle(id, patch) {
    const idx = this.data.styles.findIndex((x) => x.id === id);
    if (idx === -1) return null;
    this.data.styles[idx] = { ...this.data.styles[idx], ...patch, id };
    this.persist();
    return this.getStyle(id);
  }
  async deleteStyle(id) {
    const before = this.data.styles.length;
    this.data.styles = this.data.styles.filter((x) => x.id !== id);
    this.persist();
    return this.data.styles.length < before;
  }

  async listPromotions() {
    return this.data.promotions.map((p) => ({ ...p }));
  }
  async addPromotion(promo) {
    this.data.promotions.unshift({ ...promo });
    this.persist();
    return this.getPromotion(promo.id);
  }
  async getPromotion(id) {
    const p = this.data.promotions.find((x) => x.id === id);
    return p ? { ...p } : null;
  }
  async updatePromotion(id, patch) {
    const idx = this.data.promotions.findIndex((x) => x.id === id);
    if (idx === -1) return null;
    this.data.promotions[idx] = { ...this.data.promotions[idx], ...patch, id };
    this.persist();
    return this.getPromotion(id);
  }
  async deletePromotion(id) {
    const before = this.data.promotions.length;
    this.data.promotions = this.data.promotions.filter((x) => x.id !== id);
    this.persist();
    return this.data.promotions.length < before;
  }

  async listBookings() {
    return this.data.bookings.map((b) => ({ ...b }));
  }
  async getBooking(id) {
    const b = this.data.bookings.find((x) => x.id === id);
    return b ? { ...b } : null;
  }
  async findBooking(stylistId, date, time) {
    return (
      this.data.bookings.find(
        (x) => x.stylistId === stylistId && x.date === date && x.time === time && x.status !== 'Cancelled'
      ) || null
    );
  }
  async addBooking(booking) {
    this.data.bookings.unshift({ ...booking });
    this.persist();
    return this.getBooking(booking.id);
  }
  async updateBooking(id, patch) {
    const idx = this.data.bookings.findIndex((x) => x.id === id);
    if (idx === -1) return null;
    this.data.bookings[idx] = { ...this.data.bookings[idx], ...patch, id };
    this.persist();
    return this.getBooking(id);
  }

  async getMatrix() {
    return this.data.settings.price_matrix ? { ...this.data.settings.price_matrix } : null;
  }
  async setMatrix(matrix) {
    this.data.settings.price_matrix = { ...matrix };
    this.persist();
    return matrix;
  }
  async setAdminHash(phone, hash) {
    this.data.settings.admin_credentials = { phone, passwordHash: hash };
    this.persist();
  }
  async getAdmin() {
    return this.data.settings.admin_credentials || null;
  }

  async addMessage(message) {
    this.data.messages.push({ ...message });
    this.persist();
  }
  async listMessages(threadId = '') {
    return this.data.messages.filter((m) => (threadId ? m.threadId === threadId : true)).map((m) => ({ ...m }));
  }

  // ---- clients (phone + password accounts) ----
  async getClient(phone) {
    const c = this.data.clients.find((x) => x.phone === phone);
    return c ? { ...c } : null;
  }

  async setClient(phone, { name, passwordHash }) {
    const idx = this.data.clients.findIndex((x) => x.phone === phone);
    const record = { phone, name: name || '', passwordHash, createdAt: new Date().toISOString() };
    if (idx === -1) this.data.clients.push({ ...record });
    else this.data.clients[idx] = { ...this.data.clients[idx], ...record };
    this.persist();
    return this.getClient(phone);
  }

  async listClients() {
    return this.data.clients
      .map((c) => ({ phone: c.phone, name: c.name, createdAt: c.createdAt }))
      .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
  }
}

// ---------- factory ----------
export async function initStorage() {
  const driver = (process.env.STORAGE_DRIVER || 'memory').toLowerCase();

  if (driver === 'postgres' || driver === 'pg') {
    const url = process.env.DATABASE_URL || process.env.SUPABASE_URL;
    if (!url) {
      throw new Error('STORAGE_DRIVER=postgres requires DATABASE_URL (or SUPABASE_URL).');
    }
    let pool;
    try {
      const { default: pg } = await import('pg');
      const scheme = String(url).startsWith('postgres://') ? 'postgres' : 'postgresql';
      pool = new pg.Pool({
        connectionString: String(url).replace(/^postgres:\/\//, `${scheme}://`),
        max: 5,
        connectionTimeoutMillis: 8000
      });
      const driverInstance = new PostgresDriver(pool);
      await driverInstance.init();
      return driverInstance;
    } catch (err) {
      throw new Error(`Could not initialise Postgres storage: ${err.message}`);
    }
  }

  const memory = new MemoryDriver();
  return memory;
}

export { defaultMatrix };
