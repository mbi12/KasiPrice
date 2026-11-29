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
  calculateStylePrice
} from '../public/js/data.js';
import { createApp } from '../server.js';

test('Catalog & pricing data layer holds real salon prices', () => {
  // Real Knotless / Box Braids / Twist matrix is populated.
  assert.equal(OFFICIAL_PRICE_MATRIX.jumbo.midback, 130);
  assert.equal(OFFICIAL_PRICE_MATRIX.jumbo.butt, 160);
  assert.equal(OFFICIAL_PRICE_MATRIX.jumbo.knee, 200);
  assert.equal(OFFICIAL_PRICE_MATRIX.large.midback, 160);
  assert.equal(OFFICIAL_PRICE_MATRIX.medium.midback, 180);
  assert.equal(OFFICIAL_PRICE_MATRIX.medium.knee, 300);
  assert.equal(OFFICIAL_PRICE_MATRIX.smedium.midback, 200);
  assert.equal(OFFICIAL_PRICE_MATRIX.smedium.knee, 400);
  assert.equal(OFFICIAL_PRICE_MATRIX.small.midback, 250);
  assert.equal(OFFICIAL_PRICE_MATRIX.small.knee, 500);

  // Size & length options drive the matrix table.
  assert.equal(SIZE_OPTIONS.length, 5);
  assert.equal(LENGTH_OPTIONS.length, 3);

  // Flat specialty rate (Pick n' Drop / Switch / Hardread / Softdread).
  assert.equal(SPECIALTY_FLAT_PRICE, 250);

  // Real salon hairstyles are seeded (photos added later by the owner).
  assert.equal(INITIAL_HAIRSTYLES.length, 7);
  assert.ok(INITIAL_HAIRSTYLES.some((s) => s.id === 'knotless' && s.pricingMode === 'matrix'));
  assert.ok(INITIAL_HAIRSTYLES.some((s) => s.id === 'softdread' && s.pricingMode === 'flat'));
  assert.ok(INITIAL_HAIRSTYLES.every((s) => !s.image)); // photos added later

  // Demo/mockup records remain cleared.
  assert.equal(INITIAL_PROMOTIONS.length, 0);
  assert.equal(INITIAL_BOOKINGS.length, 0);
  assert.equal(INITIAL_THREADS.length, 0);

  // Price calculation resolves against the real matrix.
  assert.equal(calculateStylePrice(null, 'medium', 'midback'), 0);
  assert.equal(calculateStylePrice({}, 'medium', 'midback'), 180);
  assert.equal(calculateStylePrice({}, 'small', 'knee'), 500);

  // A flat-price style still resolves.
  const flat = { pricingMode: 'flat', flatPrice: 250 };
  assert.equal(calculateStylePrice(flat, 'medium', 'midback'), 250);
  assert.equal(calculateStylePrice(flat, 'small', 'knee'), 300);
});

test('REST API endpoints support styles, bookings, promotions & two-way messaging', async () => {
  const app = createApp();
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const { port } = server.address();
  const base = `http://127.0.0.1:${port}`;

  try {
    // 1. Health check reflects the seeded real catalog
    const healthRes = await fetch(`${base}/api/health`);
    assert.equal(healthRes.status, 200);
    const health = await healthRes.json();
    assert.equal(health.ok, true);
    assert.equal(health.stylesCount, 7);
    assert.equal(health.promotionsCount, 0);
    assert.equal(health.bookingsCount, 0);

    // 2. Add a new hairstyle (flat-priced so it resolves without a matrix)
    const styleRes = await fetch(`${base}/api/styles`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Test Waist Boho Twists',
        category: 'Twists',
        pricingMode: 'flat',
        flatPrice: 250,
        defaultSize: 'medium',
        defaultLength: 'butt'
      })
    });
    assert.equal(styleRes.status, 201);
    const createdStyle = await styleRes.json();
    assert.equal(createdStyle.name, 'Test Waist Boho Twists');
    assert.equal(createdStyle.computedStartingPrice, 250);

    // 3. Launch a new advertisement
    const promoRes = await fetch(`${base}/api/promotions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
        title: 'Festive Braids Flash Deal',
        discountPercent: 20,
        code: 'test20'
      })
    });
    assert.equal(promoRes.status, 201);
    const createdPromo = await promoRes.json();
    assert.equal(createdPromo.code, 'TEST20');

    // 4. Client account: register, then book with the account identity
    const regRes = await fetch(`${base}/api/client/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Test Client',
        phone: '72000111',
        password: 'secret123'
      })
    });
    assert.equal(regRes.status, 201);
    const regBody = await regRes.json();
    assert.equal(regBody.ok, true);
    assert.ok(regBody.token);
    assert.equal(regBody.client.phone, '72000111');

    const bkRes = await fetch(`${base}/api/bookings`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${regBody.token}`
      },
      body: JSON.stringify({
        styleName: 'Test Waist Boho Twists',
        stylistId: 'nicole',
        date: '2026-12-19',
        time: '14:30',
        total: 240
      })
    });
    assert.equal(bkRes.status, 201);
    const createdBooking = await bkRes.json();
    assert.match(createdBooking.id, /^NBP-/);
    // Name/phone come from the account, not the request body
    assert.equal(createdBooking.clientName, 'Test Client');
    assert.equal(createdBooking.clientPhone, '72000111');
    assert.equal(createdBooking.depositPaid, false);

    // Signed-in client sees only their own bookings
    const mineRes = await fetch(`${base}/api/client/bookings`, {
      headers: { Authorization: `Bearer ${regBody.token}` }
    });
    assert.equal(mineRes.status, 200);
    const mineBody = await mineRes.json();
    assert.equal(mineBody.bookings.length, 1);
    assert.equal(mineBody.bookings[0].id, createdBooking.id);

    // Same braider + date + time must reject with 409 Conflict
    const conflictRes = await fetch(`${base}/api/bookings`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${regBody.token}`
      },
      body: JSON.stringify({
        styleName: 'Box Braids',
        stylistId: 'nicole',
        date: '2026-12-19',
        time: '14:30',
        total: 180
      })
    });
    assert.equal(conflictRes.status, 409);

    // Booking changes require auth: no token → 401, owner token → 200
    const noAuthRes = await fetch(`${base}/api/bookings/${createdBooking.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'Cancelled' })
    });
    assert.equal(noAuthRes.status, 401);

    // Mark deposit paid & cancel test booking so slot frees up cleanly
    const depRes = await fetch(`${base}/api/bookings/${createdBooking.id}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${regBody.token}`
      },
      body: JSON.stringify({ depositPaid: true, status: 'Cancelled' })
    });
    assert.equal(depRes.status, 200);
    const updatedBooking = await depRes.json();
    assert.equal(updatedBooking.depositPaid, true);

    // 5. Two-way messaging with a smart salon reply
    const msgRes = await fetch(`${base}/api/messages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        threadId: 'test-thread',
        sender: 'client',
        text: 'How much are your prices in pula?',
        autoReply: true
      })
    });
    assert.equal(msgRes.status, 201);
    const msgPayload = await msgRes.json();
    assert.ok(msgPayload.replyMessage);
    assert.equal(typeof msgPayload.replyMessage.text, 'string');

    // Clean up test items
    await fetch(`${base}/api/styles/${createdStyle.id}`, { method: 'DELETE' });
    await fetch(`${base}/api/promotions/${createdPromo.id}`, { method: 'DELETE' });
  } finally {
    server.close();
  }
});

test('Client account: register, login, session token, own-bookings gating', async () => {
  const app = createApp();
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const { port } = server.address();
  const base = `http://127.0.0.1:${port}`;

  try {
    // Register a new client account
    const regRes = await fetch(`${base}/api/client/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Grace M', phone: '+267 71 222 333', password: 'gracepass' })
    });
    assert.equal(regRes.status, 201);
    const regBody = await regRes.json();
    assert.equal(regBody.client.phone, '71222333');
    const token = regBody.token;

    // Duplicate phone is rejected
    const dupRes = await fetch(`${base}/api/client/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Other', phone: '71222333', password: 'otherpass' })
    });
    assert.equal(dupRes.status, 409);

    // Session check with the registered token
    const sesRes = await fetch(`${base}/api/client/session`, {
      headers: { Authorization: `Bearer ${token}` }
    });
    assert.equal(sesRes.status, 200);
    const sesBody = await sesRes.json();
    assert.equal(sesBody.authenticated, true);
    assert.equal(sesBody.client.name, 'Grace M');

    // Login with correct credentials
    const loginRes = await fetch(`${base}/api/client/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone: '71222333', password: 'gracepass' })
    });
    assert.equal(loginRes.status, 200);
    const loginBody = await loginRes.json();
    assert.equal(loginBody.ok, true);
    assert.ok(loginBody.token);

    // Wrong password fails
    const badRes = await fetch(`${base}/api/client/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone: '71222333', password: 'wrongpass' })
    });
    assert.equal(badRes.status, 401);

    // Client bookings endpoint requires auth
    const noAuthRes = await fetch(`${base}/api/client/bookings`);
    assert.equal(noAuthRes.status, 401);

    // Short password is rejected at registration
    const shortRes = await fetch(`${base}/api/client/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'S', phone: '73000999', password: '123' })
    });
    assert.equal(shortRes.status, 400);
  } finally {
    server.close();
  }
});

test('Admin Phone + Password authentication, session token, style editing & credential rotation', async () => {
  const app = createApp();
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const { port } = server.address();
  const base = `http://127.0.0.1:${port}`;

  try {
    // 1. Public /api/state never exposes admin passwordHash
    const stateRes = await fetch(`${base}/api/state`);
    const pubState = await stateRes.json();
    assert.equal(pubState.admin, undefined);

    // 2. Wrong password must fail with 401
    const badRes = await fetch(`${base}/api/admin/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone: '72517904', password: 'WrongPassword!' })
    });
    assert.equal(badRes.status, 401);

    // 3. Valid Botswana formatted phone + password succeeds and returns token
    const loginRes = await fetch(`${base}/api/admin/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone: '+267 72 517 904', password: 'Nicole2026' })
    });
    assert.equal(loginRes.status, 200);
    const loginBody = await loginRes.json();
    assert.equal(loginBody.ok, true);
    assert.ok(loginBody.token);
    assert.equal(loginBody.admin.phone, '72517904');

    // 4. Verify /api/admin/session with Bearer token
    const sesRes = await fetch(`${base}/api/admin/session`, {
      headers: { Authorization: `Bearer ${loginBody.token}` }
    });
    assert.equal(sesRes.status, 200);
    const sesBody = await sesRes.json();
    assert.equal(sesBody.authenticated, true);

    // 5. Edit a hairstyle via PATCH /api/styles/:id (create one first on the empty shell)
    const createRes = await fetch(`${base}/api/styles`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${loginBody.token}`
      },
      body: JSON.stringify({ name: 'Admin Edit Target', category: 'Knotless' })
    });
    assert.equal(createRes.status, 201);
    const editTarget = await createRes.json();

    const editRes = await fetch(`${base}/api/styles/${editTarget.id}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${loginBody.token}`
      },
      body: JSON.stringify({ badge: 'VIP Favorite' })
    });
    assert.equal(editRes.status, 200);
    const edited = await editRes.json();
    assert.equal(edited.badge, 'VIP Favorite');

    // Clean up the edit target
    await fetch(`${base}/api/styles/${editTarget.id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${loginBody.token}` }
    });

    // 6. Rotate admin credentials and restore back to defaults
    const rotRes = await fetch(`${base}/api/admin/credentials`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${loginBody.token}`
      },
      body: JSON.stringify({
        currentPassword: 'Nicole2026',
        newPhone: '71999888',
        newPassword: 'NewVaultPassword99'
      })
    });
    assert.equal(rotRes.status, 200);
    const rotBody = await rotRes.json();
    assert.equal(rotBody.admin.phone, '71999888');

    // Restore default phone & password
    const restoreRes = await fetch(`${base}/api/admin/credentials`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${rotBody.token}`
      },
      body: JSON.stringify({
        currentPassword: 'NewVaultPassword99',
        newPhone: '72517904',
        newPassword: 'Nicole2026'
      })
    });
    assert.equal(restoreRes.status, 200);
  } finally {
    server.close();
  }
});

test('Salon settings: public read, owner-only write, hours validation', async () => {
  const app = createApp();
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const { port } = server.address();
  const base = `http://127.0.0.1:${port}`;

  try {
    // 1. Public read returns default salon settings
    const getRes = await fetch(`${base}/api/settings`);
    assert.equal(getRes.status, 200);
    const getBody = await getRes.json();
    assert.equal(getBody.settings.name, 'Nicole Beauty Parlour');
    assert.equal(getBody.settings.phone, '72517904');
    assert.ok(getBody.settings.hours[1].open);
    assert.equal(getBody.settings.hours[0].closed, true); // Sunday closed

    // 2. Write without admin token → 401
    const noAuth = await fetch(`${base}/api/settings`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Hacker Salon' })
    });
    assert.equal(noAuth.status, 401);

    // 3. Owner token → 200 and values persist
    const loginRes = await fetch(`${base}/api/admin/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone: '+267 72 517 904', password: 'Nicole2026' })
    });
    assert.equal(loginRes.status, 200);
    const { token } = await loginRes.json();

    const patchRes = await fetch(`${base}/api/settings`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({
        name: 'Nicole Beauty Parlour Serowe',
        phone: '+267 71 999 888',
        address: 'Serowe Village, Botswana'
      })
    });
    assert.equal(patchRes.status, 200);
    const patchBody = await patchRes.json();
    assert.equal(patchBody.settings.name, 'Nicole Beauty Parlour Serowe');
    assert.equal(patchBody.settings.phone, '71999888');
    assert.equal(patchBody.settings.address, 'Serowe Village, Botswana');

    // 4. Re-read reflects the update
    const reread = await (await fetch(`${base}/api/settings`)).json();
    assert.equal(reread.settings.name, 'Nicole Beauty Parlour Serowe');

    // 5. Invalid hours → 400 (close before open)
    const badHours = await fetch(`${base}/api/settings`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ hours: { 1: { open: '18:00', close: '09:00' } } })
    });
    assert.equal(badHours.status, 400);

    // 6. Valid hours update → 200, Sunday stays closed
    const goodHours = await fetch(`${base}/api/settings`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({
        hours: {
          1: { open: '09:00', close: '19:00' },
          0: { closed: true }
        }
      })
    });
    assert.equal(goodHours.status, 200);
    const hoursBody = await goodHours.json();
    assert.equal(hoursBody.settings.hours[1].open, '09:00');
    assert.equal(hoursBody.settings.hours[1].close, '19:00');
    assert.equal(hoursBody.settings.hours[0].closed, true);

    // Restore defaults so other tests are unaffected
    await fetch(`${base}/api/settings`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({
        name: 'Nicole Beauty Parlour',
        phone: '72517904',
        address: 'Serowe, Botswana',
        hours: {
          1: { open: '08:00', close: '18:00' },
          0: { closed: true }
        }
      })
    });
  } finally {
    server.close();
  }
});
