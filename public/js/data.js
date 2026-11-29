// Nicole Beauty Parlour — Catalog, Pricing Matrix & Starter Data
// All demo/mockup content has been cleared. Re-enter your real salon data below.

export const SALON_INFO = {
  name: '',
  tagline: '',
  phoneRaw: '',
  phoneIntl: '',
  phoneDisplay: '',
  instagram: '',
  location: '',
  hours: '',
  currency: '',
  symbol: '',
  logo: '',
  logoDarkInk: '',
  logoLightInk: '',
  wordmarkDark: '',
  wordmarkLight: '',
  priceSheetImage: ''
};

export const SIZE_OPTIONS = [
  { id: 'jumbo', label: 'Jumbo' },
  { id: 'large', label: 'Large' },
  { id: 'medium', label: 'Medium' },
  { id: 'smedium', label: 'S_Medium' },
  { id: 'small', label: 'Small' },
];

export const LENGTH_OPTIONS = [
  { id: 'midback', label: 'Midback' },
  { id: 'butt', label: 'Butt Length' },
  { id: 'knee', label: 'Knee Length' },
];

export const HAIR_COLORS = [
  { id: '1b', code: '1B', name: 'Jet Black' },
  { id: '27', code: '27', name: 'Light Blonde' },
  { id: '1b27', code: '1B/27', name: 'Black-Blonde Mix' },
  { id: '4', code: '4', name: 'Brown' },
  { id: '1b4', code: '1B/4', name: 'Brown-Black Mix' },
  { id: '30', code: '30', name: 'Auburn' },
  { id: '613', code: '613', name: 'Platinum Blonde' },
  { id: '2', code: '2', name: 'Dark Brown' }
];

// Salon operates in Gaborone, Botswana (UTC+2, no DST). Dates are computed in
// this timezone so the booking calendar matches the salon's local day.
export const SALON_TIMEZONE = 'Africa/Gaborone';

// Day-of-week indices that the salon is closed (0 = Sunday). Edit to match the
// salon's real weekly closing day(s).
export const CLOSED_WEEKDAYS = [0];

export const SALON_HOURS = '07:30–19:00';

export const OFFICIAL_PRICE_MATRIX = {
  jumbo: { midback: 130, butt: 160, knee: 200 },
  large: { midback: 160, butt: 200, knee: 250 },
  medium: { midback: 180, butt: 250, knee: 300 },
  smedium: { midback: 200, butt: 300, knee: 400 },
  small: { midback: 250, butt: 350, knee: 500 },
};

// Live matrix — starts as the static default, then updated from the server
// or by the admin Price Matrix editor. calculateStylePrice reads this.
let liveMatrix = structuredClone(OFFICIAL_PRICE_MATRIX);

export function setPriceMatrix(matrix) {
  if (matrix && typeof matrix === 'object') {
    liveMatrix = structuredClone(matrix);
  }
}

export function getPriceMatrix() {
  return structuredClone(liveMatrix);
}

export const SPECIALTY_FLAT_PRICE = 250; // Pick n' Drop / Switch / Hardread / Softdread

export function calculateStylePrice(style, sizeId = 'medium', lengthId = 'midback') {
  if (!style) return 0;

  // Flat-rate styles (Pick n' Drop / Switch / Hardread / Softdread).
  if (style.pricingMode === 'flat') {
    let base = Number(style.flatPrice);
    if (!Number.isFinite(base) || base <= 0) base = SPECIALTY_FLAT_PRICE;
    return lengthId === 'knee' ? base + 50 : base;
  }

  // A per-style custom matrix, when present and holding a valid price.
  const custom = style.customMatrix?.[sizeId]?.[lengthId];
  if (Number.isFinite(Number(custom)) && Number(custom) > 0) {
    return Number(custom);
  }

  // Live matrix, with an OFFICIAL_PRICE_MATRIX fallback so a missing or empty
  // matrix never yields 0 / NaN.
  const sizeRow =
    liveMatrix[sizeId] ||
    OFFICIAL_PRICE_MATRIX[sizeId] ||
    OFFICIAL_PRICE_MATRIX.medium ||
    liveMatrix.medium;
  let matrixPrice = Number(sizeRow?.[lengthId] ?? sizeRow?.midback);
  if (!Number.isFinite(matrixPrice) || matrixPrice <= 0) {
    matrixPrice = Number(OFFICIAL_PRICE_MATRIX[sizeId]?.[lengthId] ?? OFFICIAL_PRICE_MATRIX.medium?.midback ?? 0);
  }
  const styleOffset = Number(style.priceOffset) || 0;
  const value = matrixPrice + styleOffset;
  return Math.max(80, Number.isFinite(value) ? value : 80);
}

export const CATEGORIES = [
  'Knotless',
  'Twists',
  'Box Braids',
  'Softdread & Switch',
  'Boho & Curls',
  'Updos & Buns',
  'Cornrows'
];

export const ADD_ONS = [
  { id: 'extra-pack', name: 'Extra Hair Pack', tag: 'Extra length/volume', price: 50 },
  { id: 'beads', name: 'Beads & Accessories', tag: 'Embellishment', price: 75 },
  { id: 'hardread-finish', name: 'Hardread Finish', tag: 'Crisp edges', price: 50 }
];

// Booking chairs. Names are neutral placeholders the owner can confirm/edit;
// they are not personal data.
export const STYLISTS = [
  { id: 'chair-1', name: 'Braider 1', chair: 'Chair 1', avatar: '', rating: 5.0, specialty: 'Knotless • Box Braids' },
  { id: 'chair-2', name: 'Braider 2', chair: 'Chair 2', avatar: '', rating: 5.0, specialty: 'Twists • Softdread' },
  { id: 'chair-3', name: 'Braider 3', chair: 'Chair 3', avatar: '', rating: 5.0, specialty: 'Boho • Updos' }
];

// Start times within the salon's 07:30–19:00 operating hours.
export const TIME_SLOTS = [
  '07:30',
  '09:00',
  '10:30',
  '12:00',
  '13:30',
  '15:00',
  '16:30',
  '18:00'
];

// Real salon hairstyles — prices come from the live size × length matrix
// (calculateStylePrice). Photos are intentionally left empty; the owner adds
// them later from the admin "Services, Prices & Availability" panel.
export const INITIAL_HAIRSTYLES = [
  {
    id: 'knotless',
    name: 'Knotless',
    category: 'Knotless',
    image: '',
    pricingMode: 'matrix',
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

export const INITIAL_PROMOTIONS = [];

export const INITIAL_BOOKINGS = [];

export const INITIAL_THREADS = [];
