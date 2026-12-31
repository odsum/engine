# Command reference

[Wiki home](Home.md) · [Getting started](Getting-Started.md) · [City guide](City-Guide.md) · [Items](Items.md) · [Characters](Characters.md) · [Careers & gigs](Careers-and-Gigs.md) · [Commands](Commands.md)

> Default starter content, generated from database migrations. Live worlds may change prices, stock, codes, character locations and settings. Trust the live game panel or command reply for current values.

Examples use **$**. Replace it with the configured room or extension command prefix. Angle brackets are required parameters; square brackets are optional, and neither bracket is typed. Quoting a multiword target is supported. The player panel runs the same actions.

**Join:** `$join` or `$hustle` starts onboarding if you are not registered. Use `$help` or `$help full` for live usage.

## Help

| Command | Other aliases | Purpose |
| --- | --- | --- |
| `$help` | — | Quick start guide |
| `$help full` | — | List commands |

## Profile

| Command | Other aliases | Purpose |
| --- | --- | --- |
| `$profile` | `$me` | Your character |

## Inventory

| Command | Other aliases | Purpose |
| --- | --- | --- |
| `$inventory` | `$inv`, `$bag`, `$bags` | Your items |

## City

| Command | Other aliases | Purpose |
| --- | --- | --- |
| `$map` | — | Districts |
| `$news` | — | Recent city news |
| `$look` | — | Who and what is here |
| `$travel <district>` | `$go` | Move district |

## Power

| Command | Other aliases | Purpose |
| --- | --- | --- |
| `$ranks` | `$leaderboard` | City XP leaderboard and career champions |
| `$career` | — | Your city rank and strongest skills |
| `$event` | — | Current city opportunity |
| `$challenge` | — | Complete the current city opportunity |
| `$election` | — | Current candidates and elected mayor |
| `$campaign` | — | Run for mayor (City Councillor) |
| `$vote <candidate>` | — | Cast a private election ballot |

## Npc

| Command | Other aliases | Purpose |
| --- | --- | --- |
| `$talk <target>` | — | Talk to a local NPC and build rapport |

## Shop

| Command | Other aliases | Purpose |
| --- | --- | --- |
| `$shop` | — | Goods here |
| `$buy <item> [quantity]` | — | Buy an item |
| `$pawn <item> [quantity]` | `$shop sell` | Pawn an item at a trading shop, Diamond Pawn or Street Market |

## Market

| Command | Other aliases | Purpose |
| --- | --- | --- |
| `$market [page]` | `$street market` | Downtown Street Market · used player goods |
| `$sell <item> <price> [quantity]` | `$market sell` | List one item for a price at Street Market |
| `$market buy <offer_id>` | `$buy listing` | Buy a player listing |
| `$market take <item> [max_price]` | — | Quick-buy lowest price item, random seller on ties |
| `$market cancel <offer_id>` | `$unsell` | Remove your listing |

## Trade

| Command | Other aliases | Purpose |
| --- | --- | --- |
| `$gift item <target> <item>` | — | Give an item to another player |
| `$gift <target> <amount>` | — | Give cash to another player |
| `$transfer <target> <amount>` | `$bank transfer` | Transfer bank funds to another player |

## Item

| Command | Other aliases | Purpose |
| --- | --- | --- |
| `$use <item>` | — | Use an item |

## Bank

| Command | Other aliases | Purpose |
| --- | --- | --- |
| `$bank` | — | Your bank and wallet balance |
| `$bank deposit <amount>` | `$deposit` | Bank cash |
| `$bank withdraw <amount>` | `$withdraw` | Take cash out |

## Gear

| Command | Other aliases | Purpose |
| --- | --- | --- |
| `$weapons` | `$gear` | Your equipment |
| `$equip <item>` | — | Equip an item |
| `$unequip <slot>` | — | Unequip by slot, item name or shortcut |
| `$repair <item>` | — | Repair equipment |
| `$upgrade <upgrade> <item>` | — | grip, reinforced or lining |
| `$licence` | `$license` | Firearm licence (downtown) |

## Street

| Command | Other aliases | Purpose |
| --- | --- | --- |
| `$prices` | — | Street prices |
| `$deal <item> [quantity]` | — | Sell on the street (dealers) |

## Skills

| Command | Other aliases | Purpose |
| --- | --- | --- |
| `$skills` | — | Your skill levels |

## Training

| Command | Other aliases | Purpose |
| --- | --- | --- |
| `$academy` | — | Community workshops |
| `$train <skill>` | — | Build a skill at a workshop |

## Estate

| Command | Other aliases | Purpose |
| --- | --- | --- |
| `$properties` | `$property`, `$estate` | Your property portfolio |
| `$property buy <property_id>` | — | Purchase a local property unit using your bank balance |
| `$property mortgage <property_id>` | — | Buy property with a down payment and a rent-serviced mortgage |
| `$property pay <property_id> <amount>` | — | Pay down mortgage from bank |
| `$home status` | `$vault` | Your home, all property vaults and capacity, bag, equipment and recent incidents |
| `$home [property_id]` | — | Choose an owned home base without moving existing vault items, or open its dashboard |
| `$home security` | — | Check home security, alarm and police detail |
| `$home alarm` | — | Install a permanent alarm at your selected home |
| `$home police` | `$home patrol` | Hire a temporary NPC police detail for your selected home |
| `$home go` | — | Travel to your home district |
| `$vault deposit <amount>` | — | Move wallet cash to the home vault |
| `$vault withdraw <amount>` | — | Take cash from the home vault |
| `$vault store <item>` | — | Store unequipped luxury, weapon or armour at a local owned property; overflow to other vaults |
| `$vault take <item>` | — | Retrieve stored gear or luxury from its property district if bag space permits |
| `$property collect` | — | Collect earned rent into your bank |
| `$property sell <property_id>` | — | Sell your deed and collect pending rent |

## Hospital

| Command | Other aliases | Purpose |
| --- | --- | --- |
| `$hospital` | — | Check recovery countdown |
| `$hospital treat <item>` | `$treat` | Use a medical item to shorten recovery once |

## Police

| Command | Other aliases | Purpose |
| --- | --- | --- |
| `$court` | — | Check jail or court hearing status |
| `$search <target>` | — | Search a suspect (police) |
| `$bail` | — | Pay your way out of jail |
| `$cases` | — | Open cases (police) |
| `$investigate <case_id>` | — | Work a case (police) |
| `$patrol <case_id>` | — | Follow up a case (police) |
| `$arrest <target>` | — | Arrest someone here (police) |

## Grow

| Command | Other aliases | Purpose |
| --- | --- | --- |
| `$grow` | `$grow status` | Your virtual grow plots |
| `$grow start <quantity>` | — | Buy missing game seeds and plant |
| `$plant <quantity>` | `$grow plant` | Start game grow plots |
| `$harvest <plot>` | `$grow harvest` | Collect a ready game plot |
| `$grow abandon <plot>` | — | Discard one of your game plots |

## Stash

| Command | Other aliases | Purpose |
| --- | --- | --- |
| `$stash` | — | Your stash |
| `$stash put <item> [quantity]` | — | Hide goods (dealers) |
| `$stash take <item> [quantity]` | — | Collect goods |

## Job

| Command | Other aliases | Purpose |
| --- | --- | --- |
| `$jobs` | — | Open jobs |
| `$apply <job>` | — | Take a job |
| `$work` | — | Work a shift |
| `$quit` | — | Leave your job |

## Hustle

| Command | Other aliases | Purpose |
| --- | --- | --- |
| `$hustle` | `$hustle list` | Missions |
| `$gig <mission_id>` | `$hustle run` | Finish a gig at its NPC contact (buys missing goods) |
| `$hustle accept <mission_id>` | `$accept` | Accept a mission |
| `$hustle complete <mission_id>` | `$deliver` | Complete a mission |

## Crime

| Command | Other aliases | Purpose |
| --- | --- | --- |
| `$fight <target>` | — | Attack someone here |
| `$mug <target>` | `$rob` | Rob someone here |
| `$steal` | — | Shoplift here |

## Heist

| Command | Other aliases | Purpose |
| --- | --- | --- |
| `$heist house <target>` | — | Raid a player home in this district |
| `$heist business <target>` | — | Raid a local business |
| `$heist <target>` | — | Raid a player home or local business by name |
| `$heist plan` | — | Plan a bank job |
| `$heist join` | — | Join the bank job |
| `$heist go` | — | Run the bank job |

## Crew

| Command | Other aliases | Purpose |
| --- | --- | --- |
| `$crew create <name>` | — | Found a crew |
| `$crew invite <player>` | — | Invite a player |
| `$crew join <name>` | — | Accept an invite |
| `$crew leave` | — | Leave your crew |
| `$crew kick <player>` | — | Remove a member |
| `$crew` | `$crew info` | Your crew |
| `$crew donate <amount>` | — | Add to crew funds |
| `$crew withdraw <amount>` | — | Take crew funds |


## City expansion

Use your configured command prefix.

- `cars` / `garage` — find Motor Row, browse vehicles, see your garage.
- `car buy 60` — purchase while at the dealership; requires an owned home.
- `car park 1` — move owned vehicle to your active home.
- `car sell 1` — sell an owned car for the configured resale value.
- `heist @name car 1` — fictional vehicle encounter; normal crime protections apply.
- `gym` — train conditioning in Downtown.
