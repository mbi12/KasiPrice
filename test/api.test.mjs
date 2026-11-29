import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../server.js';
import {
  hashPassword,
  verifyPassword,
  signAdminToken,
  verifyAdminToken
} from '../lib/auth.js';

// Isolate the memory driver to a temp file and configure real (test) secrets.
const TMP_DB = path.join(os.tmpdir(), `nbp-test-${Date.now()}.json`);
process.env.STORAGE_DRIVER = 'memory';
process.env.NBP_DATA_FILE = TMP_DB;
process.env.ADMIN_TOKEN_SECRET = 'test-secret-please-change';
process.env.ADMIN_PHONE = '72517904';
process.env.ADMIN_PASSWORD = 'TestPass123';
process.env.SITE_URL = 'https://nicole-beauty-parlour.vercel.app';

function withApp(fn) {
  return (async () => {
    const app = await createApp();
    const server = app.listen(0, '127.0.0.1');
    await new Promise((resolve) => server.once('listening', resolve));
    const { port } = server.address();
    const base = `http://127.0.0.1:${port}`;
    try {
      return await fn(base);
    } finally {
      server.close();
    }
  })();
}

function jfetch(base, method, url, { body, token, origin } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (origin) headers.Origin = origin;
  return fetch(`${base}${url}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined
  });
}

// ---------- helpers (lib/auth) ----------
test('auth helpers hash/verify and sign/verify tokens (12h expiry)', () => {
  const hash = hashPassword('secret', 'salt123');
  assert.ok(hash.includes('salt123:'));
  assert.ok(verifyPassword('secret', hash));
  assert.equal(verifyPassword('wrong', hash), false);
  assert.equal(verifyPassword('secret', 'not-a-hash'), false);

  const token = signAdminToken('72517904', 'k');
  const payload = verifyAdminToken(token, 'k');
  assert.equal(payload.phone, '72517904');
  assert.equal(payload.role, 'owner');
  assert.ok(payload.exp - Date.now() <= 12 * 60 * 60 * 1000 + 1000);

  assert.equal(verifyAdminToken(token, 'other-key'), null);
  assert.equal(verifyAdminToken('garbage', 'k'), null);

  // Tampered token (expired payload) is rejected.
  const forgedPayload = Buffer.from(
    JSON.stringify({ phone: '72517904', role: 'owner', exp: Date.now() - 1000 })
  ).toString('base64url');
  assert.equal(verifyAdminToken(`${forgedPayload}.abc`, 'k'), null);
});

// ---------- privacy ----------
test('privacy: /api/state is public but leaks no bookings or messages', async () => {
  await withApp(async (base) => {
    const res = await jfetch(base, 'GET', '/api/state');
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.ok(Array.isArray(data.styles));
    assert.ok(Array.isArray(data.promotions));
    assert.ok(data.matrix);
    // Must not expose private data.
    assert.equal(data.bookings, undefined);
    assert.equal(data.threads, undefined);
    assert.equal(data.messages, undefined);
    assert.equal(data.admin, undefined);
  });
});

// ---------- auth ----------
test('auth: no default credentials; env login works; writes require token', async () => {
  await withApp(async (base) => {
    // Wrong password is rejected (no starter fallback).
    const bad = await jfetch(base, 'POST', '/api/admin/login', {
      body: { phone: '72517904', password: 'WrongPass' }
    });
    assert.equal(bad.status, 401);

    // Valid env credentials succeed.
    const login = await jfetch(base, 'POST', '/api/admin/login', {
      body: { phone: '+267 72 517 904', password: 'TestPass123' }
    });
    assert.equal(login.status, 200);
    const { token } = await login.json();
    assert.ok(token);

    // Session check.
    const ses = await jfetch(base, 'GET', '/api/admin/session', { token });
    assert.equal(ses.status, 200);
    assert.equal((await ses.json()).authenticated, true);

    // Write routes require a token (no-token is 401).
    const noAuth = await jfetch(base, 'POST', '/api/styles', {
      body: { name: 'Should Not Create' }
    });
    assert.equal(noAuth.status, 401);

    const badToken = await jfetch(base, 'POST', '/api/styles', {
      body: { name: 'Should Not Create' },
      token: 'not-a-valid-token'
    });
    assert.equal(badToken.status, 401);

    // Valid token works and returns the created style.
    const create = await jfetch(base, 'POST', '/api/styles', {
      body: { name: 'Test Wave', category: 'Boho & Curls', pricingMode: 'flat', flatPrice: 300 },
      token
    });
    assert.equal(create.status, 201);
    const created = await create.json();
    assert.equal(created.style.name, 'Test Wave');

    // Admin list is protected.
    const noAuthAdmin = await jfetch(base, 'GET', '/api/admin/bookings');
    assert.equal(noAuthAdmin.status, 401);
    const adminBookings = await jfetch(base, 'GET', '/api/admin/bookings', { token });
    assert.equal(adminBookings.status, 200);

    // Cleanup.
    await jfetch(base, 'DELETE', `/api/styles/${created.style.id}`, { token });
  });
});

test('auth: CORS is restricted to the configured site origin', async () => {
  await withApp(async (base) => {
    // Same-origin allowed.
    const ok = await jfetch(base, 'GET', '/api/state', {
      origin: 'https://nicole-beauty-parlour.vercel.app'
    });
    assert.equal(ok.status, 200);
    assert.equal(ok.headers.get('access-control-allow-origin'), 'https://nicole-beauty-parlour.vercel.app');

    // Disallowed origin gets no CORS allow-origin header.
    const bad = await jfetch(base, 'GET', '/api/state', { origin: 'https://evil.example.com' });
    assert.equal(bad.status, 200);
    assert.equal(bad.headers.get('access-control-allow-origin'), null);
  });
});

// ---------- booking ----------
test('booking: server recomputes price, issues id, and rejects double-booking (409)', async () => {
  await withApp(async (base) => {
    // Seed a booking: client-supplied total is ignored.
    const res = await jfetch(base, 'POST', '/api/bookings', {
      body: {
        clientName: 'Test Client',
        clientPhone: '+267 72 000 111',
        styleId: 'knotless',
        size: 'jumbo',
        length: 'midback',
        stylistId: 'chair-1',
        stylistName: 'Nicole',
        date: '2026-12-19',
        time: '14:30',
        total: 1 // must be ignored
      }
    });
    assert.equal(res.status, 201);
    const { booking } = await res.json();
    assert.match(booking.id, /^NBP-/);
    assert.equal(booking.total, 130); // jumbo × midback from the matrix
    assert.equal(booking.status, 'Confirmed');
    assert.equal(booking.sizeLabel, 'Jumbo');

    // Same braider + date + time -> 409 Conflict.
    const conflict = await jfetch(base, 'POST', '/api/bookings', {
      body: {
        clientName: 'Other',
        clientPhone: '+267 72 000 222',
        styleId: 'box-braids',
        size: 'large',
        length: 'butt',
        stylistId: 'chair-1',
        stylistName: 'Nicole',
        date: '2026-12-19',
        time: '14:30'
      }
    });
    assert.equal(conflict.status, 409);
  });
});

test('booking: invalid promo and bad input are rejected', async () => {
  await withApp(async (base) => {
    const badPromo = await jfetch(base, 'POST', '/api/bookings', {
      body: {
        clientName: 'A',
        clientPhone: '+267 72 000 333',
        styleId: 'knotless',
        size: 'medium',
        length: 'midback',
        stylistId: 'chair-2',
        date: '2026-12-20',
        time: '09:00',
        promoCode: 'NOPE'
      }
    });
    assert.equal(badPromo.status, 400);

    const missing = await jfetch(base, 'POST', '/api/bookings', {
      body: { clientName: 'A' }
    });
    assert.equal(missing.status, 400);
  });
});

test('booking: client lookup by phone; cancel restricted to own phone match', async () => {
  await withApp(async (base) => {
    const login = await jfetch(base, 'POST', '/api/admin/login', {
      body: { phone: '72517904', password: 'TestPass123' }
    });
    const { token } = await login.json();

    const created = await (
      await jfetch(base, 'POST', '/api/bookings', {
        body: {
          clientName: 'Lookup Client',
          clientPhone: '+267 72 111 222',
          styleId: 'knotless',
          size: 'medium',
          length: 'midback',
          stylistId: 'chair-3',
          date: '2026-12-21',
          time: '10:00'
        }
      })
    ).json();

    // Lookup by phone (public, privacy-safe).
    const lookup = await jfetch(base, 'POST', '/api/bookings/lookup', {
      body: { phone: '+267 72 111 222' }
    });
    assert.equal(lookup.status, 200);
    const found = (await lookup.json()).bookings;
    assert.equal(found.length, 1);
    assert.equal(found[0].id, created.booking.id);

    // A different phone cannot cancel the booking (403).
    const wrongCancel = await jfetch(base, 'PATCH', `/api/bookings/${created.booking.id}`, {
      body: { status: 'Cancelled', phone: '+267 72 999 999' },
      token
    });
    assert.equal(wrongCancel.status, 403);

    // Owner phone can cancel.
    const okCancel = await jfetch(base, 'PATCH', `/api/bookings/${created.booking.id}`, {
      body: { status: 'Cancelled', phone: '+267 72 111 222' },
      token
    });
    assert.equal(okCancel.status, 200);
    assert.equal((await okCancel.json()).booking.status, 'Cancelled');
  });
});

// ---------- matrix ----------
test('matrix: admin PATCH validates & persists; client PATCH is rejected', async () => {
  await withApp(async (base) => {
    const login = await jfetch(base, 'POST', '/api/admin/login', {
      body: { phone: '72517904', password: 'TestPass123' }
    });
    const { token } = await login.json();

    // Unauthenticated PATCH is rejected.
    const noAuth = await jfetch(base, 'PATCH', '/api/pricing', {
      body: { matrix: { jumbo: { midback: 1, butt: 2, knee: 3 } } }
    });
    assert.equal(noAuth.status, 401);

    // Invalid matrix (missing a size) is rejected.
    const invalid = await jfetch(base, 'PATCH', '/api/pricing', {
      body: { matrix: { jumbo: { midback: 1, butt: 2, knee: 3 } } },
      token
    });
    assert.equal(invalid.status, 400);

    // Valid matrix persists.
    const valid = await jfetch(base, 'PATCH', '/api/pricing', {
      body: {
        matrix: {
          jumbo: { midback: 130, butt: 160, knee: 200 },
          large: { midback: 160, butt: 200, knee: 250 },
          medium: { midback: 180, butt: 250, knee: 300 },
          smedium: { midback: 200, butt: 300, knee: 400 },
          small: { midback: 250, butt: 350, knee: 500 }
        }
      },
      token
    });
    assert.equal(valid.status, 200);
    assert.equal((await valid.json()).matrix.jumbo.midback, 130);

    const fetched = await jfetch(base, 'GET', '/api/pricing', { token });
    assert.equal((await fetched.json()).matrix.small.knee, 500);
  });
});

// ---------- availability ----------
test('booking: public availability returns only taken times (privacy-safe)', async () => {
  await withApp(async (base) => {
    // Create a booking at a known slot.
    await jfetch(base, 'POST', '/api/bookings', {
      body: {
        clientName: 'Avail Client',
        clientPhone: '+267 72 555 000',
        styleId: 'knotless',
        size: 'medium',
        length: 'midback',
        stylistId: 'chair-1',
        date: '2026-12-22',
        time: '10:30'
      }
    });

    const res = await jfetch(base, 'GET', '/api/bookings/availability?stylistId=chair-1&date=2026-12-22');
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.deepEqual(data.taken, ['10:30']);
    assert.equal(data.stylistId, 'chair-1');
    // No client data leaked.
    assert.equal(data.clientName, undefined);
  });
});

// ---------- admin walk-in ----------
test('booking: admin walk-in may set status & price (authenticated)', async () => {
  await withApp(async (base) => {
    const login = await jfetch(base, 'POST', '/api/admin/login', {
      body: { phone: '72517904', password: 'TestPass123' }
    });
    const { token } = await login.json();

    const res = await jfetch(base, 'POST', '/api/bookings', {
      body: {
        clientName: 'Walk-in Client',
        clientPhone: '+267 72 666 000',
        styleId: 'softdread',
        stylistId: 'chair-2',
        date: '2026-12-23',
        time: '14:30',
        status: 'In Chair',
        total: 320,
        subtotal: 320,
        discount: 0,
        paymentMethod: 'Salon Desk / Walk-In'
      },
      token
    });
    assert.equal(res.status, 201);
    const { booking } = await res.json();
    assert.equal(booking.status, 'In Chair');
    assert.equal(booking.total, 320);

    // An unauthenticated client cannot force a custom status/price.
    const clientRes = await jfetch(base, 'POST', '/api/bookings', {
      body: {
        clientName: 'Sneaky',
        clientPhone: '+267 72 666 001',
        styleId: 'knotless',
        size: 'jumbo',
        length: 'midback',
        stylistId: 'chair-3',
        date: '2026-12-23',
        time: '14:30',
        status: 'Completed',
        total: 1
      }
    });
    assert.equal(clientRes.status, 201);
    const { booking: cb } = await clientRes.json();
    assert.equal(cb.status, 'Confirmed');
    assert.equal(cb.total, 130); // server-computed, client total ignored
  });
});

// ---------- matrix key integrity (C1) ----------
test('matrix: stable IDs are required — label-keyed matrices are rejected', async () => {
  await withApp(async (base) => {
    const login = await jfetch(base, 'POST', '/api/admin/login', {
      body: { phone: '72517904', password: 'TestPass123' }
    });
    const { token } = await login.json();

    // A matrix keyed by display labels ("Jumbo") must be rejected.
    const labelKeyed = await jfetch(base, 'PATCH', '/api/pricing', {
      body: {
        matrix: {
          Jumbo: { Midback: 130, Butt: 160, Knee: 200 },
          Large: { Midback: 160, Butt: 200, Knee: 250 },
          Medium: { Midback: 180, Butt: 250, Knee: 300 },
          S_Medium: { Midback: 200, Butt: 300, Knee: 400 },
          Small: { Midback: 250, Butt: 350, Knee: 500 }
        }
      },
      token
    });
    assert.equal(labelKeyed.status, 400);

    // A matrix with a missing size is rejected.
    const missing = await jfetch(base, 'PATCH', '/api/pricing', {
      body: { matrix: { jumbo: { midback: 1, butt: 2, knee: 3 } } },
      token
    });
    assert.equal(missing.status, 400);
  });
});

// ---------- uploads (E2) ----------
test('uploads: /api/uploads fails closed when Supabase Storage is unconfigured', async () => {
  await withApp(async (base) => {
    const login = await jfetch(base, 'POST', '/api/admin/login', {
      body: { phone: '72517904', password: 'TestPass123' }
    });
    const { token } = await login.json();

    // No SUPABASE_URL/key/bucket in the test env -> 501 (not a crash).
    const res = await jfetch(base, 'POST', '/api/uploads', {
      token,
      body: { filename: 'x.jpg', contentType: 'image/jpeg', data: 'aGVsbG8=' }
    });
    assert.equal(res.status, 501);

    // Unauthenticated uploads are rejected.
    const noAuth = await jfetch(base, 'POST', '/api/uploads', {
      body: { filename: 'x.jpg', contentType: 'image/jpeg', data: 'aGVsbG8=' }
    });
    assert.equal(noAuth.status, 401);
  });
});

// ---------- credentials password policy ----------
test('credentials: a new password must be at least 10 characters', async () => {
  await withApp(async (base) => {
    const login = await jfetch(base, 'POST', '/api/admin/login', {
      body: { phone: '72517904', password: 'TestPass123' }
    });
    const { token } = await login.json();

    // Too short -> rejected with 400 (no silent fallback to the old password).
    const short = await jfetch(base, 'PATCH', '/api/admin/credentials', {
      token,
      body: { currentPassword: 'TestPass123', newPassword: 'short' }
    });
    assert.equal(short.status, 400);

    // Valid length -> accepted, and the new password can log in.
    const valid = 'LongEnoughPass1';
    const ok = await jfetch(base, 'PATCH', '/api/admin/credentials', {
      token,
      body: { currentPassword: 'TestPass123', newPassword: valid }
    });
    assert.equal(ok.status, 200);

    const relogin = await jfetch(base, 'POST', '/api/admin/login', {
      body: { phone: '72517904', password: valid }
    });
    assert.equal(relogin.status, 200);

    // Restore the original password so other tests are unaffected.
    const restoredToken = (await relogin.json()).token;
    const restore = await jfetch(base, 'PATCH', '/api/admin/credentials', {
      token: restoredToken,
      body: { currentPassword: valid, newPassword: 'TestPass123' }
    });
    assert.equal(restore.status, 200);
  });
});

// ---------- client accounts & login ----------
test('client: set password on first booking, log in with phone+password, fetch bookings', async () => {
  await withApp(async (base) => {
    // 1. First booking with a password creates the client account.
    const book = await jfetch(base, 'POST', '/api/bookings', {
      body: {
        clientName: 'Client One',
        clientPhone: '+267 72 333 444',
        clientPassword: 'ClientPass123',
        styleId: 'knotless',
        size: 'jumbo',
        length: 'midback',
        stylistId: 'chair-3',
        stylistName: 'Braider 3',
        date: '2026-12-21',
        time: '09:00'
      }
    });
    assert.equal(book.status, 201);
    const { booking } = await book.json();
    assert.equal(booking.status, 'Confirmed');

    // 2. Login with phone + password succeeds.
    const login = await jfetch(base, 'POST', '/api/client/login', {
      body: { phone: '72333444', password: 'ClientPass123' }
    });
    assert.equal(login.status, 200);
    const { token, client } = await login.json();
    assert.equal(client.phone, '72333444');

    // 3. Wrong password is rejected.
    const bad = await jfetch(base, 'POST', '/api/client/login', {
      body: { phone: '72333444', password: 'wrongpass' }
    });
    assert.equal(bad.status, 401);

    // 4. Client token fetches their own bookings.
    const mine = await jfetch(base, 'GET', '/api/client/bookings', { token });
    assert.equal(mine.status, 200);
    const { bookings } = await mine.json();
    assert.ok(bookings.some((b) => b.id === booking.id));

    // 5. Client token cannot access admin routes.
    const adminBookings = await jfetch(base, 'GET', '/api/admin/bookings', { token });
    assert.equal(adminBookings.status, 401);

    // 6. A later booking with the wrong password is rejected (403).
    const wrongPw = await jfetch(base, 'POST', '/api/bookings', {
      body: {
        clientName: 'Client One',
        clientPhone: '+267 72 333 444',
        clientPassword: 'nope',
        styleId: 'knotless',
        size: 'jumbo',
        length: 'midback',
        stylistId: 'chair-3',
        stylistName: 'Braider 3',
        date: '2026-12-22',
        time: '10:30'
      }
    });
    assert.equal(wrongPw.status, 403);

    // 7. A later booking with the correct password succeeds.
    const okPw = await jfetch(base, 'POST', '/api/bookings', {
      body: {
        clientName: 'Client One',
        clientPhone: '+267 72 333 444',
        clientPassword: 'ClientPass123',
        styleId: 'knotless',
        size: 'jumbo',
        length: 'midback',
        stylistId: 'chair-3',
        stylistName: 'Braider 3',
        date: '2026-12-22',
        time: '10:30'
      }
    });
    assert.equal(okPw.status, 201);
  });
});

test('client: login fails closed for a phone with no account', async () => {
  await withApp(async (base) => {
    const res = await jfetch(base, 'POST', '/api/client/login', {
      body: { phone: '729998888', password: 'Whatever123' }
    });
    assert.equal(res.status, 401);
  });
});

test('client: registration creates an account (and cannot be duplicated)', async () => {
  await withApp(async (base) => {
    // Register a brand-new client.
    const reg = await jfetch(base, 'POST', '/api/client/register', {
      body: { name: 'New Client', phone: '+267 72 555 666', password: 'Secret123' }
    });
    assert.equal(reg.status, 201);
    const { token, client } = await reg.json();
    assert.equal(client.phone, '72555666');
    assert.equal(client.name, 'New Client');

    // The returned token works for the client's bookings route.
    const mine = await jfetch(base, 'GET', '/api/client/bookings', { token });
    assert.equal(mine.status, 200);

    // Registering the same phone again is rejected.
    const dup = await jfetch(base, 'POST', '/api/client/register', {
      body: { name: 'Other', phone: '+267 72 555 666', password: 'Secret123' }
    });
    assert.equal(dup.status, 409);

    // Short password is rejected.
    const short = await jfetch(base, 'POST', '/api/client/register', {
      body: { name: 'X', phone: '+267 72 777 888', password: '123' }
    });
    assert.equal(short.status, 400);

    // The new client can log in with phone + password.
    const login = await jfetch(base, 'POST', '/api/client/login', {
      body: { phone: '72555666', password: 'Secret123' }
    });
    assert.equal(login.status, 200);
  });
});

test('client: signed-in booking uses the account name/phone and needs no password', async () => {
  await withApp(async (base) => {
    // Register + log in to get a client token.
    const reg = await jfetch(base, 'POST', '/api/client/register', {
      body: { name: 'Signed-In Client', phone: '+267 72 444 555', password: 'Secret123' }
    });
    assert.equal(reg.status, 201);
    const { token } = await reg.json();

    // Book while signed in. The form would send empty/wrong details and no
    // password — the account must supply the real name + phone and skip the
    // password check entirely.
    const book = await jfetch(base, 'POST', '/api/bookings', {
      token,
      body: {
        clientName: 'IGNORED',
        clientPhone: '720000000',
        styleId: 'knotless',
        size: 'jumbo',
        length: 'midback',
        stylistId: 'chair-3',
        stylistName: 'Braider 3',
        date: '2026-12-23',
        time: '09:00'
      }
    });
    assert.equal(book.status, 201);
    const { booking } = await book.json();
    assert.equal(booking.clientName, 'Signed-In Client');
    assert.equal(booking.clientPhone, '72444555');

    // Even a wrong password is ignored when the client is already signed in.
    const withWrongPw = await jfetch(base, 'POST', '/api/bookings', {
      token,
      body: {
        clientName: 'IGNORED',
        clientPhone: '720000000',
        clientPassword: 'totally-wrong',
        styleId: 'knotless',
        size: 'jumbo',
        length: 'midback',
        stylistId: 'chair-3',
        stylistName: 'Braider 3',
        date: '2026-12-24',
        time: '10:30'
      }
    });
    assert.equal(withWrongPw.status, 201);
    const { booking: b2 } = await withWrongPw.json();
    assert.equal(b2.clientName, 'Signed-In Client');
    assert.equal(b2.clientPhone, '72444555');

    // Both bookings are visible to the signed-in client.
    const mine = await jfetch(base, 'GET', '/api/client/bookings', { token });
    assert.equal(mine.status, 200);
    const { bookings } = await mine.json();
    assert.ok(bookings.some((b) => b.id === booking.id));
    assert.ok(bookings.some((b) => b.id === b2.id));
  });
});

// ---------- cleanup ----------
test.after(() => {
  try {
    fs.rmSync(TMP_DB, { force: true });
  } catch {
    // ignore
  }
});
