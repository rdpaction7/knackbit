import assert from 'node:assert/strict';
import {
  SUSPENDED_USERS_ASSET_NAME,
  SUSPENDED_USERS_RELEASE_TAG,
  buildSuspendedUsersArchive,
  isUserInSuspendedArchive,
  parseSuspendedUsersArchive,
} from '../suspendedUsers.ts';
import { OWNER_EMAIL } from '../constants.ts';

// 1. Archive construction filters only suspended records, deduplicates by uid, and protects OWNER_EMAIL
const archive = buildSuspendedUsersArchive(
  [
    {
      uid: 'u_owner',
      email: OWNER_EMAIL,
      displayName: 'Owner',
      role: 'owner',
      status: 'suspended',
    },
    {
      uid: 'u_active',
      email: 'active@gmail.com',
      displayName: 'Active User',
      role: 'member',
      status: 'active',
    },
    {
      uid: 'u_2',
      email: 'Zed@gmail.com',
      displayName: 'Zed',
      role: 'member',
      status: 'suspended',
    },
    {
      uid: 'u_1',
      email: 'Alpha@gmail.com',
      displayName: 'Alpha',
      role: 'member',
      status: 'suspended',
    },
    {
      uid: 'u_1',
      email: 'Alpha@gmail.com',
      displayName: 'Alpha Updated',
      role: 'member',
      status: 'suspended',
    },
  ],
  'admin@gmail.com',
  '2026-12-17T06:00:00.000Z'
);

assert.equal(SUSPENDED_USERS_RELEASE_TAG, 'skillswap-suspended-users');
assert.equal(SUSPENDED_USERS_ASSET_NAME, 'suspended-users.json');
assert.equal(archive.count, 2);
assert.deepEqual(
  archive.suspendedUsers.map((u) => u.uid),
  ['u_1', 'u_2']
);
assert.equal(archive.suspendedUsers[0].displayName, 'Alpha Updated');
assert.equal(archive.suspendedUsers[0].email, 'alpha@gmail.com');

// 2. JSON serialization + parsing roundtrip
const parsed = parseSuspendedUsersArchive(JSON.stringify(archive));
assert.ok(parsed);
assert.equal(parsed?.count, 2);
assert.equal(parseSuspendedUsersArchive('not-valid-json'), null);

// 3. Matching checks by UID or email, while never matching OWNER_EMAIL or active accounts
assert.equal(isUserInSuspendedArchive(parsed, { uid: 'u_1', email: 'other@gmail.com' }), true);
assert.equal(isUserInSuspendedArchive(parsed, { uid: 'different_uid', email: 'ZED@gmail.com' }), true);
assert.equal(isUserInSuspendedArchive(parsed, { uid: 'u_active', email: 'active@gmail.com' }), false);
assert.equal(isUserInSuspendedArchive(parsed, { uid: 'u_owner', email: OWNER_EMAIL }), false);
assert.equal(isUserInSuspendedArchive(null, { uid: 'u_1', email: 'alpha@gmail.com' }), false);

console.log('suspendedUsers.test.ts passed');
