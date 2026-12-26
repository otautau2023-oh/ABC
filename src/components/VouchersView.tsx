import { useMemo, useState } from 'react';
import { Printer, Ticket, Ban } from 'lucide-react';
import { usePub } from '../context/PubContext';
import { GiftVoucher } from '../types/pub';
import { formatNZD, getNzDateTimeString } from '../data/menu';

function defaultExpiryOneYear(): string {
  const d = new Date();
  d.setFullYear(d.getFullYear() + 1);
  return d.toISOString().slice(0, 10);
}

export function VouchersView() {
  const { vouchers, issueVoucher, voidVoucher, invoiceTemplate, showToast } = usePub();
  const [recipientName, setRecipientName] = useState('');
  const [purchaserName, setPurchaserName] = useState('');
  const [amount, setAmount] = useState('50');
  const [paymentMethod, setPaymentMethod] = useState<'eftpos' | 'cash'>('eftpos');
  const [expiresAt, setExpiresAt] = useState(defaultExpiryOneYear);
  const [note, setNote] = useState('');
  const [search, setSearch] = useState('');
  const [selectedVoucher, setSelectedVoucher] = useState<GiftVoucher | null>(null);
  const [issuing, setIssuing] = useState(false);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return vouchers.filter(
      (v) =>
        !q ||
        v.code.toLowerCase().includes(q) ||
        v.recipientName.toLowerCase().includes(q) ||
        v.purchaserName.toLowerCase().includes(q)
    );
  }, [vouchers, search]);

  const activeLiability = useMemo(
    () =>
      vouchers
        .filter((v) => v.status === 'active')
        .reduce((s, v) => s + v.remainingBalance, 0),
    [vouchers]
  );

  const handleIssue = async (e: React.FormEvent) => {
    e.preventDefault();
    const amt = Number(amount);
    if (!recipientName.trim()) {
      showToast('Enter the recipient name for the voucher.');
      return;
    }
    if (!Number.isFinite(amt) || amt <= 0 || amt > 5000) {
      showToast('Enter a voucher amount between $1 and $5,000 NZD.');
      return;
    }
    setIssuing(true);
    try {
      const created = await issueVoucher({
        recipientName,
        purchaserName,
        amount: amt,
        paymentMethod,
        expiresAt,
        note,
      });
      setSelectedVoucher(created);
      setRecipientName('');
      setPurchaserName('');
      setNote('');
    } finally {
      setIssuing(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-3xl md:text-4xl font-bold text-[#1A1E1D]">
            Gift Vouchers (GST-Exempt Sale)
          </h1>
          <p className="text-sm text-[#5B615E]">
            Monetary face-value vouchers carry $0.00 GST when sold under the NZ Goods &amp; Services Tax Act 1985. GST applies only upon redemption.
          </p>
        </div>
        <div className="text-right">
          <p className="text-xs text-[#5B615E]">Outstanding active balance</p>
          <p className="font-mono text-2xl font-bold tabular-nums text-[#143A32]">
            {formatNZD(activeLiability)}
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Issue Voucher Form */}
        <form
          onSubmit={handleIssue}
          className="lg:col-span-5 rounded-xl border border-[#D9D5C9] bg-white p-5 space-y-4"
        >
          <div className="flex items-center gap-2">
            <Ticket className="h-5 w-5 text-[#B87A2A]" />
            <h2 className="text-base font-semibold text-[#1A1E1D]">Issue New Gift Voucher</h2>
          </div>

          <div className="flex flex-wrap gap-2">
            {[25, 50, 100, 150, 200].map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => setAmount(String(preset))}
                className={`rounded-md border px-3 py-1.5 font-mono text-xs font-semibold cursor-pointer ${
                  Number(amount) === preset
                    ? 'border-[#143A32] bg-[#143A32] text-white'
                    : 'border-[#D9D5C9] bg-[#F6F5F1] text-[#1A1E1D]'
                }`}
              >
                ${preset}
              </button>
            ))}
          </div>

          <label className="block">
            <span className="mb-1 block text-xs font-medium text-[#5B615E]">Amount (NZD, $0 GST)</span>
            <input
              type="number"
              min="1"
              max="5000"
              step="1"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              className="w-full rounded-md border border-[#D9D5C9] px-3 py-2 font-mono text-base"
            />
          </label>

          <label className="block">
            <span className="mb-1 block text-xs font-medium text-[#5B615E]">Recipient Name</span>
            <input
              required
              type="text"
              value={recipientName}
              onChange={(e) => setRecipientName(e.target.value)}
              placeholder="Who is this voucher for?"
              className="w-full rounded-md border border-[#D9D5C9] px-3 py-2 text-sm"
            />
          </label>

          <label className="block">
            <span className="mb-1 block text-xs font-medium text-[#5B615E]">Purchaser Name</span>
            <input
              type="text"
              value={purchaserName}
              onChange={(e) => setPurchaserName(e.target.value)}
              placeholder="Optional"
              className="w-full rounded-md border border-[#D9D5C9] px-3 py-2 text-sm"
            />
          </label>

          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span className="mb-1 block text-xs font-medium text-[#5B615E]">Payment Method</span>
              <select
                value={paymentMethod}
                onChange={(e) => setPaymentMethod(e.target.value as 'eftpos' | 'cash')}
                className="w-full rounded-md border border-[#D9D5C9] px-3 py-2 text-sm"
              >
                <option value="eftpos">EFTPOS NZ / Card</option>
                <option value="cash">Cash</option>
              </select>
            </label>
            <label className="block">
              <span className="mb-1 block text-xs font-medium text-[#5B615E]">Expiry Date</span>
              <input
                type="date"
                value={expiresAt}
                onChange={(e) => setExpiresAt(e.target.value)}
                className="w-full rounded-md border border-[#D9D5C9] px-3 py-2 text-sm font-mono"
              />
            </label>
          </div>

          <label className="block">
            <span className="mb-1 block text-xs font-medium text-[#5B615E]">Message / Note</span>
            <input
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="e.g. Happy Birthday!"
              className="w-full rounded-md border border-[#D9D5C9] px-3 py-2 text-sm"
            />
          </label>

          <div className="rounded-md bg-[#ECEAE3] px-3.5 py-2.5 text-xs space-y-1">
            <div className="flex justify-between">
              <span className="text-[#5B615E]">GST charged at voucher sale</span>
              <span className="font-mono font-semibold text-[#143A32]">$0.00 (Exempt)</span>
            </div>
            <div className="flex justify-between font-semibold text-[#1A1E1D]">
              <span>Total to collect</span>
              <span className="font-mono tabular-nums">{formatNZD(Number(amount) || 0)}</span>
            </div>
          </div>

          <button
            type="submit"
            disabled={issuing}
            className="w-full rounded-md bg-[#143A32] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#0E2B25] disabled:opacity-50 cursor-pointer"
          >
            {issuing ? 'Issuing...' : 'Issue GST-Exempt Voucher'}
          </button>
        </form>

        {/* Right: Selected Printable Voucher + Ledger Table */}
        <div className="lg:col-span-7 space-y-5">
          {selectedVoucher && (
            <div className="rounded-xl border-2 border-[#143A32] bg-[#FFFDF8] p-6 print-sheet space-y-4">
              <div className="flex items-start justify-between gap-4 border-b border-[#D9D5C9] pb-4">
                <div>
                  <p className="text-xs font-semibold text-[#B87A2A] uppercase tracking-wider">
                    Gift Voucher · Monetary Face Value
                  </p>
                  <h3 className="font-display text-3xl font-bold text-[#143A32]">
                    {invoiceTemplate.tradingName}
                  </h3>
                  <p className="text-xs text-[#5B615E]">
                    {invoiceTemplate.address} · Ph {invoiceTemplate.phone}
                  </p>
                </div>
                <div className="text-right">
                  <p className="font-mono text-3xl font-bold text-[#1A1E1D] tabular-nums">
                    {formatNZD(selectedVoucher.originalAmount)}
                  </p>
                  <p className="font-mono text-xs text-[#5B615E] mt-1">
                    Balance: {formatNZD(selectedVoucher.remainingBalance)}
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4 text-sm">
                <div>
                  <p className="text-xs text-[#5B615E]">For</p>
                  <p className="font-semibold text-[#1A1E1D]">{selectedVoucher.recipientName}</p>
                </div>
                <div>
                  <p className="text-xs text-[#5B615E]">Voucher Code</p>
                  <p className="font-mono text-base font-bold text-[#143A32]">{selectedVoucher.code}</p>
                </div>
                <div>
                  <p className="text-xs text-[#5B615E]">Issued</p>
                  <p className="text-xs font-mono text-[#1A1E1D]">
                    {getNzDateTimeString(new Date(selectedVoucher.createdAtIso))}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-[#5B615E]">Valid Until</p>
                  <p className="text-xs font-mono text-[#1A1E1D]">{selectedVoucher.expiresAt}</p>
                </div>
              </div>

              {selectedVoucher.note && (
                <p className="text-sm italic text-[#5B615E]">&ldquo;{selectedVoucher.note}&rdquo;</p>
              )}

              <p className="border-t border-[#D9D5C9] pt-3 text-[11px] text-[#5B615E]">
                Non-taxable monetary voucher — $0.00 GST charged on sale (NZ GST Act 1985). GST of 15% applies when redeemed for food or beverage supplies.
              </p>

              <div className="no-print flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1.5 rounded-md bg-[#143A32] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0E2B25] cursor-pointer"
                >
                  <Printer className="h-3.5 w-3.5" />
                  Print Voucher &amp; GST-Exempt Receipt
                </button>
              </div>
            </div>
          )}

          <div className="flex items-center justify-between gap-3">
            <h2 className="text-base font-semibold text-[#1A1E1D]">
              Issued Vouchers ({filtered.length})
            </h2>
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search code or name..."
              className="rounded-md border border-[#D9D5C9] bg-white px-3 py-1.5 text-sm"
            />
          </div>

          {filtered.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[#D9D5C9] bg-white p-10 text-center text-sm text-[#5B615E]">
              No vouchers issued yet. Create one using the form on the left.
            </div>
          ) : (
            <div className="overflow-x-auto rounded-xl border border-[#D9D5C9] bg-white">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-[#D9D5C9] bg-[#F6F5F1] text-left text-xs text-[#5B615E]">
                    <th className="px-4 py-2.5 font-medium">Code</th>
                    <th className="px-4 py-2.5 font-medium">Recipient</th>
                    <th className="px-4 py-2.5 font-medium">Status</th>
                    <th className="px-4 py-2.5 text-right font-medium">Original</th>
                    <th className="px-4 py-2.5 text-right font-medium">Balance</th>
                    <th className="px-4 py-2.5 text-right font-medium">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#ECEAE3]">
                  {filtered.map((v) => (
                    <tr
                      key={v.id}
                      onClick={() => setSelectedVoucher(v)}
                      className="cursor-pointer hover:bg-[#F6F5F1]"
                    >
                      <td className="px-4 py-3 font-mono text-xs font-semibold text-[#143A32]">
                        {v.code}
                      </td>
                      <td className="px-4 py-3">
                        <span className="font-medium text-[#1A1E1D]">{v.recipientName}</span>
                        <span className="block text-[11px] text-[#5B615E]">
                          {v.paymentMethod.toUpperCase()} · GST $0.00 at sale
                        </span>
                      </td>
                      <td className="px-4 py-3 text-xs font-medium uppercase text-[#5B615E]">
                        {v.status}
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums text-[#5B615E]">
                        {formatNZD(v.originalAmount)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums font-semibold text-[#1A1E1D]">
                        {formatNZD(v.remainingBalance)}
                      </td>
                      <td className="px-4 py-3 text-right">
                        {v.status === 'active' && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              voidVoucher(v.id);
                            }}
                            className="inline-flex items-center gap-1 text-xs text-[#5B615E] hover:text-red-700 cursor-pointer"
                            title="Void voucher"
                          >
                            <Ban className="h-3.5 w-3.5" />
                            Void
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
