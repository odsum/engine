# Careers, skills and gigs

[Wiki home](Home.md) · [Getting started](Getting-Started.md) · [City guide](City-Guide.md) · [Items](Items.md) · [Characters](Characters.md) · [Careers & gigs](Careers-and-Gigs.md) · [Commands](Commands.md)

> Default starter content, generated from database migrations. Live worlds may change prices, stock, codes, character locations and settings. Trust the live game panel or command reply for current values.

There is no single path to power. Take a lawful career, build investments, work creative gigs, pursue the fictional underground economy, or campaign for city leadership.

## Jobs

| Job | Key | Type | Base pay | LV | Skill |
| --- | --- | --- | --- | --- | --- |
| Mule / Courier | courier | contract | 40 | 1 | logistics |
| Front Cashier | clerk | shift | 50 | 1 | service |
| Chop Shop Tech | mechanic | hourly | 70 | 2 | mechanical |
| Chem Professor | teacher | teacher | 80 | 3 | education |
| Dirty Beat Cop | police | police | 75 | 2 | policing |
| Club DJ | dj | contract | 55 | 1 | creative |
| Graphic Designer | designer | self_employed | 55 | 1 | creative |
| City Reporter | reporter | contract | 55 | 1 | communication |
| Kitchen Chef | chef | shift | 55 | 1 | hospitality |
| Software Developer | developer | contract | 75 | 2 | technology |
| Community Medic | medic | shift | 75 | 2 | healthcare |
| Small Business Manager | entrepreneur | self_employed | 75 | 2 | commerce |
| Creative Producer | producer | contract | 75 | 2 | creative |
| City Councillor | politician | appointment | 75 | 2 | civic |
| Street Plug | dealer | dealer | 0 | 2 | street_trade |

## Skills

The five skill levels begin at 0, 30, 90, 180 and 300 skill XP. Work and related activities grow skills; the academy charges 25 credits per session and grants 15 skill XP by default.

| Skill | Key | Academy |
| --- | --- | --- |
| Growing | growing | Activity / see academy |
| Street Trade | street_trade | Activity / see academy |
| Creative Arts | creative | Yes |
| Communication | communication | Yes |
| Technology | technology | Yes |
| Hospitality | hospitality | Yes |
| Healthcare | healthcare | Yes |
| Logistics | logistics | Yes |
| Customer Service | service | Yes |
| Mechanics | mechanical | Yes |
| Education | education | Yes |
| Policing | policing | Activity / see academy |
| Civic Leadership | civic | Yes |
| Business Management | commerce | Yes |
| Streetwise | streetwise | Activity / see academy |
| Conditioning | conditioning | Yes |

## Gig templates

Up to 3 available gigs per district by default. Offer numbers are generated and reused (1–100); always use the number on the current board rather than a template number. NPC contact location controls where a gig is available.

| Template | Contact | Destination | Supplies | Reward | XP | LV |
| --- | --- | --- | --- | --- | --- | --- |
| Morning Sit-Down | Mama Rosalia | Satriale's Diner | 3 × Double Espresso | 90 | 60 | 1 |
| Midnight VIN Swap | Vince "The Wrench" | Vince's Chop Shop | 2 × Stolen Car Parts | 150 | 90 | 1 |
| No-Name Courier | Gus "The Broker" | The Velvet Room | 1 × Dead Drop Parcel | 260 | 120 | 2 |
| After-Hours Pack | Doc Heisenberg | Diamond Pawn | 3 × Kush | 220 | 110 | 2 |
| Suit Up the Crew | Mae "The Tailor" | Vince's Chop Shop | 1 × Kevlar Trench | 240 | 100 | 2 |
| Block Party Poster | Mae "The Tailor" | Diamond Pawn | None | 65 | 35 | 1 |
| Diner DJ Set | Mama Rosalia | Satriale's Diner | None | 65 | 35 | 1 |
| Neighbourhood Feature | Sal the Clerk | Sal's Bodega | None | 60 | 35 | 1 |
| Lunch Rush | Mama Rosalia | Satriale's Diner | None | 60 | 35 | 1 |
| Fix the Till | Vince "The Wrench" | Vince's Chop Shop | None | 90 | 45 | 2 |
| Downtown Dispatch | Dee the Mule | Satriale's Diner | None | 60 | 35 | 1 |
| Office Errand | Dee the Mule | First Vale Bank | None | 55 | 35 | 1 |
| Inventory Check | Gus "The Broker" | Ironworks Supply | None | 65 | 40 | 1 |
| White Christmas | Gus "The Broker" | Satriale's Diner | 2 × Pepsi | 540 | 180 | 3 |
| The Crown’s Audience | Dante "The Crown" Moretti | Sal's Bodega | None | 220 | 115 | 5 |
| El Rey’s Accord | Rafael "El Rey" Varela | Vince's Chop Shop | None | 300 | 150 | 7 |

## City leadership

City rankings track character XP and skill champions. Check `$ranks`, `$career`, `$event`, `$election`. Councillors can campaign for mayor; eligible players vote privately each weekly round.


## Training and territory

The Iron District Gym improves conditioning. The default session costs 15 credits
and grants 18 skill XP with a 180-second cooldown. Dealers have a trade bonus
and crews may establish a local territory through repeated deals. Rivals may trigger
bounded crew confrontations, subject to victim protections.
