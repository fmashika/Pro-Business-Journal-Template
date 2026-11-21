import React, { useEffect, useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  AlertTriangle,
  CalendarCheck2,
  Calculator,
  Plus,
  RotateCcw,
} from 'lucide-react';
import {
  PayoffComparisonPoint,
  buildPayoffComparisonSeries,
  computeDebtPaymentHabit,
  simulateMultiDebtPayoff,
} from '../lib/analytics';
import {
  convertToDual,
  formatNativeCurrency,
  formatTZS,
  formatUSD,
} from '../lib/currency';
import {
  CurrencyCode,
  DebtAccount,
  DisplayCurrencyMode,
  JournalEntry,
  UserPreferences,
} from '../types/finance';

interface DebtPayoffCalculatorProps {
  debts: DebtAccount[];
  entries: JournalEntry[];
  preferences: UserPreferences;
  displayMode: DisplayCurrencyMode;
  theme: 'light' | 'dark';
  onOpenNewEntry: (
    presetType: JournalEntry['type'],
    presetAmountUsd?: number,
    presetEmergencyAction?: 'fund' | 'use',
    presetDebtId?: string
  ) => void;
  onOpenNewDebt: () => void;
}

const ALL_DEBTS_KEY = '__ALL_ACTIVE_DEBTS__';

function formatMonthsDuration(months: number): string {
  if (months <= 0) return '0 mo';
  const yrs = Math.floor(months / 12);
  const rem = months % 12;
  if (yrs === 0) return `${rem} ${rem === 1 ? 'month' : 'months'}`;
  if (rem === 0) return `${yrs} ${yrs === 1 ? 'yr' : 'yrs'}`;
  return `${yrs} ${yrs === 1 ? 'yr' : 'yrs'} ${rem} mo`;
}

function formatCompactBalanceTick(val: number, currency: CurrencyCode): string {
  if (val === 0) return currency === 'USD' ? '$0' : '0';
  const abs = Math.abs(val);
  if (currency === 'TZS') {
    if (abs >= 1_000_000) {
      const m = val / 1_000_000;
      return `${Number.isInteger(m) ? m : m.toFixed(1)}M`;
    }
    if (abs >= 1_000) return `${Math.round(val / 1_000)}k`;
    return String(Math.round(val));
  }
  if (abs >= 1_000_000) {
    const m = val / 1_000_000;
    return `$${Number.isInteger(m) ? m : m.toFixed(1)}M`;
  }
  if (abs >= 1_000) {
    const k = val / 1_000;
    return `$${Number.isInteger(k) ? k : k.toFixed(1)}k`;
  }
  return `$${Math.round(val)}`;
}

interface PayoffTooltipProps {
  active?: boolean;
  payload?: Array<{ payload?: PayoffComparisonPoint }>;
  currency: CurrencyCode;
  displayMode: DisplayCurrencyMode;
  exchangeRate: number;
}

const PayoffChartTooltip: React.FC<PayoffTooltipProps> = ({
  active,
  payload,
  currency,
  displayMode,
  exchangeRate,
}) => {
  if (!active || !payload || payload.length === 0) return null;
  const pt = payload[0]?.payload;
  if (!pt) return null;

  const formatCell = (val: number | null) => {
    if (val === null) return 'Paid off';
    const native = formatNativeCurrency(val, currency);
    if (displayMode !== 'BOTH') return native;
    const dual = convertToDual(val, currency, exchangeRate);
    return currency === 'USD'
      ? `${native} (${formatTZS(dual.amountTZS)})`
      : `${native} (${formatUSD(dual.amountUSD)})`;
  };

  return (
    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg shadow-lg px-3.5 py-2.5 text-xs min-w-[215px]">
      <div className="font-semibold text-slate-900 dark:text-slate-100 pb-1.5 mb-2 border-b border-slate-100 dark:border-slate-800">
        {pt.monthLabel} {pt.monthOffset > 0 ? `(Month ${pt.monthOffset})` : ''}
      </div>
      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-4">
          <span className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
            <span className="w-2 h-2 rounded-xs bg-slate-400 dark:bg-slate-500" />
            Current Pace
          </span>
          <span className="font-mono font-semibold text-slate-800 dark:text-slate-200 tabular-nums">
            {formatCell(pt.baselineBalance)}
          </span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
            <span className="w-2 h-2 rounded-xs bg-emerald-600 dark:bg-emerald-400" />
            With Extra Payment
          </span>
          <span className="font-mono font-semibold text-emerald-700 dark:text-emerald-400 tabular-nums">
            {formatCell(pt.acceleratedBalance)}
          </span>
        </div>
      </div>
    </div>
  );
};

export const DebtPayoffCalculator: React.FC<DebtPayoffCalculatorProps> = ({
  debts,
  entries,
  preferences,
  displayMode,
  theme,
  onOpenNewEntry,
  onOpenNewDebt,
}) => {
  const rate = preferences.exchangeRateTzsPerUsd > 0 ? preferences.exchangeRateTzsPerUsd : 2650;

  const activeDebts = useMemo(
    () =>
      debts.filter((d) => {
        const remaining = Math.max(0, d.totalPrincipal - d.amountPaid);
        return d.status !== 'paid_off' && remaining > 0.005;
      }),
    [debts]
  );

  const [selectedScope, setSelectedScope] = useState<string>(() =>
    activeDebts.length > 1 ? ALL_DEBTS_KEY : activeDebts[0]?.id || ALL_DEBTS_KEY
  );
  const [strategy, setStrategy] = useState<'avalanche' | 'snowball'>('avalanche');
  const [baselineInput, setBaselineInput] = useState<string>('');
  const [baselineTouched, setBaselineTouched] = useState<boolean>(false);
  const [extraMonthlyInput, setExtraMonthlyInput] = useState<string>('0');

  // Keep selectedScope valid when debts change
  useEffect(() => {
    if (activeDebts.length === 0) return;
    if (selectedScope === ALL_DEBTS_KEY) {
      if (activeDebts.length === 1) {
        setSelectedScope(activeDebts[0].id);
      }
      return;
    }
    const exists = activeDebts.some((d) => d.id === selectedScope);
    if (!exists) {
      setSelectedScope(activeDebts.length > 1 ? ALL_DEBTS_KEY : activeDebts[0].id);
    }
  }, [activeDebts, selectedScope]);

  const selectedSingleDebt = useMemo(
    () =>
      selectedScope !== ALL_DEBTS_KEY
        ? activeDebts.find((d) => d.id === selectedScope) || null
        : null,
    [activeDebts, selectedScope]
  );

  const calcCurrency: CurrencyCode = selectedSingleDebt
    ? selectedSingleDebt.currency
    : displayMode === 'TZS'
    ? 'TZS'
    : 'USD';

  const simulationItems = useMemo(() => {
    if (selectedSingleDebt) {
      return [
        {
          id: selectedSingleDebt.id,
          label: selectedSingleDebt.creditor,
          remainingBalance: Math.max(
            0,
            selectedSingleDebt.totalPrincipal - selectedSingleDebt.amountPaid
          ),
          annualInterestRatePct: selectedSingleDebt.interestRatePct ?? 0,
        },
      ];
    }
    return activeDebts.map((d) => {
      const rem = Math.max(0, d.totalPrincipal - d.amountPaid);
      const dual = convertToDual(rem, d.currency, rate);
      return {
        id: d.id,
        label: d.creditor,
        remainingBalance: calcCurrency === 'USD' ? dual.amountUSD : dual.amountTZS,
        annualInterestRatePct: d.interestRatePct ?? 0,
      };
    });
  }, [selectedSingleDebt, activeDebts, calcCurrency, rate]);

  const totalRemainingInCalcCurrency = useMemo(() => {
    const sum = simulationItems.reduce((acc, item) => acc + item.remainingBalance, 0);
    return calcCurrency === 'USD' ? Math.round(sum * 100) / 100 : Math.round(sum);
  }, [simulationItems, calcCurrency]);

  const detectedHabit = useMemo(
    () =>
      computeDebtPaymentHabit(
        entries,
        calcCurrency,
        rate,
        selectedSingleDebt?.id
      ),
    [entries, calcCurrency, rate, selectedSingleDebt?.id]
  );

  const suggestedBaseline = useMemo(() => {
    if (detectedHabit.recommendedMonthlyPayment > 0) {
      return detectedHabit.recommendedMonthlyPayment;
    }
    if (totalRemainingInCalcCurrency <= 0) return 0;
    if (calcCurrency === 'USD') {
      return Math.max(25, Math.round(totalRemainingInCalcCurrency / 12));
    }
    return Math.max(25000, Math.round(totalRemainingInCalcCurrency / 12 / 5000) * 5000);
  }, [detectedHabit.recommendedMonthlyPayment, totalRemainingInCalcCurrency, calcCurrency]);

  // Reset baseline & extra defaults when scope or currency changes (unless user explicitly locked a custom baseline in same scope)
  useEffect(() => {
    setBaselineInput(suggestedBaseline > 0 ? String(suggestedBaseline) : '');
    setBaselineTouched(false);
    setExtraMonthlyInput(calcCurrency === 'USD' ? '100' : '100000');
  }, [selectedScope, calcCurrency, suggestedBaseline]);

  const baselineMonthly = useMemo(() => {
    const n = Number(baselineInput);
    return Number.isFinite(n) && n >= 0 ? n : 0;
  }, [baselineInput]);

  const extraMonthly = useMemo(() => {
    const n = Number(extraMonthlyInput);
    return Number.isFinite(n) && n >= 0 ? n : 0;
  }, [extraMonthlyInput]);

  const totalAcceleratedMonthly = baselineMonthly + extraMonthly;

  const baselineResult = useMemo(
    () =>
      simulateMultiDebtPayoff({
        items: simulationItems,
        monthlyPayment: baselineMonthly,
        currency: calcCurrency,
        strategy,
      }),
    [simulationItems, baselineMonthly, calcCurrency, strategy]
  );

  const acceleratedResult = useMemo(
    () =>
      simulateMultiDebtPayoff({
        items: simulationItems,
        monthlyPayment: totalAcceleratedMonthly,
        currency: calcCurrency,
        strategy,
      }),
    [simulationItems, totalAcceleratedMonthly, calcCurrency, strategy]
  );

  const chartSeries = useMemo(
    () =>
      buildPayoffComparisonSeries({
        baseline: baselineResult,
        accelerated: acceleratedResult,
      }),
    [baselineResult, acceleratedResult]
  );

  const sliderMax = useMemo(() => {
    if (calcCurrency === 'USD') {
      const candidate = Math.max(500, Math.ceil((totalRemainingInCalcCurrency * 0.25) / 50) * 50, Math.ceil((baselineMonthly * 2) / 50) * 50);
      return Math.min(25000, candidate);
    }
    const candidate = Math.max(
      1_000_000,
      Math.ceil((totalRemainingInCalcCurrency * 0.25) / 50_000) * 50_000,
      Math.ceil((baselineMonthly * 2) / 50_000) * 50_000
    );
    return Math.min(50_000_000, candidate);
  }, [calcCurrency, totalRemainingInCalcCurrency, baselineMonthly]);

  const sliderStep = calcCurrency === 'USD' ? 10 : 25_000;

  const presets = useMemo(
    () =>
      calcCurrency === 'USD'
        ? [0, 50, 100, 250, 500]
        : [0, 50_000, 100_000, 250_000, 500_000],
    [calcCurrency]
  );

  const monthsSaved =
    baselineResult.status === 'projected' &&
    acceleratedResult.status === 'projected' &&
    baselineResult.monthsToPayoff !== null &&
    acceleratedResult.monthsToPayoff !== null
      ? Math.max(0, baselineResult.monthsToPayoff - acceleratedResult.monthsToPayoff)
      : null;

  const interestSaved =
    baselineResult.status === 'projected' && acceleratedResult.status === 'projected'
      ? Math.max(
          0,
          calcCurrency === 'USD'
            ? Math.round((baselineResult.totalInterest - acceleratedResult.totalInterest) * 100) /
                100
            : Math.round(baselineResult.totalInterest - acceleratedResult.totalInterest)
        )
      : null;

  const isDark = theme === 'dark';
  const gridStroke = isDark ? '#1e293b' : '#e2e8f0';
  const axisTickColor = isDark ? '#94a3b8' : '#64748b';

  const formatWithOptionalDual = (val: number) => {
    const primary = formatNativeCurrency(val, calcCurrency);
    if (displayMode !== 'BOTH') return primary;
    const dual = convertToDual(val, calcCurrency, rate);
    return calcCurrency === 'USD'
      ? `${primary} · ${formatTZS(dual.amountTZS)}`
      : `${primary} · ${formatUSD(dual.amountUSD)}`;
  };

  if (activeDebts.length === 0) {
    return (
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 transition-colors">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="p-2 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 shrink-0">
              <Calculator className="w-4 h-4" />
            </div>
            <div>
              <h2 className="font-display text-lg font-bold text-slate-900 dark:text-slate-100">
                Extra Payment Payoff Calculator
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {debts.length === 0
                  ? 'Add an active debt account above to simulate how extra monthly payments accelerate your debt-free date.'
                  : 'All tracked debt accounts are already paid off. Add a new debt account anytime to model payoff dates.'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onOpenNewDebt}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-slate-900 dark:bg-emerald-700 rounded-lg hover:bg-slate-800 dark:hover:bg-emerald-600 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            Add Debt Account
          </button>
        </div>
      </section>
    );
  }

  const acceleratedAmountUsdForEntry =
    calcCurrency === 'USD'
      ? totalAcceleratedMonthly
      : convertToDual(totalAcceleratedMonthly, 'TZS', rate).amountUSD;

  return (
    <section
      aria-label="Debt payoff extra payment calculator"
      className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-6 transition-colors"
    >
      {/* Header & Target Debt Selector */}
      <div className="flex flex-wrap items-start justify-between gap-4 pb-5 border-b border-slate-200 dark:border-slate-800">
        <div className="flex items-start gap-3">
          <div className="p-2 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400 shrink-0">
            <Calculator className="w-4 h-4" />
          </div>
          <div>
            <h2 className="font-display text-lg font-bold text-slate-900 dark:text-slate-100">
              Extra Payment Payoff Calculator
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Adjust your extra monthly payment to see how many months and interest charges you can
              cut from your payoff timeline
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <label htmlFor="debt-calc-scope" className="sr-only">
            Select debt to calculate
          </label>
          <select
            id="debt-calc-scope"
            value={selectedScope}
            onChange={(e) => setSelectedScope(e.target.value)}
            className="px-3 py-2 text-xs font-medium border border-slate-200 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-600 cursor-pointer"
          >
            {activeDebts.length > 1 && (
              <option value={ALL_DEBTS_KEY}>
                All Active Debts Combined ({activeDebts.length})
              </option>
            )}
            {activeDebts.map((d) => {
              const rem = Math.max(0, d.totalPrincipal - d.amountPaid);
              return (
                <option key={d.id} value={d.id}>
                  {d.creditor} ({formatNativeCurrency(rem, d.currency)} left
                  {d.interestRatePct ? ` · ${d.interestRatePct}% APR` : ''})
                </option>
              );
            })}
          </select>

          {selectedScope === ALL_DEBTS_KEY && activeDebts.length > 1 && (
            <div className="flex items-center p-0.5 bg-slate-100 dark:bg-slate-800 rounded-lg">
              {(
                [
                  { key: 'avalanche', label: 'Avalanche (APR)' },
                  { key: 'snowball', label: 'Snowball (Smallest)' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => setStrategy(opt.key)}
                  className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                    strategy === opt.key
                      ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Controls & Outcome Split */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Interactive Controls */}
        <div className="lg:col-span-5 space-y-5">
          {/* Selected Balance Context */}
          <div className="flex items-baseline justify-between gap-3 pb-3 border-b border-slate-100 dark:border-slate-800">
            <span className="text-xs text-slate-500 dark:text-slate-400">
              {selectedSingleDebt
                ? `${selectedSingleDebt.creditor} remaining balance`
                : `Combined active debt balance (${activeDebts.length} accounts)`}
            </span>
            <span className="text-sm font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
              {formatNativeCurrency(totalRemainingInCalcCurrency, calcCurrency)}
            </span>
          </div>

          {/* Baseline Monthly Payment Input */}
          <div>
            <div className="flex items-center justify-between gap-2 mb-1.5">
              <label
                htmlFor="calc-baseline-payment"
                className="text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                Current Monthly Payment ({calcCurrency})
              </label>
              {baselineTouched && suggestedBaseline > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setBaselineInput(String(suggestedBaseline));
                    setBaselineTouched(false);
                  }}
                  className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" />
                  Reset
                </button>
              )}
            </div>
            <input
              id="calc-baseline-payment"
              type="number"
              min="0"
              step={calcCurrency === 'USD' ? '1' : '1000'}
              value={baselineInput}
              onChange={(e) => {
                setBaselineInput(e.target.value);
                setBaselineTouched(true);
              }}
              className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-200 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-600"
            />
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 tabular-nums">
              {detectedHabit.recommendedMonthlyPayment > 0
                ? detectedHabit.recommendedSource === 'debt_specific'
                  ? `Seeded from this debt's payment habit (${formatNativeCurrency(
                      detectedHabit.recommendedMonthlyPayment,
                      calcCurrency
                    )}/mo)`
                  : `Seeded from journal debt-payment habit (${formatNativeCurrency(
                      detectedHabit.recommendedMonthlyPayment,
                      calcCurrency
                    )}/mo)`
                : 'No prior debt payments logged yet — using an editable 12-month baseline.'}
            </p>
          </div>

          {/* Extra Monthly Payment Slider + Input + Presets */}
          <div className="pt-1 space-y-3">
            <div className="flex items-center justify-between gap-3">
              <label
                htmlFor="calc-extra-payment-input"
                className="text-xs font-semibold text-slate-900 dark:text-slate-100"
              >
                Extra Monthly Payment ({calcCurrency})
              </label>
              <span className="text-xs font-mono font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
                + {formatNativeCurrency(extraMonthly, calcCurrency)}/mo
              </span>
            </div>

            <input
              type="range"
              aria-label="Extra monthly payment slider"
              min={0}
              max={sliderMax}
              step={sliderStep}
              value={Math.min(sliderMax, extraMonthly)}
              onChange={(e) => setExtraMonthlyInput(e.target.value)}
              className="w-full accent-emerald-700 dark:accent-emerald-500 cursor-pointer"
            />

            <div className="flex items-center gap-2">
              <input
                id="calc-extra-payment-input"
                type="number"
                min="0"
                step={calcCurrency === 'USD' ? '5' : '10000'}
                value={extraMonthlyInput}
                onChange={(e) => setExtraMonthlyInput(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-200 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
              <span className="text-xs font-medium text-slate-500 dark:text-slate-400 shrink-0">
                {calcCurrency}/mo
              </span>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {presets.map((amt) => {
                const isSelected = Math.abs(extraMonthly - amt) < 0.01;
                return (
                  <button
                    key={amt}
                    type="button"
                    onClick={() => setExtraMonthlyInput(String(amt))}
                    className={`px-2.5 py-1 text-xs font-mono font-medium rounded-md border transition-colors cursor-pointer tabular-nums ${
                      isSelected
                        ? 'bg-slate-900 dark:bg-emerald-700 text-white border-slate-900 dark:border-emerald-700'
                        : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-slate-300 dark:hover:border-slate-600'
                    }`}
                  >
                    +{calcCurrency === 'USD' ? `$${amt}` : amt.toLocaleString()}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Combined Payment & Direct Action */}
          <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                New Total Monthly Commitment
              </div>
              <div className="text-sm font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                {formatWithOptionalDual(totalAcceleratedMonthly)} / mo
              </div>
            </div>

            {totalAcceleratedMonthly > 0 && (
              <button
                type="button"
                onClick={() =>
                  onOpenNewEntry(
                    'debt',
                    Math.round(acceleratedAmountUsdForEntry * 100) / 100,
                    undefined,
                    selectedSingleDebt?.id
                  )
                }
                className="px-3.5 py-2 text-xs font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 transition-colors cursor-pointer whitespace-nowrap"
              >
                Log This Payment
              </button>
            )}
          </div>
        </div>

        {/* Right: Payoff Comparison & Trajectory Chart */}
        <div className="lg:col-span-7 space-y-5">
          {/* Result Summary Strip */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 p-4 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800">
            <div>
              <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                Current Pace Payoff
              </div>
              <div className="text-base font-bold text-slate-900 dark:text-slate-100 mt-1 tabular-nums">
                {baselineResult.status === 'projected'
                  ? baselineResult.projectedPayoffMonthLabel
                  : baselineResult.status === 'insufficient_payment'
                  ? 'Interest Exceeds Pace'
                  : baselineResult.status === 'beyond_horizon'
                  ? '> 50 yrs'
                  : 'Set Baseline'}
              </div>
              <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                {baselineResult.status === 'projected' && baselineResult.monthsToPayoff !== null
                  ? `${formatMonthsDuration(baselineResult.monthsToPayoff)} (${
                      baselineResult.projectedPayoffDate
                    })`
                  : baselineResult.status === 'insufficient_payment'
                  ? `Min > ${formatNativeCurrency(baselineResult.firstMonthInterest, calcCurrency)}`
                  : 'Adjust current payment'}
              </div>
            </div>

            <div>
              <div className="text-[11px] font-medium text-emerald-700 dark:text-emerald-400 flex items-center gap-1">
                <CalendarCheck2 className="w-3.5 h-3.5" />
                Projected Payoff Date
              </div>
              <div className="text-lg font-bold text-emerald-700 dark:text-emerald-400 mt-0.5 tabular-nums">
                {acceleratedResult.status === 'projected'
                  ? acceleratedResult.projectedPayoffMonthLabel
                  : acceleratedResult.status === 'insufficient_payment'
                  ? 'Increase Payment'
                  : acceleratedResult.status === 'beyond_horizon'
                  ? '> 50 yrs'
                  : 'Enter Payment'}
              </div>
              <div className="text-[11px] font-mono text-slate-600 dark:text-slate-300 mt-0.5 tabular-nums">
                {acceleratedResult.status === 'projected' &&
                acceleratedResult.monthsToPayoff !== null
                  ? `${formatMonthsDuration(acceleratedResult.monthsToPayoff)} (${
                      acceleratedResult.projectedPayoffDate
                    })`
                  : acceleratedResult.status === 'insufficient_payment'
                  ? `Covers < ${formatNativeCurrency(
                      acceleratedResult.firstMonthInterest,
                      calcCurrency
                    )}/mo interest`
                  : 'Add baseline or extra amount'}
              </div>
            </div>

            <div>
              <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                Time &amp; Interest Saved
              </div>
              <div className="text-base font-bold text-slate-900 dark:text-slate-100 mt-1 tabular-nums">
                {monthsSaved !== null
                  ? monthsSaved > 0
                    ? `${formatMonthsDuration(monthsSaved)} sooner`
                    : 'No change ($0 extra)'
                  : acceleratedResult.status === 'projected' &&
                    baselineResult.status !== 'projected'
                  ? `Payoff in ${formatMonthsDuration(acceleratedResult.monthsToPayoff || 0)}`
                  : '—'}
              </div>
              <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                {interestSaved !== null && interestSaved > 0
                  ? `Saves ${formatNativeCurrency(interestSaved, calcCurrency)} interest`
                  : acceleratedResult.status === 'projected'
                  ? acceleratedResult.totalInterest > 0
                    ? `Total interest: ${formatNativeCurrency(
                        acceleratedResult.totalInterest,
                        calcCurrency
                      )}`
                    : '0% APR · Principal only'
                  : 'Enter payment to preview'}
              </div>
            </div>
          </div>

          {/* Insufficient payment warning if applicable */}
          {acceleratedResult.status === 'insufficient_payment' && (
            <div className="p-3 rounded-lg bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 flex items-start gap-2 text-xs text-rose-800 dark:text-rose-300">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>
                Your combined monthly payment (
                <span className="font-mono font-semibold tabular-nums">
                  {formatNativeCurrency(totalAcceleratedMonthly, calcCurrency)}
                </span>
                ) must exceed the first month&apos;s interest (~
                <span className="font-mono font-semibold tabular-nums">
                  {formatNativeCurrency(acceleratedResult.firstMonthInterest, calcCurrency)}
                </span>
                ) to reduce principal.
              </span>
            </div>
          )}

          {/* Target Due Date Comparison for single debt */}
          {selectedSingleDebt &&
            acceleratedResult.status === 'projected' &&
            acceleratedResult.projectedPayoffDate && (
              <div className="text-xs text-slate-600 dark:text-slate-400 tabular-nums">
                Target due date for{' '}
                <span className="font-semibold text-slate-800 dark:text-slate-200">
                  {selectedSingleDebt.creditor}
                </span>
                : <span className="font-mono">{selectedSingleDebt.dueDate}</span> ·{' '}
                {acceleratedResult.projectedPayoffDate <= selectedSingleDebt.dueDate ? (
                  <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                    Finishes on or before target due date
                  </span>
                ) : (
                  <span className="font-semibold text-amber-700 dark:text-amber-400">
                    Extends past target due date — increase extra payment to finish sooner
                  </span>
                )}
              </div>
            )}

          {/* Payoff Balance Trajectory Chart */}
          {chartSeries.length > 1 ? (
            <div className="border border-slate-200 dark:border-slate-800 rounded-xl p-4">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                  Remaining Balance Trajectory ({calcCurrency})
                </span>
                <div className="flex items-center gap-4 text-[11px] text-slate-500 dark:text-slate-400">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-3 h-0.5 bg-slate-400 dark:bg-slate-500 inline-block" />
                    Current Pace
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-3 h-0.5 bg-emerald-600 dark:bg-emerald-400 inline-block" />
                    With Extra Payment
                  </span>
                </div>
              </div>

              <div className="h-[220px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart
                    data={chartSeries}
                    margin={{ top: 6, right: 8, left: 0, bottom: 0 }}
                  >
                    <defs>
                      <linearGradient id="debtCalcAccelerated" x1="0" y1="0" x2="0" y2="1">
                        <stop
                          offset="5%"
                          stopColor={isDark ? '#34d399' : '#059669'}
                          stopOpacity={0.25}
                        />
                        <stop
                          offset="95%"
                          stopColor={isDark ? '#34d399' : '#059669'}
                          stopOpacity={0.02}
                        />
                      </linearGradient>
                    </defs>
                    <CartesianGrid
                      strokeDasharray="3 3"
                      vertical={false}
                      stroke={gridStroke}
                    />
                    <XAxis
                      dataKey="monthLabel"
                      tick={{ fill: axisTickColor, fontSize: 11 }}
                      axisLine={{ stroke: gridStroke }}
                      tickLine={false}
                      minTickGap={24}
                    />
                    <YAxis
                      tick={{ fill: axisTickColor, fontSize: 11 }}
                      axisLine={false}
                      tickLine={false}
                      width={56}
                      tickFormatter={(v: number) =>
                        formatCompactBalanceTick(v, calcCurrency)
                      }
                    />
                    <Tooltip
                      content={
                        <PayoffChartTooltip
                          currency={calcCurrency}
                          displayMode={displayMode}
                          exchangeRate={rate}
                        />
                      }
                    />
                    {baselineResult.status === 'projected' && (
                      <Area
                        type="monotone"
                        dataKey="baselineBalance"
                        name="Current Pace"
                        stroke={isDark ? '#64748b' : '#94a3b8'}
                        strokeWidth={2}
                        strokeDasharray="4 4"
                        fill="none"
                        connectNulls={false}
                      />
                    )}
                    <Area
                      type="monotone"
                      dataKey="acceleratedBalance"
                      name="With Extra Payment"
                      stroke={isDark ? '#34d399' : '#059669'}
                      strokeWidth={2.5}
                      fill="url(#debtCalcAccelerated)"
                      connectNulls={false}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </div>
          ) : (
            <div className="border border-dashed border-slate-200 dark:border-slate-800 rounded-xl p-6 text-center text-xs text-slate-500 dark:text-slate-400">
              Enter a monthly payment above zero to plot your month-by-month debt payoff curve.
            </div>
          )}
        </div>
      </div>
    </section>
  );
};
