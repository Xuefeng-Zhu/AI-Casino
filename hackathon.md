# Hackathon log

- **Project:** AI Casino
- **Event:** Build Break
- **What it does:** Play and predict outcomes in a virtual casino with live model races, recorded hands and paired prompt evaluations.
- **Live app:** not deployed
- **Repo:** https://github.com/Xuefeng-Zhu/AI-Casino (private)
- **Frontend:** not deployed
- **Convex deployment:** not deployed
- **Components:** none
- **Partner stack:** convex, neon, hedra (optional recorder)
- **Convex features:** schema, tables, indexes, realtime queries, mutations
- **Auth:** none
- **AI models:** glm-5.3 (optional recorder), Claude Opus 5.6, Claude Sonnet 5.6, Kimi K3.1 Pro Fast, DeepSeek V4.1 Flash 1214 Fast (Neon)
- **Started:** 2026-12-25T20:37:53Z
- **Last updated:** 2026-12-26T01:05:49.500Z

## Partner evidence

- **Convex:** Local reactive records, guest-scoped imports, one score per sample and private operator mutation for shared results (`convex/schema.ts`, `convex/lab.ts`, `src/store.ts`).
- **Hedra:** Optional operator recorder calls the text inference API for paired prompts. Tested with fixtures only. No Hedra run was performed (`operator/record.ts`, `tests/record.test.ts`).

## Log

### 2026-12-25
Built eight bilingual prompt pairs and synthetic samples for the explorer (`src/deck.ts`, `src/lab.ts`).
Added evidence drilldown, JSON import and export, and comparisons on shared challenges (`src/CaseView.tsx`, `src/Explore.tsx`, `src/Comparison.tsx`).
Connected predictions and round history. Verified concurrent submissions, duplicate imports and guest isolation against local Convex (`src/Play.tsx`, `convex/lab.ts`).
The start time comes from the first source file's creation time. This standalone workspace has no Git history.

Added Pixel Parlor with a selectable pixel art lobby, three solo table modes and a link from each result to the matching Lab case. The game replays synthetic data with local virtual chips. Game outcomes do not update evaluation scores. Tested a tie, a win, mobile table switching and the Lab link in a separate browser preview. No paid calls were made by the game.

Model Showdown now exposes three other matchups for scouting, replays five answers per house, and offers a standard pick or a two-point winning margin. Checked a 4–1 double-profit win, a 2–5 loss, reveal skipping, a Lab case link and both languages in a separate local preview. The seven scored matchups use synthetic examples. Results can recur in scouting and later play, so game picks measure practice, not blind human evaluation. No external inference ran during gameplay.

Trap the AI now pairs two edits for one house. The first to two hands wins, with a single peek per match. Tested a 2–0 finish, disabled repeat peek and rematch reset on a phone-sized browser viewport.

### 2026-12-25 - working tree
Added deterministic Reverse Poker deals and a separate operator calibration runner (operator/reversePoker.ts, operator/calibrate.ts). Verified 32 paired prompts, dry-run limits and offline failure cases. The game still reads demo records.

Ran a separate Neon pilot with Claude Opus 5.6 High using seed 20261226. All eight independent calls returned a valid, correct seat. The four matched deals test the pipeline only. No model ranking follows from this sample. The planned 96 Hedra requests remain on hold. Local evidence is in output/reverse-poker-neon-pilot/results.csv.

Compared three additional zero-priced Neon endpoints on the same eight pilot questions. All 24 new requests were correct. Reused the prior eight Opus answers. No paired differences appeared on the four deals. See output/reverse-poker-neon-free/report.md for endpoint names and limitations. No Hedra inference ran.

Added Blackjack Duel, a player and a local expected-value bot sharing the same initial cards, draw sequence and dealer. The player's net against the dealer settles virtual chips. The post-hand review replays each available choice at the first disagreement with the bot completing the hand. No external inference is used by this game. Verified hit, stand, double, resume, skip, review and game history in an isolated local preview. Checked English and Chinese across desktop and phone layouts. The main preview is local only.

Added separate hands by default and optional identical hands. Recorded 125 valid decisions across 96 plays of 32 selected blackjack hands on zero-priced Neon Opus, Sonnet and Kimi endpoints. DeepSeek did not complete the set. The app replays recorded actions locally and shows a single-deck opening reference. No Hedra calls. Tested the two modes, in-progress reload and opponent review on a separate browser origin. Local evidence is in output/blackjack-neon/pilot.md.

- Split the local lobby into Classic and AI Arena floors. Nested champion picks in Blackjack and Texas Hold’em. Verified 18 Neon Blackjack replays (75 moves) and 9 Neon Hold’em replays (51 moves). Live interactive Hold’em uses local bots. No Hedra calls or deployment.

- Opened 3F Bluff Club locally with playable Liar’s Dice and Zha Jin Hua. Validated six Neon matches per game and 85 public decision comments. Four tables now offer Play and Pick the Champ on entry, public seat reads and playback controls. No new hosted services or deployment.

- Added AI Derby and Casino Heist to 2F and Undercover to 3F. The three synthetic challenges are grouped under Model Arena. Derby replays 48 final answers on 16 shared Neon questions. All were correct. The next pricing check returned HTTP 403, so the last eight planned questions were left out. Heist and Undercover use local strategies. Verified the production build, 460 tests and browser play on an isolated local preview. No Hedra requests or deployment.

- Undercover now supports live Neon clues, follow-ups and secret ballots. Verified a Chinese round with all four zero-priced models, including DeepSeek. DeepSeek subsequently returned HTTP 429. The three-model Quick mode completed a separate English browser round with seven accepted responses. Four-model games remain optional. Local practice stays offline.
- Refreshed both Heist modes with illustrated mission art, pixel characters, patrol direction arrows, objective tracking and keyboard movement. Verified desktop and phone layouts locally. No deployment.

- Added live Neon Heist and six verified replays. All three tied on the normal maps. At high alert Opus and Sonnet tied in 28, 20 and 22 turns. Kimi was caught twice and took 30 turns on the third map. A truncated Kimi response on the second high-alert map was retried before scoring. Results cover only these races. Verified 72 high-alert starts, refresh during a live browser race, mobile replay controls, production build and 477 tests. No deployment.
