import React, { useEffect, useState } from 'react';
import { BookOpen, ExternalLink, RefreshCw, Search } from 'lucide-react';
import {
  JITEN_MEDIA_TYPES,
  TMW_TIERS,
  type DeckCoverageResult,
  type JitenDeckSummary,
  type TmwTier,
} from '../types';

const MEDIA_FILTERS: Array<{ label: string; value: string }> = [
  { label: 'All', value: '' },
  { label: 'Manga', value: '9' },
  { label: 'Anime', value: '1' },
  { label: 'Visual Novel', value: '7' },
  { label: 'Novel', value: '4' },
];

function MediaCover({
  src,
  alt,
  className,
}: {
  src: string | null;
  alt: string;
  className: string;
}) {
  const [failed, setFailed] = useState(false);

  if (!src || failed) {
    return (
      <div
        className={`${className} flex flex-col items-center justify-center bg-slate-100 border border-slate-200 text-slate-400 p-2 text-center`}
      >
        <BookOpen className="w-5 h-5 mb-1" />
        <span className="text-[11px] leading-tight line-clamp-2 text-slate-500">
          {alt}
        </span>
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={`${className} object-cover bg-slate-100 border border-slate-200`}
    />
  );
}

export function CoverageWorkspace() {
  const [searchInput, setSearchInput] = useState('');
  const [committedQuery, setCommittedQuery] = useState('');
  const [mediaType, setMediaType] = useState('');
  const [decks, setDecks] = useState<JitenDeckSummary[]>([]);
  const [decksLoading, setDecksLoading] = useState(true);
  const [decksError, setDecksError] = useState<string | null>(null);

  const [selectedDeck, setSelectedDeck] = useState<JitenDeckSummary | null>(null);
  const [targetTier, setTargetTier] = useState<TmwTier>('Major');
  const [selectedRanks, setSelectedRanks] = useState<string[]>([]);
  const [wordStatusFilter, setWordStatusFilter] = useState<'all' | 'uncovered' | 'covered'>('all');
  const [wordSearch, setWordSearch] = useState('');
  const [wordPage, setWordPage] = useState(0);
  const [coverage, setCoverage] = useState<DeckCoverageResult | null>(null);
  const [coverageLoading, setCoverageLoading] = useState(false);
  const [coverageError, setCoverageError] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    async function loadDecks() {
      setDecksLoading(true);
      setDecksError(null);
      try {
        const params = new URLSearchParams();
        if (committedQuery) params.set('titleFilter', committedQuery);
        if (mediaType) params.set('mediaType', mediaType);
        params.set('limit', '12');

        const res = await fetch(`/api/jiten/decks?${params.toString()}`, {
          signal: controller.signal,
        });
        if (!res.ok) {
          throw new Error(`Jiten catalog request failed (${res.status})`);
        }
        const json = (await res.json()) as { data?: JitenDeckSummary[] };
        const list = json.data ?? [];
        setDecks(list);
        setSelectedDeck((prev) => {
          if (prev && list.some((d) => d.deckId === prev.deckId)) return prev;
          return list[0] ?? null;
        });
      } catch (err) {
        if ((err as Error).name !== 'AbortError') {
          setDecksError(err instanceof Error ? err.message : 'Failed to load decks');
        }
      } finally {
        setDecksLoading(false);
      }
    }
    loadDecks();
    return () => controller.abort();
  }, [committedQuery, mediaType]);

  useEffect(() => {
    if (!selectedDeck) return;
    const deckId = selectedDeck.deckId;
    const controller = new AbortController();

    async function loadCoverage() {
      setCoverageLoading(true);
      setCoverageError(null);
      setSelectedRanks([]);
      setWordPage(0);
      try {
        const res = await fetch(
          `/api/jiten/deck/${deckId}/coverage?targetTier=${encodeURIComponent(targetTier)}`,
          { signal: controller.signal },
        );
        if (!res.ok) {
          const body = await res.json().catch(() => ({}));
          throw new Error(body.error || `Coverage calculation failed (${res.status})`);
        }
        const json = (await res.json()) as { coverage: DeckCoverageResult };
        setCoverage(json.coverage);
      } catch (err) {
        if ((err as Error).name !== 'AbortError') {
          setCoverageError(
            err instanceof Error ? err.message : 'Failed to compute coverage',
          );
        }
      } finally {
        setCoverageLoading(false);
      }
    }

    loadCoverage();
    return () => controller.abort();
  }, [selectedDeck, targetTier]);

  function handleSearchSubmit(e: React.FormEvent) {
    e.preventDefault();
    setCommittedQuery(searchInput.trim());
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
      {/* Left Column: Jiten Media Catalog Browser */}
      <aside className="lg:col-span-4 bg-white border border-slate-200 rounded-lg p-5">
        <div className="mb-4">
          <h2 className="text-base font-semibold text-slate-900">
            Jiten Media Catalog
          </h2>
          <p className="text-xs text-slate-500 mt-1">
            Select a title from jiten.moe to preview the injected TMW v2 coverage overlay.
          </p>
        </div>

        <form onSubmit={handleSearchSubmit} className="flex gap-2 mb-3">
          <div className="relative flex-1 min-w-0">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Search title (e.g. Frieren, Yotsuba)"
              className="w-full pl-9 pr-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-md text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
            />
          </div>
          <button
            type="submit"
            className="px-3.5 py-2 text-xs font-semibold bg-slate-900 text-white rounded-md hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Search
          </button>
        </form>

        <div className="flex flex-wrap gap-1 p-1 bg-slate-100 rounded-md mb-4">
          {MEDIA_FILTERS.map((item) => {
            const active = mediaType === item.value;
            return (
              <button
                key={item.label}
                type="button"
                onClick={() => setMediaType(item.value)}
                className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </div>

        {decksError && (
          <div className="p-3 border border-red-200 bg-red-50 text-red-700 text-xs rounded-md mb-3">
            {decksError}
          </div>
        )}

        {decksLoading ? (
          <div className="divide-y divide-slate-100">
            {Array.from({ length: 5 }).map((_, i) => (
              <div key={i} className="py-3 flex gap-3 animate-pulse">
                <div className="w-11 h-15 bg-slate-200 rounded shrink-0" />
                <div className="flex-1 space-y-2 py-1">
                  <div className="h-3.5 bg-slate-200 rounded w-3/4" />
                  <div className="h-3 bg-slate-100 rounded w-1/2" />
                </div>
              </div>
            ))}
          </div>
        ) : decks.length === 0 ? (
          <div className="py-8 text-center text-xs text-slate-500">
            <p>No matching media decks found on jiten.moe.</p>
            <button
              type="button"
              onClick={() => {
                setSearchInput('');
                setCommittedQuery('');
                setMediaType('');
              }}
              className="mt-3 px-3 py-1.5 text-xs font-medium text-blue-600 hover:underline cursor-pointer"
            >
              Reset filters
            </button>
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {decks.map((deck) => {
              const isSelected = selectedDeck?.deckId === deck.deckId;
              const typeLabel = JITEN_MEDIA_TYPES[deck.mediaType] ?? 'Media';
              return (
                <button
                  key={deck.deckId}
                  type="button"
                  onClick={() => setSelectedDeck(deck)}
                  className={`w-full text-left py-2.5 px-2 -mx-2 rounded-md flex items-start gap-3 transition-colors cursor-pointer ${
                    isSelected
                      ? 'bg-blue-50/70'
                      : 'hover:bg-slate-50'
                  }`}
                >
                  <MediaCover
                    src={
                      deck.coverName
                        ? `${deck.coverName}?width=160`
                        : null
                    }
                    alt={deck.romajiTitle || deck.originalTitle}
                    className="w-11 h-16 rounded shrink-0"
                  />
                  <div className="min-w-0 flex-1">
                    <div
                      className={`text-sm font-semibold truncate ${
                        isSelected ? 'text-blue-700' : 'text-slate-900'
                      }`}
                    >
                      {deck.romajiTitle || deck.originalTitle}
                    </div>
                    <div className="text-xs text-slate-500 truncate mt-0.5">
                      {deck.originalTitle}
                    </div>
                    <div className="text-[11px] text-slate-500 mt-1 flex items-center gap-1.5 tabular-nums">
                      <span>{typeLabel}</span>
                      <span aria-hidden="true">·</span>
                      <span>{deck.uniqueWordCount.toLocaleString()} unique</span>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </aside>

      {/* Right Column: Simulated Jiten Media Page + Injected TMW v2 Overlay */}
      <section className="lg:col-span-8 min-w-0 space-y-6">
        {!selectedDeck ? (
          <div className="bg-white border border-slate-200 rounded-lg p-10 text-center text-sm text-slate-500">
            Select a media deck from the catalog to compute its TMW v2 coverage.
          </div>
        ) : (
          <div className="bg-white border border-slate-200 rounded-lg p-6">
            {/* Simulated Jiten Media Deck Header */}
            <div className="flex flex-col sm:flex-row gap-6 pb-6 border-b border-slate-200">
              <MediaCover
                src={
                  selectedDeck.coverName
                    ? `${selectedDeck.coverName}?width=320`
                    : null
                }
                alt={selectedDeck.romajiTitle || selectedDeck.originalTitle}
                className="w-28 h-40 rounded-md shrink-0"
              />
              <div className="flex-1 min-w-0">
                <div className="flex items-start justify-between gap-4">
                  <div className="min-w-0">
                    <h2 className="text-xl font-bold text-slate-900 leading-snug">
                      {selectedDeck.romajiTitle || selectedDeck.originalTitle}
                    </h2>
                    <div className="mt-1 text-xs text-slate-500 flex flex-wrap items-center gap-1.5">
                      <span className="font-medium text-slate-700">
                        {JITEN_MEDIA_TYPES[selectedDeck.mediaType] ?? 'Media'}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{selectedDeck.originalTitle}</span>
                      {selectedDeck.englishTitle &&
                        selectedDeck.englishTitle !== selectedDeck.romajiTitle && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>{selectedDeck.englishTitle}</span>
                          </>
                        )}
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">
                        Deck #{selectedDeck.deckId}
                      </span>
                    </div>
                  </div>
                  <a
                    href={`https://jiten.moe/decks/media/${selectedDeck.deckId}/detail`}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-600 hover:underline whitespace-nowrap shrink-0"
                  >
                    <span>Open on Jiten</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                </div>

                {/* Jiten Native Stats Grid */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 mt-5 pt-4 border-t border-slate-100">
                  <div>
                    <div className="text-[11px] text-slate-500">Characters</div>
                    <div className="text-sm font-semibold text-slate-900 font-mono tabular-nums mt-0.5">
                      {selectedDeck.characterCount.toLocaleString()}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-500">Total Words</div>
                    <div className="text-sm font-semibold text-slate-900 font-mono tabular-nums mt-0.5">
                      {selectedDeck.wordCount.toLocaleString()}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-500">Unique Words</div>
                    <div className="text-sm font-semibold text-slate-900 font-mono tabular-nums mt-0.5">
                      {selectedDeck.uniqueWordCount.toLocaleString()}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-500">Unique Kanji</div>
                    <div className="text-sm font-semibold text-slate-900 font-mono tabular-nums mt-0.5">
                      {selectedDeck.uniqueKanjiCount.toLocaleString()}
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* Target TMW Rank Selector */}
            <div className="pt-6">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-5">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900">
                    Injected TMW v2 Coverage Overlay
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Matched against 243,795 entries in the TMW v2 dictionary
                  </p>
                </div>

                <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-md overflow-x-auto">
                  {TMW_TIERS.map((tier) => {
                    const active = targetTier === tier;
                    return (
                      <button
                        key={tier}
                        type="button"
                        onClick={() => setTargetTier(tier)}
                        className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                          active
                            ? 'bg-blue-600 text-white'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {tier}
                      </button>
                    );
                  })}
                </div>
              </div>

              {coverageError && (
                <div className="p-4 border border-red-200 bg-red-50 text-red-700 text-xs rounded-md">
                  {coverageError}
                </div>
              )}

              {coverageLoading ? (
                <div className="py-10 flex items-center justify-center gap-2.5 text-sm text-slate-500">
                  <RefreshCw className="w-4 h-4 animate-spin" />
                  <span>
                    Fetching deck vocabulary and computing TMW v2 coverage...
                  </span>
                </div>
              ) : coverage ? (
                <div>
                  {/* 3 Primary Coverage Metrics */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-6 pb-5 border-b border-slate-100">
                    <div>
                      <div className="text-xs text-slate-500">
                        Weighted Coverage (up to {coverage.targetTier})
                      </div>
                      <div className="text-2xl font-bold text-slate-900 font-mono tabular-nums mt-1">
                        {coverage.weightedCoveragePct.toFixed(1)}%
                      </div>
                      <div className="text-[11px] text-slate-500 font-mono tabular-nums mt-0.5">
                        {coverage.coveredOccurrences.toLocaleString()} /{' '}
                        {coverage.totalOccurrences.toLocaleString()} occurrences
                      </div>
                    </div>

                    <div>
                      <div className="text-xs text-slate-500">
                        Unique Word Coverage
                      </div>
                      <div className="text-2xl font-bold text-slate-900 font-mono tabular-nums mt-1">
                        {coverage.uniqueCoveragePct.toFixed(1)}%
                      </div>
                      <div className="text-[11px] text-slate-500 font-mono tabular-nums mt-0.5">
                        {coverage.coveredUniqueWords.toLocaleString()} /{' '}
                        {coverage.totalUniqueWords.toLocaleString()} unique words
                      </div>
                    </div>

                    <div>
                      <div className="text-xs text-slate-500">
                        Any TMW v2 Dictionary Match
                      </div>
                      <div className="text-2xl font-bold text-slate-900 font-mono tabular-nums mt-1">
                        {coverage.totalOccurrences > 0
                          ? (
                              (coverage.matchedAnyOccurrences /
                                coverage.totalOccurrences) *
                              100
                            ).toFixed(1)
                          : '0.0'}
                        %
                      </div>
                      <div className="text-[11px] text-slate-500 font-mono tabular-nums mt-0.5">
                        {coverage.matchedAnyUnique.toLocaleString()} unique matched
                      </div>
                    </div>
                  </div>

                  {/* Stacked Coverage Bar */}
                  <div className="py-5">
                    <div className="flex w-full h-3 rounded-sm overflow-hidden bg-slate-100">
                      {coverage.tierBreakdown.map((item, idx) => {
                        if (item.weightedPct <= 0.05) return null;
                        const beyond = idx > coverage.targetTierIndex;
                        return (
                          <div
                            key={item.tier}
                            style={{
                              width: `${item.weightedPct}%`,
                              backgroundColor: item.color,
                              opacity: beyond ? 0.28 : 1,
                            }}
                            title={`${item.tier}: ${item.weightedPct.toFixed(1)}% weighted (${item.uniqueCount.toLocaleString()} unique words)`}
                            className="h-full transition-opacity duration-150"
                          />
                        );
                      })}
                    </div>

                    {/* 9-Tier Breakdown Grid */}
                    <div className="grid grid-cols-3 sm:grid-cols-5 lg:grid-cols-9 gap-3 mt-4">
                      {coverage.tierBreakdown.map((item, idx) => {
                        const included = idx <= coverage.targetTierIndex;
                        return (
                          <div
                            key={item.tier}
                            className={`py-1.5 transition-opacity ${
                              included ? 'opacity-100' : 'opacity-50'
                            }`}
                          >
                            <div className="flex items-center gap-1.5">
                              <span
                                className="w-2 h-2 rounded-xs shrink-0"
                                style={{ backgroundColor: item.color }}
                              />
                              <span className="text-xs font-semibold text-slate-800 truncate">
                                {item.tier}
                              </span>
                            </div>
                            <div className="text-xs font-mono tabular-nums text-slate-900 mt-1">
                              {item.weightedPct.toFixed(1)}%
                            </div>
                            <div className="text-[11px] font-mono tabular-nums text-slate-500">
                              {item.uniqueCount.toLocaleString()}{' '}
                              {item.uniqueCount === 1 ? 'word' : 'words'}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* Media Word List Table */}
                  <div className="pt-5 border-t border-slate-200">
                    <div className="flex flex-wrap items-baseline justify-between gap-4 mb-3">
                      <h4 className="text-sm font-semibold text-slate-900">
                        Word List ({coverage.wordList.length.toLocaleString()} words)
                      </h4>
                      <span className="text-xs text-slate-500 font-mono tabular-nums">
                        {coverage.coveredUniqueWords.toLocaleString()} covered ·{' '}
                        {coverage.uncoveredBreakdown.higherRankUnique.toLocaleString()} higher rank ·{' '}
                        {coverage.uncoveredBreakdown.unrankedUnique.toLocaleString()} unranked
                      </span>
                    </div>

                    {coverage.wordList.length > 0 && (
                      <div className="space-y-2.5 mb-3">
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                          <div className="relative flex-1 max-w-sm">
                            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                            <input
                              type="text"
                              value={wordSearch}
                              onChange={(e) => {
                                setWordSearch(e.target.value);
                                setWordPage(0);
                              }}
                              placeholder="Filter words by term, reading, or meaning..."
                              className="w-full pl-8 pr-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-md text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                            />
                          </div>

                          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-md self-start sm:self-auto">
                            {(['all', 'uncovered', 'covered'] as const).map((status) => (
                              <button
                                key={status}
                                type="button"
                                onClick={() => {
                                  setWordStatusFilter(status);
                                  setWordPage(0);
                                }}
                                className={`px-2.5 py-1 text-xs font-medium rounded capitalize transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                                  wordStatusFilter === status
                                    ? 'bg-white text-slate-900 shadow-xs'
                                    : 'text-slate-600 hover:text-slate-900'
                                }`}
                              >
                                {status}
                              </button>
                            ))}
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedRanks([]);
                              setWordPage(0);
                            }}
                            aria-pressed={selectedRanks.length === 0}
                            className={`px-2.5 py-1 text-xs font-medium rounded border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                              selectedRanks.length === 0
                                ? 'bg-blue-50 border-blue-600 text-blue-700'
                                : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                            }`}
                          >
                            All ranks
                          </button>
                          {[
                            ...coverage.tierBreakdown.map((t) => ({
                              name: t.tier as string,
                              color: t.color,
                              count: t.uniqueCount,
                            })),
                            {
                              name: 'Unranked',
                              color: '#64748b',
                              count: coverage.uncoveredBreakdown.unrankedUnique,
                            },
                          ]
                            .filter((r) => r.count > 0)
                            .map((r) => {
                              const active = selectedRanks.includes(r.name);
                              return (
                                <button
                                  key={r.name}
                                  type="button"
                                  aria-pressed={active}
                                  onClick={() => {
                                    setSelectedRanks((prev) =>
                                      prev.includes(r.name)
                                        ? prev.filter((item) => item !== r.name)
                                        : [...prev, r.name],
                                    );
                                    setWordPage(0);
                                  }}
                                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                                    active
                                      ? 'bg-blue-50 border-blue-600 text-blue-700'
                                      : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                                  }`}
                                >
                                  <span
                                    className="w-2 h-2 rounded-xs shrink-0"
                                    style={{ backgroundColor: r.color }}
                                  />
                                  <span>
                                    {r.name} ({r.count.toLocaleString()})
                                  </span>
                                </button>
                              );
                            })}
                        </div>
                      </div>
                    )}

                    {(() => {
                      const q = wordSearch.trim().toLowerCase();
                      const filteredWords = coverage.wordList.filter((w) => {
                        if (wordStatusFilter === 'uncovered' && w.covered) return false;
                        if (wordStatusFilter === 'covered' && !w.covered) return false;
                        if (
                          selectedRanks.length > 0 &&
                          !selectedRanks.includes(w.tmwTier)
                        ) {
                          return false;
                        }
                        if (q) {
                          const hay = `${w.display} ${w.reading} ${w.meaning}`.toLowerCase();
                          if (!hay.includes(q)) return false;
                        }
                        return true;
                      });

                      if (filteredWords.length === 0) {
                        return (
                          <p className="text-xs text-slate-500 py-4">
                            No words match the active filters.
                          </p>
                        );
                      }

                      const pageSize = 50;
                      const totalPages = Math.max(
                        1,
                        Math.ceil(filteredWords.length / pageSize),
                      );
                      const safePage = Math.min(wordPage, totalPages - 1);
                      const start = safePage * pageSize;
                      const end = Math.min(filteredWords.length, start + pageSize);
                      const pageItems = filteredWords.slice(start, end);

                      return (
                        <>
                          <div className="overflow-x-auto max-w-full border border-slate-200 rounded-md">
                            <table className="w-full text-left border-collapse table-fixed">
                              <thead>
                                <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-semibold text-slate-500">
                                  <th className="py-2.5 pl-4 pr-3 w-48">Term</th>
                                  <th className="py-2.5 px-3">Meaning</th>
                                  <th className="py-2.5 px-3 w-36">TMW Rank</th>
                                  <th className="py-2.5 px-3 w-24">Status</th>
                                  <th className="py-2.5 pl-3 pr-4 text-right w-28">
                                    Occurrences
                                  </th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-slate-100 text-xs">
                                {pageItems.map((w) => {
                                  const fullTerm =
                                    w.reading && w.reading !== w.display
                                      ? `${w.display} (${w.reading})`
                                      : w.display;
                                  return (
                                    <tr key={w.wordId} className="hover:bg-slate-50">
                                      <td
                                        className="py-2 pl-4 pr-3 font-semibold text-slate-900 truncate"
                                        title={fullTerm}
                                      >
                                        {w.display}
                                        {w.reading && w.reading !== w.display && (
                                          <span className="ml-1.5 font-normal text-slate-500">
                                            ({w.reading})
                                          </span>
                                        )}
                                      </td>
                                      <td
                                        className="py-2 px-3 text-slate-600 truncate"
                                        title={w.meaning || undefined}
                                      >
                                        {w.meaning || '—'}
                                      </td>
                                      <td className="py-2 px-3 text-slate-600 truncate">
                                        {w.tmwRankLabel}
                                      </td>
                                      <td
                                        className={`py-2 px-3 whitespace-nowrap font-medium ${
                                          w.covered ? 'text-green-700' : 'text-slate-500'
                                        }`}
                                      >
                                        {w.covered ? 'Covered' : 'Uncovered'}
                                      </td>
                                      <td className="py-2 pl-3 pr-4 text-right font-mono tabular-nums font-semibold text-slate-900 whitespace-nowrap">
                                        {w.occurrences.toLocaleString()}
                                      </td>
                                    </tr>
                                  );
                                })}
                              </tbody>
                            </table>
                          </div>

                          <div className="flex items-center justify-between gap-4 mt-3 text-xs text-slate-500 font-mono tabular-nums">
                            <span>
                              Showing {(start + 1).toLocaleString()}–{end.toLocaleString()} of{' '}
                              {filteredWords.length.toLocaleString()} words
                            </span>
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                disabled={safePage === 0}
                                onClick={() => setWordPage((p) => Math.max(0, p - 1))}
                                className="px-3 py-1 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded hover:bg-slate-50 disabled:opacity-45 cursor-pointer"
                              >
                                Previous
                              </button>
                              <button
                                type="button"
                                disabled={safePage >= totalPages - 1}
                                onClick={() =>
                                  setWordPage((p) => Math.min(totalPages - 1, p + 1))
                                }
                                className="px-3 py-1 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded hover:bg-slate-50 disabled:opacity-45 cursor-pointer"
                              >
                                Next
                              </button>
                            </div>
                          </div>
                        </>
                      );
                    })()}
                  </div>
                </div>
              ) : null}
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
