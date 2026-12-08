import React, { useMemo, useState } from 'react';
import { BarChart3, TrendingUp } from 'lucide-react';
import { DailyCashFlowPoint } from '../lib/analytics';
import { formatTZS, formatUSD } from '../lib/currency';
import { DisplayCurrencyMode } from '../types/finance';

interface CashFlowChartProps {
  series: DailyCashFlowPoint[];
  displayMode: DisplayCurrencyMode;
}

type ChartViewMode = 'bars' | 'lines';

interface EnrichedCashFlowPoint extends DailyCashFlowPoint {
  cumulativeInflowUSD: number;
  cumulativeInflowTZS: number;
  cumulativeOutflowUSD: number;
  cumulativeOutflowTZS: number;
}

export const CashFlowChart: React.FC<CashFlowChartProps> = ({ series, displayMode }) => {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const [chartMode, setChartMode] = useState<ChartViewMode>('bars');
  const useTzsScale = displayMode === 'TZS';

  const enrichedSeries: EnrichedCashFlowPoint[] = useMemo(() => {
    let cumInU = 0;
    let cumInT = 0;
    let cumOutU = 0;
    let cumOutT = 0;
    return series.map((p) => {
      cumInU = Math.round((cumInU + p.inflowUSD) * 100) / 100;
      cumInT = Math.round(cumInT + p.inflowTZS);
      cumOutU = Math.round((cumOutU + p.outflowUSD) * 100) / 100;
      cumOutT = Math.round(cumOutT + p.outflowTZS);
      return {
        ...p,
        cumulativeInflowUSD: cumInU,
        cumulativeInflowTZS: cumInT,
        cumulativeOutflowUSD: cumOutU,
        cumulativeOutflowTZS: cumOutT,
      };
    });
  }, [series]);

  const width = 820;
  const height = 240;
  const padLeft = 58;
  const padRight = 18;
  const padTop = 16;
  const padBottom = 30;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const slotW = enrichedSeries.length > 0 ? plotW / enrichedSeries.length : plotW;
  const barW = Math.max(4, Math.min(11, slotW * 0.34));

  // Bars mode scales
  const maxMagnitude = Math.max(
    10,
    ...enrichedSeries.map((p) =>
      useTzsScale ? Math.max(p.inflowTZS, p.outflowTZS) : Math.max(p.inflowUSD, p.outflowUSD)
    )
  );

  const cumValues = enrichedSeries.map((p) =>
    useTzsScale ? p.cumulativeNetTZS : p.cumulativeNetUSD
  );
  const minCum = Math.min(0, ...cumValues);
  const maxCum = Math.max(10, ...cumValues);
  const cumRange = maxCum - minCum || 1;

  const cumLinePoints = enrichedSeries
    .map((p, idx) => {
      const val = useTzsScale ? p.cumulativeNetTZS : p.cumulativeNetUSD;
      const x = padLeft + idx * slotW + slotW / 2;
      const y = padTop + plotH - ((val - minCum) / cumRange) * plotH;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');

  // Lines Growth mode unified cumulative scale
  const growthMin = Math.min(0, ...cumValues);
  const growthMax = Math.max(
    10,
    ...enrichedSeries.map((p) =>
      useTzsScale
        ? Math.max(p.cumulativeInflowTZS, p.cumulativeOutflowTZS, p.cumulativeNetTZS)
        : Math.max(p.cumulativeInflowUSD, p.cumulativeOutflowUSD, p.cumulativeNetUSD)
    )
  );
  const growthRange = growthMax - growthMin || 1;

  const getPointX = (idx: number) =>
    enrichedSeries.length <= 1
      ? padLeft + plotW / 2
      : padLeft + idx * slotW + slotW / 2;

  const getGrowthY = (val: number) =>
    padTop + plotH - ((val - growthMin) / growthRange) * plotH;

  const zeroBaselineY = getGrowthY(0);

  const growthCoords = useMemo(() => {
    return enrichedSeries.map((p, idx) => {
      const x = getPointX(idx);
      const inVal = useTzsScale ? p.cumulativeInflowTZS : p.cumulativeInflowUSD;
      const outVal = useTzsScale ? p.cumulativeOutflowTZS : p.cumulativeOutflowUSD;
      const netVal = useTzsScale ? p.cumulativeNetTZS : p.cumulativeNetUSD;
      return {
        x,
        inY: getGrowthY(inVal),
        outY: getGrowthY(outVal),
        netY: getGrowthY(netVal),
      };
    });
  }, [enrichedSeries, useTzsScale, growthMin, growthRange]);

  const toPolylinePoints = (pick: (c: (typeof growthCoords)[number]) => number) =>
    growthCoords.map((c) => `${c.x.toFixed(1)},${pick(c).toFixed(1)}`).join(' ');

  const toAreaPolygon = (pick: (c: (typeof growthCoords)[number]) => number) => {
    if (growthCoords.length === 0) return '';
    const firstX = growthCoords[0].x.toFixed(1);
    const lastX = growthCoords[growthCoords.length - 1].x.toFixed(1);
    const baseY = zeroBaselineY.toFixed(1);
    const linePts = growthCoords
      .map((c) => `${c.x.toFixed(1)},${pick(c).toFixed(1)}`)
      .join(' ');
    return `${firstX},${baseY} ${linePts} ${lastX},${baseY}`;
  };

  const hovered = hoveredIdx !== null ? enrichedSeries[hoveredIdx] : null;
  const hoveredCoord = hoveredIdx !== null ? growthCoords[hoveredIdx] : null;

  const formatAxisTick = (val: number) => {
    const abs = Math.abs(val);
    const sign = val < 0 ? '-' : '';
    if (useTzsScale) {
      if (abs >= 1_000_000) return `${sign}${(abs / 1_000_000).toFixed(1)}M`;
      if (abs >= 1_000) return `${sign}${Math.round(abs / 1_000)}K`;
      return `${sign}${Math.round(abs)}`;
    }
    if (abs >= 1_000) return `${sign}$${(abs / 1_000).toFixed(1)}k`;
    return `${sign}$${Math.round(abs)}`;
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-4 text-xs text-slate-600 dark:text-slate-400">
          {chartMode === 'bars' ? (
            <>
              <span className="inline-flex items-center gap-2">
                <span className="w-2.5 h-2.5 rounded-xs bg-emerald-600 inline-block" />
                Daily Inflows (Money Gained)
              </span>
              <span className="inline-flex items-center gap-2">
                <span className="w-2.5 h-2.5 rounded-xs bg-rose-500 inline-block" />
                Daily Outflows (Spend, Debt, Uses, Giving)
              </span>
              <span className="inline-flex items-center gap-2">
                <span className="w-4 h-0.5 bg-slate-900 dark:bg-slate-100 inline-block" />
                Cumulative Net Trend
              </span>
            </>
          ) : (
            <>
              <span className="inline-flex items-center gap-2">
                <span className="w-4 h-0.5 bg-emerald-600 inline-block" />
                Cumulative Inflows Growth
              </span>
              <span className="inline-flex items-center gap-2">
                <span className="w-4 h-0.5 bg-rose-500 inline-block" />
                Cumulative Outflows Growth
              </span>
              <span className="inline-flex items-center gap-2">
                <span className="w-4 h-0.5 bg-slate-900 dark:bg-slate-100 inline-block" />
                Net Growth Trajectory
              </span>
            </>
          )}
        </div>

        <div className="flex items-center p-0.5 bg-slate-100 dark:bg-slate-800 rounded-lg shrink-0">
          <button
            type="button"
            onClick={() => setChartMode('bars')}
            aria-pressed={chartMode === 'bars'}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              chartMode === 'bars'
                ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100 shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
            }`}
          >
            <BarChart3 className="w-3.5 h-3.5" />
            Bars
          </button>
          <button
            type="button"
            onClick={() => setChartMode('lines')}
            aria-pressed={chartMode === 'lines'}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              chartMode === 'lines'
                ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100 shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
            }`}
          >
            <TrendingUp className="w-3.5 h-3.5" />
            Lines Growth
          </button>
        </div>
      </div>

      <div className="text-xs font-mono tabular-nums text-slate-700 dark:text-slate-300 min-h-[20px]">
        {hovered ? (
          chartMode === 'bars' ? (
            <span>
              Day {hovered.dayNumber} ({hovered.date}) · In:{' '}
              {useTzsScale ? formatTZS(hovered.inflowTZS) : formatUSD(hovered.inflowUSD)} · Out:{' '}
              {useTzsScale ? formatTZS(hovered.outflowTZS) : formatUSD(hovered.outflowUSD)} · Cum:{' '}
              {useTzsScale
                ? formatTZS(hovered.cumulativeNetTZS)
                : formatUSD(hovered.cumulativeNetUSD)}
            </span>
          ) : (
            <span>
              Day {hovered.dayNumber} ({hovered.date}) · Cum In:{' '}
              {useTzsScale
                ? formatTZS(hovered.cumulativeInflowTZS)
                : formatUSD(hovered.cumulativeInflowUSD)}{' '}
              · Cum Out:{' '}
              {useTzsScale
                ? formatTZS(hovered.cumulativeOutflowTZS)
                : formatUSD(hovered.cumulativeOutflowUSD)}{' '}
              · Net Growth:{' '}
              {useTzsScale
                ? formatTZS(hovered.cumulativeNetTZS)
                : formatUSD(hovered.cumulativeNetUSD)}
            </span>
          )
        ) : (
          <span className="text-slate-400 dark:text-slate-500">
            {chartMode === 'bars'
              ? 'Hover any day bar to inspect daily cash flow'
              : 'Hover any day along the curve to inspect cumulative cash flow growth'}
          </span>
        )}
      </div>

      <div className="w-full overflow-x-auto">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="w-full h-auto min-w-[620px] select-none"
          role="img"
          aria-label={
            chartMode === 'bars'
              ? 'Daily cash flow bar chart showing inflows, outflows, and cumulative net trend'
              : 'Cumulative cash flow lines growth chart showing inflows growth, outflows growth, and net growth trajectory'
          }
        >
          <defs>
            <linearGradient id="cashflowGrowthInGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#059669" stopOpacity="0.22" />
              <stop offset="100%" stopColor="#059669" stopOpacity="0.01" />
            </linearGradient>
            <linearGradient id="cashflowGrowthOutGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#E11D48" stopOpacity="0.16" />
              <stop offset="100%" stopColor="#E11D48" stopOpacity="0.01" />
            </linearGradient>
          </defs>

          {/* Horizontal grid lines */}
          {[0, 0.25, 0.5, 0.75, 1].map((ratio) => {
            const y = padTop + plotH * (1 - ratio);
            const tickVal =
              chartMode === 'bars'
                ? maxMagnitude * ratio
                : growthMin + growthRange * ratio;
            return (
              <g key={ratio}>
                <line
                  x1={padLeft}
                  y1={y}
                  x2={width - padRight}
                  y2={y}
                  className="stroke-slate-200 dark:stroke-slate-800"
                  strokeWidth="1"
                  strokeDasharray={ratio === 0 ? undefined : '3 3'}
                />
                <text
                  x={padLeft - 8}
                  y={y + 3.5}
                  textAnchor="end"
                  className="fill-slate-400 dark:fill-slate-500 text-[10px] font-mono"
                >
                  {formatAxisTick(tickVal)}
                </text>
              </g>
            );
          })}

          {chartMode === 'bars' ? (
            <>
              {/* Bars per day */}
              {enrichedSeries.map((p, idx) => {
                const inVal = useTzsScale ? p.inflowTZS : p.inflowUSD;
                const outVal = useTzsScale ? p.outflowTZS : p.outflowUSD;
                const inH = (inVal / maxMagnitude) * plotH;
                const outH = (outVal / maxMagnitude) * plotH;
                const centerX = padLeft + idx * slotW + slotW / 2;
                const isHovered = hoveredIdx === idx;

                return (
                  <g
                    key={p.date}
                    onMouseEnter={() => setHoveredIdx(idx)}
                    onMouseLeave={() => setHoveredIdx(null)}
                    className="cursor-pointer"
                  >
                    <rect
                      x={padLeft + idx * slotW}
                      y={padTop}
                      width={slotW}
                      height={plotH}
                      className={
                        isHovered ? 'fill-slate-100 dark:fill-slate-800/80' : 'fill-transparent'
                      }
                    />
                    {inVal > 0 && (
                      <rect
                        x={centerX - barW - 1}
                        y={padTop + plotH - inH}
                        width={barW}
                        height={Math.max(2, inH)}
                        rx="1.5"
                        fill="#059669"
                        opacity={isHovered ? 1 : 0.88}
                      />
                    )}
                    {outVal > 0 && (
                      <rect
                        x={centerX + 1}
                        y={padTop + plotH - outH}
                        width={barW}
                        height={Math.max(2, outH)}
                        rx="1.5"
                        fill="#E11D48"
                        opacity={isHovered ? 1 : 0.82}
                      />
                    )}
                    {(p.dayNumber === 1 ||
                      p.dayNumber % 5 === 0 ||
                      p.dayNumber === enrichedSeries.length) && (
                      <text
                        x={centerX}
                        y={height - 8}
                        textAnchor="middle"
                        className="fill-slate-500 dark:fill-slate-400 text-[10px] font-mono"
                      >
                        {p.dayNumber}
                      </text>
                    )}
                  </g>
                );
              })}

              {/* Cumulative Net Trend Line */}
              {enrichedSeries.length > 1 && (
                <polyline
                  fill="none"
                  className="stroke-slate-900 dark:stroke-slate-100 pointer-events-none"
                  strokeWidth="2"
                  strokeLinejoin="round"
                  strokeLinecap="round"
                  points={cumLinePoints}
                />
              )}
            </>
          ) : (
            <>
              {/* Zero line if negative net territory exists */}
              {growthMin < 0 && (
                <line
                  x1={padLeft}
                  y1={zeroBaselineY}
                  x2={width - padRight}
                  y2={zeroBaselineY}
                  className="stroke-slate-300 dark:stroke-slate-700"
                  strokeWidth="1"
                />
              )}

              {/* Area Fills + Growth Lines */}
              {growthCoords.length > 1 && (
                <>
                  <polygon
                    points={toAreaPolygon((c) => c.inY)}
                    fill="url(#cashflowGrowthInGrad)"
                    className="pointer-events-none"
                  />
                  <polygon
                    points={toAreaPolygon((c) => c.outY)}
                    fill="url(#cashflowGrowthOutGrad)"
                    className="pointer-events-none"
                  />
                  <polyline
                    fill="none"
                    stroke="#059669"
                    strokeWidth="2.25"
                    strokeLinejoin="round"
                    strokeLinecap="round"
                    points={toPolylinePoints((c) => c.inY)}
                    className="pointer-events-none"
                  />
                  <polyline
                    fill="none"
                    stroke="#E11D48"
                    strokeWidth="2"
                    strokeLinejoin="round"
                    strokeLinecap="round"
                    points={toPolylinePoints((c) => c.outY)}
                    className="pointer-events-none"
                  />
                  <polyline
                    fill="none"
                    className="stroke-slate-900 dark:stroke-slate-100 pointer-events-none"
                    strokeWidth="2.25"
                    strokeDasharray="5 3"
                    strokeLinejoin="round"
                    strokeLinecap="round"
                    points={toPolylinePoints((c) => c.netY)}
                  />
                </>
              )}

              {/* Hover Crosshair & Active Day Dots */}
              {hoveredCoord && (
                <g className="pointer-events-none">
                  <line
                    x1={hoveredCoord.x}
                    y1={padTop}
                    x2={hoveredCoord.x}
                    y2={padTop + plotH}
                    className="stroke-slate-300 dark:stroke-slate-700"
                    strokeWidth="1"
                    strokeDasharray="3 3"
                  />
                  <circle
                    cx={hoveredCoord.x}
                    cy={hoveredCoord.inY}
                    r="4"
                    fill="#059669"
                    className="stroke-white dark:stroke-slate-900"
                    strokeWidth="1.5"
                  />
                  <circle
                    cx={hoveredCoord.x}
                    cy={hoveredCoord.outY}
                    r="4"
                    fill="#E11D48"
                    className="stroke-white dark:stroke-slate-900"
                    strokeWidth="1.5"
                  />
                  <circle
                    cx={hoveredCoord.x}
                    cy={hoveredCoord.netY}
                    r="4"
                    className="fill-slate-900 dark:fill-slate-100 stroke-white dark:stroke-slate-900"
                    strokeWidth="1.5"
                  />
                </g>
              )}

              {/* Interactive Day Hit Targets & X-Axis Day Ticks */}
              {enrichedSeries.map((p, idx) => {
                const centerX = getPointX(idx);
                return (
                  <g
                    key={p.date}
                    onMouseEnter={() => setHoveredIdx(idx)}
                    onMouseLeave={() => setHoveredIdx(null)}
                    className="cursor-pointer"
                  >
                    <rect
                      x={padLeft + idx * slotW}
                      y={padTop}
                      width={slotW}
                      height={plotH}
                      fill="transparent"
                    />
                    {(p.dayNumber === 1 ||
                      p.dayNumber % 5 === 0 ||
                      p.dayNumber === enrichedSeries.length) && (
                      <text
                        x={centerX}
                        y={height - 8}
                        textAnchor="middle"
                        className="fill-slate-500 dark:fill-slate-400 text-[10px] font-mono"
                      >
                        {p.dayNumber}
                      </text>
                    )}
                  </g>
                );
              })}
            </>
          )}
        </svg>
      </div>
    </div>
  );
};
