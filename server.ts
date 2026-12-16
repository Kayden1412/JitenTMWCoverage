import fs from 'fs';
import path from 'path';
import zlib from 'zlib';
import express from 'express';
import JSZip from 'jszip';
import { createServer as createViteServer } from 'vite';
import {
  TMW_TIERS,
  TMW_TIER_COLORS,
  computeDeckCoverage,
  parseTmwfBuffer,
  searchTmwfEntries,
  type JitenWord,
  type TmwTier,
  type TmwfIndex,
} from './src/shared/tmwf.ts';

const PORT = 3000;
const DICT_URL = 'https://files.catbox.moe/ocveg2.gz';
const JITEN_API_BASE = 'https://api.jiten.moe/api';
const EXTENSION_DIR = path.resolve(process.cwd(), 'extension');

let cachedTmwIndex: TmwfIndex | null = null;
let loadingTmwPromise: Promise<TmwfIndex> | null = null;

interface CachedDeckData {
  deck: Record<string, unknown>;
  words: JitenWord[];
  fetchedAt: number;
}

const deckCache = new Map<number, CachedDeckData>();
const DECK_CACHE_TTL_MS = 1000 * 60 * 15;

async function getTmwIndex(): Promise<TmwfIndex> {
  if (cachedTmwIndex) return cachedTmwIndex;
  if (loadingTmwPromise) return loadingTmwPromise;

  loadingTmwPromise = (async () => {
    const res = await fetch(DICT_URL);
    if (!res.ok) {
      throw new Error(`Failed to fetch ocveg2.gz (${res.status})`);
    }
    const gzBuffer = Buffer.from(await res.arrayBuffer());
    const rawBuffer = zlib.gunzipSync(gzBuffer);
    cachedTmwIndex = parseTmwfBuffer(new Uint8Array(rawBuffer));
    return cachedTmwIndex;
  })();

  try {
    return await loadingTmwPromise;
  } finally {
    loadingTmwPromise = null;
  }
}

async function fetchJitenDeckWords(deckId: number): Promise<CachedDeckData> {
  const existing = deckCache.get(deckId);
  if (existing && Date.now() - existing.fetchedAt < DECK_CACHE_TTL_MS) {
    return existing;
  }

  const pageSize = 200;
  const firstRes = await fetch(
    `${JITEN_API_BASE}/media-deck/${deckId}/vocabulary?offset=0&limit=${pageSize}`,
  );
  if (!firstRes.ok) {
    throw new Error(`Jiten API returned ${firstRes.status} for deck ${deckId}`);
  }
  const firstJson = (await firstRes.json()) as {
    totalItems?: number;
    data?: {
      deck?: Record<string, unknown>;
      words?: JitenWord[];
    };
  };

  const totalItems = Number(firstJson.totalItems ?? 0);
  const deck = firstJson.data?.deck ?? {};
  const words: JitenWord[] = [...(firstJson.data?.words ?? [])];

  const offsets: number[] = [];
  for (let off = pageSize; off < totalItems; off += pageSize) {
    offsets.push(off);
  }

  const concurrency = 4;
  let cursor = 0;
  const pages: JitenWord[][] = new Array(offsets.length);

  async function worker() {
    while (cursor < offsets.length) {
      const idx = cursor++;
      const off = offsets[idx];
      const r = await fetch(
        `${JITEN_API_BASE}/media-deck/${deckId}/vocabulary?offset=${off}&limit=${pageSize}`,
      );
      if (!r.ok) {
        throw new Error(`Jiten API returned ${r.status} at offset ${off}`);
      }
      const j = (await r.json()) as { data?: { words?: JitenWord[] } };
      pages[idx] = j.data?.words ?? [];
    }
  }

  const workers: Promise<void>[] = [];
  for (let i = 0; i < Math.min(concurrency, offsets.length); i++) {
    workers.push(worker());
  }
  await Promise.all(workers);

  for (const page of pages) {
    if (page) words.push(...page);
  }

  const entry: CachedDeckData = {
    deck,
    words,
    fetchedAt: Date.now(),
  };
  deckCache.set(deckId, entry);
  return entry;
}

function collectExtensionFiles(dir: string, baseDir = dir): string[] {
  if (!fs.existsSync(dir)) return [];
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...collectExtensionFiles(full, baseDir));
    } else {
      files.push(path.relative(baseDir, full));
    }
  }
  return files.sort();
}

async function main() {
  const app = express();

  app.get('/api/tmw/meta', async (_req, res) => {
    try {
      const index = await getTmwIndex();
      res.json({
        metadata: index.metadata,
        entryCount: index.entryCount,
        rankCount: index.ranks.length,
        ranks: index.ranks,
        tiers: TMW_TIERS,
        tierTotals: index.tierTotals,
        tierColors: TMW_TIER_COLORS,
      });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Failed to load TMW dictionary',
      });
    }
  });

  app.get('/api/tmw/search', async (req, res) => {
    try {
      const index = await getTmwIndex();
      const q = typeof req.query.q === 'string' ? req.query.q : '';
      const rawTier = typeof req.query.tier === 'string' ? req.query.tier : 'All';
      const tier =
        rawTier === 'All' || (TMW_TIERS as readonly string[]).includes(rawTier)
          ? (rawTier as TmwTier | 'All')
          : 'All';
      const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 60));
      const entries = searchTmwfEntries(index, q, tier, limit);
      res.json({ entries, totalEntries: index.entryCount });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Search failed',
      });
    }
  });

  app.get('/api/jiten/decks', async (req, res) => {
    try {
      const params = new URLSearchParams();
      if (typeof req.query.titleFilter === 'string' && req.query.titleFilter.trim()) {
        params.set('titleFilter', req.query.titleFilter.trim());
      }
      if (typeof req.query.mediaType === 'string' && req.query.mediaType.trim()) {
        params.set('mediaType', req.query.mediaType.trim());
      }
      params.set('offset', String(Math.max(0, Number(req.query.offset) || 0)));
      params.set('limit', String(Math.min(24, Math.max(1, Number(req.query.limit) || 12))));

      const apiRes = await fetch(
        `${JITEN_API_BASE}/media-deck/get-media-decks?${params.toString()}`,
      );
      if (!apiRes.ok) {
        throw new Error(`Jiten API returned ${apiRes.status}`);
      }
      const json = await apiRes.json();
      res.json(json);
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Failed to fetch Jiten decks',
      });
    }
  });

  app.get('/api/jiten/deck/:deckId/coverage', async (req, res) => {
    const deckId = Number(req.params.deckId);
    if (!Number.isInteger(deckId) || deckId <= 0) {
      res.status(400).json({ error: 'Invalid deckId' });
      return;
    }

    const rawTier =
      typeof req.query.targetTier === 'string' ? req.query.targetTier : 'Major';
    const targetTier: TmwTier = (TMW_TIERS as readonly string[]).includes(rawTier)
      ? (rawTier as TmwTier)
      : 'Major';

    try {
      const [index, deckData] = await Promise.all([
        getTmwIndex(),
        fetchJitenDeckWords(deckId),
      ]);
      const coverage = computeDeckCoverage(index, deckId, deckData.words, targetTier);
      res.json({
        deck: deckData.deck,
        coverage,
      });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Failed to compute deck coverage',
      });
    }
  });

  app.get('/api/extension/files', (_req, res) => {
    const relFiles = collectExtensionFiles(EXTENSION_DIR);
    const files = relFiles
      .filter((rel) => !rel.endsWith('.png'))
      .map((rel) => {
        const full = path.join(EXTENSION_DIR, rel);
        const content = fs.readFileSync(full, 'utf-8');
        return {
          path: rel,
          sizeBytes: Buffer.byteLength(content, 'utf-8'),
          content,
        };
      });
    res.json({ files });
  });

  app.get('/api/extension/download.zip', async (_req, res) => {
    try {
      const zip = new JSZip();
      const relFiles = collectExtensionFiles(EXTENSION_DIR);
      for (const rel of relFiles) {
        const full = path.join(EXTENSION_DIR, rel);
        zip.file(rel, fs.readFileSync(full));
      }
      const buffer = await zip.generateAsync({
        type: 'nodebuffer',
        compression: 'DEFLATE',
        compressionOptions: { level: 9 },
      });
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader(
        'Content-Disposition',
        'attachment; filename="jiten-tmw-coverage-extension.zip"',
      );
      res.send(buffer);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to build extension archive',
      });
    }
  });

  if (process.env.NODE_ENV === 'production') {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*all', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server running on http://0.0.0.0:${PORT}`);
  });
}

main();
