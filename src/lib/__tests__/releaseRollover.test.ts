import assert from 'node:assert/strict';
import {
  MAX_GITHUB_RELEASE_ASSETS,
  buildRolloverTagName,
  getMatchingReleasesForBaseTag,
  parseReleaseBucketNumber,
  selectReleaseOrNextTag,
  type ReleaseSummaryLike,
} from '../releaseRollover.ts';

function makeAssets(count: number): Array<{ id: number; name: string }> {
  return Array.from({ length: count }, (_, idx) => ({
    id: idx + 1,
    name: `item_${idx + 1}.bin`,
  }));
}

assert.equal(MAX_GITHUB_RELEASE_ASSETS, 1000);
assert.equal(parseReleaseBucketNumber('skillswap-thumbnails', 'skillswap-thumbnails'), 1);
assert.equal(parseReleaseBucketNumber('skillswap-thumbnails-v2', 'skillswap-thumbnails'), 2);
assert.equal(parseReleaseBucketNumber('skillswap-thumbnails-v14', 'skillswap-thumbnails'), 14);
assert.equal(parseReleaseBucketNumber('other-release-v2', 'skillswap-thumbnails'), null);
assert.equal(buildRolloverTagName('course-abc', 1), 'course-abc');
assert.equal(buildRolloverTagName('course-abc', 2), 'course-abc-v2');

// 1. Empty releases list creates baseTag
const emptyDecision = selectReleaseOrNextTag([], 'skillswap-thumbnails');
assert.equal(emptyDecision.action, 'create');
if (emptyDecision.action === 'create') {
  assert.equal(emptyDecision.targetTag, 'skillswap-thumbnails');
  assert.equal(emptyDecision.bucketNumber, 1);
}

// 2. Release with 999 items is still reused for the 1000th item
const underLimit: ReleaseSummaryLike[] = [
  { id: 10, tag_name: 'skillswap-thumbnails', draft: false, assets: makeAssets(999) },
];
const reuseDecision = selectReleaseOrNextTag(underLimit, 'skillswap-thumbnails');
assert.equal(reuseDecision.action, 'reuse');
if (reuseDecision.action === 'reuse') {
  assert.equal(reuseDecision.release.tag_name, 'skillswap-thumbnails');
  assert.equal(reuseDecision.currentAssetCount, 999);
}

// 3. Release hitting 1000 items auto-creates -v2
const atLimit: ReleaseSummaryLike[] = [
  { id: 10, tag_name: 'skillswap-thumbnails', draft: false, assets: makeAssets(1000) },
];
const rolloverDecision = selectReleaseOrNextTag(atLimit, 'skillswap-thumbnails');
assert.equal(rolloverDecision.action, 'create');
if (rolloverDecision.action === 'create') {
  assert.equal(rolloverDecision.targetTag, 'skillswap-thumbnails-v2');
  assert.equal(rolloverDecision.bucketNumber, 2);
}

// 4. Multiple rollover releases pick the latest and roll over to -v3
const multiReleases: ReleaseSummaryLike[] = [
  { id: 10, tag_name: 'course-xyz', draft: false, assets: makeAssets(1000) },
  { id: 11, tag_name: 'course-xyz-v2', draft: false, assets: makeAssets(1000) },
  { id: 12, tag_name: 'course-unrelated', draft: false, assets: makeAssets(5) },
];
const v3Decision = selectReleaseOrNextTag(multiReleases, 'course-xyz');
assert.equal(v3Decision.action, 'create');
if (v3Decision.action === 'create') {
  assert.equal(v3Decision.targetTag, 'course-xyz-v3');
  assert.equal(v3Decision.bucketNumber, 3);
}

const ordered = getMatchingReleasesForBaseTag(
  [multiReleases[1], multiReleases[2], multiReleases[0]],
  'course-xyz'
);
assert.deepEqual(
  ordered.map((r) => r.tag_name),
  ['course-xyz', 'course-xyz-v2']
);

console.log('releaseRollover.test.ts: all assertions passed');
