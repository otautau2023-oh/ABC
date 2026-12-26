import { useEffect, useMemo, useState } from 'react';
import {
  Lock,
  Unlock,
  Plus,
  Pencil,
  Trash2,
  Upload,
  RotateCcw,
  Check,
  Image as ImageIcon,
  Search,
} from 'lucide-react';
import { usePub } from '../context/PubContext';
import { MENU_CATEGORIES, formatNZD } from '../data/menu';
import { InterfacePhotos, MenuCategory, MenuItem } from '../types/pub';
import { apiFetch } from '../lib/apiClient';

function isSafeImageUrl(url: string): boolean {
  const trimmed = url.trim();
  if (!trimmed) return true;
  if (trimmed.startsWith('/src/') || trimmed.startsWith('/assets/')) return true;
  if (/^data:image\/(jpeg|jpg|png|webp|gif);base64,/i.test(trimmed)) return true;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

async function compressImageFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read file'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Invalid image file'));
      img.onload = () => {
        const maxWidth = 960;
        const scale = img.width > maxWidth ? maxWidth / img.width : 1;
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Canvas unavailable'));
          return;
        }
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL('image/jpeg', 0.72));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

const EMPTY_FORM: {
  id?: string;
  name: string;
  category: MenuCategory;
  price: string;
  description: string;
  tag: string;
  dayOnly: string;
  station: 'bar' | 'kitchen' | 'pizza';
  image: string;
} = {
  name: '',
  category: 'Mains',
  price: '',
  description: '',
  tag: '',
  dayOnly: '',
  station: 'kitchen',
  image: '',
};

export function MenuEditorView() {
  const {
    menuItems,
    interfacePhotos,
    saveMenuItem,
    deleteMenuItem,
    resetMenuDefaults,
    saveInterfacePhotos,
    showToast,
  } = usePub();

  // Passcode session token held strictly in React memory (never localStorage)
  const [editorToken, setEditorToken] = useState<string | null>(null);
  const [statusLoading, setStatusLoading] = useState(true);
  const [isClaimed, setIsClaimed] = useState(true);
  const [envConfigured, setEnvConfigured] = useState(false);

  const [passcodeInput, setPasscodeInput] = useState('');
  const [confirmPasscode, setConfirmPasscode] = useState('');
  const [authError, setAuthError] = useState('');
  const [unlocking, setUnlocking] = useState(false);

  const [subTab, setSubTab] = useState<'items' | 'photos'>('items');
  const [catFilter, setCatFilter] = useState<MenuCategory | 'All'>('All');
  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState<typeof EMPTY_FORM | null>(null);
  const [photoDraft, setPhotoDraft] = useState<InterfacePhotos>(interfacePhotos);

  useEffect(() => {
    setPhotoDraft(interfacePhotos);
  }, [interfacePhotos]);

  useEffect(() => {
    let active = true;
    apiFetch('/api/editor/status')
      .then((r) => r.json())
      .then((data) => {
        if (!active) return;
        setEnvConfigured(Boolean(data.envConfigured));
        setIsClaimed(Boolean(data.claimed));
      })
      .catch(() => {
        if (!active) return;
        setIsClaimed(false);
      })
      .finally(() => {
        if (active) setStatusLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return menuItems.filter((item) => {
      if (catFilter !== 'All' && item.category !== catFilter) return false;
      if (!q) return true;
      return (
        item.name.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q)
      );
    });
  }, [menuItems, catFilter, search]);

  const handleUnlock = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError('');
    setUnlocking(true);
    try {
      const res = await apiFetch('/api/editor/unlock', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ passcode: passcodeInput.trim() }),
      });
      const data = await res.json();
      if (!res.ok || !data.token) {
        setAuthError(data.error || 'Incorrect passcode.');
        return;
      }
      setEditorToken(data.token);
      setPasscodeInput('');
      showToast('Menu Editor unlocked');
    } catch {
      setAuthError('Could not reach server to verify passcode.');
    } finally {
      setUnlocking(false);
    }
  };

  const handleClaimFirstRun = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError('');
    const trimmed = passcodeInput.trim();
    if (!/^[a-zA-Z0-9]{4,16}$/.test(trimmed)) {
      setAuthError('Use 4 to 16 letters or digits.');
      return;
    }
    if (confirmPasscode.trim() !== trimmed) {
      setAuthError('Passcodes do not match.');
      return;
    }
    setUnlocking(true);
    try {
      const res = await apiFetch('/api/editor/claim', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ passcode: trimmed }),
      });
      const data = await res.json();
      if (!res.ok || !data.token) {
        setAuthError(data.error || 'Unable to set passcode.');
        return;
      }
      setIsClaimed(true);
      setEditorToken(data.token);
      setPasscodeInput('');
      setConfirmPasscode('');
      showToast('Editor passcode claimed and unlocked');
    } catch {
      setAuthError('Could not reach server.');
    } finally {
      setUnlocking(false);
    }
  };

  const handleItemSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    if (!editing.name.trim()) {
      showToast('Enter an item name.');
      return;
    }
    const numPrice = Number(editing.price);
    if (!Number.isFinite(numPrice) || numPrice < 0) {
      showToast('Enter a valid price.');
      return;
    }
    if (!isSafeImageUrl(editing.image)) {
      showToast('Image URL must start with https://, http://, or be an uploaded image.');
      return;
    }

    const existing = editing.id ? menuItems.find((m) => m.id === editing.id) : undefined;
    const item: MenuItem = {
      id: editing.id || `custom-${Date.now()}`,
      name: editing.name.trim(),
      category: editing.category,
      price: Number(numPrice.toFixed(2)),
      description: editing.description.trim(),
      tag: editing.tag.trim() || undefined,
      dayOnly: editing.dayOnly.trim() || undefined,
      station: editing.station,
      image: editing.image.trim() || undefined,
      choices: existing?.choices || [],
      supportsAddons: existing?.supportsAddons,
      gfExtra: existing?.gfExtra,
    };

    await saveMenuItem(item);
    setEditing(null);
  };

  const handleFileForItem = async (file: File | undefined) => {
    if (!file || !editing) return;
    try {
      const dataUrl = await compressImageFile(file);
      setEditing({ ...editing, image: dataUrl });
      showToast('Photo ready — click Save Item');
    } catch {
      showToast('Could not process that image file.');
    }
  };

  const handleFileForInterface = async (
    key: keyof InterfacePhotos,
    file: File | undefined
  ) => {
    if (!file) return;
    try {
      const dataUrl = await compressImageFile(file);
      setPhotoDraft((prev) => ({ ...prev, [key]: dataUrl }));
      showToast('Photo loaded — click Save Interface Photos');
    } catch {
      showToast('Could not process that image file.');
    }
  };

  const handleSavePhotos = async () => {
    for (const val of Object.values(photoDraft)) {
      if (!isSafeImageUrl(val)) {
        showToast('All photo URLs must use https://, http://, or uploaded images.');
        return;
      }
    }
    await saveInterfacePhotos(photoDraft);
  };

  // Locked Gate
  if (!editorToken) {
    return (
      <div className="mx-auto max-w-md py-16 space-y-5">
        <div className="text-center space-y-2">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[#143A32]/10 text-[#143A32]">
            <Lock className="h-6 w-6" />
          </div>
          <h1 className="font-display text-3xl font-bold text-[#1A1E1D]">
            Menu &amp; Photo Editor
          </h1>
          <p className="text-sm text-[#5B615E]">
            {statusLoading
              ? 'Checking passcode status...'
              : isClaimed || envConfigured
                ? 'Enter the editor passcode to add items, change prices, update descriptions, or change interface photos.'
                : 'First-time setup: claim your editor passcode (for example, your chosen 4-digit code). It is hashed securely on the server.'}
          </p>
        </div>

        {!statusLoading && (isClaimed || envConfigured ? (
          <form
            onSubmit={handleUnlock}
            className="rounded-xl border border-[#D9D5C9] bg-white p-6 space-y-4"
          >
            <label className="block">
              <span className="mb-1 block text-xs font-medium text-[#5B615E]">Passcode</span>
              <input
                type="password"
                inputMode="numeric"
                autoFocus
                required
                value={passcodeInput}
                onChange={(e) => setPasscodeInput(e.target.value)}
                placeholder="Enter passcode"
                className="w-full rounded-md border border-[#D9D5C9] px-3 py-2.5 text-center font-mono text-xl tracking-[0.3em]"
              />
            </label>
            {authError && (
              <p className="text-xs font-medium text-red-700 text-center">{authError}</p>
            )}
            <button
              type="submit"
              disabled={unlocking}
              className="w-full inline-flex items-center justify-center gap-2 rounded-md bg-[#143A32] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#0E2B25] disabled:opacity-50 cursor-pointer"
            >
              <Unlock className="h-4 w-4" />
              {unlocking ? 'Checking...' : 'Unlock Editor'}
            </button>
          </form>
        ) : (
          <form
            onSubmit={handleClaimFirstRun}
            className="rounded-xl border border-[#D9D5C9] bg-white p-6 space-y-4"
          >
            <label className="block">
              <span className="mb-1 block text-xs font-medium text-[#5B615E]">
                Set Editor Passcode (4–16 digits or letters)
              </span>
              <input
                type="password"
                inputMode="numeric"
                autoFocus
                required
                value={passcodeInput}
                onChange={(e) => setPasscodeInput(e.target.value)}
                placeholder="Choose passcode"
                className="w-full rounded-md border border-[#D9D5C9] px-3 py-2.5 text-center font-mono text-xl tracking-[0.25em]"
              />
            </label>
            <label className="block">
              <span className="mb-1 block text-xs font-medium text-[#5B615E]">
                Confirm Passcode
              </span>
              <input
                type="password"
                inputMode="numeric"
                required
                value={confirmPasscode}
                onChange={(e) => setConfirmPasscode(e.target.value)}
                placeholder="Repeat passcode"
                className="w-full rounded-md border border-[#D9D5C9] px-3 py-2.5 text-center font-mono text-xl tracking-[0.25em]"
              />
            </label>
            {authError && (
              <p className="text-xs font-medium text-red-700 text-center">{authError}</p>
            )}
            <button
              type="submit"
              disabled={unlocking}
              className="w-full rounded-md bg-[#143A32] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#0E2B25] disabled:opacity-50 cursor-pointer"
            >
              {unlocking ? 'Saving...' : 'Claim Passcode & Unlock'}
            </button>
            <p className="text-[11px] text-[#5B615E] text-center">
              Tip: Before deploying publicly, set <span className="font-mono">MENU_EDITOR_PASSCODE</span> in Settings &rarr; Secrets so it persists permanently across restarts.
            </p>
          </form>
        ))}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-3xl md:text-4xl font-bold text-[#1A1E1D]">
            Menu &amp; Photo Editor
          </h1>
          <p className="text-sm text-[#5B615E]">
            Add new drinks or dishes, update prices and descriptions, and swap interface photos immediately.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1 rounded-lg bg-[#ECEAE3] p-1">
            <button
              type="button"
              onClick={() => setSubTab('items')}
              className={`rounded-md px-3.5 py-2 text-xs font-semibold cursor-pointer whitespace-nowrap ${
                subTab === 'items' ? 'bg-white text-[#143A32] shadow-sm' : 'text-[#5B615E]'
              }`}
            >
              Menu Items ({menuItems.length})
            </button>
            <button
              type="button"
              onClick={() => setSubTab('photos')}
              className={`rounded-md px-3.5 py-2 text-xs font-semibold cursor-pointer whitespace-nowrap ${
                subTab === 'photos' ? 'bg-white text-[#143A32] shadow-sm' : 'text-[#5B615E]'
              }`}
            >
              Interface Photos
            </button>
          </div>

          <button
            type="button"
            onClick={() => setEditorToken(null)}
            className="inline-flex items-center gap-1.5 rounded-md border border-[#D9D5C9] bg-white px-3 py-2 text-xs font-medium text-[#1A1E1D] hover:bg-[#ECEAE3] cursor-pointer whitespace-nowrap"
          >
            <Lock className="h-3.5 w-3.5" />
            Lock
          </button>
        </div>
      </div>

      {subTab === 'items' && (
        <div className="space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex flex-col sm:flex-row gap-2 flex-1 max-w-xl">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-[#5B615E]" />
                <input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search items to edit..."
                  className="w-full rounded-md border border-[#D9D5C9] bg-white pl-9 pr-3 py-2 text-sm"
                />
              </div>
              <select
                value={catFilter}
                onChange={(e) => setCatFilter(e.target.value as MenuCategory | 'All')}
                className="rounded-md border border-[#D9D5C9] bg-white px-3 py-2 text-sm"
              >
                <option value="All">All categories</option>
                {MENU_CATEGORIES.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={resetMenuDefaults}
                className="inline-flex items-center gap-1.5 rounded-md border border-[#D9D5C9] bg-white px-3 py-2 text-xs font-medium text-[#5B615E] hover:text-[#1A1E1D] cursor-pointer whitespace-nowrap"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Reset Defaults
              </button>
              <button
                type="button"
                onClick={() => setEditing({ ...EMPTY_FORM })}
                className="inline-flex items-center gap-1.5 rounded-md bg-[#143A32] px-4 py-2 text-sm font-semibold text-white hover:bg-[#0E2B25] cursor-pointer whitespace-nowrap"
              >
                <Plus className="h-4 w-4" />
                Add Item
              </button>
            </div>
          </div>

          {editing && (
            <form
              onSubmit={handleItemSave}
              className="rounded-xl border border-[#143A32] bg-white p-5 space-y-4"
            >
              <h2 className="text-base font-semibold text-[#1A1E1D]">
                {editing.id ? 'Edit Menu Item' : 'Add New Menu Item'}
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <label className="block sm:col-span-2">
                  <span className="mb-1 block text-xs text-[#5B615E]">Item Name</span>
                  <input
                    required
                    type="text"
                    value={editing.name}
                    onChange={(e) => setEditing({ ...editing, name: e.target.value })}
                    placeholder="e.g. Southland Lamb Burger"
                    className="w-full rounded-md border border-[#D9D5C9] px-3 py-2 text-sm"
                  />
                </label>
                <label className="block">
                  <span className="mb-1 block text-xs text-[#5B615E]">Price (NZD, incl. GST)</span>
                  <input
                    required
                    type="number"
                    min="0"
                    step="0.5"
                    value={editing.price}
                    onChange={(e) => setEditing({ ...editing, price: e.target.value })}
                    placeholder="28.00"
                    className="w-full rounded-md border border-[#D9D5C9] px-3 py-2 font-mono text-sm"
                  />
                </label>
                <label className="block">
                  <span className="mb-1 block text-xs text-[#5B615E]">Category</span>
                  <select
                    value={editing.category}
                    onChange={(e) => setEditing({ ...editing, category: e.target.value as MenuCategory })}
                    className="w-full rounded-md border border-[#D9D5C9] px-3 py-2 text-sm"
                  >
                    {MENU_CATEGORIES.map((c) => (
                      <option key={c} value={c}>{c}</option>
                    ))}
                  </select>
                </label>
                <label className="block">
                  <span className="mb-1 block text-xs text-[#5B615E]">Printer Station</span>
                  <select
                    value={editing.station}
                    onChange={(e) =>
                      setEditing({ ...editing, station: e.target.value as 'bar' | 'kitchen' | 'pizza' })
                    }
                    className="w-full rounded-md border border-[#D9D5C9] px-3 py-2 text-sm"
                  >
                    <option value="kitchen">Kitchen Printer</option>
                    <option value="bar">Bar Printer</option>
                    <option value="pizza">Pizza Printer</option>
                  </select>
                </label>
                <label className="block">
                  <span className="mb-1 block text-xs text-[#5B615E]">Dietary Tag (optional)</span>
                  <input
                    type="text"
                    value={editing.tag}
                    onChange={(e) => setEditing({ ...editing, tag: e.target.value })}
                    placeholder="e.g. GF option"
                    className="w-full rounded-md border border-[#D9D5C9] px-3 py-2 text-sm"
                  />
                </label>
                <label className="block sm:col-span-3">
                  <span className="mb-1 block text-xs text-[#5B615E]">Description</span>
                  <textarea
                    rows={2}
                    value={editing.description}
                    onChange={(e) => setEditing({ ...editing, description: e.target.value })}
                    placeholder="Describe ingredients, sides, or serving notes..."
                    className="w-full rounded-md border border-[#D9D5C9] px-3 py-2 text-sm"
                  />
                </label>
                <label className="block sm:col-span-2">
                  <span className="mb-1 block text-xs text-[#5B615E]">Item Photo URL (optional)</span>
                  <input
                    type="text"
                    value={editing.image}
                    onChange={(e) => setEditing({ ...editing, image: e.target.value })}
                    placeholder="https://... or upload a photo"
                    className="w-full rounded-md border border-[#D9D5C9] px-3 py-2 text-sm"
                  />
                </label>
                <div className="flex flex-col justify-end">
                  <label className="inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-md border border-[#D9D5C9] bg-[#F6F5F1] px-3 py-2 text-xs font-semibold text-[#1A1E1D] hover:bg-[#ECEAE3]">
                    <Upload className="h-3.5 w-3.5" />
                    Upload Photo
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(e) => handleFileForItem(e.target.files?.[0])}
                    />
                  </label>
                </div>
              </div>

              {editing.image && isSafeImageUrl(editing.image) && (
                <img
                  src={editing.image}
                  alt="Preview"
                  referrerPolicy="no-referrer"
                  className="h-28 w-44 rounded-md object-cover border border-[#D9D5C9]"
                />
              )}

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setEditing(null)}
                  className="rounded-md border border-[#D9D5C9] px-4 py-2 text-sm font-medium cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="inline-flex items-center gap-1.5 rounded-md bg-[#143A32] px-5 py-2 text-sm font-semibold text-white cursor-pointer"
                >
                  <Check className="h-4 w-4" />
                  Save Item
                </button>
              </div>
            </form>
          )}

          <div className="overflow-x-auto rounded-xl border border-[#D9D5C9] bg-white">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-[#D9D5C9] bg-[#F6F5F1] text-left text-xs text-[#5B615E]">
                  <th className="px-4 py-2.5 font-medium">Item</th>
                  <th className="px-4 py-2.5 font-medium">Category</th>
                  <th className="px-4 py-2.5 font-medium">Station</th>
                  <th className="px-4 py-2.5 text-right font-medium">Price</th>
                  <th className="px-4 py-2.5 text-right font-medium">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#ECEAE3]">
                {filteredItems.map((item) => (
                  <tr key={item.id} className="hover:bg-[#F6F5F1]">
                    <td className="px-4 py-3">
                      <span className="font-semibold text-[#1A1E1D]">{item.name}</span>
                      {item.description && (
                        <span className="block text-xs text-[#5B615E] line-clamp-1">
                          {item.description}
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-xs text-[#5B615E]">{item.category}</td>
                    <td className="px-4 py-3 text-xs text-[#5B615E] capitalize">{item.station}</td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums font-semibold">
                      {formatNZD(item.price)}
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() =>
                          setEditing({
                            id: item.id,
                            name: item.name,
                            category: item.category,
                            price: item.price.toFixed(2),
                            description: item.description,
                            tag: item.tag || '',
                            dayOnly: item.dayOnly || '',
                            station: item.station,
                            image: item.image || '',
                          })
                        }
                        className="mr-3 inline-flex items-center gap-1 text-xs font-medium text-[#143A32] hover:underline cursor-pointer"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => deleteMenuItem(item.id)}
                        className="inline-flex items-center gap-1 text-xs text-[#5B615E] hover:text-red-700 cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Delete
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {subTab === 'photos' && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {(
              [
                ['hero', 'Hero Banner Photo', 'Displayed across the top banner on the Menu screen.'],
                ['pint', 'Default Tap Beer Photo', 'Used on featured draught beer cards.'],
                ['ribeye', 'Default Steak / Grill Photo', 'Used on steak main cards.'],
                ['burger', 'Default Burger Photo', 'Used on featured wagyu burger cards.'],
              ] as const
            ).map(([key, title, desc]) => (
              <div key={key} className="rounded-xl border border-[#D9D5C9] bg-white p-5 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-semibold text-[#1A1E1D] flex items-center gap-1.5">
                      <ImageIcon className="h-4 w-4 text-[#143A32]" />
                      {title}
                    </h3>
                    <p className="text-xs text-[#5B615E] mt-0.5">{desc}</p>
                  </div>
                </div>
                <div className="h-40 w-full overflow-hidden rounded-lg border border-[#D9D5C9] bg-[#ECEAE3]">
                  <img
                    src={photoDraft[key]}
                    alt={title}
                    referrerPolicy="no-referrer"
                    className="h-full w-full object-cover"
                  />
                </div>
                <input
                  type="text"
                  value={photoDraft[key]}
                  onChange={(e) => setPhotoDraft({ ...photoDraft, [key]: e.target.value })}
                  placeholder="Paste image URL or upload below"
                  className="w-full rounded-md border border-[#D9D5C9] px-3 py-2 text-xs"
                />
                <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-[#D9D5C9] bg-[#F6F5F1] px-3 py-2 text-xs font-semibold text-[#1A1E1D] hover:bg-[#ECEAE3]">
                  <Upload className="h-3.5 w-3.5" />
                  Upload New Photo
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => handleFileForInterface(key, e.target.files?.[0])}
                  />
                </label>
              </div>
            ))}
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={handleSavePhotos}
              className="inline-flex items-center gap-1.5 rounded-md bg-[#143A32] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#0E2B25] cursor-pointer"
            >
              <Check className="h-4 w-4" />
              Save Interface Photos
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
