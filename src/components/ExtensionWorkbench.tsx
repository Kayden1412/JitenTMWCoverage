import React, { useEffect, useState } from 'react';
import { Check, Copy, Download, FileCode2 } from 'lucide-react';
import type { ExtensionFileItem } from '../types';

export function ExtensionWorkbench() {
  const [files, setFiles] = useState<ExtensionFileItem[]>([]);
  const [selectedPath, setSelectedPath] = useState<string>('manifest.json');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let active = true;
    async function loadFiles() {
      setLoading(true);
      try {
        const res = await fetch('/api/extension/files');
        if (!res.ok) throw new Error(`Failed to load extension files (${res.status})`);
        const json = (await res.json()) as { files: ExtensionFileItem[] };
        if (!active) return;
        setFiles(json.files);
        if (json.files.length > 0 && !json.files.some((f) => f.path === selectedPath)) {
          setSelectedPath(json.files[0].path);
        }
      } catch (err) {
        if (active) {
          setError(err instanceof Error ? err.message : 'Failed to load files');
        }
      } finally {
        if (active) setLoading(false);
      }
    }
    loadFiles();
    return () => {
      active = false;
    };
  }, []);

  const currentFile = files.find((f) => f.path === selectedPath) ?? files[0] ?? null;

  async function handleCopy() {
    if (!currentFile) return;
    await navigator.clipboard.writeText(currentFile.content);
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  }

  return (
    <div className="space-y-8">
      {/* Installation Steps */}
      <div className="bg-white border border-slate-200 rounded-lg p-6">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-6 border-b border-slate-200">
          <div>
            <h2 className="text-lg font-bold text-slate-900">
              Install the Manifest V3 Browser Extension
            </h2>
            <p className="text-sm text-slate-600 mt-1">
              Runs directly on jiten.moe media catalog and detail pages with IndexedDB caching for the TMW v2 dictionary.
            </p>
          </div>
          <a
            href="/api/extension/download.zip"
            download="jiten-tmw-coverage-extension.zip"
            className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold bg-blue-600 text-white rounded-md hover:bg-blue-700 transition-colors whitespace-nowrap shrink-0"
          >
            <Download className="w-4 h-4" />
            <span>Download Extension (.zip)</span>
          </a>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-8 pt-6">
          <div>
            <div className="text-xs font-semibold text-blue-600 mb-1">
              01. Download and extract
            </div>
            <h3 className="text-sm font-semibold text-slate-900">
              Unpack the extension folder
            </h3>
            <p className="text-xs text-slate-600 mt-1.5 leading-relaxed">
              Download the archive and extract it into a permanent folder on your computer containing manifest.json, background.js, content.js, and popup.html.
            </p>
          </div>

          <div>
            <div className="text-xs font-semibold text-blue-600 mb-1">
              02. Load in your browser
            </div>
            <h3 className="text-sm font-semibold text-slate-900">
              Chrome, Edge, Brave, or Firefox
            </h3>
            <p className="text-xs text-slate-600 mt-1.5 leading-relaxed">
              Open <span className="font-mono text-slate-800">chrome://extensions</span>, enable Developer Mode, click Load unpacked, and select the extracted folder (or use <span className="font-mono text-slate-800">about:debugging</span> in Firefox).
            </p>
          </div>

          <div>
            <div className="text-xs font-semibold text-blue-600 mb-1">
              03. Browse jiten.moe/decks/media
            </div>
            <h3 className="text-sm font-semibold text-slate-900">
              Automatic coverage overlay
            </h3>
            <p className="text-xs text-slate-600 mt-1.5 leading-relaxed">
              Open any Jiten media list or detail page. The extension downloads the TMW v2 dictionary once, caches all 243,795 entries locally, and renders coverage bars inline.
            </p>
          </div>
        </div>
      </div>

      {/* Extension Source Inspector */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="grid grid-cols-1 lg:grid-cols-12">
          <aside className="lg:col-span-3 border-b lg:border-b-0 lg:border-r border-slate-200 p-4 bg-slate-50/60">
            <div className="text-xs font-semibold text-slate-500 px-2 pb-2">
              Extension Source Files
            </div>
            {loading ? (
              <div className="space-y-2 p-2">
                {Array.from({ length: 6 }).map((_, i) => (
                  <div key={i} className="h-7 bg-slate-200 rounded animate-pulse" />
                ))}
              </div>
            ) : error ? (
              <div className="p-2 text-xs text-red-600">{error}</div>
            ) : (
              <div className="space-y-0.5">
                {files.map((file) => {
                  const active = file.path === currentFile?.path;
                  return (
                    <button
                      key={file.path}
                      type="button"
                      onClick={() => setSelectedPath(file.path)}
                      className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded text-left text-xs transition-colors cursor-pointer ${
                        active
                          ? 'bg-white text-blue-700 font-semibold border border-slate-200'
                          : 'text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      <span className="flex items-center gap-2 min-w-0">
                        <FileCode2 className="w-3.5 h-3.5 shrink-0 opacity-70" />
                        <span className="truncate font-mono">{file.path}</span>
                      </span>
                      <span className="text-[11px] font-mono tabular-nums text-slate-400 shrink-0">
                        {(file.sizeBytes / 1024).toFixed(1)}k
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </aside>

          <div className="lg:col-span-9 min-w-0 flex flex-col">
            <div className="flex items-center justify-between gap-4 px-5 py-3 border-b border-slate-200">
              <span className="font-mono text-xs font-semibold text-slate-800 truncate">
                {currentFile?.path ?? 'Loading...'}
              </span>
              <button
                type="button"
                onClick={handleCopy}
                disabled={!currentFile}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 border border-slate-200 rounded hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
              >
                {copied ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-green-600" />
                    <span>Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    <span>Copy file</span>
                  </>
                )}
              </button>
            </div>

            <pre className="p-5 text-xs font-mono text-slate-800 overflow-x-auto max-h-[540px] leading-relaxed bg-white">
              <code>{currentFile?.content ?? ''}</code>
            </pre>
          </div>
        </div>
      </div>
    </div>
  );
}
