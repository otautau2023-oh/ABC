import React, { createContext, useContext, useEffect, useState, useCallback, useRef } from 'react';
import {
  User,
  onAuthStateChanged,
  signInWithPopup,
  signOut as firebaseSignOut,
} from 'firebase/auth';
import {
  collection,
  doc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  deleteDoc,
  updateDoc,
} from 'firebase/firestore';
import {
  auth,
  db,
  googleProvider,
  OWNER_EMAIL,
  OperationType,
  handleFirestoreError,
  testConnection,
} from '../lib/firebase';
import {
  DEFAULT_DOCKET_TEMPLATE,
  DEFAULT_EFTPOS_CONFIG,
  DEFAULT_INVOICE_TEMPLATE,
  DocketTemplate,
  EftposConfig,
  GiftVoucher,
  InterfacePhotos,
  InvoiceTemplate,
  MenuItem,
  OrderItem,
  OrderTab,
  OrderType,
  PaymentRecord,
  PrinterConfig,
  PrintJob,
  PubTable,
  ShiftLogEntry,
  StaffMember,
} from '../types/pub';
import {
  ALL_MENU_ITEMS,
  DEFAULT_PRINTERS,
  DEFAULT_STAFF,
  DEFAULT_TABLES,
  PUB_IMAGES,
  exclFromInclusive,
  getNzBusinessDate,
  getNzDateTimeString,
  gstFromInclusive,
} from '../data/menu';
import {
  dispatchToPrinterApi,
  routeOrderItemsToPrinters,
} from '../lib/printerEngine';

const STORAGE_KEY = 'otautau_hotel_pos_v1';

export interface CartItem extends Omit<OrderItem, 'sentToPrinter' | 'addedAtIso' | 'addedByStaff'> {}

interface LocalSnapshot {
  tables: PubTable[];
  tabs: OrderTab[];
  payments: PaymentRecord[];
  vouchers: GiftVoucher[];
  printers: PrinterConfig[];
  printJobs: PrintJob[];
  staff: StaffMember[];
  menuItems: MenuItem[];
  interfacePhotos: InterfacePhotos;
  shiftLog: ShiftLogEntry[];
  docketTemplate: DocketTemplate;
  invoiceTemplate: InvoiceTemplate;
  eftposConfig: EftposConfig;
  tillOpeningFloat: number;
  activeStaffName: string;
}

function loadLocal(): LocalSnapshot {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<LocalSnapshot>;
      return {
        tables: Array.isArray(parsed.tables) && parsed.tables.length ? parsed.tables : DEFAULT_TABLES,
        tabs: Array.isArray(parsed.tabs) ? parsed.tabs : [],
        payments: Array.isArray(parsed.payments) ? parsed.payments : [],
        vouchers: Array.isArray(parsed.vouchers) ? parsed.vouchers : [],
        printers: Array.isArray(parsed.printers) && parsed.printers.length ? parsed.printers : DEFAULT_PRINTERS,
        printJobs: Array.isArray(parsed.printJobs) ? parsed.printJobs : [],
        staff: Array.isArray(parsed.staff) && parsed.staff.length ? parsed.staff : DEFAULT_STAFF,
        menuItems: Array.isArray(parsed.menuItems) && parsed.menuItems.length ? parsed.menuItems : ALL_MENU_ITEMS,
        interfacePhotos: { ...PUB_IMAGES, ...(parsed.interfacePhotos || {}) },
        shiftLog: Array.isArray(parsed.shiftLog) ? parsed.shiftLog : [],
        docketTemplate: { ...DEFAULT_DOCKET_TEMPLATE, ...(parsed.docketTemplate || {}) },
        invoiceTemplate: { ...DEFAULT_INVOICE_TEMPLATE, ...(parsed.invoiceTemplate || {}) },
        eftposConfig: { ...DEFAULT_EFTPOS_CONFIG, ...(parsed.eftposConfig || {}) },
        tillOpeningFloat: typeof parsed.tillOpeningFloat === 'number' ? parsed.tillOpeningFloat : 300,
        activeStaffName: parsed.activeStaffName || 'Hotel Owner',
      };
    }
  } catch {
    // Ignore storage parse error
  }
  return {
    tables: DEFAULT_TABLES,
    tabs: [],
    payments: [],
    vouchers: [],
    printers: DEFAULT_PRINTERS,
    printJobs: [],
    staff: DEFAULT_STAFF,
    menuItems: ALL_MENU_ITEMS,
    interfacePhotos: { ...PUB_IMAGES },
    shiftLog: [],
    docketTemplate: DEFAULT_DOCKET_TEMPLATE,
    invoiceTemplate: DEFAULT_INVOICE_TEMPLATE,
    eftposConfig: DEFAULT_EFTPOS_CONFIG,
    tillOpeningFloat: 300,
    activeStaffName: 'Hotel Owner',
  };
}

interface PubContextValue {
  // Auth
  user: User | null;
  authReady: boolean;
  isAdmin: boolean;
  signInGoogle: () => Promise<void>;
  signOutUser: () => Promise<void>;
  activeStaffName: string;
  setActiveStaffName: (name: string) => void;
  cloudSynced: boolean;

  // Cart
  cart: CartItem[];
  addToCart: (item: CartItem) => void;
  updateCartQty: (lineId: string, delta: number) => void;
  updateCartSeat: (lineId: string, seat: string) => void;
  removeCartItem: (lineId: string) => void;
  clearCart: () => void;
  cartTotal: number;
  cartCount: number;

  // Domain Data
  tables: PubTable[];
  tabs: OrderTab[];
  payments: PaymentRecord[];
  vouchers: GiftVoucher[];
  printers: PrinterConfig[];
  printJobs: PrintJob[];
  staff: StaffMember[];
  menuItems: MenuItem[];
  interfacePhotos: InterfacePhotos;
  shiftLog: ShiftLogEntry[];
  docketTemplate: DocketTemplate;
  invoiceTemplate: InvoiceTemplate;
  eftposConfig: EftposConfig;
  tillOpeningFloat: number;

  // Print sheet preview / direct print trigger
  printableContent: { type: 'docket'; text: string; width: '58mm' | '80mm'; title: string } | null;
  triggerDirectPrint: (text: string, width: '58mm' | '80mm', title: string) => void;
  clearPrintable: () => void;

  // Toast feedback
  toast: string | null;
  showToast: (msg: string) => void;

  // Actions
  submitOrderToTab: (opts: {
    orderType: OrderType;
    tableId?: string;
    tableName?: string;
    buzzerNumber?: string;
    customerName?: string;
    customerPhone?: string;
    pickupTime?: string;
    notes?: string;
    existingTabId?: string;
    holdStatus?: 'open' | 'held';
    preAuthRef?: string;
    autoPrint?: boolean;
  }) => Promise<{ tab: OrderTab; jobs: PrintJob[] }>;
  updateTabMeta: (tabId: string, patch: Partial<OrderTab>) => Promise<void>;
  voidTabItem: (tabId: string, lineId: string) => Promise<void>;
  changeTabItemSeat: (tabId: string, lineId: string, seat: string) => Promise<void>;
  settleTabPayment: (opts: {
    tabId: string;
    seatFilter: string; // 'ALL' or 'Seat 1'
    method: PaymentRecord['method'];
    eftposAmount: number;
    cashAmount: number;
    voucherAmount: number;
    surcharge: number;
    cashOut: number;
    voucherCode?: string;
    eftposRef?: string;
    cardType?: string;
  }) => Promise<PaymentRecord>;
  issueVoucher: (opts: {
    recipientName: string;
    purchaserName: string;
    amount: number;
    paymentMethod: 'eftpos' | 'cash';
    expiresAt: string;
    note?: string;
  }) => Promise<GiftVoucher>;
  voidVoucher: (voucherId: string) => Promise<void>;

  saveTable: (table: PubTable) => Promise<void>;
  deleteTable: (tableId: string) => Promise<void>;
  savePrinter: (printer: PrinterConfig) => Promise<void>;
  deletePrinter: (printerId: string) => Promise<void>;
  recordPrintJob: (job: PrintJob) => Promise<void>;
  saveDocketTemplate: (tpl: DocketTemplate) => Promise<void>;
  saveInvoiceTemplate: (tpl: InvoiceTemplate) => Promise<void>;
  saveEftposConfig: (cfg: EftposConfig) => Promise<void>;
  saveTillOpeningFloat: (amount: number) => Promise<void>;
  saveStaffMember: (member: StaffMember) => Promise<void>;
  deleteStaffMember: (staffId: string) => Promise<void>;
  switchActiveStaff: (name: string, role?: string) => void;
  saveMenuItem: (item: MenuItem) => Promise<void>;
  deleteMenuItem: (itemId: string) => Promise<void>;
  resetMenuDefaults: () => Promise<void>;
  saveInterfacePhotos: (photos: InterfacePhotos) => Promise<void>;
}

const PubContext = createContext<PubContextValue | null>(null);

export function PubProvider({ children }: { children: React.ReactNode }) {
  const initial = useRef<LocalSnapshot>(loadLocal()).current;

  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [cloudSynced, setCloudSynced] = useState(false);

  const [tables, setTables] = useState<PubTable[]>(initial.tables);
  const [tabs, setTabs] = useState<OrderTab[]>(initial.tabs);
  const [payments, setPayments] = useState<PaymentRecord[]>(initial.payments);
  const [vouchers, setVouchers] = useState<GiftVoucher[]>(initial.vouchers);
  const [printers, setPrinters] = useState<PrinterConfig[]>(initial.printers);
  const [printJobs, setPrintJobs] = useState<PrintJob[]>(initial.printJobs);
  const [staff, setStaff] = useState<StaffMember[]>(initial.staff);
  const [menuItems, setMenuItems] = useState<MenuItem[]>(initial.menuItems);
  const [interfacePhotos, setInterfacePhotos] = useState<InterfacePhotos>(initial.interfacePhotos);
  const [shiftLog, setShiftLog] = useState<ShiftLogEntry[]>(initial.shiftLog);
  const [docketTemplate, setDocketTemplate] = useState<DocketTemplate>(initial.docketTemplate);
  const [invoiceTemplate, setInvoiceTemplate] = useState<InvoiceTemplate>(initial.invoiceTemplate);
  const [eftposConfig, setEftposConfig] = useState<EftposConfig>(initial.eftposConfig);
  const [tillOpeningFloat, setTillOpeningFloat] = useState<number>(initial.tillOpeningFloat);
  const [activeStaffName, setActiveStaffName] = useState<string>(initial.activeStaffName);

  const [cart, setCart] = useState<CartItem[]>([]);
  const [printableContent, setPrintableContent] = useState<PubContextValue['printableContent']>(null);
  const [toast, setToast] = useState<string | null>(null);

  const toastTimer = useRef<number | null>(null);
  const showToast = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 3200);
  }, []);

  const isAdmin = Boolean(
    user &&
      user.emailVerified &&
      (user.email?.toLowerCase() === OWNER_EMAIL.toLowerCase() ||
        staff.some(
          (s) =>
            s.email.toLowerCase() === user.email?.toLowerCase() &&
            s.active &&
            (s.role === 'owner' || s.role === 'duty_manager' || s.canManageStaff)
        ))
  );

  // Persist local snapshot
  useEffect(() => {
    const snap: LocalSnapshot = {
      tables,
      tabs,
      payments,
      vouchers,
      printers,
      printJobs: printJobs.slice(0, 60),
      staff,
      menuItems,
      interfacePhotos,
      shiftLog: shiftLog.slice(0, 60),
      docketTemplate,
      invoiceTemplate,
      eftposConfig,
      tillOpeningFloat,
      activeStaffName,
    };
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(snap));
    } catch {
      // Ignore quota errors
    }
  }, [
    tables,
    tabs,
    payments,
    vouchers,
    printers,
    printJobs,
    staff,
    menuItems,
    interfacePhotos,
    shiftLog,
    docketTemplate,
    invoiceTemplate,
    eftposConfig,
    tillOpeningFloat,
    activeStaffName,
  ]);

  // Boot connection test + auth state listener
  useEffect(() => {
    testConnection();
    const unsub = onAuthStateChanged(auth, (firebaseUser) => {
      setUser(firebaseUser);
      setAuthReady(true);
      if (firebaseUser?.displayName) {
        setActiveStaffName(firebaseUser.displayName);
      }
    });
    return unsub;
  }, []);

  // Firestore real-time sync when signed in & verified
  useEffect(() => {
    if (!authReady || !user || !user.emailVerified) {
      setCloudSynced(false);
      return;
    }

    const unsubs: Array<() => void> = [];

    const listen = <T,>(colName: string, setter: (items: T[]) => void, maxRows = 100) => {
      const q = query(collection(db, colName), limit(maxRows));
      const u = onSnapshot(
        q,
        (snap) => {
          if (!snap.empty) {
            setter(snap.docs.map((d) => ({ id: d.id, ...(d.data() as object) } as T)));
          }
          setCloudSynced(true);
        },
        (error) => {
          console.warn(`Sync paused on ${colName}:`, error.message);
        }
      );
      unsubs.push(u);
    };

    listen<PubTable>('tables', setTables, 60);
    listen<OrderTab>('tabs', setTabs, 120);
    listen<PaymentRecord>('payments', setPayments, 200);
    listen<GiftVoucher>('vouchers', setVouchers, 150);
    listen<PrinterConfig>('printers', setPrinters, 20);
    listen<PrintJob>('printJobs', setPrintJobs, 60);

    if (user.email?.toLowerCase() === OWNER_EMAIL.toLowerCase()) {
      listen<StaffMember>('staff', setStaff, 60);
    }

    const settingsUnsub = onSnapshot(
      query(collection(db, 'settings'), limit(20)),
      (snap) => {
        snap.docs.forEach((d) => {
          const data = d.data() as { settingKey?: string; payload?: Record<string, unknown> };
          if (data.settingKey === 'docket_template' && data.payload) {
            setDocketTemplate((prev) => ({ ...prev, ...(data.payload as Partial<DocketTemplate>) }));
          } else if (data.settingKey === 'invoice_template' && data.payload) {
            setInvoiceTemplate((prev) => ({ ...prev, ...(data.payload as Partial<InvoiceTemplate>) }));
          } else if (data.settingKey === 'eftpos_config' && data.payload) {
            setEftposConfig((prev) => ({ ...prev, ...(data.payload as Partial<EftposConfig>) }));
          } else if (data.settingKey === 'till_float' && data.payload) {
            const val = Number(data.payload.amount);
            if (Number.isFinite(val)) setTillOpeningFloat(val);
          } else if (data.settingKey === 'menu_catalog' && data.payload) {
            if (Array.isArray(data.payload.items) && data.payload.items.length > 0) {
              setMenuItems(data.payload.items as MenuItem[]);
            }
          } else if (data.settingKey === 'interface_photos' && data.payload) {
            setInterfacePhotos((prev) => ({
              ...prev,
              ...(data.payload as Partial<InterfacePhotos>),
            }));
          }
        });
      },
      (error) => console.warn('Settings sync skipped:', error.message)
    );
    unsubs.push(settingsUnsub);

    return () => {
      unsubs.forEach((u) => u());
    };
  }, [authReady, user]);

  const signInGoogle = async () => {
    try {
      const cred = await signInWithPopup(auth, googleProvider);
      if (cred.user.email?.toLowerCase() === OWNER_EMAIL.toLowerCase() && cred.user.emailVerified) {
        try {
          await setDoc(doc(db, 'admins', cred.user.uid), {
            uid: cred.user.uid,
            email: cred.user.email,
            createdAt: serverTimestamp(),
          });
        } catch {
          // Marker may already exist
        }
      }
      showToast(`Signed in as ${cred.user.displayName || cred.user.email}`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Sign-in cancelled';
      showToast(`Sign-in notice: ${msg}`);
    }
  };

  const signOutUser = async () => {
    await firebaseSignOut(auth);
    showToast('Signed out of manager session');
  };

  // ---------- Helper: safe cloud write ----------
  const cloudWrite = async (
    op: () => Promise<void>,
    type: OperationType,
    path: string
  ) => {
    if (!user || !user.emailVerified) return;
    try {
      await op();
    } catch (error) {
      handleFirestoreError(error, type, path);
    }
  };

  // ---------- Cart ----------
  const addToCart = useCallback((item: CartItem) => {
    setCart((prev) => {
      const sig = `${item.menuItemId}|${item.seat}|${item.choices.join(',')}|${item.allergyNote || ''}`;
      const existingIdx = prev.findIndex(
        (c) =>
          `${c.menuItemId}|${c.seat}|${c.choices.join(',')}|${c.allergyNote || ''}` === sig
      );
      if (existingIdx >= 0) {
        const next = [...prev];
        next[existingIdx] = { ...next[existingIdx], qty: next[existingIdx].qty + item.qty };
        return next;
      }
      return [...prev, item];
    });
  }, []);

  const updateCartQty = useCallback((lineId: string, delta: number) => {
    setCart((prev) =>
      prev
        .map((it) => (it.lineId === lineId ? { ...it, qty: it.qty + delta } : it))
        .filter((it) => it.qty > 0)
    );
  }, []);

  const updateCartSeat = useCallback((lineId: string, seat: string) => {
    setCart((prev) => prev.map((it) => (it.lineId === lineId ? { ...it, seat } : it)));
  }, []);

  const removeCartItem = useCallback((lineId: string) => {
    setCart((prev) => prev.filter((it) => it.lineId !== lineId));
  }, []);

  const clearCart = useCallback(() => setCart([]), []);

  const cartTotal = Number(
    cart.reduce((sum, it) => sum + it.unitPrice * it.qty, 0).toFixed(2)
  );
  const cartCount = cart.reduce((sum, it) => sum + it.qty, 0);

  // ---------- Print helper ----------
  const triggerDirectPrint = useCallback((text: string, width: '58mm' | '80mm', title: string) => {
    setPrintableContent({ type: 'docket', text, width, title });
    window.setTimeout(() => {
      window.print();
    }, 120);
  }, []);

  const clearPrintable = useCallback(() => setPrintableContent(null), []);

  // ---------- Record Print Job ----------
  const recordPrintJob = useCallback(
    async (job: PrintJob) => {
      setPrintJobs((prev) => [job, ...prev].slice(0, 60));
      if (user && user.emailVerified) {
        await cloudWrite(
          () =>
            setDoc(doc(db, 'printJobs', job.id), {
              ownerId: user.uid,
              printerId: job.printerId,
              printerName: job.printerName,
              station: job.station,
              orderRef: job.orderRef,
              tableName: job.tableName,
              buzzerNumber: job.buzzerNumber,
              staffName: job.staffName,
              content: job.content.slice(0, 8000),
              status: job.status,
              createdAtIso: job.createdAtIso,
              createdAt: serverTimestamp(),
            }),
          OperationType.CREATE,
          `printJobs/${job.id}`
        ).catch(() => undefined);
      }
    },
    [user]
  );

  // ---------- Submit Order -> Tab + Auto Printer Routing ----------
  const submitOrderToTab: PubContextValue['submitOrderToTab'] = async (opts) => {
    const nowIso = new Date().toISOString();
    const newItems: OrderItem[] = cart.map((c) => ({
      ...c,
      sentToPrinter: Boolean(opts.autoPrint !== false),
      addedAtIso: nowIso,
      addedByStaff: activeStaffName,
    }));

    const existing = opts.existingTabId ? tabs.find((t) => t.id === opts.existingTabId) : undefined;
    const tabId = existing ? existing.id : `tab-${Date.now()}`;
    const tabNumber = existing
      ? existing.tabNumber
      : `OH-${String(tabs.length + 101).padStart(3, '0')}`;

    const mergedItems = existing ? [...existing.items, ...newItems] : newItems;
    const total = Number(
      mergedItems
        .filter((i) => !i.voided)
        .reduce((s, i) => s + i.unitPrice * i.qty, 0)
        .toFixed(2)
    );

    const updatedTab: OrderTab = {
      id: tabId,
      tabNumber,
      name:
        existing?.name ||
        opts.customerName?.trim() ||
        opts.tableName ||
        (opts.orderType === 'takeaway' ? `Takeaway ${tabNumber}` : `Tab ${tabNumber}`),
      orderType: existing?.orderType || opts.orderType,
      tableId: opts.tableId ?? existing?.tableId ?? '',
      tableName: opts.tableName ?? existing?.tableName ?? (opts.orderType === 'takeaway' ? 'Takeaway' : 'Bar'),
      buzzerNumber: opts.buzzerNumber ?? existing?.buzzerNumber ?? '',
      customerName: opts.customerName ?? existing?.customerName ?? '',
      customerPhone: opts.customerPhone ?? existing?.customerPhone ?? '',
      pickupTime: opts.pickupTime ?? existing?.pickupTime ?? '',
      staffName: activeStaffName,
      preAuthRef: opts.preAuthRef ?? existing?.preAuthRef ?? '',
      notes: opts.notes ?? existing?.notes ?? '',
      status: opts.holdStatus || existing?.status || 'open',
      items: mergedItems,
      subtotal: exclFromInclusive(total),
      gstAmount: gstFromInclusive(total),
      total,
      createdAtIso: existing?.createdAtIso || nowIso,
      updatedAtIso: nowIso,
    };

    setTabs((prev) =>
      existing ? prev.map((t) => (t.id === tabId ? updatedTab : t)) : [updatedTab, ...prev]
    );

    if (user && user.emailVerified) {
      await cloudWrite(
        () =>
          setDoc(doc(db, 'tabs', tabId), {
            ownerId: user.uid,
            tabNumber: updatedTab.tabNumber,
            name: updatedTab.name,
            orderType: updatedTab.orderType,
            tableId: updatedTab.tableId || '',
            tableName: updatedTab.tableName || '',
            buzzerNumber: updatedTab.buzzerNumber || '',
            customerName: updatedTab.customerName || '',
            customerPhone: updatedTab.customerPhone || '',
            pickupTime: updatedTab.pickupTime || '',
            staffName: updatedTab.staffName,
            preAuthRef: updatedTab.preAuthRef || '',
            notes: updatedTab.notes || '',
            status: updatedTab.status,
            items: updatedTab.items.slice(0, 100),
            subtotal: updatedTab.subtotal,
            gstAmount: updatedTab.gstAmount,
            total: updatedTab.total,
            createdAtIso: updatedTab.createdAtIso,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          }),
        OperationType.WRITE,
        `tabs/${tabId}`
      ).catch(() => undefined);
    }

    // Automatic Bar & Kitchen Printer Routing (fires ONLY new items)
    const jobs: PrintJob[] = [];
    if (opts.autoPrint !== false && newItems.length > 0) {
      const timeStr = getNzDateTimeString();
      const batches = routeOrderItemsToPrinters(newItems, printers, docketTemplate, {
        orderRef: updatedTab.tabNumber,
        tableName: updatedTab.tableName || 'Bar',
        buzzerNumber: updatedTab.buzzerNumber || '',
        staffName: activeStaffName,
        notes: updatedTab.notes,
        timeOfOrder: timeStr,
      });

      for (const batch of batches) {
        const job = await dispatchToPrinterApi(batch, docketTemplate, {
          orderRef: updatedTab.tabNumber,
          tableName: updatedTab.tableName || 'Bar',
          buzzerNumber: updatedTab.buzzerNumber || '',
          staffName: activeStaffName,
          timeOfOrder: timeStr,
        });
        jobs.push(job);
        await recordPrintJob(job);
      }
    }

    clearCart();
    showToast(
      jobs.length > 0
        ? `Order ${updatedTab.tabNumber} saved · Sent to ${jobs.length} printer${jobs.length > 1 ? 's' : ''}`
        : `Order ${updatedTab.tabNumber} saved to ${updatedTab.tableName}`
    );

    return { tab: updatedTab, jobs };
  };

  const updateTabMeta = async (tabId: string, patch: Partial<OrderTab>) => {
    const nowIso = new Date().toISOString();
    setTabs((prev) =>
      prev.map((t) => (t.id === tabId ? { ...t, ...patch, updatedAtIso: nowIso } : t))
    );
    if (user && user.emailVerified) {
      await cloudWrite(
        () => updateDoc(doc(db, 'tabs', tabId), { ...patch, updatedAt: serverTimestamp() }),
        OperationType.UPDATE,
        `tabs/${tabId}`
      ).catch(() => undefined);
    }
  };

  const voidTabItem = async (tabId: string, lineId: string) => {
    const target = tabs.find((t) => t.id === tabId);
    if (!target) return;
    const nextItems = target.items.map((it) =>
      it.lineId === lineId ? { ...it, voided: true } : it
    );
    const total = Number(
      nextItems
        .filter((i) => !i.voided)
        .reduce((s, i) => s + i.unitPrice * i.qty, 0)
        .toFixed(2)
    );
    await updateTabMeta(tabId, {
      items: nextItems,
      total,
      subtotal: exclFromInclusive(total),
      gstAmount: gstFromInclusive(total),
    });
    showToast('Item marked void on tab');
  };

  const changeTabItemSeat = async (tabId: string, lineId: string, seat: string) => {
    const target = tabs.find((t) => t.id === tabId);
    if (!target) return;
    const nextItems = target.items.map((it) => (it.lineId === lineId ? { ...it, seat } : it));
    await updateTabMeta(tabId, { items: nextItems });
  };

  const settleTabPayment: PubContextValue['settleTabPayment'] = async (opts) => {
    const target = tabs.find((t) => t.id === opts.tabId);
    if (!target) throw new Error('Tab not found');

    const now = new Date();
    const gstInclusive = Number((opts.eftposAmount + opts.cashAmount + opts.voucherAmount).toFixed(2));
    const gstAmount = gstFromInclusive(gstInclusive);
    const gstExclusive = exclFromInclusive(gstInclusive);

    const record: PaymentRecord = {
      id: `pay-${Date.now()}`,
      tabId: target.id,
      invoiceNumber: `${invoiceTemplate.invoicePrefix}-${String(payments.length + 1001)}`,
      tabNumber: target.tabNumber,
      tableName: target.tableName || 'Bar',
      seatFilter: opts.seatFilter,
      method: opts.method,
      eftposAmount: Number(opts.eftposAmount.toFixed(2)),
      cashAmount: Number(opts.cashAmount.toFixed(2)),
      voucherAmount: Number(opts.voucherAmount.toFixed(2)),
      surcharge: Number(opts.surcharge.toFixed(2)),
      cashOut: Number(opts.cashOut.toFixed(2)),
      voucherCode: opts.voucherCode,
      eftposRef: opts.eftposRef,
      cardType: opts.cardType,
      gstInclusive,
      gstAmount,
      gstExclusive,
      staffName: activeStaffName,
      businessDate: getNzBusinessDate(now),
      createdAtIso: now.toISOString(),
    };

    setPayments((prev) => [record, ...prev]);

    // Deduct voucher balance if used
    if (opts.voucherAmount > 0 && opts.voucherCode) {
      const codeUpper = opts.voucherCode.trim().toUpperCase();
      setVouchers((prev) =>
        prev.map((v) => {
          if (v.code.toUpperCase() !== codeUpper) return v;
          const nextBal = Math.max(0, Number((v.remainingBalance - opts.voucherAmount).toFixed(2)));
          const updated: GiftVoucher = {
            ...v,
            remainingBalance: nextBal,
            status: nextBal <= 0 ? 'redeemed' : 'active',
            redemptions: [
              ...(v.redemptions || []),
              {
                id: `red-${Date.now()}`,
                amount: opts.voucherAmount,
                tabNumber: target.tabNumber,
                invoiceNumber: record.invoiceNumber,
                redeemedAtIso: now.toISOString(),
                staffName: activeStaffName,
              },
            ],
          };
          if (user && user.emailVerified) {
            cloudWrite(
              () =>
                updateDoc(doc(db, 'vouchers', v.id), {
                  remainingBalance: updated.remainingBalance,
                  status: updated.status,
                  redemptions: updated.redemptions.slice(0, 50),
                  updatedAt: serverTimestamp(),
                }),
              OperationType.UPDATE,
              `vouchers/${v.id}`
            ).catch(() => undefined);
          }
          return updated;
        })
      );
    }

    // Mark tab paid when full bill settled
    if (opts.seatFilter === 'ALL') {
      await updateTabMeta(target.id, { status: 'paid' });
    } else {
      // Remove paid seat items or mark them paid/archived via note; clean active balance by marking seat items voided?
      // Better: track remaining unpaid items by updating tab total & removing settled seat items into a note summary
      const remaining = target.items.filter((i) => !i.voided && i.seat !== opts.seatFilter);
      const newTotal = Number(remaining.reduce((s, i) => s + i.unitPrice * i.qty, 0).toFixed(2));
      const settledLabel = `${opts.seatFilter} paid (${record.invoiceNumber})`;
      await updateTabMeta(target.id, {
        items: remaining,
        total: newTotal,
        subtotal: exclFromInclusive(newTotal),
        gstAmount: gstFromInclusive(newTotal),
        status: remaining.length === 0 ? 'paid' : target.status,
        notes: [target.notes, settledLabel].filter(Boolean).join(' · '),
      });
    }

    if (user && user.emailVerified) {
      await cloudWrite(
        () =>
          setDoc(doc(db, 'payments', record.id), {
            ownerId: user.uid,
            tabId: record.tabId || '',
            invoiceNumber: record.invoiceNumber,
            tabNumber: record.tabNumber,
            tableName: record.tableName,
            seatFilter: record.seatFilter,
            method: record.method,
            eftposAmount: record.eftposAmount,
            cashAmount: record.cashAmount,
            voucherAmount: record.voucherAmount,
            surcharge: record.surcharge,
            cashOut: record.cashOut,
            voucherCode: record.voucherCode || '',
            eftposRef: record.eftposRef || '',
            cardType: record.cardType || '',
            gstInclusive: record.gstInclusive,
            gstAmount: record.gstAmount,
            gstExclusive: record.gstExclusive,
            staffName: record.staffName,
            businessDate: record.businessDate,
            createdAtIso: record.createdAtIso,
            createdAt: serverTimestamp(),
          }),
        OperationType.CREATE,
        `payments/${record.id}`
      ).catch(() => undefined);
    }

    showToast(`Payment settled · Invoice ${record.invoiceNumber}`);
    return record;
  };

  // ---------- Vouchers (GST-Exempt at Sale) ----------
  const issueVoucher: PubContextValue['issueVoucher'] = async (opts) => {
    const now = new Date();
    const randomPart = Math.random().toString(36).slice(2, 6).toUpperCase();
    const code = `OH-${randomPart}-${String(vouchers.length + 10).padStart(2, '0')}`;
    const voucher: GiftVoucher = {
      id: `vch-${Date.now()}`,
      code,
      recipientName: opts.recipientName.trim(),
      purchaserName: opts.purchaserName.trim() || 'Walk-in Guest',
      originalAmount: Number(opts.amount.toFixed(2)),
      remainingBalance: Number(opts.amount.toFixed(2)),
      gstChargedAtSale: 0, // Strictly $0 GST on sale under NZ GST Act 1985
      paymentMethod: opts.paymentMethod,
      issuedBy: activeStaffName,
      expiresAt: opts.expiresAt,
      status: 'active',
      note: opts.note?.trim() || '',
      businessDate: getNzBusinessDate(now),
      redemptions: [],
      createdAtIso: now.toISOString(),
    };

    setVouchers((prev) => [voucher, ...prev]);

    if (user && user.emailVerified) {
      await cloudWrite(
        () =>
          setDoc(doc(db, 'vouchers', voucher.id), {
            ownerId: user.uid,
            code: voucher.code,
            recipientName: voucher.recipientName,
            purchaserName: voucher.purchaserName,
            originalAmount: voucher.originalAmount,
            remainingBalance: voucher.remainingBalance,
            gstChargedAtSale: 0,
            paymentMethod: voucher.paymentMethod,
            issuedBy: voucher.issuedBy,
            expiresAt: voucher.expiresAt,
            status: voucher.status,
            note: voucher.note || '',
            businessDate: voucher.businessDate,
            redemptions: [],
            createdAtIso: voucher.createdAtIso,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          }),
        OperationType.CREATE,
        `vouchers/${voucher.id}`
      ).catch(() => undefined);
    }

    showToast(`Voucher ${voucher.code} issued ($0.00 GST charged at sale)`);
    return voucher;
  };

  const voidVoucher = async (voucherId: string) => {
    setVouchers((prev) =>
      prev.map((v) => (v.id === voucherId ? { ...v, status: 'void' } : v))
    );
    if (user && user.emailVerified) {
      await cloudWrite(
        () => updateDoc(doc(db, 'vouchers', voucherId), { status: 'void', updatedAt: serverTimestamp() }),
        OperationType.UPDATE,
        `vouchers/${voucherId}`
      ).catch(() => undefined);
    }
    showToast('Voucher voided');
  };

  // ---------- Tables, Printers, Settings, Staff ----------
  const saveTable = async (table: PubTable) => {
    setTables((prev) => {
      const idx = prev.findIndex((t) => t.id === table.id);
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = table;
        return next;
      }
      return [...prev, table].sort((a, b) => a.number - b.number);
    });
    if (user && user.emailVerified) {
      await cloudWrite(
        () =>
          setDoc(doc(db, 'tables', table.id), {
            ownerId: user.uid,
            ...table,
            updatedAt: serverTimestamp(),
          }),
        OperationType.WRITE,
        `tables/${table.id}`
      ).catch(() => undefined);
    }
    showToast(`Saved ${table.name}`);
  };

  const deleteTable = async (tableId: string) => {
    setTables((prev) => prev.filter((t) => t.id !== tableId));
    if (user && user.emailVerified) {
      await cloudWrite(
        () => deleteDoc(doc(db, 'tables', tableId)),
        OperationType.DELETE,
        `tables/${tableId}`
      ).catch(() => undefined);
    }
    showToast('Table removed');
  };

  const savePrinter = async (printer: PrinterConfig) => {
    setPrinters((prev) => {
      const idx = prev.findIndex((p) => p.id === printer.id);
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = printer;
        return next;
      }
      return [...prev, printer];
    });
    if (user && user.emailVerified) {
      await cloudWrite(
        () =>
          setDoc(doc(db, 'printers', printer.id), {
            ownerId: user.uid,
            name: printer.name,
            station: printer.station,
            connection: printer.connection,
            host: printer.host,
            port: printer.port,
            paperWidth: printer.paperWidth,
            autoPrint: printer.autoPrint,
            copies: printer.copies,
            categories: printer.categories,
            enabled: printer.enabled,
            updatedAt: serverTimestamp(),
          }),
        OperationType.WRITE,
        `printers/${printer.id}`
      ).catch(() => undefined);
    }
    showToast(`Saved printer: ${printer.name}`);
  };

  const deletePrinter = async (printerId: string) => {
    setPrinters((prev) => prev.filter((p) => p.id !== printerId));
    if (user && user.emailVerified) {
      await cloudWrite(
        () => deleteDoc(doc(db, 'printers', printerId)),
        OperationType.DELETE,
        `printers/${printerId}`
      ).catch(() => undefined);
    }
    showToast('Printer removed');
  };

  const saveSettingDoc = async (
    key:
      | 'docket_template'
      | 'invoice_template'
      | 'eftpos_config'
      | 'till_float'
      | 'menu_catalog'
      | 'interface_photos',
    payload: object
  ) => {
    if (user && user.emailVerified) {
      await cloudWrite(
        () =>
          setDoc(doc(db, 'settings', key), {
            ownerId: user.uid,
            settingKey: key,
            payload,
            updatedAt: serverTimestamp(),
          }),
        OperationType.WRITE,
        `settings/${key}`
      ).catch(() => undefined);
    }
  };

  const saveDocketTemplate = async (tpl: DocketTemplate) => {
    setDocketTemplate(tpl);
    await saveSettingDoc('docket_template', tpl);
    showToast('Kitchen docket template saved');
  };

  const saveInvoiceTemplate = async (tpl: InvoiceTemplate) => {
    setInvoiceTemplate(tpl);
    await saveSettingDoc('invoice_template', tpl);
    showToast('GST tax invoice template saved');
  };

  const saveEftposConfig = async (cfg: EftposConfig) => {
    setEftposConfig(cfg);
    await saveSettingDoc('eftpos_config', cfg);
    showToast('EFTPOS NZ terminal settings saved');
  };

  const saveTillOpeningFloat = async (amount: number) => {
    setTillOpeningFloat(amount);
    await saveSettingDoc('till_float', { amount });
    showToast('Opening till float updated');
  };

  const saveStaffMember = async (member: StaffMember) => {
    setStaff((prev) => {
      const idx = prev.findIndex((s) => s.id === member.id);
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = member;
        return next;
      }
      return [...prev, member];
    });
    if (user && user.emailVerified) {
      await cloudWrite(
        () =>
          setDoc(doc(db, 'staff', member.id), {
            ownerId: user.uid,
            ...member,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          }),
        OperationType.WRITE,
        `staff/${member.id}`
      ).catch(() => undefined);
    }
    showToast(`Saved staff member: ${member.name}`);
  };

  const deleteStaffMember = async (staffId: string) => {
    setStaff((prev) => prev.filter((s) => s.id !== staffId));
    if (user && user.emailVerified) {
      await cloudWrite(
        () => deleteDoc(doc(db, 'staff', staffId)),
        OperationType.DELETE,
        `staff/${staffId}`
      ).catch(() => undefined);
    }
    showToast('Staff member removed');
  };

  const switchActiveStaff = (name: string, role = 'staff') => {
    const cleanName = name.trim();
    if (!cleanName) return;
    setActiveStaffName(cleanName);
    const entry: ShiftLogEntry = {
      id: `shift-${Date.now()}`,
      staffName: cleanName,
      staffRole: role,
      action: shiftLog.length === 0 ? 'clock_in' : 'switched',
      atIso: new Date().toISOString(),
    };
    setShiftLog((prev) => [entry, ...prev].slice(0, 60));
    showToast(`Active operator set to ${cleanName}`);
  };

  const saveMenuItem = async (item: MenuItem) => {
    const nextList = (() => {
      const idx = menuItems.findIndex((m) => m.id === item.id);
      if (idx >= 0) {
        const copy = [...menuItems];
        copy[idx] = item;
        return copy;
      }
      return [item, ...menuItems];
    })();
    setMenuItems(nextList);
    await saveSettingDoc('menu_catalog', { items: nextList });
    showToast(`Saved menu item: ${item.name}`);
  };

  const deleteMenuItem = async (itemId: string) => {
    const nextList = menuItems.filter((m) => m.id !== itemId);
    setMenuItems(nextList);
    await saveSettingDoc('menu_catalog', { items: nextList });
    showToast('Menu item removed');
  };

  const resetMenuDefaults = async () => {
    setMenuItems(ALL_MENU_ITEMS);
    setInterfacePhotos({ ...PUB_IMAGES });
    await saveSettingDoc('menu_catalog', { items: ALL_MENU_ITEMS });
    await saveSettingDoc('interface_photos', { ...PUB_IMAGES });
    showToast('Menu & photos reset to Otautau Hotel defaults');
  };

  const saveInterfacePhotos = async (photos: InterfacePhotos) => {
    setInterfacePhotos(photos);
    await saveSettingDoc('interface_photos', photos);
    showToast('Interface photos updated');
  };

  return (
    <PubContext.Provider
      value={{
        user,
        authReady,
        isAdmin,
        signInGoogle,
        signOutUser,
        activeStaffName,
        setActiveStaffName,
        cloudSynced,
        cart,
        addToCart,
        updateCartQty,
        updateCartSeat,
        removeCartItem,
        clearCart,
        cartTotal,
        cartCount,
        tables,
        tabs,
        payments,
        vouchers,
        printers,
        printJobs,
        staff,
        menuItems,
        interfacePhotos,
        shiftLog,
        docketTemplate,
        invoiceTemplate,
        eftposConfig,
        tillOpeningFloat,
        printableContent,
        triggerDirectPrint,
        clearPrintable,
        toast,
        showToast,
        submitOrderToTab,
        updateTabMeta,
        voidTabItem,
        changeTabItemSeat,
        settleTabPayment,
        issueVoucher,
        voidVoucher,
        saveTable,
        deleteTable,
        savePrinter,
        deletePrinter,
        recordPrintJob,
        saveDocketTemplate,
        saveInvoiceTemplate,
        saveEftposConfig,
        saveTillOpeningFloat,
        saveStaffMember,
        deleteStaffMember,
        switchActiveStaff,
        saveMenuItem,
        deleteMenuItem,
        resetMenuDefaults,
        saveInterfacePhotos,
      }}
    >
      {children}
    </PubContext.Provider>
  );
}

export function usePub() {
  const ctx = useContext(PubContext);
  if (!ctx) throw new Error('usePub must be used within PubProvider');
  return ctx;
}
