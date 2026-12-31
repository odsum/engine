# NSSGames — HU$TLE City engine

A persistent multiplayer text RPG. The Node.js engine owns the game rules, database,
economy and private/public replies. [DAYZVIEW](https://github.com/odsum/dayzview)
connects it to StumbleChat; each room is a city in the shared StumbleChat world.

This edition pairs with DAYZVIEW **0.19.1 — Resident Goals** (migrations through 028).

Back up PostgreSQL before restarting. The normal server startup applies migration 028, which adds a friend-warning setting and a recent-release index. Existing overrides are preserved.

Read [Resident goals](docs/wiki/Characters.md#goals-and-setbacks) for career paths, local allies, territorial losses and post-jail recovery.

NPCs use relationships to choose allies and avoid robbing friends. Proximity, district security and equipped gear affect encounters. A mobile patrol follows eligible cases after the first minute. The usual arrest chance and suspicion rules still apply.

The News panel requests up to 60 public stories from the current city over the past 48 hours. Personal alerts stay separate.

![HU$TLE City — NSS Presents: Mo’ Money Mo’ Problems](assets/ui/title-screen.png)

## Game wiki

[HU$TLE City Wiki](docs/wiki/Home.md) — the canonical guide to the city, characters, items, careers, economy, law and commands.

## 1. Choose how to play

| Mode | Requirements | Where replies appear |
| --- | --- | --- |
| Terminal test | Engine + PostgreSQL | Simulated room and private output in the terminal |
| Regular DAYZVIEW player | Engine + extension + signed-in StumbleChat account | Personal game cards; native room remains usable |
| DAYZVIEW room host | Engine + extension + a neutral signed-in host + unique room key | Host's city dashboard; native room chat and PMs for other players |
| Native chat player | An active host in the room + signed-in StumbleChat account | Public chat and private messages; no extension needed |

Use one hosting tab per room. A host is not a player while the bot lease is active.

## 2. Install and run the engine

Requirements: Node.js 22.6 or newer (Node 22 LTS recommended), npm, PostgreSQL 15+.
Docker Compose is optional; the supplied compose file uses PostgreSQL 17 and
runs the database only, not the Node server.

```sh
git clone https://github.com/odsum/engine.git
cd engine
npm ci
cp .env.example .env
```

If you already run PostgreSQL, skip the Compose commands and use your existing
database and credentials. For a fresh local Compose deployment, change
`POSTGRES_PASSWORD` in `docker-compose.yaml` before creating its volume,
and preferably bind database port to `127.0.0.1:5432:5432`. Then run:

```sh
docker compose up -d postgres
docker compose exec postgres pg_isready -U appuser -d appdb
```

Edit the project-root `.env` to match the database:

```dotenv
PGHOST=127.0.0.1
PGPORT=5432
PGDATABASE=appdb
PGUSER=appuser
PGPASSWORD=REPLACE_WITH_MATCHING_PASSWORD
HOST=127.0.0.1
PORT=8787
BOT_ROOM_KEYS={}
```

Use your actual database password, not the placeholder. An existing PostgreSQL
volume retains its initialized credentials; editing Compose alone will not change
its password. Never commit `.env`; restrict access (e.g. `chmod 600 .env`).

```sh
npm run serve
# In another terminal:
curl http://127.0.0.1:8787/v1/health
```

Expected health reply: `{"ok":true}`. The server automatically runs pending
SQL migrations from `db/` before listening. Restart the engine after updates.
Migration `006_grower_skills.sql` adds skill and plot tables and missing seed
inventory to existing cities; it does not reset existing characters. Back up
your DB before upgrading. Do not delete its volume or reimport the initial SQL.

Both `npm run serve` and `npm run play` load the project's `.env`. Exported
shell variables take precedence, even if stale or empty. If Kitty/another
terminal has different exports, use the project file consistently and clear
stale variables before restarting (for example `unset BOT_ROOM_KEYS`). A
SCRAM password error usually means PG credentials are missing or mismatched.

For a remote deployment, use a reachable HTTPS reverse proxy, forward the
Authorization header and all /v1/ routes, restrict access to PostgreSQL, and
apply appropriate API rate limits. Loopback URLs work only on the same machine
as the browser; use the actual public HTTPS engine URL for remote players.
Run one engine process: leases and presence are currently in memory.

## 3. Terminal test (no browser)

Use a separate test database if you do not want test data in your live DB.

```sh
GAME_PREFIX='!' npm run play
```

Type lines into the terminal under a simulated username:

```text
alice: !join Alice
alice: !look
alice: !help
alice: !hustle
bob: !join Bob
bob: !jobs
```

Use Ctrl+D to exit. Console players use the separate console world/provider,
not live StumbleChat identities. Migrations still run against the configured DB.

## 4. Regular play with DAYZVIEW

1. Clone [dayzview](https://github.com/odsum/dayzview), open `chrome://extensions`,
   enable Developer mode and **Load unpacked** the folder containing `manifest.json`.
2. Open a StumbleChat room with a signed-in account. Open the DAYZVIEW toolbar popup.
3. Enable **DAYZVIEW enabled**. Leave **Run as game bot** off. Set **Custom room view**
   on for the custom layout or off for native chat plus local game notices.
4. Under **Game server**, enter `http://127.0.0.1:8787` for a local engine or
   the deployed HTTPS address; press **Connect** and approve the host permission.
5. Reload the room. DAYZVIEW enters the city and attempts to join using your account.
   Try `look`, `help`, `hustle`. If not yet joined, use `join` or `hustle`; a registered StumbleChat account supplies the identity.
   The sidebar's player, work, market and notifications views use your own character.

The toolbar popup is the sole prefix editor. Command names below omit punctuation;
DAYZVIEW converts your chosen prefix to the engine's canonical syntax.
No room bot key is necessary for ordinary player mode.

## 5. Configure a room host

The engine must know the **exact normalized room slug**, e.g.
`newsecretsociety` from `/room/newsecretsociety`. Generate a separate secret
for each room:

```sh
openssl rand -hex 32
```

Put the private result in the engine's `.env` (replace the placeholder):

```dotenv
BOT_ROOM_KEYS='{"newsecretsociety":"REPLACE_WITH_GENERATED_ROOM_KEY"}'
```

Keys must be at least 32 characters; 64 hex characters are recommended.
Multiple rooms use one JSON object with distinct keys. Slugs normalize to
lowercase; key values remain case-sensitive. Restart `npm run serve`;
startup prints configured slugs, not keys.

Verify the engine directly in Bash without printing the secret:

```sh
read -rs -p 'Room key: ' KEY; echo
curl -i -X POST http://127.0.0.1:8787/v1/rooms/newsecretsociety/bot/authenticate \
  -H "Authorization: Bearer $KEY" \
  -H 'Content-Type: application/json' -d '{}'
unset KEY
```

A 200 confirms key authentication, not a live relay. A 401 means the request
did not authenticate: check exact slug, saved key, the serving process's env,
server URL, and proxy forwarding. If a key was posted publicly, rotate it.

In the DAYZVIEW toolbar:

1. Connect to the same game server. Set the command prefix you want players to use.
2. Under **Room bot**, enter the room slug and issued key; **Save bot settings**.
3. Enable **Run as game bot** and use **Verify saved room key**.
4. Sign in as a neutral host in that room. Reload the room and open the city operator sidebar.
   If the key is verified but the relay is inactive, press **Repair relay**.
5. Check that the relay is active, the room and host account match, and the dashboard
   displays city statistics, public player/NPC rosters and settings. Keep the hosting tab open.

From a **different** signed-in account in the room (no extension needed), send
any recognized command to receive the entry prompt, then `join` or `hustle` to create a character from your registered StumbleChat account. Use `hustle` to view gigs.
Prepend your configured prefix. Send a native test PM **from
the host to that consenting participant** to calibrate private-message transport;
confirm the relay reports public + private, then test `help full`, `me` and
`bank`. These return privately. A PM-originated request always replies by PM.

The host's dashboard never loads their player profile while hosting. It does
not return personal balances, bags, private news or command history. Native
PMs are visible to the neutral host account, so use a trusted host.
Private commands are blocked before mutation when native PMs are disabled or
unconfirmed; no secret reply falls back to the public room. Extension players
receive private data directly from the engine, not via the host.

Operator settings include accepting commands, public news, native PMs, and
public game invitations. The introduction and randomized 60–80 minute reminders
use the city name and the saved prefix. Conservative relay defaults: 180 UTF-8
bytes per message, at least 3 seconds between sends, 12 sends/minute, bounded
queue and command cooldowns. These are local safeguards, not verified site limits.
Long results are automatically sent in paced batches of up to three entries; no continuation command.

To play as the host account again, choose **Stop hosting & return to player
mode** or switch off **Run as game bot**. The existing player token and
character are preserved. If stopping could not reach the engine, allow the
90-second lease to expire. Other rooms remain observers while hosting is enabled.

## 6. Grower career and skill progression

The Street Plug (dealer) job unlocks at **character level 2**. All production,
timing, quantities and prices are abstract fictional game mechanics.

Earn character XP from regular missions first. When eligible:

| Game command | Action |
| --- | --- |
| `apply dealer` | Enter the Street Plug career (quit another job first) |
| `go industrial`, `shop` | Visit The Velvet Room dealer shop |
| `buy seeds 1` | Buy virtual Kush Seeds (25 game credits each by default) |
| `plant 1` | Spend a seed to start a virtual plot in that district |
| `grow` | List your plot IDs, virtual readiness, location, and Growing skill |
| `harvest <plot>` | Claim a ready plot's Kush while in its district |
| `deal greenleaf 2` | Sell existing game inventory into the dealer market (`weed` is an alias) |
| `skills` | See Growing and Street Trade levels and skill XP |
| `grow abandon <plot>` | Remove your plot and free its slot, without a refund |

Aliases: `grow status`, `grow plant 1`, `grow harvest <plot>`.
Default plot timer: 600 seconds of real elapsed **game time**, configurable with
`growCycleSeconds` in `worlds.config`. Progress and readiness persist over
disconnects/restarts; plot inventory is awarded only once on harvest.
Harvest grants 15 Growing XP per plot. Successful dealer sales grant
5 Street Trade XP per unit, including existing purchased inventory.
Skill XP is independent of character XP.

| Skill level | Cumulative skill XP | Growing plot capacity | Virtual yield per new plot | Street Trade sale bonus |
| --- | ---: | ---: | ---: | ---: |
| 1 | 0 | 1 | 2 | 0% |
| 2 | 30 | 2 | 2 | 5% |
| 3 | 90 | 3 | 3 | 10% |
| 4 | 180 | 4 | 3 | 15% |
| 5 | 300 | 5 | 4 | 20% |

New plots use the skill level at planting; sale bonuses use the level before
that sale. Existing market demand, inventory capacity, wallet ledger and heat
rules still apply. The new skill and plot replies, seed purchase and sales are
personal results (PM in host mode). Set `substancesEnabled: false` in the
world config to switch off buying seeds, planting, harvesting and dealer sales.
Players can still view/abandon plots to free slots. Police recruitment requires
no active grow plots. DAYZVIEW 0.17.10 includes Growing and Skills controls in
the player panel and Market, and a harvest shortcut for ready local plots.

## 7. More commands and game configuration

Start with `help`, `jobs`, `apply dj`, `work`, or `hustle` → `gig <id>`. Manual accept, buy, travel and deliver remain optional. Other systems: jobs and wages, bank and bag,
NPC and player police, wanted levels, jail and bail, crews and heists,
weapon/equipment durability, licences, repairs and fictional item effects.
Use `help` for current commands and syntax.

### PostgreSQL is the content authority (migration 014)

The engine interprets rules, validates actions, and performs transactions. It no
longer seeds or resolves the live catalogue from `src/content.ts`. That file
is a historical fixture for tests and for generating the extension's offline
art registry. It is not a settings file. `src/config.ts` supplies safe
installation fallbacks and the settings type; persisted values in
`worlds.config` override them. Migration 014 fills missing defaults for
existing worlds without replacing existing overrides.

| Configuration | Database authority | Scope |
| --- | --- | --- |
| Rules, prices of services, cooldowns, jail/hospital, training, gig slots, rent cap/resale | `worlds.config` (JSONB) | World |
| Item keys, display names, shortcuts, base values, equipment effects | `items` | World |
| Actual shop prices and stock | `business_inventory` | Shop |
| District names, shortcuts, security, bail multiplier | `districts` | City |
| Shops and bank definitions | `businesses`, `bank_locations` | City |
| Careers, wages, level, skill and shift descriptions | `job_definitions` and its `config` | World |
| NPC names, roles, artwork key and location | `characters` (NPC accounts only) | City |
| Gig templates, contacts, rewards | `hustle_templates` | City via destination |
| Academy availability, skill titles/order | `skill_definitions` | World |
| Property types, prices, rent, unlock level | `property_definitions` | World |
| Player-owned property/rent cursor | `property_deeds` | Player and city |
| Initial layouts/content for new worlds and cities | `game_blueprints.payload` | Installation |

New city provisioning clones the default blueprint from PostgreSQL and shared
world definitions. Repeated seed/start calls skip already-provisioned cities:
they do not restore removed stock or deleted records, override names, or re-arm
NPCs. Changes to the blueprint affect future provisioning, not existing cities.
World-level item and job changes apply across rooms in that world. Existing
deeds keep their purchased price and rent snapshot. Disable properties instead
of deleting them so existing owners can sell; existing active gigs retain
their mission rewards. Newly issued offers use the latest template. Existing
jobs remain available to current employees even if new applications are disabled.

See [database settings](DATABASE_SETTINGS.md) for example edits, migration
behavior and the proposed operator settings authorization boundary.

## 8. HTTP API and adapters

| Method / endpoint | Purpose |
| --- | --- |
| GET /v1/health | Health check |
| POST /v1/players | Claim a username, receive a player token |
| POST /v1/rooms/:room/enter | Enter/register a city (player token) |
| POST /v1/rooms/:room/commands | Submit `{messageId,text}` (player token) |
| GET /v1/rooms/:room/events?after=0 | Player-visible event cursor |
| GET /v1/rooms/:room/catalog | Active player seat: read-only public city catalogue |
| POST /v1/rooms/:room/leave | Release player presence |
| POST /v1/rooms/:room/bot/authenticate | Verify room key using empty JSON |
| POST /v1/rooms/:room/bot/start | Acquire lease with `{instance,operator}` |
| POST /v1/rooms/:room/bot/command | Relay a command with `{instance,username,messageId,text,publicOnly}` |
| POST /v1/rooms/:room/bot/events | Poll with `{instance,after,online}`; read-only dashboard via `{instance,dashboardOnly:true}` |
| POST or GET /v1/rooms/:room/bot/dashboard | Authenticated read-only snapshot (POST empty JSON) |
| POST /v1/rooms/:room/bot/stop | Release matching lease |

Player and bot tokens are separate Bearer credentials. Bot commands receive
explicit reply audience (`private`), not a public-by-default reply. Dashboard
reads do not activate a bot, enter a character or consume events. The dashboard
is rate-limited independently (20/minute/room). Player replies may carry
stable presentation keys, never arbitrary artwork URLs.

For another chat adapter, see `src/play.ts`: authenticate real platform account
IDs, call `handleMessage` with stable message IDs, deliver events to their
specified audiences, and run `tick` periodically. Never derive identities from
command text.

Limitations: the direct token registration is first-claim and is not proof of
StumbleChat account ownership. Bot-first accounts are reserved and require
verified linking/administrator migration before direct play. Use a controlled
community deployment; no public-scale registration protections or verified
cross-platform account linking are implemented yet. Events are best effort
(at-least-once); presence is in memory and leases expire after 90 seconds.

## 9. Tests

Offline checks (no database required):

```sh
node --experimental-strip-types --test test/grower.test.ts test/presentation.test.ts test/relay-policy.test.ts test/bot-api.test.ts
```

Full integration tests require a running PostgreSQL instance and a user that
may create/drop test databases. Test files use exported PG connection variables,
not the project .env loader; set test database credentials in the test shell.

```sh
npm test
```

Run the DAYZVIEW tests in its own repo with `node --test tests/*.test.cjs`.
For a live acceptance test, repeat the two-account host test in section 5
and verify that private career commands do not appear in public chat.


## Living city gameplay (DAYZVIEW 0.17.17)

The first playable loops from the original urban-city blueprint are deliberately
short. All money, skills, time and outcomes remain server-side. Examples use
the engine's canonical wire notation internally; DAYZVIEW translates the configured chat prefix. The displayed commands below are bare names.

| Play style | Short loop |
| --- | --- |
| Employment | `jobs` → `apply dj` → `work` (repeat after cooldown) |
| Creative side gigs | `hustle` → `gig 42` (use the listed ID, not necessarily 42) |
| NPC contacts | `look` → `talk Mama Rosalia` → `gig ID` |
| Police career | `cases` → `patrol ID` (follow up once more if evidence is initially insufficient) |
| Virtual grow production | Once a dealer at the grow shop: `grow start 1` → `harvest ID` when ready → `deal greenleaf QTY` |
| City activity | `news` (five recent public headlines); `me`, `skills` and `bank` remain personal |

**Gigs.** The shortcut reserves and completes a mission atomically, using held
items first and buying only missing stock from an open business in the same
city at its actual price. The character remains in their current district.
It charges the real supply cost, rejects unprofitable or unavailable supplies,
and preserves eligibility, inventory, dealer/police restrictions, the active
mission cap, XP and exactly-once rewards. The default quick-gig cooldown is 90
seconds. Full manual delivery is still supported. New item-free gigs:
poster design, DJ set, local reporting, kitchen shift and tech support.

**Careers and skills.** Club DJ, graphic designer, city reporter, kitchen chef,
software developer and community medic join the existing job list. An
application for a different eligible job automatically ends the previous job;
failed applications keep it. Work and gigs grant persistent skill XP; shared
skills survive career changes, unlock up to five levels, and give up to a 20%
bonus on job wages. Police arrests also build policing skill. Growing and
street trade retain their existing progression.

**NPCs.** NPC crooks may move within a city and attempt to rob actual NPCs or
players. Robberies use wallet-to-wallet ledger transfers and open police cases.
NPC police investigate and arrest suspects, including NPC criminals; player
officers may work the same cases. A public event names the incident, while
the victim's exact loss and arrest details stay in private events. New players
get three minutes of protection from random NPC robbery. Only players with
recent successful game mutations (last five minutes) and current HTTP room
presence are eligible for robbery; active room hosts and offline players are
excluded. Police may pursue active suspected players irrespective of robbery
protection. A victim gets ten minutes between NPC attempts. Loss is at most
20 credits or 10% of wallet cash, whichever is lower. Banked money is never
taken by an NPC robbery. NPC encounters are limited to one cycle per city per
minute by default; simulation is scoped to active rooms. Existing world
config can override `npcCycleSeconds`, `npcCrimeChance`, `npcArrestChance`,
`npcPlayerTargetChance`, `npcRecentSeconds`, `npcNewPlayerGraceSeconds`,
`npcVictimCooldownSeconds`, `npcLossCap`, `npcLossPercent`,
`gigCooldownSeconds` and `careerSkillXp`.

**Upgrade.** Back up PostgreSQL, then update the engine source and restart
`npm run serve`. The new additive migration `db/007_living_city.sql`
backfills jobs and gig templates in existing cities and adds activity timing;
it does not reset characters, wallet balances, skills or plots. Restart
DAYZVIEW on 0.17.18 as well. Tests: `npm test` requires a real PostgreSQL
instance with permissions to create temporary test databases. Do not run
tests against a production-only database account.

At this historical release, property, business ownership, elections and stock-market
systems were deferred. See later release sections for implemented civic and real-estate systems.

## 0.17.18 — City power and civic leadership

All command names below are unprefixed; use the toolbar popup's selected prefix
when typing in chat. The engine keeps its existing wire protocol for older
adapters. The console adapter independently accepts `GAME_PREFIX` for local
testing. No server-side prefix configuration is required for DAYZVIEW.

| Goal | Short gameplay loop |
| --- | --- |
| City Boss | `ranks` — top five by total character XP, with equal XP sharing rank |
| Personal progression | `career` — current city rank, job and strongest skills |
| Skill champion | `skills`, `work` or `gig ID` — independent career skill progress |
| Community opportunities | `event` → `challenge` (one per character per 30-minute window, fixed 45 XP, 1 reputation and 12–18 skill XP) |
| Business/creative | At level 2, `apply entrepreneur` or `apply producer` → `work` |
| Streetwise | Successful NPC encounters and shop theft earn bounded XP; successful heists train Streetwise |
| Politics | At level 2, `apply politician` → `work` to train Civic Leadership |
| Election | As councillor, `campaign`; established level 2 players use `election` → `vote NAME` |

Events rotate by city and are optional; no purchase, streak, randomized payout,
or penalty for missing a window. Election rounds begin Mondays at 00:00 UTC.
One candidacy and one vote per character per weekly round across cities, no self-votes, no voting
rewards. The previous round's unique highest vote-getter becomes honorary
Mayor; ties and zero ballots leave the title vacant. No moderation, money
or police powers are granted. NPCs do not rank or vote; active host accounts are excluded from current rankings and candidacy lists. Street-crime XP shares a 120-second reward cooldown; PvP fights and muggings do not award progression, preventing direct PvP XP farming. The public board lists
in-game names, XP, level, job and skill champions; ballots, personal career
details, finances and inventory remain private. Native bot PMs can be read by
the host; players with no PM transport cannot cast a private ballot.

DAYZVIEW's player side panel now has a Power section, with action buttons
for events and elections. The operator dashboard displays public rankings and
election candidates; the prefix is edited only in the popup. Ordinary chat
still uses the native transport in both layouts. The floating message dock
no longer contains game shortcut buttons; game actions are in the side menus.


## 0.17.19 — District contacts and Mo’ Money Mo’ Problems

Each district has up to three available gigs, generated from active NPC bosses
currently in that district. Available offers rotate; accepted missions are
preserved. Downtown has two additional contacts' gigs, and the inventory
check adds an item-free job. Travel to the contact district before accepting
or running a gig. Use your configured prefix with `hustle`, `go downtown`
and `gig ID`; the player UI also provides the travel and gig buttons.
Remote districts can show available counts, not remote mission IDs.

Every 250 carried credits increases NPC target weight by one, capped at three.
A high-risk wallet also modestly increases the chance that an eligible
active player is chosen instead of an NPC. Banked credits are excluded.
Existing grace, cooldowns, loss caps, and active-player rules still apply.
NPC patrol suspicion updates now use explicit integer parameter types.

Back up the database and restart the engine normally. Migration
`db/009_district_gigs.sql` adds templates to existing cities without a reset.


## 0.17.20 — HU$TLE City

The matching DAYZVIEW client uses the new HU$TLE City splash and wordmark.
The engine now exposes structured local people, gig details and remote district
counts so the player panel can refresh its live board after actions.

### Sentencing and repeat offences

Migration `db/010_repeat_sentences.sql` keeps existing sentences, records
the bail amount at sentencing, and tracks recent offences. Back up the database
and restart the engine normally; the migration runs automatically.

| Setting (world configuration) | Default |
| --- | --- |
| `jailSecondsPerStar` | 90 seconds |
| `jailRepeatWindowDays` | 7 days |
| `jailRepeatPercent` | 50% additional base time per prior offence |
| `jailRepeatMaxSteps` | 3 prior offences |
| `jailMaxSeconds` | 1200 seconds (20 minutes) |

A one-star arrest without contraband lasts 90, 135, 180 or 225 seconds
depending on recent prior offences. More stars and confiscated item types
increase the base sentence; the configured cap bounds it. Bail counts as a
completed sentence for repeat-offender history, and its price is fixed when
the sentence starts. Expired records release the character during a game
request or the heartbeat, without requiring a reload or another bail payment.
Existing world-specific overrides are respected.

### Deep acceptance test

Run the standard suite against an isolated PostgreSQL instance using a database
role permitted to create/drop test databases. Do **not** point it at production.

```sh
npm ci
PGHOST=127.0.0.1 PGPORT=5432 PGUSER=your_test_role npm test
```

The optional browser test also loads the matching DAYZVIEW source and uses
Playwright with a Chromium executable. It exercises the real HTTP engine and
database from the real panel scripts, simulating only Chrome's extension APIs:

```sh
DAYZVIEW_SOURCE=/path/to/dayzview \
DAYZVIEW_TEST_CHROMIUM=/path/to/chromium \
PGHOST=127.0.0.1 PGPORT=5432 PGUSER=your_test_role npm test
```

Playwright must be available to Node's module resolver; install it in the test
environment if needed. The acceptance test uses accelerated cooldown/rate
settings in its isolated world; the standard suite covers the real rate limits
and gameplay constraints.

### Native room relay vs extension player mode (0.17.21)
- Native bot: automatic city news is controlled by its news toggle. Direct public gameplay commands remain available regardless of that setting. Personal commands require PM; a PM-origin request remains private. No unsolicited private-news fallback.
- Extension: commands and events use the authenticated API and the sidebar, not native PMs.
- The native bot now asks unregistered users to choose a character name via the configured prefix and `join <gamename>`, before creating credentials or character records. Numeric map/item shortcuts resolve to permanent content keys; gig IDs remain database codes.
- NPC autonomy advances one selected resident per city cycle (bounded probability); wallet/XP and organization membership are persisted. Criminals build toward founding crews using the ordinary creation fee; recruitment is limited and human invitations must be accepted. Existing offline/new player robbery protections still apply.

## 0.17.22 — Neighborhood economy, academy, hospital and court

These are original HU$TLE City mechanics. Use your selected popup prefix in
chat; examples below show the command names without a prefix.

| Command | Gameplay |
|---|---|
| `academy` | Review 12 workshops, skill levels and certification |
| `go 1`, then `train creative` | Travel Downtown, pay 25 wallet cash, gain 15 existing skill XP |
| `properties` | See all four properties and accrued rent in your city |
| `property buy 1` | Buy a unit using bank funds (minimum character level applies) |
| `property collect` | Collect all due rent in the current city into your bank |
| `property sell 1` | Sell at 75% of current market quote, settling debt, pending rent and vault |
| `hospital` | View recovery countdown |
| `treat 21` or `treat 4` | Use one Clinic Dressing or Trauma Kit to shorten a hospital stay |
| `court`, `bail` | Check hearing or bail status; pay bail when eligible |

Academy: the existing five skill levels remain authoritative. Courses use a
shared 180-second cooldown and stop awarding XP at certification (300 XP).
They do not award character/rank XP. Legal career skills improve existing
salary bonuses; Conditioning adds +1 attack and defence at skill level 3,
+2 at level 5. Normal jobs/gigs still advance relevant skills.

Real estate: one individual unit of each type per player per city (not a
competitive auction). Four original property types cost 650–2300; rent is
24–85 per completed real-time hour. Unclaimed rent stores at most six hours,
including offline time. A claim advances the cursor through all completed
hours, preserving the partial hour. There is no repeatable double claim.
Purchase, rent and resale settle through the transactional ledger.

Gear: shortcuts 20–25 add food, medical dressing and two equipment kits.
Blockguard (coat + wrist wraps) adds +2 defence while both slots are equipped
and usable. Shiftline (bag + boots) adds +5% work pay while complete, with
wear during shifts. Existing weapons, equipment condition and repair rules
continue to apply.

Hospital: a fight loser who is shot or whose health falls below 20 is admitted
for 100 seconds. Game mutations other than treatment are blocked until
automatic discharge (full health); status queries work. Clinic Dressing
reduces recovery by 25s and Trauma Kit by 40s, once per stay.

Court: minor bookings retain the existing sentence/bail choice. Fight,
bank robbery and high-wanted repeat cases await an automatic 90s hearing.
Evidence of at least 65/100 results in conviction; weaker cases are dismissed
with no fine and excluded from repeat-offence history. Time served is credited.
Bail is unavailable until a serious hearing concludes; conviction permits
bail or serving the remaining sentence. Existing arrest confiscation and
licence revocation still apply at booking. Rates are calculated from the
sentence, at 150 per 90-second block by default, multiplied by district:
Little Italy ×1, Downtown ×1.20, Docks ×1.10, Foundry ×1.15. The final
rounded bail price is stored at booking. Repeat sentences increase by 50%
per recent offence, with existing caps.

World settings: `trainingCooldownSeconds`, `trainingCost`,
`trainingSkillXp`, `hospitalSeconds`, `hospitalKnockoutHealth`,
`trialHearingSeconds`, `trialEvidenceThreshold`, existing bail/sentence
settings. Operator-mode personal replies stay private; DAYZVIEW displays
them in the player sidebar, and automatic public news follows the host's
city-news preference.

Upgrade: migrations 011–013 add kit slots/catalogue inventory, property deeds,
court fields and hospital stays. Back up the database before starting the
updated server. Rules and command tests run without PostgreSQL; the full
integration suite requires a disposable PostgreSQL server with permission
to create databases. Existing property and skill balances are not reset.

## 0.17.24 — Command UX, player dashboard and NPC memory

The command registry now supplies usage for unknown commands and malformed
arguments, including likely matches for misspellings, multiword command
families and common intentions. Suggestions never execute a command. The
room relay sends short syntax guidance privately when PM transport is
available; otherwise it may send only the non-personal usage hint publicly.
New bot players still choose a game name through the join prompt.

`GET /v1/rooms/:room/panel-state` provides a private, authenticated snapshot of
the active character, current district roster, inventory, and availability
facts. It is read-only and does not consume a command or perform an action.
The catalogue exposes the complete supported command directory, including join.
Room events include only public level data for requested visible usernames
in the authenticated city. Player balances and relationships are not exposed
to other players' camera badges.

Migration 015 persists directional NPC relationships. Friendly conversations,
completed gigs and accepted recruitment build trust; attempted muggings,
fights, searches and arrests can build hostility. The relationship persists
through reconnects and renames. NPCs prefer hostile rather than friendly
targets when making their simulated crime/recruitment choices. See
DATABASE_SETTINGS.md for the relationship configuration.


### Home, property market and security (0.17.25 / migration 016)

All command examples below omit the configured chat prefix; use the prefix selected in DAYZVIEW.
The first deed automatically becomes your home. Each city has one selected home, with a
separate cash vault, alarm installation and police-detail lease for every deed. Use the
Estate panel or these commands:

| Command | Action |
| --- | --- |
| `properties` | Live market prices, rent, equity, mortgage, home selection |
| `property buy 1` / `property mortgage 1` | Buy outright or finance with bank cash |
| `property pay 1 100` / `property collect` | Repay debt or collect rent (rent services loan first) |
| `home 3` | Select owned property #3 as your home |
| `home go` / `home status` | Travel to your base / view vault, bag, gear and last five security incidents |
| `vault deposit 100` / `vault withdraw 100` | Store or retrieve wallet cash at your home district |
| `home security` | View alarm and patrol status |
| `home alarm` | Install a permanent basic alarm (120 bank cash by default) |
| `home police` | Hire a 30-minute NPC police detail (100 bank cash by default) |
| `heist playername` / `heist house playername` | Attempt a player's selected home |
| `heist business grocery` | Attempt a local non-bank business |
| `heist plan` / `heist join` / `heist go` | Existing crew bank heist |

The daily quote is the same for everybody in a city/property type, with a default ±12% swing.
Mortgage defaults: 30% down, one-time 10% principal fee, no compounding interest.
Rent first repays debt with any remainder deposited in bank. Selling clears debt, collects
pending rent, and moves vault cash into bank; an insufficient shortfall prevents the sale.
Security is attached to a deed, not the character; switching homes does not move it.
Alarm and patrol purchases use bank funds remotely, are private and cannot be charged twice
while installed/active. A patrol expires automatically (no automatic renewal or billing).
Both reduce raid success and increase arrest chance; neither guarantees complete protection.
On sale, the security package ends without a separate refund.

Targeted raids are one-command simulated encounters with a level-2 minimum and shared heist
cooldown. Travel to the target district first. A home owner present in the home district can
resist; sleeping owners may resist through automatic simulation. In-room presence is obtained
from direct game connections and the authenticated host's room roster; standalone clients fall
back to recent gameplay. Sleeping-home cases carry 175% sentence severity by default and pass
through court. Home loss is capped at 20% of actual vault cash and 150 per attempt, with a
30-minute victim cooldown. No bank or bag theft, no PvP experience rewards. Business raids
have independent shop cooldowns and can transfer limited actual shop cash/stock.
All valid raid attempts create criminal records, cases and private incident history.
Live victim alerts go only to the owner (bot PM when available, local DAYZVIEW card otherwise);
offline players can review their saved security log on return. Public city news remains optional.

Backup PostgreSQL before upgrade; migration 016 adds data without resetting existing deeds.
See [database settings](DATABASE_SETTINGS.md) to tune security costs, duration and balance.


### Kingpins, arsenal & public camera presence (0.17.26 / migration 017)

Migration 017 expands the database blueprint and adds new merchandise and NPCs to existing cities. Existing names, prices, stock and accounts are preserved. New cities are seeded from the updated database blueprint.
Dante “The Crown” Moretti (LV 22, Little Italy) and Rafael “El Rey” Varela (LV 25, The Docks) start as rival leaders of The Crown Syndicate and Reyes International. Both recruit through the existing invitation and NPC relationship system, and each has a higher-level rotating gig. Celeste, Elias, Captain Vega and Rico add commerce, news, policing and street activity. Fictional weapons: Brass Regent, Midnight Compact, Iron Sentinel and Nightwatch Carbine (shortcuts 26–29).

Room events and bot event feeds now expose only public camera game data for eligible room player accounts: username, character name, level, health percentage, fictional district and character status. The authoritative command handlers still validate local fights/mugs and cooldowns. No private wallets, inventories or real-world location are included.

![Rafael — El Rey](assets/npcs/rafael-el-rey-varela.webp)
![Dante — The Crown](assets/npcs/dante-the-crown-moretti.webp)

### 0.17.32 — Street Market, transfers and short IDs (migration 018)

![Downtown Street Market](assets/businesses/street-market.webp)

Enter with `join` or `hustle`. A registered StumbleChat username is the stable identity; the current room nickname is the display name. Other commands provide onboarding guidance. A bot can PM first-time players a short welcome, the extension release URL and a one-time 30-minute link code. A native player can use `link` to renew their code, then enter it in DAYZVIEW's Game server settings. Older bot accounts reserved before migration 018 require verified administrator recovery; the migration deliberately does not make old credentials claimable by anyone who knows a username.

Examples below use `$` as an example configured prefix, not a fixed requirement. Use the existing catalogue item number or item name. The stable item code appears in the bag; a listing number is a separate short ID.

| Command | Action |
| --- | --- |
| `$go downtown` | Visit the Street Market |
| `$market` | See the city listing board (can browse remotely) |
| `$sell #3 420.22` | Reserve one bag item at 420 in-game cash |
| `$sell 3 420 2` | List two units of the same stack, at 420 each |
| `$market buy 22` | Buy one unit from listing 22 |
| `$market take 3 420` | Quick-buy item 3 at the lowest available price at or below 420; random seller among ties |
| `$market cancel 22` | Cancel your listing; unsold units stay in your bag |
| `$gift @ricky 50` | Direct wallet-to-wallet gift |
| `$transfer @ricky 100` | Direct bank-to-bank transfer |
| `$gift item @ricky 3` | Give a held item to another player |
| `$pawn 3` | Instant sale to a local shop carrying that item, at its buyback value |
| `$repair 3` / `$upgrade grip 3` | Repair or upgrade eligible equipment |

Market sales and purchases require the open Downtown Street Market. Direct gifts and transfers require a valid other active character in the same city. `@username` disambiguates matching nicknames; unambiguous names and nicknames also work. No real money is involved. Sellers keep their reserved stock until purchased, receive the full price in their wallet immediately, and can cancel unsold quantities. One unit is delivered per purchase; no separate claim step. Prices truncate to whole positive in-game currency. Equipped items must be unequipped before listing; reserved items cannot be given away, consumed, equipped, repaired or upgraded. Illegal goods, grow seeds and substances retain their separate dealer mechanics. Used equipment retains condition and upgrades; weapons and armour have reduced effectiveness when worn, and intact equipped armour raises max health proportionally. Items carried in a bag do not improve combat stats. Repair and upgrades use the established gear costs and rules. Explicit listing announcements are public even with ambient city news disabled. Seller receipts and gift/transfer replies are private; sidebar play uses local personal cards.

Short numbers 1–100 recycle for live gigs, cases, plots and market listings without replacing active entries. UUIDs, completed history, ledger transactions and events are not reset. If all 100 gigs/listings are occupied, the board cannot create another until one closes; additional police cases retain evidence and wait for a free code. Migration renumbers live display codes, not permanent records. Refresh before using old commands after the upgrade.

**Upgrade gate:** back up the database, apply migration 018 to a disposable copy and run `npm test` with PostgreSQL and a test role permitted to create/drop disposable databases. `test/market-db.test.ts` exercises migration, two sellers, stock reservation, random tied sellers, price rounding, repeat requests, concurrent purchases, rollback, health, transfer and ID reuse. Do not point tests or test credentials at production. Restart the engine normally; migrations run before listening.


### 0.17.33 — Gilded: valuables, vaults, pawn stock and food

![Gilded Luxury, Downtown](assets/businesses/gilded.webp)

Gilded Luxury sells six original wearable valuables: steel watch, gold watch, gold
chain, signet ring, leather purse and designer handbag. Jewellery occupies the
accessory slot and purses the utility slot; these are cosmetic/status items,
not attack or defence bonuses. A character may carry multiple distinct valuables,
with one of each type in carried inventory and one of each type in the selected
home's vault. New catalogue shortcuts are 30–35 on the default blueprint.
Food/drink shortcuts 36–39 are available from the diner and grocery.

All examples use a configurable prefix of `$`. Live catalogue codes take
precedence over these defaults if your database already uses a shortcut.

- `$buy 31`, `$equip 31`, `$unequip 31` — carry/wear a Gold Watch.
- `$home go`, `$vault store 31`, `$vault take 31` — store or retrieve an
  actual unequipped, unlisted valuable. Vault contents cannot be sold or worn
  until withdrawn. Empty valuables from a home before switching or selling it.
- `$mug <player>` — successful robberies can steal a single carried valuable,
  including equipped jewellery; a listing does not protect it. NPC robberies
  use the same ownership transfer and victim cooldown.
- `$heist house <player>` — existing property encounter followed by a separate
  server-resolved vault check based on level, streetwise and property difficulty.
  Success can take capped vault cash and one stored item; failure leaves both
  intact. Alarms, hired police and sleeping-victim criminal consequences remain.
- `$pawn 31` — immediate condition-adjusted payout at Diamond Pawn, Street
  Market or a shop carrying the item. Used stock enters Street Market at a
  discount and retains condition and upgrades. `$sell 31 250` instead lists
  the player's item; its seller receives the player's purchase payment directly.
  `$market buy <offer-code>` or `$market take 31` purchases available stock.
- `$use 36` — fictional Rush Energy restores up to 12 HP, then loses at most
  5 of the restored HP once after 90 seconds. No stacking and no use at full
  health; the crash cannot knock out a character. Other food restores normal
  HP (burger +20, apples +7, chicken sandwich +14), capped at maximum health.

Migrations 019–020 preserve existing live catalogue and property ownership.
See DATABASE_SETTINGS.md for configuration and the release validation report
for database integration tests still requiring a live PostgreSQL instance.


### 0.17.34 — City Life

NPCs participate in the same fictional economy as players. A persistent rotation
selects an active NPC each city cycle to earn career income and XP, save money,
buy equipment, invest in property, install security and store unequipped
valuables in a home vault. Wealthy roles receive configurable one-time capital.
NPC estates can be targeted through the existing in-game raid system and
relationships. The operator dashboard shows aggregate NPC economic activity.
Migration 021 adds durable economy state and world settings without resetting
existing characters, inventories or deeds. Back up the database before
restarting the engine. See [DATABASE_SETTINGS.md](DATABASE_SETTINGS.md).

### 0.17.37 — Personal alerts and boutique art (migration 023)

The authenticated player panel's `home.alerts` contains the latest 25 private
personal incident records, even when the character has no home. The query
uses the existing durable event outbox and is scoped to the player's world
and character ID. Player fights and attempted or completed muggings now
generate explicit private victim events. Public news remains separate.
Migration 023 adds a non-destructive index for the dashboard; restart the
engine normally to apply it. Four existing Gilded catalogue items from
migration 022 have new original artwork shared with DAYZVIEW.

### 0.17.40 — Street Gear (migrations 024–026)

- One carried bag: one weapon and one armour item (one reserve of each with a functioning worn carrier), counting equipped items; players without a home may carry one luxury item, excluding a worn, functioning carrier itself. Equipped gear provides its normal bonuses.
- Homeowners use a functioning equipped purse, handbag, clutch or Shiftline Messenger Bag to carry one spare luxury; acquisitions and swaps fill that slot first, then the property vaults. Each deed has its own 3–8-slot capacity (migration 026; world setting propertyVaultSlots caps each property). Vaults also accept spare weapons and armour, while carried limits follow the equipped carrier. Equip directly from any owned vault. Existing over-capacity and duplicate items are preserved rather than deleted. Equipped combat gear is exposed first during a mug; repeat successful muggings after cooldown can expose reserves or luxury.
- Successful mugs can take one eligible carried item, preserving condition and upgrades. Loot fills compatible carried slots first, then home and additional property vaults. If all are full, the item stays with its owner; cash loot is unchanged. Home raids target the selected property in the current district when possible, not every vault. Changing home base never relocates stored items. Open sale reservations are cancelled if the item is stolen.
- Rush Energy creates a temporary reserve up to 120% of maximum HP, based on current armour-adjusted max HP. Reserve decays over 90 seconds and can be spent in combat and robbery; normal ordinary HP is not reduced by expiration. No stacking active boosts.
- Backup PostgreSQL and restart the engine; migrations 024–026 run before listening. Test on a disposable database first.


### 0.18.0 — City Expansion (migration 027)

Motor Row is a dedicated dealership seeded in a stable, pseudo-random district per room.
Find it using `cars`, travel to the district, then `car buy 60` (check live item codes). Cars require
a home, use bank funds and are parked at an owned property. A car removes normal travel cooldowns.
Use `car park 1` to move it to your active home or `car sell 1` for the configured resale value.
A fictional vehicle heist uses the existing crime and victim-protection systems, with higher
security on luxury and sports cars. Cars cannot be placed in ordinary inventory.
The Downtown Iron District Gym builds conditioning with a capped skill progression.
New items, crew rivalries, dealer territory, NPC career choices and city display aliases
extend the existing systems. The alias API is protected by the configured room bot key,
not by an unverified native chat role claim.

Back up PostgreSQL and restart normally to run migration 027. Test against a disposable
database before deployment. See [wiki](docs/wiki/Home.md) for mechanics and commands.
