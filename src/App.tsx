/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useState } from 'react';
import { ShoppingBag, Lock } from 'lucide-react';
import { PubProvider, usePub } from './context/PubContext';
import { MenuView } from './components/MenuView';
import { TabsAndTablesView } from './components/TabsAndTablesView';
import { PrintersAndDocketView } from './components/PrintersAndDocketView';
import { GstDocketsView } from './components/GstDocketsView';
import { VouchersView } from './components/VouchersView';
import { StaffIdView } from './components/StaffIdView';
import { MenuEditorView } from './components/MenuEditorView';
import { ManagerView } from './components/ManagerView';
import { OrderCartDrawer } from './components/OrderCartDrawer';
import { AppLockScreen } from './components/AppLockScreen';
import { PWAInstallButton } from './components/PWAInstallButton';
import { OfflineBanner } from './components/OfflineBanner';
import { apiFetch, registerAppLockedHandler, setAccessToken } from './lib/apiClient';
import { formatNZD } from './data/menu';

type ViewId =
  | 'menu'
  | 'tabs'
  | 'gst-dockets'
  | 'printers'
  | 'vouchers'
  | 'staff-id'
  | 'menu-editor'
  | 'manager';

const NAV_ITEMS: Array<{ id: ViewId; label: string }> = [
  { id: 'menu', label: 'Menu' },
  { id: 'tabs', label: 'Tabs & Tables' },
  { id: 'gst-dockets', label: 'GST Dockets' },
  { id: 'printers', label: 'Printers' },
  { id: 'vouchers', label: 'Vouchers' },
  { id: 'staff-id', label: 'Staff ID' },
  { id: 'menu-editor', label: 'Edit Menu' },
  { id: 'manager', label: 'Manager' },
];

class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { hasError: boolean; message: string }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error) {
    return { hasError: true, message: error.message || 'Unexpected error' };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen flex items-center justify-center bg-[#F6F5F1] p-6">
          <div className="max-w-md rounded-xl border border-[#D9D5C9] bg-white p-6 space-y-3 text-center">
            <h1 className="font-display text-2xl font-bold text-[#1A1E1D]">Something went wrong</h1>
            <p className="text-xs font-mono text-[#5B615E] break-words">{this.state.message}</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="rounded-md bg-[#143A32] px-4 py-2 text-sm font-medium text-white cursor-pointer"
            >
              Reload App
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

function PubShell({
  accessUser,
  onLockApp,
}: {
  accessUser: string;
  onLockApp: () => void;
}) {
  const { cartCount, cartTotal, toast, printableContent } = usePub();
  const [activeView, setActiveView] = useState<ViewId>('menu');
  const [cartOpen, setCartOpen] = useState(false);
  const [focusTabId, setFocusTabId] = useState<string | null>(null);

  return (
    <div className="min-h-screen flex flex-col bg-[#F6F5F1] text-[#1A1E1D]">
      {/* Exact 3-Zone Top Bar Contract */}
      <header className="sticky top-0 z-40 border-b border-[#D9D5C9] bg-[#FFFFFF]/95 backdrop-blur no-print">
        <div className="mx-auto flex max-w-[1440px] items-center justify-between gap-8 px-4 sm:px-6 lg:px-8 h-16">
          {/* Zone 1: Single wordmark */}
          <button
            type="button"
            onClick={() => setActiveView('menu')}
            className="font-display text-2xl font-bold tracking-tight text-[#143A32] whitespace-nowrap shrink-0 cursor-pointer"
          >
            Otautau Hotel
          </button>

          {/* Zone 2: Single-line nav links */}
          <nav className="hidden lg:flex items-center gap-5 text-sm font-medium text-[#5B615E]">
            {NAV_ITEMS.map((item) => {
              const active = activeView === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveView(item.id)}
                  className={`py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    active
                      ? 'border-[#143A32] text-[#143A32]'
                      : 'border-transparent hover:text-[#1A1E1D]'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: 1 primary action */}
          <button
            type="button"
            onClick={() => setCartOpen(true)}
            className="inline-flex items-center gap-2 rounded-md bg-[#143A32] px-4 py-2 text-sm font-semibold text-white hover:bg-[#0E2B25] transition-colors whitespace-nowrap shrink-0 cursor-pointer tabular-nums"
          >
            <ShoppingBag className="h-4 w-4" />
            <span>
              Order{cartCount > 0 ? ` (${cartCount}) · ${formatNZD(cartTotal)}` : ''}
            </span>
          </button>
        </div>

        {/* Tablet & Mobile navigation row */}
        <nav className="lg:hidden flex items-center gap-1 overflow-x-auto no-scrollbar border-t border-[#ECEAE3] px-3 py-1.5">
          {NAV_ITEMS.map((item) => {
            const active = activeView === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveView(item.id)}
                className={`px-3 py-1.5 rounded text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer ${
                  active ? 'bg-[#143A32] text-white' : 'text-[#5B615E]'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>
      </header>

      {/* Main Content */}
      <main
        className={`flex-1 mx-auto w-full max-w-[1440px] px-4 sm:px-6 lg:px-8 py-6 md:py-8 ${
          printableContent ? 'no-print' : ''
        }`}
      >
        {activeView === 'menu' && <MenuView onOpenCart={() => setCartOpen(true)} />}
        {activeView === 'tabs' && (
          <TabsAndTablesView
            initialTabId={focusTabId}
            onGoMenu={() => setActiveView('menu')}
          />
        )}
        {activeView === 'gst-dockets' && (
          <GstDocketsView onGoMenu={() => setActiveView('menu')} />
        )}
        {activeView === 'printers' && <PrintersAndDocketView />}
        {activeView === 'vouchers' && <VouchersView />}
        {activeView === 'staff-id' && <StaffIdView />}
        {activeView === 'menu-editor' && <MenuEditorView />}
        {activeView === 'manager' && <ManagerView />}
      </main>

      {/* Quiet Footer */}
      <footer className="border-t border-[#D9D5C9] bg-white no-print">
        <div className="mx-auto max-w-[1440px] px-4 sm:px-6 lg:px-8 py-5 flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-[#5B615E]">
          <span>Otautau Hotel · Main Street, Otautau, Southland NZ · Ph 03 225 8166</span>
          <div className="flex flex-wrap items-center justify-center gap-3">
            <span>Prices in NZD incl. 15% GST · Face-value vouchers $0 GST at sale</span>
            <PWAInstallButton compact />
            <button
              type="button"
              onClick={onLockApp}
              className="inline-flex items-center gap-1.5 rounded border border-[#D9D5C9] bg-[#F6F5F1] px-2.5 py-1 font-medium text-[#1A1E1D] hover:bg-[#ECEAE3] cursor-pointer whitespace-nowrap"
              title={`Signed in as ${accessUser}`}
            >
              <Lock className="h-3.5 w-3.5" />
              Lock App
            </button>
          </div>
        </div>
      </footer>

      {/* Cart Drawer */}
      <OrderCartDrawer
        open={cartOpen}
        onClose={() => setCartOpen(false)}
        onOrderComplete={(tabId) => {
          setFocusTabId(tabId);
          setActiveView('tabs');
        }}
      />

      {/* Toast Feedback */}
      {toast && (
        <div className="fixed bottom-5 right-5 z-50 rounded-md bg-[#143A32] px-4 py-2.5 text-sm font-medium text-white shadow-lg no-print">
          {toast}
        </div>
      )}

      {/* Direct Thermal Print Sheet (visible only during window.print) */}
      {printableContent && (
        <div className="print-only print-sheet p-2">
          <div
            className={`mx-auto ${printableContent.width === '58mm' ? 'w-[54mm]' : 'w-[76mm]'}`}
          >
            <pre className="whitespace-pre-wrap font-mono text-[11px] leading-snug text-black">
              {printableContent.text}
            </pre>
          </div>
        </div>
      )}
    </div>
  );
}

export default function App() {
  const [accessUser, setAccessUser] = useState<string | null>(null);

  useEffect(() => {
    registerAppLockedHandler(() => {
      setAccessToken(null);
      setAccessUser(null);
    });
    return () => registerAppLockedHandler(null);
  }, []);

  const handleLockApp = async () => {
    try {
      await apiFetch('/api/access/logout', { method: 'POST' });
    } catch {
      // Clear local memory token even if offline
    }
    setAccessToken(null);
    setAccessUser(null);
  };

  return (
    <ErrorBoundary>
      {!accessUser ? (
        <AppLockScreen onUnlocked={(username) => setAccessUser(username)} />
      ) : (
        <PubProvider>
          <PubShell accessUser={accessUser} onLockApp={handleLockApp} />
        </PubProvider>
      )}
      <OfflineBanner />
    </ErrorBoundary>
  );
}
