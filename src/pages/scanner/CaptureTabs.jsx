import React from 'react';
import { Upload, Camera, Barcode, FileText, Sparkles } from 'lucide-react';

const TABS = [
  { id: 'upload', label: 'Upload Photos', icon: Upload },
  { id: 'camera', label: 'Live Camera', icon: Camera },
  { id: 'barcode', label: 'Barcode', icon: Barcode },
  { id: 'manual', label: 'Manual Paste', icon: FileText },
  { id: 'demo', label: 'Demo Library', icon: Sparkles },
];

export default function CaptureTabs({ activeTab, onSelectTab }) {
  return (
    <div
      role="tablist"
      aria-label="Scan input methods"
      className="flex flex-wrap gap-2"
    >
      {TABS.map((t) => {
        const Icon = t.icon;
        const active = activeTab === t.id;
        return (
          <button
            key={t.id}
            role="tab"
            type="button"
            aria-selected={active}
            onClick={() => onSelectTab(t.id)}
            className={`px-4 py-2 rounded-xl text-xs font-semibold flex items-center gap-2 transition cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-limebolt-400 ${
              active
                ? 'bg-limebolt-400 text-zinc-950 shadow-glow'
                : 'gs-glass text-zinc-700 dark:text-zinc-300 hover:bg-black/5 dark:hover:bg-white/10'
            }`}
          >
            <Icon className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{t.label}</span>
          </button>
        );
      })}
    </div>
  );
}
