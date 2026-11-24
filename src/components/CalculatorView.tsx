import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeftRight,
  Check,
  Copy,
  Delete,
  History,
  Plus,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import { convertToDual, formatNativeCurrency, formatTZS, formatUSD } from '../lib/currency';
import {
  AngleMode,
  evaluateMathExpression,
  formatCalculatorNumber,
} from '../lib/mathParser';
import {
  CurrencyCode,
  DisplayCurrencyMode,
  EntryType,
  UserPreferences,
} from '../types/finance';

interface CalculatorViewProps {
  preferences: UserPreferences;
  displayMode: DisplayCurrencyMode;
  onOpenNewEntry: (presetType?: EntryType, presetAmountUsd?: number) => void;
}

interface TapeItem {
  id: string;
  expression: string;
  result: number;
  timestamp: string;
}

type RightPanelTab = 'business' | 'tape';
type BusinessToolKey =
  | 'margin'
  | 'vat'
  | 'fx'
  | 'compound'
  | 'loan'
  | 'split';

const TAPE_STORAGE_KEY = 'pro_journal_calc_tape_v1';

const BUSINESS_TOOLS: { key: BusinessToolKey; label: string }[] = [
  { key: 'margin', label: 'Margin & Markup' },
  { key: 'vat', label: 'VAT & Discount' },
  { key: 'fx', label: 'USD ↔ TZS' },
  { key: 'compound', label: 'Compound Growth' },
  { key: 'loan', label: 'Loan / EMI' },
  { key: 'split', label: 'Revenue & Tithe Split' },
];

export const CalculatorView: React.FC<CalculatorViewProps> = ({
  preferences,
  displayMode,
  onOpenNewEntry,
}) => {
  const defaultCurrency: CurrencyCode = displayMode === 'TZS' ? 'TZS' : 'USD';
  const exchangeRate =
    preferences.exchangeRateTzsPerUsd > 0 ? preferences.exchangeRateTzsPerUsd : 2650;

  // Core Calculator State
  const [expression, setExpression] = useState<string>('');
  const [lastResult, setLastResult] = useState<number>(0);
  const [hasEvaluated, setHasEvaluated] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [angleMode, setAngleMode] = useState<AngleMode>('DEG');
  const [showScientific, setShowScientific] = useState<boolean>(true);
  const [memory, setMemory] = useState<number>(0);
  const [hasMemory, setHasMemory] = useState<boolean>(false);
  const [calcCurrency, setCalcCurrency] = useState<CurrencyCode>(defaultCurrency);
  const [copiedResult, setCopiedResult] = useState<boolean>(false);

  // Tape & Right Panel State
  const [rightTab, setRightTab] = useState<RightPanelTab>('business');
  const [businessTool, setBusinessTool] = useState<BusinessToolKey>('margin');
  const [tape, setTape] = useState<TapeItem[]>(() => {
    try {
      const raw = localStorage.getItem(TAPE_STORAGE_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed.slice(0, 50) : [];
    } catch {
      return [];
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem(TAPE_STORAGE_KEY, JSON.stringify(tape.slice(0, 50)));
    } catch {
      // Ignore storage quota issues
    }
  }, [tape]);

  // Live preview of current expression
  const livePreview = useMemo(() => {
    const trimmed = expression.trim();
    if (!trimmed) return null;
    try {
      return evaluateMathExpression(trimmed, { angleMode, ans: lastResult });
    } catch {
      return null;
    }
  }, [expression, angleMode, lastResult]);

  const activeDisplayNumber = useMemo(() => {
    if (hasEvaluated && !expression.trim()) return lastResult;
    if (livePreview !== null) return livePreview;
    return lastResult;
  }, [hasEvaluated, expression, livePreview, lastResult]);

  const dualEquivalent = useMemo(
    () => convertToDual(activeDisplayNumber, calcCurrency, exchangeRate),
    [activeDisplayNumber, calcCurrency, exchangeRate]
  );

  const appendToken = useCallback(
    (token: string, isOperator = false) => {
      setErrorMsg(null);
      setExpression((prev) => {
        if (hasEvaluated && !prev && isOperator) {
          setHasEvaluated(false);
          return `${lastResult}${token}`;
        }
        if (hasEvaluated) {
          setHasEvaluated(false);
        }
        return `${prev}${token}`;
      });
    },
    [hasEvaluated, lastResult]
  );

  const handleEvaluate = useCallback(() => {
    const trimmed = expression.trim();
    if (!trimmed) return;
    try {
      const value = evaluateMathExpression(trimmed, { angleMode, ans: lastResult });
      setLastResult(value);
      setHasEvaluated(true);
      setErrorMsg(null);
      setExpression('');
      const nowLabel = new Date().toLocaleTimeString('en-US', {
        hour: '2-digit',
        minute: '2-digit',
      });
      setTape((prev) => [
        {
          id: `tape_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          expression: trimmed,
          result: value,
          timestamp: nowLabel,
        },
        ...prev.slice(0, 49),
      ]);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Invalid expression');
    }
  }, [expression, angleMode, lastResult]);

  const handleClearAll = useCallback(() => {
    setExpression('');
    setLastResult(0);
    setHasEvaluated(false);
    setErrorMsg(null);
  }, []);

  const handleClearEntry = useCallback(() => {
    setExpression('');
    setErrorMsg(null);
  }, []);

  const handleBackspace = useCallback(() => {
    setErrorMsg(null);
    setExpression((prev) => prev.slice(0, -1));
  }, []);

  const handleToggleSign = useCallback(() => {
    setErrorMsg(null);
    if (!expression.trim() && hasEvaluated) {
      const negated = -lastResult;
      setLastResult(negated);
      return;
    }
    setExpression((prev) => {
      const trimmed = prev.trim();
      if (!trimmed) return '-';
      if (trimmed.startsWith('-(') && trimmed.endsWith(')')) {
        return trimmed.slice(2, -1);
      }
      return `-(${trimmed})`;
    });
  }, [expression, hasEvaluated, lastResult]);

  const handleUnaryTransform = useCallback(
    (fn: 'square' | 'inv' | 'sqrt' | 'fact') => {
      const baseExpr = expression.trim() || (hasEvaluated ? String(lastResult) : '0');
      const wrapped =
        fn === 'square'
          ? `(${baseExpr})^2`
          : fn === 'inv'
          ? `1/(${baseExpr})`
          : fn === 'sqrt'
          ? `sqrt(${baseExpr})`
          : `(${baseExpr})!`;
      try {
        const value = evaluateMathExpression(wrapped, { angleMode, ans: lastResult });
        setLastResult(value);
        setHasEvaluated(true);
        setErrorMsg(null);
        setExpression('');
        const nowLabel = new Date().toLocaleTimeString('en-US', {
          hour: '2-digit',
          minute: '2-digit',
        });
        setTape((prev) => [
          {
            id: `tape_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            expression: wrapped,
            result: value,
            timestamp: nowLabel,
          },
          ...prev.slice(0, 49),
        ]);
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Math error');
      }
    },
    [expression, hasEvaluated, lastResult, angleMode]
  );

  // Memory operations
  const handleMemoryOp = (op: 'MC' | 'MR' | 'M+' | 'M-' | 'MS') => {
    const current = livePreview !== null ? livePreview : lastResult;
    if (op === 'MC') {
      setMemory(0);
      setHasMemory(false);
    } else if (op === 'MR') {
      appendToken(String(memory), false);
    } else if (op === 'MS') {
      setMemory(current);
      setHasMemory(true);
    } else if (op === 'M+') {
      setMemory((m) => m + current);
      setHasMemory(true);
    } else if (op === 'M-') {
      setMemory((m) => m - current);
      setHasMemory(true);
    }
  };

  // Global keyboard shortcuts when not typing in another form field
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const active = document.activeElement;
      const tag = active?.tagName.toLowerCase();
      const isCalcExprInput = active?.id === 'calc-expression-input';
      if ((tag === 'input' || tag === 'textarea' || tag === 'select') && !isCalcExprInput) {
        return;
      }

      if (e.key === 'Enter' || (e.key === '=' && !isCalcExprInput)) {
        e.preventDefault();
        handleEvaluate();
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        handleClearAll();
        return;
      }
      if (isCalcExprInput) return;

      if (e.key === 'Backspace') {
        e.preventDefault();
        handleBackspace();
        return;
      }
      if (/^[0-9.()^%]$/.test(e.key)) {
        e.preventDefault();
        appendToken(e.key, false);
        return;
      }
      if (e.key === '+' || e.key === '-' || e.key === '*' || e.key === '/') {
        e.preventDefault();
        const displayOp = e.key === '*' ? '×' : e.key === '/' ? '÷' : e.key;
        appendToken(displayOp, true);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [appendToken, handleBackspace, handleClearAll, handleEvaluate]);

  const handleCopyResult = async () => {
    try {
      await navigator.clipboard.writeText(String(activeDisplayNumber));
      setCopiedResult(true);
      setTimeout(() => setCopiedResult(false), 1500);
    } catch {
      // Clipboard blocked in restricted iframe
    }
  };

  const pushToCalculator = (val: number, labelExpr?: string) => {
    const clean = Number.isFinite(val) ? Number(val.toPrecision(12)) : 0;
    setLastResult(clean);
    setHasEvaluated(true);
    setExpression('');
    setErrorMsg(null);
    if (labelExpr) {
      const nowLabel = new Date().toLocaleTimeString('en-US', {
        hour: '2-digit',
        minute: '2-digit',
      });
      setTape((prev) => [
        {
          id: `tape_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          expression: labelExpr,
          result: clean,
          timestamp: nowLabel,
        },
        ...prev.slice(0, 49),
      ]);
    }
  };

  const sendAmountToJournal = (type: EntryType, amountVal: number, currency: CurrencyCode) => {
    const usdAmount =
      currency === 'USD'
        ? Math.max(0, Math.round(amountVal * 100) / 100)
        : Math.max(0, Math.round((amountVal / exchangeRate) * 100) / 100);
    onOpenNewEntry(type, usdAmount > 0 ? usdAmount : undefined);
  };

  // --- Business Tools State ---
  // 1. Margin & Markup
  const [marginCost, setMarginCost] = useState('120');
  const [marginSell, setMarginSell] = useState('180');
  const [marginFixedCost, setMarginFixedCost] = useState('1200');
  const [marginCurrency, setMarginCurrency] = useState<CurrencyCode>(defaultCurrency);

  const marginMetrics = useMemo(() => {
    const cost = Number(marginCost) || 0;
    const sell = Number(marginSell) || 0;
    const fixed = Number(marginFixedCost) || 0;
    const profit = sell - cost;
    const marginPct = sell > 0 ? (profit / sell) * 100 : 0;
    const markupPct = cost > 0 ? (profit / cost) * 100 : 0;
    const breakevenUnits = profit > 0 && fixed > 0 ? Math.ceil(fixed / profit) : null;
    return { cost, sell, fixed, profit, marginPct, markupPct, breakevenUnits };
  }, [marginCost, marginSell, marginFixedCost]);

  // 2. VAT & Discount
  const [vatMode, setVatMode] = useState<'add' | 'extract'>('add');
  const [vatAmount, setVatAmount] = useState('100000');
  const [vatDiscountPct, setVatDiscountPct] = useState('0');
  const [vatRatePct, setVatRatePct] = useState('18');
  const [vatCurrency, setVatCurrency] = useState<CurrencyCode>('TZS');

  const vatMetrics = useMemo(() => {
    const amt = Math.max(0, Number(vatAmount) || 0);
    const discPct = Math.max(0, Math.min(100, Number(vatDiscountPct) || 0));
    const taxPct = Math.max(0, Number(vatRatePct) || 0);

    if (vatMode === 'add') {
      const discountAmt = amt * (discPct / 100);
      const netSubtotal = amt - discountAmt;
      const taxAmt = netSubtotal * (taxPct / 100);
      const grossTotal = netSubtotal + taxAmt;
      return { discountAmt, netSubtotal, taxAmt, grossTotal };
    }
    // Extract VAT from inclusive amount (after optional discount)
    const discountAmt = amt * (discPct / 100);
    const inclusiveNet = amt - discountAmt;
    const netSubtotal = inclusiveNet / (1 + taxPct / 100);
    const taxAmt = inclusiveNet - netSubtotal;
    return { discountAmt, netSubtotal, taxAmt, grossTotal: inclusiveNet };
  }, [vatMode, vatAmount, vatDiscountPct, vatRatePct]);

  // 3. FX Converter
  const [fxAmount, setFxAmount] = useState('100');
  const [fxFrom, setFxFrom] = useState<CurrencyCode>('USD');
  const [fxCustomRate, setFxCustomRate] = useState(String(exchangeRate));

  const fxMetrics = useMemo(() => {
    const amt = Number(fxAmount) || 0;
    const rateVal = Math.max(0.0001, Number(fxCustomRate) || exchangeRate);
    const converted = fxFrom === 'USD' ? amt * rateVal : amt / rateVal;
    const toCurrency: CurrencyCode = fxFrom === 'USD' ? 'TZS' : 'USD';
    return { amt, rateVal, converted, toCurrency };
  }, [fxAmount, fxFrom, fxCustomRate, exchangeRate]);

  // 4. Compound Growth
  const [compPrincipal, setCompPrincipal] = useState('1000');
  const [compMonthly, setCompMonthly] = useState('150');
  const [compRatePct, setCompRatePct] = useState('12');
  const [compYears, setCompYears] = useState('5');
  const [compFreq, setCompFreq] = useState<12 | 4 | 1>(12);
  const [compCurrency, setCompCurrency] = useState<CurrencyCode>(defaultCurrency);

  const compMetrics = useMemo(() => {
    const P = Math.max(0, Number(compPrincipal) || 0);
    const PMT = Math.max(0, Number(compMonthly) || 0);
    const r = Math.max(0, Number(compRatePct) || 0) / 100;
    const t = Math.max(0, Math.min(80, Number(compYears) || 0));
    const n = compFreq;
    const totalMonths = Math.round(t * 12);
    const periodRate = r / n;

    let exactFuture = P;
    if (r === 0) {
      exactFuture = P + PMT * totalMonths;
    } else if (n === 12) {
      const rm = r / 12;
      const factor = Math.pow(1 + rm, totalMonths);
      exactFuture = P * factor + PMT * ((factor - 1) / rm);
    } else {
      const totalPeriods = t * n;
      const pmtPerPeriod = PMT * (12 / n);
      const factor = Math.pow(1 + periodRate, totalPeriods);
      exactFuture = P * factor + pmtPerPeriod * ((factor - 1) / periodRate);
    }

    const totalContributed = P + PMT * totalMonths;
    const totalGain = Math.max(0, exactFuture - totalContributed);
    const roiPct = totalContributed > 0 ? (totalGain / totalContributed) * 100 : 0;
    return { futureValue: exactFuture, totalContributed, totalGain, roiPct };
  }, [compPrincipal, compMonthly, compRatePct, compYears, compFreq]);

  // 5. Loan / EMI Calculator
  const [loanPrincipal, setLoanPrincipal] = useState('5000');
  const [loanAprPct, setLoanAprPct] = useState('14');
  const [loanMonths, setLoanMonths] = useState('24');
  const [loanCurrency, setLoanCurrency] = useState<CurrencyCode>(defaultCurrency);

  const loanMetrics = useMemo(() => {
    const P = Math.max(0, Number(loanPrincipal) || 0);
    const apr = Math.max(0, Number(loanAprPct) || 0);
    const n = Math.max(1, Math.min(600, Math.round(Number(loanMonths) || 1)));
    const rm = apr / 100 / 12;
    let monthlyPayment = 0;
    if (rm === 0) {
      monthlyPayment = P / n;
    } else {
      const factor = Math.pow(1 + rm, n);
      monthlyPayment = (P * rm * factor) / (factor - 1);
    }
    const totalRepayment = monthlyPayment * n;
    const totalInterest = Math.max(0, totalRepayment - P);
    return { monthlyPayment, totalRepayment, totalInterest, months: n };
  }, [loanPrincipal, loanAprPct, loanMonths]);

  // 6. Revenue & Tithe Split
  const [splitGross, setSplitGross] = useState('1000');
  const [splitTithePct, setSplitTithePct] = useState(
    String(preferences.titheRatePercent ?? 10)
  );
  const [splitSavingPct, setSplitSavingPct] = useState('20');
  const [splitReinvestPct, setSplitReinvestPct] = useState('15');
  const [splitCurrency, setSplitCurrency] = useState<CurrencyCode>(defaultCurrency);

  const splitMetrics = useMemo(() => {
    const gross = Math.max(0, Number(splitGross) || 0);
    const tPct = Math.max(0, Number(splitTithePct) || 0);
    const sPct = Math.max(0, Number(splitSavingPct) || 0);
    const rPct = Math.max(0, Number(splitReinvestPct) || 0);
    const titheAmt = gross * (tPct / 100);
    const savingAmt = gross * (sPct / 100);
    const reinvestAmt = gross * (rPct / 100);
    const operatingPct = Math.max(0, 100 - tPct - sPct - rPct);
    const operatingAmt = gross - titheAmt - savingAmt - reinvestAmt;
    return {
      titheAmt,
      savingAmt,
      reinvestAmt,
      operatingAmt,
      operatingPct,
      overAllocated: operatingAmt < -0.005,
    };
  }, [splitGross, splitTithePct, splitSavingPct, splitReinvestPct]);

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* LEFT COLUMN: Real Mathematical & Scientific Calculator */}
        <section
          aria-label="Scientific and standard mathematical calculator"
          className="xl:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4 transition-colors"
        >
          {/* Top Toolbar: Mode & Currency */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
              <button
                type="button"
                onClick={() => setShowScientific(true)}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                  showScientific
                    ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                Scientific
              </button>
              <button
                type="button"
                onClick={() => setShowScientific(false)}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                  !showScientific
                    ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                Standard
              </button>
            </div>

            <div className="flex items-center gap-2">
              {showScientific && (
                <button
                  type="button"
                  onClick={() => setAngleMode((m) => (m === 'DEG' ? 'RAD' : 'DEG'))}
                  className="px-2.5 py-1 text-xs font-mono font-semibold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-md transition-colors cursor-pointer"
                  title="Toggle Degrees / Radians"
                >
                  {angleMode}
                </button>
              )}
              <div className="flex items-center p-0.5 bg-slate-100 dark:bg-slate-800 rounded-lg">
                {(['USD', 'TZS'] as const).map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setCalcCurrency(c)}
                    className={`px-2 py-1 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                      calcCurrency === c
                        ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100 shadow-xs'
                        : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                    }`}
                  >
                    {c}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Calculator Display Screen */}
          <div className="rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 p-4 space-y-2">
            <div className="flex items-center justify-between text-[11px] font-mono text-slate-500 dark:text-slate-400">
              <span className="tabular-nums">
                {hasMemory ? `M: ${formatCalculatorNumber(memory)}` : 'M: Empty'} · Ans:{' '}
                {formatCalculatorNumber(lastResult)}
              </span>
              <button
                type="button"
                onClick={handleCopyResult}
                className="inline-flex items-center gap-1 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer"
              >
                {copiedResult ? (
                  <>
                    <Check className="w-3 h-3 text-emerald-600 dark:text-emerald-400" />
                    Copied
                  </>
                ) : (
                  <>
                    <Copy className="w-3 h-3" />
                    Copy
                  </>
                )}
              </button>
            </div>

            {/* Direct editable expression input */}
            <input
              id="calc-expression-input"
              type="text"
              value={expression}
              onChange={(e) => {
                setErrorMsg(null);
                setHasEvaluated(false);
                setExpression(e.target.value);
              }}
              placeholder={hasEvaluated ? formatCalculatorNumber(lastResult) : '0'}
              aria-label="Calculator expression"
              className="w-full bg-transparent text-right font-mono tabular-nums text-sm text-slate-600 dark:text-slate-300 placeholder:text-slate-400 dark:placeholder:text-slate-600 focus:outline-none"
            />

            {/* Primary Result Line */}
            <div className="text-right font-mono tabular-nums text-3xl font-bold text-slate-900 dark:text-slate-100 truncate">
              {errorMsg ? (
                <span className="text-base font-medium text-rose-600 dark:text-rose-400">
                  {errorMsg}
                </span>
              ) : (
                formatCalculatorNumber(activeDisplayNumber)
              )}
            </div>

            {/* Dual-Currency Instant Reference */}
            <div className="flex items-center justify-between pt-1.5 border-t border-slate-200/80 dark:border-slate-800 text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
              <span>
                {calcCurrency === 'USD' ? 'TZS eq:' : 'USD eq:'}{' '}
                {calcCurrency === 'USD'
                  ? formatTZS(dualEquivalent.amountTZS)
                  : formatUSD(dualEquivalent.amountUSD)}
              </span>
              <span>Rate: {exchangeRate.toLocaleString()}</span>
            </div>
          </div>

          {/* Memory Row */}
          <div className="grid grid-cols-5 gap-1.5">
            {(['MC', 'MR', 'M+', 'M-', 'MS'] as const).map((op) => (
              <button
                key={op}
                type="button"
                onClick={() => handleMemoryOp(op)}
                disabled={(op === 'MC' || op === 'MR') && !hasMemory}
                className="py-1.5 text-xs font-mono font-semibold rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-40 transition-colors cursor-pointer"
              >
                {op}
              </button>
            ))}
          </div>

          {/* Scientific Functions Keypad */}
          {showScientific && (
            <div className="grid grid-cols-5 gap-1.5">
              {[
                { label: 'sin', onClick: () => appendToken('sin(') },
                { label: 'cos', onClick: () => appendToken('cos(') },
                { label: 'tan', onClick: () => appendToken('tan(') },
                { label: 'log', onClick: () => appendToken('log(') },
                { label: 'ln', onClick: () => appendToken('ln(') },
                { label: 'asin', onClick: () => appendToken('asin(') },
                { label: 'acos', onClick: () => appendToken('acos(') },
                { label: 'atan', onClick: () => appendToken('atan(') },
                { label: '10ˣ', onClick: () => appendToken('10^(') },
                { label: 'eˣ', onClick: () => appendToken('exp(') },
                { label: '√x', onClick: () => handleUnaryTransform('sqrt') },
                { label: 'x²', onClick: () => handleUnaryTransform('square') },
                { label: 'xʸ', onClick: () => appendToken('^', true) },
                { label: '1/x', onClick: () => handleUnaryTransform('inv') },
                { label: 'n!', onClick: () => handleUnaryTransform('fact') },
                { label: '(', onClick: () => appendToken('(') },
                { label: ')', onClick: () => appendToken(')') },
                { label: 'π', onClick: () => appendToken('π') },
                { label: 'e', onClick: () => appendToken('e') },
                { label: 'Ans', onClick: () => appendToken('Ans') },
              ].map((btn) => (
                <button
                  key={btn.label}
                  type="button"
                  onClick={btn.onClick}
                  className="py-2 text-xs font-mono font-medium rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                >
                  {btn.label}
                </button>
              ))}
            </div>
          )}

          {/* Standard Numeric & Operator Keypad */}
          <div className="grid grid-cols-4 gap-2">
            <button
              type="button"
              onClick={handleClearAll}
              className="py-3 text-sm font-semibold rounded-lg bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-400 hover:bg-rose-100 dark:hover:bg-rose-900/50 transition-colors cursor-pointer"
            >
              AC
            </button>
            <button
              type="button"
              onClick={handleClearEntry}
              className="py-3 text-sm font-semibold rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors cursor-pointer"
            >
              CE
            </button>
            <button
              type="button"
              onClick={handleBackspace}
              aria-label="Backspace"
              className="py-3 flex items-center justify-center rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors cursor-pointer"
            >
              <Delete className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => appendToken('÷', true)}
              className="py-3 text-base font-mono font-semibold rounded-lg bg-slate-200/80 dark:bg-slate-800 text-slate-900 dark:text-slate-100 hover:bg-slate-300/80 dark:hover:bg-slate-700 transition-colors cursor-pointer"
            >
              ÷
            </button>

            {['7', '8', '9'].map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => appendToken(d)}
                className="py-3 text-base font-mono font-semibold rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              >
                {d}
              </button>
            ))}
            <button
              type="button"
              onClick={() => appendToken('×', true)}
              className="py-3 text-base font-mono font-semibold rounded-lg bg-slate-200/80 dark:bg-slate-800 text-slate-900 dark:text-slate-100 hover:bg-slate-300/80 dark:hover:bg-slate-700 transition-colors cursor-pointer"
            >
              ×
            </button>

            {['4', '5', '6'].map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => appendToken(d)}
                className="py-3 text-base font-mono font-semibold rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              >
                {d}
              </button>
            ))}
            <button
              type="button"
              onClick={() => appendToken('-', true)}
              className="py-3 text-base font-mono font-semibold rounded-lg bg-slate-200/80 dark:bg-slate-800 text-slate-900 dark:text-slate-100 hover:bg-slate-300/80 dark:hover:bg-slate-700 transition-colors cursor-pointer"
            >
              −
            </button>

            {['1', '2', '3'].map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => appendToken(d)}
                className="py-3 text-base font-mono font-semibold rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              >
                {d}
              </button>
            ))}
            <button
              type="button"
              onClick={() => appendToken('+', true)}
              className="py-3 text-base font-mono font-semibold rounded-lg bg-slate-200/80 dark:bg-slate-800 text-slate-900 dark:text-slate-100 hover:bg-slate-300/80 dark:hover:bg-slate-700 transition-colors cursor-pointer"
            >
              +
            </button>

            <button
              type="button"
              onClick={handleToggleSign}
              className="py-3 text-sm font-mono font-semibold rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            >
              ±
            </button>
            <button
              type="button"
              onClick={() => appendToken('0')}
              className="py-3 text-base font-mono font-semibold rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            >
              0
            </button>
            <button
              type="button"
              onClick={() => appendToken('.')}
              className="py-3 text-base font-mono font-semibold rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            >
              .
            </button>
            <button
              type="button"
              onClick={() => appendToken('%')}
              title="Percentage (e.g. 1000 + 18% = 1180)"
              className="py-3 text-sm font-mono font-semibold rounded-lg bg-slate-200/80 dark:bg-slate-800 text-slate-900 dark:text-slate-100 hover:bg-slate-300/80 dark:hover:bg-slate-700 transition-colors cursor-pointer"
            >
              %
            </button>

            <button
              type="button"
              onClick={handleEvaluate}
              className="col-span-4 py-3 text-base font-mono font-bold rounded-lg bg-emerald-700 text-white hover:bg-emerald-800 transition-colors cursor-pointer"
            >
              = Calculate
            </button>
          </div>

          {/* Push Result to Journal */}
          <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2">
            <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
              <span>Log result directly to journal ({calcCurrency})</span>
              <span className="font-mono tabular-nums">
                {formatNativeCurrency(Math.abs(activeDisplayNumber), calcCurrency)}
              </span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
              {(
                [
                  { type: 'income', label: '+ Income' },
                  { type: 'spending', label: '+ Spending' },
                  { type: 'saving', label: '+ Saving' },
                  { type: 'investment', label: '+ Invest' },
                ] as const
              ).map((act) => (
                <button
                  key={act.type}
                  type="button"
                  onClick={() =>
                    sendAmountToJournal(
                      act.type,
                      Math.abs(activeDisplayNumber),
                      calcCurrency
                    )
                  }
                  className="px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap"
                >
                  {act.label}
                </button>
              ))}
            </div>
          </div>
        </section>

        {/* RIGHT COLUMN: Business Calculation Suite & Calculation Tape */}
        <section
          aria-label="Business calculation tools and calculation tape"
          className="xl:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5 transition-colors"
        >
          {/* Right Panel Top Switcher */}
          <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-200 dark:border-slate-800">
            <div>
              <h2 className="font-display text-lg font-bold text-slate-900 dark:text-slate-100">
                {rightTab === 'business' ? 'Business Financial Calculators' : 'Calculation Tape'}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {rightTab === 'business'
                  ? 'Dedicated tools for pricing, VAT, currency exchange, investments, loans, and stewardship splits'
                  : 'Complete log of your recent mathematical calculations — click any line to reuse'}
              </p>
            </div>

            <div className="flex items-center p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
              <button
                type="button"
                onClick={() => setRightTab('business')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                  rightTab === 'business'
                    ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                Business Tools
              </button>
              <button
                type="button"
                onClick={() => setRightTab('tape')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap tabular-nums ${
                  rightTab === 'tape'
                    ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                <History className="w-3.5 h-3.5" />
                Tape ({tape.length})
              </button>
            </div>
          </div>

          {rightTab === 'tape' ? (
            <div className="space-y-4">
              <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                <span>{tape.length} saved evaluations</span>
                {tape.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setTape([])}
                    className="inline-flex items-center gap-1 text-rose-700 dark:text-rose-400 hover:underline cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Clear Tape
                  </button>
                )}
              </div>

              {tape.length === 0 ? (
                <div className="py-16 text-center text-sm text-slate-500 dark:text-slate-400">
                  No calculations recorded yet. Evaluate any expression on the left keypad to build
                  your paper tape.
                </div>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-[540px] overflow-y-auto">
                  {tape.map((item) => (
                    <div
                      key={item.id}
                      className="py-3 flex items-center justify-between gap-4 hover:bg-slate-50 dark:hover:bg-slate-800/40 px-2 rounded-lg transition-colors"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setExpression(item.expression);
                          setHasEvaluated(false);
                          setErrorMsg(null);
                        }}
                        className="text-left min-w-0 flex-1 cursor-pointer"
                        title="Load expression into calculator"
                      >
                        <div className="text-xs font-mono text-slate-500 dark:text-slate-400 truncate">
                          {item.expression}
                        </div>
                        <div className="text-[11px] text-slate-400 dark:text-slate-500 mt-0.5">
                          {item.timestamp}
                        </div>
                      </button>
                      <button
                        type="button"
                        onClick={() => pushToCalculator(item.result)}
                        className="text-right font-mono font-bold text-sm text-slate-900 dark:text-slate-100 hover:text-emerald-700 dark:hover:text-emerald-400 tabular-nums cursor-pointer shrink-0"
                        title="Use result"
                      >
                        = {formatCalculatorNumber(item.result)}
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-6">
              {/* Business Tool Selector */}
              <div className="flex flex-wrap gap-1.5">
                {BUSINESS_TOOLS.map((tool) => (
                  <button
                    key={tool.key}
                    type="button"
                    onClick={() => setBusinessTool(tool.key)}
                    className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors cursor-pointer whitespace-nowrap ${
                      businessTool === tool.key
                        ? 'bg-slate-900 dark:bg-emerald-700 text-white border-slate-900 dark:border-emerald-700'
                        : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-slate-300 dark:hover:border-slate-600'
                    }`}
                  >
                    {tool.label}
                  </button>
                ))}
              </div>

              {/* TOOL 1: PROFIT MARGIN & MARKUP */}
              {businessTool === 'margin' && (
                <div className="space-y-5">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      Profit Margin, Markup &amp; Break-Even
                    </h3>
                    <div className="flex items-center p-0.5 bg-slate-100 dark:bg-slate-800 rounded-lg">
                      {(['USD', 'TZS'] as const).map((c) => (
                        <button
                          key={c}
                          type="button"
                          onClick={() => setMarginCurrency(c)}
                          className={`px-2.5 py-1 text-xs font-semibold rounded-md cursor-pointer ${
                            marginCurrency === c
                              ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100 shadow-xs'
                              : 'text-slate-500 dark:text-slate-400'
                          }`}
                        >
                          {c}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <div>
                      <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                        Unit Cost ({marginCurrency})
                      </label>
                      <input
                        type="number"
                        min="0"
                        step="any"
                        value={marginCost}
                        onChange={(e) => setMarginCost(e.target.value)}
                        className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-200 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                        Selling Price ({marginCurrency})
                      </label>
                      <input
                        type="number"
                        min="0"
                        step="any"
                        value={marginSell}
                        onChange={(e) => setMarginSell(e.target.value)}
                        className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-200 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                        Monthly Fixed Cost (Optional)
                      </label>
                      <input
                        type="number"
                        min="0"
                        step="any"
                        value={marginFixedCost}
                        onChange={(e) => setMarginFixedCost(e.target.value)}
                        className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-200 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 p-4 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800">
                    <div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        Gross Profit / Unit
                      </div>
                      <div
                        className={`text-base font-bold font-mono tabular-nums mt-1 ${
                          marginMetrics.profit >= 0
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-rose-700 dark:text-rose-400'
                        }`}
                      >
                        {formatNativeCurrency(marginMetrics.profit, marginCurrency)}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        Gross Margin
                      </div>
                      <div className="text-base font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-1">
                        {marginMetrics.marginPct.toFixed(1)}%
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        Markup on Cost
                      </div>
                      <div className="text-base font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-1">
                        {marginMetrics.markupPct.toFixed(1)}%
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        Break-Even Units
                      </div>
                      <div className="text-base font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-1">
                        {marginMetrics.breakevenUnits !== null
                          ? `${marginMetrics.breakevenUnits.toLocaleString()} units`
                          : '—'}
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2.5">
                    <button
                      type="button"
                      onClick={() =>
                        pushToCalculator(
                          marginMetrics.profit,
                          `${marginMetrics.sell} - ${marginMetrics.cost}`
                        )
                      }
                      className="px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg cursor-pointer"
                    >
                      Copy Profit to Keypad
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        sendAmountToJournal('income', marginMetrics.profit, marginCurrency)
                      }
                      disabled={marginMetrics.profit <= 0}
                      className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 disabled:opacity-40 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Log Profit as Income
                    </button>
                  </div>
                </div>
              )}

              {/* TOOL 2: VAT / TAX & DISCOUNT */}
              {businessTool === 'vat' && (
                <div className="space-y-5">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center p-0.5 bg-slate-100 dark:bg-slate-800 rounded-lg">
                      <button
                        type="button"
                        onClick={() => setVatMode('add')}
                        className={`px-3 py-1 text-xs font-medium rounded-md cursor-pointer ${
                          vatMode === 'add'
                            ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100 shadow-xs'
                            : 'text-slate-600 dark:text-slate-400'
                        }`}
                      >
                        Add VAT / Discount
                      </button>
                      <button
                        type="button"
                        onClick={() => setVatMode('extract')}
                        className={`px-3 py-1 text-xs font-medium rounded-md cursor-pointer ${
                          vatMode === 'extract'
                            ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100 shadow-xs'
                            : 'text-slate-600 dark:text-slate-400'
                        }`}
                      >
                        Extract VAT (Inclusive)
                      </button>
                    </div>

                    <div className="flex items-center p-0.5 bg-slate-100 dark:bg-slate-800 rounded-lg">
                      {(['USD', 'TZS'] as const).map((c) => (
                        <button
                          key={c}
                          type="button"
                          onClick={() => setVatCurrency(c)}
                          className={`px-2.5 py-1 text-xs font-semibold rounded-md cursor-pointer ${
                            vatCurrency === c
                              ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100 shadow-xs'
                              : 'text-slate-500 dark:text-slate-400'
                          }`}
                        >
                          {c}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <div>
                      <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                        {vatMode === 'add' ? 'Base Price' : 'VAT-Inclusive Price'} ({vatCurrency})
                      </label>
                      <input
                        type="number"
                        min="0"
                        step="any"
                        value={vatAmount}
                        onChange={(e) => setVatAmount(e.target.value)}
                        className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-200 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                        Discount (%)
                      </label>
                      <input
                        type="number"
                        min="0"
                        max="100"
                        step="0.5"
                        value={vatDiscountPct}
                        onChange={(e) => setVatDiscountPct(e.target.value)}
                        className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-200 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                        VAT / Tax Rate (%)
                      </label>
                      <input
                        type="number"
                        min="0"
                        step="0.5"
                        value={vatRatePct}
                        onChange={(e) => setVatRatePct(e.target.value)}
                        className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-200 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 p-4 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800">
                    <div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        Discount Saved
                      </div>
                      <div className="text-base font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-1">
                        {formatNativeCurrency(vatMetrics.discountAmt, vatCurrency)}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        Net (Excl. VAT)
                      </div>
                      <div className="text-base font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-1">
                        {formatNativeCurrency(vatMetrics.netSubtotal, vatCurrency)}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        VAT ({vatRatePct || 0}%)
                      </div>
                      <div className="text-base font-bold font-mono tabular-nums text-amber-700 dark:text-amber-400 mt-1">
                        {formatNativeCurrency(vatMetrics.taxAmt, vatCurrency)}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        Gross Total
                      </div>
                      <div className="text-base font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400 mt-1">
                        {formatNativeCurrency(vatMetrics.grossTotal, vatCurrency)}
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2.5">
                    <button
                      type="button"
                      onClick={() => pushToCalculator(vatMetrics.grossTotal)}
                      className="px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg cursor-pointer"
                    >
                      Copy Total to Keypad
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        sendAmountToJournal('spending', vatMetrics.grossTotal, vatCurrency)
                      }
                      disabled={vatMetrics.grossTotal <= 0}
                      className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 disabled:opacity-40 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Log Gross Total as Spending
                    </button>
                  </div>
                </div>
              )}

              {/* TOOL 3: USD <-> TZS CONVERTER */}
              {businessTool === 'fx' && (
                <div className="space-y-5">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      Dual-Currency Exchange Calculator (USD ↔ TZS)
                    </h3>
                    <button
                      type="button"
                      onClick={() => setFxCustomRate(String(exchangeRate))}
                      className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer"
                    >
                      <RotateCcw className="w-3 h-3" />
                      Use Journal Rate ({exchangeRate.toLocaleString()})
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 items-end">
                    <div>
                      <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                        Amount ({fxFrom})
                      </label>
                      <input
                        type="number"
                        min="0"
                        step="any"
                        value={fxAmount}
                        onChange={(e) => setFxAmount(e.target.value)}
                        className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-200 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                        Exchange Rate (TZS / 1 USD)
                      </label>
                      <input
                        type="number"
                        min="1"
                        step="1"
                        value={fxCustomRate}
                        onChange={(e) => setFxCustomRate(e.target.value)}
                        className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-200 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => setFxFrom((f) => (f === 'USD' ? 'TZS' : 'USD'))}
                      className="inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold text-slate-800 dark:text-slate-100 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg cursor-pointer"
                    >
                      <ArrowLeftRight className="w-3.5 h-3.5" />
                      Swap ({fxFrom} → {fxMetrics.toCurrency})
                    </button>
                  </div>

                  <div className="p-5 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-4">
                    <div>
                      <div className="text-xs text-slate-500 dark:text-slate-400">
                        {formatNativeCurrency(fxMetrics.amt, fxFrom)} equals
                      </div>
                      <div className="text-2xl font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400 mt-1">
                        {formatNativeCurrency(fxMetrics.converted, fxMetrics.toCurrency)}
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => pushToCalculator(fxMetrics.converted)}
                        className="px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg cursor-pointer"
                      >
                        Copy to Keypad
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {/* TOOL 4: COMPOUND INTEREST & INVESTMENT GROWTH */}
              {businessTool === 'compound' && (
                <div className="space-y-5">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      Compound Growth &amp; Investment Calculator
                    </h3>
                    <div className="flex items-center p-0.5 bg-slate-100 dark:bg-slate-800 rounded-lg">
                      {(['USD', 'TZS'] as const).map((c) => (
                        <button
                          key={c}
                          type="button"
                          onClick={() => setCompCurrency(c)}
                          className={`px-2.5 py-1 text-xs font-semibold rounded-md cursor-pointer ${
                            compCurrency === c
                              ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100 shadow-xs'
                              : 'text-slate-500 dark:text-slate-400'
                          }`}
                        >
                          {c}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                    <div>
                      <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                        Starting Capital ({compCurrency})
                      </label>
                      <input
                        type="number"
                        min="0"
                        step="any"
                        value={compPrincipal}
                        onChange={(e) => setCompPrincipal(e.target.value)}
                        className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-200 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                        Monthly Addition ({compCurrency})
                      </label>
                      <input
                        type="number"
                        min="0"
                        step="any"
                        value={compMonthly}
                        onChange={(e) => setCompMonthly(e.target.value)}
                        className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-200 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                        Annual Return (%)
                      </label>
                      <input
                        type="number"
                        min="0"
                        step="0.25"
                        value={compRatePct}
                        onChange={(e) => setCompRatePct(e.target.value)}
                        className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-200 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                        Duration (Years)
                      </label>
                      <input
                        type="number"
                        min="1"
                        max="80"
                        value={compYears}
                        onChange={(e) => setCompYears(e.target.value)}
                        className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-200 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                        Compounding Frequency
                      </label>
                      <div className="grid grid-cols-3 gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
                        {(
                          [
                            { val: 12, label: 'Monthly' },
                            { val: 4, label: 'Quarterly' },
                            { val: 1, label: 'Annually' },
                          ] as const
                        ).map((opt) => (
                          <button
                            key={opt.val}
                            type="button"
                            onClick={() => setCompFreq(opt.val)}
                            className={`py-1.5 text-xs font-medium rounded-md cursor-pointer ${
                              compFreq === opt.val
                                ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100 shadow-xs'
                                : 'text-slate-600 dark:text-slate-400'
                            }`}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 p-4 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800">
                    <div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        Projected Future Value
                      </div>
                      <div className="text-base font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400 mt-1">
                        {formatNativeCurrency(compMetrics.futureValue, compCurrency)}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        Total Contributed
                      </div>
                      <div className="text-base font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-1">
                        {formatNativeCurrency(compMetrics.totalContributed, compCurrency)}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        Compound Earnings
                      </div>
                      <div className="text-base font-bold font-mono tabular-nums text-blue-700 dark:text-blue-400 mt-1">
                        {formatNativeCurrency(compMetrics.totalGain, compCurrency)}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        Total Return (ROI)
                      </div>
                      <div className="text-base font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-1">
                        +{compMetrics.roiPct.toFixed(1)}%
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* TOOL 5: LOAN / EMI PAYMENT CALCULATOR */}
              {businessTool === 'loan' && (
                <div className="space-y-5">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      Business Loan &amp; Installment (EMI) Calculator
                    </h3>
                    <div className="flex items-center p-0.5 bg-slate-100 dark:bg-slate-800 rounded-lg">
                      {(['USD', 'TZS'] as const).map((c) => (
                        <button
                          key={c}
                          type="button"
                          onClick={() => setLoanCurrency(c)}
                          className={`px-2.5 py-1 text-xs font-semibold rounded-md cursor-pointer ${
                            loanCurrency === c
                              ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100 shadow-xs'
                              : 'text-slate-500 dark:text-slate-400'
                          }`}
                        >
                          {c}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <div>
                      <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                        Loan Principal ({loanCurrency})
                      </label>
                      <input
                        type="number"
                        min="0"
                        step="any"
                        value={loanPrincipal}
                        onChange={(e) => setLoanPrincipal(e.target.value)}
                        className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-200 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                        Annual Interest Rate (APR %)
                      </label>
                      <input
                        type="number"
                        min="0"
                        step="0.25"
                        value={loanAprPct}
                        onChange={(e) => setLoanAprPct(e.target.value)}
                        className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-200 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                        Term (Months)
                      </label>
                      <input
                        type="number"
                        min="1"
                        max="600"
                        value={loanMonths}
                        onChange={(e) => setLoanMonths(e.target.value)}
                        className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-200 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 p-4 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800">
                    <div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        Monthly Installment (EMI)
                      </div>
                      <div className="text-lg font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400 mt-1">
                        {formatNativeCurrency(loanMetrics.monthlyPayment, loanCurrency)}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        Total Interest Cost
                      </div>
                      <div className="text-base font-bold font-mono tabular-nums text-amber-700 dark:text-amber-400 mt-1">
                        {formatNativeCurrency(loanMetrics.totalInterest, loanCurrency)}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        Total Repayment ({loanMetrics.months} mo)
                      </div>
                      <div className="text-base font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-1">
                        {formatNativeCurrency(loanMetrics.totalRepayment, loanCurrency)}
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-2.5">
                    <button
                      type="button"
                      onClick={() => pushToCalculator(loanMetrics.monthlyPayment)}
                      className="px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg cursor-pointer"
                    >
                      Copy Monthly EMI to Keypad
                    </button>
                  </div>
                </div>
              )}

              {/* TOOL 6: REVENUE & TITHE SPLIT */}
              {businessTool === 'split' && (
                <div className="space-y-5">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      Revenue Allocation &amp; Tithe Split Calculator
                    </h3>
                    <div className="flex items-center p-0.5 bg-slate-100 dark:bg-slate-800 rounded-lg">
                      {(['USD', 'TZS'] as const).map((c) => (
                        <button
                          key={c}
                          type="button"
                          onClick={() => setSplitCurrency(c)}
                          className={`px-2.5 py-1 text-xs font-semibold rounded-md cursor-pointer ${
                            splitCurrency === c
                              ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100 shadow-xs'
                              : 'text-slate-500 dark:text-slate-400'
                          }`}
                        >
                          {c}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
                    <div>
                      <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                        Gross Revenue ({splitCurrency})
                      </label>
                      <input
                        type="number"
                        min="0"
                        step="any"
                        value={splitGross}
                        onChange={(e) => setSplitGross(e.target.value)}
                        className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-200 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                        Tithe (%)
                      </label>
                      <input
                        type="number"
                        min="0"
                        max="100"
                        step="0.5"
                        value={splitTithePct}
                        onChange={(e) => setSplitTithePct(e.target.value)}
                        className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-200 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                        Savings (%)
                      </label>
                      <input
                        type="number"
                        min="0"
                        max="100"
                        step="0.5"
                        value={splitSavingPct}
                        onChange={(e) => setSplitSavingPct(e.target.value)}
                        className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-200 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                        Reinvestment (%)
                      </label>
                      <input
                        type="number"
                        min="0"
                        max="100"
                        step="0.5"
                        value={splitReinvestPct}
                        onChange={(e) => setSplitReinvestPct(e.target.value)}
                        className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-200 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 p-4 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800">
                    <div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        Tithe ({splitTithePct || 0}%)
                      </div>
                      <div className="text-base font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400 mt-1">
                        {formatNativeCurrency(splitMetrics.titheAmt, splitCurrency)}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        Savings ({splitSavingPct || 0}%)
                      </div>
                      <div className="text-base font-bold font-mono tabular-nums text-blue-700 dark:text-blue-400 mt-1">
                        {formatNativeCurrency(splitMetrics.savingAmt, splitCurrency)}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        Reinvest ({splitReinvestPct || 0}%)
                      </div>
                      <div className="text-base font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-1">
                        {formatNativeCurrency(splitMetrics.reinvestAmt, splitCurrency)}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        Operating ({splitMetrics.operatingPct.toFixed(1)}%)
                      </div>
                      <div
                        className={`text-base font-bold font-mono tabular-nums mt-1 ${
                          splitMetrics.overAllocated
                            ? 'text-rose-700 dark:text-rose-400'
                            : 'text-slate-900 dark:text-slate-100'
                        }`}
                      >
                        {formatNativeCurrency(splitMetrics.operatingAmt, splitCurrency)}
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        sendAmountToJournal('tithe', splitMetrics.titheAmt, splitCurrency)
                      }
                      disabled={splitMetrics.titheAmt <= 0}
                      className="px-3 py-1.5 text-xs font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 disabled:opacity-40 cursor-pointer"
                    >
                      + Log Tithe
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        sendAmountToJournal('saving', splitMetrics.savingAmt, splitCurrency)
                      }
                      disabled={splitMetrics.savingAmt <= 0}
                      className="px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg disabled:opacity-40 cursor-pointer"
                    >
                      + Log Savings
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        sendAmountToJournal(
                          'investment',
                          splitMetrics.reinvestAmt,
                          splitCurrency
                        )
                      }
                      disabled={splitMetrics.reinvestAmt <= 0}
                      className="px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg disabled:opacity-40 cursor-pointer"
                    >
                      + Log Reinvestment
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
