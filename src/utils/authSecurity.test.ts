import test from 'node:test';
import assert from 'node:assert/strict';
import {
  hashPassword,
  isValidEmail,
  normalizeUserRole,
  signAuthToken,
  validateExternalFastApiUrl,
  verifyAuthToken,
  verifyPassword,
} from './authSecurity';

test('hashPassword produces salted scrypt hash verified safely', () => {
  const hash = hashPassword('JarvisPlant!2026');
  assert.ok(hash.startsWith('scrypt$'));
  assert.equal(verifyPassword('JarvisPlant!2026', hash), true);
  assert.equal(verifyPassword('WrongPass!123', hash), false);
  assert.equal(verifyPassword('JarvisPlant!2026', 'invalid-hash'), false);
});

test('signAuthToken and verifyAuthToken enforce signatures and expiration', () => {
  const secret = 'test-signing-secret-key-at-least-32-chars';
  const token = signAuthToken(
    {
      sub: 'usr-1',
      email: 'admin@plant.local',
      fullName: 'Plant Admin',
      role: 'admin',
    },
    secret,
    120
  );

  const verified = verifyAuthToken(token, secret);
  assert.ok(verified);
  assert.equal(verified?.sub, 'usr-1');
  assert.equal(verified?.role, 'admin');

  // Tamper payload
  const parts = token.split('.');
  const tamperedPayload = Buffer.from(
    JSON.stringify({
      sub: 'usr-1',
      email: 'admin@plant.local',
      fullName: 'Plant Admin',
      role: 'viewer',
      iat: Math.floor(Date.now() / 1000),
      exp: Math.floor(Date.now() / 1000) + 120,
    })
  )
    .toString('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');

  assert.equal(verifyAuthToken(`${parts[0]}.${tamperedPayload}.${parts[2]}`, secret), null);
  assert.equal(verifyAuthToken(token, 'wrong-secret'), null);

  const expired = signAuthToken(
    {
      sub: 'usr-2',
      email: 'ops@plant.local',
      fullName: 'Operator',
      role: 'operator',
    },
    secret,
    -10
  );
  assert.equal(verifyAuthToken(expired, secret), null);
});

test('normalizeUserRole and email/FastAPI URL validation work cleanly', () => {
  assert.equal(normalizeUserRole('supervisor'), 'supervisor');
  assert.equal(normalizeUserRole('unknown-role'), 'viewer');
  assert.equal(isValidEmail('engineer@plant04.io'), true);
  assert.equal(isValidEmail('bad-email'), false);
  assert.equal(validateExternalFastApiUrl('http://localhost:8000/api/v1'), 'http://localhost:8000');
  assert.equal(validateExternalFastApiUrl('http://169.254.169.254/latest'), null);
  assert.equal(validateExternalFastApiUrl('ftp://localhost:8000'), null);
});
