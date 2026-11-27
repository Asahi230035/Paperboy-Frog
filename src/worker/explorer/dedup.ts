import type { EvidenceLevel } from '@shared/edition';
import { computeClusterKey, type ContentItem } from '../connectors/base';

const EVIDENCE_RANK: Record<EvidenceLevel, number> = {
  full_content: 3,
  snippet: 2,
  metadata_only: 1,
};

export interface DeduplicatedItem extends ContentItem {
  clusterKey: string;
  secondarySources: Array<{ platform: string; url: string }>;
}

/**
 * Deduplicates candidate ContentItems by canonical UID and normalized entity cluster key,
 * merging cross-platform mentions of the same topic while filtering out previously delivered items.
 */
export function deduplicateContentItems(
  items: readonly ContentItem[],
  previouslyDeliveredUids: ReadonlySet<string> = new Set(),
): DeduplicatedItem[] {
  const byUid = new Map<string, DeduplicatedItem>();
  const byCluster = new Map<string, DeduplicatedItem>();

  for (const raw of items) {
    if (previouslyDeliveredUids.has(raw.uid)) continue;

    const clusterKey = computeClusterKey(raw.title);
    const existingByUid = byUid.get(raw.uid);
    if (existingByUid) {
      if (EVIDENCE_RANK[raw.evidenceLevel] > EVIDENCE_RANK[existingByUid.evidenceLevel]) {
        existingByUid.evidenceLevel = raw.evidenceLevel;
        existingByUid.rawText = raw.rawText ?? existingByUid.rawText;
      }
      if (raw.mediaUrls.length > 0 && existingByUid.mediaUrls.length === 0) {
        existingByUid.mediaUrls = [...raw.mediaUrls];
      }
      continue;
    }

    const existingCluster = byCluster.get(clusterKey);
    if (existingCluster) {
      // Cross-platform entity aggregation: keep richer evidence and record extra source
      const alreadyHasSource =
        existingCluster.canonicalUrl === raw.canonicalUrl ||
        existingCluster.secondarySources.some((s) => s.url === raw.canonicalUrl);
      if (!alreadyHasSource) {
        existingCluster.secondarySources.push({
          platform: raw.sourcePlatform,
          url: raw.canonicalUrl,
        });
      }
      if (EVIDENCE_RANK[raw.evidenceLevel] > EVIDENCE_RANK[existingCluster.evidenceLevel]) {
        existingCluster.evidenceLevel = raw.evidenceLevel;
        existingCluster.rawText = raw.rawText ?? existingCluster.rawText;
      }
      for (const tag of raw.tags) {
        if (!existingCluster.tags.includes(tag) && existingCluster.tags.length < 5) {
          existingCluster.tags.push(tag);
        }
      }
      continue;
    }

    const entry: DeduplicatedItem = {
      ...raw,
      tags: [...raw.tags],
      mediaUrls: [...raw.mediaUrls],
      clusterKey,
      secondarySources: [],
    };
    byUid.set(entry.uid, entry);
    byCluster.set(clusterKey, entry);
  }

  return Array.from(byUid.values());
}
