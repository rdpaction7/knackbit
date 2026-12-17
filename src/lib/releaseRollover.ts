export const MAX_GITHUB_RELEASE_ASSETS = 1000;

export interface ReleaseSummaryLike {
  id: number;
  tag_name: string;
  draft?: boolean;
  created_at?: string;
  assets?: Array<{ id: number; name: string }>;
}

function escapeRegExp(input: string): string {
  return input.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function parseReleaseBucketNumber(tagName: string, baseTag: string): number | null {
  const cleanTag = (tagName || '').trim();
  const cleanBase = (baseTag || '').trim();
  if (!cleanTag || !cleanBase) return null;

  if (cleanTag.toLowerCase() === cleanBase.toLowerCase()) {
    return 1;
  }

  const re = new RegExp(`^${escapeRegExp(cleanBase)}-v(\\d+)$`, 'i');
  const match = cleanTag.match(re);
  if (!match) return null;
  const num = Number(match[1]);
  return Number.isSafeInteger(num) && num >= 1 ? num : null;
}

export function buildRolloverTagName(baseTag: string, bucketNumber: number): string {
  const cleanBase = (baseTag || '').trim();
  if (bucketNumber <= 1) return cleanBase;
  return `${cleanBase}-v${bucketNumber}`;
}

export function findNextAvailableRolloverTag(
  baseTag: string,
  startingBucket: number,
  existingTagsLower: Set<string>
): { tag: string; bucketNumber: number } {
  let bucket = Math.max(1, startingBucket);
  let candidate = buildRolloverTagName(baseTag, bucket);
  while (existingTagsLower.has(candidate.toLowerCase())) {
    bucket += 1;
    candidate = buildRolloverTagName(baseTag, bucket);
  }
  return { tag: candidate, bucketNumber: bucket };
}

export function getMatchingReleasesForBaseTag<T extends ReleaseSummaryLike>(
  releases: T[],
  baseTag: string
): T[] {
  return releases
    .map((release) => ({
      release,
      bucket: parseReleaseBucketNumber(release.tag_name, baseTag),
    }))
    .filter((entry): entry is { release: T; bucket: number } => !entry.release.draft && entry.bucket !== null)
    .sort((a, b) => a.bucket - b.bucket)
    .map((entry) => entry.release);
}

export type ReleaseRolloverDecision<T extends ReleaseSummaryLike> =
  | {
      action: 'reuse';
      release: T;
      bucketNumber: number;
      currentAssetCount: number;
    }
  | {
      action: 'create';
      targetTag: string;
      bucketNumber: number;
      currentAssetCount: number;
    };

export function selectReleaseOrNextTag<T extends ReleaseSummaryLike>(
  releases: T[],
  baseTag: string,
  maxAssets = MAX_GITHUB_RELEASE_ASSETS
): ReleaseRolloverDecision<T> {
  const existingTagsLower = new Set(releases.map((r) => String(r.tag_name || '').trim().toLowerCase()));
  const matching = releases
    .map((release) => ({
      release,
      bucket: parseReleaseBucketNumber(release.tag_name, baseTag),
    }))
    .filter((entry): entry is { release: T; bucket: number } => !entry.release.draft && entry.bucket !== null)
    .sort((a, b) => b.bucket - a.bucket);

  if (matching.length === 0) {
    const first = findNextAvailableRolloverTag(baseTag, 1, existingTagsLower);
    return {
      action: 'create',
      targetTag: first.tag,
      bucketNumber: first.bucketNumber,
      currentAssetCount: 0,
    };
  }

  const latest = matching[0];
  const count = Array.isArray(latest.release.assets) ? latest.release.assets.length : 0;
  if (count < maxAssets) {
    return {
      action: 'reuse',
      release: latest.release,
      bucketNumber: latest.bucket,
      currentAssetCount: count,
    };
  }

  const next = findNextAvailableRolloverTag(baseTag, latest.bucket + 1, existingTagsLower);
  return {
    action: 'create',
    targetTag: next.tag,
    bucketNumber: next.bucketNumber,
    currentAssetCount: count,
  };
}
