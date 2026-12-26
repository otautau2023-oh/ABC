import { useMemo, useState } from 'react';
import { Check, Plus, Search, ChevronDown, ChevronUp } from 'lucide-react';
import {
  MENU_CATEGORIES,
  SAUCE_ADDONS,
  SIDE_ADDONS,
  formatNZD,
  getNzWeekday,
} from '../data/menu';
import { MenuCategory, MenuItem } from '../types/pub';
import { usePub } from '../context/PubContext';

interface MenuItemCardProps {
  item: MenuItem;
  todayNz: string;
  allowAllSpecials: boolean;
  defaultSeat: string;
  defaultPhotos: { hero: string; pint: string; ribeye: string; burger: string };
}

function MenuItemCard({ item, todayNz, allowAllSpecials, defaultSeat, defaultPhotos }: MenuItemCardProps) {
  const { addToCart, showToast } = usePub();
  const [expanded, setExpanded] = useState(
    item.category === 'Weekly Special' || item.category === 'Bar & Drinks'
  );
  const [selectedChoices, setSelectedChoices] = useState<number[]>(() =>
    item.choices.map((g) => (g.label === 'Serving' && g.options.some((o) => o.priceDelta === 0) ? g.options.findIndex((o) => o.priceDelta === 0) : 0))
  );
  const [mealType, setMealType] = useState<'normal' | 'alt'>('normal');
  const [selectedAddons, setSelectedAddons] = useState<Record<string, boolean>>({});
  const [allergyNote, setAllergyNote] = useState('');
  const [seat, setSeat] = useState(defaultSeat);
  const [justAdded, setJustAdded] = useState(false);

  const isLockedSpecial = Boolean(item.dayOnly && item.dayOnly !== todayNz && !allowAllSpecials);
  const hasDietaryToggle = Boolean(item.tag && /^(GF|Dairy)/.test(item.tag));
  const altLabel = item.tag?.startsWith('GF')
    ? `Gluten-free option${item.gfExtra ? ` +${formatNZD(item.gfExtra)}` : ''}`
    : 'Dairy-free option';

  const computedPrice = useMemo(() => {
    let p = item.price;
    item.choices.forEach((group, idx) => {
      const opt = group.options[selectedChoices[idx] ?? 0];
      if (opt) p += opt.priceDelta;
    });
    if (mealType === 'alt' && item.gfExtra) p += item.gfExtra;
    const addonsPool = [...SAUCE_ADDONS, ...SIDE_ADDONS];
    Object.entries(selectedAddons).forEach(([name, on]) => {
      if (!on) return;
      const found = addonsPool.find((a) => a.name === name);
      if (found) p += found.price;
    });
    return Math.max(0, Number(p.toFixed(2)));
  }, [item, selectedChoices, mealType, selectedAddons]);

  const handleAdd = () => {
    const choiceLabels: string[] = [];
    item.choices.forEach((group, idx) => {
      const opt = group.options[selectedChoices[idx] ?? 0];
      if (opt) {
        choiceLabels.push(
          opt.priceDelta !== 0
            ? `${opt.label} (${opt.priceDelta > 0 ? '+' : ''}${formatNZD(opt.priceDelta)})`
            : opt.label
        );
      }
    });
    if (hasDietaryToggle && mealType === 'alt') {
      choiceLabels.push(altLabel);
    }
    Object.entries(selectedAddons).forEach(([name, on]) => {
      if (on) choiceLabels.push(`+ ${name}`);
    });

    addToCart({
      lineId: `line-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      menuItemId: item.id,
      name: item.name,
      category: item.category,
      station: item.station,
      unitPrice: computedPrice,
      qty: 1,
      seat,
      choices: choiceLabels,
      allergyNote: allergyNote.trim() || undefined,
    });

    setJustAdded(true);
    showToast(`Added ${item.name} (${seat})`);
    window.setTimeout(() => setJustAdded(false), 900);
  };

  const toggleAddon = (name: string) => {
    setSelectedAddons((prev) => ({ ...prev, [name]: !prev[name] }));
  };

  const hasOptions =
    item.choices.length > 0 || hasDietaryToggle || Boolean(item.supportsAddons);

  const imgSrc =
    item.image ||
    (item.name === 'Ribeye Steak' || item.name === 'Wagyu Ribeye Steak' || item.name === 'Classic Steak'
      ? defaultPhotos.ribeye
      : item.name === 'Kiwi Burger' || item.name === 'Farmers Burger' || item.name === 'WOW Burger'
        ? defaultPhotos.burger
        : item.category === 'Bar & Drinks' && (item.id === 'drink-speights-gold' || item.id === 'drink-tdb-hazy')
          ? defaultPhotos.pint
          : undefined);

  return (
    <article className="flex flex-col bg-white border border-[#D9D5C9] rounded-lg overflow-hidden transition-shadow hover:shadow-sm">
      {imgSrc && (
        <div className="relative h-40 w-full overflow-hidden bg-[#ECEAE3]">
          <img
            src={imgSrc}
            alt={item.name}
            referrerPolicy="no-referrer"
            className="h-full w-full object-cover"
          />
        </div>
      )}

      <div className="flex flex-1 flex-col p-4">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 className="text-[15px] font-semibold leading-snug text-[#1A1E1D]">
              {item.name}
            </h3>
            <p className="mt-1 text-xs text-[#5B615E] flex items-center gap-1.5 flex-wrap">
              <span>{item.station === 'bar' ? 'Bar printer' : item.station === 'pizza' ? 'Pizza printer' : 'Kitchen printer'}</span>
              {item.tag && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="text-[#143A32] font-medium">{item.tag}</span>
                </>
              )}
              {item.dayOnly && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>{item.dayOnly}s only</span>
                </>
              )}
            </p>
          </div>
          <span className="font-mono text-[15px] font-semibold tabular-nums text-[#1A1E1D] whitespace-nowrap shrink-0">
            {formatNZD(computedPrice)}
          </span>
        </div>

        {item.description && (
          <p className="mt-2 text-sm text-[#5B615E] leading-relaxed">{item.description}</p>
        )}

        <div className="mt-auto pt-3">
          {hasOptions && (
            <button
              type="button"
              onClick={() => setExpanded((v) => !v)}
              className="mb-2.5 flex w-full items-center justify-between text-xs font-medium text-[#143A32] hover:text-[#0E2B25] cursor-pointer"
            >
              <span>{expanded ? 'Hide options & modifiers' : 'Choose options & modifiers'}</span>
              {expanded ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
            </button>
          )}

          {expanded && (
            <div className="mb-3 space-y-2.5 border-t border-[#ECEAE3] pt-3">
              {item.choices.map((group, gIdx) => (
                <label key={gIdx} className="block">
                  <span className="mb-1 block text-xs font-medium text-[#5B615E]">
                    {group.label}
                  </span>
                  <select
                    value={selectedChoices[gIdx] ?? 0}
                    onChange={(e) => {
                      const next = [...selectedChoices];
                      next[gIdx] = Number(e.target.value);
                      setSelectedChoices(next);
                    }}
                    className="w-full rounded-md border border-[#D9D5C9] bg-[#F6F5F1] px-2.5 py-2 text-sm text-[#1A1E1D] focus:border-[#143A32] focus:outline-none"
                  >
                    {group.options.map((opt, oIdx) => (
                      <option key={oIdx} value={oIdx}>
                        {opt.label}
                        {opt.priceDelta !== 0
                          ? ` (${opt.priceDelta > 0 ? '+' : ''}${formatNZD(opt.priceDelta)})`
                          : ''}
                      </option>
                    ))}
                  </select>
                </label>
              ))}

              {hasDietaryToggle && (
                <label className="block">
                  <span className="mb-1 block text-xs font-medium text-[#5B615E]">Dietary option</span>
                  <select
                    value={mealType}
                    onChange={(e) => setMealType(e.target.value as 'normal' | 'alt')}
                    className="w-full rounded-md border border-[#D9D5C9] bg-[#F6F5F1] px-2.5 py-2 text-sm text-[#1A1E1D] focus:border-[#143A32] focus:outline-none"
                  >
                    <option value="normal">Standard preparation</option>
                    <option value="alt">{altLabel}</option>
                  </select>
                </label>
              )}

              {item.supportsAddons && (
                <div className="space-y-2 pt-1">
                  <div>
                    <p className="mb-1 text-xs font-medium text-[#5B615E]">Add sauces</p>
                    <div className="grid grid-cols-1 gap-1">
                      {SAUCE_ADDONS.map((sauce) => (
                        <label
                          key={sauce.name}
                          className="flex cursor-pointer items-center justify-between text-xs text-[#1A1E1D]"
                        >
                          <span className="flex items-center gap-2">
                            <input
                              type="checkbox"
                              checked={Boolean(selectedAddons[sauce.name])}
                              onChange={() => toggleAddon(sauce.name)}
                              className="accent-[#143A32]"
                            />
                            {sauce.name}
                          </span>
                          <span className="font-mono tabular-nums text-[#5B615E]">
                            +{formatNZD(sauce.price)}
                          </span>
                        </label>
                      ))}
                    </div>
                  </div>

                  {item.supportsAddons === 'mains' && (
                    <div>
                      <p className="mb-1 text-xs font-medium text-[#5B615E]">Add sides</p>
                      <div className="grid grid-cols-1 gap-1">
                        {SIDE_ADDONS.map((side) => (
                          <label
                            key={side.name}
                            className="flex cursor-pointer items-center justify-between text-xs text-[#1A1E1D]"
                          >
                            <span className="flex items-center gap-2">
                              <input
                                type="checkbox"
                                checked={Boolean(selectedAddons[side.name])}
                                onChange={() => toggleAddon(side.name)}
                                className="accent-[#143A32]"
                              />
                              {side.name}
                            </span>
                            <span className="font-mono tabular-nums text-[#5B615E]">
                              +{formatNZD(side.price)}
                            </span>
                          </label>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}

              <input
                type="text"
                value={allergyNote}
                onChange={(e) => setAllergyNote(e.target.value)}
                placeholder="Remove item / allergy note"
                className="w-full rounded-md border border-[#D9D5C9] bg-white px-2.5 py-2 text-xs text-[#1A1E1D] placeholder:text-[#5B615E]/70 focus:border-[#143A32] focus:outline-none"
              />
            </div>
          )}

          <div className="flex items-center gap-2">
            <select
              aria-label="Seat assignment"
              value={seat}
              onChange={(e) => setSeat(e.target.value)}
              className="rounded-md border border-[#D9D5C9] bg-[#F6F5F1] px-2 py-2.5 text-xs font-medium text-[#1A1E1D] focus:border-[#143A32] focus:outline-none"
            >
              <option value="Shared">Shared</option>
              {[1, 2, 3, 4, 5, 6, 7, 8].map((n) => (
                <option key={n} value={`Seat ${n}`}>
                  Seat {n}
                </option>
              ))}
            </select>

            <button
              type="button"
              disabled={isLockedSpecial}
              onClick={handleAdd}
              className={`flex flex-1 items-center justify-center gap-1.5 rounded-md px-4 py-2.5 text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:cursor-not-allowed disabled:opacity-50 ${
                justAdded
                  ? 'bg-[#1F5E48] text-white'
                  : 'bg-[#143A32] text-white hover:bg-[#0E2B25]'
              }`}
            >
              {justAdded ? (
                <>
                  <Check className="h-4 w-4" />
                  Added
                </>
              ) : isLockedSpecial ? (
                `${item.dayOnly}s only`
              ) : (
                <>
                  <Plus className="h-4 w-4" />
                  Add to Order
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </article>
  );
}

export function MenuView({ onOpenCart }: { onOpenCart: () => void }) {
  const { cartCount, cartTotal, menuItems, interfacePhotos } = usePub();
  const [selectedCategory, setSelectedCategory] = useState<MenuCategory>('Bar & Drinks');
  const [search, setSearch] = useState('');
  const [allowAllSpecials, setAllowAllSpecials] = useState(false);
  const [defaultSeat, setDefaultSeat] = useState('Seat 1');
  const todayNz = useMemo(() => getNzWeekday(), []);

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return menuItems.filter((item) => {
      if (q) {
        return (
          item.name.toLowerCase().includes(q) ||
          item.description.toLowerCase().includes(q) ||
          item.category.toLowerCase().includes(q) ||
          (item.tag || '').toLowerCase().includes(q)
        );
      }
      return item.category === selectedCategory;
    });
  }, [menuItems, selectedCategory, search]);

  return (
    <div className="space-y-6">
      {/* Storefront Hero */}
      <section className="relative overflow-hidden rounded-xl border border-[#D9D5C9] bg-[#143A32] text-white">
        <div className="grid lg:grid-cols-12 items-stretch">
          <div className="lg:col-span-6 p-6 md:p-10 flex flex-col justify-between gap-6">
            <div>
              <p className="text-xs font-medium tracking-wide text-[#E5C287]">
                Otautau, Southland · Kitchen 11am to 9pm · 03 225 8166
              </p>
              <h1 className="mt-2 font-display text-4xl md:text-5xl font-bold leading-[1.05] text-white [text-wrap:balance]">
                Cold taps, local grill, and table service made effortless.
              </h1>
              <p className="mt-3 text-sm md:text-base text-white/85 max-w-xl leading-relaxed">
                Order drinks straight to the bar printer and meals to the kitchen pass.
                Assign every item by table and seat, hold tabs for the evening, and settle
                with EFTPOS NZ, cash, or GST-exempt gift vouchers.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => {
                  setSearch('');
                  setSelectedCategory('Bar & Drinks');
                }}
                className="rounded-md bg-[#B87A2A] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#9C6520] transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                Order Drinks
              </button>
              <button
                type="button"
                onClick={() => {
                  setSearch('');
                  setSelectedCategory('Mains');
                }}
                className="rounded-md border border-white/30 bg-white/10 px-5 py-2.5 text-sm font-medium text-white hover:bg-white/20 transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                Browse Grill Menu
              </button>
              {cartCount > 0 && (
                <button
                  type="button"
                  onClick={onOpenCart}
                  className="rounded-md bg-white px-4 py-2.5 text-sm font-semibold text-[#143A32] hover:bg-[#F6F5F1] transition-colors cursor-pointer whitespace-nowrap shrink-0 tabular-nums"
                >
                  View Order ({cartCount}) · {formatNZD(cartTotal)}
                </button>
              )}
            </div>
          </div>
          <div className="lg:col-span-6 relative min-h-[240px] lg:min-h-[320px]">
            <img
              src={interfacePhotos.hero}
              alt="Otautau Hotel bar counter and warm dining room"
              referrerPolicy="no-referrer"
              className="h-full w-full object-cover"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-black/50 via-transparent to-transparent lg:bg-gradient-to-r lg:from-[#143A32]/70 lg:via-transparent lg:to-transparent" />
          </div>
        </div>
      </section>

      {/* Allergen Notice Banner (from attached Otautau Hotel menu) */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-lg border border-[#D9D5C9] bg-[#ECEAE3] px-4 py-3 text-sm text-[#1A1E1D]">
        <p>
          <span className="font-semibold">Allergen notice:</span> By default, treat every item as containing all allergens. Tell us what you need removed—we can&apos;t guarantee any meal is allergen-free.
        </p>
        <span className="text-xs text-[#5B615E] whitespace-nowrap shrink-0">
          Today (NZ): {todayNz} · Prices include 15% GST
        </span>
      </div>

      {/* Category & Filter Toolbar */}
      <div className="flex flex-col gap-3">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-md">
            <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-[#5B615E]" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search steaks, burgers, pizzas, Speight's, GF..."
              className="w-full rounded-md border border-[#D9D5C9] bg-white pl-9 pr-3 py-2 text-sm text-[#1A1E1D] placeholder:text-[#5B615E]/70 focus:border-[#143A32] focus:outline-none"
            />
          </div>

          <div className="flex flex-wrap items-center gap-3 text-xs text-[#5B615E]">
            <label className="flex items-center gap-2">
              <span>Quick seat:</span>
              <select
                value={defaultSeat}
                onChange={(e) => setDefaultSeat(e.target.value)}
                className="rounded-md border border-[#D9D5C9] bg-white px-2.5 py-1.5 text-xs font-medium text-[#1A1E1D]"
              >
                <option value="Shared">Shared</option>
                {[1, 2, 3, 4, 5, 6, 7, 8].map((n) => (
                  <option key={n} value={`Seat ${n}`}>
                    Seat {n}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex cursor-pointer items-center gap-1.5">
              <input
                type="checkbox"
                checked={allowAllSpecials}
                onChange={(e) => setAllowAllSpecials(e.target.checked)}
                className="accent-[#143A32]"
              />
              <span>Unlock all weekly specials</span>
            </label>
          </div>
        </div>

        {/* Category Segmented Bar */}
        {!search && (
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1 border-b border-[#D9D5C9]">
            {MENU_CATEGORIES.map((cat) => {
              const active = selectedCategory === cat;
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setSelectedCategory(cat)}
                  className={`px-3.5 py-2 text-sm font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    active
                      ? 'border-[#143A32] text-[#143A32]'
                      : 'border-transparent text-[#5B615E] hover:text-[#1A1E1D]'
                  }`}
                >
                  {cat}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Menu Grid */}
      <section>
        <div className="mb-4 flex items-baseline justify-between gap-4">
          <h2 className="font-display text-3xl font-bold text-[#1A1E1D]">
            {search ? `Search results for "${search}"` : selectedCategory}
          </h2>
          <span className="text-xs text-[#5B615E] tabular-nums">
            {filteredItems.length} item{filteredItems.length === 1 ? '' : 's'}
          </span>
        </div>

        {filteredItems.length === 0 ? (
          <div className="rounded-lg border border-[#D9D5C9] bg-white p-10 text-center">
            <p className="text-sm text-[#5B615E]">No menu items matched your search.</p>
            <button
              type="button"
              onClick={() => setSearch('')}
              className="mt-3 rounded-md bg-[#143A32] px-4 py-2 text-sm font-medium text-white cursor-pointer"
            >
              Clear Search
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
            {filteredItems.map((item) => (
              <MenuItemCard
                key={`${item.id}-${defaultSeat}`}
                item={item}
                todayNz={todayNz}
                allowAllSpecials={allowAllSpecials}
                defaultSeat={defaultSeat}
                defaultPhotos={interfacePhotos}
              />
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
