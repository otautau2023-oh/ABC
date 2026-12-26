import { MenuCategory, MenuItem, PrinterConfig, PubTable, StaffMember } from '../types/pub';

export const PUB_IMAGES = {
  hero: '/src/assets/images/otautau_pub_hero_1798268554758.jpg',
  ribeye: '/src/assets/images/grill_ribeye_dish_1798268555085.jpg',
  pint: '/src/assets/images/craft_pint_tap_1798268552906.jpg',
  burger: '/src/assets/images/wagyu_pub_burger_1798268554736.jpg',
};

// ---------- NZ Time & GST Helpers ----------
export function formatNZD(value: number): string {
  const num = Number.isFinite(value) ? value : 0;
  return `$${num.toFixed(2)}`;
}

// NZ GST rate = 15%. For GST-inclusive price: GST = total * 3 / 23.
export function gstFromInclusive(inclusive: number): number {
  const val = Number.isFinite(inclusive) ? inclusive : 0;
  return Number(((val * 3) / 23).toFixed(2));
}

export function exclFromInclusive(inclusive: number): number {
  const val = Number.isFinite(inclusive) ? inclusive : 0;
  return Number((val - gstFromInclusive(val)).toFixed(2));
}

export function getNzWeekday(date: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-NZ', {
    weekday: 'long',
    timeZone: 'Pacific/Auckland',
  }).format(date);
}

export function getNzBusinessDate(date: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-NZ', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    timeZone: 'Pacific/Auckland',
  }).formatToParts(date);
  const y = parts.find((p) => p.type === 'year')?.value ?? '2026';
  const m = parts.find((p) => p.type === 'month')?.value ?? '01';
  const d = parts.find((p) => p.type === 'day')?.value ?? '01';
  return `${y}-${m}-${d}`;
}

export function getNzTimeString(date: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-NZ', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: true,
    timeZone: 'Pacific/Auckland',
  }).format(date);
}

export function getNzDateTimeString(date: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-NZ', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
    timeZone: 'Pacific/Auckland',
  }).format(date);
}

// ---------- Parser preserving exact attached Otautau Hotel HTML menu ----------
function parseChoiceGroups(raw: string) {
  if (!raw.trim()) return [];
  return raw
    .split(';')
    .filter(Boolean)
    .map((groupStr, idx) => ({
      label: idx === 0 ? 'Option' : `Choice ${idx + 1}`,
      options: groupStr.split(',').map((opt) => {
        const [labelPart, pricePart] = opt.split('=');
        return {
          label: labelPart.trim(),
          priceDelta: Number(pricePart) || 0,
        };
      }),
    }));
}

function makeSlug(cat: string, name: string): string {
  return `${cat}-${name}`
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 64);
}

function parseRawSection(
  category: MenuCategory,
  rawLines: string[],
  station: 'bar' | 'kitchen' | 'pizza',
  extra?: { supportsAddons?: 'mains' | 'sauces_only'; gfExtra?: number }
): MenuItem[] {
  return rawLines.map((line) => {
    const [name = '', priceStr = '0', desc = '', choicesRaw = '', tag = '', dayOnly = ''] =
      line.split('|');
    const cleanName = name.trim();
    return {
      id: makeSlug(category, cleanName),
      name: cleanName,
      category,
      price: Number(priceStr) || 0,
      description: desc.trim(),
      choices: parseChoiceGroups(choicesRaw),
      tag: tag.trim() || undefined,
      dayOnly: dayOnly.trim() || undefined,
      station,
      supportsAddons:
        category === 'Mains' || dayOnly.trim() === 'Thursday'
          ? dayOnly.trim() === 'Thursday'
            ? 'sauces_only'
            : 'mains'
          : extra?.supportsAddons,
      gfExtra: category === 'Pizzas' && tag.includes('GF') ? 2 : extra?.gfExtra,
      image:
        cleanName === 'Ribeye Steak' || cleanName === 'Wagyu Ribeye Steak' || cleanName === 'Classic Steak'
          ? PUB_IMAGES.ribeye
          : cleanName === 'Kiwi Burger' || cleanName === 'Farmers Burger' || cleanName === 'WOW Burger'
            ? PUB_IMAGES.burger
            : undefined,
    };
  });
}

// Sides & Sauces raw list (also used as checkbox add-ons on Mains & Thursday Steak Night)
export const SIDES_AND_SAUCES_RAW = [
  'Mushroom Sauce|5',
  'Gravy|5',
  'Garlic Butter|4',
  'Creamy Garlic Sauce|5',
  'Peppercorn Sauce|5',
  'Red Wine Jus|5',
  'Creamy Garlic Prawns|9',
  'Mash Potato|5',
  'Coleslaw|5',
  'Salad|5',
  'Grilled Mushrooms|5',
  'Onion Rings|5',
  '1 Fried Egg|2.5',
  'Fried Onions|5',
  'Crumbed blue cod 1 piece|12',
  'Battered blue cod 1 piece|12',
  'One Scoop of fries|5',
  'Steamed Vegetables|5',
];

export const SAUCE_ADDONS = SIDES_AND_SAUCES_RAW.slice(0, 7).map((r) => {
  const [name, p] = r.split('|');
  return { name, price: Number(p) };
});

export const SIDE_ADDONS = SIDES_AND_SAUCES_RAW.slice(7).map((r) => {
  const [name, p] = r.split('|');
  return { name, price: Number(p) };
});

const BURGERS_RAW = [
  'Farmers Burger|26|Wagyu patty, cheese, caramelised onion, aioli & BBQ',
  'Kiwi Burger|28|Wagyu, egg, bacon, cheese, onion, aioli & BBQ',
  'Double Trouble Burger|32|Double wagyu, bacon, aioli & BBQ',
  'WOW Burger|35|Double wagyu, egg, mushroom, cheese, onion, onion rings, BBQ & aioli',
  'Hawaiian Crush Burger|29|Bacon, pineapple, cheese, aioli & BBQ|Fried chicken,Wagyu beef',
  'Buttermilk Chicken Burger|29|Bacon, brie, cranberry & aioli',
  'Cajun Chicken Burger|29|Cheese, bacon, jalapeños, coleslaw & sriracha aioli',
  'Wet Chicken Burger|29|Fried chicken, cheese, aioli & coleslaw',
  'Pulled Pork / Lamb Burger|30|Cheese, onion, aioli & BBQ|Pork,Lamb',
  'Cod Burger|30|Battered blue cod, cheese, coleslaw & tartare',
  'Famous Chicken Sandwich|28|Crumbed chicken, bacon, lettuce & aioli, chips',
  'Pulled Lamb / Pork Sandwich|29|Cheese, onion & greens, chips|Lamb,Pork',
  'Onion Rings & Gravy (add-on)|6|',
];

const PIZZAS_RAW = [
  'BBQ Chicken & Bacon|25|||',
  'Apricot Chicken|26||||GF option',
  'Cajun Chicken|26.5|||',
  'CCB (Chicken, Cranberry, Brie)|26||||GF option',
  'Chicken Cruiser|28|||',
  'Chicken Bites|30||BBQ,Buffalo|',
  'Hawaiian|24|||',
  'Crazy for Bacon|24||||GF option',
  'Pepperoni|24||||GF option',
  'Meat Feast|26.5|||',
  'Pulled Lamb|28|||',
  'Pulled Pork|28|||',
  'Seafood|30|||',
  'Cheesy Garlic|18||||Vegetarian option',
  'Veggie O Veggie|24||||Vegetarian option',
  'Margarita|22.5||||Vegetarian option',
  'Half and Half|33|Write your two pizzas in the allergy / notes box||',
];

const burgerSpecialNames: string[] = [];
BURGERS_RAW.forEach((line) => {
  const name = line.split('|')[0];
  if (!/Burger/.test(name)) return;
  if (/^Hawaiian/.test(name)) {
    burgerSpecialNames.push(`${name} - fried chicken`, `${name} - wagyu beef`);
  } else if (/^Pulled/.test(name)) {
    burgerSpecialNames.push('Pulled Pork Burger', 'Pulled Lamb Burger');
  } else {
    burgerSpecialNames.push(name);
  }
});

const pizzaSpecialNames: string[] = [];
PIZZAS_RAW.forEach((line) => {
  const parts = line.split('|');
  const rawName = parts[0];
  const tag = parts[4] || '';
  if (rawName === 'Half and Half') return;
  const clean = rawName.replace(/ \(.*\)/, '');
  pizzaSpecialNames.push(clean);
  if (/GF/.test(tag)) pizzaSpecialNames.push(`${clean} - gluten-free=2`);
});

const DRINKS_MENU: MenuItem[] = [
  {
    id: 'drink-speights-gold',
    name: "Speight's Gold Medal Ale",
    category: 'Bar & Drinks',
    price: 9.5,
    description: 'Classic South Island draught poured fresh from the brass tap.',
    choices: [{ label: 'Serving', options: [{ label: 'Glass (250ml)', priceDelta: -2.5 }, { label: 'Handle (400ml)', priceDelta: 0 }, { label: 'Pint (500ml)', priceDelta: 1.5 }, { label: 'Jug (1L)', priceDelta: 9.5 }] }],
    station: 'bar',
    image: PUB_IMAGES.pint,
  },
  {
    id: 'drink-tdb-hazy',
    name: 'Southern Hazy IPA (On Tap)',
    category: 'Bar & Drinks',
    price: 11.5,
    description: 'Hop-forward NZ craft hazy IPA served cold.',
    choices: [{ label: 'Serving', options: [{ label: 'Handle (400ml)', priceDelta: 0 }, { label: 'Pint (500ml)', priceDelta: 2 }, { label: 'Jug (1L)', priceDelta: 12.5 }] }],
    station: 'bar',
    image: PUB_IMAGES.pint,
  },
  {
    id: 'drink-macs-cider',
    name: "Mac's Cloudy Apple Cider (Tap)",
    category: 'Bar & Drinks',
    price: 10.5,
    description: 'Crisp Nelson apples, lightly sparkling draught cider.',
    choices: [{ label: 'Serving', options: [{ label: 'Handle (400ml)', priceDelta: 0 }, { label: 'Pint (500ml)', priceDelta: 1.5 }] }],
    tag: 'GF option',
    station: 'bar',
  },
  {
    id: 'drink-lion-red',
    name: 'Lion Red / DB Draught',
    category: 'Bar & Drinks',
    price: 9.0,
    description: 'Traditional New Zealand draught tap beer.',
    choices: [{ label: 'Beer', options: [{ label: 'Lion Red', priceDelta: 0 }, { label: 'DB Draught', priceDelta: 0 }] }, { label: 'Serving', options: [{ label: 'Handle', priceDelta: 0 }, { label: 'Pint', priceDelta: 1.5 }, { label: 'Jug', priceDelta: 9 }] }],
    station: 'bar',
  },
  {
    id: 'drink-steiny-bottle',
    name: 'Steinlager Classic / Pure',
    category: 'Bar & Drinks',
    price: 9.0,
    description: '330ml chilled bottle.',
    choices: [{ label: 'Variety', options: [{ label: 'Classic', priceDelta: 0 }, { label: 'Pure', priceDelta: 0.5 }, { label: 'Zero 0%', priceDelta: -1 }] }],
    station: 'bar',
  },
  {
    id: 'drink-rtd-can',
    name: 'RTD Can (Codys / Woodstock / Pals)',
    category: 'Bar & Drinks',
    price: 11.0,
    description: 'Chilled straight from the pub fridge.',
    choices: [{ label: 'Selection', options: [{ label: "Cody's Bourbon & Cola", priceDelta: 0 }, { label: 'Woodstock Bourbon & Cola', priceDelta: 0 }, { label: 'Pals Gin Peach/Lemon', priceDelta: 0.5 }, { label: 'Canadian Club & Dry', priceDelta: 0.5 }] }],
    station: 'bar',
  },
  {
    id: 'drink-central-pinot',
    name: 'Central Otago Pinot Noir',
    category: 'Bar & Drinks',
    price: 13.0,
    description: 'Velvety dark cherry & subtle oak.',
    choices: [{ label: 'Pour', options: [{ label: 'Glass (150ml)', priceDelta: 0 }, { label: 'Large Glass (250ml)', priceDelta: 4 }, { label: 'Bottle (750ml)', priceDelta: 39 }] }],
    tag: 'GF option',
    station: 'bar',
  },
  {
    id: 'drink-marlborough-sav',
    name: 'Marlborough Sauvignon Blanc',
    category: 'Bar & Drinks',
    price: 12.0,
    description: 'Passionfruit, citrus, crisp South Island finish.',
    choices: [{ label: 'Pour', options: [{ label: 'Glass (150ml)', priceDelta: 0 }, { label: 'Large Glass (250ml)', priceDelta: 3.5 }, { label: 'Bottle (750ml)', priceDelta: 34 }] }],
    tag: 'GF option',
    station: 'bar',
  },
  {
    id: 'drink-house-spirits',
    name: 'House Spirit & Mixer',
    category: 'Bar & Drinks',
    price: 11.5,
    description: 'Single 30ml nip with choice of mixer.',
    choices: [
      { label: 'Spirit', options: [{ label: 'Vodka', priceDelta: 0 }, { label: 'Gin', priceDelta: 0 }, { label: 'Bourbon', priceDelta: 0 }, { label: 'Spiced Rum', priceDelta: 0 }, { label: 'Scotch', priceDelta: 0 }, { label: 'Double Shot', priceDelta: 6 }] },
      { label: 'Mixer', options: [{ label: 'Soda & Lime', priceDelta: 0 }, { label: 'Coke', priceDelta: 0 }, { label: 'Coke Zero', priceDelta: 0 }, { label: 'Tonic', priceDelta: 0 }, { label: 'Ginger Ale', priceDelta: 0 }, { label: 'Lemonade', priceDelta: 0 }] },
    ],
    station: 'bar',
  },
  {
    id: 'drink-soft-drinks',
    name: 'Soft Drink / L&P / Ginger Beer',
    category: 'Bar & Drinks',
    price: 5.5,
    description: 'Served cold over ice with lemon slice.',
    choices: [{ label: 'Drink', options: [{ label: 'L&P', priceDelta: 0 }, { label: 'Coke', priceDelta: 0 }, { label: 'Coke Zero', priceDelta: 0 }, { label: 'Sprite', priceDelta: 0 }, { label: 'Bundaberg Ginger Beer', priceDelta: 1 }, { label: 'Orange Juice', priceDelta: 0.5 }, { label: 'LLB (Lemon Lime Bitters)', priceDelta: 1 }] }],
    station: 'bar',
  },
  {
    id: 'drink-coffee',
    name: 'Barista Coffee / Hot Chocolate',
    category: 'Bar & Drinks',
    price: 6.0,
    description: 'Freshly brewed espresso.',
    choices: [
      { label: 'Style', options: [{ label: 'Flat White', priceDelta: 0 }, { label: 'Long Black', priceDelta: 0 }, { label: 'Latte', priceDelta: 0 }, { label: 'Cappuccino', priceDelta: 0 }, { label: 'Hot Chocolate', priceDelta: 0 }] },
      { label: 'Milk', options: [{ label: 'Full Cream', priceDelta: 0 }, { label: 'Trim', priceDelta: 0 }, { label: 'Oat Milk', priceDelta: 1 }, { label: 'Soy Milk', priceDelta: 1 }] },
    ],
    station: 'bar',
  },
];

export const MENU_CATEGORIES: MenuCategory[] = [
  'Weekly Special',
  'Bar & Drinks',
  'Starters',
  'Burgers',
  'Mains',
  'Pizzas',
  'Pasta & Salads',
  'Platters',
  'Kids',
  'Desserts',
  'Sides & Sauces',
];

export const ALL_MENU_ITEMS: MenuItem[] = [
  ...parseRawSection(
    'Weekly Special',
    [
      `Monday: Burger + Chips|25|Choose any burger|${burgerSpecialNames.join(',')}||Monday`,
      `Tuesday: 2 Pizzas|40|Choose any two pizzas|${pizzaSpecialNames.join(',')};${pizzaSpecialNames.join(',')};No garlic bread,Add garlic bread=5||Tuesday`,
      'Wednesday: Full Rack Pork Ribs|35|Full rack with chips & slaw|||Wednesday',
      'Thursday: Steak Night|33|Ribeye steak with chips & slaw|Rare,Medium rare,Medium,Medium well,Well done||Thursday',
    ],
    'kitchen'
  ),
  ...DRINKS_MENU,
  ...parseRawSection(
    'Starters',
    [
      'Garlic Bread|10|Toasted with garlic butter|No extra,Bacon & cheese=5,Cherry tomato & feta=5',
      'Chunky Fries, Wedges or Kumara Fries|12|OH seasoning, aioli & sweet chilli|Chunky fries,Wedges,Kumara fries',
      'Loaded Fries / Wedges|23|Mozzarella and sour cream|Fries,Wedges;Lamb,Pork,Bacon;Sweet chilli,BBQ sauce',
      'Garlic Prawns|23|Malibu & sweet chilli sauce with salad||GF option',
      'Calamari|23|Crumbed squid, salad & maple chilli',
      'Seared Scallops|23|Homemade sauce with salad||GF option',
      'Prawn Cocktail|22|Garlic butter prawns, greens & seafood dressing||GF option',
      'Seafood Chowder|22|Prawns, mussels, calamari, blue cod, salmon & garlic ciabatta',
      'Chicken Skewers|23|Salad & sriracha aioli',
      'Chicken Wings|26|With salad|Spicy buffalo,Sticky BBQ,Honey chilli',
      'Crispy Chicken Bites|23|Sriracha aioli & sweet chilli',
      'Sliders|26|Buttermilk chicken, coleslaw, aioli & chunky fries',
      'Beef Nachos|26|Salsa, onion, capsicum, sour cream & sweet chilli|No extra,Avocado purée=5|GF option',
      'Crumbed Brie Cheese|23|Salad & plum sauce||Vegetarian option',
    ],
    'kitchen'
  ),
  ...parseRawSection('Burgers', BURGERS_RAW, 'kitchen'),
  ...parseRawSection(
    'Mains',
    [
      'Classic Steak|38|250g sirloin, eggs & chunky fries|Rare,Medium rare,Medium,Medium well,Well done',
      'Ribeye Steak|43|250g|Mash & vegetables,Wedges & greens;Rare,Medium rare,Medium,Medium well,Well done',
      'Wagyu Ribeye Steak|55|250g|Mash & vegetables,Wedges & greens;Rare,Medium rare,Medium,Medium well,Well done|GF option',
      'Slow Cooked Pork Belly|42|Spiced kumara, apple sauce, gravy & coleslaw||GF option',
      'Baby Back Pork Ribs|38|Bourbon sauce, fries & coleslaw|Half rack,Full rack=11',
      'Lamb Shank|48|Mash, vegetables & red wine jus|One shank,Extra shank=25|GF option',
      'Lamb Rack|48|Mash, vegetables & red wine jus',
      'Grilled Salmon|45|Vegetables, spiced kumara & lemon cream|No extra,Extra salmon=15|GF option',
      'Blue Cod|36|Fries, greens & tartare|Small,Large=4;Battered,Crumbed',
      'CCF Parcel|35|Chicken, cream cheese & cranberry in filo, wedges & greens',
      'Stuffed Chicken|38|Mozzarella, spinach & sun-dried tomato, mash & vegetables',
      'Classic Chicken Schnitzel|35|Handcut wedges & greens',
      'Chicken Parmigiana|38|Napoli sauce, coleslaw & wedges|Bacon,Pepperoni;No pineapple,Pineapple=2',
    ],
    'kitchen'
  ),
  ...parseRawSection('Pizzas', PIZZAS_RAW, 'pizza'),
  ...parseRawSection(
    'Pasta & Salads',
    [
      'Alfredo Pasta|20|Onion, tomato, olives & parmesan|No extra,Salmon=15;No ciabatta,Garlic ciabatta=5|Vegetarian option',
      'Basil Pesto Pasta|30|Chicken, onion, capsicum & parmesan|No ciabatta,Garlic ciabatta=5',
      'Carbonara|30|Chicken, bacon, parmesan & egg yolk|No ciabatta,Garlic ciabatta=5',
      'Seafood Bolognese|32|Mussels, calamari, shrimp, scallops & prawns|No ciabatta,Garlic ciabatta=5',
      'Creamy Steak Pasta|33|Onion, mushrooms & parmesan|No ciabatta,Garlic ciabatta=5',
      'Cajun Chicken Pasta|30|Onion, roasted peppers & parmesan|No ciabatta,Garlic ciabatta=5',
      'Caesar Salad|31|Bacon, parmesan, croutons & poached egg|Grilled chicken,Crumbed chicken,Chicken bites',
      'Prawn & Halloumi Salad|31|Fresh greens & homemade dressing',
      'Chicken Schnitzel Salad|33|Feta & homemade dressing',
      'Lamb Chop Salad|35|Herbed lamb chops & greens||GF option',
      'Thai Beef Noodle Salad|33|Sirloin, nuts & crispy noodles||Dairy-free option',
      'Salmon Salad|35|Nori, nuts & sweet ginger glaze||GF option',
    ],
    'kitchen'
  ),
  ...parseRawSection(
    'Platters',
    [
      'Seafood Platter|90|Fish, prawns, calamari, scallops, mussels, chowder & chips',
      'Meaty Platter|95|Pork ribs, lamb rack, sirloin, wings & fries',
      "Butcher's Block|130|Meat and seafood feast with sides and sauces",
    ],
    'kitchen'
  ),
  ...parseRawSection(
    'Kids',
    [
      'Kids Nuggets|12|Fries & tomato sauce',
      'Kids Pasta|18|Chicken, bacon & parmesan',
      'Hey Champ Burger|15|Chips included|Chicken,Beef,Cod',
      'Kids Ice Cream Sundae|7||Chocolate,Caramel,Strawberry',
      'Kids Cod Bites|12|Fries & tomato sauce',
      'Mini Schnitzel|20|Coleslaw, tomato & fries',
    ],
    'kitchen'
  ),
  ...parseRawSection(
    'Desserts',
    [
      'Tiramisu|12|Coffee sponge & mascarpone',
      'Loaded Donut|14|Caramel mascarpone & ice cream',
      'Battered Banana|15|Ice cream & cream|Chocolate,Biscoff,Caramel',
      'Chocolate Brownie|14|Fudge sauce, ice cream & cream',
      'Sticky Date Pudding|14|Butterscotch, ice cream & cream',
      'Cheesecake of the Day|14|With vanilla ice cream',
      'Ice Cream Sundae|14||Biscoff,Strawberry,Chocolate,Caramel',
    ],
    'kitchen'
  ),
  ...parseRawSection('Sides & Sauces', SIDES_AND_SAUCES_RAW, 'kitchen'),
];

export const DEFAULT_TABLES: PubTable[] = [
  { id: 'tbl-1', number: 1, name: 'Table 1', zone: 'Dining Room', seats: 4, active: true },
  { id: 'tbl-2', number: 2, name: 'Table 2', zone: 'Dining Room', seats: 4, active: true },
  { id: 'tbl-3', number: 3, name: 'Table 3', zone: 'Dining Room', seats: 6, active: true },
  { id: 'tbl-4', number: 4, name: 'Table 4', zone: 'Dining Room', seats: 8, active: true },
  { id: 'tbl-5', number: 5, name: 'Bar Table 1', zone: 'Main Bar', seats: 4, active: true },
  { id: 'tbl-6', number: 6, name: 'Bar Table 2', zone: 'Main Bar', seats: 4, active: true },
  { id: 'tbl-7', number: 7, name: 'Leaner 1', zone: 'Leaners', seats: 3, active: true },
  { id: 'tbl-8', number: 8, name: 'Leaner 2', zone: 'Leaners', seats: 3, active: true },
  { id: 'tbl-9', number: 9, name: 'Garden 1', zone: 'Beer Garden', seats: 6, active: true },
  { id: 'tbl-10', number: 10, name: 'Garden 2', zone: 'Beer Garden', seats: 6, active: true },
];

export const DEFAULT_PRINTERS: PrinterConfig[] = [
  {
    id: 'prt-bar',
    name: 'Main Bar Thermal Printer',
    station: 'bar',
    connection: 'browser',
    host: '192.168.1.201',
    port: 9100,
    paperWidth: '80mm',
    autoPrint: true,
    copies: 1,
    categories: ['Bar & Drinks'],
    enabled: true,
  },
  {
    id: 'prt-kitchen',
    name: 'Kitchen Grill Printer',
    station: 'kitchen',
    connection: 'browser',
    host: '192.168.1.202',
    port: 9100,
    paperWidth: '80mm',
    autoPrint: true,
    copies: 1,
    categories: [
      'Weekly Special',
      'Starters',
      'Burgers',
      'Mains',
      'Pasta & Salads',
      'Platters',
      'Kids',
      'Desserts',
      'Sides & Sauces',
    ],
    enabled: true,
  },
  {
    id: 'prt-pizza',
    name: 'Pizza Oven / Pass Printer',
    station: 'pizza',
    connection: 'browser',
    host: '192.168.1.203',
    port: 9100,
    paperWidth: '80mm',
    autoPrint: true,
    copies: 1,
    categories: ['Pizzas'],
    enabled: true,
  },
  {
    id: 'prt-receipt',
    name: 'Front Bar Receipt & GST Printer',
    station: 'receipt',
    connection: 'browser',
    host: '192.168.1.204',
    port: 9100,
    paperWidth: '80mm',
    autoPrint: false,
    copies: 1,
    categories: [],
    enabled: true,
  },
];

export const DEFAULT_STAFF: StaffMember[] = [
  {
    id: 'staff-owner',
    name: 'Hotel Owner',
    email: 'otautau2023@gmail.com',
    role: 'owner',
    active: true,
    canTakeOrders: true,
    canProcessPayments: true,
    canVoidItems: true,
    canSellVouchers: true,
    canConfigurePrinters: true,
    canEditTables: true,
    canViewReports: true,
    canManageStaff: true,
  },
];
