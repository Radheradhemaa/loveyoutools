import React, { useMemo, useState } from 'react';
import {
  Car,
  CheckCircle2,
  Home,
  Landmark,
  ShieldAlert,
  TrendingDown,
  Wallet,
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

interface AmortizationMonth {
  month: number;
  year: number;
  opening: number;
  emiPaid: number;
  principal: number;
  interest: number;
  prepayment: number;
  closing: number;
}

interface LoanConfig {
  title: string;
  assetLabel: string;
  defaultAssetPrice: number;
  maxAssetPrice: number;
  defaultDownPct: number;
  defaultRate: number;
  defaultYears: number;
  maxYears: number;
  showAssetDownPayment: boolean;
  showHomeTaxBenefits: boolean;
  showFlatComparison: boolean;
  showFoirCheck: boolean;
}

const LOAN_CONFIGS: Record<string, LoanConfig> = {
  'home-loan-emi-calculator': {
    title: 'Home Loan EMI Calculator',
    assetLabel: 'Property Price',
    defaultAssetPrice: 6000000,
    maxAssetPrice: 50000000,
    defaultDownPct: 20,
    defaultRate: 8.55,
    defaultYears: 20,
    maxYears: 30,
    showAssetDownPayment: true,
    showHomeTaxBenefits: true,
    showFlatComparison: false,
    showFoirCheck: true,
  },
  'car-loan-emi-calculator': {
    title: 'Car Loan EMI Calculator',
    assetLabel: 'Vehicle On-Road Price',
    defaultAssetPrice: 1200000,
    maxAssetPrice: 10000000,
    defaultDownPct: 20,
    defaultRate: 9.2,
    defaultYears: 5,
    maxYears: 8,
    showAssetDownPayment: true,
    showHomeTaxBenefits: false,
    showFlatComparison: true,
    showFoirCheck: false,
  },
  'personal-loan-emi-calculator': {
    title: 'Personal Loan EMI Calculator',
    assetLabel: 'Loan Amount',
    defaultAssetPrice: 500000,
    maxAssetPrice: 5000000,
    defaultDownPct: 0,
    defaultRate: 11.5,
    defaultYears: 3,
    maxYears: 7,
    showAssetDownPayment: false,
    showHomeTaxBenefits: false,
    showFlatComparison: true,
    showFoirCheck: true,
  },
  'loan-emi-calculator': {
    title: 'Loan EMI Calculator',
    assetLabel: 'Loan Principal',
    defaultAssetPrice: 1000000,
    maxAssetPrice: 20000000,
    defaultDownPct: 0,
    defaultRate: 9.5,
    defaultYears: 5,
    maxYears: 30,
    showAssetDownPayment: false,
    showHomeTaxBenefits: false,
    showFlatComparison: false,
    showFoirCheck: true,
  },
};

export default function LoanCalculators({ toolId }: { toolId: string }) {
  const cfg = LOAN_CONFIGS[toolId] || LOAN_CONFIGS['home-loan-emi-calculator'];
  const [currency, setCurrency] = useState<CurrencyCode>('INR');
  const [assetPrice, setAssetPrice] = useState(cfg.defaultAssetPrice);
  const [downPct, setDownPct] = useState(cfg.defaultDownPct);
  const [rate, setRate] = useState(cfg.defaultRate);
  const [tenureUnit, setTenureUnit] = useState<'years' | 'months'>('years');
  const [tenureVal, setTenureVal] = useState(cfg.defaultYears);
  const [processingFeePct, setProcessingFeePct] = useState(0.5);
  const [rateType, setRateType] = useState<'reducing' | 'flat'>('reducing');

  // Prepayments
  const [extraMonthly, setExtraMonthly] = useState(0);
  const [annualPrepay, setAnnualPrepay] = useState(0);

  // Affordability / Home Tax
  const [monthlyIncome, setMonthlyIncome] = useState(120000);
  const [existingEmis, setExistingEmis] = useState(0);
  const [taxBracketPct, setTaxBracketPct] = useState(30);

  // Schedule view
  const [scheduleGranularity, setScheduleGranularity] = useState<'yearly' | 'monthly'>('yearly');

  const downPaymentAmt = cfg.showAssetDownPayment ? Math.round((assetPrice * downPct) / 100) : 0;
  const principal = Math.max(1000, assetPrice - downPaymentAmt);
  const totalMonths = Math.max(1, tenureUnit === 'years' ? Math.round(tenureVal * 12) : Math.round(tenureVal));

  const calc = useMemo(() => {
    const rMonthly = rate / 100 / 12;

    // Standard EMI
    let baseEmi = 0;
    if (rateType === 'flat') {
      const totalFlatInt = principal * (rate / 100) * (totalMonths / 12);
      baseEmi = (principal + totalFlatInt) / totalMonths;
    } else if (rMonthly === 0) {
      baseEmi = principal / totalMonths;
    } else {
      const factor = Math.pow(1 + rMonthly, totalMonths);
      baseEmi = (principal * rMonthly * factor) / (factor - 1);
    }

    const baseTotalPayment = baseEmi * totalMonths;
    const baseTotalInterest = Math.max(0, baseTotalPayment - principal);

    // Effective reducing rate if user toggled Flat Rate comparison
    let effectiveReducingApr = rate;
    if (rateType === 'flat' && baseEmi > principal / totalMonths) {
      let lo = 0.0001;
      let hi = 1.0;
      for (let it = 0; it < 40; it++) {
        const mid = (lo + hi) / 2;
        const mRate = mid / 12;
        const f = Math.pow(1 + mRate, totalMonths);
        const testEmi = (principal * mRate * f) / (f - 1);
        if (testEmi < baseEmi) lo = mid;
        else hi = mid;
      }
      effectiveReducingApr = ((lo + hi) / 2) * 100;
    }

    // Build real amortization schedule (supports prepayments cleanly on reducing balance)
    const schedule: AmortizationMonth[] = [];
    let balance = principal;
    let prepayTotalInterest = 0;

    if (rateType === 'flat') {
      const monthlyInt = baseTotalInterest / totalMonths;
      const monthlyPrin = principal / totalMonths;
      for (let m = 1; m <= totalMonths; m++) {
        const opening = balance;
        const closing = Math.max(0, opening - monthlyPrin);
        prepayTotalInterest += monthlyInt;
        schedule.push({
          month: m,
          year: Math.ceil(m / 12),
          opening,
          emiPaid: baseEmi,
          principal: monthlyPrin,
          interest: monthlyInt,
          prepayment: 0,
          closing,
        });
        balance = closing;
      }
    } else {
      for (let m = 1; m <= totalMonths && balance > 0.5; m++) {
        const opening = balance;
        const interest = opening * rMonthly;
        let scheduledPrin = Math.min(opening, baseEmi - interest);
        const remAfterSched = Math.max(0, opening - scheduledPrin);
        const yearlyExtra = m % 12 === 0 ? annualPrepay : 0;
        const extra = Math.min(remAfterSched, extraMonthly + yearlyExtra);
        const closing = Math.max(0, opening - scheduledPrin - extra);

        prepayTotalInterest += interest;
        schedule.push({
          month: m,
          year: Math.ceil(m / 12),
          opening,
          emiPaid: scheduledPrin + interest,
          principal: scheduledPrin,
          interest,
          prepayment: extra,
          closing,
        });
        balance = closing;
      }
    }

    const actualMonths = schedule.length;
    const monthsSaved = Math.max(0, totalMonths - actualMonths);
    const interestSaved = Math.max(0, baseTotalInterest - prepayTotalInterest);
    const processingFeeAmt = (principal * processingFeePct) / 100;
    const gstOnFee = processingFeeAmt * 0.18;

    // Yearly aggregation
    const yearlyRows: {
      year: number;
      principal: number;
      interest: number;
      prepayment: number;
      endingBalance: number;
    }[] = [];
    for (const row of schedule) {
      let yrObj = yearlyRows[row.year - 1];
      if (!yrObj) {
        yrObj = {
          year: row.year,
          principal: 0,
          interest: 0,
          prepayment: 0,
          endingBalance: row.closing,
        };
        yearlyRows[row.year - 1] = yrObj;
      }
      yrObj.principal += row.principal;
      yrObj.interest += row.interest;
      yrObj.prepayment += row.prepayment;
      yrObj.endingBalance = row.closing;
    }

    // Home loan tax benefits in Year 1 (Sec 24b interest <= 2L + Sec 80C principal <= 1.5L)
    const y1 = yearlyRows[0] || { principal: 0, interest: 0, prepayment: 0 };
    const sec24bDeduction = Math.min(200000, y1.interest);
    const sec80cDeduction = Math.min(150000, y1.principal + y1.prepayment);
    const estYear1TaxSaving = (sec24bDeduction + sec80cDeduction) * (taxBracketPct / 100);

    // Affordability FOIR
    const foirPct = monthlyIncome > 0 ? ((baseEmi + existingEmis) / monthlyIncome) * 100 : 0;

    return {
      baseEmi,
      baseTotalInterest,
      prepayTotalInterest,
      totalPayableWithPrepay: principal + prepayTotalInterest,
      actualMonths,
      monthsSaved,
      interestSaved,
      effectiveReducingApr,
      processingFeeAmt,
      gstOnFee,
      schedule,
      yearlyRows,
      sec24bDeduction,
      sec80cDeduction,
      estYear1TaxSaving,
      foirPct,
    };
  }, [principal, rate, totalMonths, rateType, extraMonthly, annualPrepay, processingFeePct, taxBracketPct, monthlyIncome, existingEmis]);

  const HeaderIcon =
    toolId === 'home-loan-emi-calculator'
      ? Home
      : toolId === 'car-loan-emi-calculator'
        ? Car
        : toolId === 'personal-loan-emi-calculator'
          ? Wallet
          : Landmark;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
      {/* Left Controls */}
      <div className="lg:col-span-5 bg-surface border border-border rounded-2xl p-4 sm:p-5 space-y-4 shadow-sm">
        <div className="flex items-center justify-between gap-2">
          <h3 className="font-bold text-base flex items-center gap-2">
            <HeaderIcon className="w-4 h-4 text-accent" /> {cfg.title}
          </h3>
          <CurrencyToggle currency={currency} onChange={setCurrency} />
        </div>

        <SliderField
          label={cfg.assetLabel}
          value={assetPrice}
          onChange={setAssetPrice}
          min={currency === 'INR' ? 50000 : 1000}
          max={cfg.maxAssetPrice}
          step={currency === 'INR' ? 25000 : 1000}
          prefix={currency === 'INR' ? '₹' : '$'}
        />

        {cfg.showAssetDownPayment && (
          <SliderField
            label="Down Payment (%)"
            value={downPct}
            onChange={setDownPct}
            min={0}
            max={75}
            step={1}
            suffix="%"
            hint={`Down Payment: ${formatMoney(downPaymentAmt, currency)} • Net Loan: ${formatMoney(principal, currency)}`}
          />
        )}

        <SliderField
          label="Interest Rate (% p.a.)"
          value={rate}
          onChange={setRate}
          min={4}
          max={28}
          step={0.05}
          suffix="%"
        />

        {cfg.showFlatComparison && (
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setRateType('reducing')}
              className={`py-2 rounded-xl border text-xs font-bold ${
                rateType === 'reducing' ? 'border-accent bg-accent/10 text-accent' : 'border-border bg-bg-secondary/40'
              }`}
            >
              Reducing Balance (Std)
            </button>
            <button
              type="button"
              onClick={() => setRateType('flat')}
              className={`py-2 rounded-xl border text-xs font-bold ${
                rateType === 'flat' ? 'border-accent bg-accent/10 text-accent' : 'border-border bg-bg-secondary/40'
              }`}
            >
              Flat Dealer Rate
            </button>
          </div>
        )}

        {rateType === 'flat' && (
          <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-2.5 text-xs text-amber-700 dark:text-amber-300 flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 shrink-0" />
            <span>
              A {rate}% flat rate equals roughly <strong>{calc.effectiveReducingApr.toFixed(2)}%</strong> effective reducing interest!
            </span>
          </div>
        )}

        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <label className="text-xs font-semibold text-text-secondary">Loan Tenure</label>
            <div className="inline-flex bg-bg-secondary border border-border rounded-lg p-0.5 text-[11px] font-bold">
              <button
                type="button"
                onClick={() => {
                  if (tenureUnit === 'months') {
                    setTenureVal(Math.max(1, Math.round((tenureVal / 12) * 10) / 10));
                    setTenureUnit('years');
                  }
                }}
                className={`px-2 py-0.5 rounded ${tenureUnit === 'years' ? 'bg-surface text-accent' : 'text-text-muted'}`}
              >
                Years
              </button>
              <button
                type="button"
                onClick={() => {
                  if (tenureUnit === 'years') {
                    setTenureVal(Math.round(tenureVal * 12));
                    setTenureUnit('months');
                  }
                }}
                className={`px-2 py-0.5 rounded ${tenureUnit === 'months' ? 'bg-surface text-accent' : 'text-text-muted'}`}
              >
                Months
              </button>
            </div>
          </div>
          <SliderField
            label={tenureUnit === 'years' ? 'Tenure (Years)' : 'Tenure (Months)'}
            value={tenureVal}
            onChange={setTenureVal}
            min={tenureUnit === 'years' ? 1 : 6}
            max={tenureUnit === 'years' ? cfg.maxYears : cfg.maxYears * 12}
            step={tenureUnit === 'years' ? 1 : 3}
            suffix={tenureUnit === 'years' ? 'yrs' : 'mo'}
            hint={`${totalMonths} monthly EMIs`}
          />
        </div>

        {/* Prepayment & Extra EMI Simulator */}
        {rateType === 'reducing' && (
          <div className="rounded-xl border border-border bg-bg-secondary/35 p-3 space-y-2.5">
            <div className="text-xs font-bold flex items-center gap-1.5 text-text-primary">
              <TrendingDown className="w-3.5 h-3.5 text-emerald-600" /> Prepayment & Interest Saver
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="text-[11px] text-text-muted block mb-1">Extra Monthly</label>
                <input
                  type="number"
                  min={0}
                  step={1000}
                  value={extraMonthly}
                  onChange={(e) => setExtraMonthly(Math.max(0, Number(e.target.value)))}
                  className="fi w-full text-xs font-bold"
                />
              </div>
              <div>
                <label className="text-[11px] text-text-muted block mb-1">Annual Lump-Sum</label>
                <input
                  type="number"
                  min={0}
                  step={10000}
                  value={annualPrepay}
                  onChange={(e) => setAnnualPrepay(Math.max(0, Number(e.target.value)))}
                  className="fi w-full text-xs font-bold"
                />
              </div>
            </div>
            {(extraMonthly > 0 || annualPrepay > 0) && (
              <div className="text-[11px] font-semibold text-emerald-600">
                Saves {formatMoney(calc.interestSaved, currency)} interest & finishes {calc.monthsSaved} months early!
              </div>
            )}
          </div>
        )}

        {/* Processing fee & Affordability */}
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="fl text-xs mb-1">Processing Fee (%)</label>
            <input
              type="number"
              min={0}
              max={5}
              step={0.1}
              value={processingFeePct}
              onChange={(e) => setProcessingFeePct(Math.max(0, Number(e.target.value)))}
              className="fi w-full text-xs font-bold"
            />
          </div>
          {cfg.showHomeTaxBenefits && (
            <div>
              <label className="fl text-xs mb-1">Income Tax Slab</label>
              <select
                value={taxBracketPct}
                onChange={(e) => setTaxBracketPct(Number(e.target.value))}
                className="fi w-full text-xs"
              >
                <option value={0}>0% (New Regime)</option>
                <option value={10}>10% Slab</option>
                <option value={20}>20% Slab</option>
                <option value={30}>30% Slab</option>
              </select>
            </div>
          )}
        </div>

        {cfg.showFoirCheck && (
          <div className="rounded-xl border border-border bg-bg-secondary/35 p-3 space-y-2">
            <div className="text-xs font-bold text-text-primary">EMI Affordability (FOIR Check)</div>
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="text-[11px] text-text-muted block mb-1">Net Monthly Income</label>
                <input
                  type="number"
                  min={0}
                  step={5000}
                  value={monthlyIncome}
                  onChange={(e) => setMonthlyIncome(Math.max(0, Number(e.target.value)))}
                  className="fi w-full text-xs font-bold"
                />
              </div>
              <div>
                <label className="text-[11px] text-text-muted block mb-1">Existing EMIs</label>
                <input
                  type="number"
                  min={0}
                  step={1000}
                  value={existingEmis}
                  onChange={(e) => setExistingEmis(Math.max(0, Number(e.target.value)))}
                  className="fi w-full text-xs font-bold"
                />
              </div>
            </div>
            {monthlyIncome > 0 && (
              <div className="flex items-center justify-between text-[11px]">
                <span>Total EMI-to-Income Ratio:</span>
                <span
                  className={`font-bold ${
                    calc.foirPct <= 45 ? 'text-emerald-600' : calc.foirPct <= 60 ? 'text-amber-600' : 'text-red-500'
                  }`}
                >
                  {calc.foirPct.toFixed(1)}% ({calc.foirPct <= 45 ? 'Healthy Approval' : calc.foirPct <= 60 ? 'Moderate' : 'High Debt Load'})
                </span>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Right Summary & Schedule */}
      <div className="lg:col-span-7 space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="bg-surface border border-border rounded-2xl p-4 shadow-sm">
            <div className="text-[11px] font-semibold text-text-muted">Monthly EMI</div>
            <div className="text-xl font-black text-accent mt-1">{formatMoney(calc.baseEmi, currency)}</div>
            <div className="text-[11px] text-text-secondary mt-0.5">
              Fee + 18% GST: {formatMoney(calc.processingFeeAmt + calc.gstOnFee, currency)}
            </div>
          </div>
          <div className="bg-surface border border-border rounded-2xl p-4 shadow-sm">
            <div className="text-[11px] font-semibold text-text-muted">Total Interest Payable</div>
            <div className="text-xl font-black text-text-primary mt-1">{formatMoney(calc.prepayTotalInterest, currency)}</div>
            <div className="text-[11px] text-emerald-600 font-semibold mt-0.5">
              {calc.interestSaved > 0
                ? `Saved ${formatMoney(calc.interestSaved, currency)}`
                : `${calc.actualMonths} EMIs total`}
            </div>
          </div>
          <div className="bg-surface border border-border rounded-2xl p-4 shadow-sm">
            <div className="text-[11px] font-semibold text-text-muted">Total Payment (P + I)</div>
            <div className="text-xl font-black text-text-primary mt-1">{formatMoney(calc.totalPayableWithPrepay, currency)}</div>
            <div className="text-[11px] text-text-secondary mt-0.5">
              Principal: {formatMoney(principal, currency)}
            </div>
          </div>
        </div>

        {cfg.showHomeTaxBenefits && taxBracketPct > 0 && (
          <div className="rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-3.5 text-xs flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 font-semibold text-emerald-800 dark:text-emerald-300">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>
                Year 1 Tax Deduction Estimate: Sec 24(b) {formatMoney(calc.sec24bDeduction, currency)} + Sec 80C{' '}
                {formatMoney(calc.sec80cDeduction, currency)}
              </span>
            </div>
            <span className="font-black text-emerald-700 dark:text-emerald-300">
              Tax Saved: {formatMoney(calc.estYear1TaxSaving, currency)}/yr
            </span>
          </div>
        )}

        <DonutBreakdown
          primaryValue={principal}
          secondaryValue={calc.prepayTotalInterest}
          primaryLabel={`Loan Principal (${formatMoney(principal, currency)})`}
          secondaryLabel={`Total Interest (${formatMoney(calc.prepayTotalInterest, currency)})`}
          centerTop="Total Cost"
          centerBottom={formatMoney(calc.totalPayableWithPrepay, currency)}
        />

        <div className="bg-surface border border-border rounded-2xl p-4 shadow-sm space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <h4 className="font-bold text-sm">Amortization Schedule</h4>
              <div className="inline-flex bg-bg-secondary border border-border rounded-lg p-0.5 text-[11px] font-bold">
                <button
                  type="button"
                  onClick={() => setScheduleGranularity('yearly')}
                  className={`px-2.5 py-0.5 rounded ${
                    scheduleGranularity === 'yearly' ? 'bg-surface text-accent' : 'text-text-muted'
                  }`}
                >
                  Yearly
                </button>
                <button
                  type="button"
                  onClick={() => setScheduleGranularity('monthly')}
                  className={`px-2.5 py-0.5 rounded ${
                    scheduleGranularity === 'monthly' ? 'bg-surface text-accent' : 'text-text-muted'
                  }`}
                >
                  Monthly
                </button>
              </div>
            </div>

            <CsvActionButton
              onClick={() =>
                downloadCsv(
                  `${toolId}-schedule.csv`,
                  ['Month', 'Year', 'Opening', 'Principal', 'Interest', 'Prepayment', 'Closing Balance'],
                  calc.schedule.map((r) => [
                    r.month,
                    r.year,
                    r.opening.toFixed(2),
                    r.principal.toFixed(2),
                    r.interest.toFixed(2),
                    r.prepayment.toFixed(2),
                    r.closing.toFixed(2),
                  ])
                )
              }
            />
          </div>

          <div className="overflow-x-auto max-h-72">
            {scheduleGranularity === 'yearly' ? (
              <table className="w-full text-xs text-left">
                <thead className="bg-bg-secondary text-text-secondary sticky top-0">
                  <tr>
                    <th className="p-2 rounded-l-lg">Year</th>
                    <th className="p-2">Principal Paid</th>
                    <th className="p-2">Interest Paid</th>
                    {calc.interestSaved > 0 && <th className="p-2">Prepay</th>}
                    <th className="p-2 rounded-r-lg">Ending Balance</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {calc.yearlyRows.map((row) => (
                    <tr key={row.year}>
                      <td className="p-2 font-bold">Year {row.year}</td>
                      <td className="p-2">{formatMoney(row.principal, currency)}</td>
                      <td className="p-2 text-amber-600">{formatMoney(row.interest, currency)}</td>
                      {calc.interestSaved > 0 && <td className="p-2 text-emerald-600">{formatMoney(row.prepayment, currency)}</td>}
                      <td className="p-2 font-bold">{formatMoney(row.endingBalance, currency)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <table className="w-full text-xs text-left">
                <thead className="bg-bg-secondary text-text-secondary sticky top-0">
                  <tr>
                    <th className="p-2 rounded-l-lg">Month</th>
                    <th className="p-2">EMI</th>
                    <th className="p-2">Principal</th>
                    <th className="p-2">Interest</th>
                    <th className="p-2 rounded-r-lg">Balance</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {calc.schedule.map((row) => (
                    <tr key={row.month}>
                      <td className="p-2 font-bold">M{row.month}</td>
                      <td className="p-2">{formatMoney(row.emiPaid + row.prepayment, currency)}</td>
                      <td className="p-2">{formatMoney(row.principal + row.prepayment, currency)}</td>
                      <td className="p-2 text-amber-600">{formatMoney(row.interest, currency)}</td>
                      <td className="p-2 font-bold">{formatMoney(row.closing, currency)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
