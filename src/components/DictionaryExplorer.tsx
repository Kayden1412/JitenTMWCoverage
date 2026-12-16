import React, { useEffect, useState } from 'react';
import { Search } from 'lucide-react';
import {
  TMW_TIERS,
  type TmwMetaResponse,
  type TmwSearchEntry,
  type TmwTier,
} from '../types';

export function DictionaryExplorer() {
  const [meta, setMeta] = useState<TmwMetaResponse | null>(null);
  const [metaLoading, setMetaLoading] = useState(true);
  const [metaError, setMetaError] = useState<string | null>(null);

  const [query, setQuery] = useState('');
  const [committedQuery, setCommittedQuery] = useState('');
  const [tierFilter, setTierFilter] = useState<TmwTier | 'All'>('All');
  const [entries, setEntries] = useState<TmwSearchEntry[]>([]);
  const [searchLoading, setSearchLoading] = useState(true);

  useEffect(() => {
    let active = true;
    async function loadMeta() {
      setMetaLoading(true);
      try {
        const res = await fetch('/api/tmw/meta');
        if (!res.ok) throw new Error(`Failed to fetch TMW metadata (${res.status})`);
        const json = (await res.json()) as TmwMetaResponse;
        if (active) setMeta(json);
      } catch (err) {
        if (active) {
          setMetaError(err instanceof Error ? err.message : 'Failed to load dictionary');
        }
      } finally {
        if (active) setMetaLoading(false);
      }
    }
    loadMeta();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    async function runSearch() {
      setSearchLoading(true);
      try {
        const params = new URLSearchParams();
        if (committedQuery) params.set('q', committedQuery);
        params.set('tier', tierFilter);
        params.set('limit', '60');
        const res = await fetch(`/api/tmw/search?${params.toString()}`, {
          signal: controller.signal,
        });
        if (!res.ok) throw new Error(`Search failed (${res.status})`);
        const json = (await res.json()) as { entries: TmwSearchEntry[] };
        setEntries(json.entries);
      } catch (err) {
        if ((err as Error).name !== 'AbortError') {
          setEntries([]);
        }
      } finally {
        setSearchLoading(false);
      }
    }
    runSearch();
    return () => controller.abort();
  }, [committedQuery, tierFilter]);

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setCommittedQuery(query.trim());
  }

  return (
    <div className="space-y-6">
      {/* Dictionary Summary */}
      <div className="bg-white border border-slate-200 rounded-lg p-6">
        <div className="flex flex-col md:flex-row md:items-baseline justify-between gap-2 pb-5 border-b border-slate-200">
          <div>
            <h2 className="text-lg font-bold text-slate-900">
              TMW v2 Frequency Dictionary (ocveg2.gz)
            </h2>
            <p className="text-xs text-slate-500 mt-1">
              {meta
                ? meta.metadata.description
                : 'Binary TMWF archive decoded in real time from files.catbox.moe/ocveg2.gz'}
            </p>
          </div>
          {meta && (
            <div className="text-xs text-slate-500 whitespace-nowrap shrink-0">
              Author: {meta.metadata.author} · Rev {meta.metadata.revision}
            </div>
          )}
        </div>

        {metaError && (
          <div className="mt-4 p-3 border border-red-200 bg-red-50 text-red-700 text-xs rounded-md">
            {metaError}
          </div>
        )}

        {metaLoading ? (
          <div className="grid grid-cols-3 sm:grid-cols-9 gap-4 pt-5 animate-pulse">
            {Array.from({ length: 9 }).map((_, i) => (
              <div key={i} className="h-10 bg-slate-100 rounded" />
            ))}
          </div>
        ) : meta ? (
          <div className="pt-5">
            <div className="flex items-baseline justify-between gap-4 mb-3">
              <span className="text-xs font-medium text-slate-600">
                Total indexed entries:{' '}
                <span className="font-mono font-semibold tabular-nums text-slate-900">
                  {meta.entryCount.toLocaleString()}
                </span>
              </span>
              <span className="text-xs font-mono tabular-nums text-slate-500">
                {meta.rankCount} multi-rank labels across {meta.tiers.length} base tiers
              </span>
            </div>

            <div className="flex w-full h-2.5 rounded-sm overflow-hidden bg-slate-100 mb-4">
              {meta.tiers.map((tier, idx) => {
                const count = meta.tierTotals[idx] ?? 0;
                const pct = meta.entryCount > 0 ? (count / meta.entryCount) * 100 : 0;
                return (
                  <div
                    key={tier}
                    style={{
                      width: `${pct}%`,
                      backgroundColor: meta.tierColors[tier],
                    }}
                    title={`${tier}: ${count.toLocaleString()} entries (${pct.toFixed(1)}%)`}
                    className="h-full"
                  />
                );
              })}
            </div>

            <div className="grid grid-cols-3 sm:grid-cols-5 lg:grid-cols-9 gap-3">
              {meta.tiers.map((tier, idx) => {
                const count = meta.tierTotals[idx] ?? 0;
                return (
                  <div key={tier}>
                    <div className="flex items-center gap-1.5">
                      <span
                        className="w-2 h-2 rounded-xs shrink-0"
                        style={{ backgroundColor: meta.tierColors[tier] }}
                      />
                      <span className="text-xs font-semibold text-slate-800">
                        {tier}
                      </span>
                    </div>
                    <div className="text-xs font-mono tabular-nums text-slate-600 mt-0.5">
                      {count.toLocaleString()}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        ) : null}
      </div>

      {/* Dictionary Search & Entry Table */}
      <div className="bg-white border border-slate-200 rounded-lg p-6">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 mb-5">
          <form onSubmit={handleSubmit} className="flex gap-2 flex-1 max-w-md">
            <div className="relative flex-1 min-w-0">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search Japanese term or reading (e.g. 私, わたし)"
                className="w-full pl-9 pr-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-md text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
              />
            </div>
            <button
              type="submit"
              className="px-4 py-2 text-xs font-semibold bg-slate-900 text-white rounded-md hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Lookup
            </button>
          </form>

          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-md overflow-x-auto">
            {(['All', ...TMW_TIERS] as const).map((tier) => {
              const active = tierFilter === tier;
              return (
                <button
                  key={tier}
                  type="button"
                  onClick={() => setTierFilter(tier)}
                  className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    active
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {tier}
                </button>
              );
            })}
          </div>
        </div>

        {searchLoading ? (
          <div className="space-y-2 py-4">
            {Array.from({ length: 8 }).map((_, i) => (
              <div key={i} className="h-8 bg-slate-100 rounded animate-pulse" />
            ))}
          </div>
        ) : entries.length === 0 ? (
          <div className="py-10 text-center text-sm text-slate-500">
            No dictionary entries match your search.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 text-[11px] font-semibold text-slate-500">
                  <th className="py-2.5 pr-4">Index</th>
                  <th className="py-2.5 pr-4">Term</th>
                  <th className="py-2.5 pr-4">Reading</th>
                  <th className="py-2.5 pr-4">TMW Rank</th>
                  <th className="py-2.5 text-right">Frequency Value</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {entries.map((entry) => (
                  <tr key={`${entry.index}-${entry.term}`} className="hover:bg-slate-50">
                    <td className="py-2 pr-4 font-mono tabular-nums text-slate-400">
                      #{entry.index + 1}
                    </td>
                    <td className="py-2 pr-4 font-semibold text-slate-900">
                      {entry.term}
                    </td>
                    <td className="py-2 pr-4 text-slate-600">{entry.reading}</td>
                    <td className="py-2 pr-4 text-slate-700">{entry.rankLabel}</td>
                    <td className="py-2 text-right font-mono tabular-nums text-slate-900">
                      {entry.frequency.toLocaleString()}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
