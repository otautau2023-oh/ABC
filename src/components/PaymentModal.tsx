import { useEffect, useState } from 'react';
import { CreditCard, Banknote, Ticket, X, Printer, CheckCircle2, Loader2 } from 'lucide-react';
import { usePub } from '../context/PubContext';
import { OrderTab, PaymentRecord } from '../types/pub';
import { exclFromInclusive, formatNZD, getNzDateTimeString, gstFromInclusive } from '../data/menu';
import { apiFetch } from '../lib/apiClient';

interface PaymentModalProps {
  tab: OrderTab;
  initialSeatFilter: string;
  onClose: () => void;
}

export function PaymentModal({ tab, initialSeatFilter, onClose }: PaymentModalProps) {
  const { vouchers, eftposConfig, invoiceTemplate, settleTabPayment, showToast } = usePub();

  const activeItems = tab.items.filter((i) => !i.voided);
  const seats = Array.from(new Set(activeItems.map((i) => i.seat))).sort();

  const [seatFilter, setSeatFilter] = useState(initialSeatFilter || 'ALL');
  const [method, setMethod] = useState<PaymentRecord['method']>('eftpos');
  const [cardHint, setCardHint] = useState<'eftpos' | 'visa' | 'mastercard'>('eftpos');
  const [cashTendered, setCashTendered] = useState('');
  const [cashOutInput, setCashOutInput] = useState('0');
  const [voucherCodeInput, setVoucherCodeInput] = useState('');
  const [splitEftpos, setSplitEftpos] = useState('0');
  const [splitCash, setSplitCash] = useState('0');
  const [splitVoucher, setSplitVoucher] = useState('0');

  const [terminalStatus, setTerminalStatus] = useState<
    'idle' | 'sending' | 'present_card' | 'approved' | 'error'
  >('idle');
  const [terminalMode, setTerminalMode] = useState<'simulator' | 'live'>('simulator');
  const [terminalNote, setTerminalNote] = useState('');
  const [settledRecord, setSettledRecord] = useState<PaymentRecord | null>(null);
  const [errorMsg, setErrorMsg] = useState('');
  const [buyerName, setBuyerName] = useState(tab.customerName || '');
  const [buyerAddress, setBuyerAddress] = useState('');

  useEffect(() => {
    apiFetch('/api/eftpos/status')
      .then((r) => r.json())
      .then((d) => {
        setTerminalMode(d.mode === 'live' ? 'live' : 'simulator');
        setTerminalNote(d.note || '');
      })
      .catch(() => undefined);
  }, []);

  const scopedItems =
    seatFilter === 'ALL' ? activeItems : activeItems.filter((i) => i.seat === seatFilter);
  const amountDue = Number(
    scopedItems.reduce((s, i) => s + i.unitPrice * i.qty, 0).toFixed(2)
  );
  const surchargeAmount =
    (method === 'eftpos' || method === 'split') && eftposConfig.surchargePercent > 0
      ? Number(
          (
            ((method === 'eftpos' ? amountDue : Number(splitEftpos) || 0) *
              eftposConfig.surchargePercent) /
            100
          ).toFixed(2)
        )
      : 0;
  const cashOutVal = Math.max(0, Number(cashOutInput) || 0);
  const totalCardCharge = Number(
    ((method === 'eftpos' ? amountDue : Number(splitEftpos) || 0) + surchargeAmount + (method === 'eftpos' ? cashOutVal : 0)).toFixed(2)
  );

  const matchedVoucher = voucherCodeInput.trim()
    ? vouchers.find(
        (v) =>
          v.code.toUpperCase() === voucherCodeInput.trim().toUpperCase() &&
          v.status === 'active' &&
          v.remainingBalance > 0
      )
    : undefined;

  const cashTenderNum = Number(cashTendered) || amountDue;
  const changeDue = Math.max(0, Number((cashTenderNum - amountDue).toFixed(2)));

  const handleSettle = async () => {
    setErrorMsg('');
    if (amountDue <= 0) {
      setErrorMsg('No items remaining to pay for this selection.');
      return;
    }

    let effEftpos = 0;
    let effCash = 0;
    let effVoucher = 0;
    let eftposRef = '';
    let cardType = '';

    if (method === 'eftpos') {
      effEftpos = amountDue;
    } else if (method === 'cash') {
      if (cashTendered && Number(cashTendered) < amountDue) {
        setErrorMsg('Cash tendered is less than amount due.');
        return;
      }
      effCash = amountDue;
    } else if (method === 'voucher') {
      if (!matchedVoucher) {
        setErrorMsg('Enter a valid active gift voucher code with remaining balance.');
        return;
      }
      if (matchedVoucher.remainingBalance < amountDue) {
        setErrorMsg(
          `Voucher balance is ${formatNZD(matchedVoucher.remainingBalance)}. Use Split Payment for the remaining ${formatNZD(amountDue - matchedVoucher.remainingBalance)}.`
        );
        return;
      }
      effVoucher = amountDue;
    } else {
      effEftpos = Math.max(0, Number(splitEftpos) || 0);
      effCash = Math.max(0, Number(splitCash) || 0);
      effVoucher = Math.max(0, Number(splitVoucher) || 0);
      const sum = Number((effEftpos + effCash + effVoucher).toFixed(2));
      if (Math.abs(sum - amountDue) > 0.01) {
        setErrorMsg(`Split amounts (${formatNZD(sum)}) must equal ${formatNZD(amountDue)}.`);
        return;
      }
      if (effVoucher > 0 && (!matchedVoucher || matchedVoucher.remainingBalance < effVoucher)) {
        setErrorMsg('Voucher code is invalid or has insufficient balance for the split amount.');
        return;
      }
    }

    if (effEftpos > 0) {
      setTerminalStatus('sending');
      await new Promise((r) => setTimeout(r, 450));
      setTerminalStatus('present_card');
      try {
        const res = await apiFetch('/api/eftpos/transaction', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            type: 'purchase',
            amount: effEftpos,
            surcharge: surchargeAmount,
            cashOut: method === 'eftpos' ? cashOutVal : 0,
            reference: `${tab.tabNumber}-${seatFilter}`,
            cardHint,
          }),
        });
        const data = await res.json();
        if (!res.ok || !data.approved) {
          setTerminalStatus('error');
          setErrorMsg(data.error || 'EFTPOS NZ transaction declined.');
          return;
        }
        eftposRef = `${data.authCode} / ${data.rrn}`;
        cardType = data.cardType || 'EFTPOS NZ';
        setTerminalStatus('approved');
      } catch {
        setTerminalStatus('error');
        setErrorMsg('Could not communicate with EFTPOS NZ bridge.');
        return;
      }
    }

    const record = await settleTabPayment({
      tabId: tab.id,
      seatFilter,
      method,
      eftposAmount: effEftpos,
      cashAmount: effCash,
      voucherAmount: effVoucher,
      surcharge: surchargeAmount,
      cashOut: method === 'eftpos' ? cashOutVal : 0,
      voucherCode: effVoucher > 0 ? matchedVoucher?.code : undefined,
      eftposRef,
      cardType,
    });

    setSettledRecord(record);
    showToast(`Settled ${formatNZD(amountDue)} via ${method.toUpperCase()}`);
  };

  if (settledRecord) {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 overflow-y-auto">
        <div className="w-full max-w-2xl rounded-xl bg-white border border-[#D9D5C9] shadow-2xl overflow-hidden">
          <div className="no-print flex items-center justify-between border-b border-[#D9D5C9] px-6 py-4 bg-[#143A32] text-white">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="h-5 w-5" />
              <span className="font-semibold">Payment Approved · {settledRecord.invoiceNumber}</span>
            </div>
            <button type="button" onClick={onClose} className="rounded p-1 hover:bg-white/10 cursor-pointer">
              <X className="h-5 w-5" />
            </button>
          </div>

          {/* Printable NZ GST Taxable Supply Information / Tax Invoice */}
          <div className="p-6 md:p-8 print-sheet space-y-5 text-sm text-[#1A1E1D]">
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 border-b border-[#D9D5C9] pb-4">
              <div>
                <h2 className="font-display text-3xl font-bold text-[#1A1E1D]">
                  {invoiceTemplate.tradingName}
                </h2>
                <p className="text-xs text-[#5B615E]">{invoiceTemplate.legalName}</p>
                <p className="text-xs text-[#5B615E]">{invoiceTemplate.address}</p>
                <p className="text-xs text-[#5B615E]">
                  Ph {invoiceTemplate.phone} · {invoiceTemplate.email}
                </p>
              </div>
              <div className="sm:text-right font-mono text-xs space-y-1">
                <p className="text-sm font-bold text-[#1A1E1D]">TAXABLE SUPPLY INFO</p>
                <p>Invoice: {settledRecord.invoiceNumber}</p>
                <p>GST No: {invoiceTemplate.gstNumber}</p>
                <p>{getNzDateTimeString(new Date(settledRecord.createdAtIso))}</p>
              </div>
            </div>

            {(invoiceTemplate.showBuyerDetailsBlock || settledRecord.gstInclusive >= 1000) && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs border-b border-[#ECEAE3] pb-3">
                <div>
                  <span className="font-semibold text-[#5B615E]">Buyer: </span>
                  <span>{buyerName || 'Cash / Counter Customer'}</span>
                </div>
                {buyerAddress && (
                  <div>
                    <span className="font-semibold text-[#5B615E]">Address: </span>
                    <span>{buyerAddress}</span>
                  </div>
                )}
              </div>
            )}

            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-[#D9D5C9] text-left text-[#5B615E]">
                  <th className="py-2 font-medium">Description</th>
                  <th className="py-2 text-right font-medium">Qty</th>
                  {invoiceTemplate.showGstExclusiveColumn && (
                    <th className="py-2 text-right font-medium">Excl. GST</th>
                  )}
                  <th className="py-2 text-right font-medium">Total (incl.)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#ECEAE3]">
                {scopedItems.map((it) => {
                  const lineTotal = it.unitPrice * it.qty;
                  return (
                    <tr key={it.lineId}>
                      <td className="py-2">
                        <span className="font-medium text-[#1A1E1D]">{it.name}</span>
                        <span className="text-[#5B615E]"> ({it.seat})</span>
                        {it.choices.length > 0 && (
                          <div className="text-[11px] text-[#5B615E]">{it.choices.join(', ')}</div>
                        )}
                      </td>
                      <td className="py-2 text-right font-mono tabular-nums">{it.qty}</td>
                      {invoiceTemplate.showGstExclusiveColumn && (
                        <td className="py-2 text-right font-mono tabular-nums">
                          {formatNZD(exclFromInclusive(lineTotal))}
                        </td>
                      )}
                      <td className="py-2 text-right font-mono tabular-nums font-medium">
                        {formatNZD(lineTotal)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>

            <div className="ml-auto max-w-xs space-y-1.5 border-t border-[#D9D5C9] pt-3 text-xs">
              <div className="flex justify-between">
                <span className="text-[#5B615E]">Subtotal (excl. GST)</span>
                <span className="font-mono tabular-nums">{formatNZD(settledRecord.gstExclusive)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#5B615E]">NZ GST (15%)</span>
                <span className="font-mono tabular-nums">{formatNZD(settledRecord.gstAmount)}</span>
              </div>
              {settledRecord.surcharge > 0 && (
                <div className="flex justify-between">
                  <span className="text-[#5B615E]">Card surcharge</span>
                  <span className="font-mono tabular-nums">{formatNZD(settledRecord.surcharge)}</span>
                </div>
              )}
              <div className="flex justify-between border-t border-[#D9D5C9] pt-2 text-sm font-bold text-[#1A1E1D]">
                <span>Total NZD (incl. GST)</span>
                <span className="font-mono tabular-nums">
                  {formatNZD(settledRecord.gstInclusive + settledRecord.surcharge)}
                </span>
              </div>
            </div>

            {invoiceTemplate.showPaymentBreakdown && (
              <div className="rounded-md bg-[#F6F5F1] border border-[#D9D5C9] px-4 py-3 text-xs font-mono space-y-1">
                <p>Tender: {settledRecord.method.toUpperCase()}</p>
                {settledRecord.eftposAmount > 0 && (
                  <p>
                    EFTPOS NZ: {formatNZD(settledRecord.eftposAmount)} · {settledRecord.cardType} · Ref {settledRecord.eftposRef}
                  </p>
                )}
                {settledRecord.cashAmount > 0 && (
                  <p>Cash: {formatNZD(settledRecord.cashAmount)}</p>
                )}
                {settledRecord.voucherAmount > 0 && (
                  <p>
                    Voucher Redeemed ({settledRecord.voucherCode}): {formatNZD(settledRecord.voucherAmount)} (GST charged on this taxable supply)
                  </p>
                )}
                {settledRecord.cashOut > 0 && <p>Cash Out: {formatNZD(settledRecord.cashOut)}</p>}
              </div>
            )}

            <p className="text-[11px] text-[#5B615E] text-center">{invoiceTemplate.footerNote}</p>
          </div>

          <div className="no-print flex items-center justify-end gap-2 border-t border-[#D9D5C9] bg-[#F6F5F1] px-6 py-4">
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-2 rounded-md bg-[#143A32] px-4 py-2 text-sm font-medium text-white hover:bg-[#0E2B25] cursor-pointer"
            >
              <Printer className="h-4 w-4" />
              Print GST Tax Invoice
            </button>
            <button
              type="button"
              onClick={onClose}
              className="rounded-md border border-[#D9D5C9] bg-white px-4 py-2 text-sm font-medium text-[#1A1E1D] hover:bg-[#ECEAE3] cursor-pointer"
            >
              Done
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 overflow-y-auto no-print">
      <div className="w-full max-w-xl rounded-xl bg-white border border-[#D9D5C9] shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between border-b border-[#D9D5C9] px-5 py-4">
          <div>
            <h2 className="font-display text-2xl font-bold text-[#1A1E1D]">
              Settle {tab.tabNumber} · {tab.tableName}
            </h2>
            <p className="text-xs text-[#5B615E]">
              EFTPOS NZ ({eftposConfig.provider}) · {terminalMode === 'live' ? 'Live gateway' : 'Test simulator mode'}
            </p>
          </div>
          <button type="button" onClick={onClose} className="rounded p-1.5 text-[#5B615E] hover:bg-[#ECEAE3] cursor-pointer">
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {/* Split by Seat selector */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-[#F6F5F1] border border-[#D9D5C9] px-4 py-3">
            <div className="flex items-center gap-2 text-sm">
              <span className="font-medium text-[#5B615E]">Pay for:</span>
              <select
                value={seatFilter}
                onChange={(e) => setSeatFilter(e.target.value)}
                className="rounded-md border border-[#D9D5C9] bg-white px-2.5 py-1.5 text-sm font-medium text-[#1A1E1D]"
              >
                <option value="ALL">Entire Tab ({activeItems.length} items)</option>
                {seats.map((seat) => (
                  <option key={seat} value={seat}>
                    {seat} only ({activeItems.filter((i) => i.seat === seat).length} items)
                  </option>
                ))}
              </select>
            </div>
            <div className="text-right">
              <p className="text-xs text-[#5B615E]">
                GST (15%): <span className="font-mono tabular-nums">{formatNZD(gstFromInclusive(amountDue))}</span>
              </p>
              <p className="font-mono text-2xl font-bold tabular-nums text-[#1A1E1D]">
                {formatNZD(amountDue)}
              </p>
            </div>
          </div>

          {/* Payment Method Tabs */}
          <div className="grid grid-cols-4 gap-1 rounded-lg bg-[#ECEAE3] p-1">
            {(
              [
                ['eftpos', 'EFTPOS NZ', CreditCard],
                ['cash', 'Cash', Banknote],
                ['voucher', 'Voucher', Ticket],
                ['split', 'Split', CreditCard],
              ] as const
            ).map(([id, label, Icon]) => (
              <button
                key={id}
                type="button"
                onClick={() => setMethod(id)}
                className={`flex items-center justify-center gap-1.5 rounded-md py-2 text-xs font-semibold cursor-pointer whitespace-nowrap transition-colors ${
                  method === id
                    ? 'bg-white text-[#143A32] shadow-sm'
                    : 'text-[#5B615E] hover:text-[#1A1E1D]'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {label}
              </button>
            ))}
          </div>

          {/* Method Details */}
          {method === 'eftpos' && (
            <div className="space-y-3 rounded-lg border border-[#D9D5C9] p-4">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#5B615E]">
                <span>Terminal ID: <span className="font-mono text-[#1A1E1D]">{eftposConfig.terminalId}</span></span>
                <span>Merchant: <span className="font-mono text-[#1A1E1D]">{eftposConfig.merchantId}</span></span>
              </div>
              <div className="grid grid-cols-3 gap-2">
                {(['eftpos', 'visa', 'mastercard'] as const).map((hint) => (
                  <button
                    key={hint}
                    type="button"
                    onClick={() => setCardHint(hint)}
                    className={`rounded-md border px-3 py-2 text-xs font-medium cursor-pointer ${
                      cardHint === hint
                        ? 'border-[#143A32] bg-[#143A32]/10 text-[#143A32]'
                        : 'border-[#D9D5C9] bg-white text-[#5B615E]'
                    }`}
                  >
                    {hint === 'eftpos' ? 'EFTPOS Cheque/Sav' : hint === 'visa' ? 'Visa / PayWave' : 'Mastercard'}
                  </button>
                ))}
              </div>
              {eftposConfig.allowCashOut && (
                <label className="flex items-center justify-between text-xs text-[#5B615E]">
                  <span>Cash out (max {formatNZD(eftposConfig.maxCashOut)})</span>
                  <input
                    type="number"
                    min="0"
                    max={eftposConfig.maxCashOut}
                    step="10"
                    value={cashOutInput}
                    onChange={(e) => setCashOutInput(e.target.value)}
                    className="w-28 rounded border border-[#D9D5C9] px-2.5 py-1.5 text-right font-mono text-sm text-[#1A1E1D]"
                  />
                </label>
              )}
              {surchargeAmount > 0 && (
                <p className="text-xs text-[#5B615E]">
                  Contactless/credit surcharge ({eftposConfig.surchargePercent}%):{' '}
                  <span className="font-mono text-[#1A1E1D]">{formatNZD(surchargeAmount)}</span>
                </p>
              )}
              <div className="flex items-center justify-between border-t border-[#ECEAE3] pt-2 text-sm font-semibold text-[#1A1E1D]">
                <span>Send to terminal</span>
                <span className="font-mono tabular-nums">{formatNZD(totalCardCharge)}</span>
              </div>
              {terminalNote && (
                <p className="text-[11px] text-[#5B615E]">{terminalNote}</p>
              )}
            </div>
          )}

          {method === 'cash' && (
            <div className="space-y-3 rounded-lg border border-[#D9D5C9] p-4">
              <div className="flex flex-wrap gap-2">
                {[amountDue, 20, 50, 100, 150, 200].map((amt, i) => (
                  <button
                    key={i}
                    type="button"
                    onClick={() => setCashTendered(amt.toFixed(2))}
                    className="rounded-md border border-[#D9D5C9] bg-[#F6F5F1] px-3 py-1.5 font-mono text-xs font-semibold hover:bg-[#ECEAE3] cursor-pointer"
                  >
                    {i === 0 ? `Exact ${formatNZD(amt)}` : formatNZD(amt)}
                  </button>
                ))}
              </div>
              <label className="block">
                <span className="mb-1 block text-xs font-medium text-[#5B615E]">Cash tendered</span>
                <input
                  type="number"
                  min="0"
                  step="0.1"
                  value={cashTendered}
                  onChange={(e) => setCashTendered(e.target.value)}
                  placeholder={amountDue.toFixed(2)}
                  className="w-full rounded-md border border-[#D9D5C9] px-3 py-2 font-mono text-lg text-[#1A1E1D]"
                />
              </label>
              <div className="flex justify-between text-sm font-semibold">
                <span className="text-[#5B615E]">Change due</span>
                <span className="font-mono tabular-nums text-[#143A32]">{formatNZD(changeDue)}</span>
              </div>
            </div>
          )}

          {method === 'voucher' && (
            <div className="space-y-3 rounded-lg border border-[#D9D5C9] p-4">
              <label className="block">
                <span className="mb-1 block text-xs font-medium text-[#5B615E]">
                  Gift Voucher Code
                </span>
                <input
                  type="text"
                  value={voucherCodeInput}
                  onChange={(e) => setVoucherCodeInput(e.target.value)}
                  placeholder="e.g. OH-ABCD-10"
                  className="w-full rounded-md border border-[#D9D5C9] px-3 py-2 font-mono text-sm uppercase text-[#1A1E1D]"
                />
              </label>
              {matchedVoucher ? (
                <div className="rounded-md bg-[#143A32]/5 border border-[#143A32]/20 p-3 text-xs space-y-1">
                  <p className="font-semibold text-[#143A32]">
                    Valid voucher for {matchedVoucher.recipientName}
                  </p>
                  <p className="font-mono">
                    Remaining balance: {formatNZD(matchedVoucher.remainingBalance)} · GST at redemption: {formatNZD(gstFromInclusive(Math.min(amountDue, matchedVoucher.remainingBalance)))}
                  </p>
                </div>
              ) : voucherCodeInput.trim() ? (
                <p className="text-xs text-red-700">No active voucher found with that code.</p>
              ) : (
                <p className="text-xs text-[#5B615E]">
                  Note: GST was $0 at voucher sale and is accounted for here upon food/drink redemption.
                </p>
              )}
            </div>
          )}

          {method === 'split' && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 rounded-lg border border-[#D9D5C9] p-4">
              <label className="block">
                <span className="mb-1 block text-xs font-medium text-[#5B615E]">EFTPOS NZ ($)</span>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={splitEftpos}
                  onChange={(e) => setSplitEftpos(e.target.value)}
                  className="w-full rounded-md border border-[#D9D5C9] px-2.5 py-2 font-mono text-sm"
                />
              </label>
              <label className="block">
                <span className="mb-1 block text-xs font-medium text-[#5B615E]">Cash ($)</span>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={splitCash}
                  onChange={(e) => setSplitCash(e.target.value)}
                  className="w-full rounded-md border border-[#D9D5C9] px-2.5 py-2 font-mono text-sm"
                />
              </label>
              <label className="block">
                <span className="mb-1 block text-xs font-medium text-[#5B615E]">Voucher ($)</span>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={splitVoucher}
                  onChange={(e) => setSplitVoucher(e.target.value)}
                  className="w-full rounded-md border border-[#D9D5C9] px-2.5 py-2 font-mono text-sm"
                />
              </label>
              {Number(splitVoucher) > 0 && (
                <label className="col-span-full block">
                  <span className="mb-1 block text-xs font-medium text-[#5B615E]">Voucher Code</span>
                  <input
                    type="text"
                    value={voucherCodeInput}
                    onChange={(e) => setVoucherCodeInput(e.target.value)}
                    placeholder="OH-XXXX-XX"
                    className="w-full rounded-md border border-[#D9D5C9] px-2.5 py-2 font-mono text-sm uppercase"
                  />
                </label>
              )}
            </div>
          )}

          {/* Buyer Details for NZ GST >= $1000 compliance */}
          <div className="grid grid-cols-2 gap-3 text-xs">
            <label className="block">
              <span className="mb-1 block text-[#5B615E]">Buyer name (for tax invoice)</span>
              <input
                type="text"
                value={buyerName}
                onChange={(e) => setBuyerName(e.target.value)}
                placeholder="Optional under $1,000"
                className="w-full rounded-md border border-[#D9D5C9] px-2.5 py-1.5 text-sm"
              />
            </label>
            <label className="block">
              <span className="mb-1 block text-[#5B615E]">Buyer address / email</span>
              <input
                type="text"
                value={buyerAddress}
                onChange={(e) => setBuyerAddress(e.target.value)}
                placeholder="Required over $1,000 NZD"
                className="w-full rounded-md border border-[#D9D5C9] px-2.5 py-1.5 text-sm"
              />
            </label>
          </div>

          {terminalStatus === 'sending' || terminalStatus === 'present_card' ? (
            <div className="flex items-center gap-3 rounded-lg bg-[#143A32] px-4 py-3 text-sm text-white">
              <Loader2 className="h-4 w-4 animate-spin" />
              <span>
                {terminalStatus === 'sending'
                  ? 'Connecting to EFTPOS NZ terminal...'
                  : 'Present, tap, or insert card on EFTPOS NZ terminal...'}
              </span>
            </div>
          ) : null}

          {errorMsg && (
            <p className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-800">
              {errorMsg}
            </p>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-[#D9D5C9] bg-[#F6F5F1] px-5 py-4">
          <button
            type="button"
            onClick={onClose}
            className="rounded-md border border-[#D9D5C9] bg-white px-4 py-2.5 text-sm font-medium text-[#1A1E1D] hover:bg-[#ECEAE3] cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={terminalStatus === 'sending' || terminalStatus === 'present_card'}
            onClick={handleSettle}
            className="rounded-md bg-[#B87A2A] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#9C6520] disabled:opacity-50 cursor-pointer tabular-nums"
          >
            {method === 'eftpos'
              ? `Charge ${formatNZD(totalCardCharge)} on EFTPOS NZ`
              : `Confirm Payment ${formatNZD(amountDue)}`}
          </button>
        </div>
      </div>
    </div>
  );
}
