# City guide

[Wiki home](Home.md) · [Getting started](Getting-Started.md) · [City guide](City-Guide.md) · [Items](Items.md) · [Characters](Characters.md) · [Careers & gigs](Careers-and-Gigs.md) · [Commands](Commands.md)

> Default starter content, generated from database migrations. Live worlds may change prices, stock, codes, character locations and settings. Trust the live game panel or command reply for current values.

Each room is a city. Port Vale is the starter blueprint; host settings and local events shape each city differently.

## Districts

| # | District | Key | Security | Identity |
| --- | --- | --- | --- | --- |
| 1 | Downtown | downtown | 80/100 | Finance, civic leadership, fashion and Street Market |
| 2 | Little Italy | market | 50/100 | Food, community and neighborhood contacts |
| 3 | The Docks | docks | 20/100 | Pawn, armory and transport |
| 4 | The Foundry | industrial | 35/100 | Industry, supplies and after-hours trade |

## Businesses

| Business | District | Shop key | Default stock |
| --- | --- | --- | --- |
| First Vale Bank | Downtown | `bank` | Services / no starter retail stock |
| Satriale's Diner | Downtown | `diner` | Rush Energy, Street Burger, Chicken Sandwich |
| Sal's Bodega | Little Italy | `grocery` | Double Espresso, Trauma Kit, Xanax, Corner Deli Wrap, Clinic Dressing, Rush Energy, Orchard Apples, Chicken Sandwich |
| Ironworks Supply | The Foundry | `hardware` | Stolen Car Parts, Louisville Slugger, Kevlar Trench, Shiftline Work Boots, Shiftline Messenger Bag |
| Vince's Chop Shop | The Docks | `garage` | Services / no starter retail stock |
| Diamond Pawn | The Docks | `pawn` | Dead Drop Parcel, Lockpick Set, Switchblade, Burner Phone |
| The Velvet Room | The Foundry | `backroom` | Kush Seeds, Kush, Molly, Pepsi, Blue Sky Meth |
| Continental Armory | The Docks | `armory` | Chrome 9mm, Sawed-Off Shotgun, Ballistic Vest, Blockguard Coat, Blockguard Wrist Wraps, Brass Regent, Midnight Compact, Iron Sentinel, Nightwatch Carbine |
| Street Market | Downtown | `street-market` | Services / no starter retail stock |
| Gilded Luxury | Downtown | `gilded` | Steel Watch, Gold Watch, Gold Chain, Signet Ring, Leather Purse, Designer Handbag, Pearl Necklace, Gemstone Earrings, Silk Clutch, Boutique Sunglasses |

| Motor Row | Assigned at room creation | `dealership` | Compact, SUV, luxury sedan, sports car |
| Iron District Gym | Downtown | `gym` | Conditioning training |

![Motor Row](../../assets/businesses/dealership.webp)

Motor Row's district varies by room but does not move after restart. Check `cars` to find it.

## Properties

| # | Property | District | Base value | Rent/hour | Level |
| --- | --- | --- | --- | --- | --- |
| 1 | Market Loft | Little Italy | 650 | 24 | 2 |
| 2 | Harbour Storage Unit | The Docks | 950 | 36 | 2 |
| 3 | Civic Office Suite | Downtown | 1600 | 60 | 3 |
| 4 | Foundry Workshop Unit | The Foundry | 2300 | 85 | 4 |

See [Property and trade](Property-and-Trade.md) for vaults, mortgage, pawn and marketplace rules.
