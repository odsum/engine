BEGIN;
-- Starter blueprint is install data. Existing world records remain authoritative.
CREATE TABLE IF NOT EXISTS game_blueprints (
  key text PRIMARY KEY,
  payload jsonb NOT NULL CHECK(jsonb_typeof(payload)='object')
);
INSERT INTO game_blueprints(key,payload) VALUES ('default', $blueprint$
{
  "BUSINESSES": [
    {
      "key": "bank",
      "name": "First Vale Bank",
      "emoji": "🏦",
      "district": "downtown",
      "sells": []
    },
    {
      "key": "diner",
      "name": "Satriale's Diner",
      "emoji": "🍝",
      "district": "downtown",
      "sells": []
    },
    {
      "key": "grocery",
      "name": "Sal's Bodega",
      "emoji": "🛒",
      "district": "market",
      "sells": [
        "coffee",
        "medkit",
        "bluecaps",
        "deli-wrap",
        "clinic-wrap"
      ]
    },
    {
      "key": "hardware",
      "name": "Ironworks Supply",
      "emoji": "🔧",
      "district": "industrial",
      "sells": [
        "parts",
        "bat",
        "jacket",
        "shiftline-boots",
        "shiftline-bag"
      ]
    },
    {
      "key": "garage",
      "name": "Vince's Chop Shop",
      "emoji": "🏎️",
      "district": "docks",
      "sells": []
    },
    {
      "key": "pawn",
      "name": "Diamond Pawn",
      "emoji": "💎",
      "district": "docks",
      "sells": [
        "package",
        "lockpick",
        "knife",
        "burner"
      ]
    },
    {
      "key": "backroom",
      "name": "The Velvet Room",
      "emoji": "🕶️",
      "district": "industrial",
      "sells": [
        "seeds",
        "greenleaf",
        "neon",
        "halo",
        "meth"
      ]
    },
    {
      "key": "armory",
      "name": "Continental Armory",
      "emoji": "🎯",
      "district": "docks",
      "sells": [
        "pistol",
        "shotgun",
        "vest",
        "blockguard-coat",
        "blockguard-wraps"
      ]
    }
  ],
  "CITY": {
    "slug": "port-vale",
    "name": "Port Vale",
    "emoji": "🌃"
  },
  "DISTRICTS": [
    {
      "shortcut": 1,
      "slug": "downtown",
      "name": "Downtown",
      "emoji": "🏦",
      "security": 80,
      "bailPercent": 120
    },
    {
      "shortcut": 2,
      "slug": "market",
      "name": "Little Italy",
      "emoji": "🍝",
      "security": 50,
      "bailPercent": 100
    },
    {
      "shortcut": 3,
      "slug": "docks",
      "name": "The Docks",
      "emoji": "⚓",
      "security": 20,
      "bailPercent": 110
    },
    {
      "shortcut": 4,
      "slug": "industrial",
      "name": "The Foundry",
      "emoji": "🧪",
      "security": 35,
      "bailPercent": 115
    }
  ],
  "ITEMS": [
    {
      "shortcut": 1,
      "key": "coffee",
      "name": "Double Espresso",
      "emoji": "☕",
      "price": 10,
      "meta": {}
    },
    {
      "shortcut": 2,
      "key": "parts",
      "name": "Stolen Car Parts",
      "emoji": "🚗",
      "price": 30,
      "meta": {}
    },
    {
      "shortcut": 3,
      "key": "package",
      "name": "Dead Drop Parcel",
      "emoji": "📦",
      "price": 50,
      "meta": {}
    },
    {
      "shortcut": 4,
      "key": "medkit",
      "name": "Trauma Kit",
      "emoji": "🩹",
      "price": 40,
      "meta": {
        "heal": 50
      }
    },
    {
      "shortcut": 5,
      "key": "bat",
      "name": "Louisville Slugger",
      "emoji": "🏏",
      "price": 80,
      "meta": {
        "slot": "weapon",
        "attack": 6
      }
    },
    {
      "shortcut": 6,
      "key": "knife",
      "name": "Switchblade",
      "emoji": "🔪",
      "price": 120,
      "meta": {
        "slot": "weapon",
        "attack": 7
      }
    },
    {
      "shortcut": 7,
      "key": "baton",
      "name": "Tactical Baton",
      "emoji": "🔦",
      "price": 200,
      "meta": {
        "slot": "weapon",
        "attack": 8,
        "police": true
      }
    },
    {
      "shortcut": 8,
      "key": "pistol",
      "name": "Chrome 9mm",
      "emoji": "🔫",
      "price": 600,
      "meta": {
        "slot": "weapon",
        "attack": 10,
        "level": 4,
        "firearm": true,
        "licence": true
      }
    },
    {
      "shortcut": 9,
      "key": "shotgun",
      "name": "Sawed-Off Shotgun",
      "emoji": "💥",
      "price": 1400,
      "meta": {
        "slot": "weapon",
        "attack": 12,
        "level": 7,
        "firearm": true,
        "illegal": true
      }
    },
    {
      "shortcut": 10,
      "key": "jacket",
      "name": "Kevlar Trench",
      "emoji": "🧥",
      "price": 150,
      "meta": {
        "slot": "armour",
        "defence": 3
      }
    },
    {
      "shortcut": 11,
      "key": "vest",
      "name": "Ballistic Vest",
      "emoji": "🦺",
      "price": 700,
      "meta": {
        "slot": "armour",
        "defence": 6,
        "level": 4,
        "licence": true
      }
    },
    {
      "shortcut": 12,
      "key": "bluecaps",
      "name": "Xanax",
      "emoji": "💊",
      "price": 50,
      "meta": {
        "substance": true
      }
    },
    {
      "shortcut": 13,
      "key": "seeds",
      "name": "Kush Seeds",
      "emoji": "🌱",
      "price": 25,
      "meta": {
        "growSeed": true,
        "illegal": true,
        "level": 2
      }
    },
    {
      "shortcut": 14,
      "key": "greenleaf",
      "name": "Kush",
      "emoji": "🌿",
      "price": 40,
      "meta": {
        "substance": true,
        "illegal": true
      }
    },
    {
      "shortcut": 15,
      "key": "neon",
      "name": "Molly",
      "emoji": "🪩",
      "price": 90,
      "meta": {
        "substance": true,
        "illegal": true
      }
    },
    {
      "shortcut": 16,
      "key": "halo",
      "name": "Pepsi",
      "emoji": "❄️",
      "price": 160,
      "meta": {
        "substance": true,
        "illegal": true
      }
    },
    {
      "shortcut": 17,
      "key": "meth",
      "name": "Blue Sky Meth",
      "emoji": "🧪",
      "price": 220,
      "meta": {
        "substance": true,
        "illegal": true
      }
    },
    {
      "shortcut": 18,
      "key": "lockpick",
      "name": "Lockpick Set",
      "emoji": "🗝️",
      "price": 60,
      "meta": {}
    },
    {
      "shortcut": 19,
      "key": "burner",
      "name": "Burner Phone",
      "emoji": "📱",
      "price": 45,
      "meta": {
        "heatDrop": 18
      }
    },
    {
      "shortcut": 20,
      "key": "deli-wrap",
      "name": "Corner Deli Wrap",
      "emoji": "🥪",
      "price": 12,
      "meta": {
        "heal": 12,
        "rarity": "everyday"
      }
    },
    {
      "shortcut": 21,
      "key": "clinic-wrap",
      "name": "Clinic Dressing",
      "emoji": "🩹",
      "price": 25,
      "meta": {
        "heal": 30,
        "rarity": "everyday"
      }
    },
    {
      "shortcut": 22,
      "key": "blockguard-coat",
      "name": "Blockguard Coat",
      "emoji": "🧥",
      "price": 280,
      "meta": {
        "slot": "armour",
        "defence": 4,
        "level": 3,
        "rarity": "specialist",
        "kit": "blockguard"
      }
    },
    {
      "shortcut": 23,
      "key": "blockguard-wraps",
      "name": "Blockguard Wrist Wraps",
      "emoji": "🥊",
      "price": 95,
      "meta": {
        "slot": "accessory",
        "attack": 1,
        "level": 2,
        "rarity": "specialist",
        "kit": "blockguard"
      }
    },
    {
      "shortcut": 24,
      "key": "shiftline-bag",
      "name": "Shiftline Messenger Bag",
      "emoji": "🎒",
      "price": 100,
      "meta": {
        "slot": "utility",
        "level": 1,
        "rarity": "everyday",
        "kit": "shiftline"
      }
    },
    {
      "shortcut": 25,
      "key": "shiftline-boots",
      "name": "Shiftline Work Boots",
      "emoji": "🥾",
      "price": 120,
      "meta": {
        "slot": "accessory",
        "defence": 1,
        "level": 1,
        "rarity": "everyday",
        "kit": "shiftline"
      }
    }
  ],
  "JOBS": [
    {
      "key": "courier",
      "title": "Mule / Courier",
      "emoji": "🛵",
      "type": "contract",
      "pay": 40,
      "level": 1,
      "skill": "logistics",
      "tasks": [
        "Delivered parcels",
        "Ran errands for local shops"
      ]
    },
    {
      "key": "clerk",
      "title": "Front Cashier",
      "emoji": "🧾",
      "type": "shift",
      "pay": 50,
      "level": 1,
      "skill": "service",
      "tasks": [
        "Served customers",
        "Restocked the shelves"
      ]
    },
    {
      "key": "mechanic",
      "title": "Chop Shop Tech",
      "emoji": "🔩",
      "type": "hourly",
      "pay": 70,
      "level": 2,
      "skill": "mechanical",
      "tasks": [
        "Finished a repair",
        "Serviced a vehicle"
      ]
    },
    {
      "key": "teacher",
      "title": "Chem Professor",
      "emoji": "🧪",
      "type": "teacher",
      "pay": 80,
      "level": 3,
      "skill": "education",
      "tasks": [
        "Taught a class",
        "Helped students with an assignment"
      ]
    },
    {
      "key": "police",
      "title": "Dirty Beat Cop",
      "emoji": "🚓",
      "type": "police",
      "pay": 75,
      "level": 2,
      "skill": "policing",
      "tasks": [
        "Completed a beat patrol",
        "Processed case paperwork"
      ]
    },
    {
      "key": "dj",
      "title": "Club DJ",
      "emoji": "🎧",
      "type": "contract",
      "pay": 55,
      "level": 1,
      "skill": "creative",
      "tasks": [
        "Mixed a club set",
        "Hosted a neighbourhood music night"
      ]
    },
    {
      "key": "designer",
      "title": "Graphic Designer",
      "emoji": "🎨",
      "type": "self_employed",
      "pay": 55,
      "level": 1,
      "skill": "creative",
      "tasks": [
        "Finished a poster commission",
        "Designed a shop sign"
      ]
    },
    {
      "key": "reporter",
      "title": "City Reporter",
      "emoji": "📰",
      "type": "contract",
      "pay": 55,
      "level": 1,
      "skill": "communication",
      "tasks": [
        "Filed a neighbourhood story",
        "Interviewed a local business owner"
      ]
    },
    {
      "key": "chef",
      "title": "Kitchen Chef",
      "emoji": "🍳",
      "type": "shift",
      "pay": 55,
      "level": 1,
      "skill": "hospitality",
      "tasks": [
        "Handled the lunch rush",
        "Prepared a dinner service"
      ]
    },
    {
      "key": "developer",
      "title": "Software Developer",
      "emoji": "💻",
      "type": "contract",
      "pay": 75,
      "level": 2,
      "skill": "technology",
      "tasks": [
        "Fixed a checkout bug",
        "Delivered a website update"
      ]
    },
    {
      "key": "medic",
      "title": "Community Medic",
      "emoji": "🩺",
      "type": "shift",
      "pay": 75,
      "level": 2,
      "skill": "healthcare",
      "tasks": [
        "Completed a clinic shift",
        "Helped the community health desk"
      ]
    },
    {
      "key": "entrepreneur",
      "title": "Small Business Manager",
      "emoji": "📊",
      "type": "self_employed",
      "pay": 75,
      "level": 2,
      "skill": "commerce",
      "tasks": [
        "Managed a storefront",
        "Negotiated a supplier contract",
        "Helped a local business expand"
      ]
    },
    {
      "key": "producer",
      "title": "Creative Producer",
      "emoji": "🎬",
      "type": "contract",
      "pay": 75,
      "level": 2,
      "skill": "creative",
      "tasks": [
        "Coordinated a film shoot",
        "Produced a neighbourhood showcase",
        "Completed an event commission"
      ]
    },
    {
      "key": "politician",
      "title": "City Councillor",
      "emoji": "🏛️",
      "type": "appointment",
      "pay": 75,
      "level": 2,
      "skill": "civic",
      "tasks": [
        "Hosted a public meeting",
        "Reviewed a neighbourhood proposal",
        "Helped resolve a constituent request"
      ]
    },
    {
      "key": "dealer",
      "title": "Street Plug",
      "emoji": "💼",
      "type": "dealer",
      "pay": 0,
      "level": 2,
      "skill": "street_trade",
      "tasks": [
        "Finished a shift"
      ]
    }
  ],
  "MISSIONS": [
    {
      "key": "coffee_run",
      "title": "Morning Sit-Down",
      "emoji": "☕",
      "boss": "Mama Rosalia",
      "item": "coffee",
      "quantity": 3,
      "to": "diner",
      "reward": 90,
      "xp": 60,
      "rep": 1,
      "level": 1,
      "minutes": 30,
      "heat": 0
    },
    {
      "key": "parts_drop",
      "title": "Midnight VIN Swap",
      "emoji": "🚗",
      "boss": "Vince \"The Wrench\"",
      "item": "parts",
      "quantity": 2,
      "to": "garage",
      "reward": 150,
      "xp": 90,
      "rep": 2,
      "level": 1,
      "minutes": 30,
      "heat": 0
    },
    {
      "key": "quiet_parcel",
      "title": "No-Name Courier",
      "emoji": "📦",
      "boss": "Gus \"The Broker\"",
      "item": "package",
      "quantity": 1,
      "to": "backroom",
      "reward": 260,
      "xp": 120,
      "rep": 3,
      "level": 2,
      "minutes": 15,
      "heat": 15
    },
    {
      "key": "night_market",
      "title": "After-Hours Pack",
      "emoji": "🌿",
      "boss": "Doc Heisenberg",
      "item": "greenleaf",
      "quantity": 3,
      "to": "pawn",
      "reward": 220,
      "xp": 110,
      "rep": 2,
      "level": 2,
      "minutes": 30,
      "heat": 12
    },
    {
      "key": "padding",
      "title": "Suit Up the Crew",
      "emoji": "🧥",
      "boss": "Mae \"The Tailor\"",
      "item": "jacket",
      "quantity": 1,
      "to": "garage",
      "reward": 240,
      "xp": 100,
      "rep": 2,
      "level": 2,
      "minutes": 30,
      "heat": 0
    },
    {
      "key": "poster",
      "title": "Block Party Poster",
      "emoji": "🎨",
      "boss": "Mae \"The Tailor\"",
      "item": null,
      "quantity": 1,
      "to": "pawn",
      "reward": 65,
      "xp": 35,
      "rep": 1,
      "level": 1,
      "minutes": 15,
      "heat": 0,
      "skill": "creative"
    },
    {
      "key": "dj_set",
      "title": "Diner DJ Set",
      "emoji": "🎧",
      "boss": "Mama Rosalia",
      "item": null,
      "quantity": 1,
      "to": "diner",
      "reward": 65,
      "xp": 35,
      "rep": 1,
      "level": 1,
      "minutes": 15,
      "heat": 0,
      "skill": "creative"
    },
    {
      "key": "city_story",
      "title": "Neighbourhood Feature",
      "emoji": "📰",
      "boss": "Sal the Clerk",
      "item": null,
      "quantity": 1,
      "to": "grocery",
      "reward": 60,
      "xp": 35,
      "rep": 1,
      "level": 1,
      "minutes": 15,
      "heat": 0,
      "skill": "communication"
    },
    {
      "key": "kitchen",
      "title": "Lunch Rush",
      "emoji": "🍳",
      "boss": "Mama Rosalia",
      "item": null,
      "quantity": 1,
      "to": "diner",
      "reward": 60,
      "xp": 35,
      "rep": 1,
      "level": 1,
      "minutes": 15,
      "heat": 0,
      "skill": "hospitality"
    },
    {
      "key": "tech_support",
      "title": "Fix the Till",
      "emoji": "💻",
      "boss": "Vince \"The Wrench\"",
      "item": null,
      "quantity": 1,
      "to": "garage",
      "reward": 90,
      "xp": 45,
      "rep": 1,
      "level": 2,
      "minutes": 15,
      "heat": 0,
      "skill": "technology"
    },
    {
      "key": "downtown_dispatch",
      "title": "Downtown Dispatch",
      "emoji": "🛵",
      "boss": "Dee the Mule",
      "item": null,
      "quantity": 1,
      "to": "diner",
      "reward": 60,
      "xp": 35,
      "rep": 1,
      "level": 1,
      "minutes": 15,
      "heat": 0,
      "skill": "logistics"
    },
    {
      "key": "office_errand",
      "title": "Office Errand",
      "emoji": "📋",
      "boss": "Dee the Mule",
      "item": null,
      "quantity": 1,
      "to": "bank",
      "reward": 55,
      "xp": 35,
      "rep": 1,
      "level": 1,
      "minutes": 15,
      "heat": 0,
      "skill": "communication"
    },
    {
      "key": "inventory_check",
      "title": "Inventory Check",
      "emoji": "📦",
      "boss": "Gus \"The Broker\"",
      "item": null,
      "quantity": 1,
      "to": "hardware",
      "reward": 65,
      "xp": 40,
      "rep": 1,
      "level": 1,
      "minutes": 15,
      "heat": 0,
      "skill": "logistics"
    },
    {
      "key": "white_winter",
      "title": "White Christmas",
      "emoji": "❄️",
      "boss": "Gus \"The Broker\"",
      "item": "halo",
      "quantity": 2,
      "to": "diner",
      "reward": 540,
      "xp": 180,
      "rep": 5,
      "level": 3,
      "minutes": 20,
      "heat": 28
    }
  ],
  "NPCS": [
    {
      "name": "Mama Rosalia",
      "emoji": "👵",
      "role": "boss",
      "district": "market",
      "level": 8,
      "artKey": "mama-rosalia"
    },
    {
      "name": "Vince \"The Wrench\"",
      "emoji": "🛠️",
      "role": "boss",
      "district": "docks",
      "level": 10,
      "artKey": "vince-the-wrench"
    },
    {
      "name": "Gus \"The Broker\"",
      "emoji": "🕴️",
      "role": "boss",
      "district": "industrial",
      "level": 12,
      "artKey": "gus-the-broker"
    },
    {
      "name": "Doc Heisenberg",
      "emoji": "🧪",
      "role": "boss",
      "district": "industrial",
      "level": 9,
      "artKey": "doc-heisenberg"
    },
    {
      "name": "Mae \"The Tailor\"",
      "emoji": "🕶️",
      "role": "boss",
      "district": "docks",
      "level": 11,
      "artKey": "mae-the-tailor"
    },
    {
      "name": "Detective Diaz",
      "emoji": "👮",
      "role": "police",
      "district": "downtown",
      "level": 5,
      "job": "police",
      "weapon": "baton",
      "artKey": "detective-diaz"
    },
    {
      "name": "Officer Kline",
      "emoji": "🚔",
      "role": "police",
      "district": "market",
      "level": 4,
      "job": "police",
      "weapon": "baton",
      "artKey": "officer-kline"
    },
    {
      "name": "Slick Eddie",
      "emoji": "🎲",
      "role": "criminal",
      "district": "docks",
      "level": 2,
      "weapon": "knife",
      "artKey": "slick-eddie"
    },
    {
      "name": "Nina \"Razor\"",
      "emoji": "🗡️",
      "role": "criminal",
      "district": "industrial",
      "level": 3,
      "weapon": "knife",
      "artKey": "nina-razor"
    },
    {
      "name": "Sal the Clerk",
      "emoji": "🧾",
      "role": "worker",
      "district": "market",
      "level": 1,
      "job": "clerk",
      "artKey": "sal-the-clerk"
    },
    {
      "name": "Dee the Mule",
      "emoji": "🏍️",
      "role": "worker",
      "district": "downtown",
      "level": 1,
      "job": "courier",
      "artKey": "dee-the-mule"
    },
    {
      "name": "Tommy \"Two-Guns\"",
      "emoji": "🚬",
      "role": "criminal",
      "district": "downtown",
      "level": 4,
      "weapon": "pistol",
      "artKey": "tommy-two-guns"
    }
  ],
  "PROPERTIES": [
    {
      "id": 1,
      "key": "market-loft",
      "name": "Market Loft",
      "district": "market",
      "price": 650,
      "rent": 24,
      "level": 2
    },
    {
      "id": 2,
      "key": "dock-lockup",
      "name": "Harbour Storage Unit",
      "district": "docks",
      "price": 950,
      "rent": 36,
      "level": 2
    },
    {
      "id": 3,
      "key": "downtown-suite",
      "name": "Civic Office Suite",
      "district": "downtown",
      "price": 1600,
      "rent": 60,
      "level": 3
    },
    {
      "id": 4,
      "key": "foundry-workshop",
      "name": "Foundry Workshop Unit",
      "district": "industrial",
      "price": 2300,
      "rent": 85,
      "level": 4
    }
  ],
  "DEFAULTS": {
    "baseXp": 100,
    "growthFactor": 1.5,
    "startingCash": 200,
    "maxActiveMissions": 1,
    "acceptCooldownSeconds": 10,
    "travelCooldownSeconds": 5,
    "workCooldownSeconds": 120,
    "crimeCooldownSeconds": 60,
    "crimeRewardCooldownSeconds": 120,
    "investigateCooldownSeconds": 30,
    "heistCooldownSeconds": 900,
    "rateLimitMax": 8,
    "rateLimitWindowSeconds": 10,
    "mugChance": 0.55,
    "stealChance": 0.6,
    "witnessChance": 0.6,
    "arrestSuspicion": 50,
    "jailSecondsPerStar": 90,
    "jailRepeatWindowDays": 7,
    "jailRepeatPercent": 50,
    "jailRepeatMaxSteps": 3,
    "jailMaxSeconds": 1200,
    "finePerStar": 50,
    "bailPerStar": 150,
    "arrestBounty": 100,
    "heatDecayPerMinute": 3,
    "npcCrimeChance": 0.55,
    "npcArrestChance": 0.35,
    "heistBaseChance": 0.35,
    "heistPerCrew": 0.12,
    "heistMaxCrew": 4,
    "crewCreateCost": 500,
    "gigCooldownSeconds": 90,
    "careerSkillXp": 12,
    "trainingCooldownSeconds": 180,
    "trainingCost": 25,
    "trainingSkillXp": 15,
    "hospitalSeconds": 100,
    "hospitalKnockoutHealth": 20,
    "trialHearingSeconds": 90,
    "trialEvidenceThreshold": 65,
    "npcCycleSeconds": 60,
    "npcRecentSeconds": 300,
    "npcNewPlayerGraceSeconds": 180,
    "npcVictimCooldownSeconds": 600,
    "npcPlayerTargetChance": 0.35,
    "npcLossCap": 20,
    "npcLossPercent": 10,
    "substancesEnabled": true,
    "effectSeconds": 900,
    "comedownSeconds": 300,
    "carryLimit": 10,
    "stashLimit": 50,
    "demandPerHour": 10,
    "licenceCost": 300,
    "growCycleSeconds": 600,
    "propertyRentCapHours": 6,
    "propertyResalePercent": 75,
    "academyDistrict": "downtown",
    "districtGigLimit": 3,
    "gigOfferSeconds": 3600
  },
  "SKILLS": [
    {
      "key": "growing",
      "title": "Growing",
      "academy": false,
      "order": 100
    },
    {
      "key": "street_trade",
      "title": "Street Trade",
      "academy": false,
      "order": 101
    },
    {
      "key": "creative",
      "title": "Creative Arts",
      "academy": true,
      "order": 2
    },
    {
      "key": "communication",
      "title": "Communication",
      "academy": true,
      "order": 3
    },
    {
      "key": "technology",
      "title": "Technology",
      "academy": true,
      "order": 4
    },
    {
      "key": "hospitality",
      "title": "Hospitality",
      "academy": true,
      "order": 5
    },
    {
      "key": "healthcare",
      "title": "Healthcare",
      "academy": true,
      "order": 6
    },
    {
      "key": "logistics",
      "title": "Logistics",
      "academy": true,
      "order": 7
    },
    {
      "key": "service",
      "title": "Customer Service",
      "academy": true,
      "order": 8
    },
    {
      "key": "mechanical",
      "title": "Mechanics",
      "academy": true,
      "order": 9
    },
    {
      "key": "education",
      "title": "Education",
      "academy": true,
      "order": 10
    },
    {
      "key": "policing",
      "title": "Policing",
      "academy": false,
      "order": 111
    },
    {
      "key": "civic",
      "title": "Civic Leadership",
      "academy": true,
      "order": 11
    },
    {
      "key": "commerce",
      "title": "Business Management",
      "academy": true,
      "order": 12
    },
    {
      "key": "streetwise",
      "title": "Streetwise",
      "academy": false,
      "order": 114
    },
    {
      "key": "conditioning",
      "title": "Conditioning",
      "academy": true,
      "order": 1
    }
  ]
}
$blueprint$::jsonb) ON CONFLICT DO NOTHING;

ALTER TABLE items ADD COLUMN IF NOT EXISTS shortcut integer CHECK(shortcut>0);
ALTER TABLE items ADD COLUMN IF NOT EXISTS emoji text;
CREATE UNIQUE INDEX IF NOT EXISTS item_shortcuts_unique ON items(world_id,shortcut) WHERE shortcut IS NOT NULL;
ALTER TABLE districts ADD COLUMN IF NOT EXISTS shortcut integer CHECK(shortcut>0);
ALTER TABLE districts ADD COLUMN IF NOT EXISTS emoji text;
ALTER TABLE districts ADD COLUMN IF NOT EXISTS bail_percent integer CHECK(bail_percent BETWEEN 0 AND 1000);
CREATE UNIQUE INDEX IF NOT EXISTS district_shortcuts_unique ON districts(city_id,shortcut) WHERE shortcut IS NOT NULL;
ALTER TABLE characters ADD COLUMN IF NOT EXISTS npc_role text CHECK(npc_role IN ('boss','police','criminal','worker','resident'));
ALTER TABLE characters ADD COLUMN IF NOT EXISTS npc_emoji text;
ALTER TABLE characters ADD COLUMN IF NOT EXISTS npc_art_key text;
ALTER TABLE businesses ADD COLUMN IF NOT EXISTS emoji text;
ALTER TABLE job_definitions ADD COLUMN IF NOT EXISTS emoji text;
ALTER TABLE hustle_templates ADD COLUMN IF NOT EXISTS emoji text;
ALTER TABLE hustle_templates ADD COLUMN IF NOT EXISTS boss_character_id uuid REFERENCES characters(id) ON DELETE SET NULL;

CREATE TABLE IF NOT EXISTS property_definitions (
  world_id uuid NOT NULL REFERENCES worlds(id) ON DELETE CASCADE,
  property_key text NOT NULL,
  shortcut integer NOT NULL CHECK(shortcut>0),
  name text NOT NULL,
  district_slug text NOT NULL,
  price_minor integer NOT NULL CHECK(price_minor>0),
  rent_minor integer NOT NULL CHECK(rent_minor>0),
  min_level integer NOT NULL CHECK(min_level>0),
  active boolean NOT NULL DEFAULT true,
  PRIMARY KEY(world_id,property_key),
  UNIQUE(world_id,shortcut)
);
CREATE TABLE IF NOT EXISTS skill_definitions (
  world_id uuid NOT NULL REFERENCES worlds(id) ON DELETE CASCADE,
  skill_key text NOT NULL,
  title text NOT NULL,
  academy_enabled boolean NOT NULL DEFAULT false,
  sort_order integer NOT NULL DEFAULT 100,
  PRIMARY KEY(world_id,skill_key)
);
-- Fill absent metadata only; do not overwrite names, prices, balances, stock,
-- player progress, item effects, job pay, mission rewards or world overrides.
UPDATE worlds w SET config=(b.payload->'DEFAULTS')||w.config FROM game_blueprints b WHERE b.key='default';
UPDATE items i SET shortcut=COALESCE(i.shortcut,(x->>'shortcut')::int), emoji=COALESCE(i.emoji,x->>'emoji')
 FROM game_blueprints b CROSS JOIN LATERAL jsonb_array_elements(b.payload->'ITEMS') x WHERE b.key='default' AND i.item_key=x->>'key';
UPDATE districts d SET shortcut=COALESCE(d.shortcut,(x->>'shortcut')::int),emoji=COALESCE(d.emoji,x->>'emoji'),bail_percent=COALESCE(d.bail_percent,(x->>'bailPercent')::int)
 FROM game_blueprints b CROSS JOIN LATERAL jsonb_array_elements(b.payload->'DISTRICTS') x WHERE b.key='default' AND d.slug=x->>'slug';
UPDATE businesses s SET emoji=COALESCE(s.emoji,x->>'emoji')
 FROM game_blueprints b CROSS JOIN LATERAL jsonb_array_elements(b.payload->'BUSINESSES') x WHERE b.key='default' AND s.business_key=x->>'key';
UPDATE job_definitions j SET emoji=COALESCE(j.emoji,x->>'emoji'),config=jsonb_build_object('skill',x->>'skill','tasks',x->'tasks')||j.config
 FROM game_blueprints b CROSS JOIN LATERAL jsonb_array_elements(b.payload->'JOBS') x WHERE b.key='default' AND j.job_key=x->>'key';
UPDATE hustle_templates t SET emoji=COALESCE(t.emoji,x->>'emoji')
 FROM game_blueprints b CROSS JOIN LATERAL jsonb_array_elements(b.payload->'MISSIONS') x WHERE b.key='default' AND split_part(t.template_key,'@',1)=x->>'key';
UPDATE characters c SET npc_role=COALESCE(c.npc_role,x->>'role'),npc_emoji=COALESCE(c.npc_emoji,x->>'emoji'),npc_art_key=COALESCE(c.npc_art_key,x->>'artKey')
 FROM player_accounts a,game_blueprints b CROSS JOIN LATERAL jsonb_array_elements(b.payload->'NPCS') x
 WHERE a.id=c.account_id AND a.is_npc AND b.key='default' AND c.name=x->>'name';
-- Stable contact links keep gigs working when an NPC's display name changes.
UPDATE hustle_templates t SET boss_character_id=n.id FROM businesses b,characters n,player_accounts a
 WHERE t.boss_character_id IS NULL AND b.id::text=t.config->>'to' AND b.world_id=t.world_id
 AND n.city_id=b.city_id AND n.world_id=t.world_id AND n.name=t.config->>'boss' AND a.id=n.account_id AND a.is_npc;
INSERT INTO property_definitions(world_id,property_key,shortcut,name,district_slug,price_minor,rent_minor,min_level)
 SELECT w.id,x->>'key',(x->>'id')::int,x->>'name',x->>'district',(x->>'price')::int,(x->>'rent')::int,(x->>'level')::int
 FROM worlds w CROSS JOIN game_blueprints b CROSS JOIN LATERAL jsonb_array_elements(b.payload->'PROPERTIES') x WHERE b.key='default' ON CONFLICT DO NOTHING;
INSERT INTO skill_definitions(world_id,skill_key,title,academy_enabled,sort_order)
 SELECT w.id,x->>'key',x->>'title',(x->>'academy')::boolean,(x->>'order')::int
 FROM worlds w CROSS JOIN game_blueprints b CROSS JOIN LATERAL jsonb_array_elements(b.payload->'SKILLS') x WHERE b.key='default' ON CONFLICT DO NOTHING;
COMMIT;
