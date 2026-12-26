// Default city. Edit this file to change places, people, prices, jobs and missions.
export const CITY = { slug: 'port-vale', name: 'Port Vale', emoji: '🌃' };

export const DISTRICTS = [
  { shortcut: 1, slug: 'downtown', name: 'Downtown', emoji: '🏦', security: 80 },
  { shortcut: 2, slug: 'market', name: 'Little Italy', emoji: '🍝', security: 50 },
  { shortcut: 3, slug: 'docks', name: 'The Docks', emoji: '⚓', security: 20 },
  { shortcut: 4, slug: 'industrial', name: 'The Foundry', emoji: '🧪', security: 35 },
];

// Each deed represents an individual unit in a district, not ownership of the entire building.
export const PROPERTIES = [
  {id:1,key:'market-loft',name:'Market Loft',district:'market',price:650,rent:24,level:2},
  {id:2,key:'dock-lockup',name:'Harbour Storage Unit',district:'docks',price:950,rent:36,level:2},
  {id:3,key:'downtown-suite',name:'Civic Office Suite',district:'downtown',price:1600,rent:60,level:3},
  {id:4,key:'foundry-workshop',name:'Foundry Workshop Unit',district:'industrial',price:2300,rent:85,level:4},
];

export const ITEMS = [
  { shortcut: 1, key: 'coffee', name: 'Double Espresso', emoji: '☕', price: 10, meta: {} },
  { shortcut: 2, key: 'parts', name: 'Stolen Car Parts', emoji: '🚗', price: 30, meta: {} },
  { shortcut: 3, key: 'package', name: 'Dead Drop Parcel', emoji: '📦', price: 50, meta: {} },
  { shortcut: 4, key: 'medkit', name: 'Trauma Kit', emoji: '🩹', price: 40, meta: { heal: 50 } },
  { shortcut: 5, key: 'bat', name: 'Louisville Slugger', emoji: '🏏', price: 80, meta: { slot: 'weapon', attack: 6 } },
  { shortcut: 6, key: 'knife', name: 'Switchblade', emoji: '🔪', price: 120, meta: { slot: 'weapon', attack: 7 } },
  { shortcut: 7, key: 'baton', name: 'Tactical Baton', emoji: '🔦', price: 200, meta: { slot: 'weapon', attack: 8, police: true } },
  { shortcut: 8, key: 'pistol', name: 'Chrome 9mm', emoji: '🔫', price: 600, meta: { slot: 'weapon', attack: 10, level: 4, firearm: true, licence: true } },
  { shortcut: 9, key: 'shotgun', name: 'Sawed-Off Shotgun', emoji: '💥', price: 1400, meta: { slot: 'weapon', attack: 12, level: 7, firearm: true, illegal: true } },
  { shortcut: 10, key: 'jacket', name: 'Kevlar Trench', emoji: '🧥', price: 150, meta: { slot: 'armour', defence: 3 } },
  { shortcut: 11, key: 'vest', name: 'Ballistic Vest', emoji: '🦺', price: 700, meta: { slot: 'armour', defence: 6, level: 4, licence: true } },
  // Fictional substances: game effects only.
  { shortcut: 12, key: 'bluecaps', name: 'Xanax', emoji: '💊', price: 50, meta: { substance: true } },
  { shortcut: 13, key: 'seeds', name: 'Kush Seeds', emoji: '🌱', price: 25, meta: { growSeed: true, illegal: true, level: 2 } },
  { shortcut: 14, key: 'greenleaf', name: 'Kush', emoji: '🌿', price: 40, meta: { substance: true, illegal: true } },
  { shortcut: 15, key: 'neon', name: 'Molly', emoji: '🪩', price: 90, meta: { substance: true, illegal: true } },
  { shortcut: 16, key: 'halo', name: 'Pepsi', emoji: '❄️', price: 160, meta: { substance: true, illegal: true } },
  { shortcut: 17, key: 'meth', name: 'Blue Sky Meth', emoji: '🧪', price: 220, meta: { substance: true, illegal: true } },
  { shortcut: 18, key: 'lockpick', name: 'Lockpick Set', emoji: '🗝️', price: 60, meta: {} },
  { shortcut: 19, key: 'burner', name: 'Burner Phone', emoji: '📱', price: 45, meta: { heatDrop: 18 } },
  // Original neighbourhood inventory. Keep these IDs stable across releases.
  { shortcut: 20, key: 'deli-wrap', name: 'Corner Deli Wrap', emoji: '🥪', price: 12, meta: { heal: 12, rarity: 'everyday' } },
  { shortcut: 21, key: 'clinic-wrap', name: 'Clinic Dressing', emoji: '🩹', price: 25, meta: { heal: 30, rarity: 'everyday' } },
  { shortcut: 22, key: 'blockguard-coat', name: 'Blockguard Coat', emoji: '🧥', price: 280, meta: { slot: 'armour', defence: 4, level: 3, rarity: 'specialist', kit: 'blockguard' } },
  { shortcut: 23, key: 'blockguard-wraps', name: 'Blockguard Wrist Wraps', emoji: '🥊', price: 95, meta: { slot: 'accessory', attack: 1, level: 2, rarity: 'specialist', kit: 'blockguard' } },
  { shortcut: 24, key: 'shiftline-bag', name: 'Shiftline Messenger Bag', emoji: '🎒', price: 100, meta: { slot: 'utility', level: 1, rarity: 'everyday', kit: 'shiftline' } },
  { shortcut: 25, key: 'shiftline-boots', name: 'Shiftline Work Boots', emoji: '🥾', price: 120, meta: { slot: 'accessory', defence: 1, level: 1, rarity: 'everyday', kit: 'shiftline' } },
];

export const BUSINESSES = [
  { key: 'bank', name: 'First Vale Bank', emoji: '🏦', district: 'downtown', sells: [] },
  { key: 'diner', name: "Satriale's Diner", emoji: '🍝', district: 'downtown', sells: [] },
  { key: 'grocery', name: "Sal's Bodega", emoji: '🛒', district: 'market', sells: ['coffee', 'medkit', 'bluecaps', 'deli-wrap', 'clinic-wrap'] },
  { key: 'hardware', name: 'Ironworks Supply', emoji: '🔧', district: 'industrial', sells: ['parts', 'bat', 'jacket', 'shiftline-boots', 'shiftline-bag'] },
  { key: 'garage', name: "Vince's Chop Shop", emoji: '🏎️', district: 'docks', sells: [] },
  { key: 'pawn', name: 'Diamond Pawn', emoji: '💎', district: 'docks', sells: ['package', 'lockpick', 'knife', 'burner'] },
  { key: 'backroom', name: 'The Velvet Room', emoji: '🕶️', district: 'industrial', sells: ['seeds', 'greenleaf', 'neon', 'halo', 'meth'] },
  { key: 'armory', name: 'Continental Armory', emoji: '🎯', district: 'docks', sells: ['pistol', 'shotgun', 'vest', 'blockguard-coat', 'blockguard-wraps'] },
];

export const JOBS = [
  { key: 'courier', title: 'Mule / Courier', emoji: '🛵', type: 'contract', pay: 40, level: 1 },
  { key: 'clerk', title: 'Front Cashier', emoji: '🧾', type: 'shift', pay: 50, level: 1 },
  { key: 'mechanic', title: 'Chop Shop Tech', emoji: '🔩', type: 'hourly', pay: 70, level: 2 },
  { key: 'teacher', title: 'Chem Professor', emoji: '🧪', type: 'teacher', pay: 80, level: 3 },
  { key: 'police', title: 'Dirty Beat Cop', emoji: '🚓', type: 'police', pay: 75, level: 2 },
  { key: 'dj', title: 'Club DJ', emoji: '🎧', type: 'contract', pay: 55, level: 1 },
  { key: 'designer', title: 'Graphic Designer', emoji: '🎨', type: 'self_employed', pay: 55, level: 1 },
  { key: 'reporter', title: 'City Reporter', emoji: '📰', type: 'contract', pay: 55, level: 1 },
  { key: 'chef', title: 'Kitchen Chef', emoji: '🍳', type: 'shift', pay: 55, level: 1 },
  { key: 'developer', title: 'Software Developer', emoji: '💻', type: 'contract', pay: 75, level: 2 },
  { key: 'medic', title: 'Community Medic', emoji: '🩺', type: 'shift', pay: 75, level: 2 },
  { key: 'entrepreneur', title: 'Small Business Manager', emoji: '📊', type: 'self_employed', pay: 75, level: 2 },
  { key: 'producer', title: 'Creative Producer', emoji: '🎬', type: 'contract', pay: 75, level: 2 },
  { key: 'politician', title: 'City Councillor', emoji: '🏛️', type: 'appointment', pay: 75, level: 2 },
  { key: 'dealer', title: 'Street Plug', emoji: '💼', type: 'dealer', pay: 0, level: 2 },
];

// Fast, item-free gigs. Existing supply/delivery missions remain available.
export const MISSIONS = [
  { key: 'coffee_run', title: 'Morning Sit-Down', emoji: '☕', boss: 'Mama Rosalia', item: 'coffee', quantity: 3, to: 'diner', reward: 90, xp: 60, rep: 1, level: 1, minutes: 30, heat: 0 },
  { key: 'parts_drop', title: 'Midnight VIN Swap', emoji: '🚗', boss: 'Vince "The Wrench"', item: 'parts', quantity: 2, to: 'garage', reward: 150, xp: 90, rep: 2, level: 1, minutes: 30, heat: 0 },
  { key: 'quiet_parcel', title: 'No-Name Courier', emoji: '📦', boss: 'Gus "The Broker"', item: 'package', quantity: 1, to: 'backroom', reward: 260, xp: 120, rep: 3, level: 2, minutes: 15, heat: 15 },
  { key: 'night_market', title: 'After-Hours Pack', emoji: '🌿', boss: 'Doc Heisenberg', item: 'greenleaf', quantity: 3, to: 'pawn', reward: 220, xp: 110, rep: 2, level: 2, minutes: 30, heat: 12 },
  { key: 'padding', title: 'Suit Up the Crew', emoji: '🧥', boss: 'Mae "The Tailor"', item: 'jacket', quantity: 1, to: 'garage', reward: 240, xp: 100, rep: 2, level: 2, minutes: 30, heat: 0 },
  { key: 'poster', title: 'Block Party Poster', emoji: '🎨', boss: 'Mae "The Tailor"', item: null, quantity: 1, to: 'pawn', reward: 65, xp: 35, rep: 1, level: 1, minutes: 15, heat: 0, skill: 'creative' },
  { key: 'dj_set', title: 'Diner DJ Set', emoji: '🎧', boss: 'Mama Rosalia', item: null, quantity: 1, to: 'diner', reward: 65, xp: 35, rep: 1, level: 1, minutes: 15, heat: 0, skill: 'creative' },
  { key: 'city_story', title: 'Neighbourhood Feature', emoji: '📰', boss: 'Sal the Clerk', item: null, quantity: 1, to: 'grocery', reward: 60, xp: 35, rep: 1, level: 1, minutes: 15, heat: 0, skill: 'communication' },
  { key: 'kitchen', title: 'Lunch Rush', emoji: '🍳', boss: 'Mama Rosalia', item: null, quantity: 1, to: 'diner', reward: 60, xp: 35, rep: 1, level: 1, minutes: 15, heat: 0, skill: 'hospitality' },
  { key: 'tech_support', title: 'Fix the Till', emoji: '💻', boss: 'Vince "The Wrench"', item: null, quantity: 1, to: 'garage', reward: 90, xp: 45, rep: 1, level: 2, minutes: 15, heat: 0, skill: 'technology' },
  { key: 'downtown_dispatch', title: 'Downtown Dispatch', emoji: '🛵', boss: 'Dee the Mule', item: null, quantity: 1, to: 'diner', reward: 60, xp: 35, rep: 1, level: 1, minutes: 15, heat: 0, skill: 'logistics' },
  { key: 'office_errand', title: 'Office Errand', emoji: '📋', boss: 'Dee the Mule', item: null, quantity: 1, to: 'bank', reward: 55, xp: 35, rep: 1, level: 1, minutes: 15, heat: 0, skill: 'communication' },
  { key: 'inventory_check', title: 'Inventory Check', emoji: '📦', boss: 'Gus "The Broker"', item: null, quantity: 1, to: 'hardware', reward: 65, xp: 40, rep: 1, level: 1, minutes: 15, heat: 0, skill: 'logistics' },
  { key: 'white_winter', title: 'White Christmas', emoji: '❄️', boss: 'Gus "The Broker"', item: 'halo', quantity: 2, to: 'diner', reward: 540, xp: 180, rep: 5, level: 3, minutes: 20, heat: 28 },
];

export const NPCS = [
  { name: 'Mama Rosalia', emoji: '👵', role: 'boss', district: 'market', level: 8 },
  { name: 'Vince "The Wrench"', emoji: '🛠️', role: 'boss', district: 'docks', level: 10 },
  { name: 'Gus "The Broker"', emoji: '🕴️', role: 'boss', district: 'industrial', level: 12 },
  { name: 'Doc Heisenberg', emoji: '🧪', role: 'boss', district: 'industrial', level: 9 },
  { name: 'Mae "The Tailor"', emoji: '🕶️', role: 'boss', district: 'docks', level: 11 },
  { name: 'Detective Diaz', emoji: '👮', role: 'police', district: 'downtown', level: 5, job: 'police', weapon: 'baton' },
  { name: 'Officer Kline', emoji: '🚔', role: 'police', district: 'market', level: 4, job: 'police', weapon: 'baton' },
  { name: 'Slick Eddie', emoji: '🎲', role: 'criminal', district: 'docks', level: 2, weapon: 'knife' },
  { name: 'Nina "Razor"', emoji: '🗡️', role: 'criminal', district: 'industrial', level: 3, weapon: 'knife' },
  { name: 'Sal the Clerk', emoji: '🧾', role: 'worker', district: 'market', level: 1, job: 'clerk' },
  { name: 'Dee the Mule', emoji: '🏍️', role: 'worker', district: 'downtown', level: 1, job: 'courier' },
  { name: 'Tommy "Two-Guns"', emoji: '🚬', role: 'criminal', district: 'downtown', level: 4, weapon: 'pistol' },
];
