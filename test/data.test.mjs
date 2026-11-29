import test from 'node:test';
import assert from 'node:assert/strict';
import {
  OFFICIAL_PRICE_MATRIX,
  SIZE_OPTIONS,
  LENGTH_OPTIONS,
  SPECIALTY_FLAT_PRICE,
  INITIAL_HAIRSTYLES,
  INITIAL_PROMOTIONS,
  INITIAL_BOOKINGS,
  INITIAL_THREADS,
  calculateStylePrice,
  setPriceMatrix,
  getPriceMatrix
} from '../public/js/data.js';

test('Pricing data layer holds the real salon matrix', () => {
  assert.deepEqual(OFFICIAL_PRICE_MATRIX.jumbo, { midback: 130, butt: 160, knee: 200 });
  assert.deepEqual(OFFICIAL_PRICE_MATRIX.large, { midback: 160, butt: 200, knee: 250 });
  assert.deepEqual(OFFICIAL_PRICE_MATRIX.medium, { midback: 180, butt: 250, knee: 300 });
  assert.deepEqual(OFFICIAL_PRICE_MATRIX.smedium, { midback: 200, butt: 300, knee: 400 });
  assert.deepEqual(OFFICIAL_PRICE_MATRIX.small, { midback: 250, butt: 350, knee: 500 });
});

test('Size & length options drive the matrix table', () => {
  assert.equal(SIZE_OPTIONS.length, 5);
  assert.deepEqual(SIZE_OPTIONS.map((s) => s.id), ['jumbo', 'large', 'medium', 'smedium', 'small']);
  assert.equal(LENGTH_OPTIONS.length, 3);
  assert.deepEqual(LENGTH_OPTIONS.map((l) => l.id), ['midback', 'butt', 'knee']);
});

test('Flat specialty rate is P250 (+P50 knee)', () => {
  assert.equal(SPECIALTY_FLAT_PRICE, 250);
  const flat = { pricingMode: 'flat', flatPrice: 250 };
  assert.equal(calculateStylePrice(flat, 'medium', 'midback'), 250);
  assert.equal(calculateStylePrice(flat, 'medium', 'butt'), 250);
  assert.equal(calculateStylePrice(flat, 'small', 'knee'), 300);
});

test('calculateStylePrice resolves against the live matrix', () => {
  // Default live matrix equals the official matrix.
  assert.equal(calculateStylePrice({}, 'medium', 'midback'), 180);
  assert.equal(calculateStylePrice({}, 'small', 'knee'), 500);
  assert.equal(calculateStylePrice(null, 'medium', 'midback'), 0);
  assert.equal(calculateStylePrice({}, 'jumbo', 'butt'), 160);

  // A style offset raises the matrix price (floored at P80).
  const offset = { pricingMode: 'matrix', priceOffset: 20 };
  assert.equal(calculateStylePrice(offset, 'medium', 'midback'), 200);

  // A custom matrix overrides the live matrix for that style.
  const custom = { pricingMode: 'matrix', customMatrix: { medium: { midback: 999 } } };
  assert.equal(calculateStylePrice(custom, 'medium', 'midback'), 999);
});

test('Live matrix setter/getter round-trips and is defensive', () => {
  const original = getPriceMatrix();
  setPriceMatrix({ a: { b: 1 } });
  assert.deepEqual(getPriceMatrix(), { a: { b: 1 } });
  setPriceMatrix(null);
  assert.deepEqual(getPriceMatrix(), { a: { b: 1 } }); // rejects invalid input
  setPriceMatrix(original);
  assert.deepEqual(getPriceMatrix(), original);
});

test('Catalog seed holds the 7 real hairstyles with no demo photos', () => {
  assert.equal(INITIAL_HAIRSTYLES.length, 7);
  assert.ok(INITIAL_HAIRSTYLES.some((s) => s.id === 'knotless' && s.pricingMode === 'matrix'));
  assert.ok(INITIAL_HAIRSTYLES.some((s) => s.id === 'softdread' && s.pricingMode === 'flat'));
  assert.ok(INITIAL_HAIRSTYLES.every((s) => !s.image));

  // Demo/mockup records remain cleared.
  assert.equal(INITIAL_PROMOTIONS.length, 0);
  assert.equal(INITIAL_BOOKINGS.length, 0);
  assert.equal(INITIAL_THREADS.length, 0);
});
