/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import { Download } from 'lucide-react';
import { CoverageWorkspace } from './components/CoverageWorkspace';
import { DictionaryExplorer } from './components/DictionaryExplorer';
import { ExtensionWorkbench } from './components/ExtensionWorkbench';

type WorkspaceTab = 'coverage' | 'extension' | 'dictionary';

export default function App() {
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('coverage');

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col">
      {/* Three-Zone Top Bar Contract */}
      <header className="bg-white border-b border-slate-200">
        <div className="max-w-7xl mx-auto px-6 py-4 flex items-center justify-between gap-8">
          <a
            href="/"
            onClick={(e) => {
              e.preventDefault();
              setActiveTab('coverage');
            }}
            className="text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
          >
            Jiten TMW Coverage
          </a>

          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600">
            <button
              type="button"
              onClick={() => setActiveTab('coverage')}
              className={`py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeTab === 'coverage'
                  ? 'border-blue-600 text-slate-900'
                  : 'border-transparent hover:text-slate-900'
              }`}
            >
              Live Coverage
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('extension')}
              className={`py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeTab === 'extension'
                  ? 'border-blue-600 text-slate-900'
                  : 'border-transparent hover:text-slate-900'
              }`}
            >
              Extension Files
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('dictionary')}
              className={`py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeTab === 'dictionary'
                  ? 'border-blue-600 text-slate-900'
                  : 'border-transparent hover:text-slate-900'
              }`}
            >
              TMW Dictionary
            </button>
          </nav>

          <div className="flex items-center shrink-0">
            <a
              href="/api/extension/download.zip"
              download="jiten-tmw-coverage-extension.zip"
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-blue-600 rounded-md hover:bg-blue-700 transition-colors whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Download Extension (.zip)</span>
            </a>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-6 py-8">
        <div className="mb-8 flex flex-col md:flex-row md:items-end justify-between gap-4">
          <div className="max-w-2xl">
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 text-balance">
              TMW v2 Vocabulary Coverage for Jiten Media Pages
            </h1>
            <p className="text-sm text-slate-600 mt-2 leading-relaxed">
              Calculates weighted and unique word coverage against the 243,795-entry{' '}
              <span className="font-mono text-xs text-slate-800">ocveg2.gz</span>{' '}
              frequency dictionary directly inside jiten.moe media catalog cards and detail views.
            </p>
          </div>

          {/* Mobile Tab Switcher */}
          <div className="flex md:hidden items-center gap-1 p-1 bg-slate-200/70 rounded-md self-start">
            <button
              type="button"
              onClick={() => setActiveTab('coverage')}
              className={`px-3 py-1.5 text-xs font-medium rounded whitespace-nowrap shrink-0 cursor-pointer ${
                activeTab === 'coverage'
                  ? 'bg-white text-slate-900'
                  : 'text-slate-600'
              }`}
            >
              Coverage
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('extension')}
              className={`px-3 py-1.5 text-xs font-medium rounded whitespace-nowrap shrink-0 cursor-pointer ${
                activeTab === 'extension'
                  ? 'bg-white text-slate-900'
                  : 'text-slate-600'
              }`}
            >
              Extension
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('dictionary')}
              className={`px-3 py-1.5 text-xs font-medium rounded whitespace-nowrap shrink-0 cursor-pointer ${
                activeTab === 'dictionary'
                  ? 'bg-white text-slate-900'
                  : 'text-slate-600'
              }`}
            >
              Dictionary
            </button>
          </div>
        </div>

        {activeTab === 'coverage' && <CoverageWorkspace />}
        {activeTab === 'extension' && <ExtensionWorkbench />}
        {activeTab === 'dictionary' && <DictionaryExplorer />}
      </main>
    </div>
  );
}
