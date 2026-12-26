# AI Casino · Build Break

Play and predict outcomes in a three-floor virtual casino, then compare the models that actually played. The [private repository](https://github.com/Xuefeng-Zhu/AI-Casino) contains the local app and operator tools. The frontend and Convex backend have no public deployment. Guests use a browser profile without account sign-in. Project work began on 2026-12-25.

## What to try

1. Follow the [local setup](README.md#quick-start). For a free tour, play Blackjack against the EV Bot, test a House A versus House B challenge or inspect the Heist strategy demo.
2. For live play, [enable Hedra](README.md#optional-live-hedra-tables). Choose **Models** at a table, select distinct entrants and start a hand. Every live game supports up to six entrants from a catalog of 10. Heist Sandbox accepts three to six compatible models and requires the player’s own key. Live calls can spend prepaid credit.
3. Finish the hand. Open [Hall of Fame](http://127.0.0.1:5191/#hall), then reopen **Models** for the same game and mode. The result follows each Hedra model ID across changes of seat or lineup. A replayed settlement cannot increase a model’s totals twice.
4. In AI Derby, run three to six models through the same four legs. Titles for correct answers, points and first-place finishes require participation in every leg of all completed live races in this browser’s history. Tied leaders share the award.

## How results are counted

Only completed live Hedra matches update the Hall and model picker. Play, Pick and Sandbox have separate totals. Practice, demos, abandoned hands and Lab imports stay outside these records. The [scoring guide](README.md#ai-hall-of-fame) covers the ten games, including the single-model accuracy measure for Trap the AI.

The app keeps the statistics in browser storage for this exact origin and browser profile. Tabs on that origin share saved results. Hall data has no cloud sync. Clearing site data removes it, and results can be temporary if the browser blocks storage. [Live statistics](src/liveStats.ts), [model selection](src/ModelPicker.tsx) and [Derby awards](src/hallStats.ts) implement these rules. The Hall reflects the games played here. Sparse results and changing opponents limit comparisons.

## Partner evidence

- **Hedra inference** drives live decisions across all three floors. The local server validates entrant IDs, checks catalog prices and reserves spending against a shared budget. See [the roster](src/hedraRoster.ts), [live provider](operator/hedraLive.ts) and [move API](operator/hedraMoveApi.ts).
- **Hedra CPU Sandboxes** let Heist models author strategies. A syntax check precedes practice. A model can repair its code up to three times using diagnostics and failed patrol traces. The best practice revision faces the same held-out patrols as direct plans, drafts and first fixes. The [benchmark](operator/heistBenchmark.ts), [sandbox client](operator/hedraSandbox.ts) and [comparison UI](src/HeistSandbox.tsx) use a separate player-funded flow. The historical [Hedra practice example](src/heistEvolutionReplay.json) in Strategy evolution is free to inspect and adds no result.
- **Treg** supplies the [public schema catalog](operator/tregCatalog.json) for the optional Derby relay. Each model chooses a schema and answers a question about its inputs. The server reads a bundled snapshot without running a third-party operation.
- **Convex** supports optional Lab sync through [tables and indexes](convex/schema.ts), [queries and mutations](convex/lab.ts) and the [browser store](src/store.ts). It supports guest-scoped imports, a score per sample and private operator publication. A completed Undercover hand can open in [Lab review](src/clueReview.ts). That review stays in the current tab.
- **Sentry** provides optional [browser error reporting](src/browserSentry.ts) and [local API traces](operator/sentryServer.ts) with allowlisted fields, model latency and token totals when available.

## Development and verification log

### 2026-12-25

- Built eight bilingual prompt pairs and 16 synthetic practice samples for the Lab. Added individual answers, import and export, comparisons and round history. Checked guest isolation, duplicate imports and concurrent predictions against local Convex.
- Built the pixel lobby and solo prediction games. Tested payouts, ties, phone-sized layouts, language switching, peeking and rematches with synthetic examples.
- Added deterministic Reverse Poker deals and a separate [calibration runner](operator/calibrate.ts). Checked the 32-prompt plan and offline failure handling. This dry check supplies no performance results.
- Added Blackjack against a local expected-value bot and checked hit, stand, double, session recovery and post-hand review in local previews. Added Heist mission art, pixel characters, patrol direction indicators and keyboard movement.

### 2026-12-26

- Previous live integration checks completed a four-model Hedra Undercover round and three Heist races. All three races ended without an escape. In the last one Kimi reached the diamond and ran out of turns. The checks also confirmed a sanitized test error and live model spans in Sentry. This small sample describes those games only.
- Added the player-funded Heist comparison with explicit cost confirmation, cancellation and strategy evolution. The initial checks used browser fixtures, hand-written Deno samples and mocked provider responses. The separate historical Hedra practice example illustrates revisions and retained versions.
- Connected completed Hedra games to the Hall and the picker. Local browser checks with intercepted responses covered Play and Pick in Texas Hold’em, Liar’s Dice and Zha Jin Hua. Checks included custom lineups, blind seats, retries, refresh, cancellation, settlement and the next picker’s records. The same tables were checked with live play disabled. These checks used no paid inference and provide no evidence of model strength.
