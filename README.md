
# NSSGames - Port Vale: text role-playing game + engine for chat rooms

## Engine will either return JSON or text in the future connect to your existing platforms such as Stumblechat Chrome Extensions, Discord, Telegram and others.

## Play it locally for testing now.
Needs Node 22.6+ and PostgreSQL 15+. Set PGHOST, PGUSER, PGPASSWORD as usual.

    npm install
    createdb city
    npm run play

Then type lines like `sam: ?join Sam`, `sam: ?look`, `sam: ?help`. Use different names to play several people.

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