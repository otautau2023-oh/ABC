import { useMemo, useState } from 'react';
import {
  Lock,
  LogOut,
  Printer,
  Download,
  UserPlus,
  Trash2,
  Check,
  CreditCard,
} from 'lucide-react';
import { usePub } from '../context/PubContext';
import {
  EftposConfig,
  InvoiceTemplate,
  StaffMember,
  StaffRole,
} from '../types/pub';
import {
  exclFromInclusive,
  formatNZD,
  getNzBusinessDate,
  getNzDateTimeString,
  gstFromInclusive,
} from '../data/menu';
import { apiFetch } from '../lib/apiClient';

type ManagerTab = 'eod' | 'staff' | 'invoice' | 'eftpos';

export function ManagerView() {
  const {
    user,
    isAdmin,
    signInGoogle,
    signOutUser,
    cloudSynced,
    payments,
    vouchers,
    staff,
    invoiceTemplate,
    eftposConfig,
    tillOpeningFloat,
    saveStaffMember,
    deleteStaffMember,
    saveInvoiceTemplate,
    saveEftposConfig,
    saveTillOpeningFloat,
    showToast,
  } = usePub();

  const [tab, setTab] = useState<ManagerTab>('eod');
  const [dateRange, setDateRange] = useState<'today' | '7d' | 'all'>('today');
  const [floatInput, setFloatInput] = useState(String(tillOpeningFloat));

  // Staff form state
  const [sName, setSName] = useState('');
  const [sEmail, setSEmail] = useState('');
  const [sRole, setSRole] = useState<StaffRole>('bar_staff');
  const [sPin, setSPin] = useState('');
  const [sPerms, setSPerms] = useState({
    canTakeOrders: true,
    canProcessPayments: true,
    canVoidItems: false,
    canSellVouchers: true,
    canConfigurePrinters: false,
    canEditTables: false,
    canViewReports: false,
    canManageStaff: false,
  });

  // Invoice designer draft
  const [invDraft, setInvDraft] = useState<InvoiceTemplate>(invoiceTemplate);
  // EFTPOS config draft
  const [eftDraft, setEftDraft] = useState<EftposConfig>(eftposConfig);
  const [settlementMsg, setSettlementMsg] = useState('');

  const todayBiz = getNzBusinessDate();
  const sevenDaysAgo = useMemo(() => {
    const d = new Date();
    d.setDate(d.getDate() - 6);
    return getNzBusinessDate(d);
  }, []);

  const scopedPayments = useMemo(
    () =>
      payments.filter((p) => {
        if (dateRange === 'today') return p.businessDate === todayBiz;
        if (dateRange === '7d') return p.businessDate >= sevenDaysAgo;
        return true;
      }),
    [payments, dateRange, todayBiz, sevenDaysAgo]
  );

  const scopedVoucherSales = useMemo(
    () =>
      vouchers.filter((v) => {
        if (v.status === 'void') return false;
        if (dateRange === 'today') return v.businessDate === todayBiz;
        if (dateRange === '7d') return v.businessDate >= sevenDaysAgo;
        return true;
      }),
    [vouchers, dateRange, todayBiz, sevenDaysAgo]
  );

  const summary = useMemo(() => {
    const eftpos = scopedPayments.reduce((s, p) => s + p.eftposAmount, 0);
    const cash = scopedPayments.reduce((s, p) => s + p.cashAmount, 0);
    const voucherRedeem = scopedPayments.reduce((s, p) => s + p.voucherAmount, 0);
    const cashOut = scopedPayments.reduce((s, p) => s + p.cashOut, 0);
    const surcharge = scopedPayments.reduce((s, p) => s + p.surcharge, 0);
    const taxableGross = scopedPayments.reduce((s, p) => s + p.gstInclusive, 0);
    const gstPayable = gstFromInclusive(taxableGross);
    const netExcl = exclFromInclusive(taxableGross);

    const voucherSoldEftpos = scopedVoucherSales
      .filter((v) => v.paymentMethod === 'eftpos')
      .reduce((s, v) => s + v.originalAmount, 0);
    const voucherSoldCash = scopedVoucherSales
      .filter((v) => v.paymentMethod === 'cash')
      .reduce((s, v) => s + v.originalAmount, 0);
    const voucherSoldTotal = voucherSoldEftpos + voucherSoldCash;

    const expectedDrawer = tillOpeningFloat + cash + voucherSoldCash - cashOut;

    return {
      eftpos,
      cash,
      voucherRedeem,
      cashOut,
      surcharge,
      taxableGross,
      gstPayable,
      netExcl,
      voucherSoldEftpos,
      voucherSoldCash,
      voucherSoldTotal,
      expectedDrawer,
    };
  }, [scopedPayments, scopedVoucherSales, tillOpeningFloat]);

  const handleAddStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sName.trim() || !sEmail.trim()) return;
    let pinCodeHash: string | undefined;
    if (sPin.trim()) {
      if (!/^\d{4,6}$/.test(sPin.trim())) {
        showToast('POS PIN must be 4 to 6 digits.');
        return;
      }
      try {
        const res = await apiFetch('/api/staff/hash-pin', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ pin: sPin.trim() }),
        });
        const data = await res.json();
        pinCodeHash = data.pinCodeHash;
      } catch {
        showToast('Unable to hash PIN on server.');
        return;
      }
    }

    const member: StaffMember = {
      id: `staff-${Date.now()}`,
      name: sName.trim(),
      email: sEmail.trim().toLowerCase(),
      role: sRole,
      pinCodeHash,
      active: true,
      ...sPerms,
    };
    await saveStaffMember(member);
    setSName('');
    setSEmail('');
    setSPin('');
  };

  const handleExportCsv = () => {
    const header = [
      'Invoice',
      'Date',
      'Tab',
      'Table',
      'Method',
      'EFTPOS',
      'Cash',
      'VoucherRedeemed',
      'GST_Excl',
      'GST_15pct',
      'GST_Incl',
      'Staff',
    ];
    const rows = scopedPayments.map((p) => [
      p.invoiceNumber,
      p.businessDate,
      p.tabNumber,
      p.tableName,
      p.method,
      p.eftposAmount.toFixed(2),
      p.cashAmount.toFixed(2),
      p.voucherAmount.toFixed(2),
      p.gstExclusive.toFixed(2),
      p.gstAmount.toFixed(2),
      p.gstInclusive.toFixed(2),
      p.staffName,
    ]);
    const csv = [header, ...rows].map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `otautau-hotel-sales-${todayBiz}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('Exported sales report CSV');
  };

  const handleEftposSettlement = async () => {
    setSettlementMsg('Running EFTPOS NZ end-of-day batch settlement...');
    try {
      const res = await apiFetch('/api/eftpos/transaction', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type: 'settlement', reference: `Z-${todayBiz}` }),
      });
      const data = await res.json();
      setSettlementMsg(
        `Settlement ${data.responseText || 'OK'} · Auth ${data.authCode || ''} · ${data.timestampNz || ''}`
      );
      showToast('EFTPOS NZ batch settlement complete');
    } catch {
      setSettlementMsg('Unable to reach EFTPOS NZ settlement endpoint.');
    }
  };

  // Restricted Gate: require verified Google Sign-In
  if (!user || !isAdmin) {
    return (
      <div className="mx-auto max-w-lg py-16 text-center space-y-5">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[#143A32]/10 text-[#143A32]">
          <Lock className="h-6 w-6" />
        </div>
        <div className="space-y-2">
          <h1 className="font-display text-3xl font-bold text-[#1A1E1D]">Restricted Manager Console</h1>
          <p className="text-sm text-[#5B615E] leading-relaxed">
            Sign in with your verified Google account ({user?.email || 'manager / owner'}) to manage staff logins, permissions, GST tax invoices, EFTPOS NZ settings, and end-of-day sales reports.
          </p>
        </div>
        <div className="flex flex-col items-center gap-3">
          <button
            type="button"
            onClick={signInGoogle}
            className="rounded-md bg-[#143A32] px-6 py-3 text-sm font-semibold text-white hover:bg-[#0E2B25] cursor-pointer"
          >
            Sign in with Google
          </button>
          {user && !isAdmin && (
            <div className="space-y-2">
              <p className="text-xs text-red-700">
                Signed in as {user.email}, which does not currently hold manager permissions.
              </p>
              <button
                type="button"
                onClick={signOutUser}
                className="text-xs font-medium text-[#5B615E] underline cursor-pointer"
              >
                Sign out and switch account
              </button>
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-3xl md:text-4xl font-bold text-[#1A1E1D]">
            Manager Console &amp; Reports
          </h1>
          <p className="text-xs text-[#5B615E]">
            Signed in as {user.email} · {cloudSynced ? 'Live Firestore sync active' : 'Local cache active'}
          </p>
        </div>

        <button
          type="button"
          onClick={signOutUser}
          className="inline-flex items-center gap-1.5 rounded-md border border-[#D9D5C9] bg-white px-3 py-1.5 text-xs font-medium text-[#1A1E1D] hover:bg-[#ECEAE3] cursor-pointer self-start"
        >
          <LogOut className="h-3.5 w-3.5" />
          Sign Out
        </button>
      </div>

      {/* Manager Sub-Navigation */}
      <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar border-b border-[#D9D5C9] pb-1">
        {(
          [
            ['eod', 'Sales & End-of-Day'],
            ['staff', 'Staff & Permissions'],
            ['invoice', 'GST Invoice Designer'],
            ['eftpos', 'EFTPOS NZ Terminal'],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setTab(id)}
            className={`px-4 py-2 text-sm font-medium border-b-2 cursor-pointer whitespace-nowrap ${
              tab === id
                ? 'border-[#143A32] text-[#143A32]'
                : 'border-transparent text-[#5B615E] hover:text-[#1A1E1D]'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* ---------- EOD & Sales Reports ---------- */}
      {tab === 'eod' && (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3 no-print">
            <div className="flex items-center gap-1 rounded-lg bg-[#ECEAE3] p-1">
              {(
                [
                  ['today', 'Today (NZ)'],
                  ['7d', 'Last 7 Days'],
                  ['all', 'All Records'],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setDateRange(id)}
                  className={`rounded-md px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                    dateRange === id ? 'bg-white text-[#143A32] shadow-sm' : 'text-[#5B615E]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={handleEftposSettlement}
                className="inline-flex items-center gap-1.5 rounded-md border border-[#D9D5C9] bg-white px-3.5 py-2 text-xs font-semibold text-[#1A1E1D] hover:bg-[#ECEAE3] cursor-pointer"
              >
                <CreditCard className="h-3.5 w-3.5" />
                EFTPOS Batch Settle
              </button>
              <button
                type="button"
                onClick={handleExportCsv}
                className="inline-flex items-center gap-1.5 rounded-md border border-[#D9D5C9] bg-white px-3.5 py-2 text-xs font-semibold text-[#1A1E1D] hover:bg-[#ECEAE3] cursor-pointer"
              >
                <Download className="h-3.5 w-3.5" />
                Export CSV
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 rounded-md bg-[#143A32] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0E2B25] cursor-pointer"
              >
                <Printer className="h-3.5 w-3.5" />
                Print Z-Report
              </button>
            </div>
          </div>

          {settlementMsg && (
            <p className="rounded-md border border-[#143A32]/20 bg-[#143A32]/5 px-4 py-2.5 font-mono text-xs text-[#143A32]">
              {settlementMsg}
            </p>
          )}

          {/* Tender Summary Row */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 print-sheet">
            <div className="rounded-xl border border-[#D9D5C9] bg-white p-5">
              <p className="text-xs text-[#5B615E]">EFTPOS / Card Sales</p>
              <p className="mt-1 font-mono text-2xl font-bold tabular-nums text-[#1A1E1D]">
                {formatNZD(summary.eftpos)}
              </p>
              <p className="mt-1 text-[11px] text-[#5B615E]">
                Plus voucher by card: {formatNZD(summary.voucherSoldEftpos)}
              </p>
            </div>
            <div className="rounded-xl border border-[#D9D5C9] bg-white p-5">
              <p className="text-xs text-[#5B615E]">Cash Sales</p>
              <p className="mt-1 font-mono text-2xl font-bold tabular-nums text-[#1A1E1D]">
                {formatNZD(summary.cash)}
              </p>
              <p className="mt-1 text-[11px] text-[#5B615E]">
                Plus voucher by cash: {formatNZD(summary.voucherSoldCash)}
              </p>
            </div>
            <div className="rounded-xl border border-[#D9D5C9] bg-white p-5">
              <p className="text-xs text-[#5B615E]">Vouchers Redeemed</p>
              <p className="mt-1 font-mono text-2xl font-bold tabular-nums text-[#1A1E1D]">
                {formatNZD(summary.voucherRedeem)}
              </p>
              <p className="mt-1 text-[11px] text-[#5B615E]">Taxable supply (GST incl.)</p>
            </div>
            <div className="rounded-xl border border-[#143A32] bg-[#143A32] p-5 text-white">
              <p className="text-xs text-white/75">NZ GST Payable (15%)</p>
              <p className="mt-1 font-mono text-2xl font-bold tabular-nums">
                {formatNZD(summary.gstPayable)}
              </p>
              <p className="mt-1 text-[11px] text-[#E5C287]">
                From taxable {formatNZD(summary.taxableGross)}
              </p>
            </div>
          </div>

          {/* Reconciliation Table + Cash Drawer */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="rounded-xl border border-[#D9D5C9] bg-white p-5 space-y-3">
              <h2 className="text-base font-semibold text-[#1A1E1D]">
                End-of-Day NZ GST Reconciliation
              </h2>
              <dl className="divide-y divide-[#ECEAE3] text-sm">
                <div className="flex justify-between py-2">
                  <dt className="text-[#5B615E]">Taxable food &amp; drink sales (excl. GST)</dt>
                  <dd className="font-mono tabular-nums">{formatNZD(summary.netExcl)}</dd>
                </div>
                <div className="flex justify-between py-2">
                  <dt className="text-[#5B615E]">15% GST output tax (3/23 formula)</dt>
                  <dd className="font-mono tabular-nums font-semibold">{formatNZD(summary.gstPayable)}</dd>
                </div>
                <div className="flex justify-between py-2">
                  <dt className="font-medium text-[#1A1E1D]">Total taxable turnover (incl. GST)</dt>
                  <dd className="font-mono tabular-nums font-bold">{formatNZD(summary.taxableGross)}</dd>
                </div>
                <div className="flex justify-between py-2">
                  <dt className="text-[#5B615E]">Gift vouchers sold (GST-exempt, $0 GST)</dt>
                  <dd className="font-mono tabular-nums text-[#B87A2A] font-semibold">
                    {formatNZD(summary.voucherSoldTotal)}
                  </dd>
                </div>
              </dl>
            </div>

            <div className="rounded-xl border border-[#D9D5C9] bg-white p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-base font-semibold text-[#1A1E1D]">Cash Drawer Balance</h2>
                <div className="flex items-center gap-1.5 text-xs no-print">
                  <span className="text-[#5B615E]">Float $</span>
                  <input
                    type="number"
                    value={floatInput}
                    onChange={(e) => setFloatInput(e.target.value)}
                    className="w-20 rounded border border-[#D9D5C9] px-2 py-1 font-mono text-xs"
                  />
                  <button
                    type="button"
                    onClick={() => saveTillOpeningFloat(Math.max(0, Number(floatInput) || 0))}
                    className="rounded bg-[#ECEAE3] px-2 py-1 font-semibold hover:bg-[#D9D5C9] cursor-pointer"
                  >
                    Set
                  </button>
                </div>
              </div>
              <dl className="divide-y divide-[#ECEAE3] text-sm">
                <div className="flex justify-between py-2">
                  <dt className="text-[#5B615E]">Opening float</dt>
                  <dd className="font-mono tabular-nums">{formatNZD(tillOpeningFloat)}</dd>
                </div>
                <div className="flex justify-between py-2">
                  <dt className="text-[#5B615E]">Cash sales + cash vouchers</dt>
                  <dd className="font-mono tabular-nums">
                    +{formatNZD(summary.cash + summary.voucherSoldCash)}
                  </dd>
                </div>
                <div className="flex justify-between py-2">
                  <dt className="text-[#5B615E]">EFTPOS cash out given</dt>
                  <dd className="font-mono tabular-nums">−{formatNZD(summary.cashOut)}</dd>
                </div>
                <div className="flex justify-between py-2 font-bold text-[#143A32]">
                  <dt>Expected cash in till</dt>
                  <dd className="font-mono tabular-nums">{formatNZD(summary.expectedDrawer)}</dd>
                </div>
              </dl>
            </div>
          </div>

          {/* Transaction Ledger */}
          <div>
            <h2 className="mb-3 text-base font-semibold text-[#1A1E1D]">
              Settled Payments ({scopedPayments.length})
            </h2>
            {scopedPayments.length === 0 ? (
              <div className="rounded-xl border border-dashed border-[#D9D5C9] bg-white p-10 text-center text-sm text-[#5B615E]">
                No payments recorded for this period yet. Settle an order tab to populate your EOD summary.
              </div>
            ) : (
              <div className="overflow-x-auto rounded-xl border border-[#D9D5C9] bg-white">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-[#D9D5C9] bg-[#F6F5F1] text-left text-xs text-[#5B615E]">
                      <th className="px-4 py-2.5 font-medium">Invoice</th>
                      <th className="px-4 py-2.5 font-medium">Time</th>
                      <th className="px-4 py-2.5 font-medium">Table / Staff</th>
                      <th className="px-4 py-2.5 font-medium">Tender</th>
                      <th className="px-4 py-2.5 text-right font-medium">GST (15%)</th>
                      <th className="px-4 py-2.5 text-right font-medium">Total</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#ECEAE3]">
                    {scopedPayments.map((p) => (
                      <tr key={p.id}>
                        <td className="px-4 py-3 font-mono text-xs font-semibold text-[#143A32]">
                          {p.invoiceNumber}
                        </td>
                        <td className="px-4 py-3 font-mono text-xs text-[#5B615E]">
                          {getNzDateTimeString(new Date(p.createdAtIso))}
                        </td>
                        <td className="px-4 py-3 text-xs text-[#5B615E]">
                          {p.tableName} · {p.staffName}
                        </td>
                        <td className="px-4 py-3 text-xs uppercase font-medium text-[#1A1E1D]">
                          {p.method}
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums text-xs text-[#5B615E]">
                          {formatNZD(p.gstAmount)}
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums font-semibold">
                          {formatNZD(p.gstInclusive)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ---------- Staff & Permissions ---------- */}
      {tab === 'staff' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <form
            onSubmit={handleAddStaff}
            className="lg:col-span-5 rounded-xl border border-[#D9D5C9] bg-white p-5 space-y-4"
          >
            <div className="flex items-center gap-2">
              <UserPlus className="h-5 w-5 text-[#143A32]" />
              <h2 className="text-base font-semibold text-[#1A1E1D]">Add Staff Login</h2>
            </div>

            <label className="block">
              <span className="mb-1 block text-xs text-[#5B615E]">Full Name</span>
              <input
                required
                type="text"
                value={sName}
                onChange={(e) => setSName(e.target.value)}
                placeholder="e.g. Sam Patel"
                className="w-full rounded-md border border-[#D9D5C9] px-3 py-2 text-sm"
              />
            </label>
            <label className="block">
              <span className="mb-1 block text-xs text-[#5B615E]">Login Email</span>
              <input
                required
                type="email"
                value={sEmail}
                onChange={(e) => setSEmail(e.target.value)}
                placeholder="staff@otautauhotel.co.nz"
                className="w-full rounded-md border border-[#D9D5C9] px-3 py-2 text-sm"
              />
            </label>
            <div className="grid grid-cols-2 gap-3">
              <label className="block">
                <span className="mb-1 block text-xs text-[#5B615E]">Role</span>
                <select
                  value={sRole}
                  onChange={(e) => setSRole(e.target.value as StaffRole)}
                  className="w-full rounded-md border border-[#D9D5C9] px-3 py-2 text-sm"
                >
                  <option value="duty_manager">Duty Manager</option>
                  <option value="bar_staff">Bar Staff</option>
                  <option value="kitchen">Kitchen</option>
                  <option value="wait_staff">Wait Staff</option>
                  <option value="owner">Owner</option>
                </select>
              </label>
              <label className="block">
                <span className="mb-1 block text-xs text-[#5B615E]">POS PIN (4–6 digits)</span>
                <input
                  type="password"
                  inputMode="numeric"
                  value={sPin}
                  onChange={(e) => setSPin(e.target.value)}
                  placeholder="Hashed on server"
                  className="w-full rounded-md border border-[#D9D5C9] px-3 py-2 font-mono text-sm"
                />
              </label>
            </div>

            <div className="space-y-2 border-t border-[#ECEAE3] pt-3">
              <p className="text-xs font-semibold text-[#5B615E]">Permissions</p>
              <div className="grid grid-cols-2 gap-2 text-xs">
                {(
                  [
                    ['canTakeOrders', 'Take Orders'],
                    ['canProcessPayments', 'Take Payments'],
                    ['canVoidItems', 'Void Items'],
                    ['canSellVouchers', 'Sell Vouchers'],
                    ['canConfigurePrinters', 'Configure Printers'],
                    ['canEditTables', 'Edit Tables'],
                    ['canViewReports', 'View Reports'],
                    ['canManageStaff', 'Manage Staff'],
                  ] as const
                ).map(([key, label]) => (
                  <label key={key} className="flex cursor-pointer items-center gap-2">
                    <input
                      type="checkbox"
                      checked={sPerms[key]}
                      onChange={(e) => setSPerms({ ...sPerms, [key]: e.target.checked })}
                      className="accent-[#143A32]"
                    />
                    {label}
                  </label>
                ))}
              </div>
            </div>

            <button
              type="submit"
              className="w-full rounded-md bg-[#143A32] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#0E2B25] cursor-pointer"
            >
              Save Staff Account
            </button>
          </form>

          <div className="lg:col-span-7 space-y-3">
            {staff.map((m) => (
              <div
                key={m.id}
                className="rounded-xl border border-[#D9D5C9] bg-white p-4 space-y-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-semibold text-[#1A1E1D]">{m.name}</h3>
                    <p className="text-xs text-[#5B615E]">
                      {m.email} · {m.role.replace('_', ' ')} {m.pinCodeHash ? '· PIN set' : ''}
                    </p>
                  </div>
                  <div className="flex items-center gap-3">
                    <label className="flex cursor-pointer items-center gap-1.5 text-xs text-[#5B615E]">
                      <input
                        type="checkbox"
                        checked={m.active}
                        onChange={() => saveStaffMember({ ...m, active: !m.active })}
                        className="accent-[#143A32]"
                      />
                      Active
                    </label>
                    {m.role !== 'owner' && (
                      <button
                        type="button"
                        onClick={() => deleteStaffMember(m.id)}
                        className="text-[#5B615E] hover:text-red-700 cursor-pointer"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                </div>
                <div className="flex flex-wrap gap-2 text-[11px] text-[#5B615E]">
                  {m.canTakeOrders && <span>Orders</span>}
                  {m.canProcessPayments && <span>· Payments</span>}
                  {m.canVoidItems && <span>· Voids</span>}
                  {m.canSellVouchers && <span>· Vouchers</span>}
                  {m.canConfigurePrinters && <span>· Printers</span>}
                  {m.canViewReports && <span>· Reports</span>}
                  {m.canManageStaff && <span>· Staff Admin</span>}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ---------- GST Invoice Designer ---------- */}
      {tab === 'invoice' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-6 rounded-xl border border-[#D9D5C9] bg-white p-5 space-y-4">
            <h2 className="text-base font-semibold text-[#1A1E1D]">
              NZ GST Tax Invoice Designer
            </h2>
            <p className="text-xs text-[#5B615E]">
              Configured for New Zealand IRD Taxable Supply Information rules (15% GST, supplier GST number, date of supply, buyer details for supplies over $1,000).
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="block">
                <span className="mb-1 block text-xs text-[#5B615E]">Trading Name</span>
                <input
                  type="text"
                  value={invDraft.tradingName}
                  onChange={(e) => setInvDraft({ ...invDraft, tradingName: e.target.value })}
                  className="w-full rounded-md border border-[#D9D5C9] px-3 py-2 text-sm"
                />
              </label>
              <label className="block">
                <span className="mb-1 block text-xs text-[#5B615E]">Legal Entity Name</span>
                <input
                  type="text"
                  value={invDraft.legalName}
                  onChange={(e) => setInvDraft({ ...invDraft, legalName: e.target.value })}
                  className="w-full rounded-md border border-[#D9D5C9] px-3 py-2 text-sm"
                />
              </label>
              <label className="block">
                <span className="mb-1 block text-xs text-[#5B615E]">NZ GST Number (XXX-XXX-XXX)</span>
                <input
                  type="text"
                  value={invDraft.gstNumber}
                  onChange={(e) => setInvDraft({ ...invDraft, gstNumber: e.target.value })}
                  className="w-full rounded-md border border-[#D9D5C9] px-3 py-2 font-mono text-sm"
                />
              </label>
              <label className="block">
                <span className="mb-1 block text-xs text-[#5B615E]">Invoice Prefix</span>
                <input
                  type="text"
                  value={invDraft.invoicePrefix}
                  onChange={(e) => setInvDraft({ ...invDraft, invoicePrefix: e.target.value })}
                  className="w-full rounded-md border border-[#D9D5C9] px-3 py-2 font-mono text-sm"
                />
              </label>
              <label className="col-span-full block">
                <span className="mb-1 block text-xs text-[#5B615E]">Physical Address</span>
                <input
                  type="text"
                  value={invDraft.address}
                  onChange={(e) => setInvDraft({ ...invDraft, address: e.target.value })}
                  className="w-full rounded-md border border-[#D9D5C9] px-3 py-2 text-sm"
                />
              </label>
              <label className="block">
                <span className="mb-1 block text-xs text-[#5B615E]">Phone</span>
                <input
                  type="text"
                  value={invDraft.phone}
                  onChange={(e) => setInvDraft({ ...invDraft, phone: e.target.value })}
                  className="w-full rounded-md border border-[#D9D5C9] px-3 py-2 text-sm"
                />
              </label>
              <label className="block">
                <span className="mb-1 block text-xs text-[#5B615E]">Email</span>
                <input
                  type="email"
                  value={invDraft.email}
                  onChange={(e) => setInvDraft({ ...invDraft, email: e.target.value })}
                  className="w-full rounded-md border border-[#D9D5C9] px-3 py-2 text-sm"
                />
              </label>
              <label className="col-span-full block">
                <span className="mb-1 block text-xs text-[#5B615E]">Bank Account (optional for account invoices)</span>
                <input
                  type="text"
                  value={invDraft.bankAccount}
                  onChange={(e) => setInvDraft({ ...invDraft, bankAccount: e.target.value })}
                  className="w-full rounded-md border border-[#D9D5C9] px-3 py-2 font-mono text-sm"
                />
              </label>
            </div>

            <div className="space-y-2 text-xs">
              <label className="flex cursor-pointer items-center gap-2">
                <input
                  type="checkbox"
                  checked={invDraft.showGstExclusiveColumn}
                  onChange={(e) => setInvDraft({ ...invDraft, showGstExclusiveColumn: e.target.checked })}
                  className="accent-[#143A32]"
                />
                Show GST-Exclusive column
              </label>
              <label className="flex cursor-pointer items-center gap-2">
                <input
                  type="checkbox"
                  checked={invDraft.showBuyerDetailsBlock}
                  onChange={(e) => setInvDraft({ ...invDraft, showBuyerDetailsBlock: e.target.checked })}
                  className="accent-[#143A32]"
                />
                Always include Buyer Details block (mandatory over $1,000 NZD)
              </label>
              <label className="flex cursor-pointer items-center gap-2">
                <input
                  type="checkbox"
                  checked={invDraft.showPaymentBreakdown}
                  onChange={(e) => setInvDraft({ ...invDraft, showPaymentBreakdown: e.target.checked })}
                  className="accent-[#143A32]"
                />
                Show EFTPOS / Cash / Voucher tender breakdown
              </label>
            </div>

            <label className="block">
              <span className="mb-1 block text-xs text-[#5B615E]">Invoice Footer Terms</span>
              <textarea
                rows={2}
                value={invDraft.footerNote}
                onChange={(e) => setInvDraft({ ...invDraft, footerNote: e.target.value })}
                className="w-full rounded-md border border-[#D9D5C9] px-3 py-2 text-sm"
              />
            </label>

            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => saveInvoiceTemplate(invDraft)}
                className="inline-flex items-center gap-1.5 rounded-md bg-[#143A32] px-4 py-2 text-sm font-semibold text-white cursor-pointer"
              >
                <Check className="h-4 w-4" />
                Save Invoice Design
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 rounded-md border border-[#D9D5C9] bg-white px-4 py-2 text-sm font-medium cursor-pointer"
              >
                <Printer className="h-4 w-4" />
                Print Sample
              </button>
            </div>
          </div>

          {/* Live Invoice Preview */}
          <div className="lg:col-span-6 rounded-xl border border-[#D9D5C9] bg-white p-6 md:p-8 print-sheet space-y-5 text-xs">
            <div className="flex justify-between border-b border-[#D9D5C9] pb-4">
              <div>
                <h3 className="font-display text-3xl font-bold text-[#1A1E1D]">
                  {invDraft.tradingName}
                </h3>
                <p className="text-[#5B615E]">{invDraft.legalName}</p>
                <p className="text-[#5B615E]">{invDraft.address}</p>
                <p className="text-[#5B615E]">Ph {invDraft.phone} · {invDraft.email}</p>
              </div>
              <div className="text-right font-mono space-y-1">
                <p className="font-bold text-sm text-[#1A1E1D]">TAXABLE SUPPLY INFO</p>
                <p>No: {invDraft.invoicePrefix}-1001</p>
                <p>GST No: {invDraft.gstNumber}</p>
                <p>Date: {todayBiz}</p>
              </div>
            </div>

            {invDraft.showBuyerDetailsBlock && (
              <div className="border-b border-[#ECEAE3] pb-3 text-[#5B615E]">
                <span className="font-semibold text-[#1A1E1D]">Buyer: </span>
                Sample Corporate Customer · Otautau, Southland
              </div>
            )}

            <table className="w-full">
              <thead>
                <tr className="border-b border-[#D9D5C9] text-left text-[#5B615E]">
                  <th className="py-2">Description</th>
                  <th className="py-2 text-right">Qty</th>
                  {invDraft.showGstExclusiveColumn && <th className="py-2 text-right">Excl. GST</th>}
                  <th className="py-2 text-right">Incl. GST</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#ECEAE3]">
                <tr>
                  <td className="py-2">Ribeye Steak (250g)</td>
                  <td className="py-2 text-right font-mono">1</td>
                  {invDraft.showGstExclusiveColumn && <td className="py-2 text-right font-mono">$37.39</td>}
                  <td className="py-2 text-right font-mono">$43.00</td>
                </tr>
                <tr>
                  <td className="py-2">Speight&apos;s Gold Medal Ale (Pint)</td>
                  <td className="py-2 text-right font-mono">2</td>
                  {invDraft.showGstExclusiveColumn && <td className="py-2 text-right font-mono">$19.13</td>}
                  <td className="py-2 text-right font-mono">$22.00</td>
                </tr>
              </tbody>
            </table>

            <div className="ml-auto max-w-[230px] space-y-1 border-t border-[#D9D5C9] pt-3">
              <div className="flex justify-between">
                <span className="text-[#5B615E]">Subtotal excl. GST</span>
                <span className="font-mono">$56.52</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#5B615E]">NZ GST (15%)</span>
                <span className="font-mono">$8.48</span>
              </div>
              <div className="flex justify-between border-t border-[#D9D5C9] pt-2 font-bold text-sm text-[#1A1E1D]">
                <span>Total NZD</span>
                <span className="font-mono">$65.00</span>
              </div>
            </div>

            {invDraft.bankAccount && (
              <p className="font-mono text-[11px] text-[#5B615E]">
                Direct Credit Bank Acc: {invDraft.bankAccount}
              </p>
            )}
            <p className="text-[11px] text-[#5B615E] text-center">{invDraft.footerNote}</p>
          </div>
        </div>
      )}

      {/* ---------- EFTPOS NZ Settings ---------- */}
      {tab === 'eftpos' && (
        <div className="max-w-2xl rounded-xl border border-[#D9D5C9] bg-white p-6 space-y-4">
          <h2 className="text-base font-semibold text-[#1A1E1D]">
            EFTPOS NZ Terminal Configuration
          </h2>
          <p className="text-xs text-[#5B615E] leading-relaxed">
            Configure your New Zealand payment terminal parameters. Live card authorization keys stay strictly on the server via environment secrets (<span className="font-mono">EFTPOS_NZ_ENDPOINT</span>, <span className="font-mono">EFTPOS_NZ_API_KEY</span>, <span className="font-mono">EFTPOS_NZ_TERMINAL_ID</span>) and are never exposed in the browser.
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="block">
              <span className="mb-1 block text-xs text-[#5B615E]">NZ Provider</span>
              <select
                value={eftDraft.provider}
                onChange={(e) =>
                  setEftDraft({ ...eftDraft, provider: e.target.value as EftposConfig['provider'] })
                }
                className="w-full rounded-md border border-[#D9D5C9] px-3 py-2 text-sm"
              >
                <option value="Worldline / Paymark">Worldline / Paymark</option>
                <option value="Smartpay NZ">Smartpay NZ</option>
                <option value="Verifone Cloud">Verifone Cloud</option>
                <option value="Windcave">Windcave</option>
              </select>
            </label>
            <label className="block">
              <span className="mb-1 block text-xs text-[#5B615E]">Terminal ID</span>
              <input
                type="text"
                value={eftDraft.terminalId}
                onChange={(e) => setEftDraft({ ...eftDraft, terminalId: e.target.value })}
                className="w-full rounded-md border border-[#D9D5C9] px-3 py-2 font-mono text-sm"
              />
            </label>
            <label className="block">
              <span className="mb-1 block text-xs text-[#5B615E]">Merchant ID</span>
              <input
                type="text"
                value={eftDraft.merchantId}
                onChange={(e) => setEftDraft({ ...eftDraft, merchantId: e.target.value })}
                className="w-full rounded-md border border-[#D9D5C9] px-3 py-2 font-mono text-sm"
              />
            </label>
            <label className="block">
              <span className="mb-1 block text-xs text-[#5B615E]">Local Terminal IP</span>
              <input
                type="text"
                value={eftDraft.hostIp}
                onChange={(e) => setEftDraft({ ...eftDraft, hostIp: e.target.value })}
                className="w-full rounded-md border border-[#D9D5C9] px-3 py-2 font-mono text-sm"
              />
            </label>
            <label className="block">
              <span className="mb-1 block text-xs text-[#5B615E]">Card Surcharge % (NZ ComCom compliant)</span>
              <input
                type="number"
                min="0"
                max="5"
                step="0.1"
                value={eftDraft.surchargePercent}
                onChange={(e) =>
                  setEftDraft({ ...eftDraft, surchargePercent: Number(e.target.value) || 0 })
                }
                className="w-full rounded-md border border-[#D9D5C9] px-3 py-2 font-mono text-sm"
              />
            </label>
            <label className="block">
              <span className="mb-1 block text-xs text-[#5B615E]">Max Cash-Out (NZD)</span>
              <input
                type="number"
                min="0"
                max="500"
                step="10"
                value={eftDraft.maxCashOut}
                onChange={(e) =>
                  setEftDraft({ ...eftDraft, maxCashOut: Number(e.target.value) || 0 })
                }
                className="w-full rounded-md border border-[#D9D5C9] px-3 py-2 font-mono text-sm"
              />
            </label>
          </div>

          <div className="flex flex-wrap gap-4 text-xs">
            <label className="flex cursor-pointer items-center gap-2">
              <input
                type="checkbox"
                checked={eftDraft.allowCashOut}
                onChange={(e) => setEftDraft({ ...eftDraft, allowCashOut: e.target.checked })}
                className="accent-[#143A32]"
              />
              Allow EFTPOS Cash-Out
            </label>
            <label className="flex cursor-pointer items-center gap-2">
              <input
                type="checkbox"
                checked={eftDraft.printCustomerCopy}
                onChange={(e) => setEftDraft({ ...eftDraft, printCustomerCopy: e.target.checked })}
                className="accent-[#143A32]"
              />
              Print Customer Receipt Copy
            </label>
          </div>

          <button
            type="button"
            onClick={() => saveEftposConfig(eftDraft)}
            className="rounded-md bg-[#143A32] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#0E2B25] cursor-pointer"
          >
            Save EFTPOS NZ Settings
          </button>
        </div>
      )}
    </div>
  );
}
