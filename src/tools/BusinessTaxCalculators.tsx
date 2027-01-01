import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  BarChart3,
  Copy,
  Layers,
  Percent,
  Plus,
  Receipt,
  Tag,
  Trash2,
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

export default function BusinessTaxCalculators({ toolId }: { toolId: string }) {
  switch (toolId) {
    case 'gst-calculator-india':
    case 'gst-calculator':
      return <GstCalculatorIndia />;
    case 'discount-calculator':
      return <DiscountCalculator />;
    case 'profit-margin-calculator':
      return <ProfitMarginCalculator />;
    case 'break-even-calculator':
      return <BreakEvenCalculator />;
    default:
      return <GstCalculatorIndia />;
  }
}

/* ============================================================================
 * 1. GST CALCULATOR INDIA (Single + Multi-Item Invoice + CGST/SGST/IGST + Cess)
 * ============================================================================ */
interface GstLineItem {
  id: string;
  name: string;
  qty: number;
  unitPrice: number;
  discountPct: number;
  gstPct: number;
  cessPct: number;
}

const INDIA_GST_SLABS = [0, 3, 5, 12, 18, 28];

function GstCalculatorIndia() {
  const [tab, setTab] = useState<'single' | 'invoice'>('single');
  const [gstMode, setGstMode] = useState<'exclusive' | 'inclusive'>('exclusive');
  const [supplyType, setSupplyType] = useState<'intra' | 'inter'>('intra');
  const [amount, setAmount] = useState(10000);
  const [gstRate, setGstRate] = useState(18);
  const [cessRate, setCessRate] = useState(0);
  const [discountPct, setDiscountPct] = useState(0);
  const [copiedSummary, setCopiedSummary] = useState(false);

  // Invoice line items
  const [items, setItems] = useState<GstLineItem[]>([
    { id: '1', name: 'Product / Service A', qty: 2, unitPrice: 2500, discountPct: 0, gstPct: 18, cessPct: 0 },
    { id: '2', name: 'Accessory B', qty: 1, unitPrice: 1200, discountPct: 10, gstPct: 12, cessPct: 0 },
  ]);

  const singleCalc = useMemo(() => {
    const discAmt = (amount * discountPct) / 100;
    const afterDisc = Math.max(0, amount - discAmt);
    const totalTaxPct = gstRate + cessRate;

    let netAmount = 0;
    let gstAmount = 0;
    let cessAmount = 0;
    let grossAmount = 0;

    if (gstMode === 'exclusive') {
      netAmount = afterDisc;
      gstAmount = (netAmount * gstRate) / 100;
      cessAmount = (netAmount * cessRate) / 100;
      grossAmount = netAmount + gstAmount + cessAmount;
    } else {
      grossAmount = afterDisc;
      netAmount = totalTaxPct > 0 ? grossAmount / (1 + totalTaxPct / 100) : grossAmount;
      gstAmount = (netAmount * gstRate) / 100;
      cessAmount = (netAmount * cessRate) / 100;
    }

    const cgst = supplyType === 'intra' ? gstAmount / 2 : 0;
    const sgst = supplyType === 'intra' ? gstAmount / 2 : 0;
    const igst = supplyType === 'inter' ? gstAmount : 0;

    return {
      discAmt,
      netAmount,
      gstAmount,
      cessAmount,
      grossAmount,
      cgst,
      sgst,
      igst,
    };
  }, [amount, discountPct, gstRate, cessRate, gstMode, supplyType]);

  const invoiceCalc = useMemo(() => {
    let subtotalNet = 0;
    let totalGst = 0;
    let totalCess = 0;
    let grandTotal = 0;

    const computed = items.map((it) => {
      const lineRaw = it.qty * it.unitPrice;
      const lineAfterDisc = lineRaw * (1 - it.discountPct / 100);
      const totalRate = it.gstPct + it.cessPct;
      const net = gstMode === 'exclusive' ? lineAfterDisc : lineAfterDisc / (1 + totalRate / 100);
      const gst = (net * it.gstPct) / 100;
      const cess = (net * it.cessPct) / 100;
      const total = net + gst + cess;

      subtotalNet += net;
      totalGst += gst;
      totalCess += cess;
      grandTotal += total;
      return { ...it, net, gst, cess, total };
    });

    return {
      rows: computed,
      subtotalNet,
      totalGst,
      cgst: supplyType === 'intra' ? totalGst / 2 : 0,
      sgst: supplyType === 'intra' ? totalGst / 2 : 0,
      igst: supplyType === 'inter' ? totalGst : 0,
      totalCess,
      grandTotal,
    };
  }, [items, gstMode, supplyType]);

  const copySummary = () => {
    const lines =
      tab === 'single'
        ? [
            `GST Mode: ${gstMode === 'exclusive' ? 'Exclusive (Add GST)' : 'Inclusive (Remove GST)'}`,
            `Taxable Value: ${formatMoney(singleCalc.netAmount, 'INR', 2)}`,
            supplyType === 'intra'
              ? `CGST (${gstRate / 2}%): ${formatMoney(singleCalc.cgst, 'INR', 2)} | SGST (${gstRate / 2}%): ${formatMoney(singleCalc.sgst, 'INR', 2)}`
              : `IGST (${gstRate}%): ${formatMoney(singleCalc.igst, 'INR', 2)}`,
            ...(singleCalc.cessAmount > 0 ? [`Cess (${cessRate}%): ${formatMoney(singleCalc.cessAmount, 'INR', 2)}`] : []),
            `Grand Total: ${formatMoney(singleCalc.grossAmount, 'INR', 2)}`,
          ]
        : [
            `GST Invoice Summary (${items.length} items)`,
            `Taxable Value: ${formatMoney(invoiceCalc.subtotalNet, 'INR', 2)}`,
            supplyType === 'intra'
              ? `CGST: ${formatMoney(invoiceCalc.cgst, 'INR', 2)} | SGST: ${formatMoney(invoiceCalc.sgst, 'INR', 2)}`
              : `IGST: ${formatMoney(invoiceCalc.igst, 'INR', 2)}`,
            `Grand Total: ${formatMoney(invoiceCalc.grandTotal, 'INR', 2)}`,
          ];
    void navigator.clipboard?.writeText(lines.join('\n'));
    setCopiedSummary(true);
    setTimeout(() => setCopiedSummary(false), 1800);
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 bg-surface border border-border rounded-2xl p-3 shadow-sm">
        <div className="inline-flex bg-bg-secondary border border-border rounded-xl p-0.5 text-xs font-bold">
          <button
            type="button"
            onClick={() => setTab('single')}
            className={`px-3 py-1.5 rounded-lg ${tab === 'single' ? 'bg-accent text-white' : 'text-text-secondary'}`}
          >
            Quick GST Calculator
          </button>
          <button
            type="button"
            onClick={() => setTab('invoice')}
            className={`px-3 py-1.5 rounded-lg ${tab === 'invoice' ? 'bg-accent text-white' : 'text-text-secondary'}`}
          >
            Multi-Item GST Bill ({items.length})
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex bg-bg-secondary border border-border rounded-xl p-0.5 text-xs font-bold">
            <button
              type="button"
              onClick={() => setGstMode('exclusive')}
              className={`px-2.5 py-1 rounded-lg ${gstMode === 'exclusive' ? 'bg-surface text-accent shadow-xs' : 'text-text-muted'}`}
            >
              Add GST (Excl.)
            </button>
            <button
              type="button"
              onClick={() => setGstMode('inclusive')}
              className={`px-2.5 py-1 rounded-lg ${gstMode === 'inclusive' ? 'bg-surface text-accent shadow-xs' : 'text-text-muted'}`}
            >
              Remove GST (Incl.)
            </button>
          </div>

          <div className="inline-flex bg-bg-secondary border border-border rounded-xl p-0.5 text-xs font-bold">
            <button
              type="button"
              onClick={() => setSupplyType('intra')}
              className={`px-2.5 py-1 rounded-lg ${supplyType === 'intra' ? 'bg-surface text-accent shadow-xs' : 'text-text-muted'}`}
            >
              Intra-State (CGST+SGST)
            </button>
            <button
              type="button"
              onClick={() => setSupplyType('inter')}
              className={`px-2.5 py-1 rounded-lg ${supplyType === 'inter' ? 'bg-surface text-accent shadow-xs' : 'text-text-muted'}`}
            >
              Inter-State (IGST)
            </button>
          </div>
        </div>
      </div>

      {tab === 'single' ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-5 bg-surface border border-border rounded-2xl p-4 sm:p-5 space-y-4 shadow-sm">
            <h3 className="font-bold text-base flex items-center gap-2">
              <Receipt className="w-4 h-4 text-accent" /> GST Amount & Tax Slab
            </h3>

            <SliderField
              label={gstMode === 'exclusive' ? 'Net Base Amount (Before GST)' : 'Total Bill Amount (Incl. GST)'}
              value={amount}
              onChange={setAmount}
              min={100}
              max={1000000}
              step={100}
              prefix="₹"
            />

            <div className="space-y-1.5">
              <label className="fl text-xs">Indian GST Slab Rate (%)</label>
              <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5">
                {INDIA_GST_SLABS.map((slab) => (
                  <button
                    key={slab}
                    type="button"
                    onClick={() => setGstRate(slab)}
                    className={`py-2 rounded-xl border text-xs font-bold ${
                      gstRate === slab ? 'border-accent bg-accent text-white' : 'border-border bg-bg-secondary/50'
                    }`}
                  >
                    {slab}%
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2.5">
              <div>
                <label className="fl text-[11px] mb-1">Custom GST %</label>
                <input
                  type="number"
                  min={0}
                  max={100}
                  step={0.25}
                  value={gstRate}
                  onChange={(e) => setGstRate(Math.max(0, Number(e.target.value)))}
                  className="fi w-full text-xs font-bold"
                />
              </div>
              <div>
                <label className="fl text-[11px] mb-1">Cess %</label>
                <input
                  type="number"
                  min={0}
                  max={100}
                  step={1}
                  value={cessRate}
                  onChange={(e) => setCessRate(Math.max(0, Number(e.target.value)))}
                  className="fi w-full text-xs font-bold"
                />
              </div>
              <div>
                <label className="fl text-[11px] mb-1">Discount %</label>
                <input
                  type="number"
                  min={0}
                  max={99}
                  step={1}
                  value={discountPct}
                  onChange={(e) => setDiscountPct(Math.max(0, Math.min(99, Number(e.target.value))))}
                  className="fi w-full text-xs font-bold"
                />
              </div>
            </div>
          </div>

          <div className="lg:col-span-7 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="bg-surface border border-border rounded-2xl p-4 shadow-sm">
                <div className="text-[11px] font-semibold text-text-muted">Taxable Value (Excl. GST)</div>
                <div className="text-xl font-black text-text-primary mt-1">
                  {formatMoney(singleCalc.netAmount, 'INR', 2)}
                </div>
                {singleCalc.discAmt > 0 && (
                  <div className="text-[11px] text-emerald-600 mt-0.5">
                    Discount saved: {formatMoney(singleCalc.discAmt, 'INR', 2)}
                  </div>
                )}
              </div>
              <div className="bg-surface border border-border rounded-2xl p-4 shadow-sm">
                <div className="text-[11px] font-semibold text-text-muted">Total GST + Cess</div>
                <div className="text-xl font-black text-amber-600 mt-1">
                  {formatMoney(singleCalc.gstAmount + singleCalc.cessAmount, 'INR', 2)}
                </div>
                <div className="text-[11px] text-text-secondary mt-0.5">
                  {supplyType === 'intra'
                    ? `CGST ${gstRate / 2}% + SGST ${gstRate / 2}%`
                    : `IGST ${gstRate}%`}
                </div>
              </div>
              <div className="bg-surface border border-border rounded-2xl p-4 shadow-sm">
                <div className="text-[11px] font-semibold text-text-muted">Final Invoice Total</div>
                <div className="text-xl font-black text-accent mt-1">
                  {formatMoney(singleCalc.grossAmount, 'INR', 2)}
                </div>
                <div className="text-[11px] text-text-secondary mt-0.5">
                  {gstMode === 'exclusive' ? 'Added on top of base' : 'Extracted from gross'}
                </div>
              </div>
            </div>

            <div className="bg-surface border border-border rounded-2xl p-4 shadow-sm space-y-3">
              <div className="flex items-center justify-between">
                <h4 className="font-bold text-sm">Tax Split Breakdown</h4>
                <button type="button" onClick={copySummary} className="btn bs px-3 py-1.5 text-xs gap-1.5">
                  <Copy className="w-3.5 h-3.5" /> {copiedSummary ? 'Copied!' : 'Copy Summary'}
                </button>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
                <div className="rounded-xl bg-bg-secondary/50 border border-border p-3">
                  <div className="text-text-muted text-[11px]">Taxable Value</div>
                  <div className="font-bold mt-0.5">{formatMoney(singleCalc.netAmount, 'INR', 2)}</div>
                </div>
                {supplyType === 'intra' ? (
                  <>
                    <div className="rounded-xl bg-bg-secondary/50 border border-border p-3">
                      <div className="text-text-muted text-[11px]">CGST ({gstRate / 2}%)</div>
                      <div className="font-bold mt-0.5 text-amber-600">{formatMoney(singleCalc.cgst, 'INR', 2)}</div>
                    </div>
                    <div className="rounded-xl bg-bg-secondary/50 border border-border p-3">
                      <div className="text-text-muted text-[11px]">SGST ({gstRate / 2}%)</div>
                      <div className="font-bold mt-0.5 text-amber-600">{formatMoney(singleCalc.sgst, 'INR', 2)}</div>
                    </div>
                  </>
                ) : (
                  <div className="rounded-xl bg-bg-secondary/50 border border-border p-3 col-span-2">
                    <div className="text-text-muted text-[11px]">IGST ({gstRate}%)</div>
                    <div className="font-bold mt-0.5 text-amber-600">{formatMoney(singleCalc.igst, 'INR', 2)}</div>
                  </div>
                )}
                <div className="rounded-xl bg-accent/10 border border-accent/25 p-3">
                  <div className="text-accent text-[11px] font-semibold">
                    {cessRate > 0 ? `Cess (${cessRate}%)` : 'Gross Total'}
                  </div>
                  <div className="font-black mt-0.5 text-accent">
                    {formatMoney(cessRate > 0 ? singleCalc.cessAmount : singleCalc.grossAmount, 'INR', 2)}
                  </div>
                </div>
              </div>
            </div>

            <DonutBreakdown
              primaryValue={singleCalc.netAmount}
              secondaryValue={singleCalc.gstAmount + singleCalc.cessAmount}
              primaryLabel={`Taxable Net (${formatMoney(singleCalc.netAmount, 'INR', 2)})`}
              secondaryLabel={`GST + Cess (${formatMoney(singleCalc.gstAmount + singleCalc.cessAmount, 'INR', 2)})`}
              secondaryColor="#f59e0b"
              centerTop="Total"
              centerBottom={formatMoney(singleCalc.grossAmount, 'INR', 0)}
            />
          </div>
        </div>
      ) : (
        /* Multi-Item GST Bill */
        <div className="bg-surface border border-border rounded-2xl p-4 sm:p-5 shadow-sm space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-bold text-base">Multi-Item GST Invoice Calculator</h3>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  setItems((prev) => [
                    ...prev,
                    {
                      id: String(Date.now()),
                      name: `Item ${prev.length + 1}`,
                      qty: 1,
                      unitPrice: 1000,
                      discountPct: 0,
                      gstPct: 18,
                      cessPct: 0,
                    },
                  ])
                }
                className="btn bp px-3 py-1.5 text-xs gap-1.5"
              >
                <Plus className="w-3.5 h-3.5" /> Add Item
              </button>
              <CsvActionButton
                label="Export GST Bill"
                onClick={() =>
                  downloadCsv(
                    'gst-invoice.csv',
                    ['Item', 'Qty', 'Unit Price', 'Discount %', 'GST %', 'Taxable Value', 'GST Amount', 'Total'],
                    invoiceCalc.rows.map((r) => [
                      r.name,
                      r.qty,
                      r.unitPrice,
                      r.discountPct,
                      r.gstPct,
                      r.net.toFixed(2),
                      (r.gst + r.cess).toFixed(2),
                      r.total.toFixed(2),
                    ])
                  )
                }
              />
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left min-w-[640px]">
              <thead className="bg-bg-secondary text-text-secondary">
                <tr>
                  <th className="p-2 rounded-l-lg">Description</th>
                  <th className="p-2 w-20">Qty</th>
                  <th className="p-2 w-28">Rate (₹)</th>
                  <th className="p-2 w-20">Disc %</th>
                  <th className="p-2 w-24">GST %</th>
                  <th className="p-2">Taxable</th>
                  <th className="p-2">Tax</th>
                  <th className="p-2">Total</th>
                  <th className="p-2 rounded-r-lg w-10"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {invoiceCalc.rows.map((row, idx) => (
                  <tr key={row.id}>
                    <td className="p-1.5">
                      <input
                        type="text"
                        value={row.name}
                        onChange={(e) =>
                          setItems((prev) => prev.map((it, i) => (i === idx ? { ...it, name: e.target.value } : it)))
                        }
                        className="fi w-full text-xs py-1"
                      />
                    </td>
                    <td className="p-1.5">
                      <input
                        type="number"
                        min={1}
                        value={row.qty}
                        onChange={(e) =>
                          setItems((prev) =>
                            prev.map((it, i) => (i === idx ? { ...it, qty: Math.max(1, Number(e.target.value)) } : it))
                          )
                        }
                        className="fi w-full text-xs py-1"
                      />
                    </td>
                    <td className="p-1.5">
                      <input
                        type="number"
                        min={0}
                        value={row.unitPrice}
                        onChange={(e) =>
                          setItems((prev) =>
                            prev.map((it, i) =>
                              i === idx ? { ...it, unitPrice: Math.max(0, Number(e.target.value)) } : it
                            )
                          )
                        }
                        className="fi w-full text-xs py-1"
                      />
                    </td>
                    <td className="p-1.5">
                      <input
                        type="number"
                        min={0}
                        max={99}
                        value={row.discountPct}
                        onChange={(e) =>
                          setItems((prev) =>
                            prev.map((it, i) =>
                              i === idx ? { ...it, discountPct: Math.max(0, Math.min(99, Number(e.target.value))) } : it
                            )
                          )
                        }
                        className="fi w-full text-xs py-1"
                      />
                    </td>
                    <td className="p-1.5">
                      <select
                        value={row.gstPct}
                        onChange={(e) =>
                          setItems((prev) =>
                            prev.map((it, i) => (i === idx ? { ...it, gstPct: Number(e.target.value) } : it))
                          )
                        }
                        className="fi w-full text-xs py-1"
                      >
                        {INDIA_GST_SLABS.map((s) => (
                          <option key={s} value={s}>
                            {s}%
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="p-2 font-medium">{formatMoney(row.net, 'INR', 2)}</td>
                    <td className="p-2 text-amber-600">{formatMoney(row.gst + row.cess, 'INR', 2)}</td>
                    <td className="p-2 font-bold">{formatMoney(row.total, 'INR', 2)}</td>
                    <td className="p-1.5">
                      <button
                        type="button"
                        disabled={items.length <= 1}
                        onClick={() => setItems((prev) => prev.filter((_, i) => i !== idx))}
                        className="p-1.5 text-text-muted hover:text-red-500 disabled:opacity-30"
                        aria-label="Remove item"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 border-t border-border">
            <div className="rounded-xl bg-bg-secondary/50 p-3 text-xs">
              <div className="text-text-muted">Total Taxable</div>
              <div className="text-base font-black mt-0.5">{formatMoney(invoiceCalc.subtotalNet, 'INR', 2)}</div>
            </div>
            {supplyType === 'intra' ? (
              <>
                <div className="rounded-xl bg-bg-secondary/50 p-3 text-xs">
                  <div className="text-text-muted">Total CGST</div>
                  <div className="text-base font-black text-amber-600 mt-0.5">{formatMoney(invoiceCalc.cgst, 'INR', 2)}</div>
                </div>
                <div className="rounded-xl bg-bg-secondary/50 p-3 text-xs">
                  <div className="text-text-muted">Total SGST</div>
                  <div className="text-base font-black text-amber-600 mt-0.5">{formatMoney(invoiceCalc.sgst, 'INR', 2)}</div>
                </div>
              </>
            ) : (
              <div className="rounded-xl bg-bg-secondary/50 p-3 text-xs col-span-2">
                <div className="text-text-muted">Total IGST</div>
                <div className="text-base font-black text-amber-600 mt-0.5">{formatMoney(invoiceCalc.igst, 'INR', 2)}</div>
              </div>
            )}
            <div className="rounded-xl bg-accent/10 border border-accent/25 p-3 text-xs">
              <div className="text-accent font-bold">Grand Total</div>
              <div className="text-base font-black text-accent mt-0.5">{formatMoney(invoiceCalc.grandTotal, 'INR', 2)}</div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/* ============================================================================
 * 2. ADVANCED DISCOUNT CALCULATOR (Stacked %, Coupons, BOGO, Reverse MRP)
 * ============================================================================ */
function DiscountCalculator() {
  const [currency, setCurrency] = useState<CurrencyCode>('INR');
  const [mode, setMode] = useState<'stacked' | 'bogo' | 'reverse'>('stacked');
  const [mrp, setMrp] = useState(2499);
  const [disc1, setDisc1] = useState(30);
  const [disc2, setDisc2] = useState(15);
  const [couponFlat, setCouponFlat] = useState(100);
  const [qty, setQty] = useState(1);
  const [taxPct, setTaxPct] = useState(0);

  // BOGO inputs
  const [buyCount, setBuyCount] = useState(2);
  const [getCount, setGetCount] = useState(1);
  const [getOffPct, setGetOffPct] = useState(100);

  // Reverse discount inputs
  const [paidPrice, setPaidPrice] = useState(1499);
  const [knownDiscPct, setKnownDiscPct] = useState(25);

  const calc = useMemo(() => {
    if (mode === 'bogo') {
      const totalItems = Math.max(1, buyCount + getCount);
      const regularTotal = mrp * totalItems;
      const discountedGet = mrp * getCount * (1 - getOffPct / 100);
      const subtotal = mrp * buyCount + discountedGet;
      const taxAmt = (subtotal * taxPct) / 100;
      const finalTotal = subtotal + taxAmt;
      const totalSaved = Math.max(0, regularTotal - subtotal);
      const effectivePct = regularTotal > 0 ? (totalSaved / regularTotal) * 100 : 0;
      return {
        originalTotal: regularTotal,
        totalSaved,
        afterDiscount: subtotal,
        taxAmt,
        finalTotal,
        perUnit: finalTotal / totalItems,
        effectivePct,
      };
    }

    if (mode === 'reverse') {
      const preTaxPaid = taxPct > 0 ? paidPrice / (1 + taxPct / 100) : paidPrice;
      const factor = Math.max(0.01, 1 - knownDiscPct / 100);
      const originalEst = preTaxPaid / factor;
      return {
        originalTotal: originalEst,
        totalSaved: Math.max(0, originalEst - preTaxPaid),
        afterDiscount: preTaxPaid,
        taxAmt: paidPrice - preTaxPaid,
        finalTotal: paidPrice,
        perUnit: paidPrice / Math.max(1, qty),
        effectivePct: knownDiscPct,
      };
    }

    // Stacked double discount + coupon + tax
    const originalTotal = mrp * qty;
    const after1 = originalTotal * (1 - disc1 / 100);
    const after2 = after1 * (1 - disc2 / 100);
    const afterCoupon = Math.max(0, after2 - couponFlat);
    const taxAmt = (afterCoupon * taxPct) / 100;
    const finalTotal = afterCoupon + taxAmt;
    const totalSaved = Math.max(0, originalTotal - afterCoupon);
    const effectivePct = originalTotal > 0 ? (totalSaved / originalTotal) * 100 : 0;

    return {
      originalTotal,
      totalSaved,
      afterDiscount: afterCoupon,
      taxAmt,
      finalTotal,
      perUnit: finalTotal / Math.max(1, qty),
      effectivePct,
    };
  }, [mode, mrp, disc1, disc2, couponFlat, qty, taxPct, buyCount, getCount, getOffPct, paidPrice, knownDiscPct]);

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
      <div className="lg:col-span-5 bg-surface border border-border rounded-2xl p-4 sm:p-5 space-y-4 shadow-sm">
        <div className="flex items-center justify-between gap-2">
          <h3 className="font-bold text-base flex items-center gap-2">
            <Tag className="w-4 h-4 text-accent" /> Discount Calculator
          </h3>
          <CurrencyToggle currency={currency} onChange={setCurrency} />
        </div>

        <div className="grid grid-cols-3 gap-1.5">
          {[
            { id: 'stacked', label: 'Stacked %' },
            { id: 'bogo', label: 'Buy X Get Y' },
            { id: 'reverse', label: 'Reverse MRP' },
          ].map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => setMode(m.id as 'stacked' | 'bogo' | 'reverse')}
              className={`py-2 rounded-xl border text-xs font-bold ${
                mode === m.id ? 'border-accent bg-accent/10 text-accent' : 'border-border bg-bg-secondary/40'
              }`}
            >
              {m.label}
            </button>
          ))}
        </div>

        {mode === 'stacked' && (
          <>
            <SliderField
              label="Original Price (MRP)"
              value={mrp}
              onChange={setMrp}
              min={50}
              max={currency === 'INR' ? 100000 : 5000}
              step={50}
              prefix={currency === 'INR' ? '₹' : '$'}
            />
            <SliderField label="Primary Discount (%)" value={disc1} onChange={setDisc1} min={0} max={95} step={1} suffix="%" />
            <SliderField
              label="Extra Stacked Discount (%)"
              value={disc2}
              onChange={setDisc2}
              min={0}
              max={95}
              step={1}
              suffix="%"
              hint={`Note: ${disc1}% + ${disc2}% equals ${(100 - (1 - disc1 / 100) * (1 - disc2 / 100) * 100).toFixed(1)}% off (not ${disc1 + disc2}%)`}
            />
            <div className="grid grid-cols-3 gap-2.5">
              <div>
                <label className="fl text-[11px] mb-1">Flat Coupon</label>
                <input
                  type="number"
                  min={0}
                  value={couponFlat}
                  onChange={(e) => setCouponFlat(Math.max(0, Number(e.target.value)))}
                  className="fi w-full text-xs font-bold"
                />
              </div>
              <div>
                <label className="fl text-[11px] mb-1">Quantity</label>
                <input
                  type="number"
                  min={1}
                  value={qty}
                  onChange={(e) => setQty(Math.max(1, Number(e.target.value)))}
                  className="fi w-full text-xs font-bold"
                />
              </div>
              <div>
                <label className="fl text-[11px] mb-1">Tax / GST %</label>
                <input
                  type="number"
                  min={0}
                  max={50}
                  value={taxPct}
                  onChange={(e) => setTaxPct(Math.max(0, Number(e.target.value)))}
                  className="fi w-full text-xs font-bold"
                />
              </div>
            </div>
          </>
        )}

        {mode === 'bogo' && (
          <>
            <SliderField
              label="Single Item MRP"
              value={mrp}
              onChange={setMrp}
              min={50}
              max={currency === 'INR' ? 50000 : 2000}
              step={50}
              prefix={currency === 'INR' ? '₹' : '$'}
            />
            <div className="grid grid-cols-3 gap-2.5">
              <div>
                <label className="fl text-[11px] mb-1">Buy Qty</label>
                <input
                  type="number"
                  min={1}
                  value={buyCount}
                  onChange={(e) => setBuyCount(Math.max(1, Number(e.target.value)))}
                  className="fi w-full text-xs font-bold"
                />
              </div>
              <div>
                <label className="fl text-[11px] mb-1">Get Qty</label>
                <input
                  type="number"
                  min={1}
                  value={getCount}
                  onChange={(e) => setGetCount(Math.max(1, Number(e.target.value)))}
                  className="fi w-full text-xs font-bold"
                />
              </div>
              <div>
                <label className="fl text-[11px] mb-1">Off on Free (%)</label>
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={getOffPct}
                  onChange={(e) => setGetOffPct(Math.max(0, Math.min(100, Number(e.target.value))))}
                  className="fi w-full text-xs font-bold"
                />
              </div>
            </div>
            <SliderField label="Tax / GST % (Optional)" value={taxPct} onChange={setTaxPct} min={0} max={28} step={1} suffix="%" />
          </>
        )}

        {mode === 'reverse' && (
          <>
            <SliderField
              label="Final Price You Paid"
              value={paidPrice}
              onChange={setPaidPrice}
              min={10}
              max={currency === 'INR' ? 100000 : 5000}
              step={50}
              prefix={currency === 'INR' ? '₹' : '$'}
            />
            <SliderField
              label="Applied Discount (%)"
              value={knownDiscPct}
              onChange={setKnownDiscPct}
              min={1}
              max={95}
              step={1}
              suffix="%"
            />
            <SliderField label="Included Tax (%)" value={taxPct} onChange={setTaxPct} min={0} max={28} step={1} suffix="%" />
          </>
        )}
      </div>

      <div className="lg:col-span-7 space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="bg-surface border border-border rounded-2xl p-4 shadow-sm">
            <div className="text-[11px] font-semibold text-text-muted">
              {mode === 'reverse' ? 'Original Price (MRP)' : 'Final Payable Price'}
            </div>
            <div className="text-xl font-black text-accent mt-1">
              {formatMoney(mode === 'reverse' ? calc.originalTotal : calc.finalTotal, currency, 2)}
            </div>
            <div className="text-[11px] text-text-secondary mt-0.5">
              Per Unit: {formatMoney(calc.perUnit, currency, 2)}
            </div>
          </div>
          <div className="bg-surface border border-border rounded-2xl p-4 shadow-sm">
            <div className="text-[11px] font-semibold text-text-muted">Total You Save</div>
            <div className="text-xl font-black text-emerald-600 mt-1">{formatMoney(calc.totalSaved, currency, 2)}</div>
            <div className="text-[11px] text-emerald-600 font-semibold mt-0.5">
              Effective Discount: {calc.effectivePct.toFixed(1)}%
            </div>
          </div>
          <div className="bg-surface border border-border rounded-2xl p-4 shadow-sm">
            <div className="text-[11px] font-semibold text-text-muted">
              {mode === 'reverse' ? 'Pre-Tax Discounted' : 'Tax / Original Value'}
            </div>
            <div className="text-xl font-black text-text-primary mt-1">
              {formatMoney(mode === 'reverse' ? calc.afterDiscount : calc.originalTotal, currency, 2)}
            </div>
            <div className="text-[11px] text-text-secondary mt-0.5">
              Tax Included/Added: {formatMoney(calc.taxAmt, currency, 2)}
            </div>
          </div>
        </div>

        <DonutBreakdown
          primaryValue={calc.afterDiscount}
          secondaryValue={calc.totalSaved}
          primaryLabel={`Net Price (${formatMoney(calc.afterDiscount, currency, 2)})`}
          secondaryLabel={`Discount Saved (${formatMoney(calc.totalSaved, currency, 2)})`}
          centerTop="True Off"
          centerBottom={`${calc.effectivePct.toFixed(1)}%`}
        />
      </div>
    </div>
  );
}

/* ============================================================================
 * 3. PROFIT MARGIN CALCULATOR (Margin, Markup, COGS + Ad/Fee Unit Economics)
 * ============================================================================ */
function ProfitMarginCalculator() {
  const [currency, setCurrency] = useState<CurrencyCode>('INR');
  const [solveMode, setSolveMode] = useState<'margin' | 'target-margin' | 'markup'>('margin');
  const [costPrice, setCostPrice] = useState(400);
  const [sellingPrice, setSellingPrice] = useState(750);
  const [targetMarginPct, setTargetMarginPct] = useState(40);
  const [markupInputPct, setMarkupInputPct] = useState(60);

  // Unit economics deductions
  const [quantity, setQuantity] = useState(100);
  const [shippingCost, setShippingCost] = useState(40);
  const [feePct, setFeePct] = useState(2.5);
  const [adCostPerUnit, setAdCostPerUnit] = useState(50);

  const calc = useMemo(() => {
    let activeSell = sellingPrice;
    if (solveMode === 'target-margin') {
      const m = Math.min(95, Math.max(0, targetMarginPct)) / 100;
      activeSell = costPrice / Math.max(0.05, 1 - m);
    } else if (solveMode === 'markup') {
      activeSell = costPrice * (1 + markupInputPct / 100);
    }

    const grossProfitUnit = activeSell - costPrice;
    const grossMarginPct = activeSell > 0 ? (grossProfitUnit / activeSell) * 100 : 0;
    const markupPct = costPrice > 0 ? (grossProfitUnit / costPrice) * 100 : 0;

    const feeAmtUnit = (activeSell * feePct) / 100;
    const totalCostPerUnit = costPrice + shippingCost + feeAmtUnit + adCostPerUnit;
    const netProfitUnit = activeSell - totalCostPerUnit;
    const netMarginPct = activeSell > 0 ? (netProfitUnit / activeSell) * 100 : 0;
    const roiPct = totalCostPerUnit > 0 ? (netProfitUnit / totalCostPerUnit) * 100 : 0;

    return {
      activeSell,
      grossProfitUnit,
      grossMarginPct,
      markupPct,
      feeAmtUnit,
      totalCostPerUnit,
      netProfitUnit,
      netMarginPct,
      roiPct,
      totalRevenue: activeSell * quantity,
      totalNetProfit: netProfitUnit * quantity,
    };
  }, [solveMode, costPrice, sellingPrice, targetMarginPct, markupInputPct, quantity, shippingCost, feePct, adCostPerUnit]);

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
      <div className="lg:col-span-5 bg-surface border border-border rounded-2xl p-4 sm:p-5 space-y-4 shadow-sm">
        <div className="flex items-center justify-between gap-2">
          <h3 className="font-bold text-base flex items-center gap-2">
            <Percent className="w-4 h-4 text-accent" /> Margin & Pricing
          </h3>
          <CurrencyToggle currency={currency} onChange={setCurrency} />
        </div>

        <div className="grid grid-cols-3 gap-1.5">
          {[
            { id: 'margin', label: 'Cost + Price' },
            { id: 'target-margin', label: 'Target Margin' },
            { id: 'markup', label: 'By Markup %' },
          ].map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => setSolveMode(m.id as 'margin' | 'target-margin' | 'markup')}
              className={`py-2 rounded-xl border text-xs font-bold ${
                solveMode === m.id ? 'border-accent bg-accent/10 text-accent' : 'border-border bg-bg-secondary/40'
              }`}
            >
              {m.label}
            </button>
          ))}
        </div>

        <SliderField
          label="Product Cost (COGS / Unit)"
          value={costPrice}
          onChange={setCostPrice}
          min={10}
          max={currency === 'INR' ? 50000 : 2000}
          step={10}
          prefix={currency === 'INR' ? '₹' : '$'}
        />

        {solveMode === 'margin' && (
          <SliderField
            label="Selling Price (Unit)"
            value={sellingPrice}
            onChange={setSellingPrice}
            min={10}
            max={currency === 'INR' ? 100000 : 5000}
            step={10}
            prefix={currency === 'INR' ? '₹' : '$'}
          />
        )}

        {solveMode === 'target-margin' && (
          <SliderField
            label="Desired Gross Margin (%)"
            value={targetMarginPct}
            onChange={setTargetMarginPct}
            min={1}
            max={90}
            step={1}
            suffix="%"
          />
        )}

        {solveMode === 'markup' && (
          <SliderField
            label="Markup on Cost (%)"
            value={markupInputPct}
            onChange={setMarkupInputPct}
            min={1}
            max={400}
            step={5}
            suffix="%"
          />
        )}

        <div className="rounded-xl border border-border bg-bg-secondary/35 p-3 space-y-2.5">
          <div className="text-xs font-bold flex items-center gap-1.5">
            <Layers className="w-3.5 h-3.5 text-accent" /> Extra Operating Costs (Optional)
          </div>
          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="text-[11px] text-text-muted block mb-1">Ship + Pack / Unit</label>
              <input
                type="number"
                min={0}
                value={shippingCost}
                onChange={(e) => setShippingCost(Math.max(0, Number(e.target.value)))}
                className="fi w-full text-xs font-bold"
              />
            </div>
            <div>
              <label className="text-[11px] text-text-muted block mb-1">Ad Spend (CAC) / Unit</label>
              <input
                type="number"
                min={0}
                value={adCostPerUnit}
                onChange={(e) => setAdCostPerUnit(Math.max(0, Number(e.target.value)))}
                className="fi w-full text-xs font-bold"
              />
            </div>
            <div>
              <label className="text-[11px] text-text-muted block mb-1">Gateway / Platform Fee %</label>
              <input
                type="number"
                min={0}
                max={40}
                step={0.5}
                value={feePct}
                onChange={(e) => setFeePct(Math.max(0, Number(e.target.value)))}
                className="fi w-full text-xs font-bold"
              />
            </div>
            <div>
              <label className="text-[11px] text-text-muted block mb-1">Units Sold (Batch)</label>
              <input
                type="number"
                min={1}
                value={quantity}
                onChange={(e) => setQuantity(Math.max(1, Number(e.target.value)))}
                className="fi w-full text-xs font-bold"
              />
            </div>
          </div>
        </div>
      </div>

      <div className="lg:col-span-7 space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="bg-surface border border-border rounded-2xl p-4 shadow-sm">
            <div className="text-[11px] font-semibold text-text-muted">Gross Margin & Markup</div>
            <div className="text-xl font-black text-accent mt-1">{calc.grossMarginPct.toFixed(1)}%</div>
            <div className="text-[11px] text-text-secondary mt-0.5">
              Markup: {calc.markupPct.toFixed(1)}% • Price: {formatMoney(calc.activeSell, currency, 2)}
            </div>
          </div>
          <div className="bg-surface border border-border rounded-2xl p-4 shadow-sm">
            <div className="text-[11px] font-semibold text-text-muted">Net Profit / Unit</div>
            <div className={`text-xl font-black mt-1 ${calc.netProfitUnit >= 0 ? 'text-emerald-600' : 'text-red-500'}`}>
              {formatMoney(calc.netProfitUnit, currency, 2)}
            </div>
            <div className="text-[11px] text-text-secondary mt-0.5">
              Net Margin: {calc.netMarginPct.toFixed(1)}% • ROI: {calc.roiPct.toFixed(1)}%
            </div>
          </div>
          <div className="bg-surface border border-border rounded-2xl p-4 shadow-sm">
            <div className="text-[11px] font-semibold text-text-muted">Batch Net Profit ({quantity}x)</div>
            <div className={`text-xl font-black mt-1 ${calc.totalNetProfit >= 0 ? 'text-text-primary' : 'text-red-500'}`}>
              {formatMoney(calc.totalNetProfit, currency, 0)}
            </div>
            <div className="text-[11px] text-text-secondary mt-0.5">
              Total Revenue: {formatMoney(calc.totalRevenue, currency, 0)}
            </div>
          </div>
        </div>

        <DonutBreakdown
          primaryValue={Math.max(0, calc.totalCostPerUnit)}
          secondaryValue={Math.max(0, calc.netProfitUnit)}
          primaryLabel={`All-In Unit Cost (${formatMoney(calc.totalCostPerUnit, currency, 2)})`}
          secondaryLabel={`Net Profit / Unit (${formatMoney(Math.max(0, calc.netProfitUnit), currency, 2)})`}
          centerTop="Net Margin"
          centerBottom={`${calc.netMarginPct.toFixed(1)}%`}
        />

        <div className="bg-surface border border-border rounded-2xl p-4 shadow-sm space-y-2.5">
          <h4 className="font-bold text-sm">Margin vs Markup Quick Reference (At {formatMoney(costPrice, currency)} Cost)</h4>
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-bg-secondary text-text-secondary">
                <tr>
                  <th className="p-2 rounded-l-lg">Target Margin</th>
                  <th className="p-2">Equivalent Markup</th>
                  <th className="p-2">Selling Price</th>
                  <th className="p-2 rounded-r-lg">Gross Profit/Unit</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {[15, 25, 33.3, 40, 50, 60].map((m) => {
                  const sp = costPrice / (1 - m / 100);
                  const mk = ((sp - costPrice) / Math.max(1, costPrice)) * 100;
                  return (
                    <tr key={m}>
                      <td className="p-2 font-bold">{m}%</td>
                      <td className="p-2">{mk.toFixed(1)}%</td>
                      <td className="p-2 font-semibold">{formatMoney(sp, currency, 2)}</td>
                      <td className="p-2 text-emerald-600 font-semibold">+{formatMoney(sp - costPrice, currency, 2)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}

/* ============================================================================
 * 4. BREAK EVEN CALCULATOR (Itemized Fixed Costs + Chart + Sensitivity Table)
 * ============================================================================ */
function BreakEvenCalculator() {
  const [currency, setCurrency] = useState<CurrencyCode>('INR');
  const [rentCost, setRentCost] = useState(40000);
  const [salaryCost, setSalaryCost] = useState(80000);
  const [marketingOtherCost, setMarketingOtherCost] = useState(30000);

  const [variableCost, setVariableCost] = useState(320);
  const [sellingPrice, setSellingPrice] = useState(650);
  const [targetProfit, setTargetProfit] = useState(100000);
  const [expectedUnits, setExpectedUnits] = useState(600);

  const fixedCostsTotal = rentCost + salaryCost + marketingOtherCost;

  const calc = useMemo(() => {
    const contributionPerUnit = sellingPrice - variableCost;
    const valid = contributionPerUnit > 0;
    const bepUnits = valid ? Math.ceil(fixedCostsTotal / contributionPerUnit) : 0;
    const bepExactUnits = valid ? fixedCostsTotal / contributionPerUnit : 0;
    const bepRevenue = bepExactUnits * sellingPrice;
    const cmRatio = sellingPrice > 0 ? (contributionPerUnit / sellingPrice) * 100 : 0;
    const targetUnits = valid ? Math.ceil((fixedCostsTotal + targetProfit) / contributionPerUnit) : 0;
    const targetRevenue = targetUnits * sellingPrice;

    const expectedRevenue = expectedUnits * sellingPrice;
    const expectedProfit = expectedUnits * contributionPerUnit - fixedCostsTotal;
    const marginOfSafetyPct = expectedUnits > 0 && valid ? ((expectedUnits - bepExactUnits) / expectedUnits) * 100 : 0;

    // Sensitivity table around break-even
    const maxScaleUnits = Math.max(10, Math.round(Math.max(bepExactUnits * 1.8, expectedUnits * 1.25)));
    const scenarios = [0.5, 0.75, 1.0, 1.25, 1.5, 2.0].map((mult) => {
      const u = valid ? Math.max(1, Math.round(bepExactUnits * mult)) : Math.round(expectedUnits * mult);
      const rev = u * sellingPrice;
      const totCost = fixedCostsTotal + u * variableCost;
      const net = rev - totCost;
      return {
        label: mult === 1.0 && valid ? 'Break-Even' : `${Math.round(mult * 100)}% of BEP`,
        units: u,
        revenue: rev,
        totalCost: totCost,
        profit: net,
      };
    });

    return {
      valid,
      contributionPerUnit,
      cmRatio,
      bepUnits,
      bepExactUnits,
      bepRevenue,
      targetUnits,
      targetRevenue,
      expectedRevenue,
      expectedProfit,
      marginOfSafetyPct,
      maxScaleUnits,
      scenarios,
    };
  }, [fixedCostsTotal, variableCost, sellingPrice, targetProfit, expectedUnits]);

  // SVG Break-Even Line Chart coordinates
  const svgW = 460;
  const svgH = 220;
  const padL = 46;
  const padR = 18;
  const padT = 18;
  const padB = 30;
  const plotW = svgW - padL - padR;
  const plotH = svgH - padT - padB;
  const maxUnits = Math.max(1, calc.maxScaleUnits);
  const maxMoney = Math.max(1, maxUnits * sellingPrice, fixedCostsTotal + maxUnits * variableCost);
  const toX = (u: number) => padL + (u / maxUnits) * plotW;
  const toY = (m: number) => padT + plotH - (m / maxMoney) * plotH;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
      <div className="lg:col-span-5 bg-surface border border-border rounded-2xl p-4 sm:p-5 space-y-4 shadow-sm">
        <div className="flex items-center justify-between gap-2">
          <h3 className="font-bold text-base flex items-center gap-2">
            <BarChart3 className="w-4 h-4 text-accent" /> Business Cost Inputs
          </h3>
          <CurrencyToggle currency={currency} onChange={setCurrency} />
        </div>

        <div className="rounded-xl border border-border bg-bg-secondary/35 p-3 space-y-2.5">
          <div className="flex items-center justify-between text-xs font-bold">
            <span>Monthly Fixed Costs</span>
            <span className="text-accent">{formatMoney(fixedCostsTotal, currency)}</span>
          </div>
          <div className="grid grid-cols-3 gap-2">
            <div>
              <label className="text-[11px] text-text-muted block mb-1">Rent / Infra</label>
              <input
                type="number"
                min={0}
                step={5000}
                value={rentCost}
                onChange={(e) => setRentCost(Math.max(0, Number(e.target.value)))}
                className="fi w-full text-xs font-bold"
              />
            </div>
            <div>
              <label className="text-[11px] text-text-muted block mb-1">Salaries</label>
              <input
                type="number"
                min={0}
                step={5000}
                value={salaryCost}
                onChange={(e) => setSalaryCost(Math.max(0, Number(e.target.value)))}
                className="fi w-full text-xs font-bold"
              />
            </div>
            <div>
              <label className="text-[11px] text-text-muted block mb-1">Ops / Mktg</label>
              <input
                type="number"
                min={0}
                step={5000}
                value={marketingOtherCost}
                onChange={(e) => setMarketingOtherCost(Math.max(0, Number(e.target.value)))}
                className="fi w-full text-xs font-bold"
              />
            </div>
          </div>
        </div>

        <SliderField
          label="Selling Price per Unit"
          value={sellingPrice}
          onChange={setSellingPrice}
          min={10}
          max={currency === 'INR' ? 25000 : 1000}
          step={10}
          prefix={currency === 'INR' ? '₹' : '$'}
        />

        <SliderField
          label="Variable Cost per Unit"
          value={variableCost}
          onChange={setVariableCost}
          min={0}
          max={currency === 'INR' ? 20000 : 800}
          step={10}
          prefix={currency === 'INR' ? '₹' : '$'}
        />

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="fl text-xs mb-1">Target Monthly Profit</label>
            <input
              type="number"
              min={0}
              step={10000}
              value={targetProfit}
              onChange={(e) => setTargetProfit(Math.max(0, Number(e.target.value)))}
              className="fi w-full text-xs font-bold"
            />
          </div>
          <div>
            <label className="fl text-xs mb-1">Expected Sales (Units)</label>
            <input
              type="number"
              min={0}
              step={25}
              value={expectedUnits}
              onChange={(e) => setExpectedUnits(Math.max(0, Number(e.target.value)))}
              className="fi w-full text-xs font-bold"
            />
          </div>
        </div>
      </div>

      <div className="lg:col-span-7 space-y-4">
        {!calc.valid && (
          <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-600 flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>Selling price must be greater than variable cost per unit to reach break-even.</span>
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="bg-surface border border-border rounded-2xl p-4 shadow-sm">
            <div className="text-[11px] font-semibold text-text-muted">Break-Even Units</div>
            <div className="text-xl font-black text-accent mt-1">
              {calc.valid ? `${calc.bepUnits.toLocaleString()} units` : 'N/A'}
            </div>
            <div className="text-[11px] text-text-secondary mt-0.5">
              Revenue: {formatMoney(calc.bepRevenue, currency)}
            </div>
          </div>
          <div className="bg-surface border border-border rounded-2xl p-4 shadow-sm">
            <div className="text-[11px] font-semibold text-text-muted">Contribution Margin / Unit</div>
            <div className="text-xl font-black text-emerald-600 mt-1">
              {formatMoney(calc.contributionPerUnit, currency, 2)}
            </div>
            <div className="text-[11px] text-text-secondary mt-0.5">
              CM Ratio: {calc.cmRatio.toFixed(1)}% • Target Goal: {calc.targetUnits} units
            </div>
          </div>
          <div className="bg-surface border border-border rounded-2xl p-4 shadow-sm">
            <div className="text-[11px] font-semibold text-text-muted">At {expectedUnits} Expected Units</div>
            <div className={`text-xl font-black mt-1 ${calc.expectedProfit >= 0 ? 'text-emerald-600' : 'text-red-500'}`}>
              {formatMoney(calc.expectedProfit, currency)}
            </div>
            <div className="text-[11px] text-text-secondary mt-0.5">
              Margin of Safety: {calc.marginOfSafetyPct.toFixed(1)}%
            </div>
          </div>
        </div>

        {/* Break-Even Chart */}
        {calc.valid && (
          <div className="bg-surface border border-border rounded-2xl p-4 shadow-sm space-y-2">
            <div className="flex items-center justify-between text-xs font-bold">
              <span className="flex items-center gap-1.5">
                <TrendingUp className="w-4 h-4 text-accent" /> Cost vs Revenue Break-Even Chart
              </span>
              <div className="flex items-center gap-3 text-[11px]">
                <span className="flex items-center gap-1">
                  <span className="w-2.5 h-0.5 bg-emerald-500 inline-block" /> Revenue
                </span>
                <span className="flex items-center gap-1">
                  <span className="w-2.5 h-0.5 bg-red-500 inline-block" /> Total Cost
                </span>
                <span className="flex items-center gap-1">
                  <span className="w-2.5 h-0.5 bg-slate-400 inline-block" /> Fixed Cost
                </span>
              </div>
            </div>
            <svg viewBox={`0 0 ${svgW} ${svgH}`} className="w-full h-auto max-h-56">
              {/* Axes */}
              <line x1={padL} y1={padT} x2={padL} y2={svgH - padB} stroke="currentColor" className="text-border" />
              <line x1={padL} y1={svgH - padB} x2={svgW - padR} y2={svgH - padB} stroke="currentColor" className="text-border" />

              {/* Fixed cost horizontal dashed line */}
              <line
                x1={padL}
                y1={toY(fixedCostsTotal)}
                x2={svgW - padR}
                y2={toY(fixedCostsTotal)}
                stroke="#94a3b8"
                strokeWidth="1.5"
                strokeDasharray="4 4"
              />

              {/* Total Cost line */}
              <line
                x1={toX(0)}
                y1={toY(fixedCostsTotal)}
                x2={toX(maxUnits)}
                y2={toY(fixedCostsTotal + maxUnits * variableCost)}
                stroke="#ef4444"
                strokeWidth="2.5"
              />

              {/* Total Revenue line */}
              <line
                x1={toX(0)}
                y1={toY(0)}
                x2={toX(maxUnits)}
                y2={toY(maxUnits * sellingPrice)}
                stroke="#10b981"
                strokeWidth="2.5"
              />

              {/* Break-even intersection */}
              <circle
                cx={toX(calc.bepExactUnits)}
                cy={toY(calc.bepRevenue)}
                r="5.5"
                fill="#F97316"
                stroke="#ffffff"
                strokeWidth="2"
              />
              <text
                x={Math.min(svgW - 110, toX(calc.bepExactUnits) + 8)}
                y={Math.max(padT + 14, toY(calc.bepRevenue) - 8)}
                fontSize="10"
                fontWeight="700"
                fill="#F97316"
              >
                BEP: {calc.bepUnits} units
              </text>
              <text x={padL + 4} y={svgH - 8} fontSize="10" fill="currentColor" className="text-text-muted">
                0 units
              </text>
              <text x={svgW - padR - 55} y={svgH - 8} fontSize="10" fill="currentColor" className="text-text-muted">
                {maxUnits} units
              </text>
            </svg>
          </div>
        )}

        {/* Sensitivity Table */}
        <div className="bg-surface border border-border rounded-2xl p-4 shadow-sm space-y-3">
          <div className="flex items-center justify-between">
            <h4 className="font-bold text-sm">Sales Volume Sensitivity Scenarios</h4>
            <CsvActionButton
              onClick={() =>
                downloadCsv(
                  'break-even-scenarios.csv',
                  ['Scenario', 'Units Sold', 'Revenue', 'Total Cost', 'Net Profit/Loss'],
                  calc.scenarios.map((s) => [s.label, s.units, s.revenue.toFixed(2), s.totalCost.toFixed(2), s.profit.toFixed(2)])
                )
              }
            />
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-bg-secondary text-text-secondary">
                <tr>
                  <th className="p-2 rounded-l-lg">Scenario</th>
                  <th className="p-2">Units</th>
                  <th className="p-2">Revenue</th>
                  <th className="p-2">Total Cost</th>
                  <th className="p-2 rounded-r-lg">Net Profit / Loss</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {calc.scenarios.map((s, idx) => (
                  <tr key={idx} className={s.label === 'Break-Even' ? 'bg-accent/5' : undefined}>
                    <td className="p-2 font-bold">{s.label}</td>
                    <td className="p-2">{s.units.toLocaleString()}</td>
                    <td className="p-2">{formatMoney(s.revenue, currency)}</td>
                    <td className="p-2">{formatMoney(s.totalCost, currency)}</td>
                    <td className={`p-2 font-bold ${s.profit > 1 ? 'text-emerald-600' : s.profit < -1 ? 'text-red-500' : 'text-accent'}`}>
                      {formatMoney(s.profit, currency)}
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
