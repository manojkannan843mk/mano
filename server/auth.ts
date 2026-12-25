import crypto from 'node:crypto';
import type { UserProfile } from '../src/types/cricket';
import { IMAGE_ASSETS } from './sampleData';

interface StoredUser extends UserProfile {
  passwordHash: string;
  passwordSalt: string;
}

const usersByEmail = new Map<string, StoredUser>();
const usersById = new Map<string, StoredUser>();
const sessions = new Map<string, string>();

function hashPassword(password: string, salt: string): string {
  return crypto.scryptSync(password, salt, 64).toString('hex');
}

export function seedDemoFanProfile(): void {
  const demoId = 'fan_rohan';
  if (usersById.has(demoId)) return;

  // Ephemeral random salt/hash ensures the demo profile cannot be logged into via a hardcoded password
  const salt = crypto.randomBytes(16).toString('hex');
  const unreachableSecret = crypto.randomBytes(32).toString('hex');
  const user: StoredUser = {
    id: demoId,
    name: 'Rohan Mehta',
    email: 'rohan@krikbuzz.demo',
    favoriteTeam: 'IND',
    role: 'fan',
    points: 2180,
    predictionsTotal: 24,
    predictionsWon: 16,
    streak: 4,
    avatarUrl: IMAGE_ASSETS.avatarRohan,
    passwordSalt: salt,
    passwordHash: hashPassword(unreachableSecret, salt),
  };
  usersByEmail.set(user.email, user);
  usersById.set(user.id, user);
}

export function toPublicUser(user: StoredUser): UserProfile {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    favoriteTeam: user.favoriteTeam,
    role: user.role,
    points: user.points,
    predictionsTotal: user.predictionsTotal,
    predictionsWon: user.predictionsWon,
    streak: user.streak,
    avatarUrl: user.avatarUrl,
  };
}

export function registerUser(params: {
  name: string;
  email: string;
  password: string;
  favoriteTeam: string;
}): { user: UserProfile; token: string } | { error: string; status: number } {
  const email = params.email.trim().toLowerCase();
  const name = params.name.trim();
  const favoriteTeam = params.favoriteTeam.trim().toUpperCase() || 'IND';

  if (name.length < 2 || name.length > 50) {
    return { error: 'Please enter a name between 2 and 50 characters.', status: 400 };
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return { error: 'Please enter a valid email address.', status: 400 };
  }
  if (params.password.length < 6) {
    return { error: 'Password must be at least 6 characters long.', status: 400 };
  }
  if (usersByEmail.has(email)) {
    return { error: 'An account with this email already exists. Please sign in.', status: 409 };
  }

  const salt = crypto.randomBytes(16).toString('hex');
  const id = `fan_${crypto.randomBytes(6).toString('hex')}`;
  const stored: StoredUser = {
    id,
    name,
    email,
    favoriteTeam: favoriteTeam.slice(0, 6),
    role: 'fan',
    points: 1000,
    predictionsTotal: 0,
    predictionsWon: 0,
    streak: 0,
    passwordSalt: salt,
    passwordHash: hashPassword(params.password, salt),
  };

  usersByEmail.set(email, stored);
  usersById.set(id, stored);

  const token = crypto.randomBytes(32).toString('hex');
  sessions.set(token, id);

  return { user: toPublicUser(stored), token };
}

export function authenticateUser(
  emailInput: string,
  password: string,
): { user: UserProfile; token: string } | { error: string; status: number } {
  const email = emailInput.trim().toLowerCase();
  const stored = usersByEmail.get(email);
  if (!stored) {
    return { error: 'Invalid email or password.', status: 401 };
  }

  const candidateHex = hashPassword(password, stored.passwordSalt);
  const a = Buffer.from(candidateHex, 'hex');
  const b = Buffer.from(stored.passwordHash, 'hex');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return { error: 'Invalid email or password.', status: 401 };
  }

  const token = crypto.randomBytes(32).toString('hex');
  sessions.set(token, stored.id);
  return { user: toPublicUser(stored), token };
}

export function createDemoSession(): { user: UserProfile; token: string } {
  seedDemoFanProfile();
  const demo = usersById.get('fan_rohan')!;
  const token = crypto.randomBytes(32).toString('hex');
  sessions.set(token, demo.id);
  return { user: toPublicUser(demo), token };
}

export function getUserByToken(authHeader?: string): UserProfile | null {
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return null;
  }
  const token = authHeader.slice(7).trim();
  const userId = sessions.get(token);
  if (!userId) return null;
  const user = usersById.get(userId);
  return user ? toPublicUser(user) : null;
}

export function getStoredUserById(userId: string): StoredUser | undefined {
  return usersById.get(userId);
}

export function getAllUsersForLeaderboard(): UserProfile[] {
  return Array.from(usersById.values()).map(toPublicUser);
}

export function revokeToken(authHeader?: string): void {
  if (!authHeader || !authHeader.startsWith('Bearer ')) return;
  const token = authHeader.slice(7).trim();
  sessions.delete(token);
}

seedDemoFanProfile();
