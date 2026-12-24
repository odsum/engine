
# NSSGames - Port Vale: text role-playing game + engine for chat rooms

## Engine will either return JSON or text in the future connect to your existing platforms such as Stumblechat Chrome Extensions, Discord, Telegram and others.

## Play it locally for testing now.
Needs Node 22.6+ and PostgreSQL 15+. Set PGHOST, PGUSER, PGPASSWORD as usual.

    npm install
    createdb city
    npm run play

Then type lines like `sam: ?join Sam`, `sam: ?look`, `sam: ?help`. Use different names to play several people.

## Run the server for chat clients (DayzView)
    createdb city
    npm run serve

It listens on 127.0.0.1:8787 (change with HOST and PORT). Put it behind an HTTPS reverse proxy so players can reach it.
All rooms share one world. Each room is a city, registered by the first player who enters it.

| Request | Body | Returns |
| --- | --- | --- |
| `POST /v1/players` | `{"username"}` | `{"token"}`; 409 if the name is claimed |
| `POST /v1/rooms/<room>/enter` | `{"city"?}` | `{"city","registered","joined","cursor"}` |
| `POST /v1/rooms/<room>/commands` | `{"messageId","text"}` | `{"reply":{"text","private","action","ok"}}` |
| `GET /v1/rooms/<room>/events?after=<cursor>` | | `{"events":[{"id","type","text"}],"cursor"}` |
| `POST /v1/rooms/<room>/leave` | `{}` | `{"ok":true}` |

Room requests need `Authorization: Bearer <player token>`. A player is in one room at a time (409 `playing elsewhere`);
the hold lapses 90 seconds after their client goes quiet. It is kept in memory, so run one server process.

The server cannot check who owns a StumbleChat name: the first client to claim it keeps it.
To release a name: `DELETE FROM player_tokens WHERE username='name';`
There is no limit yet on new players or new rooms, so add one at the reverse proxy before opening it widely.

## First game
?hustle · ?accept <number> · ?buy coffee 3 · ?go downtown · ?deliver <number>

## Connect a chat room
Your bot needs three things:
1. handleMessage(pool, worldId, { provider, userId, messageId, text }) for each message (src/chat.ts).
   It returns null for ordinary chatter, or a reply flagged private when only that player should see it.
2. deliverEvents(pool, worldId, provider, send) every second or so (src/events.ts).
3. tick(pool, worldId) every 30 to 60 seconds (src/tick.ts).
userId and messageId must come from the chat platform, never from what a player types.
src/play.ts shows all three, including database setup and seeding.

## What is in the world
- Districts: Downtown, Market, Docks, Industrial
- Bosses: Mama Rosa (Coffee Run), Big Vince (Parts Drop), The Broker (Quiet Parcel, level 2, adds heat)
- NPC police, criminals and workers
- Jobs: courier, clerk, mechanic, teacher, police officer, drug dealer
- More bosses: Doc Mirage (Night Market), Iron Mae (Extra Padding)
- Police players: ?cases, ?investigate <case>, ?arrest <name>
- Heist: ?heist plan, others ?heist join, planner ?heist go (downtown)
- Crews: ?crew create <name>, invite, join, donate, withdraw, kick, leave

## Weapons and armour
?shop, ?buy, ?equip <item>, ?weapons, ?repair <item>, ?upgrade grip|reinforced|lining <item>
- Iron Hardware (industrial): bat, padded jacket. Lucky Pawn (docks): knife, lockpick.
- Mae's Armory (docks): pistol (level 4), vest (level 4), shotgun (level 7, illegal).
- ?licence (downtown, level 4, not wanted) makes a pistol and vest legal. Arrest revokes it.
- Equipped weapons count in fights, mugging and heists. Armour reduces damage.
- Gear wears out. Firearms are always noticed and add heat.

## Drug Dealer job (level 2)
?apply dealer, then ?buy at The Back Room (industrial), ?prices, ?go <district>, ?deal <item> [qty]
- ?stash put/take <item> [qty] at The Back Room. Searches and arrests cannot reach the stash.
- Carry up to 10. Each district buys 10 of each per hour. Every sale adds heat.
- Police: ?search <name> needs a wanted level or an open case.
- Substances are fictional. Set "substancesEnabled": false in worlds.config to switch them off.
- ?use: Blue Caps heal; Greenleaf, Neon and Glass Halo boost, then have a drawback.

## Change the game
src/content.ts holds places, people, prices, jobs and missions. src/config.ts holds balance values,
which worlds.config can override. Seeding only adds what is missing: it does not update or
remove rows already in the database.

## Tests
    npm test      # needs a database user that may create databases

## Simplifications
- Game actions in a world run one at a time. Fine for chat rooms.
- One city is seeded. The schema allows more.
- Ledger balances are summed from all entries; add a balance table if the game gets big.
- Events are delivered at least once, so a crash mid-delivery can repeat a message.
- Failed commands are not stored for replay.
- No web login or account linking: the chat platform's user ID is the identity.
- The 001 character_locations table is unused; a character's location is on the character row.


## Other notes 

Changes to existing behaviour:

Fights currently use the best weapon carried. They will use the equipped one, so existing Bat owners need it equipped by the migration.
?use currently handles healing only.
?steal can currently take any item a shop sells.

Out of scope for now: player-to-player trade and gifting of these items, addiction mechanics and production of any kind.
## Optional presentation metadata for Dayzview 0.16.1

The existing command reply remains `{text, private, action, ok}`. Successful replies may also contain `visual` with a district slug/display name, stable art references (`{kind,key}`), and the live price/stock rows for `shop.list`. The server supplies identifiers, not image URLs. Clients can ignore `visual`; no database migration is needed. Quoted NPC nicknames also accept their quote-stripped text-command spelling, with an exact name match taking priority.

Test the presentation helper without a database:

```sh
node --experimental-strip-types --test test/presentation.test.ts
```

## Trusted native StumbleChat room bot (DAYZVIEW 0.17.5)
Deploy the engine before updating the extension. Bot access is disabled unless a room is explicitly configured.
No SQL migration is required. Use a high-entropy secret per room and keep it outside version control:

```bash
BOT_KEY="$(openssl rand -hex 32)"
printf '%s\n' "$BOT_KEY"  # copy securely into the dedicated extension's Room bot settings
export BOT_ROOM_KEYS="$(printf '{"port-vale":"%s"}' "$BOT_KEY")"
npm run serve
```

Replace `port-vale` with the exact lowercase StumbleChat room slug. For systemd or Docker, inject the same
JSON environment variable via your secret configuration and keep it out of logs. Use HTTPS in production.
Each bot endpoint requires the configured room's Bearer key. POST gameplay relay requests also require a unique browser instance ID; the read-only dashboard does not:

| POST /v1/rooms/:room/bot/… | JSON body |
| --- | --- |
| start | instance, operator (signed-in StumbleChat account) |
| command | instance, username, text (canonical ?prefix), messageId, optional publicOnly |
| events | instance, after (cursor), online (username array, max 100) |
| stop | instance |

The API checks room scope, registered-format account names, recognized command verbs, and an active
90-second single-instance lease; it limits requests to 60/minute and commands to 12 per rolling minute,
with four seconds between commands for one username. The bot is a trusted adapter that observes platform
identities, not an independently verified StumbleChat login. Never give its key to players. Usernames that
first play through the bot are reserved against ordinary first-claim tokens; existing direct player tokens
continue working. A bot-first account needs verified account linking or administrator migration before
direct extension play; the pre-existing direct first-claim authentication weakness is not solved by this relay.

A hosting account cannot enter, execute a command or fetch player events until
its lease stops/expires. Its existing character and token are preserved. Bot commands use the same world and account
identities; public news is read once per room feed, and private events include only authorized online
recipients. Offline/overflow news is best effort. Command idempotency remains engine-backed where supported;
the browser uses an observed message ID when available and otherwise a generated ID plus rate limiting.
Run one engine process (presence and bot lease are in-memory); a restart clears leases.

Run the offline HTTP and event visibility tests:
```bash
node --experimental-strip-types --test test/bot-api.test.ts test/presentation.test.ts
```
Run `npm test` with a running PostgreSQL instance for the full game integration suite.

### Bot onboarding update (DAYZVIEW 0.17.1)
The native relay may serve its fixed public quick guide before PM transport is calibrated. Bare
`?hustle` now creates a character for a new signed-in bot player using a sanitized account name
(with a deterministic collision fallback), and shows missions for an existing character.
The bot's `?help` / `?help full` returns the complete command guide privately without creating
or reserving an account. Bare `?bank` is now a private wallet/bank balance query for both clients.
No database migration is needed. Existing non-host player routes still operate normally.


### City operator dashboard (0.17.2)

`POST /v1/rooms/:room/bot/dashboard` (empty JSON object) or the compatible GET endpoint requires that room's Bearer key and returns
only city/world status, aggregate counts, district statistics, public character
names/recent presence, NPC names/roles/status, recent public news and current
relay status. It does not start a lease or authenticate/enter a player. No
private player fields, message history, account tokens or private news are
returned. Active hosting accounts are excluded from the player list. The
dashboard permits 20 refreshes per room per minute, separate from bot traffic.
Unregistered cities return `registered:false` without creating a city.

The `start` request requires the signed-in operator account. This is a breaking
change for older relay clients: update both repositories together. While the
90s lease is active, that account cannot play even through a direct API token.
Stop hosting before changing the account or returning to player mode.

### Room-safe versus private delivery (0.17.3)

The bot command endpoint returns an explicit `reply.private` boolean.
Only a successful action on the explicit public allowlist can go to the room:
city look/map/travel, shop and job listings, job apply/quit, public street prices,
and mission acceptance. Successful enrollment returns a public welcome with no
starting wallet. All other results (bank, bag/inventory, health, equipment,
stash, personal mission boards, earnings, police/crew information, full help
and errors) default to private; unknown actions fail closed.

Set `publicOnly:true` when PMs are unconfirmed or disabled. Public-safe actions
and enrollment still work, private-only commands are rejected before any
player/command mutation, and private errors and personalized mission boards
are replaced by generic safe notices. The public reply has no visual or
personal metadata. The extension adds a player label and paginates safely,
with requests originating from PM always returning by PM.

Public news and private events still use separate audiences. Arrest
announcements no longer disclose fines or seized inventory; the suspect
receives the details privately. Historical public arrest text is redacted when
delivered or displayed in the dashboard. Poll events with an empty online
recipient list to receive only public news.

Native PMs require a trusted neutral host: the room key is privileged and the
operator account can see them. PMs are enabled by default, with a setting to
disable them. The operator cannot play while hosting. Direct extension players
use their own tokens without routing their private game results through the bot.


### Dashboard transport fix (0.17.4)

The read-only dashboard supports POST with an empty JSON object so it can use
the same transport and room-key Authorization header as the gameplay relay.
GET is retained for compatibility. Neither method starts or renews a lease,
and both share the existing 20 refreshes/minute limit and strict room-key
validation. The server sends no-store responses. If the gameplay relay has
authenticated but the dashboard rejects the same room key, verify routing
and Authorization forwarding at the reverse proxy for the dashboard path.
The live relay can only be confirmed after a successful authenticated request,
not by the extension toggle alone.

### Shared authentication and operator sidebar (0.17.5)

The engine loads the project's .env automatically when started directly
(including npm run serve), without overriding exported variables. At startup
it reports the configured bot room slugs and never prints the keys. Room
slugs and full StumbleChat room URLs normalize to lowercase; keys remain
case-sensitive with surrounding whitespace trimmed. Invalid maps and
conflicting keys for the same normalized room are rejected at startup.

POST /v1/rooms/:room/bot/authenticate with an empty JSON object verifies the
same room-key bearer authentication as the bot and dashboard, before DB
queries. It never starts or renews a lease. POST /v1/rooms/:room/bot/events
with {instance, dashboardOnly:true} returns the same read-only dashboard
snapshot through an already-active, matching bot lease. It doesn't consume
events, request private messages or renew the lease. The standalone
dashboard remains available before a bot starts; both dashboard methods share
the 20 refreshes/minute limit. These operations never accept a player token,
and neither changes the room's key requirement.
