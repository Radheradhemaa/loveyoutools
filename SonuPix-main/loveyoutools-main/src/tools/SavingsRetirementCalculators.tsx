import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  Award,
  Briefcase,
  CheckCircle2,
  Landmark,
  PiggyBank,
  ShieldCheck,
  TrendingUp,
} from 'lucide-react';
import {
  CsvActionButton,
  CurrencyCode,
  CurrencyToggle,
  DonutBreakdown,
  SliderField,
  downloadCsv,
  formatMoney,
} from './calculatorShared';

export default function SavingsRetirementCalculators({ toolId }: { toolId: string }) {
  switch (toolId) {
    case 'fd-calculator':
      return <FdCalculator />;
    case 'rd-calculator':
      return <RdCalculator />;
    case 'ppf-calculator':
      return <PpfCalculator />;
    case 'epf-calculator':
      return <EpfCalculator />;
    case 'gratuity-calculator':
      return <GratuityCalculator />;
    default:
      return <FdCalculator />;
  }
}

/* ============================================================================
 * 1. FIXED DEPOSIT (FD) CALCULATOR
 * ============================================================================ */
function FdCalculator() {
  const [currency, setCurrency] = useState<CurrencyCode>('INR');
  const [principal, setPrincipal] = useState(200000);
  const [rate, setRate] = useState(7.25);
  const [seniorCitizen, setSeniorCitizen] = useState(false);
  const [years, setYears] = useState(3);
  const [months, setMonths] = useState(0);
  const [days, setDays] = useState(0);
  const [compounding, setCompounding] = useState<'4' | '12' | '2' | '1' | 'simple'>('4');
  const [payoutMode, setPayoutMode] = useState<'cumulative' | 'monthly' | 'quarterly'>('cumulative');
  const [taxSlab, setTaxSlab] = useState(0);
  const [inflationRate, setInflationRate] = useState(5.5);

  const effectiveRate = rate + (seniorCitizen ? 0.5 : 0);
  const totalYears = years + months / 12 + days / 365;

  const calc = useMemo(() => {
    const r = effectiveRate / 100;
    const t = Math.max(0.01, totalYears);
    let maturity = principal;
    let periodicPayout = 0;

    if (payoutMode === 'monthly') {
      periodicPayout = (principal * r) / 12;
      maturity = principal + principal * r * t;
    } else if (payoutMode === 'quarterly') {
      periodicPayout = (principal * r) / 4;
      maturity = principal + principal * r * t;
    } else if (compounding === 'simple') {
      maturity = principal * (1 + r * t);
    } else {
      const n = Number(compounding);
      maturity = principal * Math.pow(1 + r / n, n * t);
    }

    const totalInterest = Math.max(0, maturity - principal);
    const apy =
      payoutMode !== 'cumulative' || compounding === 'simple'
        ? effectiveRate
        : (Math.pow(1 + r / Number(compounding), Number(compounding)) - 1) * 100;

    const taxDeducted = totalInterest * (taxSlab / 100);
    const postTaxMaturity = maturity - taxDeducted;
    const realValue = postTaxMaturity / Math.pow(1 + inflationRate / 100, t);

    // Year-by-year schedule
    const schedule: { year: number; opening: number; interest: number; closing: number }[] = [];
    const wholeYears = Math.max(1, Math.ceil(t));
    let running = principal;
    for (let y = 1; y <= wholeYears; y++) {
      const frac = y <= Math.floor(t) ? 1 : t - Math.floor(t) || 1;
      let nextBal = running;
      if (payoutMode !== 'cumulative' || compounding === 'simple') {
        nextBal = running + principal * r * frac;
      } else {
        const n = Number(compounding);
        nextBal = running * Math.pow(1 + r / n, n * frac);
      }
      schedule.push({
        year: y,
        opening: running,
        interest: nextBal - running,
        closing: nextBal,
      });
      running = nextBal;
    }

    return {
      maturity,
      totalInterest,
      periodicPayout,
      apy,
      taxDeducted,
      postTaxMaturity,
      realValue,
      schedule,
    };
  }, [principal, effectiveRate, totalYears, compounding, payoutMode, taxSlab, inflationRate]);

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-5 bg-surface border border-border rounded-2xl p-4 sm:p-5 space-y-4 shadow-sm">
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-bold text-base flex items-center gap-2">
              <Landmark className="w-4 h-4 text-accent" /> Fixed Deposit Inputs
            </h3>
            <CurrencyToggle currency={currency} onChange={setCurrency} />
          </div>

          <SliderField
            label="Deposit Amount"
            value={principal}
            onChange={setPrincipal}
            min={5000}
            max={currency === 'INR' ? 5000000 : 250000}
            step={currency === 'INR' ? 5000 : 500}
            prefix={currency === 'INR' ? '₹' : '$'}
          />

          <SliderField
            label="Interest Rate (% p.a.)"
            value={rate}
            onChange={setRate}
            min={2}
            max={15}
            step={0.05}
            suffix="%"
            hint={seniorCitizen ? `Effective Senior Rate: ${effectiveRate.toFixed(2)}% p.a.` : undefined}
          />

          <label className="flex items-center justify-between gap-2 text-xs font-semibold p-2.5 rounded-xl border border-border bg-bg-secondary/40 cursor-pointer">
            <span>Senior Citizen Bonus (+0.50% p.a.)</span>
            <input
              type="checkbox"
              checked={seniorCitizen}
              onChange={(e) => setSeniorCitizen(e.target.checked)}
              className="accent-accent w-4 h-4"
            />
          </label>

          <div className="space-y-2">
            <label className="text-xs font-semibold text-text-secondary">Exact Tenure (Years / Months / Days)</label>
            <div className="grid grid-cols-3 gap-2">
              <div>
                <span className="text-[10px] text-text-muted block mb-0.5">Years</span>
                <input
                  type="number"
                  min={0}
                  max={30}
                  value={years}
                  onChange={(e) => setYears(Math.max(0, Number(e.target.value)))}
                  className="fi w-full text-xs font-bold"
                />
              </div>
              <div>
                <span className="text-[10px] text-text-muted block mb-0.5">Months</span>
                <input
                  type="number"
                  min={0}
                  max={11}
                  value={months}
                  onChange={(e) => setMonths(Math.max(0, Math.min(11, Number(e.target.value))))}
                  className="fi w-full text-xs font-bold"
                />
              </div>
              <div>
                <span className="text-[10px] text-text-muted block mb-0.5">Days</span>
                <input
                  type="number"
                  min={0}
                  max={364}
                  value={days}
                  onChange={(e) => setDays(Math.max(0, Math.min(364, Number(e.target.value))))}
                  className="fi w-full text-xs font-bold"
                />
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="fl text-xs mb-1">Payout Type</label>
              <select
                value={payoutMode}
                onChange={(e) => setPayoutMode(e.target.value as 'cumulative' | 'monthly' | 'quarterly')}
                className="fi w-full text-xs"
              >
                <option value="cumulative">Cumulative (Reinvest)</option>
                <option value="monthly">Monthly Interest</option>
                <option value="quarterly">Quarterly Interest</option>
              </select>
            </div>
            <div>
              <label className="fl text-xs mb-1">Compounding</label>
              <select
                value={compounding}
                onChange={(e) => setCompounding(e.target.value as '4' | '12' | '2' | '1' | 'simple')}
                disabled={payoutMode !== 'cumulative'}
                className="fi w-full text-xs disabled:opacity-50"
              >
                <option value="4">Quarterly (India Std)</option>
                <option value="12">Monthly</option>
                <option value="2">Half-Yearly</option>
                <option value="1">Yearly</option>
                <option value="simple">Simple Interest</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 pt-1">
            <div>
              <label className="fl text-xs mb-1">Tax Slab / TDS</label>
              <select value={taxSlab} onChange={(e) => setTaxSlab(Number(e.target.value))} className="fi w-full text-xs">
                <option value={0}>0% (No Tax)</option>
                <option value={10}>10% TDS</option>
                <option value={20}>20% Slab</option>
                <option value={30}>30% Slab</option>
              </select>
            </div>
            <div>
              <label className="fl text-xs mb-1">Inflation (% p.a.)</label>
              <input
                type="number"
                step={0.5}
                min={0}
                max={20}
                value={inflationRate}
                onChange={(e) => setInflationRate(Math.max(0, Number(e.target.value)))}
                className="fi w-full text-xs font-bold"
              />
            </div>
          </div>
        </div>

        {/* Results */}
        <div className="lg:col-span-7 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="bg-surface border border-border rounded-2xl p-4 shadow-sm">
              <div className="text-[11px] font-semibold text-text-muted">Maturity Amount</div>
              <div className="text-xl font-black text-accent mt-1">{formatMoney(calc.maturity, currency)}</div>
              <div className="text-[11px] text-text-secondary mt-0.5">APY Yield: {calc.apy.toFixed(2)}%</div>
            </div>
            <div className="bg-surface border border-border rounded-2xl p-4 shadow-sm">
              <div className="text-[11px] font-semibold text-text-muted">Total Interest Earned</div>
              <div className="text-xl font-black text-emerald-600 mt-1">{formatMoney(calc.totalInterest, currency)}</div>
              <div className="text-[11px] text-text-secondary mt-0.5">
                {payoutMode !== 'cumulative'
                  ? `${payoutMode === 'monthly' ? 'Monthly' : 'Quarterly'} Payout: ${formatMoney(calc.periodicPayout, currency)}`
                  : `Gain: ${((calc.totalInterest / Math.max(1, principal)) * 100).toFixed(1)}%`}
              </div>
            </div>
            <div className="bg-surface border border-border rounded-2xl p-4 shadow-sm">
              <div className="text-[11px] font-semibold text-text-muted">Post-Tax & Real Value</div>
              <div className="text-xl font-black text-text-primary mt-1">{formatMoney(calc.postTaxMaturity, currency)}</div>
              <div className="text-[11px] text-text-secondary mt-0.5">
                Inflation-Adj: {formatMoney(calc.realValue, currency)}
              </div>
            </div>
          </div>

          <DonutBreakdown
            primaryValue={principal}
            secondaryValue={calc.totalInterest}
            primaryLabel={`Invested (${formatMoney(principal, currency)})`}
            secondaryLabel={`Interest (${formatMoney(calc.totalInterest, currency)})`}
            centerTop="Maturity"
            centerBottom={formatMoney(calc.maturity, currency)}
          />

          <div className="bg-surface border border-border rounded-2xl p-4 shadow-sm space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h4 className="font-bold text-sm">Year-by-Year Growth Schedule</h4>
              <CsvActionButton
                onClick={() =>
                  downloadCsv(
                    'fd-schedule.csv',
                    ['Year', 'Opening Balance', 'Interest Earned', 'Closing Balance'],
                    calc.schedule.map((r) => [r.year, r.opening.toFixed(2), r.interest.toFixed(2), r.closing.toFixed(2)])
                  )
                }
              />
            </div>
            <div className="overflow-x-auto max-h-64">
              <table className="w-full text-xs text-left">
                <thead className="bg-bg-secondary text-text-secondary sticky top-0">
                  <tr>
                    <th className="p-2 rounded-l-lg">Year</th>
                    <th className="p-2">Opening</th>
                    <th className="p-2">Interest</th>
                    <th className="p-2 rounded-r-lg">Closing Balance</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {calc.schedule.map((row) => (
                    <tr key={row.year}>
                      <td className="p-2 font-bold">Year {row.year}</td>
                      <td className="p-2">{formatMoney(row.opening, currency)}</td>
                      <td className="p-2 text-emerald-600 font-semibold">+{formatMoney(row.interest, currency)}</td>
                      <td className="p-2 font-bold">{formatMoney(row.closing, currency)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

/* ============================================================================
 * 2. RECURRING DEPOSIT (RD) CALCULATOR
 * ============================================================================ */
function RdCalculator() {
  const [currency, setCurrency] = useState<CurrencyCode>('INR');
  const [mode, setMode] = useState<'maturity' | 'goal'>('maturity');
  const [monthlyDeposit, setMonthlyDeposit] = useState(5000);
  const [targetGoal, setTargetGoal] = useState(500000);
  const [rate, setRate] = useState(7.0);
  const [seniorCitizen, setSeniorCitizen] = useState(false);
  const [months, setMonths] = useState(36);
  const [taxSlab, setTaxSlab] = useState(0);

  const effectiveRate = rate + (seniorCitizen ? 0.5 : 0);

  const calc = useMemo(() => {
    const r = effectiveRate / 100;
    const qRate = r / 4;

    const computeRdForDeposit = (dep: number) => {
      let maturity = 0;
      for (let k = 0; k < months; k++) {
        const remQuarters = (months - k) / 3;
        maturity += dep * Math.pow(1 + qRate, remQuarters);
      }
      return maturity;
    };

    const unitFactor = computeRdForDeposit(1);
    const activeMonthly = mode === 'goal' ? targetGoal / Math.max(1, unitFactor) : monthlyDeposit;
    const maturity = computeRdForDeposit(activeMonthly);
    const totalDeposited = activeMonthly * months;
    const interestEarned = Math.max(0, maturity - totalDeposited);
    const postTaxMaturity = maturity - interestEarned * (taxSlab / 100);

    // Quarterly/Yearly summary
    const milestones: { year: number; deposited: number; interest: number; balance: number }[] = [];
    const totalYrs = Math.ceil(months / 12);
    for (let yr = 1; yr <= totalYrs; yr++) {
      const mCount = Math.min(months, yr * 12);
      let bal = 0;
      for (let k = 0; k < mCount; k++) {
        bal += activeMonthly * Math.pow(1 + qRate, (mCount - k) / 3);
      }
      const depSoFar = activeMonthly * mCount;
      milestones.push({
        year: yr,
        deposited: depSoFar,
        interest: Math.max(0, bal - depSoFar),
        balance: bal,
      });
    }

    return {
      activeMonthly,
      maturity,
      totalDeposited,
      interestEarned,
      postTaxMaturity,
      milestones,
    };
  }, [mode, monthlyDeposit, targetGoal, effectiveRate, months, taxSlab]);

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
      <div className="lg:col-span-5 bg-surface border border-border rounded-2xl p-4 sm:p-5 space-y-4 shadow-sm">
        <div className="flex items-center justify-between gap-2">
          <h3 className="font-bold text-base flex items-center gap-2">
            <PiggyBank className="w-4 h-4 text-accent" /> RD Settings
          </h3>
          <CurrencyToggle currency={currency} onChange={setCurrency} />
        </div>

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => setMode('maturity')}
            className={`py-2 rounded-xl border text-xs font-bold ${
              mode === 'maturity' ? 'border-accent bg-accent/10 text-accent' : 'border-border bg-bg-secondary/40'
            }`}
          >
            Calculate Maturity
          </button>
          <button
            type="button"
            onClick={() => setMode('goal')}
            className={`py-2 rounded-xl border text-xs font-bold ${
              mode === 'goal' ? 'border-accent bg-accent/10 text-accent' : 'border-border bg-bg-secondary/40'
            }`}
          >
            Target Goal Mode
          </button>
        </div>

        {mode === 'maturity' ? (
          <SliderField
            label="Monthly Deposit"
            value={monthlyDeposit}
            onChange={setMonthlyDeposit}
            min={500}
            max={currency === 'INR' ? 200000 : 10000}
            step={500}
            prefix={currency === 'INR' ? '₹' : '$'}
          />
        ) : (
          <SliderField
            label="Target Maturity Amount"
            value={targetGoal}
            onChange={setTargetGoal}
            min={10000}
            max={currency === 'INR' ? 5000000 : 500000}
            step={5000}
            prefix={currency === 'INR' ? '₹' : '$'}
          />
        )}

        <SliderField
          label="Interest Rate (% p.a.)"
          value={rate}
          onChange={setRate}
          min={2.5}
          max={14}
          step={0.05}
          suffix="%"
          hint={seniorCitizen ? `Effective Senior Rate: ${effectiveRate.toFixed(2)}% p.a. (Quarterly Compounded)` : 'Compounded Quarterly (Indian Bank Std)'}
        />

        <SliderField
          label="Tenure (Months)"
          value={months}
          onChange={setMonths}
          min={6}
          max={120}
          step={3}
          suffix="mo"
          hint={`${(months / 12).toFixed(1)} Years`}
        />

        <div className="flex flex-wrap gap-1.5">
          {[6, 12, 24, 36, 60, 120].map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => setMonths(m)}
              className={`px-2.5 py-1 rounded-lg border text-[11px] font-bold ${
                months === m ? 'border-accent bg-accent text-white' : 'border-border bg-bg-secondary'
              }`}
            >
              {m < 12 ? `${m}M` : `${m / 12}Y`}
            </button>
          ))}
        </div>

        <label className="flex items-center justify-between gap-2 text-xs font-semibold p-2.5 rounded-xl border border-border bg-bg-secondary/40 cursor-pointer">
          <span>Senior Citizen Bonus (+0.50%)</span>
          <input
            type="checkbox"
            checked={seniorCitizen}
            onChange={(e) => setSeniorCitizen(e.target.checked)}
            className="accent-accent w-4 h-4"
          />
        </label>

        <div>
          <label className="fl text-xs mb-1">Tax Slab / TDS Estimate</label>
          <select value={taxSlab} onChange={(e) => setTaxSlab(Number(e.target.value))} className="fi w-full text-xs">
            <option value={0}>0% (No Tax)</option>
            <option value={10}>10% TDS</option>
            <option value={20}>20% Slab</option>
            <option value={30}>30% Slab</option>
          </select>
        </div>
      </div>

      <div className="lg:col-span-7 space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="bg-surface border border-border rounded-2xl p-4 shadow-sm">
            <div className="text-[11px] font-semibold text-text-muted">
              {mode === 'goal' ? 'Required Monthly RD' : 'Maturity Value'}
            </div>
            <div className="text-xl font-black text-accent mt-1">
              {formatMoney(mode === 'goal' ? calc.activeMonthly : calc.maturity, currency)}
            </div>
            <div className="text-[11px] text-text-secondary mt-0.5">
              {mode === 'goal' ? `Target: ${formatMoney(targetGoal, currency)}` : `Post-Tax: ${formatMoney(calc.postTaxMaturity, currency)}`}
            </div>
          </div>
          <div className="bg-surface border border-border rounded-2xl p-4 shadow-sm">
            <div className="text-[11px] font-semibold text-text-muted">Total Deposited</div>
            <div className="text-xl font-black text-text-primary mt-1">{formatMoney(calc.totalDeposited, currency)}</div>
            <div className="text-[11px] text-text-secondary mt-0.5">{months} monthly installments</div>
          </div>
          <div className="bg-surface border border-border rounded-2xl p-4 shadow-sm">
            <div className="text-[11px] font-semibold text-text-muted">Total Interest Earned</div>
            <div className="text-xl font-black text-emerald-600 mt-1">{formatMoney(calc.interestEarned, currency)}</div>
            <div className="text-[11px] text-text-secondary mt-0.5">
              Return: {((calc.interestEarned / Math.max(1, calc.totalDeposited)) * 100).toFixed(1)}%
            </div>
          </div>
        </div>

        <DonutBreakdown
          primaryValue={calc.totalDeposited}
          secondaryValue={calc.interestEarned}
          primaryLabel={`Total Invested (${formatMoney(calc.totalDeposited, currency)})`}
          secondaryLabel={`Interest (${formatMoney(calc.interestEarned, currency)})`}
          centerTop="Maturity"
          centerBottom={formatMoney(calc.maturity, currency)}
        />

        <div className="bg-surface border border-border rounded-2xl p-4 shadow-sm space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h4 className="font-bold text-sm">Year-by-Year RD Accumulation</h4>
            <CsvActionButton
              onClick={() =>
                downloadCsv(
                  'rd-schedule.csv',
                  ['Year', 'Total Deposited', 'Interest Accrued', 'Balance'],
                  calc.milestones.map((m) => [m.year, m.deposited.toFixed(2), m.interest.toFixed(2), m.balance.toFixed(2)])
                )
              }
            />
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-bg-secondary text-text-secondary">
                <tr>
                  <th className="p-2 rounded-l-lg">Year</th>
                  <th className="p-2">Deposited</th>
                  <th className="p-2">Interest</th>
                  <th className="p-2 rounded-r-lg">Value</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {calc.milestones.map((row) => (
                  <tr key={row.year}>
                    <td className="p-2 font-bold">Year {row.year}</td>
                    <td className="p-2">{formatMoney(row.deposited, currency)}</td>
                    <td className="p-2 text-emerald-600 font-semibold">+{formatMoney(row.interest, currency)}</td>
                    <td className="p-2 font-bold">{formatMoney(row.balance, currency)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}

/* ============================================================================
 * 3. PUBLIC PROVIDENT FUND (PPF) CALCULATOR
 * ============================================================================ */
function PpfCalculator() {
  const [frequency, setFrequency] = useState<'yearly' | 'monthly' | 'quarterly'>('yearly');
  const [depositAmt, setDepositAmt] = useState(150000);
  const [tenureYears, setTenureYears] = useState(15);
  const [rate, setRate] = useState(7.1);
  const [depositTiming, setDepositTiming] = useState<'before5' | 'after5'>('before5');
  const [stepUpPct, setStepUpPct] = useState(0);

  const annualNominal =
    frequency === 'yearly' ? depositAmt : frequency === 'monthly' ? depositAmt * 12 : depositAmt * 4;
  const exceedsCap = annualNominal > 150000;

  const calc = useMemo(() => {
    const rMonthly = rate / 100 / 12;
    const rows: {
      year: number;
      opening: number;
      invested: number;
      interest: number;
      closing: number;
      loanLimit: number;
      withdrawalLimit: number;
    }[] = [];

    let balance = 0;
    let totalInvested = 0;

    for (let y = 1; y <= tenureYears; y++) {
      const opening = balance;
      const yearMult = Math.pow(1 + stepUpPct / 100, y - 1);
      // Cap eligible annual contribution at ₹1,50,000 per PPF rules
      const targetYearContribution = Math.min(150000, annualNominal * yearMult);
      let yearInterest = 0;
      let yearDeposited = 0;

      for (let m = 1; m <= 12; m++) {
        let monthDep = 0;
        if (frequency === 'yearly' && m === 1) monthDep = targetYearContribution;
        else if (frequency === 'quarterly' && (m === 1 || m === 4 || m === 7 || m === 10))
          monthDep = targetYearContribution / 4;
        else if (frequency === 'monthly') monthDep = targetYearContribution / 12;

        // PPF interest calculates on lowest balance between 5th and end of month
        const qualBal = depositTiming === 'before5' ? balance + monthDep : balance;
        yearInterest += qualBal * rMonthly;
        balance += monthDep;
        yearDeposited += monthDep;
      }

      balance += yearInterest;
      totalInvested += yearDeposited;

      // Official PPF loan (Years 3-6: 25% of balance at end of 2nd preceding year) & withdrawal (Year 7+: 50% of 4th preceding or prev year)
      const loanLimit = y >= 3 && y <= 6 && rows[y - 3] ? rows[y - 3].closing * 0.25 : 0;
      const withdrawalLimit =
        y >= 7 && rows[y - 5] && rows[y - 2]
          ? Math.min(rows[y - 5].closing, rows[y - 2].closing) * 0.5
          : 0;

      rows.push({
        year: y,
        opening,
        invested: yearDeposited,
        interest: yearInterest,
        closing: balance,
        loanLimit,
        withdrawalLimit,
      });
    }

    const totalInterest = Math.max(0, balance - totalInvested);
    return {
      maturity: balance,
      totalInvested,
      totalInterest,
      rows,
    };
  }, [annualNominal, tenureYears, rate, frequency, depositTiming, stepUpPct]);

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
      <div className="lg:col-span-5 bg-surface border border-border rounded-2xl p-4 sm:p-5 space-y-4 shadow-sm">
        <div className="flex items-center justify-between">
          <h3 className="font-bold text-base flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-accent" /> PPF Investment Plan
          </h3>
          <span className="px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-600 text-[10px] font-bold">
            EEE Tax-Free
          </span>
        </div>

        <div className="grid grid-cols-3 gap-1.5">
          {(['yearly', 'monthly', 'quarterly'] as const).map((f) => (
            <button
              key={f}
              type="button"
              onClick={() => {
                setFrequency(f);
                if (f === 'yearly') setDepositAmt(150000);
                if (f === 'monthly') setDepositAmt(12500);
                if (f === 'quarterly') setDepositAmt(37500);
              }}
              className={`py-2 rounded-xl border text-xs font-bold capitalize ${
                frequency === f ? 'border-accent bg-accent/10 text-accent' : 'border-border bg-bg-secondary/40'
              }`}
            >
              {f}
            </button>
          ))}
        </div>

        <SliderField
          label={frequency === 'yearly' ? 'Yearly Investment' : frequency === 'monthly' ? 'Monthly Investment' : 'Quarterly Investment'}
          value={depositAmt}
          onChange={setDepositAmt}
          min={500}
          max={frequency === 'yearly' ? 150000 : frequency === 'monthly' ? 12500 : 37500}
          step={500}
          prefix="₹"
          hint={`Annual Total: ${formatMoney(Math.min(150000, annualNominal), 'INR')} / ₹1,50,000 max limit`}
        />

        {exceedsCap && (
          <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-2.5 text-xs text-amber-700 dark:text-amber-300 flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>PPF deposits are capped at ₹1,50,000 per FY. Calculation uses the eligible ₹1.5L cap.</span>
          </div>
        )}

        <SliderField
          label="Tenure (15 Years + 5-Year Blocks)"
          value={tenureYears}
          onChange={setTenureYears}
          min={15}
          max={35}
          step={5}
          suffix="yrs"
        />

        <div className="flex flex-wrap gap-1.5">
          {[15, 20, 25, 30].map((yr) => (
            <button
              key={yr}
              type="button"
              onClick={() => setTenureYears(yr)}
              className={`px-2.5 py-1 rounded-lg border text-[11px] font-bold ${
                tenureYears === yr ? 'border-accent bg-accent text-white' : 'border-border bg-bg-secondary'
              }`}
            >
              {yr} Years
            </button>
          ))}
        </div>

        <SliderField
          label="PPF Interest Rate (% p.a.)"
          value={rate}
          onChange={setRate}
          min={5}
          max={10}
          step={0.1}
          suffix="%"
        />

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="fl text-xs mb-1">Deposit Timing</label>
            <select
              value={depositTiming}
              onChange={(e) => setDepositTiming(e.target.value as 'before5' | 'after5')}
              className="fi w-full text-xs"
            >
              <option value="before5">On/Before 5th (Max Interest)</option>
              <option value="after5">After 5th of Month</option>
            </select>
          </div>
          <div>
            <label className="fl text-xs mb-1">Annual Step-Up (%)</label>
            <input
              type="number"
              min={0}
              max={25}
              value={stepUpPct}
              onChange={(e) => setStepUpPct(Math.max(0, Number(e.target.value)))}
              className="fi w-full text-xs font-bold"
            />
          </div>
        </div>
      </div>

      <div className="lg:col-span-7 space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="bg-surface border border-border rounded-2xl p-4 shadow-sm">
            <div className="text-[11px] font-semibold text-text-muted">Maturity Value ({tenureYears}Y)</div>
            <div className="text-xl font-black text-accent mt-1">{formatMoney(calc.maturity, 'INR')}</div>
            <div className="text-[11px] text-emerald-600 font-semibold mt-0.5">100% Tax-Free (Sec 80C)</div>
          </div>
          <div className="bg-surface border border-border rounded-2xl p-4 shadow-sm">
            <div className="text-[11px] font-semibold text-text-muted">Total Invested</div>
            <div className="text-xl font-black text-text-primary mt-1">{formatMoney(calc.totalInvested, 'INR')}</div>
            <div className="text-[11px] text-text-secondary mt-0.5">{tenureYears} financial years</div>
          </div>
          <div className="bg-surface border border-border rounded-2xl p-4 shadow-sm">
            <div className="text-[11px] font-semibold text-text-muted">Tax-Free Interest</div>
            <div className="text-xl font-black text-emerald-600 mt-1">{formatMoney(calc.totalInterest, 'INR')}</div>
            <div className="text-[11px] text-text-secondary mt-0.5">
              {(calc.maturity / Math.max(1, calc.totalInvested)).toFixed(2)}× wealth multiple
            </div>
          </div>
        </div>

        <DonutBreakdown
          primaryValue={calc.totalInvested}
          secondaryValue={calc.totalInterest}
          primaryLabel={`Invested (${formatMoney(calc.totalInvested, 'INR')})`}
          secondaryLabel={`Interest (${formatMoney(calc.totalInterest, 'INR')})`}
          centerTop="PPF Corpus"
          centerBottom={formatMoney(calc.maturity, 'INR')}
        />

        <div className="bg-surface border border-border rounded-2xl p-4 shadow-sm space-y-3">
          <div className="flex items-center justify-between">
            <h4 className="font-bold text-sm">PPF Year-by-Year & Withdrawal Eligibility</h4>
            <CsvActionButton
              onClick={() =>
                downloadCsv(
                  'ppf-projection.csv',
                  ['Year', 'Invested', 'Interest', 'Closing Balance', 'Loan Limit', 'Partial Withdrawal'],
                  calc.rows.map((r) => [
                    r.year,
                    r.invested.toFixed(0),
                    r.interest.toFixed(0),
                    r.closing.toFixed(0),
                    r.loanLimit.toFixed(0),
                    r.withdrawalLimit.toFixed(0),
                  ])
                )
              }
            />
          </div>
          <div className="overflow-x-auto max-h-64">
            <table className="w-full text-xs text-left">
              <thead className="bg-bg-secondary text-text-secondary sticky top-0">
                <tr>
                  <th className="p-2 rounded-l-lg">Year</th>
                  <th className="p-2">Deposited</th>
                  <th className="p-2">Interest</th>
                  <th className="p-2">Closing</th>
                  <th className="p-2 rounded-r-lg">Loan / Withdraw</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {calc.rows.map((r) => (
                  <tr key={r.year}>
                    <td className="p-2 font-bold">Yr {r.year}</td>
                    <td className="p-2">{formatMoney(r.invested, 'INR')}</td>
                    <td className="p-2 text-emerald-600 font-semibold">+{formatMoney(r.interest, 'INR')}</td>
                    <td className="p-2 font-bold">{formatMoney(r.closing, 'INR')}</td>
                    <td className="p-2 text-[11px] text-text-muted">
                      {r.loanLimit > 0
                        ? `Loan: ${formatMoney(r.loanLimit, 'INR')}`
                        : r.withdrawalLimit > 0
                          ? `Withdraw: ${formatMoney(r.withdrawalLimit, 'INR')}`
                          : 'Lock-in'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}

/* ============================================================================
 * 4. EMPLOYEES' PROVIDENT FUND (EPF) CALCULATOR
 * ============================================================================ */
function EpfCalculator() {
  const [currentAge, setCurrentAge] = useState(28);
  const [retireAge, setRetireAge] = useState(58);
  const [basicSalary, setBasicSalary] = useState(45000);
  const [empPct, setEmpPct] = useState(12);
  const [vpfPct, setVpfPct] = useState(0);
  const [annualInc, setAnnualInc] = useState(6);
  const [currentBalance, setCurrentBalance] = useState(150000);
  const [epfRate, setEpfRate] = useState(8.25);
  const [capEpsAt15k, setCapEpsAt15k] = useState(true);

  const calc = useMemo(() => {
    const yearsLeft = Math.max(1, retireAge - currentAge);
    const monthlyRate = epfRate / 100 / 12;

    let balance = currentBalance;
    let totalEmp = 0;
    let totalEmplrEpf = 0;
    let totalEps = 0;
    let salary = basicSalary;
    const schedule: { age: number; salary: number; empYear: number; emplrYear: number; interest: number; balance: number }[] = [];

    for (let y = 0; y < yearsLeft; y++) {
      let yearInterest = 0;
      let empYear = 0;
      let emplrYear = 0;

      for (let m = 1; m <= 12; m++) {
        const empShare = salary * ((empPct + vpfPct) / 100);
        const totalEmplr = salary * 0.12;
        const epsWage = capEpsAt15k ? Math.min(15000, salary) : salary;
        const epsShare = epsWage * 0.0833;
        const emplrEpf = Math.max(0, totalEmplr - epsShare);

        balance += empShare + emplrEpf;
        yearInterest += balance * monthlyRate;

        empYear += empShare;
        emplrYear += emplrEpf;
        totalEmp += empShare;
        totalEmplrEpf += emplrEpf;
        totalEps += epsShare;
      }

      balance += yearInterest;
      schedule.push({
        age: currentAge + y + 1,
        salary,
        empYear,
        emplrYear,
        interest: yearInterest,
        balance,
      });

      salary = salary * (1 + annualInc / 100);
    }

    const totalInterest = Math.max(0, balance - currentBalance - totalEmp - totalEmplrEpf);
    const finalPensionableSalary = capEpsAt15k ? Math.min(15000, salary) : Math.min(60000, salary);
    const estMonthlyEpsPension = (finalPensionableSalary * Math.min(35, yearsLeft + 2)) / 70;

    return {
      corpus: balance,
      totalEmp,
      totalEmplrEpf,
      totalEps,
      totalInterest,
      estMonthlyEpsPension,
      schedule,
    };
  }, [currentAge, retireAge, basicSalary, empPct, vpfPct, annualInc, currentBalance, epfRate, capEpsAt15k]);

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
      <div className="lg:col-span-5 bg-surface border border-border rounded-2xl p-4 sm:p-5 space-y-4 shadow-sm">
        <h3 className="font-bold text-base flex items-center gap-2">
          <Briefcase className="w-4 h-4 text-accent" /> EPF & VPF Inputs
        </h3>

        <SliderField
          label="Monthly Basic + DA Salary"
          value={basicSalary}
          onChange={setBasicSalary}
          min={10000}
          max={300000}
          step={1000}
          prefix="₹"
        />

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="fl text-xs mb-1">Current Age</label>
            <input
              type="number"
              min={18}
              max={57}
              value={currentAge}
              onChange={(e) => setCurrentAge(Math.max(18, Math.min(retireAge - 1, Number(e.target.value))))}
              className="fi w-full text-xs font-bold"
            />
          </div>
          <div>
            <label className="fl text-xs mb-1">Retirement Age</label>
            <input
              type="number"
              min={currentAge + 1}
              max={65}
              value={retireAge}
              onChange={(e) => setRetireAge(Math.max(currentAge + 1, Math.min(65, Number(e.target.value))))}
              className="fi w-full text-xs font-bold"
            />
          </div>
        </div>

        <SliderField
          label="Employee EPF (%)"
          value={empPct}
          onChange={setEmpPct}
          min={12}
          max={25}
          step={1}
          suffix="%"
        />

        <SliderField
          label="Extra Voluntary PF (VPF %)"
          value={vpfPct}
          onChange={setVpfPct}
          min={0}
          max={50}
          step={1}
          suffix="%"
        />

        <SliderField
          label="Annual Salary Increment"
          value={annualInc}
          onChange={setAnnualInc}
          min={0}
          max={20}
          step={0.5}
          suffix="%"
        />

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="fl text-xs mb-1">Existing EPF (₹)</label>
            <input
              type="number"
              min={0}
              step={10000}
              value={currentBalance}
              onChange={(e) => setCurrentBalance(Math.max(0, Number(e.target.value)))}
              className="fi w-full text-xs font-bold"
            />
          </div>
          <div>
            <label className="fl text-xs mb-1">EPF Interest (%)</label>
            <input
              type="number"
              step={0.05}
              min={6}
              max={12}
              value={epfRate}
              onChange={(e) => setEpfRate(Math.max(1, Number(e.target.value)))}
              className="fi w-full text-xs font-bold"
            />
          </div>
        </div>

        <label className="flex items-center justify-between gap-2 text-xs font-semibold p-2.5 rounded-xl border border-border bg-bg-secondary/40 cursor-pointer">
          <span>Cap Employer EPS at ₹15,000 Wage Ceiling</span>
          <input
            type="checkbox"
            checked={capEpsAt15k}
            onChange={(e) => setCapEpsAt15k(e.target.checked)}
            className="accent-accent w-4 h-4"
          />
        </label>
      </div>

      <div className="lg:col-span-7 space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="bg-surface border border-border rounded-2xl p-4 shadow-sm">
            <div className="text-[11px] font-semibold text-text-muted">EPF Corpus at Age {retireAge}</div>
            <div className="text-xl font-black text-accent mt-1">{formatMoney(calc.corpus, 'INR')}</div>
            <div className="text-[11px] text-emerald-600 font-semibold mt-0.5">
              Est. EPS Pension: {formatMoney(calc.estMonthlyEpsPension, 'INR')}/mo
            </div>
          </div>
          <div className="bg-surface border border-border rounded-2xl p-4 shadow-sm">
            <div className="text-[11px] font-semibold text-text-muted">Your + Employer EPF</div>
            <div className="text-xl font-black text-text-primary mt-1">
              {formatMoney(calc.totalEmp + calc.totalEmplrEpf + currentBalance, 'INR')}
            </div>
            <div className="text-[11px] text-text-secondary mt-0.5">
              EPS Pension Fund: {formatMoney(calc.totalEps, 'INR')}
            </div>
          </div>
          <div className="bg-surface border border-border rounded-2xl p-4 shadow-sm">
            <div className="text-[11px] font-semibold text-text-muted">Total Interest Earned</div>
            <div className="text-xl font-black text-emerald-600 mt-1">{formatMoney(calc.totalInterest, 'INR')}</div>
            <div className="text-[11px] text-text-secondary mt-0.5">{retireAge - currentAge} years compounding</div>
          </div>
        </div>

        <DonutBreakdown
          primaryValue={calc.totalEmp + calc.totalEmplrEpf + currentBalance}
          secondaryValue={calc.totalInterest}
          primaryLabel={`Total Contributions (${formatMoney(calc.totalEmp + calc.totalEmplrEpf + currentBalance, 'INR')})`}
          secondaryLabel={`Interest Earned (${formatMoney(calc.totalInterest, 'INR')})`}
          centerTop={`Age ${retireAge}`}
          centerBottom={formatMoney(calc.corpus, 'INR')}
        />

        <div className="bg-surface border border-border rounded-2xl p-4 shadow-sm space-y-3">
          <div className="flex items-center justify-between">
            <h4 className="font-bold text-sm">Age-by-Age EPF Growth</h4>
            <CsvActionButton
              onClick={() =>
                downloadCsv(
                  'epf-projection.csv',
                  ['Age', 'Monthly Basic', 'Employee Year', 'Employer EPF Year', 'Interest', 'Closing Balance'],
                  calc.schedule.map((r) => [
                    r.age,
                    r.salary.toFixed(0),
                    r.empYear.toFixed(0),
                    r.emplrYear.toFixed(0),
                    r.interest.toFixed(0),
                    r.balance.toFixed(0),
                  ])
                )
              }
            />
          </div>
          <div className="overflow-x-auto max-h-64">
            <table className="w-full text-xs text-left">
              <thead className="bg-bg-secondary text-text-secondary sticky top-0">
                <tr>
                  <th className="p-2 rounded-l-lg">Age</th>
                  <th className="p-2">Basic/mo</th>
                  <th className="p-2">Annual Contrib</th>
                  <th className="p-2">Interest</th>
                  <th className="p-2 rounded-r-lg">Closing Corpus</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {calc.schedule.map((r) => (
                  <tr key={r.age}>
                    <td className="p-2 font-bold">{r.age} yrs</td>
                    <td className="p-2">{formatMoney(r.salary, 'INR')}</td>
                    <td className="p-2">{formatMoney(r.empYear + r.emplrYear, 'INR')}</td>
                    <td className="p-2 text-emerald-600 font-semibold">+{formatMoney(r.interest, 'INR')}</td>
                    <td className="p-2 font-bold">{formatMoney(r.balance, 'INR')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}

/* ============================================================================
 * 5. GRATUITY CALCULATOR (INDIA)
 * ============================================================================ */
function GratuityCalculator() {
  const [coveredUnderAct, setCoveredUnderAct] = useState(true);
  const [sector, setSector] = useState<'private' | 'govt'>('private');
  const [basicPlusDa, setBasicPlusDa] = useState(65000);
  const [years, setYears] = useState(7);
  const [months, setMonths] = useState(8);
  const [taxSlab, setTaxSlab] = useState(20);

  const calc = useMemo(() => {
    const countedYears = coveredUnderAct ? years + (months >= 6 ? 1 : 0) : years;
    const totalExactYears = years + months / 12;
    const eligible = totalExactYears >= 4.5; // Note 5-year rule (4y 240d in practice)

    const gratuity = coveredUnderAct
      ? (15 * basicPlusDa * countedYears) / 26
      : (15 * basicPlusDa * countedYears) / 30;

    const exemptionCap = sector === 'govt' ? Infinity : 2000000;
    const taxFreeAmt = Math.min(gratuity, exemptionCap);
    const taxableAmt = Math.max(0, gratuity - exemptionCap);
    const estTax = taxableAmt * (taxSlab / 100);
    const netInHand = gratuity - estTax;

    return {
      countedYears,
      eligible,
      gratuity,
      taxFreeAmt,
      taxableAmt,
      estTax,
      netInHand,
    };
  }, [coveredUnderAct, sector, basicPlusDa, years, months, taxSlab]);

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
      <div className="lg:col-span-5 bg-surface border border-border rounded-2xl p-4 sm:p-5 space-y-4 shadow-sm">
        <h3 className="font-bold text-base flex items-center gap-2">
          <Award className="w-4 h-4 text-accent" /> Gratuity Parameters
        </h3>

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => setCoveredUnderAct(true)}
            className={`py-2 px-2 rounded-xl border text-xs font-bold ${
              coveredUnderAct ? 'border-accent bg-accent/10 text-accent' : 'border-border bg-bg-secondary/40'
            }`}
          >
            Covered Under Act (15/26)
          </button>
          <button
            type="button"
            onClick={() => setCoveredUnderAct(false)}
            className={`py-2 px-2 rounded-xl border text-xs font-bold ${
              !coveredUnderAct ? 'border-accent bg-accent/10 text-accent' : 'border-border bg-bg-secondary/40'
            }`}
          >
            Not Covered (15/30)
          </button>
        </div>

        <SliderField
          label="Last Drawn Monthly Basic + DA"
          value={basicPlusDa}
          onChange={setBasicPlusDa}
          min={5000}
          max={500000}
          step={1000}
          prefix="₹"
        />

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="fl text-xs mb-1">Completed Years</label>
            <input
              type="number"
              min={0}
              max={50}
              value={years}
              onChange={(e) => setYears(Math.max(0, Number(e.target.value)))}
              className="fi w-full text-xs font-bold"
            />
          </div>
          <div>
            <label className="fl text-xs mb-1">Extra Months (0–11)</label>
            <input
              type="number"
              min={0}
              max={11}
              value={months}
              onChange={(e) => setMonths(Math.max(0, Math.min(11, Number(e.target.value))))}
              className="fi w-full text-xs font-bold"
            />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="fl text-xs mb-1">Employment Type</label>
            <select
              value={sector}
              onChange={(e) => setSector(e.target.value as 'private' | 'govt')}
              className="fi w-full text-xs"
            >
              <option value="private">Private / PSU (₹20L Exempt)</option>
              <option value="govt">Government (100% Exempt)</option>
            </select>
          </div>
          <div>
            <label className="fl text-xs mb-1">Tax Slab (if &gt; ₹20L)</label>
            <select
              value={taxSlab}
              onChange={(e) => setTaxSlab(Number(e.target.value))}
              disabled={sector === 'govt'}
              className="fi w-full text-xs disabled:opacity-50"
            >
              <option value={10}>10%</option>
              <option value={20}>20%</option>
              <option value={30}>30%</option>
            </select>
          </div>
        </div>
      </div>

      <div className="lg:col-span-7 space-y-4">
        {!calc.eligible && (
          <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-800 dark:text-amber-300 flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>
              Standard gratuity requires at least 5 years of continuous service (4 years 240 days in some rulings), except in cases of death or disability.
            </span>
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="bg-surface border border-border rounded-2xl p-4 shadow-sm">
            <div className="text-[11px] font-semibold text-text-muted">Total Gratuity Payable</div>
            <div className="text-xl font-black text-accent mt-1">{formatMoney(calc.gratuity, 'INR')}</div>
            <div className="text-[11px] text-text-secondary mt-0.5">Counted Tenure: {calc.countedYears} yrs</div>
          </div>
          <div className="bg-surface border border-border rounded-2xl p-4 shadow-sm">
            <div className="text-[11px] font-semibold text-text-muted">Tax-Free Amount</div>
            <div className="text-xl font-black text-emerald-600 mt-1">{formatMoney(calc.taxFreeAmt, 'INR')}</div>
            <div className="text-[11px] text-text-secondary mt-0.5">
              {sector === 'govt' ? '100% Sec 10(10)(i)' : 'Cap ₹20,00,000 Sec 10(10)'}
            </div>
          </div>
          <div className="bg-surface border border-border rounded-2xl p-4 shadow-sm">
            <div className="text-[11px] font-semibold text-text-muted">Net In-Hand Estimate</div>
            <div className="text-xl font-black text-text-primary mt-1">{formatMoney(calc.netInHand, 'INR')}</div>
            <div className="text-[11px] text-text-secondary mt-0.5">Est. Tax: {formatMoney(calc.estTax, 'INR')}</div>
          </div>
        </div>

        <div className="bg-surface border border-border rounded-2xl p-4 shadow-sm space-y-3">
          <h4 className="font-bold text-sm flex items-center gap-2">
            <TrendingUp className="w-4 h-4 text-accent" /> Step-by-Step Formula Breakdown
          </h4>
          <div className="rounded-xl bg-bg-secondary/60 border border-border p-3.5 text-xs space-y-2">
            <div className="flex justify-between">
              <span className="text-text-secondary">Formula Applied:</span>
              <span className="font-bold">
                (15 × Last Basic+DA × {calc.countedYears} Years) ÷ {coveredUnderAct ? 26 : 30}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-text-secondary">Month Rounding Rule:</span>
              <span className="font-semibold">
                {coveredUnderAct
                  ? months >= 6
                    ? `${years}y ${months}m rounded UP to ${calc.countedYears} years`
                    : `${years}y ${months}m rounded DOWN to ${calc.countedYears} years`
                  : `${years}y ${months}m (only completed years counted)`}
              </span>
            </div>
            <div className="flex justify-between border-t border-border pt-2">
              <span className="font-bold text-text-primary">Eligibility Status:</span>
              <span className={`font-bold flex items-center gap-1 ${calc.eligible ? 'text-emerald-600' : 'text-amber-600'}`}>
                <CheckCircle2 className="w-3.5 h-3.5" />
                {calc.eligible ? 'Eligible (5+ Year Criterion Met)' : 'Below 5-Year Minimum'}
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
