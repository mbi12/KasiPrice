#!/usr/bin/env node
// Nicole Beauty Parlour — password / secret helper (no runtime deps).
//
// Usage:
//   node scripts/hash-password.mjs "My Strong Password"
//      -> prints a scrypt hash (salt:hex) suitable for ADMIN_PASSWORD bootstrap.
//
//   node scripts/hash-password.mjs --secret
//      -> prints a random 64-char hex token secret for ADMIN_TOKEN_SECRET.
//
// This never stores or echoes anything back to a file; it only prints to stdout.
import crypto from 'node:crypto';
import { hashPassword } from '../lib/auth.js';

const args = process.argv.slice(2);

if (args[0] === '--secret') {
  console.log(crypto.randomBytes(32).toString('hex'));
  process.exit(0);
}

const password = args[0];
if (!password) {
  console.error('Usage:');
  console.error('  node scripts/hash-password.mjs "Your Password"   # print a scrypt hash');
  console.error('  node scripts/hash-password.mjs --secret          # print a token secret');
  process.exit(1);
}

console.log(hashPassword(password));
