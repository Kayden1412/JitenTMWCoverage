export type TmwTier =
  | 'Student'
  | 'Trainee'
  | 'Debut'
  | 'Major'
  | 'Prima'
  | 'Divine'
  | 'Eternal'
  | 'Immortal'
  | 'Mythic';

export const TMW_TIERS: TmwTier[] = [
  'Student',
  'Trainee',
  'Debut',
  'Major',
  'Prima',
  'Divine',
  'Eternal',
  'Immortal',
  'Mythic',
];

export const JITEN_MEDIA_TYPES: Record<number, string> = {
  1: 'Anime',
  2: 'Drama',
  3: 'Movie',
  4: 'Novel',
  5: 'Non-Fiction',
  6: 'Video Game',
  7: 'Visual Novel',
  8: 'Web Novel',
  9: 'Manga',
  10: 'Audio',
  11: 'Subtitles',
};

export interface JitenDeckSummary {
  deckId: number;
  coverName: string | null;
  mediaType: number;
  originalTitle: string;
  romajiTitle: string;
  englishTitle: string;
  characterCount: number;
  wordCount: number;
  uniqueWordCount: number;
  uniqueKanjiCount: number;
  popularityRank: number;
  dialoguePercentage: number;
  childrenDeckCount: number;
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

export interface MediaWordItem {
  wordId: number;
  display: string;
  reading: string;
  occurrences: number;
  meaning: string;
  tmwTier: TmwTier | 'Unranked';
  tierIndex: number;
  tmwRankLabel: string;
  tmwFrequency: number | null;
  covered: boolean;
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
  wordList: MediaWordItem[];
  computedAt: string;
}

export interface TmwMetaResponse {
  metadata: {
    title: string;
    revision: string;
    format: number;
    author: string;
    description: string;
    attribution: string;
  };
  entryCount: number;
  rankCount: number;
  ranks: string[];
  tiers: TmwTier[];
  tierTotals: number[];
  tierColors: Record<TmwTier, string>;
}

export interface TmwSearchEntry {
  index: number;
  term: string;
  reading: string;
  frequency: number;
  rankLabel: string;
  tierIndex: number;
  tierName: TmwTier;
}

export interface ExtensionFileItem {
  path: string;
  sizeBytes: number;
  content: string;
}
