import React, { useState } from 'react';
import type { CheckResult } from '../core/types';
import { formatDateTime } from '../lib/api';

interface HeartbeatBarProps {
  history: CheckResult[];
  slots?: number;
  heightClass?: string;
}

export const HeartbeatBar: React.FC<HeartbeatBarProps> = ({
  history,
  slots = 36,
  heightClass = 'h-6',
}) => {
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);

  const recent = history.slice(-slots);
  const padCount = Math.max(0, slots - recent.length);
  const bars: Array<CheckResult | null> = [
    ...Array.from({ length: padCount }, () => null),
    ...recent,
  ];

  const hoveredItem = hoveredIndex !== null ? bars[hoveredIndex] : null;

  return (
    <div className="relative" onMouseLeave={() => setHoveredIndex(null)}>
      <div
        className={`flex items-stretch gap-[2px] ${heightClass}`}
        role="img"
        aria-label={`Last ${recent.length} probe checks`}
      >
        {bars.map((item, idx) => {
          let bg = 'bg-slate-200 dark:bg-slate-800/80';
          if (item) {
            if (item.status === 'UP') bg = 'bg-emerald-500 dark:bg-emerald-500/90';
            else if (item.status === 'WARNING') bg = 'bg-amber-500 dark:bg-amber-500/90';
            else bg = 'bg-red-500 dark:bg-red-500/90';
          }

          return (
            <span
              key={item ? item.id : `empty_${idx}`}
              onMouseEnter={() => setHoveredIndex(idx)}
              className={`flex-1 min-w-[3px] rounded-[2px] transition-opacity ${bg} ${
                hoveredIndex !== null && hoveredIndex !== idx ? 'opacity-65' : 'opacity-100'
              }`}
            />
          );
        })}
      </div>

      {hoveredItem && (
        <div className="pointer-events-none absolute bottom-full right-0 mb-2 z-20 w-60 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#161E2E] p-2.5 text-xs shadow-lg">
          <div className="flex items-center justify-between gap-2 font-mono tabular-nums">
            <span
              className={`font-semibold ${
                hoveredItem.status === 'UP'
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : hoveredItem.status === 'WARNING'
                  ? 'text-amber-600 dark:text-amber-400'
                  : 'text-red-600 dark:text-red-400'
              }`}
            >
              {hoveredItem.status}
              {hoveredItem.statusCode ? ` · HTTP ${hoveredItem.statusCode}` : ''}
            </span>
            <span className="text-slate-600 dark:text-slate-300">
              {hoveredItem.responseTimeMs !== null ? `${hoveredItem.responseTimeMs.toFixed(0)}ms` : 'Timeout'}
            </span>
          </div>
          <div className="mt-1 font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
            {formatDateTime(hoveredItem.timestamp)}
          </div>
          {hoveredItem.error && (
            <div className="mt-1 text-[11px] text-red-600 dark:text-red-400 line-clamp-2">
              {hoveredItem.error}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
