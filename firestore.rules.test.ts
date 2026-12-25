import test from 'node:test';
import assert from 'node:assert/strict';

// Pure rule-invariant checks mirroring firestore.rules logic for fast CI verification
const ID_REGEX = /^[a-zA-Z0-9_-]+$/;
const TEAM_REGEX = /^[A-Z0-9]+$/;

function isValidId(id: unknown): id is string {
  return typeof id === 'string' && id.length >= 1 && id.length <= 128 && ID_REGEX.test(id);
}

function canCreateUserProfile(
  auth: { uid: string; emailVerified: boolean; isAdmin: boolean },
  targetUid: string,
  payload: Record<string, unknown>,
): boolean {
  const allowed = ['uid', 'email', 'displayName', 'favoriteTeam', 'role', 'avatarUrl', 'createdAt', 'updatedAt'];
  const required = ['uid', 'email', 'displayName', 'favoriteTeam', 'role', 'createdAt', 'updatedAt'];
  const keys = Object.keys(payload);
  if (!required.every((k) => keys.includes(k))) return false;
  if (!keys.every((k) => allowed.includes(k))) return false;
  if (!auth.emailVerified || auth.uid !== targetUid || payload.uid !== auth.uid) return false;
  if (!isValidId(targetUid)) return false;
  if (typeof payload.displayName !== 'string' || payload.displayName.length < 2 || payload.displayName.length > 60) return false;
  if (typeof payload.favoriteTeam !== 'string' || !TEAM_REGEX.test(payload.favoriteTeam)) return false;
  if (payload.role !== 'fan' && !(payload.role === 'admin' && auth.isAdmin)) return false;
  return true;
}

function canUpdateLeaderboardPoints(
  auth: { uid: string; isAdmin: boolean },
  targetUid: string,
  existingPoints: number,
  incomingPoints: number,
): boolean {
  if (incomingPoints < 0) return false;
  if (auth.isAdmin) return true;
  if (auth.uid !== targetUid) return false;
  // Fans may only deduct between 25 and 500 points (prediction stake), never increase points
  const diff = existingPoints - incomingPoints;
  return diff >= 25 && diff <= 500;
}

test('Dirty Dozen #1 & #3: blocks self-assigned admin role and shadow ghost fields', () => {
  const base = {
    uid: 'fan_1',
    email: 'fan@example.com',
    displayName: 'Fan One',
    favoriteTeam: 'IND',
    role: 'fan',
    createdAt: 'server_time',
    updatedAt: 'server_time',
  };
  assert.equal(canCreateUserProfile({ uid: 'fan_1', emailVerified: true, isAdmin: false }, 'fan_1', base), true);
  assert.equal(canCreateUserProfile({ uid: 'fan_1', emailVerified: true, isAdmin: false }, 'fan_1', { ...base, role: 'admin' }), false);
  assert.equal(canCreateUserProfile({ uid: 'fan_1', emailVerified: true, isAdmin: false }, 'fan_1', { ...base, isVerified: true }), false);
});

test('Dirty Dozen #5: rejects unverified email spoofing', () => {
  const payload = {
    uid: 'adm_1',
    email: 'spogebob2004@gmail.com',
    displayName: 'Spoofer',
    favoriteTeam: 'IND',
    role: 'admin',
    createdAt: 'server_time',
    updatedAt: 'server_time',
  };
  assert.equal(canCreateUserProfile({ uid: 'adm_1', emailVerified: false, isAdmin: false }, 'adm_1', payload), false);
});

test('Dirty Dozen #8: prevents leaderboard point inflation by fans', () => {
  assert.equal(canUpdateLeaderboardPoints({ uid: 'fan_1', isAdmin: false }, 'fan_1', 1000, 999999), false);
  assert.equal(canUpdateLeaderboardPoints({ uid: 'fan_1', isAdmin: false }, 'fan_1', 1000, 1200), false);
  assert.equal(canUpdateLeaderboardPoints({ uid: 'fan_1', isAdmin: false }, 'fan_1', 1000, 900), true);
  assert.equal(canUpdateLeaderboardPoints({ uid: 'admin_1', isAdmin: true }, 'fan_1', 900, 1180), true);
});

test('Dirty Dozen #12: rejects poisoned IDs', () => {
  assert.equal(isValidId('ind-aus-t20-42'), true);
  assert.equal(isValidId('../bad$id'), false);
  assert.equal(isValidId('a'.repeat(129)), false);
});
