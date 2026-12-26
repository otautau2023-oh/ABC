import { useMemo, useState } from 'react';
import { Printer, Download, Search, ReceiptText } from 'lucide-react';
import { usePub } from '../context/PubContext';
import {
  exclFromInclusive,
  formatNZD,
  getNzDateTimeString,
  gstFromInclusive,
} from '../data/menu';
import {
  CustomerGstDocketData,
  downloadEscPosBinary,
  formatCustomerGstDocketText,
} from '../lib/printerEngine';
import { apiFetch } from '../lib/apiClient';

export function GstDocketsView({
  onGoMenu,
}: {
  onGoMenu: () => void;
}) {
  const {
    payments,
    tabs,
    printers,
    invoiceTemplate,
    activeStaffName,
    triggerDirectPrint,
    clearPrintable,
    recordPrintJob,
    showToast,
  } = usePub();

  const [source, setSource] = useState<'sales' | 'tabs'>('sales');
  const [search, setSearch] = useState('');
  const [methodFilter, setMethodFilter] = useState<'all' | 'eftpos' | 'cash' | 'voucher' | 'split'>('all');
  const [format, setFormat] = useState<'80mm' | '58mm' | 'A4'>('80mm');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [buyerName, setBuyerName] = useState('');
  const [buyerAddress, setBuyerAddress] = useState('');

  const receiptPrinter = useMemo(
    () => printers.find((p) => p.station === 'receipt' && p.enabled) || printers[0],
    [printers]
  );

  const openTabs = useMemo(
    () => tabs.filter((t) => t.status === 'open' || t.status === 'held'),
    [tabs]
  );

  const filteredPayments = useMemo(() => {
    const q = search.trim().toLowerCase();
    return payments.filter((p) => {
      if (methodFilter !== 'all' && p.method !== methodFilter) return false;
      if (!q) return true;
      return (
        p.invoiceNumber.toLowerCase().includes(q) ||
        p.tabNumber.toLowerCase().includes(q) ||
        p.tableName.toLowerCase().includes(q) ||
        p.staffName.toLowerCase().includes(q) ||
        (p.voucherCode || '').toLowerCase().includes(q)
      );
    });
  }, [payments, search, methodFilter]);

  const filteredTabs = useMemo(() => {
    const q = search.trim().toLowerCase();
    return openTabs.filter((t) => {
      if (!q) return true;
      return (
        t.tabNumber.toLowerCase().includes(q) ||
        t.name.toLowerCase().includes(q) ||
        (t.tableName || '').toLowerCase().includes(q) ||
        t.staffName.toLowerCase().includes(q)
      );
    });
  }, [openTabs, search]);

  const selectedDocket: CustomerGstDocketData | null = useMemo(() => {
    if (source === 'sales') {
      const payment =
        filteredPayments.find((p) => p.id === selectedId) || filteredPayments[0];
      if (!payment) return null;
      const linkedTab = payment.tabId ? tabs.find((t) => t.id === payment.tabId) : undefined;
      const rawItems = linkedTab
        ? linkedTab.items.filter(
            (i) =>
              !i.voided &&
              (payment.seatFilter === 'ALL' || i.seat === payment.seatFilter)
          )
        : [];
      return {
        invoiceNumber: payment.invoiceNumber,
        tabNumber: payment.tabNumber,
        tableName: payment.tableName,
        staffName: payment.staffName,
        dateTimeNz: getNzDateTimeString(new Date(payment.createdAtIso)),
        seatLabel: payment.seatFilter,
        isQuote: false,
        buyerName: buyerName.trim() || undefined,
        buyerAddress: buyerAddress.trim() || undefined,
        items: rawItems.map((i) => ({
          qty: i.qty,
          name: i.name,
          unitPrice: i.unitPrice,
          seat: i.seat,
          choices: i.choices,
        })),
        gstInclusive: payment.gstInclusive,
        gstExclusive: payment.gstExclusive,
        gstAmount: payment.gstAmount,
        surcharge: payment.surcharge,
        cashOut: payment.cashOut,
        method: payment.method,
        eftposAmount: payment.eftposAmount,
        cashAmount: payment.cashAmount,
        voucherAmount: payment.voucherAmount,
        voucherCode: payment.voucherCode,
        eftposRef: payment.eftposRef,
        cardType: payment.cardType,
      };
    }

    const tab = filteredTabs.find((t) => t.id === selectedId) || filteredTabs[0];
    if (!tab) return null;
    const activeItems = tab.items.filter((i) => !i.voided);
    return {
      invoiceNumber: `QUOTE-${tab.tabNumber}`,
      tabNumber: tab.tabNumber,
      tableName: tab.tableName || 'Bar',
      staffName: tab.staffName || activeStaffName,
      dateTimeNz: getNzDateTimeString(new Date(tab.updatedAtIso)),
      isQuote: true,
      buyerName: buyerName.trim() || tab.customerName || undefined,
      buyerAddress: buyerAddress.trim() || undefined,
      items: activeItems.map((i) => ({
        qty: i.qty,
        name: i.name,
        unitPrice: i.unitPrice,
        seat: i.seat,
        choices: i.choices,
      })),
      gstInclusive: tab.total,
      gstExclusive: exclFromInclusive(tab.total),
      gstAmount: gstFromInclusive(tab.total),
    };
  }, [source, filteredPayments, filteredTabs, selectedId, tabs, buyerName, buyerAddress, activeStaffName]);

  const thermalText = useMemo(() => {
    if (!selectedDocket || format === 'A4') return '';
    return formatCustomerGstDocketText(selectedDocket, invoiceTemplate, format);
  }, [selectedDocket, invoiceTemplate, format]);

  const handlePrintDocket = async () => {
    if (!selectedDocket) return;
    if (format === 'A4') {
      clearPrintable();
      window.setTimeout(() => {
        window.print();
      }, 60);
      showToast(`Printed A4 GST Invoice ${selectedDocket.invoiceNumber}`);
      return;
    }

    const jobContent = thermalText;
    await recordPrintJob({
      id: `gst-job-${Date.now()}`,
      printerId: receiptPrinter?.id || 'prt-receipt',
      printerName: receiptPrinter?.name || 'Front Bar Receipt & GST Printer',
      station: 'receipt',
      orderRef: selectedDocket.invoiceNumber,
      tableName: selectedDocket.tableName,
      buzzerNumber: '',
      staffName: selectedDocket.staffName,
      content: jobContent,
      status: 'printed',
      createdAtIso: new Date().toISOString(),
    });
    triggerDirectPrint(jobContent, format, `GST Docket ${selectedDocket.invoiceNumber}`);
    showToast(`Sent GST docket ${selectedDocket.invoiceNumber} to print`);
  };

  const handleDownloadEscPos = async () => {
    if (!selectedDocket) return;
    try {
      const width = format === '58mm' ? '58mm' : '80mm';
      const res = await apiFetch('/api/printers/escpos', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          docket: {
            headerTitle: invoiceTemplate.tradingName,
            station: 'receipt',
            paperWidth: width,
            orderRef: selectedDocket.invoiceNumber,
            tableName: selectedDocket.tableName,
            staffName: selectedDocket.staffName,
            timeOfOrder: selectedDocket.dateTimeNz,
            footerNote: `GST No ${invoiceTemplate.gstNumber} · Incl. 15% GST ${formatNZD(selectedDocket.gstAmount)}`,
            items:
              selectedDocket.items.length > 0
                ? selectedDocket.items.map((it) => ({
                    qty: it.qty,
                    name: `${it.name} ($${(it.unitPrice * it.qty).toFixed(2)})`,
                    seat: it.seat,
                    modifications: it.choices,
                  }))
                : [
                    {
                      qty: 1,
                      name: `Taxable Supply ($${selectedDocket.gstInclusive.toFixed(2)})`,
                    },
                  ],
          },
        }),
      });
      const json = await res.json();
      if (json.escposBase64) {
        downloadEscPosBinary(
          json.escposBase64,
          `gst-docket-${selectedDocket.invoiceNumber}.escpos.bin`
        );
        showToast('Downloaded ESC/POS GST receipt file');
      }
    } catch {
      showToast('Could not generate ESC/POS file');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 no-print">
        <div>
          <h1 className="font-display text-3xl md:text-4xl font-bold text-[#1A1E1D]">
            Customer GST Dockets
          </h1>
          <p className="text-sm text-[#5B615E]">
            Select any settled sale or open tab to print an NZ 15% GST tax receipt docket or A4 Taxable Supply Information sheet for customers.
          </p>
        </div>

        <div className="flex items-center gap-1 rounded-lg bg-[#ECEAE3] p-1">
          <button
            type="button"
            onClick={() => {
              setSource('sales');
              setSelectedId(null);
            }}
            className={`rounded-md px-3.5 py-2 text-xs font-semibold cursor-pointer whitespace-nowrap ${
              source === 'sales' ? 'bg-white text-[#143A32] shadow-sm' : 'text-[#5B615E]'
            }`}
          >
            Settled Sales ({payments.length})
          </button>
          <button
            type="button"
            onClick={() => {
              setSource('tabs');
              setSelectedId(null);
            }}
            className={`rounded-md px-3.5 py-2 text-xs font-semibold cursor-pointer whitespace-nowrap ${
              source === 'tabs' ? 'bg-white text-[#143A32] shadow-sm' : 'text-[#5B615E]'
            }`}
          >
            Open Tabs ({openTabs.length})
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Sales / Tabs list */}
        <div className="lg:col-span-6 space-y-4 no-print">
          <div className="flex flex-col sm:flex-row gap-2">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-[#5B615E]" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search invoice #, table, staff, voucher..."
                className="w-full rounded-md border border-[#D9D5C9] bg-white pl-9 pr-3 py-2 text-sm"
              />
            </div>

            {source === 'sales' && (
              <select
                value={methodFilter}
                onChange={(e) => setMethodFilter(e.target.value as typeof methodFilter)}
                className="rounded-md border border-[#D9D5C9] bg-white px-3 py-2 text-sm"
              >
                <option value="all">All tenders</option>
                <option value="eftpos">EFTPOS NZ</option>
                <option value="cash">Cash</option>
                <option value="voucher">Voucher</option>
                <option value="split">Split</option>
              </select>
            )}
          </div>

          {source === 'sales' ? (
            filteredPayments.length === 0 ? (
              <div className="rounded-xl border border-dashed border-[#D9D5C9] bg-white p-10 text-center space-y-3">
                <ReceiptText className="mx-auto h-7 w-7 text-[#5B615E]/60" />
                <p className="text-sm text-[#5B615E]">
                  No settled sales yet. Settle an order tab to print a customer GST docket.
                </p>
                <button
                  type="button"
                  onClick={onGoMenu}
                  className="rounded-md bg-[#143A32] px-4 py-2 text-sm font-medium text-white cursor-pointer"
                >
                  Go to Menu
                </button>
              </div>
            ) : (
              <div className="overflow-x-auto rounded-xl border border-[#D9D5C9] bg-white">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-[#D9D5C9] bg-[#F6F5F1] text-left text-xs text-[#5B615E]">
                      <th className="px-4 py-2.5 font-medium">Invoice</th>
                      <th className="px-4 py-2.5 font-medium">Table / Tender</th>
                      <th className="px-4 py-2.5 text-right font-medium">GST (15%)</th>
                      <th className="px-4 py-2.5 text-right font-medium">Total</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#ECEAE3]">
                    {filteredPayments.map((p) => {
                      const active = selectedDocket?.invoiceNumber === p.invoiceNumber;
                      return (
                        <tr
                          key={p.id}
                          onClick={() => setSelectedId(p.id)}
                          className={`cursor-pointer transition-colors ${
                            active ? 'bg-[#143A32]/5' : 'hover:bg-[#F6F5F1]'
                          }`}
                        >
                          <td className="px-4 py-3">
                            <span className="font-mono text-xs font-semibold text-[#143A32]">
                              {p.invoiceNumber}
                            </span>
                            <span className="block text-[11px] text-[#5B615E] font-mono">
                              {getNzDateTimeString(new Date(p.createdAtIso))}
                            </span>
                          </td>
                          <td className="px-4 py-3 text-xs text-[#5B615E]">
                            <span className="font-medium text-[#1A1E1D]">{p.tableName}</span>
                            <span className="block uppercase">
                              {p.method} · {p.staffName}
                            </span>
                          </td>
                          <td className="px-4 py-3 text-right font-mono tabular-nums text-xs text-[#5B615E]">
                            {formatNZD(p.gstAmount)}
                          </td>
                          <td className="px-4 py-3 text-right font-mono tabular-nums font-semibold text-[#1A1E1D]">
                            {formatNZD(p.gstInclusive)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )
          ) : filteredTabs.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[#D9D5C9] bg-white p-10 text-center text-sm text-[#5B615E]">
              No open tabs currently available.
            </div>
          ) : (
            <div className="overflow-x-auto rounded-xl border border-[#D9D5C9] bg-white">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-[#D9D5C9] bg-[#F6F5F1] text-left text-xs text-[#5B615E]">
                    <th className="px-4 py-2.5 font-medium">Tab</th>
                    <th className="px-4 py-2.5 font-medium">Table</th>
                    <th className="px-4 py-2.5 text-right font-medium">Est. GST</th>
                    <th className="px-4 py-2.5 text-right font-medium">Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#ECEAE3]">
                  {filteredTabs.map((t) => {
                    const active = selectedDocket?.tabNumber === t.tabNumber;
                    return (
                      <tr
                        key={t.id}
                        onClick={() => setSelectedId(t.id)}
                        className={`cursor-pointer transition-colors ${
                          active ? 'bg-[#143A32]/5' : 'hover:bg-[#F6F5F1]'
                        }`}
                      >
                        <td className="px-4 py-3">
                          <span className="font-semibold text-[#1A1E1D]">{t.name}</span>
                          <span className="block font-mono text-[11px] text-[#5B615E]">
                            {t.tabNumber}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-xs text-[#5B615E]">
                          {t.tableName || 'Bar'}
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums text-xs text-[#5B615E]">
                          {formatNZD(gstFromInclusive(t.total))}
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums font-semibold text-[#1A1E1D]">
                          {formatNZD(t.total)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {/* Buyer Details override for corporate / >= $1,000 NZD tax invoices */}
          <div className="rounded-xl border border-[#D9D5C9] bg-white p-4 space-y-3">
            <p className="text-xs font-semibold text-[#1A1E1D]">
              Optional Customer Details for Tax Invoice
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input
                type="text"
                value={buyerName}
                onChange={(e) => setBuyerName(e.target.value)}
                placeholder="Customer / Business / Farm name"
                className="rounded-md border border-[#D9D5C9] px-3 py-2 text-sm"
              />
              <input
                type="text"
                value={buyerAddress}
                onChange={(e) => setBuyerAddress(e.target.value)}
                placeholder="Address (required over $1,000 NZD)"
                className="rounded-md border border-[#D9D5C9] px-3 py-2 text-sm"
              />
            </div>
          </div>
        </div>

        {/* Right: Preview & Print controls */}
        <div className="lg:col-span-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 no-print">
            <div className="flex items-center gap-1 rounded-lg bg-[#ECEAE3] p-1">
              {(['80mm', '58mm', 'A4'] as const).map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => setFormat(f)}
                  className={`rounded-md px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                    format === f ? 'bg-white text-[#143A32] shadow-sm' : 'text-[#5B615E]'
                  }`}
                >
                  {f === 'A4' ? 'A4 Tax Invoice' : `${f} Thermal`}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap gap-2">
              {format !== 'A4' && (
                <button
                  type="button"
                  disabled={!selectedDocket}
                  onClick={handleDownloadEscPos}
                  className="inline-flex items-center gap-1.5 rounded-md border border-[#D9D5C9] bg-white px-3 py-2 text-xs font-semibold text-[#1A1E1D] hover:bg-[#ECEAE3] disabled:opacity-50 cursor-pointer"
                >
                  <Download className="h-3.5 w-3.5" />
                  ESC/POS
                </button>
              )}
              <button
                type="button"
                disabled={!selectedDocket}
                onClick={handlePrintDocket}
                className="inline-flex items-center gap-1.5 rounded-md bg-[#143A32] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0E2B25] disabled:opacity-50 cursor-pointer"
              >
                <Printer className="h-3.5 w-3.5" />
                Print GST Docket
              </button>
            </div>
          </div>

          {!selectedDocket ? (
            <div className="rounded-xl border border-dashed border-[#D9D5C9] bg-white p-12 text-center text-sm text-[#5B615E]">
              Pick a sale or open tab on the left to preview its customer GST docket.
            </div>
          ) : format === 'A4' ? (
            <div className="rounded-xl border border-[#D9D5C9] bg-white p-6 md:p-8 print-sheet space-y-5 text-xs">
              <div className="flex justify-between border-b border-[#D9D5C9] pb-4 gap-4">
                <div>
                  <h2 className="font-display text-3xl font-bold text-[#1A1E1D]">
                    {invoiceTemplate.tradingName}
                  </h2>
                  <p className="text-[#5B615E]">{invoiceTemplate.legalName}</p>
                  <p className="text-[#5B615E]">{invoiceTemplate.address}</p>
                  <p className="text-[#5B615E]">
                    Ph {invoiceTemplate.phone} · {invoiceTemplate.email}
                  </p>
                </div>
                <div className="text-right font-mono space-y-1 shrink-0">
                  <p className="font-bold text-sm text-[#1A1E1D]">
                    {selectedDocket.isQuote ? 'OPEN TAB QUOTE' : 'TAXABLE SUPPLY INFO'}
                  </p>
                  <p>No: {selectedDocket.invoiceNumber}</p>
                  <p>GST No: {invoiceTemplate.gstNumber}</p>
                  <p>{selectedDocket.dateTimeNz}</p>
                </div>
              </div>

              {(invoiceTemplate.showBuyerDetailsBlock || selectedDocket.buyerName || selectedDocket.gstInclusive >= 1000) && (
                <div className="border-b border-[#ECEAE3] pb-3 text-[#5B615E]">
                  <span className="font-semibold text-[#1A1E1D]">Buyer: </span>
                  {selectedDocket.buyerName || 'Cash / Counter Customer'}
                  {selectedDocket.buyerAddress ? ` · ${selectedDocket.buyerAddress}` : ''}
                </div>
              )}

              <table className="w-full">
                <thead>
                  <tr className="border-b border-[#D9D5C9] text-left text-[#5B615E]">
                    <th className="py-2">Description</th>
                    <th className="py-2 text-right">Qty</th>
                    {invoiceTemplate.showGstExclusiveColumn && (
                      <th className="py-2 text-right">Excl. GST</th>
                    )}
                    <th className="py-2 text-right">Incl. GST</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#ECEAE3]">
                  {selectedDocket.items.length === 0 ? (
                    <tr>
                      <td className="py-2">Taxable Food &amp; Beverage Supply</td>
                      <td className="py-2 text-right font-mono">1</td>
                      {invoiceTemplate.showGstExclusiveColumn && (
                        <td className="py-2 text-right font-mono tabular-nums">
                          {formatNZD(selectedDocket.gstExclusive)}
                        </td>
                      )}
                      <td className="py-2 text-right font-mono tabular-nums">
                        {formatNZD(selectedDocket.gstInclusive)}
                      </td>
                    </tr>
                  ) : (
                    selectedDocket.items.map((it, idx) => {
                      const lineTotal = it.unitPrice * it.qty;
                      return (
                        <tr key={idx}>
                          <td className="py-2">
                            <span className="font-medium text-[#1A1E1D]">{it.name}</span>
                            {it.seat && <span className="text-[#5B615E]"> ({it.seat})</span>}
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
                    })
                  )}
                </tbody>
              </table>

              <div className="ml-auto max-w-[250px] space-y-1.5 border-t border-[#D9D5C9] pt-3">
                <div className="flex justify-between">
                  <span className="text-[#5B615E]">Subtotal (excl. GST)</span>
                  <span className="font-mono tabular-nums">{formatNZD(selectedDocket.gstExclusive)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#5B615E]">NZ GST (15%)</span>
                  <span className="font-mono tabular-nums font-semibold">
                    {formatNZD(selectedDocket.gstAmount)}
                  </span>
                </div>
                {selectedDocket.surcharge && selectedDocket.surcharge > 0 ? (
                  <div className="flex justify-between">
                    <span className="text-[#5B615E]">Card surcharge</span>
                    <span className="font-mono tabular-nums">{formatNZD(selectedDocket.surcharge)}</span>
                  </div>
                ) : null}
                <div className="flex justify-between border-t border-[#D9D5C9] pt-2 font-bold text-sm text-[#1A1E1D]">
                  <span>Total NZD</span>
                  <span className="font-mono tabular-nums">
                    {formatNZD(selectedDocket.gstInclusive + (selectedDocket.surcharge || 0))}
                  </span>
                </div>
              </div>

              {!selectedDocket.isQuote && selectedDocket.method && (
                <div className="rounded-md bg-[#F6F5F1] border border-[#D9D5C9] px-3.5 py-2.5 font-mono text-[11px] space-y-1">
                  <p>Tender: {selectedDocket.method.toUpperCase()}</p>
                  {selectedDocket.eftposAmount ? (
                    <p>
                      EFTPOS NZ: {formatNZD(selectedDocket.eftposAmount)} · {selectedDocket.cardType} · Ref {selectedDocket.eftposRef}
                    </p>
                  ) : null}
                  {selectedDocket.cashAmount ? (
                    <p>Cash: {formatNZD(selectedDocket.cashAmount)}</p>
                  ) : null}
                  {selectedDocket.voucherAmount ? (
                    <p>
                      Voucher Redeemed ({selectedDocket.voucherCode}): {formatNZD(selectedDocket.voucherAmount)} (GST included on this taxable supply)
                    </p>
                  ) : null}
                </div>
              )}

              <p className="text-[11px] text-[#5B615E] text-center">{invoiceTemplate.footerNote}</p>
            </div>
          ) : (
            <div className="flex flex-col items-center no-print">
              <div
                className={`w-full rounded-sm border border-[#D9D5C9] bg-[#FFFDF8] p-5 shadow-md ${
                  format === '58mm' ? 'max-w-[270px]' : 'max-w-[380px]'
                }`}
              >
                <pre className="whitespace-pre-wrap font-mono text-[12px] leading-snug text-[#111]">
                  {thermalText}
                </pre>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
