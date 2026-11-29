// Hybrid Persistent Store: LocalStorage + REST API + Admin Phone/Password Auth + BroadcastChannel Sync
import {
  SALON_INFO,
  OFFICIAL_PRICE_MATRIX,
  INITIAL_HAIRSTYLES,
  INITIAL_PROMOTIONS,
  INITIAL_BOOKINGS,
  INITIAL_THREADS,
  setPriceMatrix
} from './data.js';

const STORAGE_KEY = 'nicole_beauty_parlour_state_v5';
const CHANNEL_NAME = 'nicole_beauty_parlour_channel_v4';
const ADMIN_SESSION_KEY = 'nbp_admin_session_v3';
const CLIENT_SESSION_KEY = 'nbp_client_session_v1';
// Legacy keys from older app versions that are no longer read. They are removed
// once on startup so stale client data and the old offline credential entry
// do not linger in the browser.
const LEGACY_KEYS = ['nicole_beauty_parlour_state_v4', 'nbp_admin_offline_cred_v3'];

export function normalizePhoneClient(raw = '') {
  const digits = String(raw || '').replace(/\D/g, '');
  if (digits.startsWith('267') && digits.length > 8) return digits.slice(3);
  if (digits.startsWith('0') && digits.length > 8) return digits.slice(1);
  return digits;
}

function clone(val) {
  return JSON.parse(JSON.stringify(val));
}

function getDefaultState() {
  return {
    matrix: structuredClone(OFFICIAL_PRICE_MATRIX),
    styles: clone(INITIAL_HAIRSTYLES),
    promotions: clone(INITIAL_PROMOTIONS),
    bookings: clone(INITIAL_BOOKINGS),
    threads: clone(INITIAL_THREADS),
    notifications: []
  };
}

export class SalonStore {
  constructor() {
    this.purgeLegacyStorage();
    this.listeners = new Set();
    this.state = this.loadLocal();
    this.adminSession = this.loadAdminSession();
    this.clientSession = this.loadClientSession();
    this.channel =
      typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel(CHANNEL_NAME) : null;

    if (this.channel) {
      this.channel.onmessage = (event) => {
        if (event.data && event.data.type === 'STATE_UPDATED') {
          this.state = this.loadLocal();
          this.adminSession = this.loadAdminSession();
          this.clientSession = this.loadClientSession();
          this.emit();
        }
      };
    }
  }

  /* ================= LEGACY CLEANUP ================= */
  purgeLegacyStorage() {
    for (const key of LEGACY_KEYS) {
      try {
        localStorage.removeItem(key);
      } catch {
        // Ignore storage errors
      }
    }
  }

  /* ================= ADMIN AUTHENTICATION ================= */
  loadAdminSession() {
    try {
      const raw =
        localStorage.getItem(ADMIN_SESSION_KEY) || sessionStorage.getItem(ADMIN_SESSION_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && parsed.authenticated) return parsed;
      }
    } catch {
      // Ignore storage error
    }
    return { authenticated: false, token: null, admin: null };
  }

  saveAdminSession(session, remember = true) {
    this.adminSession = session;
    try {
      localStorage.removeItem(ADMIN_SESSION_KEY);
      sessionStorage.removeItem(ADMIN_SESSION_KEY);
      if (session && session.authenticated) {
        const target = remember ? localStorage : sessionStorage;
        target.setItem(ADMIN_SESSION_KEY, JSON.stringify(session));
      }
      if (this.channel) {
        this.channel.postMessage({ type: 'STATE_UPDATED', ts: Date.now() });
      }
    } catch {
      // Ignore
    }
    this.emit();
  }

  isAdmin() {
    return Boolean(this.adminSession?.authenticated);
  }

  isClient() {
    return Boolean(this.clientSession?.authenticated);
  }

  getAuthHeaders() {
    const headers = { 'Content-Type': 'application/json' };
    // The admin token grants owner rights; otherwise a signed-in client token
    // is sent so client-authenticated routes work.
    if (this.adminSession?.token) {
      headers.Authorization = `Bearer ${this.adminSession.token}`;
    } else if (this.clientSession?.token) {
      headers.Authorization = `Bearer ${this.clientSession.token}`;
    }
    return headers;
  }

  loadClientSession() {
    try {
      const raw = localStorage.getItem(CLIENT_SESSION_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && parsed.authenticated && parsed.token) return parsed;
      }
    } catch {
      // Ignore storage error
    }
    return { authenticated: false, token: null, client: null };
  }

  saveClientSession(session, remember = true) {
    this.clientSession = session;
    try {
      localStorage.removeItem(CLIENT_SESSION_KEY);
      if (session && session.authenticated) {
        const target = remember ? localStorage : sessionStorage;
        target.setItem(CLIENT_SESSION_KEY, JSON.stringify(session));
      }
    } catch {
      // Ignore storage error
    }
  }

  logoutClient() {
    this.saveClientSession({ authenticated: false, token: null, client: null }, true);
  }

  async loginClient({ phone, password, remember = true }) {
    const cleanPhone = normalizePhoneClient(phone);
    if (!cleanPhone || !password) {
      return { ok: false, error: 'Please enter your phone number and password.' };
    }
    try {
      const res = await fetch('/api/client/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone: cleanPhone, password })
      });
      if (res.ok) {
        const data = await res.json();
        const session = {
          authenticated: true,
          token: data.token,
          client: data.client || { name: '', phone: cleanPhone, displayPhone: `+267 ${cleanPhone}` }
        };
        this.saveClientSession(session, remember);
        return { ok: true, client: session.client };
      }
      const errData = await res.json().catch(() => ({}));
      return { ok: false, error: errData.error || 'Incorrect phone number or password.' };
    } catch {
      return { ok: false, error: 'Cannot reach the server. Please try again.' };
    }
  }

  async registerClient({ name, phone, password, remember = true }) {
    const cleanName = String(name || '').trim();
    const cleanPhone = normalizePhoneClient(phone);
    if (!cleanName || !cleanPhone || !password) {
      return { ok: false, error: 'Please enter your name, phone number and password.' };
    }
    if (String(password).length < 6) {
      return { ok: false, error: 'Password must be at least 6 characters.' };
    }
    try {
      const res = await fetch('/api/client/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: cleanName, phone: cleanPhone, password })
      });
      if (res.ok || res.status === 201) {
        const data = await res.json();
        const session = {
          authenticated: true,
          token: data.token,
          client: data.client || { name: cleanName, phone: cleanPhone, displayPhone: `+267 ${cleanPhone}` }
        };
        this.saveClientSession(session, remember);
        return { ok: true, client: session.client };
      }
      const errData = await res.json().catch(() => ({}));
      return { ok: false, error: errData.error || 'Could not create your account.' };
    } catch {
      return { ok: false, error: 'Cannot reach the server. Please try again.' };
    }
  }

  async loginAdmin({ phone, password, remember = true }) {
    const cleanPhone = normalizePhoneClient(phone);
    if (!cleanPhone || !password) {
      return { ok: false, error: 'Please enter both your admin phone number and password.' };
    }

    // Verify against the server only — there is no offline/local credential
    // fallback (starter credentials were removed; auth is fail-closed).
    try {
      const res = await fetch('/api/admin/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone: cleanPhone, password })
      });

      if (res.ok) {
        const data = await res.json();
        const session = {
          authenticated: true,
          token: data.token,
          admin: data.admin || {
            name: '',
            phone: cleanPhone,
            displayPhone: `+267 ${cleanPhone}`
          }
        };
        this.saveAdminSession(session, remember);
        return { ok: true, admin: session.admin };
      }

      const errData = await res.json().catch(() => ({}));
      return { ok: false, error: errData.error || 'Incorrect phone number or password.' };
    } catch {
      return { ok: false, error: 'Cannot reach the server. Please try again.' };
    }
  }

  logoutAdmin() {
    this.saveAdminSession({ authenticated: false, token: null, admin: null }, true);
  }

  async updateAdminCredentials({ currentPassword, newPhone, newPassword, ownerName }) {
    const cleanPhone = normalizePhoneClient(newPhone || this.adminSession?.admin?.phone || '');
    if (cleanPhone.length < 7) {
      return { ok: false, error: 'Please enter a valid phone number (at least 7 digits).' };
    }
    if (newPassword && String(newPassword).length < 10) {
      return { ok: false, error: 'New password must be at least 10 characters.' };
    }

    // Verify and rotate on the server only — no local/offline fallback.
    try {
      const res = await fetch('/api/admin/credentials', {
        method: 'PATCH',
        headers: this.getAuthHeaders(),
        body: JSON.stringify({ currentPassword, newPhone: cleanPhone, newPassword, ownerName })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        return { ok: false, error: data.error || 'Could not update credentials.' };
      }
      this.saveAdminSession(
        { authenticated: true, token: data.token, admin: data.admin },
        true
      );
      return { ok: true, admin: data.admin };
    } catch {
      return { ok: false, error: 'Cannot reach the server. Please try again.' };
    }
  }

  /* ================= STATE PERSISTENCE =================
   * The server is the source of truth for styles, promotions, the price matrix
   * and bookings. LocalStorage (v5) is only a cache for the catalog + matrix +
   * notifications. Bookings and messages are NOT persisted locally.
   */
  loadLocal() {
    let cached = null;
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) cached = JSON.parse(raw);
    } catch {
      // Ignore storage errors / corrupt data
    }

    const state = {
      matrix: structuredClone(OFFICIAL_PRICE_MATRIX),
      styles: clone(INITIAL_HAIRSTYLES),
      promotions: clone(INITIAL_PROMOTIONS),
      bookings: [],
      threads: [],
      notifications: []
    };

    if (cached && typeof cached === 'object') {
      if (Array.isArray(cached.styles) && cached.styles.length) state.styles = cached.styles;
      if (Array.isArray(cached.promotions)) state.promotions = cached.promotions;
      if (cached.matrix && typeof cached.matrix === 'object') {
        state.matrix = cached.matrix;
        setPriceMatrix(cached.matrix);
      }
      if (Array.isArray(cached.notifications)) state.notifications = cached.notifications;
    }
    return state;
  }

  saveLocal(broadcast = true) {
    // Persist only the cacheable catalog/matrix/notifications — never bookings.
    const persistable = {
      matrix: this.state.matrix,
      styles: this.state.styles,
      promotions: this.state.promotions,
      notifications: this.state.notifications
    };
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(persistable));
      if (broadcast && this.channel) {
        this.channel.postMessage({ type: 'STATE_UPDATED', ts: Date.now() });
      }
    } catch {
      // Storage quota fallback
    }
    this.emit();
  }

  subscribe(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  emit() {
    for (const fn of this.listeners) {
      fn(this.state);
    }
  }

  // Server-as-truth sync. Server data replaces the local cache.
  async syncFromServer() {
    try {
      const res = await fetch('/api/state', { headers: { Accept: 'application/json' } });
      if (!res.ok) return;
      const data = await res.json();
      if (!data || !Array.isArray(data.styles)) return;

      this.state.styles = data.styles;
      this.state.promotions = data.promotions || [];
      if (data.matrix && typeof data.matrix === 'object') {
        this.state.matrix = data.matrix;
        setPriceMatrix(data.matrix);
      }
      this.saveLocal(false);

      // If signed in, refresh the booking cache from the server.
      if (this.isAdmin()) {
        await this.fetchAdminBookings();
      }
    } catch {
      // Offline: keep the last-known cache
    }
  }

  addNotification({ title, body, type = 'info' }) {
    this.state.notifications.unshift({
      id: `notif-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      title,
      body,
      time: 'Just now',
      unread: true,
      type
    });
    this.saveLocal();
  }

  markNotificationsRead() {
    this.state.notifications.forEach((n) => {
      n.unread = false;
    });
    this.saveLocal();
  }

  toggleSaveStyle(styleId) {
    const item = this.state.styles.find((s) => s.id === styleId);
    if (!item) return false;
    item.saved = !item.saved;
    this.saveLocal();
    return item.saved;
  }

  async addStyle(stylePayload) {
    const res = await fetch('/api/styles', {
      method: 'POST',
      headers: this.getAuthHeaders(),
      body: JSON.stringify(stylePayload)
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || 'Could not publish the service.');
    }
    await this.syncFromServer();
    // Only confirm after the server has accepted the change.
    this.addNotification({
      title: 'New Couture Style Published',
      body: `"${stylePayload.name}" is now live across Services, Price List & Booking!`,
      type: 'style'
    });
    return this.state.styles[0];
  }

  async updateStyle(styleId, patch) {
    const res = await fetch(`/api/styles/${encodeURIComponent(styleId)}`, {
      method: 'PATCH',
      headers: this.getAuthHeaders(),
      body: JSON.stringify(patch)
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || 'Could not update the service.');
    }
    await this.syncFromServer();
    return this.state.styles.find((s) => s.id === styleId) || null;
  }

  async updateMatrix(matrix) {
    setPriceMatrix(matrix);
    const res = await fetch('/api/pricing', {
      method: 'PATCH',
      headers: this.getAuthHeaders(),
      body: JSON.stringify({ matrix })
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || 'Could not save the price matrix.');
    }
    await this.syncFromServer();
    return this.state.matrix;
  }

  async deleteStyle(styleId) {
    const res = await fetch(`/api/styles/${encodeURIComponent(styleId)}`, {
      method: 'DELETE',
      headers: this.getAuthHeaders()
    });
    if (!res.ok && res.status !== 404) {
      throw new Error('Could not delete the service.');
    }
    await this.syncFromServer();
  }

  async createPromotion(promoPayload) {
    const code = String(promoPayload.code || `NICOLE${Math.floor(10 + Math.random() * 89)}`)
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, '');

    const res = await fetch('/api/promotions', {
      method: 'POST',
      headers: this.getAuthHeaders(),
      body: JSON.stringify({ ...promoPayload, code })
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || 'Could not publish the promotion.');
    }
    await this.syncFromServer();
    // Only confirm after the server has accepted the change.
    this.addNotification({
      title: `Campaign Live: ${promoPayload.title}`,
      body: `Code ${code} (${promoPayload.discountPercent}% OFF) published to the site.`,
      type: 'promo'
    });
    return this.state.promotions[0];
  }

  async togglePromotion(promoId) {
    const promo = this.state.promotions.find((p) => p.id === promoId);
    const next = promo ? !promo.active : true;
    const res = await fetch(`/api/promotions/${encodeURIComponent(promoId)}`, {
      method: 'PATCH',
      headers: this.getAuthHeaders(),
      body: JSON.stringify({ active: next })
    });
    if (!res.ok) throw new Error('Could not update the promotion.');
    await this.syncFromServer();
    return this.state.promotions.find((p) => p.id === promoId) || null;
  }

  async deletePromotion(promoId) {
    const res = await fetch(`/api/promotions/${encodeURIComponent(promoId)}`, {
      method: 'DELETE',
      headers: this.getAuthHeaders()
    });
    if (!res.ok && res.status !== 404) throw new Error('Could not delete the promotion.');
    await this.syncFromServer();
  }

  // Synchronous check over the in-memory booking cache (used for slot display).
  // The authoritative check is the server availability endpoint + 409 on submit.
  isSlotBooked(stylistId, date, time) {
    return this.state.bookings.some(
      (b) =>
        b.status !== 'Cancelled' &&
        b.stylistId === stylistId &&
        b.date === date &&
        b.time === time
    );
  }

  getSavedClientPhone() {
    try {
      return localStorage.getItem('nbp_client_phone_v3') || '';
    } catch {
      return '';
    }
  }

  saveClientPhone(phone) {
    try {
      if (phone) localStorage.setItem('nbp_client_phone_v3', String(phone).trim());
    } catch {
      // Ignore
    }
  }

  // E2: upload an image to Supabase Storage (admin only). Returns a URL, or
  // null when storage is not configured/unreachable so the caller can fall
  // back to a local data URL.
  async uploadImage(file) {
    if (!this.isAdmin() || !file) return null;
    try {
      const data = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onerror = () => reject(new Error('read failed'));
        reader.onload = () => {
          const result = String(reader.result || '');
          resolve(result.slice(result.indexOf(',') + 1));
        };
        reader.readAsDataURL(file);
      });
      const res = await fetch('/api/uploads', {
        method: 'POST',
        headers: this.getAuthHeaders(),
        body: JSON.stringify({
          filename: file.name || 'image.jpg',
          contentType: file.type || 'image/jpeg',
          data
        })
      });
      if (!res.ok) return null;
      const result = await res.json();
      return result.url || null;
    } catch {
      return null;
    }
  }

  // ---- server-backed booking operations ----
  async fetchAvailability(stylistId, date) {
    try {
      const res = await fetch(
        `/api/bookings/availability?stylistId=${encodeURIComponent(stylistId)}&date=${encodeURIComponent(date)}`
      );
      if (!res.ok) return [];
      const data = await res.json();
      return Array.isArray(data.taken) ? data.taken : [];
    } catch {
      return null; // offline -> fall back to the local cache below
    }
  }

  async fetchClientBookings(phone) {
    const res = await fetch('/api/bookings/lookup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone })
    });
    if (!res.ok) return [];
    const data = await res.json();
    return Array.isArray(data.bookings) ? data.bookings : [];
  }

  // Bookings for the currently signed-in client (token-gated on the server).
  async fetchMyBookings() {
    if (!this.isClient()) return [];
    const res = await fetch('/api/client/bookings', { headers: this.getAuthHeaders() });
    if (!res.ok) return [];
    const data = await res.json();
    return Array.isArray(data.bookings) ? data.bookings : [];
  }

  async fetchAdminBookings() {
    try {
      const res = await fetch('/api/admin/bookings', { headers: this.getAuthHeaders() });
      if (!res.ok) return [];
      const data = await res.json();
      this.state.bookings = Array.isArray(data.bookings) ? data.bookings : [];
      this.emit();
      return this.state.bookings;
    } catch {
      return this.state.bookings;
    }
  }

  async createBooking(bookingPayload) {
    if (bookingPayload.clientPhone) this.saveClientPhone(bookingPayload.clientPhone);

    const res = await fetch('/api/bookings', {
      method: 'POST',
      // When signed in as admin (walk-in), the server accepts the admin-set
      // status/price; otherwise it computes the price and rejects tampering.
      headers: this.getAuthHeaders(),
      body: JSON.stringify(bookingPayload)
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const message = data.error || 'Could not complete the booking.';
      const err = new Error(message);
      err.status = res.status;
      throw err;
    }

    const booking = data.booking;
    this.state.bookings.unshift(booking);
    this.addNotification({
      title: `Booking Confirmed (${booking.id})`,
      body: `${booking.styleName} • ${booking.date} at ${booking.time} • P${booking.total}`,
      type: 'booking'
    });
    return booking;
  }

  async updateBookingStatus(bookingId, patch, clientPhone) {
    const body = { ...patch };
    if (patch.status === 'Cancelled' && clientPhone) body.phone = clientPhone;

    const res = await fetch(`/api/bookings/${encodeURIComponent(bookingId)}`, {
      method: 'PATCH',
      headers: this.getAuthHeaders(),
      body: JSON.stringify(body)
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || 'Could not update the booking.');
    }
    await this.fetchAdminBookings();
    const updated = this.state.bookings.find((b) => b.id === bookingId);
    return updated || null;
  }
}
