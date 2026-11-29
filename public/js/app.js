// Nicole Beauty Parlour — Clean Professional Salon App & Protected Admin Suite
import {
  SALON_INFO,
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
  SALON_TIMEZONE,
  CLOSED_WEEKDAYS,
  SALON_HOURS,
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
  slotTaken: null,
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

// Returns the next `days` selectable salon dates, computed in the salon's
// local timezone (Africa/Gaborone) and skipping CLOSED_WEEKDAYS.
function getUpcomingDates(days = 14) {
  const out = [];
  const closed = new Set(CLOSED_WEEKDAYS);
  const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  // Today's calendar date in the salon timezone (en-CA => YYYY-MM-DD).
  const tzNow = new Date();
  const [yyyy, mm, dd] = new Intl.DateTimeFormat('en-CA', {
    timeZone: SALON_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  })
    .format(tzNow)
    .split('-')
    .map(Number);

  const base = new Date(yyyy, mm - 1, dd);
  let added = 0;
  for (let i = 0; added < days; i++) {
    const d = new Date(base);
    d.setDate(base.getDate() + i);
    if (closed.has(d.getDay())) continue;
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    out.push({
      iso: `${y}-${m}-${day}`,
      dayName: i === 0 ? 'Today' : i === 1 ? 'Tmrw' : dayNames[d.getDay()],
      dayNum: d.getDate(),
      month: monthNames[d.getMonth()]
    });
    added++;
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
function switchTab(tabId) {
  ui.activeTab = tabId;
  document.querySelectorAll('.view').forEach((v) => {
    v.classList.toggle('active', v.id === `view-${tabId}`);
  });
  document.querySelectorAll('.nav-link[data-tab], .bottom-tab[data-tab]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.tab === tabId);
  });
  window.scrollTo({ top: 0, behavior: 'smooth' });

  if (tabId === 'studio') {
    renderAdminView();
  } else if (tabId === 'account') {
    renderAccountView();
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
    catStrip.innerHTML =
      `<button type="button" class="cat-chip ${ui.selectedCategory === 'all' ? 'active' : ''}" data-cat="all">All</button>` +
      CATEGORIES.map((cat) => {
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
            <button type="button" class="btn btn-primary btn-sm" data-quick-book="${esc(s.id)}">
              Book
            </button>
          </div>
        </div>
      </article>`;
    })
    .join('');

  grid.querySelectorAll('[data-open-detail]').forEach((el) => {
    el.addEventListener('click', () => openServiceDetailModal(el.dataset.openDetail));
  });
  grid.querySelectorAll('[data-quick-book]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const st = store.state.styles.find((x) => x.id === btn.dataset.quickBook);
      if (st) jumpToBook(st.id, st.defaultSize, st.defaultLength);
    });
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

    <div class="form-row-2">
      <button type="button" class="btn btn-secondary full-width" id="detailAskChatBtn">
        Ask Salon About Style
      </button>
      <button type="button" class="btn btn-primary full-width" id="detailBookNowBtn">
        Book Now — ${formatPula(price)}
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
  document.getElementById('detailBookNowBtn')?.addEventListener('click', () => {
    closeModal('styleDetailModal');
    jumpToBook(s.id, ui.detailSize, ui.detailLength);
  });
  document.getElementById('detailAskChatBtn')?.addEventListener('click', () => {
    closeModal('styleDetailModal');
    switchTab('messages');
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
              `<td><button type="button" class="price-cell-btn" data-matrix-book="${esc(sizeId)}:${esc(len)}">${formatPula(row[len])}</button></td>`
          )
          .join('');
        return `
        <tr>
          <td><strong>${esc(sizeLabel(sizeId))}</strong></td>
          ${cells}
        </tr>`;
      })
      .join('');

    tbody.querySelectorAll('[data-matrix-book]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const [sizeId, lengthId] = btn.dataset.matrixBook.split(':');
        jumpToBook('', sizeId, lengthId);
      });
    });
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
            <button type="button" class="btn btn-primary btn-sm" data-style-book="${esc(s.id)}">
              Book This Style
            </button>
          </div>`;
      } else {
        const rows = sizeEntries
          .map(([sizeId, row]) => {
            const cells = lengthKeys
              .map(
                (len) =>
                  `<td><button type="button" class="price-cell-btn" data-style-book="${esc(
                    s.id
                  )}:${esc(sizeId)}:${esc(len)}">${formatPula(calculateStylePrice(s, sizeId, len))}</button></td>`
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
  grid.querySelectorAll('[data-style-book]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const parts = btn.dataset.styleBook.split(':');
      if (parts.length === 1) {
        jumpToBook(parts[0], 'medium', 'midback');
      } else {
        jumpToBook(parts[0], parts[1], parts[2]);
      }
    });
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

function isSlotTaken(time) {
  if (ui.slotTaken) return ui.slotTaken.has(time);
  return store.isSlotBooked(ui.bookStylistId, ui.bookDate, time);
}

// Today's calendar date (YYYY-MM-DD) in the salon timezone.
function getTodayIso() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: SALON_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  })
    .format(new Date())
    .split('-')
    .join('-');
}

function slotToMinutes(time) {
  const [h, m] = String(time).split(':').map(Number);
  return h * 60 + m;
}

function getSalonNowMinutes() {
  const s = new Intl.DateTimeFormat('en-GB', {
    timeZone: SALON_TIMEZONE,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23'
  })
    .format(new Date());
  const [h, m] = s.split(':').map(Number);
  return h * 60 + m;
}

// A slot is in the past only when the selected date is today and the slot time
// has already elapsed (in the salon timezone).
function isSlotPast(time, isoDate) {
  if (isoDate !== getTodayIso()) return false;
  return slotToMinutes(time) <= getSalonNowMinutes();
}

function ensureOpenTimeSlot() {
  const future = TIME_SLOTS.filter((t) => !isSlotPast(t, ui.bookDate));
  if (isSlotTaken(ui.bookTime) || isSlotPast(ui.bookTime, ui.bookDate)) {
    const free = future.find((t) => !isSlotTaken(t));
    if (free) ui.bookTime = free;
  }
}

async function renderBookingView() {
  const styles = store.state.styles.filter((s) => s.active !== false);
  if (!styles.some((s) => s.id === ui.bookStyleId) && styles[0]) {
    ui.bookStyleId = styles[0].id;
  }
  if (!ui.bookStylistId && STYLISTS[0]) ui.bookStylistId = STYLISTS[0].id;
  const selectable = getUpcomingDates(14);
  if (!ui.bookDate || !selectable.some((d) => d.iso === ui.bookDate)) {
    ui.bookDate = selectable[0]?.iso || ui.bookDate;
  }

  // Authoritative slot availability from the server (server-as-truth).
  const taken = await store.fetchAvailability(ui.bookStylistId, ui.bookDate);
  ui.slotTaken = taken ? new Set(taken) : null;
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
    const colWrap = colSel.closest('.field');
    colSel.innerHTML = HAIR_COLORS.map(
      (c) => `<option value="${c.id}" ${ui.bookColorId === c.id ? 'selected' : ''}>${esc(c.code)} — ${esc(c.name)}</option>`
    ).join('');
    if (colWrap) colWrap.classList.toggle('hidden', HAIR_COLORS.length === 0);
  }

  const stylistGrid = document.getElementById('bookStylistGrid');
  if (stylistGrid) {
    stylistGrid.classList.toggle('hidden', STYLISTS.length === 0);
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
    // Hide slots that have already passed for today.
    const visibleSlots = TIME_SLOTS.filter((t) => !isSlotPast(t, ui.bookDate));
    slotsGrid.innerHTML = visibleSlots.map((t) => {
      const taken = isSlotTaken(t);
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
    if (visibleSlots.length === 0) {
      slotsGrid.innerHTML = '<p class="muted-inline">No more slots today — pick another date.</p>';
    }
  }

  const addonsList = document.getElementById('bookAddonsList');
  if (addonsList) {
    addonsList.classList.toggle('hidden', ADD_ONS.length === 0);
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

  // Determine the selected braider and whether any free slot remains.
  const selectedStylist = STYLISTS.find((s) => s.id === ui.bookStylistId) || STYLISTS[0];
  const hasFreeSlot = TIME_SLOTS.some((t) => !isSlotPast(t, ui.bookDate) && !isSlotTaken(t));

  const confirmBtn = document.getElementById('confirmBookingBtn');
  if (confirmBtn) {
    confirmBtn.disabled = !hasFreeSlot;
    confirmBtn.textContent = hasFreeSlot ? 'Confirm Appointment' : 'No Times Available';
  }

  const sumRows = document.getElementById('bookingSummaryRows');
  if (sumRows) {
    const dateLabel = ui.bookDate
      ? new Date(`${ui.bookDate}T00:00:00`).toLocaleDateString('en-GB', {
          day: 'numeric',
          month: 'short',
          year: 'numeric'
        })
      : '—';
    sumRows.innerHTML = `
      <div class="sum-row"><span>Date</span><strong>${esc(dateLabel)}</strong></div>
      <div class="sum-row"><span>Time</span><strong>${esc(ui.bookTime || '—')}</strong></div>
      <div class="sum-row"><span>Braider</span><strong>${esc(selectedStylist ? selectedStylist.name : '—')}</strong></div>
      <div class="sum-row"><span>Service Price</span><strong>${formatPula(basePrice)}</strong></div>
      ${addOnsTotal ? `<div class="sum-row"><span>Selected Extras</span><strong>+${formatPula(addOnsTotal)}</strong></div>` : ''}
      ${discount ? `<div class="sum-row" style="color:var(--success)"><span>Discount (${esc(ui.appliedPromo.code)})</span><strong>-${formatPula(discount)}</strong></div>` : ''}
      <div class="sum-row total"><span>Total Amount</span><strong>${formatPula(total)}</strong></div>
    `;
  }

  // When the client is signed in to her account, her name and phone are already
  // stored — pre-fill and lock them so she never re-enters her details, and hide
  // the one-time password field (she's already authenticated via her token).
  const signedInBooking = store.isClient();
  const bookingAcct = store.clientSession?.client || {};
  const bookNameInput = document.getElementById('clientNameInput');
  const bookPhoneInput = document.getElementById('clientPhoneInput');
  const passField = document.getElementById('clientPasswordInput')?.closest('.field');
  if (bookNameInput) {
    bookNameInput.value = signedInBooking ? bookingAcct.name || '' : bookNameInput.value;
    bookNameInput.readOnly = Boolean(signedInBooking);
  }
  if (bookPhoneInput) {
    bookPhoneInput.value = signedInBooking ? `+267 ${bookingAcct.phone || ''}`.trim() : bookPhoneInput.value;
    bookPhoneInput.readOnly = Boolean(signedInBooking);
  }
  if (passField) passField.classList.toggle('hidden', Boolean(signedInBooking));

  await renderClientBookingsLookup();
}

async function renderClientBookingsLookup() {
  const listEl = document.getElementById('clientBookingsList');
  const lookupInp = document.getElementById('lookupPhoneInput');
  const sessionBar = document.getElementById('clientSessionBar');
  const lookupBlock = document.getElementById('clientLookupBlock');
  const sessionName = document.getElementById('clientSessionName');
  if (!listEl) return;

  const signedIn = store.isClient();
  const clientPhone = store.clientSession?.client?.phone || '';

  // Toggle the session UI: signed-in bar vs phone lookup (login lives in the Account tab).
  if (sessionBar) sessionBar.classList.toggle('hidden', !signedIn);
  if (lookupBlock) lookupBlock.classList.toggle('hidden', signedIn);
  if (sessionName) {
    const c = store.clientSession?.client;
    sessionName.textContent = c
      ? `${c.name || ''} • +267 ${c.phone}`.trim()
      : `+267 ${clientPhone}`;
  }

  if (signedIn && clientPhone) {
    ui.lookupPhone = clientPhone;
    if (lookupInp) lookupInp.value = clientPhone;
  } else if (!ui.lookupPhone) {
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

  // Signed-in clients load via the token-gated route; others look up by phone.
  const matches =
    signedIn && clientPhone ? await store.fetchMyBookings() : await store.fetchClientBookings(cleanLookup);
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
              : `<button type="button" class="btn btn-secondary btn-sm" data-msg-booking="${esc(b.id)}">Contact</button>`
          }
        </div>
      </div>`
    )
    .join('');

  listEl.querySelectorAll('[data-open-receipt]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const bk = matches.find((x) => x.id === btn.dataset.openReceipt);
      if (bk) openReceiptModal(bk);
    });
  });
  listEl.querySelectorAll('[data-cancel-bk]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      try {
        await store.updateBookingStatus(btn.dataset.cancelBk, { status: 'Cancelled' }, cleanLookup);
        showToast('Appointment cancelled & time slot released');
        await renderClientBookingsLookup();
        await renderBookingView();
      } catch (err) {
        showToast(err.message || 'Could not cancel the appointment');
      }
    });
  });
  listEl.querySelectorAll('[data-msg-booking]').forEach((btn) => {
    btn.addEventListener('click', () => {
      switchTab('messages');
    });
  });
}

// Facebook-style client account panel: login / sign-up when signed out,
// a personal dashboard (profile + bookings) when signed in.
async function renderAccountView() {
  const stage = document.getElementById('acctStage');
  const dash = document.getElementById('acctDash');
  const signedIn = store.isClient();

  if (stage) stage.classList.toggle('hidden', signedIn);
  if (dash) dash.classList.toggle('hidden', !signedIn);
  if (!signedIn) return;

  const c = store.clientSession?.client || {};
  const nameEl = document.getElementById('acctProfileName');
  const phoneEl = document.getElementById('acctProfilePhone');
  if (nameEl) nameEl.textContent = c.name ? `${c.name} • +267 ${c.phone}` : `+267 ${c.phone}`;
  if (phoneEl) phoneEl.textContent = `Account phone: +267 ${c.phone}`;

  const listEl = document.getElementById('acctBookingsList');
  if (!listEl) return;

  const matches = await store.fetchMyBookings();
  const cleanPhone = normalizePhoneClient(c.phone || '');
  if (!matches.length) {
    listEl.innerHTML = `<p class="muted-text">You have no appointments yet. <button type="button" class="link-btn" data-goto-tab="book">Book your first appointment</button></p>`;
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
              : `<button type="button" class="btn btn-secondary btn-sm" data-msg-booking="${esc(b.id)}">Contact</button>`
          }
        </div>
      </div>`
    )
    .join('');

  listEl.querySelectorAll('[data-open-receipt]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const bk = matches.find((x) => x.id === btn.dataset.openReceipt);
      if (bk) openReceiptModal(bk);
    });
  });
  listEl.querySelectorAll('[data-cancel-bk]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      try {
        await store.updateBookingStatus(btn.dataset.cancelBk, { status: 'Cancelled' }, cleanPhone);
        showToast('Appointment cancelled & time slot released');
        await renderAccountView();
        await renderBookingView();
      } catch (err) {
        showToast(err.message || 'Could not cancel the appointment');
      }
    });
  });
  listEl.querySelectorAll('[data-msg-booking]').forEach((btn) => {
    btn.addEventListener('click', () => {
      switchTab('messages');
    });
  });
}

function openReceiptModal(bk) {
  const host = document.getElementById('bookingPassContent');
  if (!host) return;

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
      <button type="button" class="btn btn-primary full-width" id="receiptMessageBtn">
        Contact Salon
      </button>
      <button type="button" class="btn btn-secondary full-width" id="closeReceiptDoneBtn">
        Done
      </button>
    </div>
  `;

  document.getElementById('closeReceiptDoneBtn')?.addEventListener('click', () => {
    closeModal('bookingPassModal');
  });
  document.getElementById('receiptMessageBtn')?.addEventListener('click', () => {
    closeModal('bookingPassModal');
    switchTab('messages');
  });
  openModal('bookingPassModal');
}

/* ================= VIEW 4: CONTACT THE SALON ================= */
// The chat was replaced with a static contact panel (WhatsApp / Call). No
// unread badge is shown since there is no in-app conversation.
function renderContact() {
  ['navUnreadBadge', 'desktopUnreadBadge'].forEach((id) => {
    const el = document.getElementById(id);
    if (el) {
      el.textContent = '0';
      el.classList.add('hidden');
    }
  });
}

// F2: compute whether the salon is open right now, in the salon timezone.
function renderOpenStatus() {
  const el = document.getElementById('openStatusBadge');
  if (!el) return;
  const now = new Date();
  const dayName = new Intl.DateTimeFormat('en-US', {
    timeZone: SALON_TIMEZONE,
    weekday: 'short'
  })
    .format(now)
    .toLowerCase();
  const dayIndex = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'].indexOf(dayName);
  const closedToday = CLOSED_WEEKDAYS.includes(dayIndex);

  const timeStr = new Intl.DateTimeFormat('en-GB', {
    timeZone: SALON_TIMEZONE,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false
  })
    .format(now);
  const [hh, mm] = timeStr.split(':').map(Number);
  const minutes = hh * 60 + mm;
  const openMin = 7 * 60 + 30;
  const closeMin = 19 * 60;
  const isOpen = !closedToday && minutes >= openMin && minutes < closeMin;

  el.textContent = isOpen ? `Open • ${SALON_HOURS}` : `Closed • ${SALON_HOURS}`;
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
    if (badge) badge.textContent = `${adm.name || 'Nicole'} • +267 ${adm.phone}`;
    const nm = document.getElementById('credOwnerNameInput');
    const ph = document.getElementById('credNewPhoneInput');
    if (nm && !nm.value) nm.value = adm.name || '';
    if (ph && !ph.value) ph.value = adm.phone || '72517904';
  }
}

async function renderAdminView() {
  syncAdminAuthUi();
  if (!store.isAdmin()) return;

  document.querySelectorAll('.admin-tab[data-admin-pane]').forEach((b) => {
    b.classList.toggle('active', b.dataset.adminPane === ui.adminPane);
  });
  document.querySelectorAll('.admin-pane').forEach((p) => {
    p.classList.toggle('hidden', p.id !== `admin-pane-${ui.adminPane}`);
  });

  // Bookings are the server's responsibility — refresh from the server.
  await store.fetchAdminBookings();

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
            </div>
          </div>`;
          })
          .join('')
      : `<p class="muted-text">No bookings match your search.</p>`;

    bkListEl.querySelectorAll('[data-status-sel]').forEach((sel) => {
      sel.addEventListener('change', async (e) => {
        try {
          await store.updateBookingStatus(sel.dataset.statusSel, { status: e.target.value });
          showToast(`Status updated to ${e.target.value}`);
        } catch (err) {
          showToast(err.message || 'Could not update the booking status.');
        }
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
        try {
          await store.updateStyle(st.id, { active: next });
          showToast(next ? 'Service visible to clients' : 'Service hidden from public catalog');
        } catch (err) {
          showToast(err.message || 'Could not update the service.');
        }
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
        try {
          await store.deleteStyle(btn.dataset.delStyle);
          showToast('Service deleted');
        } catch (err) {
          showToast(err.message || 'Could not delete the service.');
        }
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
          </div>`;
          })
          .join('')
      : `<p class="muted-text">Client profiles appear automatically as appointments are booked.</p>`;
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
        try {
          await store.togglePromotion(b.dataset.togglePromo);
          showToast('Promo updated');
        } catch (err) {
          showToast(err.message || 'Could not update the promo.');
        }
      });
    });
    promosEl.querySelectorAll('[data-del-promo]').forEach((b) => {
      b.addEventListener('click', async () => {
        try {
          await store.deletePromotion(b.dataset.delPromo);
          showToast('Promo deleted');
        } catch (err) {
          showToast(err.message || 'Could not delete the promo.');
        }
      });
    });
  }

// Fill both admin category dropdowns from CATEGORIES so they never drift from
// the catalog (previously hardcoded and missing "Twists").
function fillCategorySelects() {
  for (const id of ['newStyleCategory', 'editStyleCategorySelect']) {
    const el = document.getElementById(id);
    if (!el) continue;
    el.innerHTML = CATEGORIES.map(
      (c) => `<option value="${esc(c)}">${esc(c)}</option>`
    ).join('');
  }
}

// Pane 3B: Braid Size × Length Price Matrix Editor
renderMatrixEditor();
}

function renderMatrixEditor() {
  const sizeInput = document.getElementById('matrixSizeInput');
  const lengthInput = document.getElementById('matrixLengthInput');
  const thead = document.querySelector('#matrixEditTable thead');
  const tbody = document.getElementById('matrixEditBody');
  if (!sizeInput || !lengthInput || !thead || !tbody) return;

  // The matrix is keyed by the stable size/length IDs. Labels are display-only.
  const sizeIds = SIZE_OPTIONS.map((s) => s.id);
  const lengthIds = LENGTH_OPTIONS.map((l) => l.id);
  const matrix = getPriceMatrix();
  const official = OFFICIAL_PRICE_MATRIX;

  // Value with an OFFICIAL_PRICE_MATRIX fallback for missing/invalid entries.
  const valueFor = (sizeId, lenId) => {
    const raw = matrix?.[sizeId]?.[lenId];
    const n = Number(raw);
    if (Number.isFinite(n)) return n;
    return Number(official?.[sizeId]?.[lenId] ?? 0);
  };

  // Labels are shown read-only (they do not drive the matrix keys).
  sizeInput.value = sizeIds.map((id) => sizeLabel(id)).join('\n');
  lengthInput.value = lengthIds.map((id) => lengthLabel(id)).join('\n');
  sizeInput.readOnly = true;
  lengthInput.readOnly = true;

  thead.innerHTML = `
    <tr>
      <th>Braid Size</th>
      ${lengthIds.map((l) => `<th>${esc(lengthLabel(l))}</th>`).join('')}
    </tr>`;

  tbody.innerHTML = sizeIds
    .map(
      (sizeId) => `
      <tr>
        <td><strong>${esc(sizeLabel(sizeId))}</strong></td>
        ${lengthIds
          .map(
            (lenId) =>
              `<td><input type="number" class="input-text matrix-price-input" data-size="${esc(sizeId)}" data-length="${esc(lenId)}" min="0" max="5000" value="${valueFor(sizeId, lenId)}" /></td>`
          )
          .join('')}
      </tr>`
    )
    .join('');
}

async function saveMatrixEditor() {
  if (!requireAdminAuth()) return;
  const tbody = document.getElementById('matrixEditBody');
  const statusEl = document.getElementById('matrixSaveStatus');
  if (!tbody) return;

  const sizeIds = SIZE_OPTIONS.map((s) => s.id);
  const lengthIds = LENGTH_OPTIONS.map((l) => l.id);

  // Gather and validate prices, keyed by the STABLE ids (labels are ignored).
  const matrix = {};
  const invalid = [];
  for (const sizeId of sizeIds) {
    matrix[sizeId] = {};
    for (const lenId of lengthIds) {
      const inp = tbody.querySelector(
        `.matrix-price-input[data-size="${sizeId}"][data-length="${lenId}"]`
      );
      const n = Number(inp?.value);
      if (!Number.isFinite(n) || n < 0) {
        invalid.push(`${sizeLabel(sizeId)} / ${lengthLabel(lenId)}`);
        continue;
      }
      matrix[sizeId][lenId] = Math.round(Math.min(5000, n));
    }
  }

  if (invalid.length) {
    if (statusEl) {
      statusEl.textContent = `Please fix invalid prices: ${invalid.join(', ')}`;
      statusEl.style.color = 'var(--danger)';
    }
    showToast('Price matrix has invalid values — fix before saving');
    return;
  }

  try {
    await store.updateMatrix(matrix);
    if (statusEl) {
      statusEl.textContent = '✓ Matrix saved — live on the Price List.';
      statusEl.style.color = 'var(--success)';
    }
    showToast('Price matrix saved');
    await renderAll();
  } catch (err) {
    if (statusEl) {
      statusEl.textContent = `Save failed: ${err.message}`;
      statusEl.style.color = 'var(--text-muted)';
    }
  }
}

// Repair step: reset the matrix to the declared official prices.
async function repairMatrixToOfficial() {
  if (!requireAdminAuth()) return;
  await store.updateMatrix(structuredClone(OFFICIAL_PRICE_MATRIX));
  showToast('Price matrix restored to the official prices');
  await renderAll();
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
  // Match the public time slots so walk-ins use the same list.
  const tmSel = document.getElementById('walkInTimeSelect');
  if (tmSel) {
    tmSel.innerHTML = TIME_SLOTS.map(
      (t) => `<option value="${esc(t)}">${esc(t)}</option>`
    ).join('');
  }
  // Use the salon-timezone date, not UTC.
  const dtInp = document.getElementById('walkInDateInput');
  if (dtInp && !dtInp.value) dtInp.value = getTodayIso();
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

async function renderAll() {
  syncAdminAuthUi();
  renderOpenStatus();
  renderServicesCatalog();
  renderPricesView();
  await renderBookingView();
  renderContact();
  await renderAccountView();
  await renderAdminView();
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

  document.querySelectorAll('[data-close-modal]').forEach((btn) => {
    btn.addEventListener('click', () => closeModal(btn.dataset.closeModal));
  });
  document.querySelectorAll('.modal-backdrop').forEach((bd) => {
    bd.addEventListener('click', (e) => {
      if (e.target === bd) closeModal(bd.id);
    });
  });

  // F4: Escape closes any open modal.
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    document.querySelectorAll('.modal-backdrop:not(.hidden)').forEach((m) => {
      closeModal(m.id);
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
  document.getElementById('bookFlatSpecialtyBtn')?.addEventListener('click', () =>
    jumpToBook('', 'medium', 'midback')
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
    // If signed in to an account, her name/phone come from the account (no need
    // to re-enter them). Otherwise they come from the form fields.
    const signedIn = store.isClient();
    const acct = store.clientSession?.client || {};
    const clientName = String((signedIn ? acct.name : document.getElementById('clientNameInput')?.value) || '').trim();
    const clientPhone = String((signedIn ? acct.phone : document.getElementById('clientPhoneInput')?.value) || '').trim();
    if (!clientName || !clientPhone) {
      showToast('Please enter your full name and phone number');
      return;
    }

    // The server is authoritative: it validates the slot, recomputes the
    // price and issues the booking id. We never send a client-computed total.
    if (isSlotTaken(ui.bookTime)) {
      showToast('That time slot was just booked — please pick another available time');
      renderBookingView();
      return;
    }

    const { style, selectedAddOns } = getBookingCalculation();
    const col = HAIR_COLORS.find((x) => x.id === ui.bookColorId) || HAIR_COLORS[0] || { code: '', name: '' };
    const stylist = STYLISTS.find((x) => x.id === ui.bookStylistId) || STYLISTS[0] || { id: ui.bookStylistId || '', name: 'Salon' };

    try {
      const created = await store.createBooking({
        clientName,
        clientPhone,
        clientPassword: document.getElementById('clientPasswordInput')?.value || '',
        styleId: style.id,
        size: ui.bookSize,
        length: ui.bookLength,
        hairColor: `${col.code || ''} ${col.name || ''}`.trim(),
        stylistId: stylist.id,
        stylistName: stylist.name,
        date: ui.bookDate,
        time: ui.bookTime,
        addOns: selectedAddOns.map((a) => ({ id: a.id, name: a.name, price: a.price })),
        promoCode: ui.appliedPromo?.code || '',
        paymentMethod:
          document.getElementById('paymentMethodSelect')?.value || 'Orange Money',
        notes: document.getElementById('bookingNotesInput')?.value.trim() || ''
      });

      ui.lookupPhone = clientPhone;
      const lk = document.getElementById('lookupPhoneInput');
      if (lk) lk.value = clientPhone;
      // Clear the one-time password field after a successful booking.
      const pw = document.getElementById('clientPasswordInput');
      if (pw) pw.value = '';
      await renderBookingView();
      openReceiptModal(created);
    } catch (err) {
      showToast(err.message || 'Could not complete booking');
    }
  });

  // Client phone lookup
  document.getElementById('lookupPhoneBtn')?.addEventListener('click', async () => {
    ui.lookupPhone = document.getElementById('lookupPhoneInput')?.value.trim() || '';
    if (ui.lookupPhone) store.saveClientPhone(ui.lookupPhone);
    await renderClientBookingsLookup();
  });

  // Booking-form password show/hide (one-time "set password on first booking")
  document.getElementById('toggleClientPassBtn')?.addEventListener('click', (e) => {
    const inp = document.getElementById('clientPasswordInput');
    if (!inp) return;
    const show = inp.type === 'password';
    inp.type = show ? 'text' : 'password';
    e.currentTarget.textContent = show ? 'Hide' : 'Show';
  });

  // ---- Account panel: Log In / Create Account tabs ----
  document.getElementById('acctTabs')?.addEventListener('click', (e) => {
    const tab = e.target.closest('[data-acct-mode]');
    if (!tab) return;
    const mode = tab.dataset.acctMode;
    document.querySelectorAll('#acctTabs [data-acct-mode]').forEach((t) => {
      t.classList.toggle('active', t === tab);
    });
    const loginForm = document.getElementById('acctLoginForm');
    const signupForm = document.getElementById('acctSignupForm');
    if (loginForm) loginForm.classList.toggle('hidden', mode !== 'login');
    if (signupForm) signupForm.classList.toggle('hidden', mode !== 'signup');
  });

  document.getElementById('toggleAcctLoginPassBtn')?.addEventListener('click', (e) => {
    const inp = document.getElementById('acctLoginPassword');
    if (!inp) return;
    const show = inp.type === 'password';
    inp.type = show ? 'text' : 'password';
    e.currentTarget.textContent = show ? 'Hide' : 'Show';
  });

  document.getElementById('toggleAcctSignupPassBtn')?.addEventListener('click', (e) => {
    const inp = document.getElementById('acctSignupPassword');
    if (!inp) return;
    const show = inp.type === 'password';
    inp.type = show ? 'text' : 'password';
    e.currentTarget.textContent = show ? 'Hide' : 'Show';
  });

  document.getElementById('acctLoginForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const phone = document.getElementById('acctLoginPhone')?.value.trim() || '';
    const password = document.getElementById('acctLoginPassword')?.value || '';
    const errEl = document.getElementById('acctLoginError');
    const btn = document.getElementById('acctLoginSubmitBtn');
    if (errEl) errEl.classList.add('hidden');
    if (btn) btn.disabled = true;
    const res = await store.loginClient({ phone, password });
    if (btn) btn.disabled = false;
    if (!res.ok) {
      if (errEl) {
        errEl.textContent = res.error || 'Incorrect phone number or password.';
        errEl.classList.remove('hidden');
      }
      return;
    }
    ui.lookupPhone = res.client?.phone || phone;
    store.saveClientPhone(ui.lookupPhone);
    showToast(`Welcome back, ${res.client?.name || 'client'}`);
    await renderAccountView();
    await renderBookingView();
  });

  document.getElementById('acctSignupForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = document.getElementById('acctSignupName')?.value.trim() || '';
    const phone = document.getElementById('acctSignupPhone')?.value.trim() || '';
    const password = document.getElementById('acctSignupPassword')?.value || '';
    const errEl = document.getElementById('acctSignupError');
    const btn = document.getElementById('acctSignupSubmitBtn');
    if (errEl) errEl.classList.add('hidden');
    if (btn) btn.disabled = true;
    const res = await store.registerClient({ name, phone, password });
    if (btn) btn.disabled = false;
    if (!res.ok) {
      if (errEl) {
        errEl.textContent = res.error || 'Could not create your account.';
        errEl.classList.remove('hidden');
      }
      return;
    }
    ui.lookupPhone = res.client?.phone || phone;
    store.saveClientPhone(ui.lookupPhone);
    showToast(`Account created — welcome, ${res.client?.name || 'client'}`);
    await renderAccountView();
    await renderBookingView();
  });

  document.getElementById('acctLogoutBtn')?.addEventListener('click', () => {
    store.logoutClient();
    showToast('Signed out');
    renderAccountView();
    renderBookingView();
  });

  document.getElementById('clientLogoutBtn')?.addEventListener('click', () => {
    store.logoutClient();
    showToast('Signed out');
    renderAccountView();
    renderBookingView();
  });

  // ================= ADMIN LOGIN & MANAGEMENT EVENTS =================
  document.getElementById('toggleAdminPassBtn')?.addEventListener('click', (e) => {
    const inp = document.getElementById('adminPasswordInput');
    if (!inp) return;
    const show = inp.type === 'password';
    inp.type = show ? 'text' : 'password';
    e.currentTarget.textContent = show ? 'Hide' : 'Show';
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
  document.getElementById('matrixRepairBtn')?.addEventListener('click', repairMatrixToOfficial);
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
    ui.newStyleImage = (await store.uploadImage(file)) || (await compressImageFile(file, 920, 0.84));
    const img = document.getElementById('newStylePreviewImg');
    if (img) img.src = ui.newStyleImage;
  });

  document.getElementById('editStylePhotoInput')?.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    ui.editStyleImage = (await store.uploadImage(file)) || (await compressImageFile(file, 920, 0.84));
    const img = document.getElementById('editStylePreviewImg');
    if (img) img.src = ui.editStyleImage;
  });

  document.getElementById('addStyleForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!requireAdminAuth()) return;
    const name = document.getElementById('newStyleName')?.value.trim();
    if (!name) return;
    const pricingMode = document.getElementById('newStylePricingMode')?.value || 'matrix';
    try {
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
  } catch (err) {
    showToast(err.message || 'Could not add the service.');
  }
  });

  document.getElementById('editStyleForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!requireAdminAuth()) return;
    const id = document.getElementById('editStyleIdInput')?.value;
    if (!id) return;
    const pricingMode = document.getElementById('editStylePricingMode')?.value || 'matrix';
    const num = Number(document.getElementById('editStyleFlatPriceInput')?.value || 0);
    try {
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
    } catch (err) {
      showToast(err.message || 'Could not update the service.');
    }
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
    let created;
    try {
      created = await store.createPromotion(getDraftPromo());
    } catch (err) {
      showToast(err.message || 'Could not create the promo.');
      return;
    }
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

  document.getElementById('shareFlyerBtn')?.addEventListener('click', () => {
    switchTab('messages');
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

  // Skip the splash on repeat visits served from the service-worker cache
  // (navigator.serviceWorker.controller is set). It only plays on the first,
  // uncached load.
  if (navigator.serviceWorker?.controller) {
    splash?.remove();
    document.body.classList.remove('splash-locked');
    return;
  }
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

  // F3: keep the splash under ~2.2s so the app is usable quickly.
  const duration = 2200;
  const start = performance.now();

  const tick = (now) => {
    if (dismissed) return;
    const elapsed = now - start;
    const progress = Math.min(1, elapsed / duration);
    // Gentle ease so the bar advances smoothly
    const eased = 1 - Math.pow(1 - progress, 3);
    const pct = Math.round(eased * 100);

    if (fillEl) fillEl.style.width = `${pct}%`;
    if (pctEl) pctEl.textContent = `${pct}%`;
    if (statusEl) {
      if (pct < 30) statusEl.textContent = 'Preparing the salon...';
      else if (pct < 70) statusEl.textContent = 'Loading your style guide...';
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

// D2: poll the server for new bookings every 30s while signed in as admin,
// keeping the bookings tab badge live without a manual refresh.
function startAdminBookingPolling() {
  const refresh = async () => {
    if (!store.isAdmin()) return;
    const bookings = await store.fetchAdminBookings();
    const badge = document.getElementById('adminTabBookingsCount');
    if (badge && Array.isArray(bookings)) {
      badge.textContent = String(bookings.length);
    }
    if (ui.adminPane === 'bookings' || ui.adminPane === 'overview') {
      await renderAdminView();
    }
  };
  setInterval(refresh, 30000);
}

function init() {
  initViewportEngine();
  runAnimatedSplashScreen();
  bindEvents();
  fillCategorySelects();
  store.subscribe(() => renderAll());
  renderAll();
  // "Like Facebook": when the client is not signed in, offer the login
  // panel first thing after the loading page — open the Account view
  // directly instead of landing on Services.
  if (!store.isClient()) {
    switchTab('account');
  }
  store.syncFromServer();
  startAdminBookingPolling();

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
