import {
  DocketTemplate,
  OrderItem,
  PrinterConfig,
  PrintJob,
} from '../types/pub';
import { getNzDateTimeString } from '../data/menu';
import { apiFetch } from './apiClient';

export interface DocketPreviewData {
  orderRef: string;
  tableName: string;
  buzzerNumber: string;
  staffName: string;
  timeOfOrder: string;
  items: OrderItem[];
  station: PrinterConfig['station'];
  notes?: string;
}

export function formatThermalDocketText(
  data: DocketPreviewData,
  template: DocketTemplate,
  paperWidthOverride?: '58mm' | '80mm'
): string {
  const width = (paperWidthOverride || template.paperWidth) === '58mm' ? 32 : 46;
  const line = '-'.repeat(width);
  const dbl = '='.repeat(width);
  const center = (text: string) => {
    const clean = text.slice(0, width);
    const pad = Math.max(0, Math.floor((width - clean.length) / 2));
    return ' '.repeat(pad) + clean;
  };

  const out: string[] = [];
  out.push(center(template.headerTitle || 'OTAUTAU HOTEL'));
  out.push(center(`${data.station.toUpperCase()} DOCKET`));
  out.push(dbl);

  if (template.showTableName && data.tableName) {
    out.push(`TABLE:  ${data.tableName.toUpperCase()}`);
  }
  if (template.showBuzzerNumber && data.buzzerNumber) {
    out.push(`BUZZER: #${data.buzzerNumber}`);
  }
  if (template.showOrderRef && data.orderRef) {
    out.push(`ORDER:  ${data.orderRef}`);
  }
  if (template.showStaffName && data.staffName) {
    out.push(`STAFF:  ${data.staffName}`);
  }
  if (template.showTimeOfOrder && data.timeOfOrder) {
    out.push(`TIME:   ${data.timeOfOrder}`);
  }

  out.push(line);

  const activeItems = data.items.filter((i) => !i.voided);

  const printItemsList = (list: OrderItem[]) => {
    for (const item of list) {
      const seatPrefix = template.showSeatNumber && item.seat ? `[${item.seat}] ` : '';
      out.push(`${item.qty}x ${seatPrefix}${item.name}`);
      if (template.showModifications && item.choices.length > 0) {
        for (const ch of item.choices) {
          out.push(`   > ${ch}`);
        }
      }
      if (template.showModifications && item.allergyNote) {
        out.push(
          template.highlightAllergies
            ? `   *** ALLERGY: ${item.allergyNote.toUpperCase()} ***`
            : `   Allergy: ${item.allergyNote}`
        );
      }
    }
  };

  if (template.groupByCategory) {
    const grouped = new Map<string, OrderItem[]>();
    for (const it of activeItems) {
      const arr = grouped.get(it.category) || [];
      arr.push(it);
      grouped.set(it.category, arr);
    }
    for (const [cat, list] of grouped.entries()) {
      out.push(`[ ${cat.toUpperCase()} ]`);
      printItemsList(list);
      out.push('');
    }
  } else {
    printItemsList(activeItems);
  }

  if (data.notes && data.notes.trim()) {
    out.push(line);
    out.push(`NOTE: ${data.notes.trim()}`);
  }

  out.push(line);
  if (template.showFooter && template.footerNote) {
    out.push(center(template.footerNote));
  }
  if (template.showCutLine) {
    out.push('');
    out.push(center('--- TEAR / CUT ---'));
  }

  return out.join('\n');
}

export interface RoutedPrinterBatch {
  printer: PrinterConfig;
  items: OrderItem[];
  content: string;
}

export function routeOrderItemsToPrinters(
  items: OrderItem[],
  printers: PrinterConfig[],
  template: DocketTemplate,
  meta: {
    orderRef: string;
    tableName: string;
    buzzerNumber: string;
    staffName: string;
    notes?: string;
    timeOfOrder?: string;
  }
): RoutedPrinterBatch[] {
  const timeOfOrder = meta.timeOfOrder || getNzDateTimeString();
  const batches: RoutedPrinterBatch[] = [];
  const enabledPrinters = printers.filter((p) => p.enabled && p.autoPrint && p.station !== 'receipt');

  for (const printer of enabledPrinters) {
    const matching = items.filter((item) => {
      if (item.voided) return false;
      if (printer.categories.length > 0) {
        return printer.categories.includes(item.category);
      }
      return item.station === printer.station;
    });

    if (matching.length === 0) continue;

    const content = formatThermalDocketText(
      {
        orderRef: meta.orderRef,
        tableName: meta.tableName,
        buzzerNumber: meta.buzzerNumber,
        staffName: meta.staffName,
        timeOfOrder,
        items: matching,
        station: printer.station,
        notes: meta.notes,
      },
      template,
      printer.paperWidth
    );

    batches.push({ printer, items: matching, content });
  }

  return batches;
}

export async function dispatchToPrinterApi(
  batch: RoutedPrinterBatch,
  template: DocketTemplate,
  meta: {
    orderRef: string;
    tableName: string;
    buzzerNumber: string;
    staffName: string;
    timeOfOrder: string;
  }
): Promise<PrintJob> {
  let escposBase64: string | undefined;
  let status: PrintJob['status'] = 'queued';

  try {
    const res = await apiFetch('/api/printers/escpos', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        docket: {
          headerTitle: template.headerTitle,
          station: batch.printer.station,
          paperWidth: batch.printer.paperWidth,
          orderRef: meta.orderRef,
          tableName: meta.tableName,
          buzzerNumber: meta.buzzerNumber,
          staffName: meta.staffName,
          timeOfOrder: meta.timeOfOrder,
          footerNote: template.footerNote,
          copies: batch.printer.copies || template.defaultCopies || 1,
          items: batch.items.map((it) => ({
            qty: it.qty,
            name: it.name,
            seat: template.showSeatNumber ? it.seat : undefined,
            modifications: template.showModifications ? it.choices : [],
            allergyNote: template.showModifications ? it.allergyNote : undefined,
          })),
        },
      }),
    });
    if (res.ok) {
      const json = await res.json();
      escposBase64 = json.escposBase64;
      status = json.dispatched ? 'sent' : 'printed';
    }
  } catch {
    status = 'queued';
  }

  return {
    id: `job-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    printerId: batch.printer.id,
    printerName: batch.printer.name,
    station: batch.printer.station,
    orderRef: meta.orderRef,
    tableName: meta.tableName,
    buzzerNumber: meta.buzzerNumber,
    staffName: meta.staffName,
    content: batch.content,
    status,
    createdAtIso: new Date().toISOString(),
    escposBase64,
  };
}

export function downloadEscPosBinary(base64: string, filename: string): void {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const blob = new Blob([bytes], { type: 'application/octet-stream' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export interface CustomerGstDocketData {
  invoiceNumber: string;
  tabNumber: string;
  tableName: string;
  staffName: string;
  dateTimeNz: string;
  seatLabel?: string;
  isQuote?: boolean;
  buyerName?: string;
  buyerAddress?: string;
  items: Array<{
    qty: number;
    name: string;
    unitPrice: number;
    seat?: string;
    choices?: string[];
  }>;
  gstInclusive: number;
  gstExclusive: number;
  gstAmount: number;
  surcharge?: number;
  cashOut?: number;
  method?: string;
  eftposAmount?: number;
  cashAmount?: number;
  voucherAmount?: number;
  voucherCode?: string;
  eftposRef?: string;
  cardType?: string;
}

export function formatCustomerGstDocketText(
  data: CustomerGstDocketData,
  invoice: {
    tradingName: string;
    legalName: string;
    gstNumber: string;
    address: string;
    phone: string;
    email: string;
    showGstExclusiveColumn: boolean;
    showPaymentBreakdown: boolean;
    footerNote: string;
  },
  paperWidth: '58mm' | '80mm' = '80mm'
): string {
  const width = paperWidth === '58mm' ? 32 : 46;
  const line = '-'.repeat(width);
  const dbl = '='.repeat(width);
  const center = (text: string) => {
    const clean = text.slice(0, width);
    const pad = Math.max(0, Math.floor((width - clean.length) / 2));
    return ' '.repeat(pad) + clean;
  };
  const pair = (left: string, right: string) => {
    const space = Math.max(1, width - left.length - right.length);
    return `${left.slice(0, Math.max(1, width - right.length - 1))}${' '.repeat(space)}${right}`;
  };

  const out: string[] = [];
  out.push(center(invoice.tradingName.toUpperCase() || 'OTAUTAU HOTEL'));
  if (invoice.legalName) out.push(center(invoice.legalName));
  if (invoice.address) out.push(center(invoice.address));
  if (invoice.phone) out.push(center(`PH: ${invoice.phone}`));
  out.push(center(`GST NO: ${invoice.gstNumber}`));
  out.push(dbl);
  out.push(center(data.isQuote ? 'TAX INVOICE PREVIEW (UNPAID)' : 'TAXABLE SUPPLY INFORMATION'));
  out.push(center(data.isQuote ? 'OPEN TAB STATEMENT' : 'CUSTOMER GST RECEIPT'));
  out.push(line);

  out.push(pair('Invoice:', data.invoiceNumber));
  out.push(pair('Order / Tab:', data.tabNumber));
  out.push(pair('Table:', data.tableName || 'Bar'));
  if (data.seatLabel && data.seatLabel !== 'ALL') {
    out.push(pair('Seat:', data.seatLabel));
  }
  out.push(pair('Staff:', data.staffName));
  out.push(pair('Date/Time:', data.dateTimeNz));

  if (data.buyerName || data.buyerAddress || data.gstInclusive >= 1000) {
    out.push(line);
    out.push(`BUYER: ${data.buyerName || 'Cash / Counter Customer'}`);
    if (data.buyerAddress) out.push(`ADDR:  ${data.buyerAddress}`);
  }

  out.push(line);
  if (data.items.length === 0) {
    out.push('Taxable Food & Beverage Supply');
    out.push(pair('1x Order Total', `$${data.gstInclusive.toFixed(2)}`));
  } else {
    for (const item of data.items) {
      const lineTotal = item.unitPrice * item.qty;
      const seatTag = item.seat ? ` [${item.seat}]` : '';
      out.push(
        pair(
          `${item.qty}x ${item.name}${seatTag}`,
          `$${lineTotal.toFixed(2)}`
        )
      );
      if (item.choices && item.choices.length > 0) {
        out.push(`   ${item.choices.join(', ').slice(0, width - 3)}`);
      }
    }
  }

  out.push(line);
  if (invoice.showGstExclusiveColumn) {
    out.push(pair('Subtotal (excl. GST)', `$${data.gstExclusive.toFixed(2)}`));
  }
  out.push(pair('NZ GST Included (15%)', `$${data.gstAmount.toFixed(2)}`));
  if (data.surcharge && data.surcharge > 0) {
    out.push(pair('Card Surcharge', `$${data.surcharge.toFixed(2)}`));
  }
  out.push(dbl);
  out.push(
    pair(
      'TOTAL NZD (incl. GST)',
      `$${(data.gstInclusive + (data.surcharge || 0)).toFixed(2)}`
    )
  );
  out.push(dbl);

  if (!data.isQuote && invoice.showPaymentBreakdown && data.method) {
    out.push(`TENDER: ${data.method.toUpperCase()}`);
    if (data.eftposAmount && data.eftposAmount > 0) {
      out.push(pair(`EFTPOS NZ (${data.cardType || 'Card'})`, `$${data.eftposAmount.toFixed(2)}`));
      if (data.eftposRef) out.push(`  Ref: ${data.eftposRef}`);
    }
    if (data.cashAmount && data.cashAmount > 0) {
      out.push(pair('Cash', `$${data.cashAmount.toFixed(2)}`));
    }
    if (data.voucherAmount && data.voucherAmount > 0) {
      out.push(
        pair(
          `Voucher (${data.voucherCode || 'Redeemed'})`,
          `$${data.voucherAmount.toFixed(2)}`
        )
      );
      out.push('  (GST charged on this taxable supply)');
    }
    if (data.cashOut && data.cashOut > 0) {
      out.push(pair('Cash Out', `$${data.cashOut.toFixed(2)}`));
    }
    out.push(line);
  }

  if (invoice.footerNote) {
    out.push(center(invoice.footerNote));
  }
  out.push('');
  out.push(center('--- TEAR / CUT ---'));
  return out.join('\n');
}
