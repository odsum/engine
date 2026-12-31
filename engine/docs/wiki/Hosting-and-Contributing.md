# Hosting and contributing

[← Wiki home](Home.md)

This wiki is maintained in the [engine repository](https://github.com/odsum/engine/tree/main/docs/wiki), with a link from [DAYZVIEW](https://github.com/odsum/dayzview). No separate GitHub wiki repository is required.

## Install and test

- [Engine README](../../README.md): PostgreSQL, Node, server configuration, API and host keys.
- [Database settings](../../DATABASE_SETTINGS.md): authoritative world configuration and catalogue.
- [DAYZVIEW setup](https://github.com/odsum/dayzview/blob/main/docs/GAME-SETUP.md): configure the game server and either player or operator mode.
- [DAYZVIEW README](https://github.com/odsum/dayzview): extension installation and room UX.

Back up the PostgreSQL database before upgrades. Never commit credentials, tokens, room keys or user messages. Keep host access restricted and use a local or HTTPS server.

## Maintain the wiki

Markdown pages describing game play live here. Regenerate the five reference pages whenever commands or starter content change:

    cd engine
    node --experimental-strip-types scripts/generate-wiki.mjs

The generator reads the initial database blueprint and additive catalogue migrations, plus the command registry and game defaults. When a new catalogue migration is added, add its structured payload to the generator. Review the diff before committing. Narrative and rules pages are maintained manually. Live world overrides are explicitly not reflected here; the engine database and live catalogue are the authority.

For contributions, add regression tests to the project you change. An engine change must not bypass world transactions or duplicate virtual currency and items. A client change must preserve native room permissions and avoid unsolicited server requests. Report bugs with version, reproduction steps and non-sensitive logs.
