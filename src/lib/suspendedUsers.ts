import { OWNER_EMAIL } from './constants.js';

export const SUSPENDED_USERS_RELEASE_TAG = 'skillswap-suspended-users';
export const SUSPENDED_USERS_RELEASE_NAME = 'SkillSwap Suspended Accounts';
export const SUSPENDED_USERS_ASSET_NAME = 'suspended-users.json';

export interface SuspendedUserRecord {
  uid: string;
  email: string;
  displayName: string;
  role: 'member' | 'admin' | 'owner';
  status: 'suspended';
  updatedAt: string;
}

export interface SuspendedUsersArchive {
  updatedAt: string;
  updatedBy: string;
  count: number;
  suspendedUsers: SuspendedUserRecord[];
}

function clampString(value: unknown, maxLen: number, fallback = ''): string {
  const str = typeof value === 'string' ? value.trim() : '';
  return (str || fallback).slice(0, maxLen);
}

function normalizeRole(raw: unknown): 'member' | 'admin' | 'owner' {
  const lower = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  if (lower === 'owner') return 'owner';
  if (lower === 'admin') return 'admin';
  return 'member';
}

export function buildSuspendedUsersArchive(
  records: Array<{
    uid?: unknown;
    email?: unknown;
    displayName?: unknown;
    role?: unknown;
    status?: unknown;
    updatedAt?: unknown;
  }>,
  updatedBy = 'admin',
  updatedAt = new Date().toISOString()
): SuspendedUsersArchive {
  const byUid = new Map<string, SuspendedUserRecord>();

  for (const row of records) {
    if (!row) continue;
    const uid = clampString(row.uid, 128);
    if (!uid) continue;
    const status = typeof row.status === 'string' ? row.status.trim().toLowerCase() : 'suspended';
    if (status !== 'suspended') continue;

    const email = clampString(row.email, 256).toLowerCase();
    if (email === OWNER_EMAIL) continue;

    const displayName = clampString(row.displayName, 80, 'Member');
    const role = normalizeRole(row.role);
    const rowUpdatedAt = clampString(row.updatedAt, 64, updatedAt);

    byUid.set(uid, {
      uid,
      email,
      displayName,
      role,
      status: 'suspended',
      updatedAt: rowUpdatedAt,
    });
  }

  const suspendedUsers = Array.from(byUid.values()).sort((a, b) => {
    const emailCmp = a.email.localeCompare(b.email);
    if (emailCmp !== 0) return emailCmp;
    return a.uid.localeCompare(b.uid);
  });

  return {
    updatedAt,
    updatedBy: clampString(updatedBy, 128, 'admin'),
    count: suspendedUsers.length,
    suspendedUsers,
  };
}

export function parseSuspendedUsersArchive(raw: unknown): SuspendedUsersArchive | null {
  if (!raw) return null;
  let obj: unknown = raw;
  if (typeof raw === 'string') {
    try {
      obj = JSON.parse(raw);
    } catch {
      return null;
    }
  }
  if (!obj || typeof obj !== 'object') return null;

  const rec = obj as Record<string, unknown>;
  const listRaw = Array.isArray(rec.suspendedUsers) ? rec.suspendedUsers : [];
  const updatedAt = clampString(rec.updatedAt, 64, new Date().toISOString());
  const updatedBy = clampString(rec.updatedBy, 128, 'admin');

  return buildSuspendedUsersArchive(
    listRaw.filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object')),
    updatedBy,
    updatedAt
  );
}

export function isUserInSuspendedArchive(
  archive: SuspendedUsersArchive | null | undefined,
  identity: { uid?: string | null; email?: string | null }
): boolean {
  if (!archive || !Array.isArray(archive.suspendedUsers) || archive.suspendedUsers.length === 0) {
    return false;
  }
  const cleanEmail = (identity.email || '').trim().toLowerCase();
  if (cleanEmail === OWNER_EMAIL) {
    return false;
  }
  const cleanUid = (identity.uid || '').trim();
  if (!cleanUid && !cleanEmail) {
    return false;
  }
  return archive.suspendedUsers.some((entry) => {
    if (cleanUid && entry.uid === cleanUid) return true;
    if (cleanEmail && entry.email && entry.email.toLowerCase() === cleanEmail) return true;
    return false;
  });
}
