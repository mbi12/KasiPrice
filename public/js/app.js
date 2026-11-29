// Nicole Beauty Parlour — Clean Professional Salon App & Protected Admin Suite
import {
  SALON_INFO,
  SALON_CONTACT,
  OFFICIAL_PRICE_MATRIX,
  SPECIALTY_FLAT_PRICE,
  getPriceMatrix,
  SIZE_OPTIONS,
  LENGTH_OPTIONS,
  HAIR_COLORS,
  CATEGORIES,
  STYLISTS,
  ADD_ONS,
  TIME_SLOTS,
  calculateStylePrice
} from './data.js';
import { SalonStore, normalizePhoneClient } from './store.js';
import { renderPromoFlyerToCanvas, renderPromoFlyerBlob, compressImageFile } from './flyer.js';

const store = new SalonStore();

const PACKS_BY_SIZE = {};

const DURATION_BY_SIZE = {};

const ui = {
  activeTab: 'services',
  // Catalog filters
  selectedCategory: 'all',
  searchQuery: '',
  sortBy: 'featured',
  // Quick estimator
  estSize: 'medium',
  estLength: 'midback',
  // Style detail modal
  detailStyleId: null,
  detailSize: 'medium',
  detailLength: 'midback',
  // Booking form state
  bookStyleId: '',
  bookSize: 'medium',
  bookLength: 'midback',
  bookColorId: '',
  bookStylistId: '',
  bookDate: getUpcomingDates(14)[1]?.iso || getUpcomingDates(14)[0]?.iso,
  bookTime: '09:00',
  bookAddOnIds: new Set(),
  appliedPromo: null,
  lookupPhone: '',
  pendingBookIntent: null,
  // Chat state
  senderMode: 'client',
  pendingChatAttachment: null,
  // Admin state
  adminPane: 'overview',
  adminBookingQuery: '',
  adminBookingStatus: 'All',
  adminStyleQuery: '',
  pendingAdminCallback: null,
  // Studio uploads & flyers
  newStyleImage: '',
  editStyleImage: '',
  lastFlyerBlob: null,
  lastFlyerPromo: null
};

// ---- Call / WhatsApp helpers (single source: SALON_CONTACT in data.js) ----
function waNumberFor(rawPhone) {
  const digits = normalizePhoneClient(rawPhone);
  return digits.length === 8 ? `267${digits}` : digits;
}

function openWhatsApp(text = '', number = SALON_CONTACT.whatsapp) {
  const url = `https://wa.me/${number}${text ? `?text=${encodeURIComponent(text)}` : ''}`;
  window.open(url, '_blank', 'noopener');
}

function esc(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatPula(amount) {
  return `P${Math.round(Number(amount || 0)).toLocaleString('en-BW')}`;
}

// Renders a hairstyle photo, or a clean "photo coming soon" placeholder when
// the owner has not uploaded one yet (they add photos later via the admin panel).
function photoHtml(src, alt = '', cls = '') {
  const clsAttr = cls ? ` class="${cls}"` : '';
  if (src) {
    return `<img src="${esc(src)}" alt="${esc(alt)}"${clsAttr} loading="lazy" />`;
  }
  return `<div class="photo-placeholder"${clsAttr}>
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <rect x="3" y="5" width="18" height="14" rx="2.5" stroke="currentColor" stroke-width="1.5"/>
      <circle cx="9" cy="11" r="1.6" stroke="currentColor" stroke-width="1.5"/>
      <path d="M4.5 17.5l4.2-4 3 3 3.3-3.5 4.5 5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>
    </svg>
    <span>Photo coming soon</span>
  </div>`;
}

function getUpcomingDates(days = 14) {
  const out = [];
  const base = new Date();
  const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  for (let i = 0; i < days; i++) {
    const d = new Date(base);
    d.setDate(base.getDate() + i);
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    out.push({
      iso: `${yyyy}-${mm}-${dd}`,
      dayName: i === 0 ? 'Today' : i === 1 ? 'Tmrw' : dayNames[d.getDay()],
      dayNum: d.getDate(),
      month: monthNames[d.getMonth()]
    });
  }
  return out;
}

export function showToast(message) {
  const container = document.getElementById('toastContainer');
  if (!container) return;
  const el = document.createElement('div');
  el.className = 'toast-msg';
  el.textContent = message;
  container.appendChild(el);
  setTimeout(() => {
    el.style.opacity = '0';
    el.style.transition = 'opacity 180ms ease';
    setTimeout(() => el.remove(), 200);
  }, 2600);
}

// Opens a confirmation modal (used after adding a service, etc.).
function showConfirmModal({ title, message, confirmLabel = 'Done', onConfirm = null }) {
  const host = document.getElementById('confirmModalContent');
  if (!host) return;
  host.innerHTML = `
    <div class="confirm-modal-icon" aria-hidden="true">
      <svg viewBox="0 0 24 24" fill="none">
        <circle cx="12" cy="12" r="10" stroke="currentColor" stroke-width="1.6"/>
        <path d="M8 12.5l2.5 2.5L16 9.5" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
      </svg>
    </div>
    <h3 class="mb-8">${esc(title)}</h3>
    <p class="muted-text" style="text-align:center;">${esc(message)}</p>
    <button type="button" class="btn btn-primary full-width mt-14" id="confirmModalOkBtn">
      ${esc(confirmLabel)}
    </button>
  `;
  openModal('confirmModal');
  const okBtn = document.getElementById('confirmModalOkBtn');
  okBtn?.addEventListener('click', () => {
    closeModal('confirmModal');
    if (typeof onConfirm === 'function') onConfirm();
  });
}

/* ================= NAVIGATION & MODALS ================= */
// Client-facing sections that only appear after an account is created.
const CLIENT_ONLY_TABS = ['services', 'prices', 'book', 'messages'];

function updateClientNavVisibility() {
  const signedIn = store.isClient();
  document.querySelectorAll('.nav-link[data-tab], .bottom-tab[data-tab]').forEach((btn) => {
    const tab = btn.dataset.tab;
    if (CLIENT_ONLY_TABS.includes(tab)) {
      btn.classList.toggle('hidden', !signedIn);
    }
  });
}

function switchTab(tabId) {
  // Client sections require an account — signed-out visitors are sent to login.
  // (Owner/admin sessions also pass, since the owner uses Messages to reply.)
  if (CLIENT_ONLY_TABS.includes(tabId) && !store.isClient() && !store.isAdmin()) {
    switchTab('account');
    showToast('Please sign in or create your account first');
    return;
  }

  ui.activeTab = tabId;
  document.body.dataset.tab = tabId;
  document.querySelectorAll('.view').forEach((v) => {
    v.classList.toggle('active', v.id === `view-${tabId}`);
  });
  document.querySelectorAll('.nav-link[data-tab], .bottom-tab[data-tab]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.tab === tabId);
  });
  window.scrollTo({ top: 0, behavior: 'smooth' });

  if (tabId === 'messages') {
    syncHeaderContactLinks();
    store.markThreadRead('');
    renderMessenger();
    scrollChatBottom();
  }
  if (tabId === 'studio') {
    renderAdminView();
  }
  if (tabId === 'account') {
    renderAccountView();
  }
  if (tabId === 'settings') {
    renderSettingsView();
  }
}

function openModal(id) {
  document.getElementById(id)?.classList.remove('hidden');
}

function closeModal(id) {
  document.getElementById(id)?.classList.add('hidden');
}

function requireAdminAuth(callback) {
  if (store.isAdmin()) {
    if (typeof callback === 'function') callback();
    return true;
  }
  ui.pendingAdminCallback = typeof callback === 'function' ? callback : null;
  switchTab('studio');
  showToast('Sign in with your Admin phone number & password first');
  setTimeout(() => document.getElementById('adminPhoneInput')?.focus(), 100);
  return false;
}

/* ================= HEADER LIVE FEATURES ================= */
// Real salon opening hours (minutes from midnight). Sunday = closed.
// Mon–Fri 8:00am–6:00pm, Saturday 8:00am–5:00pm.
// These are the fallback defaults — the Settings section can override them
// at runtime via store.state.settings.hours ("HH:MM" strings per day).
const SALON_HOURS_MIN = {
  1: [480, 1080],
  2: [480, 1080],
  3: [480, 1080],
  4: [480, 1080],
  5: [480, 1080],
  6: [480, 1020]
};
const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

// Convert the settings hours object ("08:00"/"18:00" per day) into the
// minutes-from-midnight map the status logic uses. Falls back to defaults.
function getSalonHoursMin() {
  const s = store.state.settings?.hours;
  if (!s || typeof s !== 'object') return SALON_HOURS_MIN;
  const out = {};
  for (let d = 0; d <= 6; d++) {
    const day = s[d];
    if (!day || day.closed) continue;
    const open = String(day.open || '');
    const close = String(day.close || '');
    const om = /^(\d{1,2}):(\d{2})$/.exec(open);
    const cm = /^(\d{1,2}):(\d{2})$/.exec(close);
    if (!om || !cm) continue;
    const openMin = parseInt(om[1], 10) * 60 + parseInt(om[2], 10);
    const closeMin = parseInt(cm[1], 10) * 60 + parseInt(cm[2], 10);
    if (closeMin > openMin) out[d] = [openMin, closeMin];
  }
  return Object.keys(out).length ? out : SALON_HOURS_MIN;
}

// Keep the header Call / WhatsApp / Directions links in sync with settings.
function syncHeaderContactLinks() {
  const s = store.state.settings || {};
  const phone = String(s.phone || '72517904').replace(/\D/g, '');
  const wa = String(s.whatsapp || phone).replace(/\D/g, '');
  const call = document.getElementById('headerCallBtn');
  if (call) call.href = `tel:+267${phone}`;
  const waBtn = document.getElementById('headerWhatsappBtn');
  if (waBtn) {
    waBtn.href = `https://wa.me/267${wa}?text=${encodeURIComponent('Hi Nicole Beauty Parlour')}`;
  }
  const chip = document.getElementById('headerDirectionsChip');
  if (chip && s.address) {
    chip.href = `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(s.address)}`;
  }
}

function fmtClock(mins) {
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  const period = h < 12 ? 'am' : 'pm';
  const h12 = h % 12 || 12;
  return `${h12}${m === 0 ? ':00' : `:${String(m).padStart(2, '0')}`}${period}`;
}

function isoDate(d) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

// "2:30pm" → 14 * 60 + 30
function slotMinutes(time) {
  const m = /^(\d{1,2})(?::(\d{2}))?(am|pm)$/i.exec(String(time || '').trim());
  if (!m) return -1;
  let h = parseInt(m[1], 10) % 12;
  if (/pm/i.test(m[3])) h += 12;
  return h * 60 + (m[2] ? parseInt(m[2], 10) : 0);
}

// Half-hourly bookable slots from opening to closing (last slot starts 30 min before close).
function buildDaySlots(openMin, closeMin) {
  const slots = [];
  for (let t = openMin; t + 30 <= closeMin; t += 30) slots.push(fmtClock(t));
  return slots;
}

function isTimeBooked(dateIso, time) {
  return store.state.bookings.some(
    (b) => b.status !== 'Cancelled' && b.date === dateIso && b.time === time
  );
}

// Style name of the next booked appointment at/after the given slot (for context).
function nextStyleAfter(dateIso, time) {
  const t = slotMinutes(time);
  const upcoming = store.state.bookings
    .filter((b) => b.status !== 'Cancelled' && b.date === dateIso && slotMinutes(b.time) >= t)
    .sort((a, b) => slotMinutes(a.time) - slotMinutes(b.time));
  return upcoming.length ? upcoming[0].styleName : '';
}

// 1. Open/Closed status — computed from the real clock, never hardcoded.
function salonStatusInfo(now) {
  const HOURS = getSalonHoursMin();
  const hours = HOURS[now.getDay()];
  const mins = now.getHours() * 60 + now.getMinutes();

  if (!hours) {
    // Sunday (or a day set to closed) — next open is Monday 8:00am
    return { open: false, text: `Closed • Opens Monday ${fmtClock(HOURS[1][0])}` };
  }
  if (mins >= hours[0] && mins < hours[1]) {
    return { open: true, text: `Open Now • Closes ${fmtClock(hours[1])}` };
  }
  if (mins < hours[0]) {
    return { open: false, text: `Closed • Opens ${fmtClock(hours[0])} today` };
  }
  // After close — find the next working day
  for (let i = 1; i <= 7; i++) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + i);
    const h = HOURS[d.getDay()];
    if (h) {
      const when = i === 1 ? 'tomorrow' : DAY_NAMES[d.getDay()];
      return { open: false, text: `Closed • Opens ${fmtClock(h[0])} ${when}` };
    }
  }
  return { open: false, text: 'Closed' };
}

// 2. Next available booking slot (today, else the next working day).
function computeNextSlot(now) {
  const HOURS = getSalonHoursMin();
  const todayIso = isoDate(now);
  const todayHours = HOURS[now.getDay()];
  const nowMin = now.getHours() * 60 + now.getMinutes();

  if (todayHours && nowMin < todayHours[1]) {
    for (const t of buildDaySlots(todayHours[0], todayHours[1])) {
      if (slotMinutes(t) > nowMin && !isTimeBooked(todayIso, t)) {
        return { date: todayIso, time: t, when: 'today', styleName: nextStyleAfter(todayIso, t) };
      }
    }
  }
  for (let i = 1; i <= 7; i++) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + i);
    const h = HOURS[d.getDay()];
    if (!h) continue;
    const iso = isoDate(d);
    for (const t of buildDaySlots(h[0], h[1])) {
      if (!isTimeBooked(iso, t)) {
        return {
          date: iso,
          time: t,
          when: i === 1 ? 'Tomorrow' : DAY_NAMES[d.getDay()],
          styleName: nextStyleAfter(iso, t)
        };
      }
    }
  }
  return null;
}

function renderHeaderStatus() {
  const el = document.getElementById('headerOpenStatus');
  if (!el) return;
  const info = salonStatusInfo(new Date());
  el.className = `header-open-status ${info.open ? 'is-open' : 'is-closed'}`;
  el.innerHTML = `<span class="hdr-dot"></span>${esc(info.text)}`;
}

function renderHeaderNextSlot() {
  const btn = document.getElementById('headerNextSlotBtn');
  if (!btn) return;
  const slot = computeNextSlot(new Date());
  if (!slot) {
    btn.classList.add('hidden');
    btn.textContent = '';
    return;
  }
  const stylePart = slot.styleName ? ` • ${esc(slot.styleName)}` : '';
  btn.textContent =
    slot.when === 'today'
      ? `Next slot today: ${slot.time}${stylePart}`
      : `Next slot: ${slot.when} ${slot.time}${stylePart}`;
  btn.classList.remove('hidden');
}

// 4. My booking — shown only when the signed-in client has an upcoming appointment.
function renderHeaderMyBooking() {
  const wrap = document.getElementById('headerMyBooking');
  if (!wrap) return;
  if (!store.isClient()) {
    wrap.classList.add('hidden');
    wrap.innerHTML = '';
    return;
  }
  const upcoming = store.state.bookings
    .filter((b) => b.status !== 'Cancelled' && b.status !== 'Completed')
    .sort((a, b) => `${a.date} ${a.time}`.localeCompare(`${b.date} ${b.time}`));
  const next = upcoming[0];
  if (!next) {
    wrap.classList.add('hidden');
    wrap.innerHTML = '';
    return;
  }
  const dayName = DAY_NAMES[new Date(`${next.date}T00:00:00`).getDay()];
  wrap.classList.remove('hidden');
  wrap.innerHTML = `
    <span class="hmb-text">Your booking: ${dayName} ${esc(next.time)} - ${esc(next.styleName)}</span>
    <button type="button" class="header-mini-btn reschedule" data-hmb-reschedule="${esc(next.id)}">Reschedule</button>
    <button type="button" class="header-mini-btn cancel" data-hmb-cancel="${esc(next.id)}">Cancel</button>
  `;
  wrap.querySelectorAll('[data-hmb-reschedule]').forEach((b) =>
    b.addEventListener('click', () => switchTab('book'))
  );
  wrap.querySelectorAll('[data-hmb-cancel]').forEach((b) =>
    b.addEventListener('click', async () => {
      await store.updateBookingStatus(b.dataset.hmbCancel, { status: 'Cancelled' });
      showToast('Appointment cancelled & time slot released');
      renderHeaderMyBooking();
      renderHeaderNextSlot();
    })
  );
}

async function loadHeaderMyBooking() {
  if (!store.isClient()) {
    renderHeaderMyBooking();
    return;
  }
  const bookings = await store.fetchMyBookings();
  bookings.forEach((b) => {
    const i = store.state.bookings.findIndex((x) => x.id === b.id);
    if (i >= 0) store.state.bookings[i] = b;
    else store.state.bookings.push(b);
  });
  renderHeaderMyBooking();
}

function initHeaderFeatures() {
  syncHeaderContactLinks();
  renderHeaderStatus();
  renderHeaderNextSlot();
  loadHeaderMyBooking();

  document.getElementById('headerNextSlotBtn')?.addEventListener('click', () => {
    switchTab('book');
  });

  // Auto-refresh from the phone's real clock
  const tick = () => {
    renderHeaderStatus();
    renderHeaderNextSlot();
  };
  setInterval(tick, 30 * 1000);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) tick();
  });
}

/* ================= VIEW: SETTINGS ================= */
function settingsHoursRows() {
  const s = store.state.settings?.hours || {};
  const rows = [];
  for (let d = 0; d <= 6; d++) {
    const day = s[d] || {};
    rows.push({
      day: d,
      name: DAY_NAMES[d],
      closed: Boolean(day.closed),
      open: day.open || '08:00',
      close: day.close || '18:00'
    });
  }
  return rows;
}

function renderSettingsHoursGrid() {
  const grid = document.getElementById('settingsHoursGrid');
  if (!grid) return;
  grid.innerHTML = settingsHoursRows()
    .map(
      (r) => `
      <div class="settings-hour-row">
        <span class="settings-hour-day">${esc(r.name)}</span>
        <label class="settings-hour-check">
          <input type="checkbox" data-set-closed="${r.day}" ${r.closed ? 'checked' : ''} />
          <span>Closed</span>
        </label>
        <div class="settings-hour-times">
          <input
            type="time"
            class="input-text input-sm"
            data-set-open="${r.day}"
            value="${esc(r.open)}"
            ${r.closed ? 'disabled' : ''}
          />
          <span class="settings-hour-dash">–</span>
          <input
            type="time"
            class="input-text input-sm"
            data-set-close="${r.day}"
            value="${esc(r.close)}"
            ${r.closed ? 'disabled' : ''}
          />
        </div>
      </div>`
    )
    .join('');

  // Toggling "Closed" disables the time inputs for that day.
  grid.querySelectorAll('[data-set-closed]').forEach((cb) => {
    cb.addEventListener('change', () => {
      const d = cb.dataset.setClosed;
      grid.querySelectorAll(`[data-set-open="${d}"], [data-set-close="${d}"]`).forEach((inp) => {
        inp.disabled = cb.checked;
      });
    });
  });
}

function renderSettingsAccountBody() {
  const body = document.getElementById('settingsAccountBody');
  if (!body) return;
  if (store.isAdmin()) {
    const a = store.adminSession?.admin || {};
    body.innerHTML = `
      <div class="settings-account-line">
        <span class="muted-text">Owner account</span>
        <strong>${esc(a.name || 'Owner')} • +267 ${esc(a.phone || '')}</strong>
      </div>
      <div class="settings-account-line">
        <span class="muted-text">Admin access</span>
        <span>Hidden <code>#admin</code> route — no visible admin button.</span>
      </div>`;
    return;
  }
  if (store.isClient()) {
    const c = store.clientSession?.client || {};
    body.innerHTML = `
      <div class="settings-account-line">
        <span class="muted-text">Client account</span>
        <strong>${esc(c.name || 'Client')} • +267 ${esc(c.phone || '')}</strong>
      </div>
      <div class="settings-account-line">
        <span class="muted-text">Bookings</span>
        <span>Your appointments appear in the header and the Account section.</span>
      </div>`;
    return;
  }
  body.innerHTML = `
    <div class="settings-account-line">
      <span class="muted-text">Not signed in</span>
      <span>Create an account or sign in to manage your bookings.</span>
    </div>`;
}

function populateSettingsForm() {
  const s = store.state.settings || {};
  const setVal = (id, val) => {
    const el = document.getElementById(id);
    if (el) el.value = val ?? '';
  };
  setVal('setSalonNameInput', s.name);
  setVal('setSalonPhoneInput', s.phone);
  setVal('setSalonWhatsAppInput', s.whatsapp);
  setVal('setSalonAddressInput', s.address);
}

function updateSettingsEditMode() {
  const editable = store.isAdmin();
  document.querySelectorAll('#view-settings input, #view-settings select').forEach((el) => {
    el.disabled = !editable;
  });
  const badge = document.getElementById('settingsEditBadge');
  if (badge) badge.classList.toggle('hidden', !editable);
  const saveBtn = document.getElementById('settingsSaveBtn');
  if (saveBtn) saveBtn.disabled = !editable;
}

function renderSettingsView() {
  populateSettingsForm();
  renderSettingsHoursGrid();
  renderSettingsAccountBody();
  updateSettingsEditMode();
}

async function saveSettingsFromForm() {
  const msg = document.getElementById('settingsFeedbackMsg');
  const phone = String(document.getElementById('setSalonPhoneInput')?.value || '').replace(/\D/g, '');
  const whatsapp = String(document.getElementById('setSalonWhatsAppInput')?.value || '').replace(/\D/g, '');

  const hours = {};
  document.querySelectorAll('#settingsHoursGrid [data-set-closed]').forEach((cb) => {
    const d = Number(cb.dataset.setClosed);
    if (cb.checked) {
      hours[d] = { closed: true };
      return;
    }
    const open = document.querySelector(`#settingsHoursGrid [data-set-open="${d}"]`)?.value || '';
    const close = document.querySelector(`#settingsHoursGrid [data-set-close="${d}"]`)?.value || '';
    hours[d] = { open, close };
  });

  const patch = {
    name: document.getElementById('setSalonNameInput')?.value || '',
    phone,
    whatsapp,
    address: document.getElementById('setSalonAddressInput')?.value || '',
    hours
  };

  const result = await store.saveSettings(patch);
  if (msg) {
    msg.textContent = result.ok
      ? 'Settings saved — the header, call and WhatsApp buttons updated instantly.'
      : result.error;
    msg.classList.toggle('feedback-ok', result.ok);
    msg.classList.toggle('feedback-error', !result.ok);
  }
  if (result.ok) {
    showToast('Salon settings saved');
    syncHeaderContactLinks();
    renderHeaderStatus();
    renderHeaderNextSlot();
    renderSettingsView();
  }
}

/* ================= VIEW 1: SERVICES & DEALS ================= */
function renderDealsStrip() {
  const wrap = document.getElementById('activeDealsWrap');
  const row = document.getElementById('promoDealsRow');
  if (!wrap || !row) return;

  const activePromos = store.state.promotions.filter((p) => p.active);
  wrap.classList.toggle('hidden', activePromos.length === 0);
  if (!activePromos.length) return;

  row.innerHTML = activePromos
    .map(
      (p) => `
    <div class="deal-card">
      <div class="deal-info">
        <strong>${esc(p.title)} (${p.discountPercent}% OFF)</strong>
        <span>${esc(p.subtitle)}</span>
      </div>
      <button type="button" class="deal-code-btn" data-apply-promo="${esc(p.code)}">
        Use ${esc(p.code)}
      </button>
    </div>`
    )
    .join('');

  row.querySelectorAll('[data-apply-promo]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const promo = activePromos.find((x) => x.code === btn.dataset.applyPromo);
      if (!promo) return;
      ui.appliedPromo = promo;
      const inp = document.getElementById('bookPromoInput');
      if (inp) inp.value = promo.code;
      switchTab('book');
      renderBookingView();
      showToast(`Code ${promo.code} (${promo.discountPercent}% OFF) applied to booking`);
    });
  });
}

function renderServicesCatalog() {
  renderDealsStrip();

  const catStrip = document.getElementById('categoryStrip');
  if (catStrip) {
    catStrip.innerHTML = CATEGORIES.map((cat) => {
      const catId = typeof cat === 'object' ? cat.id : cat;
      const catLbl = typeof cat === 'object' ? cat.label : cat;
      return `<button type="button" class="cat-chip ${ui.selectedCategory === catId ? 'active' : ''}" data-cat="${esc(catId)}">${esc(catLbl)}</button>`;
    }).join('');
    catStrip.querySelectorAll('[data-cat]').forEach((btn) => {
      btn.addEventListener('click', () => {
        ui.selectedCategory = btn.dataset.cat;
        renderServicesCatalog();
      });
    });
  }

  document
    .getElementById('clearSearchBtn')
    ?.classList.toggle('hidden', ui.searchQuery.trim().length === 0);

  const q = ui.searchQuery.trim().toLowerCase();
  const visibleStyles = store.state.styles.filter((s) => s.active !== false);

  let items = visibleStyles.filter((s) => {
    if (ui.selectedCategory !== 'all' && s.category !== ui.selectedCategory) return false;
    if (!q) return true;
    const startP = calculateStylePrice(s, s.defaultSize, s.defaultLength);
    const hay = `${s.name} ${s.category} ${s.description || ''} ${s.badge || ''} p${startP}`.toLowerCase();
    return hay.includes(q);
  });

  if (ui.sortBy === 'price-asc') {
    items.sort(
      (a, b) =>
        calculateStylePrice(a, a.defaultSize, a.defaultLength) -
        calculateStylePrice(b, b.defaultSize, b.defaultLength)
    );
  } else if (ui.sortBy === 'price-desc') {
    items.sort(
      (a, b) =>
        calculateStylePrice(b, b.defaultSize, b.defaultLength) -
        calculateStylePrice(a, a.defaultSize, a.defaultLength)
    );
  } else {
    items.sort((a, b) => Number(Boolean(b.featured)) - Number(Boolean(a.featured)));
  }

  const countLbl = document.getElementById('servicesCountLabel');
  if (countLbl) {
    countLbl.textContent = `${items.length} service${items.length === 1 ? '' : 's'} available`;
  }

  const grid = document.getElementById('servicesGrid');
  if (!grid) return;

  if (!items.length) {
    grid.innerHTML = `
      <div class="card" style="grid-column:1/-1;text-align:center;">
        <p class="muted-text mb-12">No hairstyles match "${esc(ui.searchQuery)}".</p>
        <button type="button" class="btn btn-secondary btn-sm" id="resetCatalogFiltersBtn">Reset Filters</button>
      </div>`;
    document.getElementById('resetCatalogFiltersBtn')?.addEventListener('click', () => {
      ui.selectedCategory = 'all';
      ui.searchQuery = '';
      const inp = document.getElementById('serviceSearchInput');
      if (inp) inp.value = '';
      renderServicesCatalog();
    });
    return;
  }

  grid.innerHTML = items
    .map((s) => {
      const startPrice = calculateStylePrice(s, s.defaultSize, s.defaultLength);
      const priceHint = s.pricingMode === 'flat' ? 'Flat Rate' : 'Starting at';
      return `
      <article class="service-card">
        <div class="service-photo-wrap" data-open-detail="${esc(s.id)}">
          ${photoHtml(s.image, s.name)}
          ${s.badge ? `<span class="service-badge">${esc(s.badge)}</span>` : ''}
        </div>
        <div class="service-body">
          <div>
            <h3 class="service-title" data-open-detail="${esc(s.id)}">${esc(s.name)}</h3>
            <p class="service-meta">${esc(s.duration)} • ${esc(s.packs)}</p>
          </div>
          <div class="service-footer">
            <div class="service-price-col">
              <span>${priceHint}</span>
              <strong>${formatPula(startPrice)}</strong>
            </div>
          </div>
        </div>
      </article>`;
    })
    .join('');

  grid.querySelectorAll('[data-open-detail]').forEach((el) => {
    el.addEventListener('click', () => openServiceDetailModal(el.dataset.openDetail));
  });
}

function openServiceDetailModal(styleId) {
  const s = store.state.styles.find((x) => x.id === styleId);
  if (!s) return;
  ui.detailStyleId = s.id;
  ui.detailSize = s.defaultSize || 'medium';
  ui.detailLength = s.defaultLength || 'midback';
  renderServiceDetailModal();
  openModal('styleDetailModal');
}

function renderServiceDetailModal() {
  const host = document.getElementById('styleDetailContent');
  const s = store.state.styles.find((x) => x.id === ui.detailStyleId);
  if (!host || !s) return;

  const price = calculateStylePrice(s, ui.detailSize, ui.detailLength);

  host.innerHTML = `
    <div class="detail-modal-hero">
      ${photoHtml(s.image, s.name)}
      <div>
        <span class="tag-badge">${esc(s.category)}</span>
        <h3 style="margin:6px 0;">${esc(s.name)}</h3>
        <p class="muted-text">${esc(s.description || '')}</p>
        <div class="info-list">
          <div class="info-item"><span>Duration</span><strong>${esc(s.duration)}</strong></div>
          <div class="info-item"><span>Hair Packs</span><strong>${esc(s.packs)}</strong></div>
        </div>
      </div>
    </div>

    ${
      s.pricingMode !== 'flat'
        ? `
      <div class="form-row-2 mb-12">
        <div class="field">
          <label for="detailSizeSel">Braid Size</label>
          <select id="detailSizeSel" class="input-select">
            ${SIZE_OPTIONS.map((sz) => `<option value="${sz.id}" ${ui.detailSize === sz.id ? 'selected' : ''}>${esc(sz.label)}</option>`).join('')}
          </select>
        </div>
        <div class="field">
          <label for="detailLenSel">Braid Length</label>
          <select id="detailLenSel" class="input-select">
            ${LENGTH_OPTIONS.map((ln) => `<option value="${ln.id}" ${ui.detailLength === ln.id ? 'selected' : ''}>${esc(ln.label)}</option>`).join('')}
          </select>
        </div>
      </div>`
        : ''
    }

    <div class="form-row-2 single">
      <button type="button" class="btn btn-secondary full-width" id="detailAskChatBtn">
        Ask Salon About Style
      </button>
    </div>
  `;

  document.getElementById('detailSizeSel')?.addEventListener('change', (e) => {
    ui.detailSize = e.target.value;
    renderServiceDetailModal();
  });
  document.getElementById('detailLenSel')?.addEventListener('change', (e) => {
    ui.detailLength = e.target.value;
    renderServiceDetailModal();
  });
  document.getElementById('detailAskChatBtn')?.addEventListener('click', () => {
    closeModal('styleDetailModal');
    const msg = `Hi Nicole! I would like to ask about "${s.name}" (${ui.detailSize}, ${ui.detailLength} — ${formatPula(price)}).`;
    store.sendMessage({
      threadId: '',
      sender: 'client',
      senderName: 'Client',
      text: msg,
      image: s.image,
      styleName: s.name
    });
    switchTab('messages');
    triggerAutoSalonAssistant(msg, s.name);
  });
}

/* ================= VIEW 2: OFFICIAL PRICE LIST ================= */
function renderPricesView() {
  const matrix = getPriceMatrix();
  const sizeEntries = Object.entries(matrix);
  const lengthKeys = sizeEntries.length ? Object.keys(sizeEntries[0][1]) : [];

  const tbody = document.getElementById('priceMatrixBody');
  if (tbody) {
    tbody.innerHTML = sizeEntries
      .map(([sizeId, row]) => {
        const cells = lengthKeys
          .map(
            (len) =>
              `<td class="price-cell">${formatPula(row[len])}</td>`
          )
          .join('');
        return `
        <tr>
          <td><strong>${esc(sizeLabel(sizeId))}</strong></td>
          ${cells}
        </tr>`;
      })
      .join('');

  }

  const flatEl = document.getElementById('flatSpecialtyPrice');
  if (flatEl) flatEl.textContent = formatPula(SPECIALTY_FLAT_PRICE);

  renderHairstylesPrices();
}

// ================= ALL HAIRSTYLES & PRICES (JUMBO → SMALL) =================
// Renders one card per hairstyle with a photo placeholder (the owner adds
// photos later from the admin Services panel) and a full size × length
// price grid driven by the live matrix.
function renderHairstylesPrices() {
  const grid = document.getElementById('hairstylesPricesGrid');
  if (!grid) return;

  const matrix = getPriceMatrix();
  const sizeEntries = Object.entries(matrix);
  const lengthKeys = sizeEntries.length ? Object.keys(sizeEntries[0][1]) : [];

  const styles = store.state.styles.filter((s) => s.active !== false);
  if (!styles.length) {
    grid.innerHTML = `<p class="muted-text">No hairstyles added yet.</p>`;
    return;
  }

  grid.innerHTML = styles
    .map((s) => {
      const photo = photoHtml(s.image, s.name);

      const badgeHtml = s.badge ? `<span class="service-badge">${esc(s.badge)}</span>` : '';
      const meta = `${esc(s.category)} • ${esc(s.duration)} • ${esc(s.packs)}`;

      let priceBlock;
      if (s.pricingMode === 'flat') {
        const flat = Number(s.flatPrice || SPECIALTY_FLAT_PRICE);
        priceBlock = `
          <div class="hairstyle-flat-price">
            <div>
              <span class="muted-text">Flat Rate</span>
              <strong class="price-big">${formatPula(flat)}</strong>
            </div>
          </div>`;
      } else {
        const rows = sizeEntries
          .map(([sizeId, row]) => {
            const cells = lengthKeys
                .map(
                (len) =>
                  `<td class="price-cell">${formatPula(calculateStylePrice(s, sizeId, len))}</td>`
              )
              .join('');
            return `
            <tr>
              <td><strong>${esc(sizeLabel(sizeId))}</strong></td>
              ${cells}
            </tr>`;
          })
          .join('');

        priceBlock = `
          <div class="table-wrap">
            <table class="price-table hairstyle-price-table">
              <thead>
                <tr>
                  <th>Braid Size</th>
                  ${lengthKeys.map((len) => `<th>${esc(lengthLabel(len))}</th>`).join('')}
                </tr>
              </thead>
              <tbody>${rows}</tbody>
            </table>
          </div>`;
      }

      return `
        <article class="hairstyle-price-card">
          <div class="hairstyle-photo-wrap" data-open-detail="${esc(s.id)}">
            ${photo}
            ${badgeHtml}
          </div>
          <div class="hairstyle-body">
            <div>
              <h3 class="service-title" data-open-detail="${esc(s.id)}">${esc(s.name)}</h3>
              <p class="service-meta">${meta}</p>
            </div>
            ${priceBlock}
          </div>
        </article>`;
    })
    .join('');

  grid.querySelectorAll('[data-open-detail]').forEach((el) => {
    el.addEventListener('click', () => openServiceDetailModal(el.dataset.openDetail));
  });
}

// Map a size id to a human label (falls back to the raw id).
function sizeLabel(sizeId) {
  const found = SIZE_OPTIONS.find((s) => s.id === sizeId);
  return found ? found.label : sizeId;
}

// Map a length id to a human label (falls back to the raw id).
function lengthLabel(lenId) {
  const found = LENGTH_OPTIONS.find((l) => l.id === lenId);
  return found ? found.label : lenId;
}

/* ================= VIEW 3: BOOKING & SLOT AVAILABILITY ================= */
function jumpToBook(styleId, sizeId = 'medium', lengthId = 'midback') {
  // Clients must have an account to book a service: signed-out visitors are
  // routed to the login section first, then returned to booking after sign-in.
  if (!store.isClient()) {
    ui.pendingBookIntent = { styleId, sizeId: sizeId || 'medium', lengthId: lengthId || 'midback' };
    switchTab('account');
    showToast('Please sign in or create your account to book');
    return;
  }
  ui.bookStyleId = styleId;
  ui.bookSize = sizeId || 'medium';
  ui.bookLength = lengthId || 'midback';
  switchTab('book');
  renderBookingView();
}

function getBookingCalculation() {
  const availableStyles = store.state.styles.filter((s) => s.active !== false);
  const style =
    availableStyles.find((s) => s.id === ui.bookStyleId) ||
    availableStyles[0] ||
    store.state.styles[0] ||
    { id: ui.bookStyleId || '', name: 'Custom Style', image: '' };
  const basePrice = calculateStylePrice(style, ui.bookSize, ui.bookLength);
  const selectedAddOns = ADD_ONS.filter((a) => ui.bookAddOnIds.has(a.id));
  const addOnsTotal = selectedAddOns.reduce((sum, a) => sum + a.price, 0);
  const subtotal = basePrice + addOnsTotal;
  const discount = ui.appliedPromo
    ? Math.round(subtotal * (Number(ui.appliedPromo.discountPercent || 0) / 100))
    : 0;
  const total = Math.max(50, subtotal - discount);
  return { style, basePrice, selectedAddOns, addOnsTotal, subtotal, discount, total };
}

function ensureOpenTimeSlot() {
  if (store.isSlotBooked(ui.bookStylistId, ui.bookDate, ui.bookTime)) {
    const free = TIME_SLOTS.find((t) => !store.isSlotBooked(ui.bookStylistId, ui.bookDate, t));
    if (free) ui.bookTime = free;
  }
}

function renderBookingView() {
  const styles = store.state.styles.filter((s) => s.active !== false);
  if (!styles.some((s) => s.id === ui.bookStyleId) && styles[0]) {
    ui.bookStyleId = styles[0].id;
  }

  // Booking requires a client account — signed-out visitors see a sign-in gate.
  const bookingForm = document.getElementById('bookingForm');
  const bookingGrid = document.getElementById('bookingGrid');
  if (bookingGrid) {
    const signedIn = store.isClient();
    let gate = document.getElementById('bookSignInGate');
    if (!signedIn) {
      bookingForm?.classList.add('hidden');
      document.getElementById('bookSideStack')?.classList.add('hidden');
      if (!gate) {
        gate = document.createElement('div');
        gate.id = 'bookSignInGate';
        gate.className = 'signin-gate-card';
        gate.innerHTML = `
          <div class="signin-gate-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24" fill="none">
              <circle cx="12" cy="8" r="3.4" stroke="currentColor" stroke-width="1.6"/>
              <path d="M5.5 18.5c0-3.4 2.9-5.6 6.5-5.6s6.5 2.2 6.5 5.6" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>
            </svg>
          </div>
          <h3>Sign in to book your chair</h3>
          <p class="muted-text">
            Bookings are tied to your client account. Sign in or create an account to reserve your appointment.
          </p>
          <button type="button" class="btn btn-primary btn-lg" id="bookGoSignInBtn">
            Go to Sign In
          </button>`;
        bookingGrid.prepend(gate);
        document.getElementById('bookGoSignInBtn')?.addEventListener('click', () => {
          switchTab('account');
        });
      }
      return;
    }
    gate?.remove();
    bookingForm?.classList.remove('hidden');
  }

  // Signed-in clients book with their account identity — prefill & lock it.
  if (store.isClient()) {
    const client = store.clientSession?.client || {};
    const nameInp = document.getElementById('clientNameInput');
    const phoneInp = document.getElementById('clientPhoneInput');
    if (nameInp) {
      nameInp.value = client.name || '';
      nameInp.readOnly = true;
    }
    if (phoneInp) {
      phoneInp.value = client.phone || '';
      phoneInp.readOnly = true;
    }
  }

  ensureOpenTimeSlot();

  const { style, basePrice, addOnsTotal, discount, total } = getBookingCalculation();

  const styleSel = document.getElementById('bookStyleSelect');
  if (styleSel) {
    styleSel.innerHTML = styles
      .map(
        (s) =>
          `<option value="${esc(s.id)}" ${s.id === ui.bookStyleId ? 'selected' : ''}>${esc(s.name)} — ${formatPula(
            calculateStylePrice(s, s.defaultSize, s.defaultLength)
          )}</option>`
      )
      .join('');
  }

  const preview = document.getElementById('bookSelectedPreview');
  if (preview && style) {
    preview.innerHTML = `
      ${photoHtml(style.image, style.name, 'selected-service-photo')}
      <div style="flex:1">
        <strong style="display:block;">${esc(style.name)}</strong>
        <span class="muted-text">${esc(style.duration)} • Bring ${esc(style.packs)}</span>
      </div>
      <strong style="font-size:17px;color:var(--accent);">${formatPula(basePrice)}</strong>
    `;
  }

  const matrixWrap = document.getElementById('bookMatrixSelectors');
  if (matrixWrap) {
    matrixWrap.classList.toggle('hidden', style?.pricingMode === 'flat');
  }

  const sizeSel = document.getElementById('bookSizeSelect');
  if (sizeSel) {
    sizeSel.innerHTML = SIZE_OPTIONS.map(
      (sz) => `<option value="${sz.id}" ${ui.bookSize === sz.id ? 'selected' : ''}>${esc(sz.label)}</option>`
    ).join('');
  }

  const lenSel = document.getElementById('bookLengthSelect');
  if (lenSel) {
    lenSel.innerHTML = LENGTH_OPTIONS.map(
      (ln) => `<option value="${ln.id}" ${ui.bookLength === ln.id ? 'selected' : ''}>${esc(ln.label)}</option>`
    ).join('');
  }

  const colSel = document.getElementById('bookColorSelect');
  if (colSel) {
    colSel.innerHTML = HAIR_COLORS.map(
      (c) => `<option value="${c.id}" ${ui.bookColorId === c.id ? 'selected' : ''}>${esc(c.code)} — ${esc(c.name)}</option>`
    ).join('');
  }

  const stylistGrid = document.getElementById('bookStylistGrid');
  if (stylistGrid) {
    stylistGrid.innerHTML = STYLISTS.map(
      (st) => `
      <button type="button" class="braider-card ${ui.bookStylistId === st.id ? 'active' : ''}" data-bk-chair="${st.id}">
        <img src="${esc(st.avatar)}" alt="${esc(st.name)}" />
        <div>
          <strong>${esc(st.name)}</strong>
          <span>${esc(st.chair)} • ★ ${st.rating}</span>
        </div>
      </button>`
    ).join('');
    stylistGrid.querySelectorAll('[data-bk-chair]').forEach((b) => {
      b.addEventListener('click', () => {
        ui.bookStylistId = b.dataset.bkChair;
        renderBookingView();
      });
    });
  }

  const dateStrip = document.getElementById('bookDateStrip');
  if (dateStrip) {
    dateStrip.innerHTML = getUpcomingDates(14)
      .map(
        (d) => `
      <button type="button" class="date-btn ${ui.bookDate === d.iso ? 'active' : ''}" data-bk-date="${d.iso}">
        <span>${esc(d.dayName)}</span>
        <strong>${d.dayNum}</strong>
        <span>${esc(d.month)}</span>
      </button>`
      )
      .join('');
    dateStrip.querySelectorAll('[data-bk-date]').forEach((b) => {
      b.addEventListener('click', () => {
        ui.bookDate = b.dataset.bkDate;
        renderBookingView();
      });
    });
  }

  const slotsGrid = document.getElementById('bookSlotsGrid');
  if (slotsGrid) {
    slotsGrid.innerHTML = TIME_SLOTS.map((t) => {
      const taken = store.isSlotBooked(ui.bookStylistId, ui.bookDate, t);
      const isSelected = !taken && ui.bookTime === t;
      return `
        <button type="button" class="slot-btn ${isSelected ? 'active' : ''}" data-bk-slot="${t}" ${taken ? 'disabled title="Already booked"' : ''}>
          ${t}${taken ? ' • Booked' : ''}
        </button>`;
    }).join('');
    slotsGrid.querySelectorAll('[data-bk-slot]').forEach((b) => {
      b.addEventListener('click', () => {
        ui.bookTime = b.dataset.bkSlot;
        renderBookingView();
      });
    });
  }

  const addonsList = document.getElementById('bookAddonsList');
  if (addonsList) {
    addonsList.innerHTML = ADD_ONS.map((a) => {
      const on = ui.bookAddOnIds.has(a.id);
      return `
        <div class="addon-item ${on ? 'active' : ''}" data-bk-addon="${a.id}">
          <div>
            <strong style="font-size:13px;">${esc(a.name)}</strong>
            <span class="muted-inline"> • ${esc(a.tag)}</span>
          </div>
          <strong>+${formatPula(a.price)}</strong>
        </div>`;
    }).join('');
    addonsList.querySelectorAll('[data-bk-addon]').forEach((row) => {
      row.addEventListener('click', () => {
        const id = row.dataset.bkAddon;
        if (ui.bookAddOnIds.has(id)) ui.bookAddOnIds.delete(id);
        else ui.bookAddOnIds.add(id);
        renderBookingView();
      });
    });
  }

  const promoMsg = document.getElementById('promoFeedbackText');
  if (promoMsg) {
    promoMsg.textContent = ui.appliedPromo
      ? `Promo applied: ${ui.appliedPromo.code} (${ui.appliedPromo.discountPercent}% OFF)`
      : '';
  }

  const sumRows = document.getElementById('bookingSummaryRows');
  if (sumRows) {
    sumRows.innerHTML = `
      <div class="sum-row"><span>Service Price</span><strong>${formatPula(basePrice)}</strong></div>
      ${addOnsTotal ? `<div class="sum-row"><span>Selected Extras</span><strong>+${formatPula(addOnsTotal)}</strong></div>` : ''}
      ${discount ? `<div class="sum-row" style="color:var(--success)"><span>Discount (${esc(ui.appliedPromo.code)})</span><strong>-${formatPula(discount)}</strong></div>` : ''}
      <div class="sum-row total"><span>Total Amount</span><strong>${formatPula(total)}</strong></div>
    `;
  }

  renderClientBookingsLookup();
}

function renderClientBookingsLookup() {
  const listEl = document.getElementById('clientBookingsList');
  const lookupInp = document.getElementById('lookupPhoneInput');
  if (!listEl) return;

  if (!ui.lookupPhone) {
    const saved = store.getSavedClientPhone();
    if (saved) {
      ui.lookupPhone = saved;
      if (lookupInp && !lookupInp.value) lookupInp.value = saved;
    }
  }

  const cleanLookup = normalizePhoneClient(ui.lookupPhone);
  if (!cleanLookup) {
    listEl.innerHTML = `<p class="muted-text">Enter your phone number above to look up your appointments.</p>`;
    return;
  }

  const matches = store.state.bookings.filter(
    (b) => normalizePhoneClient(b.clientPhone) === cleanLookup
  );

  if (!matches.length) {
    listEl.innerHTML = `<p class="muted-text">No bookings found for "${esc(ui.lookupPhone)}".</p>`;
    return;
  }

  listEl.innerHTML = matches
    .map(
      (b) => `
      <div class="client-bk-card">
        <div class="client-bk-head">
          <strong>${esc(b.id)}</strong>
          <span class="status-pill status-${getStatusSlug(b.status)}">${esc(b.status)}</span>
        </div>
        <div>
          <strong style="display:block;font-size:13.5px;">${esc(b.styleName)}</strong>
          <span class="muted-text">${esc(b.date)} at ${esc(b.time)} • ${esc(b.stylistName)} • ${formatPula(b.total)}</span>
        </div>
        <div class="form-row-2">
          <button type="button" class="btn btn-secondary btn-sm" data-open-receipt="${esc(b.id)}">Receipt</button>
          ${
            b.status !== 'Cancelled' && b.status !== 'Completed'
              ? `<button type="button" class="btn btn-danger-outline btn-sm" data-cancel-bk="${esc(b.id)}">Cancel</button>`
              : `<button type="button" class="btn btn-secondary btn-sm" data-msg-booking="${esc(b.id)}">Message</button>`
          }
        </div>
      </div>`
    )
    .join('');

  listEl.querySelectorAll('[data-open-receipt]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const bk = store.state.bookings.find((x) => x.id === btn.dataset.openReceipt);
      if (bk) openReceiptModal(bk);
    });
  });
  listEl.querySelectorAll('[data-cancel-bk]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      await store.updateBookingStatus(btn.dataset.cancelBk, { status: 'Cancelled' });
      showToast('Appointment cancelled & time slot released');
    });
  });
  listEl.querySelectorAll('[data-msg-booking]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const bk = store.state.bookings.find((x) => x.id === btn.dataset.msgBooking);
      if (!bk) return;
      switchTab('messages');
      const input = document.getElementById('chatMessageInput');
      if (input) {
        input.value = `Hi Nicole! I have a question about my appointment ${bk.id} (${bk.styleName} on ${bk.date}).`;
        input.focus();
      }
    });
  });
}

function openReceiptModal(bk) {
  const host = document.getElementById('bookingPassContent');
  if (!host) return;

  const receiptText = `Hello Nicole Beauty Parlour! Confirming my appointment ${bk.id}:
• Service: ${bk.styleName} (${bk.sizeLabel || 'Medium'}, ${bk.lengthLabel || 'Midback'})
• Shade: ${bk.hairColor || '#1B'}
• Braider: ${bk.stylistName}
• Date & Time: ${bk.date} at ${bk.time}
• Total: P${bk.total}`;

  host.innerHTML = `
    <h3 class="mb-12">Booking Confirmation</h3>
    <div class="receipt-box">
      <div class="receipt-head">
        <img src="/images/nicole-wordmark-light.png" alt="Nicole Beauty Parlour" />
        <span class="status-pill status-${getStatusSlug(bk.status)}">${esc(bk.id)} • ${esc(bk.status)}</span>
      </div>
      <div class="receipt-grid">
        <div><span>Client</span><strong>${esc(bk.clientName)}</strong></div>
        <div><span>Phone</span><strong>${esc(bk.clientPhone)}</strong></div>
        <div><span>Service</span><strong>${esc(bk.styleName)}</strong></div>
        <div><span>Size &amp; Length</span><strong>${esc(bk.sizeLabel || 'Standard')} • ${esc(bk.lengthLabel || '')}</strong></div>
        <div><span>Braider</span><strong>${esc(bk.stylistName)}</strong></div>
        <div><span>Date &amp; Time</span><strong>${esc(bk.date)} • ${esc(bk.time)}</strong></div>
        <div><span>Total Price</span><strong>${formatPula(bk.total)}</strong></div>
      </div>
    </div>

    <div class="form-row-2 mt-14">
      <div class="fab-stack">
        <button type="button" class="btn btn-primary full-width" id="receiptMessageBtn">
          Message Salon in App
        </button>
        <button type="button" class="btn btn-whatsapp full-width" id="receiptWhatsAppBtn">
          ${store.isAdmin() ? 'WhatsApp the Client' : 'WhatsApp the Salon'}
        </button>
        <button type="button" class="btn btn-secondary full-width" id="closeReceiptDoneBtn">
          Done
        </button>
      </div>
    </div>
  `;

  document.getElementById('closeReceiptDoneBtn')?.addEventListener('click', () => {
    closeModal('bookingPassModal');
  });
  document.getElementById('receiptMessageBtn')?.addEventListener('click', () => {
    closeModal('bookingPassModal');
    switchTab('messages');
    const input = document.getElementById('chatMessageInput');
    if (input) {
      input.value = receiptText;
      input.focus();
    }
  });
  document.getElementById('receiptWhatsAppBtn')?.addEventListener('click', () => {
    const variant = `${bk.sizeLabel || 'Standard'}${bk.lengthLabel ? `, ${bk.lengthLabel}` : ''}`;
    const text = `Booking ${bk.id}: ${bk.styleName} (${variant}) — ${formatPula(bk.total)}. Date: ${bk.date} at ${bk.time}.`;
    if (store.isAdmin() && bk.clientPhone) {
      openWhatsApp(text, waNumberFor(bk.clientPhone));
    } else {
      openWhatsApp(text);
    }
    closeModal('bookingPassModal');
  });
  openModal('bookingPassModal');
}

/* ================= VIEW 4: DIRECT SALON CHAT ================= */
function scrollChatBottom() {
  const el = document.getElementById('chatMessagesStream');
  if (el) el.scrollTop = el.scrollHeight;
}

function triggerAutoSalonAssistant(userText, styleName = '') {
  setTimeout(() => {
    const reply = store.generateLocalSalonReply(userText, styleName);
    store.sendMessage({
      threadId: '',
      sender: 'salon',
      senderName: 'Nicole',
      text: reply
    });
    scrollChatBottom();
  }, 550);
}

function renderMessenger() {
  const unlocked = store.isAdmin();
  if (!unlocked) ui.senderMode = 'client';

  document.getElementById('roleModeSwitchWrap')?.classList.toggle('hidden', !unlocked);
  document.getElementById('chatOwnerModeTag')?.classList.toggle('hidden', ui.senderMode !== 'salon');
  document.getElementById('modeClientBtn')?.classList.toggle('active', ui.senderMode === 'client');
  document.getElementById('modeSalonBtn')?.classList.toggle('active', ui.senderMode === 'salon');

  const input = document.getElementById('chatMessageInput');
  if (input) {
    input.placeholder =
      ui.senderMode === 'salon'
        ? 'Reply to client as Nicole Beauty Parlour...'
        : 'Ask about prices, hair packs, or send a reference hairstyle photo...';
  }

  const thread =
    store.state.threads.find((t) => t.id === '') || store.state.threads[0];
  const stream = document.getElementById('chatMessagesStream');
  if (stream && thread) {
    stream.innerHTML = thread.messages
      .map((m) => {
        const fromClient = m.sender === 'client';
        return `
          <div class="msg-row ${fromClient ? 'from-client' : 'from-salon'}">
            <div class="msg-bubble">
              ${m.image ? `<img src="${esc(m.image)}" alt="Attachment" />` : ''}
              <div>${esc(m.text)}</div>
            </div>
            <span class="msg-meta">${esc(m.senderName || (fromClient ? 'Client' : 'Nicole'))} • ${esc(m.timestamp || '')}</span>
          </div>`;
      })
      .join('');
  }

  const unread = store.state.threads.reduce((sum, t) => sum + Number(t.unread || 0), 0);
  ['navUnreadBadge', 'desktopUnreadBadge'].forEach((id) => {
    const el = document.getElementById(id);
    if (el) {
      el.textContent = String(unread);
      el.classList.toggle('hidden', unread === 0);
    }
  });
}

/* ================= VIEW 5: PROTECTED ADMIN PANEL ================= */
function getStatusSlug(status = '') {
  const s = status.toLowerCase();
  if (s.includes('chair')) return 'inchair';
  if (s.includes('complete')) return 'completed';
  if (s.includes('cancel')) return 'cancelled';
  return 'confirmed';
}

function syncAdminAuthUi() {
  const unlocked = store.isAdmin();
  document.getElementById('adminLoginGate')?.classList.toggle('hidden', unlocked);
  document.getElementById('adminUnlockedSuite')?.classList.toggle('hidden', !unlocked);

  const dockDot = document.getElementById('adminDockBadge');
  dockDot?.classList.toggle('unlocked', unlocked);

  if (unlocked && store.adminSession?.admin) {
    const adm = store.adminSession.admin;
    const badge = document.getElementById('adminIdentityBadge');
    if (badge) badge.textContent = `${adm.name || 'Nicole'} • ${adm.phone || SALON_CONTACT.display}`;
    const nm = document.getElementById('credOwnerNameInput');
    const ph = document.getElementById('credNewPhoneInput');
    if (nm && !nm.value) nm.value = adm.name || '';
    if (ph && !ph.value) ph.value = adm.phone || SALON_CONTACT.phoneIntl;
  }
}

function renderAdminView() {
  syncAdminAuthUi();
  if (!store.isAdmin()) return;

  document.querySelectorAll('.admin-tab[data-admin-pane]').forEach((b) => {
    b.classList.toggle('active', b.dataset.adminPane === ui.adminPane);
  });
  document.querySelectorAll('.admin-pane').forEach((p) => {
    p.classList.toggle('hidden', p.id !== `admin-pane-${ui.adminPane}`);
  });

  const styles = store.state.styles;
  const promos = store.state.promotions;
  const bookings = store.state.bookings;
  const activeBookings = bookings.filter((b) => b.status !== 'Cancelled');

  const bookedVolume = activeBookings.reduce((s, b) => s + Number(b.total || 0), 0);
  const completedRevenue = bookings
    .filter((b) => b.status === 'Completed')
    .reduce((s, b) => s + Number(b.total || 0), 0);
  const completedCount = bookings.filter((b) => b.status === 'Completed').length;

  const setText = (id, v) => {
    const el = document.getElementById(id);
    if (el) el.textContent = String(v);
  };
  setText('adminTabBookingsCount', bookings.length);
  setText('adminTabStylesCount', styles.length);

  // KPIs
  const kpiEl = document.getElementById('studioStatsGrid');
  if (kpiEl) {
    kpiEl.innerHTML = `
      <div class="kpi-card">
        <span>Active Appointments</span>
        <strong>${activeBookings.length}</strong>
        <small>${bookings.filter((b) => b.status === 'In Chair').length} currently in chair</small>
      </div>
      <div class="kpi-card">
        <span>Total Booked Value</span>
        <strong>${formatPula(bookedVolume)}</strong>
        <small>Completed: ${formatPula(completedRevenue)}</small>
      </div>
      <div class="kpi-card">
        <span>Completed Appointments</span>
        <strong style="color:var(--success)">${completedCount}</strong>
        <small>Revenue from completed: ${formatPula(completedRevenue)}</small>
      </div>
      <div class="kpi-card">
        <span>Active Services</span>
        <strong>${styles.filter((s) => s.active !== false).length} / ${styles.length}</strong>
        <small>${promos.filter((p) => p.active).length} active promo codes</small>
      </div>
    `;
  }

  // Pane 1: Upcoming Schedule & Braider Workload
  const recentEl = document.getElementById('adminRecentBookingsPreview');
  if (recentEl) {
    const upcoming = activeBookings.slice(0, 6);
    recentEl.innerHTML = upcoming.length
      ? upcoming
          .map(
            (bk) => `
        <div class="admin-row">
          <div class="admin-row-main">
            ${photoHtml(bk.styleImage, bk.styleName, 'admin-row-photo')}
            <div>
              <strong>${esc(bk.clientName)} • ${esc(bk.date)} at ${esc(bk.time)}</strong>
              <span>${esc(bk.styleName)} • ${esc(bk.stylistName)} • ${formatPula(bk.total)}</span>
            </div>
          </div>
          <span class="status-pill status-${getStatusSlug(bk.status)}">${esc(bk.status)}</span>
        </div>`
          )
          .join('')
      : `<p class="muted-text">No upcoming bookings yet.</p>`;
  }

  const workloadEl = document.getElementById('adminChairAnalytics');
  if (workloadEl) {
    const maxRev = Math.max(
      400,
      ...STYLISTS.map((st) =>
        activeBookings
          .filter((b) => b.stylistId === st.id)
          .reduce((s, b) => s + Number(b.total || 0), 0)
      )
    );
    workloadEl.innerHTML = STYLISTS.map((st) => {
      const list = activeBookings.filter((b) => b.stylistId === st.id);
      const rev = list.reduce((s, b) => s + Number(b.total || 0), 0);
      const pct = Math.min(100, Math.max(8, Math.round((rev / maxRev) * 100)));
      return `
        <div class="workload-card">
          <div class="workload-top">
            <strong>${esc(st.chair)} • ${esc(st.name)}</strong>
            <strong>${formatPula(rev)}</strong>
          </div>
          <div class="workload-bar"><div class="workload-fill" style="width:${pct}%"></div></div>
          <span class="muted-text">${list.length} appointment${list.length === 1 ? '' : 's'} • ${esc(st.specialty)}</span>
        </div>`;
    }).join('');
  }

  // Pane 2: Bookings Tracker
  const bkListEl = document.getElementById('studioBookingsList');
  if (bkListEl) {
    const bq = ui.adminBookingQuery.trim().toLowerCase();
    const filtered = bookings.filter((bk) => {
      if (ui.adminBookingStatus !== 'All' && bk.status !== ui.adminBookingStatus) return false;
      if (!bq) return true;
      return (
        (bk.clientName || '').toLowerCase().includes(bq) ||
        (bk.clientPhone || '').toLowerCase().includes(bq) ||
        (bk.id || '').toLowerCase().includes(bq) ||
        (bk.styleName || '').toLowerCase().includes(bq)
      );
    });

    bkListEl.innerHTML = filtered.length
      ? filtered
          .map((bk) => {
            return `
          <div class="admin-row">
            <div class="admin-row-main">
              ${photoHtml(bk.styleImage, bk.styleName, 'admin-row-photo')}
              <div>
                <strong>${esc(bk.clientName)} (${esc(bk.clientPhone || 'Walk-in')}) • ${esc(bk.id)}</strong>
                <span>${esc(bk.styleName)} • ${esc(bk.date)} ${esc(bk.time)} • ${esc(bk.stylistName)} • <strong>${formatPula(bk.total)}</strong></span>
              </div>
            </div>
            <div class="admin-row-actions">
              <select class="input-select input-sm" style="width:130px" data-status-sel="${esc(bk.id)}">
                ${['Confirmed', 'In Chair', 'Completed', 'Cancelled']
                  .map((st) => `<option value="${st}" ${bk.status === st ? 'selected' : ''}>${st}</option>`)
                  .join('')}
              </select>
              <button type="button" class="btn btn-secondary btn-sm" data-admin-receipt="${esc(bk.id)}">Receipt</button>
              <button type="button" class="btn btn-primary btn-sm" data-admin-msg="${esc(bk.id)}">Message</button>
            </div>
          </div>`;
          })
          .join('')
      : `<p class="muted-text">No bookings match your search.</p>`;

    bkListEl.querySelectorAll('[data-admin-msg]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const bk = bookings.find((x) => x.id === btn.dataset.adminMsg);
        if (!bk) return;
        switchTab('messages');
        ui.senderMode = 'salon';
        renderMessenger();
        const input = document.getElementById('chatMessageInput');
        if (input) {
          input.value = `Hello ${bk.clientName}, Nicole Beauty Parlour here regarding your booking ${bk.id} (${bk.styleName} on ${bk.date} at ${bk.time}).`;
          input.focus();
        }
      });
    });
    bkListEl.querySelectorAll('[data-status-sel]').forEach((sel) => {
      sel.addEventListener('change', async (e) => {
        await store.updateBookingStatus(sel.dataset.statusSel, { status: e.target.value });
        showToast(`Status updated to ${e.target.value}`);
      });
    });
    bkListEl.querySelectorAll('[data-admin-receipt]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const bk = bookings.find((x) => x.id === btn.dataset.adminReceipt);
        if (bk) openReceiptModal(bk);
      });
    });
  }

  // Pane 3: Services & Prices Editor
  const stListEl = document.getElementById('studioStylesList');
  if (stListEl) {
    const sq = ui.adminStyleQuery.trim().toLowerCase();
    const filteredStyles = styles.filter(
      (s) => !sq || s.name.toLowerCase().includes(sq) || (s.category || '').toLowerCase().includes(sq)
    );

    stListEl.innerHTML = filteredStyles
      .map((s) => {
        const isAvailable = s.active !== false;
        const p = calculateStylePrice(s, s.defaultSize, s.defaultLength);
        return `
        <div class="admin-row">
          <div class="admin-row-main">
            ${photoHtml(s.image, s.name, 'admin-row-photo')}
            <div>
              <strong>${esc(s.name)} ${!isAvailable ? '(Hidden)' : ''}</strong>
              <span>${esc(s.category)} • ${s.pricingMode === 'flat' ? `Flat ${formatPula(p)}` : `From ${formatPula(p)}`} • ${esc(s.duration)} • ${esc(s.packs)}</span>
            </div>
          </div>
          <div class="admin-row-actions">
            <button type="button" class="btn btn-secondary btn-sm" data-toggle-style-vis="${esc(s.id)}">
              ${isAvailable ? 'Hide' : 'Show'}
            </button>
            <button type="button" class="btn btn-secondary btn-sm" data-edit-style="${esc(s.id)}">
              Edit Price
            </button>
            <button type="button" class="btn btn-danger-outline btn-sm" data-del-style="${esc(s.id)}">
              Delete
            </button>
          </div>
        </div>`;
      })
      .join('');

    stListEl.querySelectorAll('[data-toggle-style-vis]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const st = styles.find((x) => x.id === btn.dataset.toggleStyleVis);
        if (!st) return;
        const next = st.active === false;
        await store.updateStyle(st.id, { active: next });
        showToast(next ? 'Service visible to clients' : 'Service hidden from public catalog');
      });
    });
    stListEl.querySelectorAll('[data-edit-style]').forEach((btn) => {
      btn.addEventListener('click', () => openEditStyleModal(btn.dataset.editStyle));
    });
    stListEl.querySelectorAll('[data-del-style]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        if (styles.length <= 2) {
          showToast('Keep at least 2 services in catalog');
          return;
        }
        await store.deleteStyle(btn.dataset.delStyle);
        showToast('Service deleted');
      });
    });
  }

  // Pane 4: Auto-built Client CRM Directory & Live Inbox
  const crmEl = document.getElementById('adminClientsDirectory');
  if (crmEl) {
    const clientMap = new Map();
    bookings.forEach((b) => {
      const key = normalizePhoneClient(b.clientPhone) || b.clientName;
      if (!key) return;
      const existing = clientMap.get(key) || {
        name: b.clientName,
        phone: b.clientPhone || '',
        visits: 0,
        spent: 0,
        lastStyle: b.styleName
      };
      if (b.status !== 'Cancelled') {
        existing.visits += 1;
        existing.spent += Number(b.total || 0);
      }
      clientMap.set(key, existing);
    });

    const clients = Array.from(clientMap.values()).sort((a, b) => b.spent - a.spent);
    crmEl.innerHTML = clients.length
      ? clients
          .map((c, idx) => {
            return `
          <div class="admin-row">
            <div>
              <strong style="display:block;">${esc(c.name)}</strong>
              <span class="muted-text">${esc(c.phone)} • ${c.visits} visit${c.visits === 1 ? '' : 's'} • Total: <strong>${formatPula(c.spent)}</strong></span>
            </div>
            <div class="admin-row-actions">
              <button type="button" class="btn btn-primary btn-sm" data-crm-msg="${idx}">Message</button>
            </div>
          </div>`;
          })
          .join('')
      : `<p class="muted-text">Client profiles appear automatically as appointments are booked.</p>`;

    crmEl.querySelectorAll('[data-crm-msg]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const c = clients[Number(btn.dataset.crmMsg)];
        if (!c) return;
        switchTab('messages');
        ui.senderMode = 'salon';
        renderMessenger();
        const input = document.getElementById('chatMessageInput');
        if (input) {
          input.value = `Hello ${c.name}, Nicole Beauty Parlour here. How can we help you with your next appointment?`;
          input.focus();
        }
      });
    });
  }

  const inboxEl = document.getElementById('adminInboxSummary');
  if (inboxEl) {
    const thread = store.state.threads.find((t) => t.id === '') || store.state.threads[0];
    const recentMsgs = (thread?.messages || []).slice(-4).reverse();
    inboxEl.innerHTML = recentMsgs
      .map(
        (m) => `
      <div class="admin-row">
        <div>
          <strong style="display:block;font-size:13px;">${esc(m.senderName || m.sender)} • ${esc(m.timestamp || '')}</strong>
          <span class="muted-text">${esc((m.text || '').slice(0, 85))}</span>
        </div>
      </div>`
      )
      .join('');
  }

  // Pane 5: Promos & Flyer Studio
  const promoSel = document.getElementById('promoStyleSelect');
  if (promoSel) {
    promoSel.innerHTML = styles
      .map((s) => `<option value="${esc(s.id)}">${esc(s.name)}</option>`)
      .join('');
  }

  const promosEl = document.getElementById('studioPromosList');
  if (promosEl) {
    promosEl.innerHTML = promos
      .map(
        (p) => `
      <div class="admin-row">
        <div class="admin-row-main">
          ${photoHtml(p.image, p.title, 'admin-row-photo')}
          <div>
            <strong>${esc(p.title)} (${esc(p.code)})</strong>
            <span>${p.discountPercent}% OFF • ${p.active ? 'Active' : 'Paused'}</span>
          </div>
        </div>
        <div class="admin-row-actions">
          <button type="button" class="btn btn-secondary btn-sm" data-flyer-promo="${esc(p.id)}">Flyer</button>
          <button type="button" class="btn btn-secondary btn-sm" data-toggle-promo="${esc(p.id)}">${p.active ? 'Pause' : 'Activate'}</button>
          <button type="button" class="btn btn-danger-outline btn-sm" data-del-promo="${esc(p.id)}">Delete</button>
        </div>
      </div>`
      )
      .join('');

    promosEl.querySelectorAll('[data-flyer-promo]').forEach((b) => {
      b.addEventListener('click', () => {
        const pr = promos.find((x) => x.id === b.dataset.flyerPromo);
        if (pr) openFlyerModal(pr);
      });
    });
    promosEl.querySelectorAll('[data-toggle-promo]').forEach((b) => {
      b.addEventListener('click', async () => {
        await store.togglePromotion(b.dataset.togglePromo);
        showToast('Promo updated');
      });
    });
    promosEl.querySelectorAll('[data-del-promo]').forEach((b) => {
      b.addEventListener('click', async () => {
        await store.deletePromotion(b.dataset.delPromo);
        showToast('Promo deleted');
      });
    });
  }

  // Pane 3B: Braid Size × Length Price Matrix Editor
  renderMatrixEditor();
}

function renderMatrixEditor() {
  const sizeInput = document.getElementById('matrixSizeInput');
  const lengthInput = document.getElementById('matrixLengthInput');
  const thead = document.querySelector('#matrixEditTable thead');
  const tbody = document.getElementById('matrixEditBody');
  const statusEl = document.getElementById('matrixSaveStatus');
  if (!sizeInput || !lengthInput || !thead || !tbody) return;

  const matrix = getPriceMatrix();
  const sizeEntries = Object.entries(matrix);
  const lengthKeys = sizeEntries.length ? Object.keys(sizeEntries[0][1]) : [];

  // Size names textarea — one label per line, indexed by size key.
  sizeInput.value = sizeEntries.map(([id]) => sizeLabel(id)).join('\n');
  // Length names textarea — one label per line, indexed by length key.
  lengthInput.value = lengthKeys.map((k) => lengthLabel(k)).join('\n');

  // Build the edit table header (length labels).
  thead.innerHTML = `
    <tr>
      <th>Braid Size</th>
      ${lengthKeys.map((k) => `<th>${esc(lengthLabel(k))}</th>`).join('')}
    </tr>`;

  // Build editable price cells.
  tbody.innerHTML = sizeEntries
    .map(
      ([sizeId, row]) => `
      <tr>
        <td><strong>${esc(sizeLabel(sizeId))}</strong></td>
        ${lengthKeys
          .map(
            (len) =>
              `<td><input type="number" class="input-text matrix-price-input" data-size="${esc(sizeId)}" data-length="${esc(len)}" min="0" max="5000" value="${Number(row[len] || 0)}" /></td>`
          )
          .join('')}
      </tr>`
    )
    .join('');
}

function saveMatrixEditor() {
  if (!requireAdminAuth()) return;
  const sizeInput = document.getElementById('matrixSizeInput');
  const lengthInput = document.getElementById('matrixLengthInput');
  const tbody = document.getElementById('matrixEditBody');
  const statusEl = document.getElementById('matrixSaveStatus');
  if (!sizeInput || !lengthInput || !tbody) return;

  const sizeLabels = sizeInput.value.split('\n').map((s) => s.trim()).filter(Boolean);
  const lengthLabels = lengthInput.value.split('\n').map((s) => s.trim()).filter(Boolean);

  // Gather current matrix from the table inputs, keyed by current size/length ids.
  const matrix = {};
  tbody.querySelectorAll('.matrix-price-input').forEach((inp) => {
    const sizeId = inp.dataset.size;
    const len = inp.dataset.length;
    const val = Math.max(0, Math.round(Number(inp.value) || 0));
    if (!matrix[sizeId]) matrix[sizeId] = {};
    matrix[sizeId][len] = val;
  });

  // Re-key the matrix to the new size labels and length labels (preserves order).
  const currentSizeIds = Object.keys(matrix);
  const currentLenIds = currentSizeIds.length ? Object.keys(matrix[currentSizeIds[0]]) : [];
  const newMatrix = {};
  sizeLabels.forEach((label, i) => {
    const srcId = currentSizeIds[i];
    newMatrix[label] = {};
    lengthLabels.forEach((ll, j) => {
      const srcLen = currentLenIds[j];
      newMatrix[label][ll] = srcId && matrix[srcId] ? Number(matrix[srcId][srcLen] || 0) : 0;
    });
  });

  store
    .updateMatrix(newMatrix)
    .then(() => {
      if (statusEl) {
        statusEl.textContent = '✓ Matrix saved — live on the Price List.';
        statusEl.style.color = 'var(--success)';
      }
      showToast('Price matrix saved');
      renderAll();
    })
    .catch(() => {
      if (statusEl) {
        statusEl.textContent = 'Saved locally (server unreachable).';
        statusEl.style.color = 'var(--text-muted)';
      }
    });
}

function openEditStyleModal(styleId) {
  const s = store.state.styles.find((x) => x.id === styleId);
  if (!s) return;
  const setVal = (id, val) => {
    const el = document.getElementById(id);
    if (el) el.value = val;
  };
  setVal('editStyleIdInput', s.id);
  setVal('editStyleNameInput', s.name || '');
  setVal('editStyleCategorySelect', s.category || 'Knotless');
  setVal('editStyleBadgeInput', s.badge || '');
  setVal('editStylePricingMode', s.pricingMode || 'matrix');
  setVal(
    'editStyleFlatPriceInput',
    s.pricingMode === 'flat' ? Number(s.flatPrice || 250) : Number(s.priceOffset || 0)
  );
  setVal('editStyleDurationInput', s.duration || '4 – 5 hrs');
  setVal('editStylePacksInput', s.packs || '5–6 packs');
  setVal('editStyleDescInput', s.description || '');
  const activeChk = document.getElementById('editStyleActiveCheck');
  if (activeChk) activeChk.checked = s.active !== false;
  ui.editStyleImage = '';
  const previewImg = document.getElementById('editStylePreviewImg');
  if (previewImg) previewImg.src = s.image || '';
  openModal('editStyleModal');
}

function openWalkInModal() {
  const stSel = document.getElementById('walkInStyleSelect');
  if (stSel) {
    stSel.innerHTML = store.state.styles
      .map(
        (s) =>
          `<option value="${esc(s.id)}">${esc(s.name)} (${formatPula(
            calculateStylePrice(s, s.defaultSize, s.defaultLength)
          )})</option>`
      )
      .join('');
  }
  const chSel = document.getElementById('walkInStylistSelect');
  if (chSel) {
    chSel.innerHTML = STYLISTS.map(
      (st) => `<option value="${esc(st.id)}">${esc(st.chair)} • ${esc(st.name)}</option>`
    ).join('');
  }
  const dtInp = document.getElementById('walkInDateInput');
  if (dtInp && !dtInp.value) dtInp.value = new Date().toISOString().slice(0, 10);
  openModal('walkInModal');
}

function getDraftPromo() {
  const styleId = document.getElementById('promoStyleSelect')?.value || '';
  const st = store.state.styles.find((s) => s.id === styleId) || store.state.styles[0];
  const pct = Number(document.getElementById('promoDiscountInput')?.value || 15);
  return {
    title: document.getElementById('promoTitleInput')?.value.trim() || '',
    subtitle: document.getElementById('promoSubtitleInput')?.value.trim() || '',
    discountPercent: pct,
    code: (document.getElementById('promoCodeInput')?.value.trim() || '').toUpperCase(),
    priceHighlight: document.getElementById('promoPriceHighlight')?.value.trim() || `${pct}% OFF`,
    theme: document.getElementById('promoThemeSelect')?.value || '',
    styleId: st?.id || '',
    image: st?.image || '',
    validUntil: '',
    badge: ''
  };
}

async function refreshPromoCanvas() {
  const canvas = document.getElementById('livePromoPreviewCanvas');
  if (!canvas) return;
  await renderPromoFlyerToCanvas(canvas, getDraftPromo());
}

async function openFlyerModal(promo) {
  ui.lastFlyerPromo = promo;
  const blob = await renderPromoFlyerBlob(promo);
  ui.lastFlyerBlob = blob;
  const img = document.getElementById('flyerPreviewImage');
  if (img && blob) img.src = URL.createObjectURL(blob);
  openModal('flyerModal');
}

function renderAll() {
  syncAdminAuthUi();
  updateClientNavVisibility();
  renderServicesCatalog();
  renderPricesView();
  renderBookingView();
  renderMessenger();
  renderAdminView();
  renderAccountView();
  renderSettingsView();
}

/* ================= VIEW: CLIENT ACCOUNT ================= */
function renderAccountView() {
  const gate = document.getElementById('acctGate');
  const dashboard = document.getElementById('acctDashboard');
  if (!gate || !dashboard) return;

  if (store.isClient()) {
    gate.classList.add('hidden');
    dashboard.classList.remove('hidden');
    const client = store.clientSession?.client || {};
    const badge = document.getElementById('acctIdentityBadge');
    if (badge) badge.textContent = `${client.name || 'Client'} • ${client.displayPhone || `+267 ${client.phone || ''}`}`;
    renderClientBookings();
  } else {
    gate.classList.remove('hidden');
    dashboard.classList.add('hidden');
  }
}

function switchAcctMode(mode) {
  const tabs = document.getElementById('acctTabs');
  if (tabs) {
    tabs.querySelectorAll('[data-acct-mode]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.acctMode === mode);
    });
  }
  const loginForm = document.getElementById('acctLoginForm');
  const signupForm = document.getElementById('acctSignupForm');
  if (loginForm) loginForm.classList.toggle('hidden', mode !== 'login');
  if (signupForm) signupForm.classList.toggle('hidden', mode !== 'signup');
}

function showAcctError(formId, errorId, message) {
  const errEl = document.getElementById(errorId);
  if (errEl) {
    errEl.textContent = message;
    errEl.classList.remove('hidden');
    const card = document.getElementById('acctVaultCard');
    card?.classList.add('shake');
    setTimeout(() => card?.classList.remove('shake'), 400);
  }
  const form = document.getElementById(formId);
  form?.querySelectorAll('input').forEach((inp) => inp.focus());
}

function clearAcctError(errorId) {
  const errEl = document.getElementById(errorId);
  if (errEl) {
    errEl.textContent = '';
    errEl.classList.add('hidden');
  }
}

async function renderClientBookings() {
  const listEl = document.getElementById('acctBookingsList');
  if (!listEl) return;

  const client = store.clientSession?.client || {};
  const localMine = store.state.bookings.filter(
    (b) => normalizePhoneClient(b.clientPhone) === normalizePhoneClient(client.phone)
  );

  const serverMine = await store.fetchMyBookings();
  const merged = serverMine.length
    ? [...serverMine, ...localMine.filter((b) => !serverMine.some((s) => s.id === b.id))]
    : localMine;

  if (!merged.length) {
    listEl.innerHTML = `<p class="muted-text" style="padding:8px 4px;">
      No appointments yet. Tap <strong>Browse Hairstyles</strong> to book your first visit.
    </p>`;
    return;
  }

  listEl.innerHTML = merged
    .map((b) => {
      const sz = SIZE_OPTIONS.find((x) => x.id === b.size) || {};
      const ln = LENGTH_OPTIONS.find((x) => x.id === b.length) || {};
      return `
      <div class="admin-row">
        <div class="admin-row-main">
          <div class="admin-row-title">${esc(b.styleName || 'Hairstyle')}</div>
          <div class="muted-text">
            ${esc(b.sizeLabel || sz.label || '')} • ${esc(b.lengthLabel || ln.label || '')}
            ${b.stylistName ? ` • ${esc(b.stylistName)}` : ''}
          </div>
          <div class="muted-text">${esc(b.date)} at ${esc(b.time)}</div>
        </div>
        <div class="admin-row-side">
          <span class="status-pill status-${getStatusSlug(b.status) || 'confirmed'}">${esc(b.status || 'Confirmed')}</span>
          <strong>${formatPula(b.total)}</strong>
        </div>
      </div>`;
    })
    .join('');
}

/* ================= GLOBAL EVENTS ================= */
function bindEvents() {
  document.getElementById('brandHomeBtn')?.addEventListener('click', () => switchTab('services'));

  document.querySelectorAll('[data-tab]').forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  });
  document.querySelectorAll('[data-goto-tab]').forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.dataset.gotoTab));
  });

  // Settings save
  document.getElementById('settingsSaveBtn')?.addEventListener('click', () => {
    saveSettingsFromForm();
  });

  document.querySelectorAll('[data-close-modal]').forEach((btn) => {
    btn.addEventListener('click', () => closeModal(btn.dataset.closeModal));
  });
  document.querySelectorAll('.modal-backdrop').forEach((bd) => {
    bd.addEventListener('click', (e) => {
      if (e.target === bd) closeModal(bd.id);
    });
  });

  // Catalog search & sort
  document.getElementById('serviceSearchInput')?.addEventListener('input', (e) => {
    ui.searchQuery = e.target.value;
    renderServicesCatalog();
  });
  document.getElementById('clearSearchBtn')?.addEventListener('click', () => {
    ui.searchQuery = '';
    const inp = document.getElementById('serviceSearchInput');
    if (inp) inp.value = '';
    renderServicesCatalog();
  });
  document.getElementById('serviceSortSelect')?.addEventListener('change', (e) => {
    ui.sortBy = e.target.value;
    renderServicesCatalog();
  });

  // Prices & Estimator
  document.getElementById('viewPosterPhotoBtn')?.addEventListener('click', () =>
    openModal('priceSheetModal')
  );

  // Booking form controls
  document.getElementById('bookStyleSelect')?.addEventListener('change', (e) => {
    ui.bookStyleId = e.target.value;
    const st = store.state.styles.find((s) => s.id === ui.bookStyleId);
    if (st) {
      ui.bookSize = st.defaultSize || 'medium';
      ui.bookLength = st.defaultLength || 'midback';
    }
    renderBookingView();
  });
  document.getElementById('bookSizeSelect')?.addEventListener('change', (e) => {
    ui.bookSize = e.target.value;
    renderBookingView();
  });
  document.getElementById('bookLengthSelect')?.addEventListener('change', (e) => {
    ui.bookLength = e.target.value;
    renderBookingView();
  });
  document.getElementById('bookColorSelect')?.addEventListener('change', (e) => {
    ui.bookColorId = e.target.value;
  });

  document.getElementById('applyPromoBtn')?.addEventListener('click', () => {
    const code = String(document.getElementById('bookPromoInput')?.value || '')
      .trim()
      .toUpperCase();
    const match = store.state.promotions.find((p) => p.active && p.code.toUpperCase() === code);
    if (!match) {
      ui.appliedPromo = null;
      showToast('Invalid or inactive promo code');
    } else {
      ui.appliedPromo = match;
      showToast(`${match.code} applied (${match.discountPercent}% OFF)`);
    }
    renderBookingView();
  });

  document.getElementById('bookingForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const clientName = document.getElementById('clientNameInput')?.value.trim();
    const clientPhone = document.getElementById('clientPhoneInput')?.value.trim();
    if (!clientName || !clientPhone) {
      showToast('Please enter your full name and phone number');
      return;
    }

    if (store.isSlotBooked(ui.bookStylistId, ui.bookDate, ui.bookTime)) {
      showToast('That time slot was just booked — please pick another available time');
      renderBookingView();
      return;
    }

    const { style, selectedAddOns, subtotal, discount, total } = getBookingCalculation();
    const sz = SIZE_OPTIONS.find((x) => x.id === ui.bookSize);
    const ln = LENGTH_OPTIONS.find((x) => x.id === ui.bookLength);
    const col = HAIR_COLORS.find((x) => x.id === ui.bookColorId) || HAIR_COLORS[0] || { code: '', name: '' };
    const stylist = STYLISTS.find((x) => x.id === ui.bookStylistId) || STYLISTS[0] || { id: ui.bookStylistId || '', name: 'Salon' };

    try {
      const created = await store.createBooking({
        clientName,
        clientPhone,
        styleId: style.id,
        styleName: style.name,
        styleImage: style.image,
        size: ui.bookSize,
        sizeLabel: sz?.label || 'Medium',
        length: ui.bookLength,
        lengthLabel: ln?.label || 'Midback',
        hairColor: `${col.code || ''} ${col.name || ''}`.trim(),
        stylistId: stylist.id,
        stylistName: stylist.name,
        date: ui.bookDate,
        time: ui.bookTime,
        addOns: selectedAddOns.map((a) => a.name),
        promoCode: ui.appliedPromo?.code || '',
        subtotal,
        discount,
        total,
        paymentMethod:
          document.getElementById('paymentMethodSelect')?.value || 'Orange Money',
        notes: document.getElementById('bookingNotesInput')?.value.trim() || ''
      });

      ui.lookupPhone = clientPhone;
      const lk = document.getElementById('lookupPhoneInput');
      if (lk) lk.value = clientPhone;
      renderBookingView();
      openReceiptModal(created);
      renderHeaderMyBooking();
      renderHeaderNextSlot();
    } catch (err) {
      showToast(err.message || 'Could not complete booking');
    }
  });

  // Client phone lookup
  document.getElementById('lookupPhoneBtn')?.addEventListener('click', () => {
    ui.lookupPhone = document.getElementById('lookupPhoneInput')?.value.trim() || '';
    if (ui.lookupPhone) store.saveClientPhone(ui.lookupPhone);
    renderClientBookingsLookup();
  });

  // Direct Salon Chat
  document.getElementById('modeClientBtn')?.addEventListener('click', () => {
    ui.senderMode = 'client';
    renderMessenger();
  });
  document.getElementById('modeSalonBtn')?.addEventListener('click', () => {
    if (requireAdminAuth()) {
      ui.senderMode = 'salon';
      renderMessenger();
    }
  });

  document.querySelectorAll('#chatQuickChips [data-quick-msg]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const text = btn.dataset.quickMsg;
      store.sendMessage({
        threadId: '',
        sender: 'client',
        senderName: 'Client',
        text
      });
      scrollChatBottom();
      triggerAutoSalonAssistant(text);
    });
  });

  document.getElementById('chatImageInput')?.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    ui.pendingChatAttachment = await compressImageFile(file, 840, 0.82);
    const bar = document.getElementById('chatAttachmentBar');
    if (bar) {
      bar.classList.remove('hidden');
      bar.innerHTML = `
        <div style="display:flex;align-items:center;gap:10px;">
          <img src="${ui.pendingChatAttachment}" alt="Photo" />
          <span class="muted-text">Photo attached</span>
        </div>
        <button type="button" class="btn btn-secondary btn-sm" id="removeChatPhotoBtn">Remove</button>
      `;
      document.getElementById('removeChatPhotoBtn')?.addEventListener('click', () => {
        ui.pendingChatAttachment = null;
        bar.classList.add('hidden');
      });
    }
  });

  document.getElementById('chatComposerForm')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const inp = document.getElementById('chatMessageInput');
    const text = inp?.value.trim() || '';
    if (!text && !ui.pendingChatAttachment) return;

    const isClient = ui.senderMode === 'client';
    store.sendMessage({
      threadId: '',
      sender: ui.senderMode,
      senderName: isClient ? 'Client' : 'Nicole',
      text: text || 'Sent a hairstyle reference photo',
      image: ui.pendingChatAttachment
    });

    if (inp) inp.value = '';
    ui.pendingChatAttachment = null;
    document.getElementById('chatAttachmentBar')?.classList.add('hidden');
    scrollChatBottom();

    if (isClient) triggerAutoSalonAssistant(text);
  });

  // ================= ADMIN LOGIN & MANAGEMENT EVENTS =================
  document.getElementById('toggleAdminPassBtn')?.addEventListener('click', (e) => {
    const inp = document.getElementById('adminPasswordInput');
    if (!inp) return;
    const show = inp.type === 'password';
    inp.type = show ? 'text' : 'password';
    e.currentTarget.textContent = show ? 'Hide' : 'Show';
  });

  document.getElementById('toggleStarterCredsBtn')?.addEventListener('click', () => {
    document.getElementById('starterCredsBox')?.classList.toggle('hidden');
  });

  document.getElementById('fillStarterCredsBtn')?.addEventListener('click', () => {
    const ph = document.getElementById('adminPhoneInput');
    const pw = document.getElementById('adminPasswordInput');
    if (ph) ph.value = '72517904';
    if (pw) pw.value = 'Nicole2026';
    document.getElementById('adminLoginError')?.classList.add('hidden');
  });

  document.getElementById('adminLoginForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const phone = document.getElementById('adminPhoneInput')?.value.trim() || '';
    const password = document.getElementById('adminPasswordInput')?.value || '';
    const remember = Boolean(document.getElementById('adminRememberCheckbox')?.checked);
    const errEl = document.getElementById('adminLoginError');
    const card = document.getElementById('adminVaultCard');
    const btn = document.getElementById('adminLoginSubmitBtn');

    errEl?.classList.add('hidden');
    if (btn) btn.disabled = true;
    const res = await store.loginAdmin({ phone, password, remember });
    if (btn) btn.disabled = false;

    if (!res.ok) {
      if (errEl) {
        errEl.textContent = res.error || 'Incorrect phone number or password.';
        errEl.classList.remove('hidden');
      }
      if (card) {
        card.classList.remove('shake');
        void card.offsetWidth;
        card.classList.add('shake');
      }
      return;
    }

    const pwInp = document.getElementById('adminPasswordInput');
    if (pwInp) pwInp.value = '';
    showToast('Signed in to Admin Panel');
    renderAll();

    if (typeof ui.pendingAdminCallback === 'function') {
      const cb = ui.pendingAdminCallback;
      ui.pendingAdminCallback = null;
      cb();
    }
  });

  document.getElementById('adminLogoutBtn')?.addEventListener('click', () => {
    store.logoutAdmin();
    ui.senderMode = 'client';
    showToast('Signed out of Admin Panel');
    renderAll();
  });

  document.querySelectorAll('.admin-tab[data-admin-pane]').forEach((btn) => {
    btn.addEventListener('click', () => {
      ui.adminPane = btn.dataset.adminPane;
      renderAdminView();
    });
  });
  document.getElementById('matrixSaveBtn')?.addEventListener('click', saveMatrixEditor);
  document.querySelectorAll('[data-goto-admin-pane]').forEach((btn) => {
    btn.addEventListener('click', () => {
      ui.adminPane = btn.dataset.gotoAdminPane;
      renderAdminView();
    });
  });

  document.getElementById('adminBookingSearchInput')?.addEventListener('input', (e) => {
    ui.adminBookingQuery = e.target.value;
    renderAdminView();
  });
  document.getElementById('adminBookingStatusFilter')?.addEventListener('change', (e) => {
    ui.adminBookingStatus = e.target.value;
    renderAdminView();
  });
  document.getElementById('adminStyleSearchInput')?.addEventListener('input', (e) => {
    ui.adminStyleQuery = e.target.value;
    renderAdminView();
  });

  // Add / Edit Service Modals
  const triggerAddService = () => requireAdminAuth(() => openModal('addStyleModal'));
  document.getElementById('studioAddStyleBtn')?.addEventListener('click', triggerAddService);
  document.getElementById('studioNewStyleInlineBtn')?.addEventListener('click', triggerAddService);

  document.getElementById('newStylePhotoInput')?.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    ui.newStyleImage = await compressImageFile(file, 920, 0.84);
    const img = document.getElementById('newStylePreviewImg');
    if (img) img.src = ui.newStyleImage;
  });

  document.getElementById('editStylePhotoInput')?.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    ui.editStyleImage = await compressImageFile(file, 920, 0.84);
    const img = document.getElementById('editStylePreviewImg');
    if (img) img.src = ui.editStyleImage;
  });

  document.getElementById('addStyleForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!requireAdminAuth()) return;
    const name = document.getElementById('newStyleName')?.value.trim();
    if (!name) return;
    const pricingMode = document.getElementById('newStylePricingMode')?.value || 'matrix';
    await store.addStyle({
      name,
      category: document.getElementById('newStyleCategory')?.value || 'Knotless',
      badge: document.getElementById('newStyleBadge')?.value.trim() || '',
      image: ui.newStyleImage,
      pricingMode,
      flatPrice:
        pricingMode === 'flat'
          ? Number(document.getElementById('newStyleFlatPrice')?.value || 250)
          : undefined,
      defaultSize: 'medium',
      defaultLength: 'midback',
      duration: document.getElementById('newStyleDuration')?.value.trim() || '4 – 5 hrs',
      packs: document.getElementById('newStylePacks')?.value.trim() || '5–6 packs',
      description: document.getElementById('newStyleDesc')?.value.trim() || '',
      active: true
    });
    closeModal('addStyleModal');
    e.target.reset();
    ui.newStyleImage = '';
    showConfirmModal({
      title: 'Service Added',
      message: `"${name}" has been confirmed and is now live in your services catalog.`,
      confirmLabel: 'Done'
    });
  });

  document.getElementById('editStyleForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!requireAdminAuth()) return;
    const id = document.getElementById('editStyleIdInput')?.value;
    if (!id) return;
    const pricingMode = document.getElementById('editStylePricingMode')?.value || 'matrix';
    const num = Number(document.getElementById('editStyleFlatPriceInput')?.value || 0);
    await store.updateStyle(id, {
      name: document.getElementById('editStyleNameInput')?.value.trim(),
      category: document.getElementById('editStyleCategorySelect')?.value,
      badge: document.getElementById('editStyleBadgeInput')?.value.trim(),
      image: ui.editStyleImage || undefined,
      pricingMode,
      flatPrice: pricingMode === 'flat' ? Math.max(50, num || 250) : undefined,
      priceOffset: pricingMode === 'matrix' ? num : 0,
      duration: document.getElementById('editStyleDurationInput')?.value.trim(),
      packs: document.getElementById('editStylePacksInput')?.value.trim(),
      description: document.getElementById('editStyleDescInput')?.value.trim(),
      active: Boolean(document.getElementById('editStyleActiveCheck')?.checked)
    });
    closeModal('editStyleModal');
    showToast('Service updated');
  });

  // Walk-in Booking Modal
  document.getElementById('adminOpenWalkInBtn')?.addEventListener('click', () =>
    requireAdminAuth(openWalkInModal)
  );
  document.getElementById('adminWalkInInlineBtn')?.addEventListener('click', () =>
    requireAdminAuth(openWalkInModal)
  );
  document.getElementById('walkInStyleSelect')?.addEventListener('change', (e) => {
    const st = store.state.styles.find((x) => x.id === e.target.value);
    const pr = document.getElementById('walkInPriceInput');
    if (st && pr) pr.value = String(calculateStylePrice(st, st.defaultSize, st.defaultLength));
  });
  document.getElementById('walkInForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!requireAdminAuth()) return;
    const clientName = document.getElementById('walkInClientName')?.value.trim();
    const clientPhone = document.getElementById('walkInClientPhone')?.value.trim();
    const styleId = document.getElementById('walkInStyleSelect')?.value;
    const stylistId = document.getElementById('walkInStylistSelect')?.value;
    const total = Math.max(50, Number(document.getElementById('walkInPriceInput')?.value || 250));
    const date = document.getElementById('walkInDateInput')?.value;
    const time = document.getElementById('walkInTimeSelect')?.value || '09:00';
    const status = document.getElementById('walkInStatusSelect')?.value || 'In Chair';

    const style =
      store.state.styles.find((s) => s.id === styleId) ||
      store.state.styles[0] ||
      { id: styleId || '', name: 'Walk-In', image: '' };
    const stylist = STYLISTS.find((s) => s.id === stylistId) || STYLISTS[0] || { id: stylistId || '', name: 'Salon' };

    try {
      await store.createBooking({
        clientName,
        clientPhone,
        styleId: style.id,
        styleName: style.name,
        styleImage: style.image,
        sizeLabel: 'Salon Desk',
        lengthLabel: 'Standard',
        stylistId: stylist.id,
        stylistName: stylist.name,
        date,
        time,
        subtotal: total,
        discount: 0,
        total,
        status,
        paymentMethod: 'Salon Desk / Walk-In'
      });
      closeModal('walkInModal');
      e.target.reset();
      ui.adminPane = 'bookings';
      renderAdminView();
      showToast('Walk-in appointment saved');
    } catch (err) {
      showToast(err.message || 'Time slot already booked');
    }
  });

  // Promos & Flyer
  const triggerPromoModal = () =>
    requireAdminAuth(() => {
      openModal('addPromoModal');
      refreshPromoCanvas();
    });
  document.getElementById('studioLaunchPromoBtn')?.addEventListener('click', triggerPromoModal);
  document.getElementById('studioNewAdInlineBtn')?.addEventListener('click', triggerPromoModal);

  [
    'promoTitleInput',
    'promoSubtitleInput',
    'promoCodeInput',
    'promoDiscountInput',
    'promoPriceHighlight',
    'promoThemeSelect',
    'promoStyleSelect'
  ].forEach((id) => {
    document.getElementById(id)?.addEventListener('input', refreshPromoCanvas);
    document.getElementById(id)?.addEventListener('change', refreshPromoCanvas);
  });

  document.getElementById('addPromoForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!requireAdminAuth()) return;
    const created = await store.createPromotion(getDraftPromo());
    closeModal('addPromoModal');
    showToast(`Promo ${created.code} created`);
    await openFlyerModal(created);
  });

  document.getElementById('downloadFlyerBtn')?.addEventListener('click', () => {
    if (!ui.lastFlyerBlob) return;
    const url = URL.createObjectURL(ui.lastFlyerBlob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Nicole-Beauty-Parlour-${ui.lastFlyerPromo?.code || 'Offer'}.png`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  });

  document.getElementById('shareFlyerBtn')?.addEventListener('click', async () => {
    const p = ui.lastFlyerPromo;
    const text = `${p?.title || 'Special Offer'} at Nicole Beauty Parlour! Use code ${p?.code || ''} to book your appointment.`;
    try {
      if (ui.lastFlyerBlob && navigator.canShare) {
        const file = new File([ui.lastFlyerBlob], `Nicole-Offer-${p?.code || 'flyer'}.png`, {
          type: 'image/png'
        });
        if (navigator.canShare({ files: [file] })) {
          await navigator.share({ files: [file], text });
          return;
        }
      }
    } catch (err) {
      if (err && err.name === 'AbortError') return;
    }
    openWhatsApp(text);
  });

  // Jump to chat as Nicole
  document.getElementById('adminJumpToSalonChatBtn')?.addEventListener('click', () => {
    if (!requireAdminAuth()) return;
    ui.senderMode = 'salon';
    switchTab('messages');
    renderMessenger();
  });

  // Change Admin Phone & Password
  document.getElementById('adminCredentialsForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!requireAdminAuth()) return;
    const ownerName = document.getElementById('credOwnerNameInput')?.value.trim();
    const newPhone = document.getElementById('credNewPhoneInput')?.value.trim();
    const currentPassword = document.getElementById('credCurrentPasswordInput')?.value || '';
    const newPassword = document.getElementById('credNewPasswordInput')?.value || '';
    const msgEl = document.getElementById('credFeedbackMsg');

    const res = await store.updateAdminCredentials({
      currentPassword,
      newPhone,
      newPassword,
      ownerName
    });
    if (!res.ok) {
      if (msgEl) {
        msgEl.style.color = '#f87171';
        msgEl.textContent = res.error || 'Could not update credentials';
      }
      return;
    }
    if (msgEl) {
      msgEl.style.color = '#34d399';
      msgEl.textContent = `Updated! Active login phone: ${res.admin.phone}`;
    }
    document.getElementById('credCurrentPasswordInput').value = '';
    document.getElementById('credNewPasswordInput').value = '';
    showToast('Admin credentials updated');
    renderAll();
  });

  /* ================= CLIENT ACCOUNT HANDLERS ================= */
  // Log In / Create Account tab switch
  document.getElementById('acctTabs')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-acct-mode]');
    if (btn) switchAcctMode(btn.dataset.acctMode);
  });

  // Password show/hide toggles
  const toggleAcctPass = (btnId, inputId) => {
    document.getElementById(btnId)?.addEventListener('click', (e) => {
      const inp = document.getElementById(inputId);
      if (!inp) return;
      inp.type = inp.type === 'password' ? 'text' : 'password';
      e.currentTarget.textContent = inp.type === 'password' ? 'Show' : 'Hide';
    });
  };
  toggleAcctPass('toggleAcctPassBtn', 'acctPasswordInput');
  toggleAcctPass('toggleAcctSignupPassBtn', 'acctSignupPasswordInput');

  // Log In submit
  document.getElementById('acctLoginForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const phone = document.getElementById('acctPhoneInput')?.value.trim() || '';
    const password = document.getElementById('acctPasswordInput')?.value || '';
    clearAcctError('acctLoginForm', 'acctLoginError');

    const btn = document.getElementById('acctLoginSubmitBtn');
    if (btn) btn.disabled = true;
    const res = await store.loginClient({ phone, password });
    if (btn) btn.disabled = false;

    if (!res.ok) {
      showAcctError('acctLoginForm', 'acctLoginError', res.error);
      return;
    }

    document.getElementById('acctPhoneInput').value = '';
    document.getElementById('acctPasswordInput').value = '';
    showToast(`Welcome back, ${res.client.name}!`);
    afterClientSignIn();
  });

  // Create Account submit
  document.getElementById('acctSignupForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = document.getElementById('acctNameInput')?.value.trim() || '';
    const phone = document.getElementById('acctSignupPhoneInput')?.value.trim() || '';
    const password = document.getElementById('acctSignupPasswordInput')?.value || '';
    clearAcctError('acctSignupForm', 'acctSignupError');

    const btn = document.getElementById('acctSignupSubmitBtn');
    if (btn) btn.disabled = true;
    const res = await store.registerClient({ name, phone, password });
    if (btn) btn.disabled = false;

    if (!res.ok) {
      showAcctError('acctSignupForm', 'acctSignupError', res.error);
      return;
    }

    document.getElementById('acctNameInput').value = '';
    document.getElementById('acctSignupPhoneInput').value = '';
    document.getElementById('acctSignupPasswordInput').value = '';
    showToast(`Account created — welcome, ${res.client.name}!`);
    afterClientSignIn();
  });

  // Sign Out
  document.getElementById('acctLogoutBtn')?.addEventListener('click', () => {
    store.logoutClient();
    showToast('Signed out');
    switchTab('services');
  });

  // Browse Hairstyles from the account dashboard
  document.getElementById('acctBrowseBtn')?.addEventListener('click', () => {
    switchTab('services');
  });
}

// After a successful client sign-in: honour a pending booking intent,
// otherwise land on the hairstyles (client-side catalog).
function afterClientSignIn() {
  if (ui.pendingBookIntent) {
    const intent = ui.pendingBookIntent;
    ui.pendingBookIntent = null;
    jumpToBook(intent.styleId, intent.sizeId, intent.lengthId);
  } else {
    switchTab('services');
  }
  loadHeaderMyBooking();
}

/* ================= SCREEN RESOLUTION & ANIMATED LOGO STARTUP ENGINE ================= */
function initViewportEngine() {
  const updateViewportVars = () => {
    const vh = window.visualViewport ? window.visualViewport.height : window.innerHeight;
    document.documentElement.style.setProperty('--app-height', `${Math.round(vh)}px`);
  };
  updateViewportVars();
  window.addEventListener('resize', updateViewportVars, { passive: true });
  window.addEventListener('orientationchange', updateViewportVars, { passive: true });
  if (window.visualViewport) {
    window.visualViewport.addEventListener('resize', updateViewportVars, { passive: true });
  }
}

async function runAnimatedSplashScreen() {
  const splash = document.getElementById('splashLoader');
  if (!splash) {
    document.body.classList.remove('splash-locked');
    return;
  }

  const fillEl = document.getElementById('splashProgressFill');
  const pctEl = document.getElementById('splashPercentText');
  const statusEl = document.getElementById('splashStatusText');
  const imgs = Array.from(splash.querySelectorAll('img.anim-layer'));

  // Ensure all 7 transparent logo layers decode cleanly before frame 0 starts
  const decodeAll = Promise.all(
    imgs.map((img) => {
      if (img.complete && img.naturalWidth > 0) return Promise.resolve();
      if (typeof img.decode === 'function') return img.decode().catch(() => {});
      return new Promise((res) => {
        img.addEventListener('load', res, { once: true });
        img.addEventListener('error', res, { once: true });
      });
    })
  );
  await Promise.race([decodeAll, new Promise((r) => setTimeout(r, 550))]);

  // Trigger the 7-part choreographed logo animation
  splash.classList.add('is-playing');

  let dismissed = false;
  const finishSplash = () => {
    if (dismissed) return;
    dismissed = true;
    if (fillEl) fillEl.style.width = '100%';
    if (pctEl) pctEl.textContent = '100%';
    splash.classList.add('splash-exit');
    document.body.classList.remove('splash-locked');
    setTimeout(() => splash.remove(), 520);
  };

  // Allow tap-to-skip after the opening signature sweep begins
  setTimeout(() => {
    splash.addEventListener('click', finishSplash, { once: true });
  }, 850);

  const duration = 10000;
  const start = performance.now();

  const tick = (now) => {
    if (dismissed) return;
    const elapsed = now - start;
    const progress = Math.min(1, elapsed / duration);
    // Gentle ease so the bar advances smoothly over the full 10 seconds
    const eased = 1 - Math.pow(1 - progress, 3);
    const pct = Math.round(eased * 100);

    if (fillEl) fillEl.style.width = `${pct}%`;
    if (pctEl) pctEl.textContent = `${pct}%`;
    if (statusEl) {
      if (pct < 30) statusEl.textContent = 'Preparing salon services...';
      else if (pct < 70) statusEl.textContent = 'Syncing live chair availability...';
      else statusEl.textContent = 'Welcome to Nicole Beauty Parlour';
    }

    if (progress < 1) {
      requestAnimationFrame(tick);
    } else {
      setTimeout(finishSplash, 140);
    }
  };

  requestAnimationFrame(tick);
}

function init() {
  initViewportEngine();
  runAnimatedSplashScreen();
  bindEvents();
  initHeaderFeatures();
  store.subscribe(() => renderAll());
  renderAll();
  store.syncFromServer();

  // After the loading page, signed-out clients land on the login section
  // — it leads to the client side where they see the hairstyles and can book.
  if (!store.isClient()) {
    switchTab('account');
  }

  // Hash routing: visiting /#admin (or /#studio) opens the Admin login gate
  // directly — no topbar button needed. Admin signs in with phone number + password.
  const applyHash = () => {
    const h = (window.location.hash || '').toLowerCase();
    if (h === '#admin' || h === '#studio') {
      switchTab('studio');
    }
  };
  window.addEventListener('hashchange', applyHash);
  applyHash();

  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('/sw.js').catch(() => {});
    });
  }
}

init();
