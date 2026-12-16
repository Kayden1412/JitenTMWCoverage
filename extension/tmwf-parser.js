const TMW_TIERS = [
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

const TMW_TIER_COLORS = {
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

const TIER_INDEX_MAP = new Map(TMW_TIERS.map((name, idx) => [name, idx]));

function minTierForRankString(rankLabel) {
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

function stripFurigana(text) {
  return String(text || '').replace(/\[[^\]]*\]|\s+/g, '');
}

async function decompressGzipBuffer(arrayBuffer) {
  const ds = new DecompressionStream('gzip');
  const stream = new Blob([arrayBuffer]).stream().pipeThrough(ds);
  const decompressed = await new Response(stream).arrayBuffer();
  return new Uint8Array(decompressed);
}

function parseTmwfRaw(rawBuffer) {
  const view = new DataView(
    rawBuffer.buffer,
    rawBuffer.byteOffset,
    rawBuffer.byteLength,
  );
  const decoder = new TextDecoder('utf-8');
  const magic = decoder.decode(rawBuffer.subarray(0, 4));
  if (magic !== 'TMWF') {
    throw new Error('Unexpected dictionary format (expected TMWF, got ' + magic + ')');
  }

  const rankCount = rawBuffer[5];
  const entryCount = view.getUint32(8, true);
  const textLen = view.getUint32(12, true);
  const jsonLen = view.getUint32(16, true);

  let pos = 20;
  const metadata = JSON.parse(
    decoder.decode(rawBuffer.subarray(pos, pos + jsonLen)),
  );
  pos += jsonLen;

  const ranks = [];
  const rankToMinTier = [];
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

  const textStart = rawBuffer.byteLength - textLen;
  const textBlock = decoder.decode(rawBuffer.subarray(textStart));
  const lines = textBlock.split('\n');

  const byPair = new Map();
  const byTerm = new Map();
  const byReading = new Map();
  const tierTotals = new Array(TMW_TIERS.length).fill(0);

  for (let i = 0; i < entryCount; i++) {
    const term = lines[2 * i] || '';
    const reading = lines[2 * i + 1] || '';
    const rId = rankIds[i] || 0;
    const tier = rankToMinTier[rId] ?? 8;
    const freq = freqs[i];
    tierTotals[tier] += 1;

    const packed = {
      tierIndex: tier,
      rankLabel: ranks[rId] || 'Mythic',
      freq,
    };

    const pairKey = term + '\u0000' + reading;
    const prevPair = byPair.get(pairKey);
    if (!prevPair || tier < prevPair.tierIndex) {
      byPair.set(pairKey, packed);
    }

    const prevTerm = byTerm.get(term);
    if (!prevTerm || tier < prevTerm.tierIndex) {
      byTerm.set(term, packed);
    }

    const prevReading = byReading.get(reading);
    if (!prevReading || tier < prevReading.tierIndex) {
      byReading.set(reading, packed);
    }
  }

  return {
    metadata,
    ranks,
    entryCount,
    tierTotals,
    byPair,
    byTerm,
    byReading,
  };
}

function matchJitenWordWithIndex(index, word) {
  const allReadings = [word.mainReading, ...(word.alternativeReadings || [])];
  const kanjiForms = [];
  const kanaForms = [];
  const allClean = [];

  for (let i = 0; i < allReadings.length; i++) {
    const r = allReadings[i];
    if (!r || !r.text) continue;
    const cleaned = stripFurigana(r.text);
    if (!cleaned) continue;
    allClean.push(cleaned);
    if (r.readingType === 0) {
      kanjiForms.push(cleaned);
    } else {
      kanaForms.push(cleaned);
    }
  }

  for (let i = 0; i < kanjiForms.length; i++) {
    for (let j = 0; j < kanaForms.length; j++) {
      const hit = index.byPair.get(kanjiForms[i] + '\u0000' + kanaForms[j]);
      if (hit) return hit;
    }
  }

  for (let i = 0; i < allClean.length; i++) {
    const hit = index.byTerm.get(allClean[i]);
    if (hit) return hit;
  }

  for (let i = 0; i < allClean.length; i++) {
    const hit = index.byReading.get(allClean[i]);
    if (hit) return hit;
  }

  return null;
}

function computeDeckCoverageWithIndex(index, deckId, words, targetTier) {
  const targetTierIndex = Math.max(0, TMW_TIERS.indexOf(targetTier));
  const tierUnique = new Array(TMW_TIERS.length).fill(0);
  const tierOcc = new Array(TMW_TIERS.length).fill(0);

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

  const uncoveredCandidates = [];

  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    const occ = Math.max(0, Number(w.occurrences) || 0);
    totalUniqueWords += 1;
    totalOccurrences += occ;

    const match = matchJitenWordWithIndex(index, w);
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
        const display = stripFurigana(w.mainReading && w.mainReading.text);
        const kanaAlt =
          (w.alternativeReadings || []).find((a) => a.readingType !== 0)?.text || '';
        const meaning =
          (w.definitions && w.definitions[0] && w.definitions[0].meanings
            ? w.definitions[0].meanings.slice(0, 3).join('; ')
            : '');
        uncoveredCandidates.push({
          wordId: w.wordId,
          display,
          reading: stripFurigana(kanaAlt),
          occurrences: occ,
          meaning,
          tmwTier: TMW_TIERS[match.tierIndex],
          tmwRankLabel: match.rankLabel,
          tmwFrequency: match.freq,
        });
      }
    } else {
      unrankedUnique += 1;
      unrankedOccurrences += occ;
      const display = stripFurigana(w.mainReading && w.mainReading.text);
      const kanaAlt =
        (w.alternativeReadings || []).find((a) => a.readingType !== 0)?.text || '';
      const meaning =
        (w.definitions && w.definitions[0] && w.definitions[0].meanings
          ? w.definitions[0].meanings.slice(0, 3).join('; ')
          : '');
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

  const perRankCounts = new Map();
  const balancedUncovered = [];
  for (let i = 0; i < uncoveredCandidates.length; i++) {
    const item = uncoveredCandidates[i];
    const count = perRankCounts.get(item.tmwTier) || 0;
    if (count < 25) {
      perRankCounts.set(item.tmwTier, count + 1);
      balancedUncovered.push(item);
    }
  }

  const tierBreakdown = TMW_TIERS.map((tier, idx) => ({
    tier,
    tierIndex: idx,
    uniqueCount: tierUnique[idx],
    occurrenceCount: tierOcc[idx],
    uniquePct: totalUniqueWords > 0 ? (tierUnique[idx] / totalUniqueWords) * 100 : 0,
    weightedPct: totalOccurrences > 0 ? (tierOcc[idx] / totalOccurrences) * 100 : 0,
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
