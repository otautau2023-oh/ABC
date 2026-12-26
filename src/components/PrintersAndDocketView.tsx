import { useMemo, useState } from 'react';
import { Printer, Plus, Trash2, Download, Check, Send } from 'lucide-react';
import { usePub } from '../context/PubContext';
import { MENU_CATEGORIES, getNzDateTimeString } from '../data/menu';
import {
  DocketTemplate,
  MenuCategory,
  OrderItem,
  PrinterConfig,
  PrinterStation,
} from '../types/pub';
import {
  dispatchToPrinterApi,
  downloadEscPosBinary,
  formatThermalDocketText,
} from '../lib/printerEngine';
import { apiFetch } from '../lib/apiClient';

export function PrintersAndDocketView() {
  const {
    printers,
    printJobs,
    docketTemplate,
    activeStaffName,
    savePrinter,
    deletePrinter,
    saveDocketTemplate,
    recordPrintJob,
    triggerDirectPrint,
    showToast,
  } = usePub();

  const [subTab, setSubTab] = useState<'routing' | 'docket' | 'queue'>('routing');

  // Add Printer form
  const [showAdd, setShowAdd] = useState(false);
  const [pName, setPName] = useState('');
  const [pStation, setPStation] = useState<PrinterStation>('bar');
  const [pConn, setPConn] = useState<PrinterConfig['connection']>('browser');
  const [pHost, setPHost] = useState('192.168.1.210');
  const [pPort, setPPort] = useState('9100');
  const [pWidth, setPWidth] = useState<'58mm' | '80mm'>('80mm');
  const [pCopies, setPCopies] = useState('1');
  const [pAuto, setPAuto] = useState(true);
  const [pCats, setPCats] = useState<MenuCategory[]>(['Bar & Drinks']);

  // Docket Designer live state
  const [draft, setDraft] = useState<DocketTemplate>(docketTemplate);
  const [sampleTable, setSampleTable] = useState('Table 4');
  const [sampleBuzzer, setSampleBuzzer] = useState('12');
  const [sampleStaff, setSampleStaff] = useState(activeStaffName || 'Sarah');
  const [sampleTime, setSampleTime] = useState(() => getNzDateTimeString());
  const [sampleRef, setSampleRef] = useState('OH-104');
  const [sampleNotes, setSampleNotes] = useState('Bring starters together');
  const [sampleItemsText, setSampleItemsText] = useState(
    '2 | Ribeye Steak | Seat 1 | Medium rare, Mushroom Sauce, Mash & veg\n1 | Kiwi Burger | Seat 2 | No onion | ALLERGY: Gluten Free bun\n1 | Cajun Chicken Pizza | Shared | GF base +$2'
  );

  const parsedSampleItems: OrderItem[] = useMemo(() => {
    return sampleItemsText
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line, idx) => {
        const [qtyStr = '1', name = 'Item', seat = 'Shared', mods = '', allergy = ''] =
          line.split('|').map((s) => s.trim());
        return {
          lineId: `sample-${idx}`,
          menuItemId: `sample-${idx}`,
          name,
          category: 'Mains',
          station: 'kitchen',
          unitPrice: 0,
          qty: Math.max(1, Number(qtyStr) || 1),
          seat,
          choices: mods ? mods.split(',').map((m) => m.trim()).filter(Boolean) : [],
          allergyNote: allergy || undefined,
          sentToPrinter: false,
          addedAtIso: new Date().toISOString(),
          addedByStaff: sampleStaff,
        };
      });
  }, [sampleItemsText, sampleStaff]);

  const previewText = useMemo(
    () =>
      formatThermalDocketText(
        {
          orderRef: sampleRef,
          tableName: sampleTable,
          buzzerNumber: sampleBuzzer,
          staffName: sampleStaff,
          timeOfOrder: sampleTime,
          items: parsedSampleItems,
          station: 'kitchen',
          notes: sampleNotes,
        },
        draft
      ),
    [draft, sampleRef, sampleTable, sampleBuzzer, sampleStaff, sampleTime, parsedSampleItems, sampleNotes]
  );

  const toggleCategoryForPrinter = async (printer: PrinterConfig, cat: MenuCategory) => {
    const exists = printer.categories.includes(cat);
    const nextCats = exists
      ? printer.categories.filter((c) => c !== cat)
      : [...printer.categories, cat];
    await savePrinter({ ...printer, categories: nextCats });
  };

  const handleAddPrinter = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pName.trim()) return;
    await savePrinter({
      id: `prt-${Date.now()}`,
      name: pName.trim(),
      station: pStation,
      connection: pConn,
      host: pHost.trim(),
      port: Math.max(1, Math.min(65535, Number(pPort) || 9100)),
      paperWidth: pWidth,
      autoPrint: pAuto,
      copies: Math.max(1, Math.min(5, Number(pCopies) || 1)),
      categories: pCats,
      enabled: true,
    });
    setPName('');
    setShowAdd(false);
  };

  const handleTestPrinter = async (printer: PrinterConfig) => {
    const testItems: OrderItem[] = [
      {
        lineId: 'test-1',
        menuItemId: 'test-1',
        name: printer.station === 'bar' ? "Speight's Gold Medal Ale (Pint)" : 'Classic Steak',
        category: printer.station === 'bar' ? 'Bar & Drinks' : 'Mains',
        station: printer.station === 'bar' ? 'bar' : 'kitchen',
        unitPrice: 11,
        qty: 1,
        seat: 'Seat 1',
        choices: [printer.station === 'bar' ? 'Chilled glass' : 'Medium rare · Mushroom Sauce'],
        sentToPrinter: true,
        addedAtIso: new Date().toISOString(),
        addedByStaff: activeStaffName,
      },
    ];
    const timeStr = getNzDateTimeString();
    const content = formatThermalDocketText(
      {
        orderRef: 'TEST-PRINT',
        tableName: 'Table 1',
        buzzerNumber: '01',
        staffName: activeStaffName,
        timeOfOrder: timeStr,
        items: testItems,
        station: printer.station,
        notes: `Test slip from ${printer.name}`,
      },
      docketTemplate,
      printer.paperWidth
    );
    const job = await dispatchToPrinterApi(
      { printer, items: testItems, content },
      docketTemplate,
      {
        orderRef: 'TEST-PRINT',
        tableName: 'Table 1',
        buzzerNumber: '01',
        staffName: activeStaffName,
        timeOfOrder: timeStr,
      }
    );
    await recordPrintJob(job);
    triggerDirectPrint(content, printer.paperWidth, `${printer.name} Test`);
    showToast(`Test docket dispatched to ${printer.name}`);
  };

  const handleSendKitchenDocketDirect = async () => {
    const kitchenPrinter =
      printers.find((p) => p.station === 'kitchen' && p.enabled) || printers[0];
    if (kitchenPrinter) {
      const job = await dispatchToPrinterApi(
        { printer: kitchenPrinter, items: parsedSampleItems, content: previewText },
        draft,
        {
          orderRef: sampleRef,
          tableName: sampleTable,
          buzzerNumber: sampleBuzzer,
          staffName: sampleStaff,
          timeOfOrder: sampleTime,
        }
      );
      await recordPrintJob(job);
    }
    triggerDirectPrint(previewText, draft.paperWidth, 'Kitchen Docket');
  };

  const handleDownloadEscPos = async () => {
    try {
      const res = await apiFetch('/api/printers/escpos', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          docket: {
            headerTitle: draft.headerTitle,
            station: 'kitchen',
            paperWidth: draft.paperWidth,
            orderRef: sampleRef,
            tableName: sampleTable,
            buzzerNumber: sampleBuzzer,
            staffName: sampleStaff,
            timeOfOrder: sampleTime,
            footerNote: draft.footerNote,
            items: parsedSampleItems.map((i) => ({
              qty: i.qty,
              name: i.name,
              seat: draft.showSeatNumber ? i.seat : undefined,
              modifications: draft.showModifications ? i.choices : [],
              allergyNote: draft.showModifications ? i.allergyNote : undefined,
            })),
          },
        }),
      });
      const json = await res.json();
      if (json.escposBase64) {
        downloadEscPosBinary(json.escposBase64, `kitchen-docket-${sampleRef}.escpos.bin`);
        showToast('Downloaded ESC/POS thermal command file');
      }
    } catch {
      showToast('Failed to generate ESC/POS file');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-3xl md:text-4xl font-bold text-[#1A1E1D]">
            Thermal Printers &amp; Kitchen Docket
          </h1>
          <p className="text-sm text-[#5B615E]">
            Route drinks automatically behind the bar, route food to kitchen/pizza printers, and design your exact docket layout.
          </p>
        </div>

        <div className="flex items-center gap-1 rounded-lg bg-[#ECEAE3] p-1">
          {(
            [
              ['routing', 'Printers & Routing'],
              ['docket', 'Kitchen Docket Designer'],
              ['queue', `Print Log (${printJobs.length})`],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setSubTab(id)}
              className={`rounded-md px-3.5 py-2 text-xs font-semibold cursor-pointer whitespace-nowrap ${
                subTab === id ? 'bg-white text-[#143A32] shadow-sm' : 'text-[#5B615E] hover:text-[#1A1E1D]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Subtab 1: Printer Routing */}
      {subTab === 'routing' && (
        <div className="space-y-5">
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => setShowAdd((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-md bg-[#143A32] px-4 py-2 text-sm font-semibold text-white hover:bg-[#0E2B25] cursor-pointer"
            >
              <Plus className="h-4 w-4" />
              Add Printer
            </button>
          </div>

          {showAdd && (
            <form
              onSubmit={handleAddPrinter}
              className="rounded-xl border border-[#D9D5C9] bg-white p-5 space-y-4"
            >
              <h2 className="text-base font-semibold text-[#1A1E1D]">Add Thermal Printer</h2>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <label className="block">
                  <span className="mb-1 block text-xs text-[#5B615E]">Printer Name</span>
                  <input
                    required
                    type="text"
                    value={pName}
                    onChange={(e) => setPName(e.target.value)}
                    placeholder="e.g. Beer Garden Bar Printer"
                    className="w-full rounded-md border border-[#D9D5C9] px-3 py-2 text-sm"
                  />
                </label>
                <label className="block">
                  <span className="mb-1 block text-xs text-[#5B615E]">Station</span>
                  <select
                    value={pStation}
                    onChange={(e) => setPStation(e.target.value as PrinterStation)}
                    className="w-full rounded-md border border-[#D9D5C9] px-3 py-2 text-sm"
                  >
                    <option value="bar">Bar Printer</option>
                    <option value="kitchen">Kitchen Printer</option>
                    <option value="pizza">Pizza / Pass Printer</option>
                    <option value="receipt">Receipt / GST Printer</option>
                  </select>
                </label>
                <label className="block">
                  <span className="mb-1 block text-xs text-[#5B615E]">Connection Type</span>
                  <select
                    value={pConn}
                    onChange={(e) => setPConn(e.target.value as PrinterConfig['connection'])}
                    className="w-full rounded-md border border-[#D9D5C9] px-3 py-2 text-sm"
                  >
                    <option value="browser">Direct Browser Thermal Print</option>
                    <option value="network">LAN ESC/POS Bridge (IP:9100)</option>
                    <option value="usb-bridge">USB Local Print Bridge</option>
                  </select>
                </label>
                <label className="block">
                  <span className="mb-1 block text-xs text-[#5B615E]">Local IP / Host</span>
                  <input
                    type="text"
                    value={pHost}
                    onChange={(e) => setPHost(e.target.value)}
                    className="w-full rounded-md border border-[#D9D5C9] px-3 py-2 font-mono text-sm"
                  />
                </label>
                <label className="block">
                  <span className="mb-1 block text-xs text-[#5B615E]">Port / Paper Width</span>
                  <div className="flex gap-2">
                    <input
                      type="number"
                      value={pPort}
                      onChange={(e) => setPPort(e.target.value)}
                      className="w-24 rounded-md border border-[#D9D5C9] px-2.5 py-2 font-mono text-sm"
                    />
                    <select
                      value={pWidth}
                      onChange={(e) => setPWidth(e.target.value as '58mm' | '80mm')}
                      className="flex-1 rounded-md border border-[#D9D5C9] px-2.5 py-2 text-sm"
                    >
                      <option value="80mm">80mm</option>
                      <option value="58mm">58mm</option>
                    </select>
                  </div>
                </label>
                <label className="block">
                  <span className="mb-1 block text-xs text-[#5B615E]">Copies</span>
                  <input
                    type="number"
                    min="1"
                    max="5"
                    value={pCopies}
                    onChange={(e) => setPCopies(e.target.value)}
                    className="w-full rounded-md border border-[#D9D5C9] px-3 py-2 font-mono text-sm"
                  />
                </label>
              </div>

              <div>
                <p className="mb-2 text-xs font-medium text-[#5B615E]">Auto-route these categories:</p>
                <div className="flex flex-wrap gap-2">
                  {MENU_CATEGORIES.map((cat) => {
                    const checked = pCats.includes(cat);
                    return (
                      <label
                        key={cat}
                        className={`flex cursor-pointer items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs ${
                          checked
                            ? 'border-[#143A32] bg-[#143A32]/10 text-[#143A32] font-medium'
                            : 'border-[#D9D5C9] bg-white text-[#5B615E]'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() =>
                            setPCats((prev) =>
                              checked ? prev.filter((c) => c !== cat) : [...prev, cat]
                            )
                          }
                          className="accent-[#143A32]"
                        />
                        {cat}
                      </label>
                    );
                  })}
                </div>
              </div>

              <div className="flex items-center justify-between pt-2">
                <label className="flex cursor-pointer items-center gap-2 text-xs text-[#1A1E1D]">
                  <input
                    type="checkbox"
                    checked={pAuto}
                    onChange={(e) => setPAuto(e.target.checked)}
                    className="accent-[#143A32]"
                  />
                  Enable automatic printing on order placement
                </label>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setShowAdd(false)}
                    className="rounded-md border border-[#D9D5C9] px-4 py-2 text-sm font-medium cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="rounded-md bg-[#143A32] px-4 py-2 text-sm font-semibold text-white cursor-pointer"
                  >
                    Save Printer
                  </button>
                </div>
              </div>
            </form>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            {printers.map((printer) => (
              <div
                key={printer.id}
                className="rounded-xl border border-[#D9D5C9] bg-white p-5 space-y-4"
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h3 className="text-base font-semibold text-[#1A1E1D]">{printer.name}</h3>
                    <p className="text-xs text-[#5B615E] mt-0.5 font-mono">
                      {printer.station.toUpperCase()} · {printer.paperWidth} · {printer.connection} · {printer.host}:{printer.port}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <label className="flex cursor-pointer items-center gap-1.5 text-xs text-[#5B615E]">
                      <input
                        type="checkbox"
                        checked={printer.enabled}
                        onChange={() => savePrinter({ ...printer, enabled: !printer.enabled })}
                        className="accent-[#143A32]"
                      />
                      Active
                    </label>
                    <button
                      type="button"
                      onClick={() => deletePrinter(printer.id)}
                      className="p-1 text-[#5B615E] hover:text-red-700 cursor-pointer"
                      aria-label="Delete printer"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>

                <div>
                  <p className="mb-2 text-xs font-medium text-[#5B615E]">
                    Categories routed to this printer:
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {MENU_CATEGORIES.map((cat) => {
                      const on = printer.categories.includes(cat);
                      return (
                        <button
                          key={cat}
                          type="button"
                          onClick={() => toggleCategoryForPrinter(printer, cat)}
                          className={`rounded px-2 py-1 text-[11px] font-medium border cursor-pointer transition-colors ${
                            on
                              ? 'border-[#143A32] bg-[#143A32] text-white'
                              : 'border-[#D9D5C9] bg-[#F6F5F1] text-[#5B615E] hover:text-[#1A1E1D]'
                          }`}
                        >
                          {cat}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#ECEAE3] pt-3">
                  <label className="flex cursor-pointer items-center gap-2 text-xs text-[#1A1E1D]">
                    <input
                      type="checkbox"
                      checked={printer.autoPrint}
                      onChange={() => savePrinter({ ...printer, autoPrint: !printer.autoPrint })}
                      className="accent-[#143A32]"
                    />
                    Auto-print when order placed
                  </label>
                  <button
                    type="button"
                    onClick={() => handleTestPrinter(printer)}
                    className="inline-flex items-center gap-1.5 rounded-md border border-[#D9D5C9] bg-[#F6F5F1] px-3 py-1.5 text-xs font-semibold text-[#1A1E1D] hover:bg-[#ECEAE3] cursor-pointer"
                  >
                    <Printer className="h-3.5 w-3.5" />
                    Test Print
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Subtab 2: Kitchen Docket Designer */}
      {subTab === 'docket' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Controls */}
          <div className="lg:col-span-7 rounded-xl border border-[#D9D5C9] bg-white p-5 space-y-5">
            <div>
              <h2 className="text-base font-semibold text-[#1A1E1D]">
                Design &amp; Write Kitchen Order Docket
              </h2>
              <p className="text-xs text-[#5B615E]">
                Customize layout toggles and enter staff name, time, buzzer number, table name, ordered items, and modifications to print directly.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="block">
                <span className="mb-1 block text-xs text-[#5B615E]">Docket Header Title</span>
                <input
                  type="text"
                  value={draft.headerTitle}
                  onChange={(e) => setDraft({ ...draft, headerTitle: e.target.value })}
                  className="w-full rounded-md border border-[#D9D5C9] px-3 py-2 text-sm"
                />
              </label>
              <label className="block">
                <span className="mb-1 block text-xs text-[#5B615E]">Thermal Paper Width</span>
                <select
                  value={draft.paperWidth}
                  onChange={(e) =>
                    setDraft({ ...draft, paperWidth: e.target.value as '58mm' | '80mm' })
                  }
                  className="w-full rounded-md border border-[#D9D5C9] px-3 py-2 text-sm"
                >
                  <option value="80mm">80mm Standard Pub Printer</option>
                  <option value="58mm">58mm Compact Slip</option>
                </select>
              </label>
            </div>

            {/* Manual Docket Entry Fields */}
            <div className="border-t border-[#ECEAE3] pt-4 space-y-3">
              <p className="text-xs font-semibold text-[#1A1E1D]">Kitchen Ticket Details (Direct Print)</p>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                <label className="block">
                  <span className="mb-1 block text-xs text-[#5B615E]">Staff Name</span>
                  <input
                    type="text"
                    value={sampleStaff}
                    onChange={(e) => setSampleStaff(e.target.value)}
                    className="w-full rounded-md border border-[#D9D5C9] px-2.5 py-1.5 text-sm"
                  />
                </label>
                <label className="block">
                  <span className="mb-1 block text-xs text-[#5B615E]">Time of Order</span>
                  <input
                    type="text"
                    value={sampleTime}
                    onChange={(e) => setSampleTime(e.target.value)}
                    className="w-full rounded-md border border-[#D9D5C9] px-2.5 py-1.5 text-xs font-mono"
                  />
                </label>
                <label className="block">
                  <span className="mb-1 block text-xs text-[#5B615E]">Buzzer Number</span>
                  <input
                    type="text"
                    value={sampleBuzzer}
                    onChange={(e) => setSampleBuzzer(e.target.value)}
                    className="w-full rounded-md border border-[#D9D5C9] px-2.5 py-1.5 text-sm font-mono"
                  />
                </label>
                <label className="block">
                  <span className="mb-1 block text-xs text-[#5B615E]">Table Name</span>
                  <input
                    type="text"
                    value={sampleTable}
                    onChange={(e) => setSampleTable(e.target.value)}
                    className="w-full rounded-md border border-[#D9D5C9] px-2.5 py-1.5 text-sm"
                  />
                </label>
                <label className="block">
                  <span className="mb-1 block text-xs text-[#5B615E]">Order Ref</span>
                  <input
                    type="text"
                    value={sampleRef}
                    onChange={(e) => setSampleRef(e.target.value)}
                    className="w-full rounded-md border border-[#D9D5C9] px-2.5 py-1.5 text-sm font-mono"
                  />
                </label>
                <label className="block">
                  <span className="mb-1 block text-xs text-[#5B615E]">Copies</span>
                  <input
                    type="number"
                    min="1"
                    max="5"
                    value={draft.defaultCopies}
                    onChange={(e) =>
                      setDraft({ ...draft, defaultCopies: Math.max(1, Number(e.target.value) || 1) })
                    }
                    className="w-full rounded-md border border-[#D9D5C9] px-2.5 py-1.5 text-sm font-mono"
                  />
                </label>
              </div>

              <label className="block">
                <span className="mb-1 block text-xs text-[#5B615E]">
                  Ordered Items &amp; Modifications (one per line: qty | item | seat | modifications | allergy)
                </span>
                <textarea
                  rows={4}
                  value={sampleItemsText}
                  onChange={(e) => setSampleItemsText(e.target.value)}
                  className="w-full rounded-md border border-[#D9D5C9] px-3 py-2 font-mono text-xs"
                />
              </label>

              <label className="block">
                <span className="mb-1 block text-xs text-[#5B615E]">Kitchen / Chef Note</span>
                <input
                  type="text"
                  value={sampleNotes}
                  onChange={(e) => setSampleNotes(e.target.value)}
                  className="w-full rounded-md border border-[#D9D5C9] px-3 py-2 text-sm"
                />
              </label>
            </div>

            {/* Field Visibility Toggles */}
            <div className="border-t border-[#ECEAE3] pt-4">
              <p className="mb-2.5 text-xs font-semibold text-[#1A1E1D]">Fields Displayed on Printed Docket</p>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 text-xs text-[#1A1E1D]">
                {(
                  [
                    ['showStaffName', 'Staff Name'],
                    ['showTimeOfOrder', 'Time of Order'],
                    ['showBuzzerNumber', 'Buzzer Number'],
                    ['showTableName', 'Table Name'],
                    ['showSeatNumber', 'Seat Number'],
                    ['showOrderRef', 'Order Reference'],
                    ['showModifications', 'Item Modifications'],
                    ['highlightAllergies', 'Bold Allergy Alert'],
                    ['groupByCategory', 'Group by Category'],
                    ['showFooter', 'Footer Message'],
                    ['showCutLine', 'Tear / Cut Line'],
                  ] as const
                ).map(([key, label]) => (
                  <label key={key} className="flex cursor-pointer items-center gap-2">
                    <input
                      type="checkbox"
                      checked={Boolean(draft[key])}
                      onChange={(e) => setDraft({ ...draft, [key]: e.target.checked })}
                      className="accent-[#143A32]"
                    />
                    {label}
                  </label>
                ))}
              </div>
            </div>

            <label className="block">
              <span className="mb-1 block text-xs text-[#5B615E]">Footer Text</span>
              <input
                type="text"
                value={draft.footerNote}
                onChange={(e) => setDraft({ ...draft, footerNote: e.target.value })}
                className="w-full rounded-md border border-[#D9D5C9] px-3 py-2 text-sm"
              />
            </label>

            <div className="flex flex-wrap gap-2 pt-2">
              <button
                type="button"
                onClick={() => saveDocketTemplate(draft)}
                className="inline-flex items-center gap-1.5 rounded-md bg-[#143A32] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#0E2B25] cursor-pointer"
              >
                <Check className="h-4 w-4" />
                Save Docket Template
              </button>
              <button
                type="button"
                onClick={handleSendKitchenDocketDirect}
                className="inline-flex items-center gap-1.5 rounded-md bg-[#B87A2A] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#9C6520] cursor-pointer"
              >
                <Send className="h-4 w-4" />
                Print to Kitchen Printer
              </button>
              <button
                type="button"
                onClick={handleDownloadEscPos}
                className="inline-flex items-center gap-1.5 rounded-md border border-[#D9D5C9] bg-white px-4 py-2.5 text-sm font-medium text-[#1A1E1D] hover:bg-[#ECEAE3] cursor-pointer"
              >
                <Download className="h-4 w-4" />
                ESC/POS File
              </button>
            </div>
          </div>

          {/* Live Thermal Paper Preview */}
          <div className="lg:col-span-5 flex flex-col items-center">
            <p className="mb-2 text-xs font-medium text-[#5B615E]">
              Live Thermal Paper Preview ({draft.paperWidth})
            </p>
            <div
              className={`w-full rounded-sm border border-[#D9D5C9] bg-[#FFFDF8] p-5 shadow-md ${
                draft.paperWidth === '58mm' ? 'max-w-[270px]' : 'max-w-[360px]'
              }`}
            >
              <pre className="whitespace-pre-wrap font-mono text-[12px] leading-snug text-[#111]">
                {previewText}
              </pre>
            </div>
          </div>
        </div>
      )}

      {/* Subtab 3: Print Queue / Log */}
      {subTab === 'queue' && (
        <div className="space-y-3">
          {printJobs.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[#D9D5C9] bg-white p-10 text-center text-sm text-[#5B615E]">
              No dockets printed yet. Place an order or click Test Print on any printer.
            </div>
          ) : (
            <div className="overflow-x-auto rounded-xl border border-[#D9D5C9] bg-white">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-[#D9D5C9] bg-[#F6F5F1] text-left text-xs text-[#5B615E]">
                    <th className="px-4 py-2.5 font-medium">Time</th>
                    <th className="px-4 py-2.5 font-medium">Printer</th>
                    <th className="px-4 py-2.5 font-medium">Order / Table</th>
                    <th className="px-4 py-2.5 font-medium">Staff</th>
                    <th className="px-4 py-2.5 font-medium">Status</th>
                    <th className="px-4 py-2.5 text-right font-medium">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#ECEAE3]">
                  {printJobs.map((job) => (
                    <tr key={job.id}>
                      <td className="px-4 py-3 font-mono text-xs text-[#5B615E]">
                        {getNzDateTimeString(new Date(job.createdAtIso))}
                      </td>
                      <td className="px-4 py-3 font-medium text-[#1A1E1D]">
                        {job.printerName}
                      </td>
                      <td className="px-4 py-3 text-xs text-[#5B615E]">
                        {job.orderRef} · {job.tableName}
                        {job.buzzerNumber ? ` · Bzr #${job.buzzerNumber}` : ''}
                      </td>
                      <td className="px-4 py-3 text-xs text-[#5B615E]">{job.staffName}</td>
                      <td className="px-4 py-3 text-xs font-semibold text-[#143A32] uppercase">
                        {job.status}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex gap-2">
                          <button
                            type="button"
                            onClick={() => triggerDirectPrint(job.content, '80mm', job.printerName)}
                            className="text-xs font-medium text-[#143A32] hover:underline cursor-pointer"
                          >
                            Reprint
                          </button>
                          {job.escposBase64 && (
                            <button
                              type="button"
                              onClick={() =>
                                downloadEscPosBinary(job.escposBase64!, `${job.orderRef}-${job.station}.bin`)
                              }
                              className="text-xs font-medium text-[#5B615E] hover:text-[#1A1E1D] cursor-pointer"
                            >
                              .bin
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
