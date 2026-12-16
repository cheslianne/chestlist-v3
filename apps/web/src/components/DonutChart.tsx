import React, { useState } from 'react';
import { formatPHP } from '../api';
import { CategoryName } from '@chestlist/domain/types';

export interface DonutSlice {
  category: CategoryName;
  categoryId?: string;
  icon?: string;
  amountCentavos: number;
  percentage: number;
  color: string;
}

interface DonutChartProps {
  slices: DonutSlice[];
  totalCentavos: number;
  viewMode?: 'category' | 'subcategory';
  onViewModeChange?: (mode: 'category' | 'subcategory') => void;
  breakdownCategories?: Array<{ id: string; label: string; icon: string }>;
  selectedBreakdownCategoryId?: string;
  onSelectBreakdownCategory?: (catId: string) => void;
  selectedCategoryId?: string | null;
  onSelectCategory?: (categoryId: string | null) => void;
  emptyText?: string;
}

export const DonutChart: React.FC<DonutChartProps> = ({
  slices,
  totalCentavos,
  viewMode,
  onViewModeChange,
  breakdownCategories,
  selectedBreakdownCategoryId,
  onSelectBreakdownCategory,
  selectedCategoryId = null,
  onSelectCategory,
  emptyText,
}) => {
  const [hoveredCategory, setHoveredCategory] = useState<string | null>(null);
  const [pinnedCategory, setPinnedCategory] = useState<string | null>(null);

  const size = 320;
  const strokeWidth = 38;
  const radius = (size - strokeWidth - 20) / 2;
  const center = size / 2;
  const circumference = 2 * Math.PI * radius;

  // All active slices sorted descending (legend shows all)
  const activeSlices = [...slices]
    .filter((s) => s.amountCentavos > 0)
    .sort((a, b) => b.amountCentavos - a.amountCentavos);

  // Chart SVG limits slices to top 6, grouping the rest into one 'Others' slice
  const chartSlices: Array<DonutSlice & { chartKey: string }> = (() => {
    if (activeSlices.length <= 6) {
      return activeSlices.map((s) => ({ ...s, chartKey: s.category }));
    }
    const topFive = activeSlices.slice(0, 5).map((s) => ({ ...s, chartKey: s.category }));
    const rest = activeSlices.slice(5);
    const restAmount = rest.reduce((sum, s) => sum + s.amountCentavos, 0);
    const restPercentage =
      totalCentavos > 0
        ? Math.max(1, Math.round((restAmount / totalCentavos) * 100))
        : rest.reduce((sum, s) => sum + s.percentage, 0);
    return [
      ...topFive,
      {
        chartKey: '__chart_grouped_others__',
        category: 'Others',
        icon: '📦',
        amountCentavos: restAmount,
        percentage: restPercentage,
        color: '#D3D3D8',
      },
    ];
  })();

  const isControlledCategoryMode = Boolean(onSelectCategory) && viewMode !== 'subcategory';

  const controlledSelectedSlice =
    isControlledCategoryMode && selectedCategoryId
      ? activeSlices.find((s) => s.categoryId === selectedCategoryId) || null
      : null;

  const activeCategoryKey =
    hoveredCategory ??
    (isControlledCategoryMode ? controlledSelectedSlice?.category ?? null : pinnedCategory);

  const focusedSlice =
    chartSlices.find((s) => s.chartKey === activeCategoryKey) ||
    activeSlices.find((s) => s.category === activeCategoryKey) ||
    null;

  const handleSliceToggle = (slice: DonutSlice, chartKey?: string) => {
    const key = chartKey ?? slice.category;
    if (isControlledCategoryMode && onSelectCategory) {
      if (slice.categoryId) {
        const nextId = selectedCategoryId === slice.categoryId ? null : slice.categoryId;
        onSelectCategory(nextId);
      } else {
        onSelectCategory(null);
      }
      return;
    }
    setPinnedCategory((prev) => (prev === key ? null : key));
  };

  // Slices draw clockwise starting from top (-90 deg)
  let accumulatedPercent = 0;

  return (
    <div className="flex flex-col items-center w-full">
      <div className="relative w-full max-w-[260px] sm:max-w-[296px] aspect-square flex items-center justify-center">
        <svg
          viewBox={`0 0 ${size} ${size}`}
          className="w-full h-full overflow-visible"
          role="img"
          aria-label={
            activeSlices.length > 0
              ? `Spending breakdown totaling ${formatPHP(totalCentavos)} across ${activeSlices.length} ${
                  viewMode === 'subcategory' ? 'subcategories' : 'categories'
                }`
              : 'Empty spending chart'
          }
        >
          <g className="transform -rotate-90 origin-center">
            {/* Base empty ring */}
            <circle
              cx={center}
              cy={center}
              r={radius}
              fill="transparent"
              stroke="var(--color-border)"
              strokeWidth={strokeWidth}
              className="opacity-40"
            />

            {/* Slices drawn clockwise */}
            {chartSlices.length > 0 ? (
              chartSlices.map((slice) => {
                const exactFraction =
                  totalCentavos > 0
                    ? (slice.amountCentavos / totalCentavos) * 100
                    : slice.percentage;
                const strokeDasharray = `${(exactFraction / 100) * circumference} ${circumference}`;
                const strokeDashoffset = -((accumulatedPercent / 100) * circumference);

                const isHighlighted =
                  activeCategoryKey === slice.chartKey ||
                  activeCategoryKey === slice.category ||
                  (Boolean(selectedCategoryId) &&
                    viewMode !== 'subcategory' &&
                    slice.categoryId === selectedCategoryId);
                const isDimmed = Boolean(activeCategoryKey) && !isHighlighted;

                accumulatedPercent += exactFraction;

                return (
                  <circle
                    key={slice.chartKey}
                    cx={center}
                    cy={center}
                    r={radius}
                    fill="transparent"
                    stroke={slice.color}
                    strokeWidth={isHighlighted ? strokeWidth + 5 : strokeWidth}
                    strokeDasharray={strokeDasharray}
                    strokeDashoffset={strokeDashoffset}
                    opacity={isDimmed ? 0.42 : 1}
                    className="transition-[stroke-width,opacity] duration-200 cursor-pointer"
                    style={{ strokeLinecap: 'butt' }}
                    onMouseEnter={() => setHoveredCategory(slice.chartKey)}
                    onMouseLeave={() => setHoveredCategory(null)}
                    onClick={() => handleSliceToggle(slice, slice.chartKey)}
                  />
                );
              })
            ) : (
              <circle
                cx={center}
                cy={center}
                r={radius}
                fill="transparent"
                stroke="var(--color-border)"
                strokeWidth={strokeWidth}
              />
            )}
          </g>

          {/* Numeric % labels directly on sufficiently wide slices */}
          {(() => {
            let labelAccPercent = 0;
            return chartSlices.map((slice) => {
              const exactFraction =
                totalCentavos > 0
                  ? (slice.amountCentavos / totalCentavos) * 100
                  : slice.percentage;
              const midPercent = labelAccPercent + exactFraction / 2;
              labelAccPercent += exactFraction;
              if (slice.percentage < 8) return null;

              // Convert clockwise-from-top percentage to radians
              const angleRad = ((midPercent / 100) * 360 - 90) * (Math.PI / 180);
              const x = center + radius * Math.cos(angleRad);
              const y = center + radius * Math.sin(angleRad);

              return (
                <text
                  key={`${slice.chartKey}-label`}
                  x={x}
                  y={y}
                  textAnchor="middle"
                  dominantBaseline="central"
                  fill="#2B1C20"
                  fontSize="11"
                  fontWeight="700"
                  className="pointer-events-none select-none tabular-numbers"
                >
                  {slice.percentage}%
                </text>
              );
            });
          })()}
        </svg>

        {/* Center Total Content */}
        <div
          className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none text-center px-10 sm:px-12"
          aria-live="polite"
        >
          <span className="text-xs text-[var(--color-muted)] font-semibold truncate max-w-full">
            {focusedSlice
              ? `${focusedSlice.icon ? `${focusedSlice.icon} ` : ''}${focusedSlice.category}`
              : 'Total spent'}
          </span>
          <span className="text-xl sm:text-2xl font-extrabold tracking-tight text-[var(--color-text)] tabular-numbers mt-0.5">
            {focusedSlice ? formatPHP(focusedSlice.amountCentavos) : formatPHP(totalCentavos)}
          </span>
          <span className="text-[12px] sm:text-xs text-[var(--color-muted)] mt-0.5">
            {focusedSlice
              ? `${focusedSlice.percentage}% of total`
              : viewMode === 'subcategory'
              ? `${activeSlices.length} ${activeSlices.length === 1 ? 'subcategory' : 'subcategories'}`
              : `${activeSlices.length} active ${activeSlices.length === 1 ? 'category' : 'categories'}`}
          </span>
        </div>
      </div>

      {/* Optional By category / By subcategory toggle above legend */}
      {onViewModeChange && viewMode && (
        <div className="w-full mt-3 mb-2 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div
              role="group"
              aria-label="Chart breakdown mode"
              className="inline-flex rounded-[10px] bg-[var(--color-surface)] p-0.5 border border-[var(--color-border)]"
            >
              <button
                type="button"
                aria-pressed={viewMode === 'category'}
                onClick={() => {
                  setPinnedCategory(null);
                  onViewModeChange('category');
                }}
                className={`px-3 py-1.5 min-h-[34px] text-xs font-semibold rounded-[8px] transition-colors cursor-pointer ${
                  viewMode === 'category'
                    ? 'bg-white text-[var(--c-primary-ink)] shadow-xs'
                    : 'text-[var(--color-muted)] hover:text-[var(--color-text)]'
                }`}
              >
                By category
              </button>
              <button
                type="button"
                aria-pressed={viewMode === 'subcategory'}
                onClick={() => {
                  setPinnedCategory(null);
                  onViewModeChange('subcategory');
                }}
                className={`px-3 py-1.5 min-h-[34px] text-xs font-semibold rounded-[8px] transition-colors cursor-pointer ${
                  viewMode === 'subcategory'
                    ? 'bg-white text-[var(--c-primary-ink)] shadow-xs'
                    : 'text-[var(--color-muted)] hover:text-[var(--color-text)]'
                }`}
              >
                By subcategory
              </button>
            </div>

            {viewMode === 'subcategory' &&
              breakdownCategories &&
              breakdownCategories.length > 0 &&
              onSelectBreakdownCategory && (
                <select
                  value={selectedBreakdownCategoryId || breakdownCategories[0].id}
                  onChange={(e) => {
                    setPinnedCategory(null);
                    onSelectBreakdownCategory(e.target.value);
                  }}
                  aria-label="Select primary category for subcategory breakdown"
                  className="chest-input py-1.5 px-2.5 min-h-[36px] text-xs font-semibold max-w-[175px]"
                >
                  {breakdownCategories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.icon} {c.label}
                    </option>
                  ))}
                </select>
              )}
          </div>
        </div>
      )}

      {/* Legend with percentages and amounts (shows all categories/subcategories) */}
      {activeSlices.length === 0 ? (
        <p className="text-xs text-[var(--color-muted)] mt-3 text-center">
          {emptyText || 'No expenses recorded yet.'}
        </p>
      ) : (
        <>
          <div className="w-full mt-3 grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-xs">
            {activeSlices.map((slice) => {
              const isSelected = isControlledCategoryMode
                ? Boolean(selectedCategoryId) && slice.categoryId === selectedCategoryId
                : pinnedCategory === slice.category;
              const isHovered = hoveredCategory === slice.category;

              return (
                <button
                  key={slice.category}
                  type="button"
                  aria-pressed={isSelected}
                  onMouseEnter={() => setHoveredCategory(slice.category)}
                  onMouseLeave={() => setHoveredCategory(null)}
                  onFocus={() => setHoveredCategory(slice.category)}
                  onBlur={() => setHoveredCategory(null)}
                  onClick={() => handleSliceToggle(slice)}
                  className={`w-full text-left flex items-center justify-between gap-2 px-2.5 py-2 min-h-[40px] rounded-[12px] border transition-colors cursor-pointer ${
                    isSelected
                      ? 'bg-[var(--color-container)]/65 border-[var(--color-primary)]/50'
                      : isHovered
                      ? 'bg-[var(--color-container)]/35 border-[var(--color-border)]'
                      : 'bg-transparent border-transparent hover:bg-black/[0.025]'
                  }`}
                >
                  <span className="flex items-center gap-1.5 min-w-0">
                    <span
                      className="w-2.5 h-2.5 rounded-full shrink-0 shadow-xs border border-black/15"
                      style={{ backgroundColor: slice.color }}
                      aria-hidden="true"
                    />
                    {slice.icon && (
                      <span className="shrink-0" aria-hidden="true">
                        {slice.icon}
                      </span>
                    )}
                    <span className="truncate text-[var(--color-text)] font-medium">
                      {slice.category}
                    </span>
                  </span>
                  <span className="flex items-center gap-1.5 shrink-0 pl-1">
                    <span className="font-semibold text-[var(--color-text)] tabular-numbers">
                      {slice.percentage}%
                    </span>
                    <span className="text-[var(--color-muted)] tabular-numbers text-[12px]">
                      {formatPHP(slice.amountCentavos)}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
          {onSelectCategory && viewMode !== 'subcategory' && (
            <p className="w-full text-[12px] text-[var(--color-muted)] mt-2.5 text-center">
              {selectedCategoryId
                ? 'Tap the selected category again to show all expenses.'
                : 'Tap any category to filter recent expenses.'}
            </p>
          )}
        </>
      )}
    </div>
  );
};
