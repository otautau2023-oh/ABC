import { useState } from 'react';
import { X, Minus, Plus, Trash2, Printer, CheckCircle2 } from 'lucide-react';
import { usePub } from '../context/PubContext';
import { formatNZD, gstFromInclusive } from '../data/menu';
import { OrderType, PrintJob } from '../types/pub';

interface OrderCartDrawerProps {
  open: boolean;
  onClose: () => void;
  onOrderComplete: (tabId: string) => void;
}

export function OrderCartDrawer({ open, onClose, onOrderComplete }: OrderCartDrawerProps) {
  const {
    cart,
    cartTotal,
    updateCartQty,
    updateCartSeat,
    removeCartItem,
    clearCart,
    tables,
    tabs,
    submitOrderToTab,
    triggerDirectPrint,
    printers,
    activeStaffName,
  } = usePub();

  const [orderType, setOrderType] = useState<OrderType>('dine-in');
  const [existingTabId, setExistingTabId] = useState('');
  const [tableId, setTableId] = useState(tables[0]?.id || '');
  const [buzzerNumber, setBuzzerNumber] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [pickupTime, setPickupTime] = useState('');
  const [notes, setNotes] = useState('');
  const [preAuthRef, setPreAuthRef] = useState('');
  const [autoPrint, setAutoPrint] = useState(true);
  const [allergenOk, setAllergenOk] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [lastResult, setLastResult] = useState<{
    tabNumber: string;
    tabId: string;
    jobs: PrintJob[];
  } | null>(null);

  if (!open) return null;

  const openTabs = tabs.filter((t) => t.status === 'open' || t.status === 'held');
  const selectedTable = tables.find((t) => t.id === tableId);
  const gst = gstFromInclusive(cartTotal);

  const handleSubmit = async (holdStatus: 'open' | 'held') => {
    setErrorMsg('');
    if (cart.length === 0) {
      setErrorMsg('Add at least one item from the menu first.');
      return;
    }
    if (!allergenOk) {
      setErrorMsg('Please confirm the allergen notice checkbox before placing the order.');
      return;
    }
    if (orderType === 'takeaway' && (!customerName.trim() || !customerPhone.trim())) {
      setErrorMsg('Enter customer name and phone number for takeaway orders.');
      return;
    }

    setSubmitting(true);
    try {
      const { tab, jobs } = await submitOrderToTab({
        orderType,
        tableId: orderType === 'dine-in' ? tableId : undefined,
        tableName:
          orderType === 'dine-in'
            ? selectedTable?.name || 'Table'
            : orderType === 'takeaway'
              ? 'Takeaway'
              : 'Bar Tab',
        buzzerNumber: buzzerNumber.trim(),
        customerName: customerName.trim(),
        customerPhone: customerPhone.trim(),
        pickupTime: pickupTime.trim(),
        notes: notes.trim(),
        existingTabId: existingTabId || undefined,
        holdStatus,
        preAuthRef: preAuthRef.trim(),
        autoPrint,
      });

      setLastResult({ tabNumber: tab.tabNumber, tabId: tab.id, jobs });
    } catch (e) {
      setErrorMsg(e instanceof Error ? e.message : 'Unable to save order.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/40 no-print">
      <div className="flex h-full w-full max-w-lg flex-col bg-white shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#D9D5C9] px-5 py-4">
          <div>
            <h2 className="font-display text-2xl font-bold text-[#1A1E1D]">Order &amp; Tab Sheet</h2>
            <p className="text-xs text-[#5B615E]">
              Staff: {activeStaffName} · {printers.filter((p) => p.enabled && p.autoPrint).length} auto-printers ready
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setLastResult(null);
              onClose();
            }}
            aria-label="Close order drawer"
            className="rounded-md p-2 text-[#5B615E] hover:bg-[#ECEAE3] hover:text-[#1A1E1D] cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-5">
          {lastResult ? (
            <div className="space-y-4 py-6">
              <div className="flex items-start gap-3 rounded-lg border border-[#143A32]/30 bg-[#143A32]/5 p-4">
                <CheckCircle2 className="h-6 w-6 text-[#143A32] shrink-0 mt-0.5" />
                <div>
                  <h3 className="text-base font-semibold text-[#1A1E1D]">
                    Order {lastResult.tabNumber} Sent
                  </h3>
                  <p className="mt-1 text-sm text-[#5B615E]">
                    {lastResult.jobs.length > 0
                      ? `Automatically routed to ${lastResult.jobs.length} station printer${lastResult.jobs.length > 1 ? 's' : ''}.`
                      : 'Saved to tab without printing.'}
                  </p>
                </div>
              </div>

              {lastResult.jobs.length > 0 && (
                <div className="space-y-3">
                  <p className="text-xs font-semibold text-[#5B615E]">Dispatched Dockets</p>
                  {lastResult.jobs.map((job) => (
                    <div
                      key={job.id}
                      className="rounded-lg border border-[#D9D5C9] bg-[#F6F5F1] p-3"
                    >
                      <div className="flex items-center justify-between gap-2 mb-2">
                        <span className="text-sm font-semibold text-[#1A1E1D]">
                          {job.printerName}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            triggerDirectPrint(job.content, '80mm', `${job.station.toUpperCase()} Docket`)
                          }
                          className="inline-flex items-center gap-1.5 rounded-md border border-[#D9D5C9] bg-white px-2.5 py-1 text-xs font-medium text-[#1A1E1D] hover:bg-[#ECEAE3] cursor-pointer whitespace-nowrap"
                        >
                          <Printer className="h-3.5 w-3.5" />
                          Print Copy
                        </button>
                      </div>
                      <pre className="whitespace-pre-wrap font-mono text-[11px] leading-snug text-[#1A1E1D] bg-white border border-[#D9D5C9] rounded p-2.5">
                        {job.content}
                      </pre>
                    </div>
                  ))}
                </div>
              )}

              <div className="flex gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    onOrderComplete(lastResult.tabId);
                    setLastResult(null);
                    onClose();
                  }}
                  className="flex-1 rounded-md bg-[#143A32] px-4 py-2.5 text-sm font-medium text-white hover:bg-[#0E2B25] cursor-pointer"
                >
                  Open Tab &amp; Pay
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setLastResult(null);
                    onClose();
                  }}
                  className="rounded-md border border-[#D9D5C9] px-4 py-2.5 text-sm font-medium text-[#1A1E1D] hover:bg-[#ECEAE3] cursor-pointer"
                >
                  Back to Menu
                </button>
              </div>
            </div>
          ) : (
            <>
              {/* Cart Items */}
              <div>
                <div className="mb-2 flex items-center justify-between">
                  <h3 className="text-sm font-semibold text-[#1A1E1D]">
                    Items ({cart.reduce((s, c) => s + c.qty, 0)})
                  </h3>
                  {cart.length > 0 && (
                    <button
                      type="button"
                      onClick={clearCart}
                      className="text-xs text-[#5B615E] hover:text-red-700 cursor-pointer"
                    >
                      Clear all
                    </button>
                  )}
                </div>

                {cart.length === 0 ? (
                  <p className="rounded-lg border border-dashed border-[#D9D5C9] bg-[#F6F5F1] px-4 py-8 text-center text-sm text-[#5B615E]">
                    Your order is empty. Pick drinks or food from the menu.
                  </p>
                ) : (
                  <div className="divide-y divide-[#ECEAE3] border-y border-[#D9D5C9]">
                    {cart.map((item) => (
                      <div key={item.lineId} className="py-3 flex flex-col gap-2">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="text-sm font-semibold text-[#1A1E1D]">{item.name}</p>
                            {item.choices.length > 0 && (
                              <p className="text-xs text-[#5B615E]">{item.choices.join(' · ')}</p>
                            )}
                            {item.allergyNote && (
                              <p className="text-xs font-medium text-amber-800">
                                Note / allergy: {item.allergyNote}
                              </p>
                            )}
                          </div>
                          <span className="font-mono text-sm font-semibold tabular-nums text-[#1A1E1D] whitespace-nowrap">
                            {formatNZD(item.unitPrice * item.qty)}
                          </span>
                        </div>

                        <div className="flex items-center justify-between gap-2">
                          <select
                            value={item.seat}
                            onChange={(e) => updateCartSeat(item.lineId, e.target.value)}
                            className="rounded border border-[#D9D5C9] bg-[#F6F5F1] px-2 py-1 text-xs font-medium text-[#1A1E1D]"
                          >
                            <option value="Shared">Shared</option>
                            {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => (
                              <option key={n} value={`Seat ${n}`}>
                                Seat {n}
                              </option>
                            ))}
                          </select>

                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => updateCartQty(item.lineId, -1)}
                              className="rounded border border-[#D9D5C9] p-1 hover:bg-[#ECEAE3] cursor-pointer"
                              aria-label="Decrease quantity"
                            >
                              <Minus className="h-3.5 w-3.5" />
                            </button>
                            <span className="w-6 text-center font-mono text-sm tabular-nums">
                              {item.qty}
                            </span>
                            <button
                              type="button"
                              onClick={() => updateCartQty(item.lineId, 1)}
                              className="rounded border border-[#D9D5C9] p-1 hover:bg-[#ECEAE3] cursor-pointer"
                              aria-label="Increase quantity"
                            >
                              <Plus className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => removeCartItem(item.lineId)}
                              className="ml-1 rounded p-1 text-[#5B615E] hover:text-red-700 cursor-pointer"
                              aria-label="Remove item"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Attach to Existing Tab or New */}
              {openTabs.length > 0 && (
                <label className="block">
                  <span className="mb-1 block text-xs font-semibold text-[#5B615E]">
                    Add to existing open tab (optional)
                  </span>
                  <select
                    value={existingTabId}
                    onChange={(e) => setExistingTabId(e.target.value)}
                    className="w-full rounded-md border border-[#D9D5C9] bg-[#F6F5F1] px-3 py-2 text-sm text-[#1A1E1D]"
                  >
                    <option value="">Start a new order / tab</option>
                    {openTabs.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.tabNumber} · {t.name} ({t.tableName || 'Bar'}) — {formatNZD(t.total)}
                      </option>
                    ))}
                  </select>
                </label>
              )}

              {/* Order Destination */}
              {!existingTabId && (
                <div className="space-y-3">
                  <div className="grid grid-cols-3 gap-1 rounded-lg bg-[#ECEAE3] p-1">
                    {(['dine-in', 'bar-tab', 'takeaway'] as OrderType[]).map((type) => (
                      <button
                        key={type}
                        type="button"
                        onClick={() => setOrderType(type)}
                        className={`rounded-md py-2 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                          orderType === type
                            ? 'bg-white text-[#143A32] shadow-sm'
                            : 'text-[#5B615E] hover:text-[#1A1E1D]'
                        }`}
                      >
                        {type === 'dine-in' ? 'Table' : type === 'bar-tab' ? 'Open Tab' : 'Takeaway'}
                      </button>
                    ))}
                  </div>

                  {orderType === 'dine-in' && (
                    <div className="grid grid-cols-2 gap-3">
                      <label className="block">
                        <span className="mb-1 block text-xs font-medium text-[#5B615E]">Table</span>
                        <select
                          value={tableId}
                          onChange={(e) => setTableId(e.target.value)}
                          className="w-full rounded-md border border-[#D9D5C9] bg-white px-3 py-2 text-sm text-[#1A1E1D]"
                        >
                          {tables.filter((t) => t.active).map((t) => (
                            <option key={t.id} value={t.id}>
                              {t.name} ({t.zone})
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="block">
                        <span className="mb-1 block text-xs font-medium text-[#5B615E]">
                          Buzzer #
                        </span>
                        <input
                          type="text"
                          value={buzzerNumber}
                          onChange={(e) => setBuzzerNumber(e.target.value)}
                          placeholder="e.g. 14"
                          className="w-full rounded-md border border-[#D9D5C9] bg-white px-3 py-2 text-sm text-[#1A1E1D]"
                        />
                      </label>
                    </div>
                  )}

                  {orderType === 'bar-tab' && (
                    <div className="grid grid-cols-2 gap-3">
                      <label className="block">
                        <span className="mb-1 block text-xs font-medium text-[#5B615E]">
                          Tab / Customer Name
                        </span>
                        <input
                          type="text"
                          value={customerName}
                          onChange={(e) => setCustomerName(e.target.value)}
                          placeholder="e.g. Dave & Sarah"
                          className="w-full rounded-md border border-[#D9D5C9] bg-white px-3 py-2 text-sm text-[#1A1E1D]"
                        />
                      </label>
                      <label className="block">
                        <span className="mb-1 block text-xs font-medium text-[#5B615E]">
                          Buzzer #
                        </span>
                        <input
                          type="text"
                          value={buzzerNumber}
                          onChange={(e) => setBuzzerNumber(e.target.value)}
                          placeholder="Optional"
                          className="w-full rounded-md border border-[#D9D5C9] bg-white px-3 py-2 text-sm text-[#1A1E1D]"
                        />
                      </label>
                      <label className="col-span-2 block">
                        <span className="mb-1 block text-xs font-medium text-[#5B615E]">
                          Card Pre-Auth / Bar Hold Ref (optional)
                        </span>
                        <input
                          type="text"
                          value={preAuthRef}
                          onChange={(e) => setPreAuthRef(e.target.value)}
                          placeholder="e.g. EFTPOS Pre-Auth #4821 / Card held behind bar"
                          className="w-full rounded-md border border-[#D9D5C9] bg-white px-3 py-2 text-sm text-[#1A1E1D]"
                        />
                      </label>
                    </div>
                  )}

                  {orderType === 'takeaway' && (
                    <div className="grid grid-cols-2 gap-3">
                      <label className="block">
                        <span className="mb-1 block text-xs font-medium text-[#5B615E]">Your Name</span>
                        <input
                          type="text"
                          value={customerName}
                          onChange={(e) => setCustomerName(e.target.value)}
                          placeholder="Full name"
                          className="w-full rounded-md border border-[#D9D5C9] bg-white px-3 py-2 text-sm text-[#1A1E1D]"
                        />
                      </label>
                      <label className="block">
                        <span className="mb-1 block text-xs font-medium text-[#5B615E]">Phone</span>
                        <input
                          type="tel"
                          value={customerPhone}
                          onChange={(e) => setCustomerPhone(e.target.value)}
                          placeholder="021..."
                          className="w-full rounded-md border border-[#D9D5C9] bg-white px-3 py-2 text-sm text-[#1A1E1D]"
                        />
                      </label>
                      <label className="col-span-2 block">
                        <span className="mb-1 block text-xs font-medium text-[#5B615E]">
                          Pickup Time (kitchen 11am–9pm)
                        </span>
                        <input
                          type="text"
                          value={pickupTime}
                          onChange={(e) => setPickupTime(e.target.value)}
                          placeholder="e.g. 6:30pm"
                          className="w-full rounded-md border border-[#D9D5C9] bg-white px-3 py-2 text-sm text-[#1A1E1D]"
                        />
                      </label>
                    </div>
                  )}
                </div>
              )}

              <label className="block">
                <span className="mb-1 block text-xs font-medium text-[#5B615E]">
                  Order Notes / Half &amp; Half Pizza / Dietary Needs
                </span>
                <textarea
                  rows={2}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Write any modifications for kitchen or bar..."
                  className="w-full rounded-md border border-[#D9D5C9] bg-white px-3 py-2 text-sm text-[#1A1E1D]"
                />
              </label>

              <div className="space-y-2 text-xs text-[#1A1E1D]">
                <label className="flex cursor-pointer items-center gap-2">
                  <input
                    type="checkbox"
                    checked={autoPrint}
                    onChange={(e) => setAutoPrint(e.target.checked)}
                    className="accent-[#143A32]"
                  />
                  <span>Auto-route &amp; print dockets to Bar / Kitchen / Pizza printers</span>
                </label>
                <label className="flex cursor-pointer items-start gap-2">
                  <input
                    type="checkbox"
                    checked={allergenOk}
                    onChange={(e) => setAllergenOk(e.target.checked)}
                    className="mt-0.5 accent-[#143A32]"
                  />
                  <span>I understand the allergen notice and confirm dietary requests with staff.</span>
                </label>
              </div>

              {errorMsg && (
                <p className="rounded-md bg-red-50 border border-red-200 px-3 py-2 text-xs font-medium text-red-800">
                  {errorMsg}
                </p>
              )}
            </>
          )}
        </div>

        {/* Footer Totals & Actions */}
        {!lastResult && (
          <div className="border-t border-[#D9D5C9] bg-[#F6F5F1] px-5 py-4 space-y-3">
            <div className="space-y-1 text-sm">
              <div className="flex justify-between text-[#5B615E]">
                <span>Includes 15% NZ GST</span>
                <span className="font-mono tabular-nums">{formatNZD(gst)}</span>
              </div>
              <div className="flex justify-between text-base font-bold text-[#1A1E1D]">
                <span>Total (NZD)</span>
                <span className="font-mono tabular-nums">{formatNZD(cartTotal)}</span>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={submitting}
                onClick={() => handleSubmit('open')}
                className="rounded-md bg-[#143A32] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#0E2B25] disabled:opacity-50 cursor-pointer whitespace-nowrap"
              >
                {submitting ? 'Sending...' : existingTabId ? 'Add Round & Print' : 'Send Order & Print'}
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={() => handleSubmit('held')}
                className="rounded-md border border-[#143A32] bg-white px-4 py-2.5 text-sm font-semibold text-[#143A32] hover:bg-[#ECEAE3] disabled:opacity-50 cursor-pointer whitespace-nowrap"
              >
                Hold Open Tab
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
