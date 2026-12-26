export type MenuCategory =
  | 'Weekly Special'
  | 'Bar & Drinks'
  | 'Starters'
  | 'Burgers'
  | 'Mains'
  | 'Pizzas'
  | 'Pasta & Salads'
  | 'Platters'
  | 'Kids'
  | 'Desserts'
  | 'Sides & Sauces';

export interface ChoiceOption {
  label: string;
  priceDelta: number;
}

export interface ChoiceGroup {
  label: string;
  options: ChoiceOption[];
}

export interface MenuItem {
  id: string;
  name: string;
  category: MenuCategory;
  price: number;
  description: string;
  choices: ChoiceGroup[];
  tag?: string;
  dayOnly?: string;
  station: 'bar' | 'kitchen' | 'pizza';
  supportsAddons?: 'mains' | 'sauces_only';
  gfExtra?: number;
  image?: string;
}

export interface OrderItem {
  lineId: string;
  menuItemId: string;
  name: string;
  category: MenuCategory;
  station: 'bar' | 'kitchen' | 'pizza';
  unitPrice: number;
  qty: number;
  seat: string; // e.g. 'Seat 1', 'Seat 2', 'Shared'
  choices: string[];
  allergyNote?: string;
  sentToPrinter: boolean;
  addedAtIso: string;
  addedByStaff: string;
  voided?: boolean;
}

export type TableZone = 'Main Bar' | 'Dining Room' | 'Beer Garden' | 'Leaners' | 'Takeaway';

export interface PubTable {
  id: string;
  number: number;
  name: string;
  zone: TableZone;
  seats: number;
  active: boolean;
}

export type TabStatus = 'open' | 'held' | 'paid' | 'void';
export type OrderType = 'dine-in' | 'bar-tab' | 'takeaway';

export interface OrderTab {
  id: string;
  tabNumber: string;
  name: string;
  orderType: OrderType;
  tableId?: string;
  tableName?: string;
  buzzerNumber?: string;
  customerName?: string;
  customerPhone?: string;
  pickupTime?: string;
  staffName: string;
  preAuthRef?: string;
  notes?: string;
  status: TabStatus;
  items: OrderItem[];
  subtotal: number;
  gstAmount: number;
  total: number;
  createdAtIso: string;
  updatedAtIso: string;
}

export type PaymentMethod = 'eftpos' | 'cash' | 'voucher' | 'split';

export interface PaymentRecord {
  id: string;
  tabId?: string;
  invoiceNumber: string;
  tabNumber: string;
  tableName: string;
  seatFilter: string;
  method: PaymentMethod;
  eftposAmount: number;
  cashAmount: number;
  voucherAmount: number;
  surcharge: number;
  cashOut: number;
  voucherCode?: string;
  eftposRef?: string;
  cardType?: string;
  gstInclusive: number;
  gstAmount: number;
  gstExclusive: number;
  staffName: string;
  businessDate: string; // YYYY-MM-DD Pacific/Auckland
  createdAtIso: string;
}

export interface VoucherRedemption {
  id: string;
  amount: number;
  tabNumber: string;
  invoiceNumber: string;
  redeemedAtIso: string;
  staffName: string;
}

export interface GiftVoucher {
  id: string;
  code: string;
  recipientName: string;
  purchaserName: string;
  originalAmount: number;
  remainingBalance: number;
  gstChargedAtSale: 0; // Always 0 under NZ GST Act 1985 for face-value monetary vouchers
  paymentMethod: 'eftpos' | 'cash';
  issuedBy: string;
  expiresAt: string;
  status: 'active' | 'redeemed' | 'expired' | 'void';
  note?: string;
  businessDate: string;
  redemptions: VoucherRedemption[];
  createdAtIso: string;
}

export type PrinterStation = 'bar' | 'kitchen' | 'pizza' | 'receipt';

export interface PrinterConfig {
  id: string;
  name: string;
  station: PrinterStation;
  connection: 'browser' | 'network' | 'usb-bridge';
  host: string;
  port: number;
  paperWidth: '58mm' | '80mm';
  autoPrint: boolean;
  copies: number;
  categories: MenuCategory[];
  enabled: boolean;
}

export interface PrintJob {
  id: string;
  printerId: string;
  printerName: string;
  station: PrinterStation;
  orderRef: string;
  tableName: string;
  buzzerNumber: string;
  staffName: string;
  content: string;
  status: 'queued' | 'sent' | 'printed' | 'failed';
  createdAtIso: string;
  escposBase64?: string;
}

export interface DocketTemplate {
  headerTitle: string;
  paperWidth: '58mm' | '80mm';
  fontScale: 'normal' | 'large';
  showStaffName: boolean;
  showTimeOfOrder: boolean;
  showBuzzerNumber: boolean;
  showTableName: boolean;
  showSeatNumber: boolean;
  showOrderRef: boolean;
  showModifications: boolean;
  highlightAllergies: boolean;
  groupByCategory: boolean;
  showFooter: boolean;
  footerNote: string;
  defaultCopies: number;
  showCutLine: boolean;
}

export interface InvoiceTemplate {
  tradingName: string;
  legalName: string;
  gstNumber: string; // NZ format XXX-XXX-XXX
  address: string;
  phone: string;
  email: string;
  invoicePrefix: string;
  bankAccount: string;
  headerStyle: 'classic' | 'modern' | 'thermal';
  paperFormat: 'A4' | '80mm';
  showGstExclusiveColumn: boolean;
  showBuyerDetailsBlock: boolean; // Mandatory for NZ supplies >= $1,000 GST-incl
  showPaymentBreakdown: boolean;
  showVoucherDisclaimer: boolean;
  footerNote: string;
}

export interface EftposConfig {
  provider: 'Worldline / Paymark' | 'Smartpay NZ' | 'Verifone Cloud' | 'Windcave';
  terminalId: string;
  merchantId: string;
  hostIp: string;
  port: number;
  surchargePercent: number;
  allowCashOut: boolean;
  maxCashOut: number;
  printCustomerCopy: boolean;
  autoSettleTime: string;
}

export type StaffRole = 'owner' | 'duty_manager' | 'bar_staff' | 'kitchen' | 'wait_staff';

export interface StaffMember {
  id: string;
  name: string;
  email: string;
  role: StaffRole;
  pinCodeHash?: string;
  active: boolean;
  canTakeOrders: boolean;
  canProcessPayments: boolean;
  canVoidItems: boolean;
  canSellVouchers: boolean;
  canConfigurePrinters: boolean;
  canEditTables: boolean;
  canViewReports: boolean;
  canManageStaff: boolean;
}

export interface InterfacePhotos {
  hero: string;
  pint: string;
  ribeye: string;
  burger: string;
}

export interface ShiftLogEntry {
  id: string;
  staffName: string;
  staffRole: string;
  action: 'clock_in' | 'switched';
  atIso: string;
}

export const DEFAULT_DOCKET_TEMPLATE: DocketTemplate = {
  headerTitle: 'OTAUTAU HOTEL',
  paperWidth: '80mm',
  fontScale: 'large',
  showStaffName: true,
  showTimeOfOrder: true,
  showBuzzerNumber: true,
  showTableName: true,
  showSeatNumber: true,
  showOrderRef: true,
  showModifications: true,
  highlightAllergies: true,
  groupByCategory: false,
  showFooter: true,
  footerNote: 'Check allergies carefully · Call pass when ready',
  defaultCopies: 1,
  showCutLine: true,
};

export const DEFAULT_INVOICE_TEMPLATE: InvoiceTemplate = {
  tradingName: 'Otautau Hotel',
  legalName: 'Otautau Hotel Limited',
  gstNumber: '123-456-789',
  address: 'Main Street, Otautau 9610, Southland, New Zealand',
  phone: '03 225 8166',
  email: 'accounts@otautauhotel.co.nz',
  invoicePrefix: 'OH-INV',
  bankAccount: '02-0900-0000000-00',
  headerStyle: 'classic',
  paperFormat: 'A4',
  showGstExclusiveColumn: true,
  showBuyerDetailsBlock: true,
  showPaymentBreakdown: true,
  showVoucherDisclaimer: true,
  footerNote: 'Thank you for supporting your local Southland pub. GST 15% included on all food and beverage supplies.',
};

export const DEFAULT_EFTPOS_CONFIG: EftposConfig = {
  provider: 'Worldline / Paymark',
  terminalId: 'OH-POS-01',
  merchantId: 'DEMO-NZ-0001',
  hostIp: '192.168.1.50',
  port: 4444,
  surchargePercent: 0,
  allowCashOut: true,
  maxCashOut: 200,
  printCustomerCopy: true,
  autoSettleTime: '23:30',
};
