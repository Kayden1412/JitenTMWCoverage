export const TMW_TIERS = [
  'Student',
  'Trainee',
  'Debut',
  'Major',
  'Prima',
  'Divine',
  'Eternal',
  'Immortal',
  'Mythic',
] as const;

export type TmwTier = (typeof TMW_TIERS)[number];

export const TMW_TIER_COLORS: Record<TmwTier, string> = {
  Student: '#16A34A',
  Trainee: '#22C55E',
  Debut: '#0D9488',
  Major: '#2563EB',
  Prima: '#4F46E5',
  Divine: '#7C3AED',
  Eternal: '#D97706',
  Immortal: '#EA580C',
  Mythic: '#DC2626',
};

export interface TmwfMetadata {
  title: string;
  revision: string;
  format: number;
  author: string;
  description: string;
  attribution: string;
}

export interface TmwfEntry {
  index: number;
  term: string;
  reading: string;
  frequency: number;
  rankLabel: string;
  tierIndex: number;
  tierName: TmwTier;
}

export interface TmwfIndex {
  metadata: TmwfMetadata;
  ranks: string[];
  entryCount: number;
  tierTotals: number[];
  freqs: Uint32Array;
  rankIds: Uint8Array;
  terms: string[];
  readings: string[];
  byPair: Map<string, number>;
  byTerm: Map<string, number>;
  byReading: Map<string, number>;
}

export interface JitenReading {
  text: string;
  readingType: number; // 0 = kanji/mixed, 1 = kana
  readingIndex: number;
  frequencyRank?: number;
}

export interface JitenWord {
  wordId: number;
  mainReading: JitenReading;
  alternativeReadings?: JitenReading[];
  partsOfSpeech?: string[];
  definitions?: Array<{
    index: number;
    meanings: string[];
  }>;
  occurrences: number;
  pitchAccents?: number[];
}

export interface TierBreakdownItem {
  tier: TmwTier;
  tierIndex: number;
  uniqueCount: number;
  occurrenceCount: number;
  uniquePct: number;
  weightedPct: number;
  color: string;
}

export interface UncoveredWordItem {
  wordId: number;
  display: string;
  reading: string;
  occurrences: number;
  meaning: string;
  tmwTier: TmwTier | 'Unranked';
  tmwRankLabel: string;
  tmwFrequency: number | null;
}

export interface DeckCoverageResult {
  deckId: number;
  targetTier: TmwTier;
  targetTierIndex: number;
  totalUniqueWords: number;
  totalOccurrences: number;
  matchedAnyUnique: number;
  matchedAnyOccurrences: number;
  coveredUniqueWords: number;
  coveredOccurrences: number;
  uniqueCoveragePct: number;
  weightedCoveragePct: number;
  tierBreakdown: TierBreakdownItem[];
  uncoveredBreakdown: {
    higherRankUnique: number;
    higherRankOccurrences: number;
    unrankedUnique: number;
    unrankedOccurrences: number;
  };
  topUncoveredWords: UncoveredWordItem[];
  computedAt: string;
}

const TIER_INDEX_MAP = new Map<string, number>(
  TMW_TIERS.map((name, idx) => [name, idx]),
);

export function minTierForRankString(rankLabel: string): number {
  let best = TMW_TIERS.length - 1;
  const parts = rankLabel.split(', ');
  for (let i = 0; i < parts.length; i++) {
    const idx = TIER_INDEX_MAP.get(parts[i].trim());
    if (idx !== undefined && idx < best) {
      best = idx;
    }
  }
  return best;
}

export function stripFurigana(text: string): string {
  return text.replace(/\[[^\]]*\]|\s+/g, '');
}

export function parseTmwfBuffer(rawBuffer: Uint8Array): TmwfIndex {
  const view = new DataView(
    rawBuffer.buffer,
    rawBuffer.byteOffset,
    rawBuffer.byteLength,
  );
  const decoder = new TextDecoder('utf-8');
  const magic = decoder.decode(rawBuffer.subarray(0, 4));
  if (magic !== 'TMWF') {
    throw new Error(`Invalid TMWF magic header: ${magic}`);
  }

  const rankCount = rawBuffer[5];
  const entryCount = view.getUint32(8, true);
  const textLen = view.getUint32(12, true);
  const jsonLen = view.getUint32(16, true);

  let pos = 20;
  const metadata = JSON.parse(
    decoder.decode(rawBuffer.subarray(pos, pos + jsonLen)),
  ) as TmwfMetadata;
  pos += jsonLen;

  const ranks: string[] = [];
  const rankToMinTier: number[] = [];
  for (let i = 0; i < rankCount; i++) {
    const len = rawBuffer[pos];
    pos += 1;
    const label = decoder.decode(rawBuffer.subarray(pos, pos + len));
    pos += len;
    ranks.push(label);
    rankToMinTier.push(minTierForRankString(label));
  }

  const aligned = (pos + 3) & ~3;
  const freqs = new Uint32Array(entryCount);
  for (let i = 0; i < entryCount; i++) {
    freqs[i] = view.getUint32(aligned + i * 4, true);
  }

  const rankOffset = aligned + entryCount * 4;
  const rankIds = rawBuffer.subarray(rankOffset, rankOffset + entryCount);

  const textStart = rankOffset + entryCount;
  const expectedTextStart = rawBuffer.byteLength - textLen;
  const actualTextStart =
    textStart === expectedTextStart ? textStart : expectedTextStart;
  const textBlock = decoder.decode(rawBuffer.subarray(actualTextStart));
  const lines = textBlock.split('\n');

  const terms = new Array<string>(entryCount);
  const readings = new Array<string>(entryCount);
  const tierTotals = new Array<number>(TMW_TIERS.length).fill(0);

  const byPair = new Map<string, number>();
  const byTerm = new Map<string, number>();
  const byReading = new Map<string, number>();

  for (let i = 0; i < entryCount; i++) {
    const term = lines[2 * i] ?? '';
    const reading = lines[2 * i + 1] ?? '';
    terms[i] = term;
    readings[i] = reading;

    const rId = rankIds[i] ?? 0;
    const tier = rankToMinTier[rId] ?? 8;
    tierTotals[tier] += 1;

    const pairKey = `${term}\u0000${reading}`;
    const prevPair = byPair.get(pairKey);
    if (prevPair === undefined || tier < rankToMinTier[rankIds[prevPair]]) {
      byPair.set(pairKey, i);
    }

    const prevTerm = byTerm.get(term);
    if (prevTerm === undefined || tier < rankToMinTier[rankIds[prevTerm]]) {
      byTerm.set(term, i);
    }

    const prevReading = byReading.get(reading);
    if (
      prevReading === undefined ||
      tier < rankToMinTier[rankIds[prevReading]]
    ) {
      byReading.set(reading, i);
    }
  }

  return {
    metadata,
    ranks,
    entryCount,
    tierTotals,
    freqs,
    rankIds,
    terms,
    readings,
    byPair,
    byTerm,
    byReading,
  };
}

export function matchJitenWord(
  index: TmwfIndex,
  word: JitenWord,
): { entryIdx: number; tierIndex: number } | null {
  const allReadings: JitenReading[] = [
    word.mainReading,
    ...(word.alternativeReadings ?? []),
  ];

  const kanjiForms: string[] = [];
  const kanaForms: string[] = [];
  const allClean: string[] = [];

  for (let i = 0; i < allReadings.length; i++) {
    const r = allReadings[i];
    if (!r?.text) continue;
    const cleaned = stripFurigana(r.text);
    if (!cleaned) continue;
    allClean.push(cleaned);
    if (r.readingType === 0) {
      kanjiForms.push(cleaned);
    } else {
      kanaForms.push(cleaned);
    }
  }

  let matchedIdx: number | undefined;

  // 1. Exact (kanji, kana) pair match
  for (let i = 0; i < kanjiForms.length && matchedIdx === undefined; i++) {
    for (let j = 0; j < kanaForms.length; j++) {
      const hit = index.byPair.get(`${kanjiForms[i]}\u0000${kanaForms[j]}`);
      if (hit !== undefined) {
        matchedIdx = hit;
        break;
      }
    }
  }

  // 2. Term fallback
  if (matchedIdx === undefined) {
    for (let i = 0; i < allClean.length; i++) {
      const hit = index.byTerm.get(allClean[i]);
      if (hit !== undefined) {
        matchedIdx = hit;
        break;
      }
    }
  }

  // 3. Reading fallback
  if (matchedIdx === undefined) {
    for (let i = 0; i < allClean.length; i++) {
      const hit = index.byReading.get(allClean[i]);
      if (hit !== undefined) {
        matchedIdx = hit;
        break;
      }
    }
  }

  if (matchedIdx === undefined) return null;
  const label = index.ranks[index.rankIds[matchedIdx]] ?? 'Mythic';
  return {
    entryIdx: matchedIdx,
    tierIndex: minTierForRankString(label),
  };
}

export function computeDeckCoverage(
  index: TmwfIndex,
  deckId: number,
  words: JitenWord[],
  targetTier: TmwTier,
): DeckCoverageResult {
  const targetTierIndex = Math.max(0, TMW_TIERS.indexOf(targetTier));
  const tierUnique = new Array<number>(TMW_TIERS.length).fill(0);
  const tierOcc = new Array<number>(TMW_TIERS.length).fill(0);

  let totalUniqueWords = 0;
  let totalOccurrences = 0;
  let matchedAnyUnique = 0;
  let matchedAnyOccurrences = 0;
  let coveredUniqueWords = 0;
  let coveredOccurrences = 0;
  let higherRankUnique = 0;
  let higherRankOccurrences = 0;
  let unrankedUnique = 0;
  let unrankedOccurrences = 0;

  const uncoveredCandidates: UncoveredWordItem[] = [];

  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    const occ = Math.max(0, Number(w.occurrences) || 0);
    totalUniqueWords += 1;
    totalOccurrences += occ;

    const match = matchJitenWord(index, w);
    if (match) {
      matchedAnyUnique += 1;
      matchedAnyOccurrences += occ;
      tierUnique[match.tierIndex] += 1;
      tierOcc[match.tierIndex] += occ;

      if (match.tierIndex <= targetTierIndex) {
        coveredUniqueWords += 1;
        coveredOccurrences += occ;
      } else {
        higherRankUnique += 1;
        higherRankOccurrences += occ;
        const display = stripFurigana(w.mainReading?.text ?? '');
        const kanaAlt =
          w.alternativeReadings?.find((a) => a.readingType !== 0)?.text ?? '';
        const meaning =
          w.definitions?.[0]?.meanings?.slice(0, 3).join('; ') ?? '';
        uncoveredCandidates.push({
          wordId: w.wordId,
          display,
          reading: stripFurigana(kanaAlt),
          occurrences: occ,
          meaning,
          tmwTier: TMW_TIERS[match.tierIndex],
          tmwRankLabel: index.ranks[index.rankIds[match.entryIdx]] ?? '',
          tmwFrequency: index.freqs[match.entryIdx] ?? null,
        });
      }
    } else {
      unrankedUnique += 1;
      unrankedOccurrences += occ;
      const display = stripFurigana(w.mainReading?.text ?? '');
      const kanaAlt =
        w.alternativeReadings?.find((a) => a.readingType !== 0)?.text ?? '';
      const meaning =
        w.definitions?.[0]?.meanings?.slice(0, 3).join('; ') ?? '';
      uncoveredCandidates.push({
        wordId: w.wordId,
        display,
        reading: stripFurigana(kanaAlt),
        occurrences: occ,
        meaning,
        tmwTier: 'Unranked',
        tmwRankLabel: 'Not in TMW v2',
        tmwFrequency: null,
      });
    }
  }

  uncoveredCandidates.sort((a, b) => b.occurrences - a.occurrences);

  const perRankCounts = new Map<string, number>();
  const balancedUncovered: UncoveredWordItem[] = [];
  for (let i = 0; i < uncoveredCandidates.length; i++) {
    const item = uncoveredCandidates[i];
    const count = perRankCounts.get(item.tmwTier) ?? 0;
    if (count < 25) {
      perRankCounts.set(item.tmwTier, count + 1);
      balancedUncovered.push(item);
    }
  }

  const tierBreakdown: TierBreakdownItem[] = TMW_TIERS.map((tier, idx) => ({
    tier,
    tierIndex: idx,
    uniqueCount: tierUnique[idx],
    occurrenceCount: tierOcc[idx],
    uniquePct:
      totalUniqueWords > 0 ? (tierUnique[idx] / totalUniqueWords) * 100 : 0,
    weightedPct:
      totalOccurrences > 0 ? (tierOcc[idx] / totalOccurrences) * 100 : 0,
    color: TMW_TIER_COLORS[tier],
  }));

  return {
    deckId,
    targetTier,
    targetTierIndex,
    totalUniqueWords,
    totalOccurrences,
    matchedAnyUnique,
    matchedAnyOccurrences,
    coveredUniqueWords,
    coveredOccurrences,
    uniqueCoveragePct:
      totalUniqueWords > 0 ? (coveredUniqueWords / totalUniqueWords) * 100 : 0,
    weightedCoveragePct:
      totalOccurrences > 0 ? (coveredOccurrences / totalOccurrences) * 100 : 0,
    tierBreakdown,
    uncoveredBreakdown: {
      higherRankUnique,
      higherRankOccurrences,
      unrankedUnique,
      unrankedOccurrences,
    },
    topUncoveredWords: balancedUncovered,
    computedAt: new Date().toISOString(),
  };
}

export function searchTmwfEntries(
  index: TmwfIndex,
  query: string,
  tierFilter: TmwTier | 'All' = 'All',
  limit = 60,
): TmwfEntry[] {
  const q = query.trim();
  const tierIdxFilter =
    tierFilter === 'All' ? -1 : TMW_TIERS.indexOf(tierFilter);
  const results: TmwfEntry[] = [];

  for (let i = 0; i < index.entryCount; i++) {
    const rankLabel = index.ranks[index.rankIds[i]] ?? 'Mythic';
    const tierIndex = minTierForRankString(rankLabel);
    if (tierIdxFilter !== -1 && tierIndex !== tierIdxFilter) {
      continue;
    }

    const term = index.terms[i];
    const reading = index.readings[i];
    if (q && !term.includes(q) && !reading.includes(q)) {
      continue;
    }

    results.push({
      index: i,
      term,
      reading,
      frequency: index.freqs[i],
      rankLabel,
      tierIndex,
      tierName: TMW_TIERS[tierIndex],
    });
    if (results.length >= limit) break;
  }

  return results;
}
