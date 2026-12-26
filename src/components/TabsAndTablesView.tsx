import { useEffect, useMemo, useState } from 'react';
import {
  Plus,
  Printer,
  CreditCard,
  Trash2,
  PauseCircle,
  PlayCircle,
  Settings2,
  AlertTriangle,
  Ban,
  X,
} from 'lucide-react';
import { usePub } from '../context/PubContext';
import { PubTable, TableZone } from '../types/pub';
import { formatNZD, getNzDateTimeString, gstFromInclusive } from '../data/menu';
import { formatThermalDocketText } from '../lib/printerEngine';
import { apiFetch } from '../lib/apiClient';
import { PaymentModal } from './PaymentModal';

const ZONES: Array<TableZone | 'All'> = ['All', 'Dining Room', 'Main Bar', 'Leaners', 'Beer Garden', 'Takeaway'];

export function TabsAndTablesView({
  initialTabId,
  onGoMenu,
}: {
  initialTabId?: string | null;
  onGoMenu: () => void;
}) {
  const {
    tables,
    tabs,
    docketTemplate,
    activeStaffName,
    updateTabMeta,
    voidTabItem,
    changeTabItemSeat,
    saveTable,
    deleteTable,
    triggerDirectPrint,
    showToast,
  } = usePub();

  const [zoneFilter, setZoneFilter] = useState<TableZone | 'All'>('All');
  const [selectedTabId, setSelectedTabId] = useState<string | null>(initialTabId || null);
  const [seatView, setSeatView] = useState<string>('ALL');
  const [payingTab, setPayingTab] = useState<{ tabId: string; seat: string } | null>(null);
  const [showTableEditor, setShowTableEditor] = useState(false);
  const [voidConfirm, setVoidConfirm] = useState<
    | {
        kind: 'item';
        tabId: string;
        tabNumber: string;
        lineId: string;
        label: string;
        qty: number;
        seat: string;
        amount: number;
        existingNotes: string;
      }
    | {
        kind: 'tab';
        tabId: string;
        tabNumber: string;
        name: string;
        tableName: string;
        total: number;
        itemCount: number;
        existingNotes: string;
      }
    | null
  >(null);
  const [voidReason, setVoidReason] = useState('');
  const [voiding, setVoiding] = useState(false);

  useEffect(() => {
    if (!voidConfirm) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !voiding) {
        setVoidConfirm(null);
        setVoidReason('');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [voidConfirm, voiding]);

  const [newTableName, setNewTableName] = useState('');
  const [newTableNumber, setNewTableNumber] = useState(String(tables.length + 1));
  const [newTableZone, setNewTableZone] = useState<TableZone>('Dining Room');
  const [newTableSeats, setNewTableSeats] = useState('4');

  const activeTabs = useMemo(
    () => tabs.filter((t) => t.status === 'open' || t.status === 'held'),
    [tabs]
  );

  const selectedTab =
    activeTabs.find((t) => t.id === selectedTabId) ||
    tabs.find((t) => t.id === selectedTabId) ||
    activeTabs[0] ||
    null;

  const filteredTables = tables.filter((t) => zoneFilter === 'All' || t.zone === zoneFilter);

  const handleAddTable = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTableName.trim()) return;
    const table: PubTable = {
      id: `tbl-${Date.now()}`,
      number: Number(newTableNumber) || tables.length + 1,
      name: newTableName.trim(),
      zone: newTableZone,
      seats: Math.max(1, Math.min(40, Number(newTableSeats) || 4)),
      active: true,
    };
    await saveTable(table);
    setNewTableName('');
    setNewTableNumber(String(tables.length + 2));
  };

  const handlePreAuthHold = async (tabId: string) => {
    const target = tabs.find((t) => t.id === tabId);
    if (!target) return;
    try {
      const res = await apiFetch('/api/eftpos/transaction', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type: 'preauth',
          amount: Math.max(50, target.total || 50),
          reference: `HOLD-${target.tabNumber}`,
        }),
      });
      const data = await res.json();
      await updateTabMeta(tabId, {
        status: 'held',
        preAuthRef: `Pre-Auth ${data.authCode || 'OK'} · RRN ${data.rrn || ''}`,
      });
      showToast(`Tab ${target.tabNumber} held with EFTPOS NZ pre-auth`);
    } catch {
      await updateTabMeta(tabId, { status: 'held' });
      showToast(`Tab ${target.tabNumber} held`);
    }
  };

  const handlePrintTabDocket = (station: 'kitchen' | 'bar' | 'pizza') => {
    if (!selectedTab) return;
    const stationItems = selectedTab.items.filter((i) => !i.voided && i.station === station);
    const itemsToPrint = stationItems.length > 0 ? stationItems : selectedTab.items.filter((i) => !i.voided);
    const text = formatThermalDocketText(
      {
        orderRef: selectedTab.tabNumber,
        tableName: selectedTab.tableName || 'Bar',
        buzzerNumber: selectedTab.buzzerNumber || '',
        staffName: selectedTab.staffName || activeStaffName,
        timeOfOrder: getNzDateTimeString(new Date(selectedTab.updatedAtIso)),
        items: itemsToPrint,
        station,
        notes: selectedTab.notes,
      },
      docketTemplate
    );
    triggerDirectPrint(text, docketTemplate.paperWidth, `${station.toUpperCase()} Docket`);
  };

  const handleConfirmVoid = async () => {
    if (!voidConfirm || voiding) return;
    setVoiding(true);
    try {
      const reason = voidReason.trim();
      const stamp = getNzDateTimeString();
      if (voidConfirm.kind === 'item') {
        await voidTabItem(voidConfirm.tabId, voidConfirm.lineId);
        const noteLine = `[Item voided: ${voidConfirm.qty}x ${voidConfirm.label} by ${activeStaffName} at ${stamp}${reason ? ` — ${reason}` : ''}]`;
        const nextNotes = voidConfirm.existingNotes
          ? `${voidConfirm.existingNotes}\n${noteLine}`
          : noteLine;
        await updateTabMeta(voidConfirm.tabId, { notes: nextNotes });
      } else {
        const noteLine = `[Tab voided by ${activeStaffName} at ${stamp}${reason ? ` — ${reason}` : ''}]`;
        const nextNotes = voidConfirm.existingNotes
          ? `${voidConfirm.existingNotes}\n${noteLine}`
          : noteLine;
        await updateTabMeta(voidConfirm.tabId, {
          status: 'void',
          notes: nextNotes,
        });
        setSelectedTabId(null);
        setSeatView('ALL');
        showToast(`Tab ${voidConfirm.tabNumber} voided`);
      }
      setVoidConfirm(null);
      setVoidReason('');
    } finally {
      setVoiding(false);
    }
  };

  const payingTabObj = payingTab ? tabs.find((t) => t.id === payingTab.tabId) : null;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-3xl md:text-4xl font-bold text-[#1A1E1D]">
            Open Tabs &amp; Table Plan
          </h1>
          <p className="text-sm text-[#5B615E]">
            {activeTabs.length} active tab{activeTabs.length === 1 ? '' : 's'} · Track orders by table number and seat · Hold tabs with EFTPOS NZ pre-auth
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setShowTableEditor((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-md border border-[#D9D5C9] bg-white px-3.5 py-2 text-sm font-medium text-[#1A1E1D] hover:bg-[#ECEAE3] cursor-pointer whitespace-nowrap"
          >
            <Settings2 className="h-4 w-4" />
            Manage Tables
          </button>
          <button
            type="button"
            onClick={onGoMenu}
            className="inline-flex items-center gap-1.5 rounded-md bg-[#143A32] px-4 py-2 text-sm font-semibold text-white hover:bg-[#0E2B25] cursor-pointer whitespace-nowrap"
          >
            <Plus className="h-4 w-4" />
            New Order
          </button>
        </div>
      </div>

      {/* Table Setup Editor */}
      {showTableEditor && (
        <section className="rounded-xl border border-[#D9D5C9] bg-white p-5 space-y-4">
          <h2 className="text-base font-semibold text-[#1A1E1D]">Set Up Pub Tables &amp; Seat Counts</h2>
          <form onSubmit={handleAddTable} className="grid grid-cols-1 sm:grid-cols-5 gap-3 items-end">
            <label className="block">
              <span className="mb-1 block text-xs text-[#5B615E]">Table #</span>
              <input
                type="number"
                value={newTableNumber}
                onChange={(e) => setNewTableNumber(e.target.value)}
                className="w-full rounded-md border border-[#D9D5C9] px-3 py-2 text-sm font-mono"
              />
            </label>
            <label className="block">
              <span className="mb-1 block text-xs text-[#5B615E]">Table Name</span>
              <input
                type="text"
                value={newTableName}
                onChange={(e) => setNewTableName(e.target.value)}
                placeholder="e.g. Window Booth"
                className="w-full rounded-md border border-[#D9D5C9] px-3 py-2 text-sm"
              />
            </label>
            <label className="block">
              <span className="mb-1 block text-xs text-[#5B615E]">Area / Zone</span>
              <select
                value={newTableZone}
                onChange={(e) => setNewTableZone(e.target.value as TableZone)}
                className="w-full rounded-md border border-[#D9D5C9] px-3 py-2 text-sm"
              >
                {ZONES.filter((z) => z !== 'All').map((z) => (
                  <option key={z} value={z}>{z}</option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="mb-1 block text-xs text-[#5B615E]">Seats</span>
              <input
                type="number"
                min="1"
                max="40"
                value={newTableSeats}
                onChange={(e) => setNewTableSeats(e.target.value)}
                className="w-full rounded-md border border-[#D9D5C9] px-3 py-2 text-sm font-mono"
              />
            </label>
            <button
              type="submit"
              className="rounded-md bg-[#143A32] px-4 py-2 text-sm font-semibold text-white hover:bg-[#0E2B25] cursor-pointer"
            >
              Add Table
            </button>
          </form>

          <div className="divide-y divide-[#ECEAE3] border-t border-[#D9D5C9]">
            {tables.map((t) => (
              <div key={t.id} className="flex items-center justify-between py-2.5 text-sm">
                <div className="flex items-center gap-3">
                  <span className="font-mono text-xs text-[#5B615E] w-8">#{t.number}</span>
                  <span className="font-medium text-[#1A1E1D]">{t.name}</span>
                  <span className="text-xs text-[#5B615E]">{t.zone} · {t.seats} seats</span>
                </div>
                <button
                  type="button"
                  onClick={() => deleteTable(t.id)}
                  className="text-xs text-[#5B615E] hover:text-red-700 cursor-pointer"
                >
                  Remove
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Main Split Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Floor Tables + Open Tabs list */}
        <div className="lg:col-span-7 space-y-6">
          {/* Zone Filter */}
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar border-b border-[#D9D5C9] pb-1">
            {ZONES.map((z) => (
              <button
                key={z}
                type="button"
                onClick={() => setZoneFilter(z)}
                className={`px-3 py-1.5 text-xs font-medium border-b-2 cursor-pointer whitespace-nowrap ${
                  zoneFilter === z
                    ? 'border-[#143A32] text-[#143A32]'
                    : 'border-transparent text-[#5B615E] hover:text-[#1A1E1D]'
                }`}
              >
                {z}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            {filteredTables.map((table) => {
              const tableTab = activeTabs.find((t) => t.tableId === table.id);
              const isSelected = selectedTab && tableTab?.id === selectedTab.id;
              return (
                <button
                  key={table.id}
                  type="button"
                  onClick={() => {
                    if (tableTab) {
                      setSelectedTabId(tableTab.id);
                      setSeatView('ALL');
                    } else {
                      showToast(`${table.name} is free — add an order from Menu`);
                    }
                  }}
                  className={`flex flex-col justify-between rounded-lg border p-3.5 text-left transition-colors cursor-pointer min-h-[112px] ${
                    isSelected
                      ? 'border-[#143A32] bg-[#143A32] text-white'
                      : tableTab
                        ? 'border-[#B87A2A] bg-white hover:bg-[#F6F5F1]'
                        : 'border-[#D9D5C9] bg-white hover:bg-[#ECEAE3]/60'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className={`font-semibold text-sm ${isSelected ? 'text-white' : 'text-[#1A1E1D]'}`}>
                      {table.name}
                    </span>
                    <span className={`font-mono text-xs ${isSelected ? 'text-white/75' : 'text-[#5B615E]'}`}>
                      {table.seats} seats
                    </span>
                  </div>
                  <div className="mt-3">
                    {tableTab ? (
                      <>
                        <p className={`text-xs ${isSelected ? 'text-[#E5C287]' : 'text-[#B87A2A] font-medium'}`}>
                          {tableTab.status === 'held' ? 'Held tab' : 'Open'} · {tableTab.tabNumber}
                          {tableTab.buzzerNumber ? ` · Bzr #${tableTab.buzzerNumber}` : ''}
                        </p>
                        <p className={`mt-0.5 font-mono text-lg font-bold tabular-nums ${isSelected ? 'text-white' : 'text-[#1A1E1D]'}`}>
                          {formatNZD(tableTab.total)}
                        </p>
                      </>
                    ) : (
                      <p className="text-xs text-[#5B615E]">{table.zone} · Available</p>
                    )}
                  </div>
                </button>
              );
            })}
          </div>

          {/* All Active Tabs (Bar tabs, Takeaway, Unassigned) */}
          <div>
            <h2 className="mb-3 text-base font-semibold text-[#1A1E1D]">
              All Open &amp; Held Tabs ({activeTabs.length})
            </h2>
            {activeTabs.length === 0 ? (
              <div className="rounded-lg border border-dashed border-[#D9D5C9] bg-white p-8 text-center">
                <p className="text-sm text-[#5B615E]">No open tabs yet. Start by taking an order from the Menu.</p>
                <button
                  type="button"
                  onClick={onGoMenu}
                  className="mt-3 rounded-md bg-[#143A32] px-4 py-2 text-sm font-medium text-white cursor-pointer"
                >
                  Open Menu
                </button>
              </div>
            ) : (
              <div className="overflow-x-auto rounded-lg border border-[#D9D5C9] bg-white">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-[#D9D5C9] bg-[#F6F5F1] text-left text-xs text-[#5B615E]">
                      <th className="px-4 py-2.5 font-medium">Tab</th>
                      <th className="px-4 py-2.5 font-medium">Location</th>
                      <th className="px-4 py-2.5 font-medium">Buzzer</th>
                      <th className="px-4 py-2.5 font-medium">State</th>
                      <th className="px-4 py-2.5 text-right font-medium">Total</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#ECEAE3]">
                    {activeTabs.map((t) => (
                      <tr
                        key={t.id}
                        onClick={() => {
                          setSelectedTabId(t.id);
                          setSeatView('ALL');
                        }}
                        className={`cursor-pointer transition-colors ${
                          selectedTab?.id === t.id ? 'bg-[#143A32]/5' : 'hover:bg-[#F6F5F1]'
                        }`}
                      >
                        <td className="px-4 py-3">
                          <span className="font-semibold text-[#1A1E1D]">{t.name}</span>
                          <span className="ml-2 font-mono text-xs text-[#5B615E]">{t.tabNumber}</span>
                        </td>
                        <td className="px-4 py-3 text-[#5B615E]">{t.tableName || 'Bar'}</td>
                        <td className="px-4 py-3 font-mono text-xs text-[#5B615E]">
                          {t.buzzerNumber ? `#${t.buzzerNumber}` : '—'}
                        </td>
                        <td className="px-4 py-3 text-xs font-medium text-[#1A1E1D]">
                          {t.status === 'held' ? 'Held' : 'Open'}
                        </td>
                        <td className="px-4 py-3 text-right font-mono font-semibold tabular-nums text-[#1A1E1D]">
                          {formatNZD(t.total)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>

        {/* Right: Selected Tab & Seat-by-Seat Detail */}
        <aside className="lg:col-span-5 rounded-xl border border-[#D9D5C9] bg-white overflow-hidden">
          {!selectedTab ? (
            <div className="p-10 text-center text-sm text-[#5B615E]">
              Select an occupied table or open tab to manage seats, hold status, dockets, and payments.
            </div>
          ) : (() => {
            const items = selectedTab.items.filter((i) => !i.voided);
            const seats = Array.from(new Set(items.map((i) => i.seat))).sort();
            const visibleItems =
              seatView === 'ALL' ? items : items.filter((i) => i.seat === seatView);
            const visibleTotal = Number(
              visibleItems.reduce((s, i) => s + i.unitPrice * i.qty, 0).toFixed(2)
            );

            return (
              <>
                <div className="border-b border-[#D9D5C9] bg-[#F6F5F1] px-5 py-4 space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h3 className="font-display text-2xl font-bold text-[#1A1E1D]">
                        {selectedTab.name}
                      </h3>
                      <p className="text-xs text-[#5B615E]">
                        {selectedTab.tabNumber} · {selectedTab.tableName || 'Bar'} · Staff: {selectedTab.staffName}
                      </p>
                    </div>
                    <span className="font-mono text-xs font-semibold text-[#143A32] uppercase">
                      {selectedTab.status}
                    </span>
                  </div>

                  {selectedTab.preAuthRef && (
                    <p className="text-xs font-mono text-[#B87A2A]">{selectedTab.preAuthRef}</p>
                  )}

                  {/* Quick Buzzer, Hold & Void controls */}
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <input
                      type="text"
                      value={selectedTab.buzzerNumber || ''}
                      onChange={(e) => updateTabMeta(selectedTab.id, { buzzerNumber: e.target.value })}
                      placeholder="Buzzer #"
                      className="w-24 rounded-md border border-[#D9D5C9] bg-white px-2.5 py-1.5 font-mono text-xs"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        selectedTab.status === 'held'
                          ? updateTabMeta(selectedTab.id, { status: 'open' })
                          : handlePreAuthHold(selectedTab.id)
                      }
                      className="inline-flex items-center gap-1.5 rounded-md border border-[#D9D5C9] bg-white px-3 py-1.5 text-xs font-medium text-[#1A1E1D] hover:bg-[#ECEAE3] cursor-pointer whitespace-nowrap"
                    >
                      {selectedTab.status === 'held' ? (
                        <>
                          <PlayCircle className="h-3.5 w-3.5" />
                          Resume Tab
                        </>
                      ) : (
                        <>
                          <PauseCircle className="h-3.5 w-3.5" />
                          Hold w/ Pre-Auth
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      disabled={selectedTab.status === 'paid' || selectedTab.status === 'void'}
                      onClick={() => {
                        setVoidReason('');
                        setVoidConfirm({
                          kind: 'tab',
                          tabId: selectedTab.id,
                          tabNumber: selectedTab.tabNumber,
                          name: selectedTab.name,
                          tableName: selectedTab.tableName || 'Bar',
                          total: selectedTab.total,
                          itemCount: items.reduce((s, i) => s + i.qty, 0),
                          existingNotes: selectedTab.notes || '',
                        });
                      }}
                      className="ml-auto inline-flex items-center gap-1.5 rounded-md border border-red-200 bg-white px-3 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-50 disabled:opacity-40 cursor-pointer whitespace-nowrap"
                    >
                      <Ban className="h-3.5 w-3.5" />
                      Void Tab
                    </button>
                  </div>
                </div>

                {/* Seat Filter Bar */}
                <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar border-b border-[#D9D5C9] px-5 py-2.5">
                  <button
                    type="button"
                    onClick={() => setSeatView('ALL')}
                    className={`rounded-md px-2.5 py-1 text-xs font-semibold cursor-pointer whitespace-nowrap ${
                      seatView === 'ALL'
                        ? 'bg-[#143A32] text-white'
                        : 'bg-[#ECEAE3] text-[#5B615E] hover:text-[#1A1E1D]'
                    }`}
                  >
                    All Seats
                  </button>
                  {seats.map((seat) => (
                    <button
                      key={seat}
                      type="button"
                      onClick={() => setSeatView(seat)}
                      className={`rounded-md px-2.5 py-1 text-xs font-semibold cursor-pointer whitespace-nowrap ${
                        seatView === seat
                          ? 'bg-[#143A32] text-white'
                          : 'bg-[#ECEAE3] text-[#5B615E] hover:text-[#1A1E1D]'
                      }`}
                    >
                      {seat}
                    </button>
                  ))}
                </div>

                {/* Line Items */}
                <div className="max-h-[340px] overflow-y-auto divide-y divide-[#ECEAE3] px-5">
                  {visibleItems.length === 0 ? (
                    <div className="py-8 text-center text-xs text-[#5B615E]">
                      No active items {seatView === 'ALL' ? 'remaining on this tab' : `on ${seatView}`}.
                    </div>
                  ) : (
                    visibleItems.map((item) => (
                      <div key={item.lineId} className="py-3 flex items-start justify-between gap-3">
                        <div className="min-w-0 space-y-1">
                          <p className="text-sm font-semibold text-[#1A1E1D]">
                            {item.qty}× {item.name}
                          </p>
                          {item.choices.length > 0 && (
                            <p className="text-xs text-[#5B615E]">{item.choices.join(' · ')}</p>
                          )}
                          {item.allergyNote && (
                            <p className="text-xs font-medium text-amber-800">
                              Allergy/Mod: {item.allergyNote}
                            </p>
                          )}
                          <div className="flex items-center gap-2 pt-0.5">
                            <select
                              value={item.seat}
                              onChange={(e) => changeTabItemSeat(selectedTab.id, item.lineId, e.target.value)}
                              className="rounded border border-[#D9D5C9] bg-[#F6F5F1] px-1.5 py-0.5 text-[11px] font-medium text-[#1A1E1D]"
                            >
                              <option value="Shared">Shared</option>
                              {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => (
                                <option key={n} value={`Seat ${n}`}>Seat {n}</option>
                              ))}
                            </select>
                            <span className="text-[11px] text-[#5B615E]">{item.station}</span>
                          </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <span className="font-mono text-sm font-semibold tabular-nums">
                            {formatNZD(item.unitPrice * item.qty)}
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              setVoidReason('');
                              setVoidConfirm({
                                kind: 'item',
                                tabId: selectedTab.id,
                                tabNumber: selectedTab.tabNumber,
                                lineId: item.lineId,
                                label: item.name,
                                qty: item.qty,
                                seat: item.seat,
                                amount: item.unitPrice * item.qty,
                                existingNotes: selectedTab.notes || '',
                              });
                            }}
                            className="inline-flex items-center gap-1 rounded border border-transparent px-1.5 py-1 text-xs font-medium text-[#5B615E] hover:border-red-200 hover:bg-red-50 hover:text-red-700 cursor-pointer whitespace-nowrap"
                            title="Void item"
                            aria-label={`Void ${item.name}`}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            <span>Void</span>
                          </button>
                        </div>
                      </div>
                    ))
                  )}
                </div>

                {/* Totals & Actions */}
                <div className="border-t border-[#D9D5C9] bg-[#F6F5F1] px-5 py-4 space-y-3">
                  <div className="space-y-1 text-sm">
                    <div className="flex justify-between text-xs text-[#5B615E]">
                      <span>Includes 15% NZ GST</span>
                      <span className="font-mono tabular-nums">{formatNZD(gstFromInclusive(visibleTotal))}</span>
                    </div>
                    <div className="flex justify-between font-bold text-lg text-[#1A1E1D]">
                      <span>{seatView === 'ALL' ? 'Tab Total' : `${seatView} Subtotal`}</span>
                      <span className="font-mono tabular-nums">{formatNZD(visibleTotal)}</span>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => handlePrintTabDocket('kitchen')}
                      className="inline-flex items-center justify-center gap-1.5 rounded-md border border-[#D9D5C9] bg-white px-3 py-2 text-xs font-semibold text-[#1A1E1D] hover:bg-[#ECEAE3] cursor-pointer"
                    >
                      <Printer className="h-3.5 w-3.5" />
                      Kitchen Docket
                    </button>
                    <button
                      type="button"
                      onClick={() => handlePrintTabDocket('bar')}
                      className="inline-flex items-center justify-center gap-1.5 rounded-md border border-[#D9D5C9] bg-white px-3 py-2 text-xs font-semibold text-[#1A1E1D] hover:bg-[#ECEAE3] cursor-pointer"
                    >
                      <Printer className="h-3.5 w-3.5" />
                      Bar Docket
                    </button>
                  </div>

                  <button
                    type="button"
                    disabled={selectedTab.status === 'paid' || visibleTotal <= 0}
                    onClick={() => setPayingTab({ tabId: selectedTab.id, seat: seatView })}
                    className="w-full inline-flex items-center justify-center gap-2 rounded-md bg-[#B87A2A] px-4 py-3 text-sm font-semibold text-white hover:bg-[#9C6520] disabled:opacity-50 cursor-pointer tabular-nums"
                  >
                    <CreditCard className="h-4 w-4" />
                    Pay {seatView === 'ALL' ? 'Tab' : seatView} ({formatNZD(visibleTotal)}) · EFTPOS NZ
                  </button>
                </div>
              </>
            );
          })()}
        </aside>
      </div>

      {payingTabObj && (
        <PaymentModal
          tab={payingTabObj}
          initialSeatFilter={payingTab?.seat || 'ALL'}
          onClose={() => setPayingTab(null)}
        />
      )}

      {voidConfirm && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="void-confirm-title"
          onClick={() => {
            if (!voiding) {
              setVoidConfirm(null);
              setVoidReason('');
            }
          }}
        >
          <div
            className="w-full max-w-md rounded-xl border border-[#D9D5C9] bg-white shadow-xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3 border-b border-red-100 bg-red-50 px-5 py-4">
              <div className="flex items-start gap-3">
                <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-red-100 text-red-700">
                  <AlertTriangle className="h-5 w-5" />
                </div>
                <div>
                  <h2 id="void-confirm-title" className="font-display text-xl font-bold text-[#1A1E1D]">
                    {voidConfirm.kind === 'tab'
                      ? 'Are you sure you want to void this tab?'
                      : 'Are you sure you want to void this item?'}
                  </h2>
                  <p className="mt-0.5 text-xs text-red-800">
                    This action removes the {voidConfirm.kind === 'tab' ? 'entire tab' : 'item'} from open totals and logs it under {activeStaffName}.
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={voiding}
                onClick={() => {
                  setVoidConfirm(null);
                  setVoidReason('');
                }}
                className="p-1 text-[#5B615E] hover:text-[#1A1E1D] cursor-pointer"
                aria-label="Close warning"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              <div className="rounded-lg border border-[#D9D5C9] bg-[#F6F5F1] p-3.5 text-sm space-y-1">
                {voidConfirm.kind === 'tab' ? (
                  <>
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-[#1A1E1D]">{voidConfirm.name}</span>
                      <span className="font-mono font-bold tabular-nums text-red-700">
                        {formatNZD(voidConfirm.total)}
                      </span>
                    </div>
                    <p className="text-xs text-[#5B615E]">
                      {voidConfirm.tabNumber} · {voidConfirm.tableName} · {voidConfirm.itemCount} item{voidConfirm.itemCount === 1 ? '' : 's'}
                    </p>
                  </>
                ) : (
                  <>
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-[#1A1E1D]">
                        {voidConfirm.qty}× {voidConfirm.label}
                      </span>
                      <span className="font-mono font-bold tabular-nums text-red-700">
                        {formatNZD(voidConfirm.amount)}
                      </span>
                    </div>
                    <p className="text-xs text-[#5B615E]">
                      Tab {voidConfirm.tabNumber} · {voidConfirm.seat}
                    </p>
                  </>
                )}
              </div>

              <label className="block">
                <span className="mb-1 block text-xs font-medium text-[#5B615E]">
                  Reason for void (optional)
                </span>
                <input
                  type="text"
                  value={voidReason}
                  onChange={(e) => setVoidReason(e.target.value)}
                  placeholder="e.g. Wrong order, customer cancelled"
                  className="w-full rounded-md border border-[#D9D5C9] bg-white px-3 py-2 text-sm text-[#1A1E1D] focus:border-[#143A32] focus:outline-none"
                  autoFocus
                />
              </label>

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  disabled={voiding}
                  onClick={() => {
                    setVoidConfirm(null);
                    setVoidReason('');
                  }}
                  className="rounded-md border border-[#D9D5C9] bg-white px-4 py-2 text-sm font-medium text-[#1A1E1D] hover:bg-[#ECEAE3] cursor-pointer whitespace-nowrap"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={voiding}
                  onClick={handleConfirmVoid}
                  className="rounded-md bg-red-700 px-4 py-2 text-sm font-semibold text-white hover:bg-red-800 disabled:opacity-50 cursor-pointer whitespace-nowrap"
                >
                  {voiding
                    ? 'Voiding...'
                    : voidConfirm.kind === 'tab'
                      ? 'Yes, Void Tab'
                      : 'Yes, Void Item'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
