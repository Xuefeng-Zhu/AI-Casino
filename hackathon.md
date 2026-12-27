# Hackathon log

- **Project:** AI Casino
- **Event:** Build Break
- **What it does:** Players predict which hidden AI model will win, play against the models and replay the decisions that changed a game.
- **Live app:** https://24189-agrbns4donht7p3tyd2gpj43qe.instabox.tech/
- **Repo:** https://github.com/Xuefeng-Zhu/AI-Casino
- **Frontend:** Other
- **Convex deployment:** https://affable-koala-349.convex.cloud
- **Components:** none
- **Partner stack:** convex, treg, sentry, instabox, hedra
- **Convex features:** schema, indexes, queries, mutations, internal mutations, reactive subscriptions
- **Auth:** none
- **AI models:** deepseek-v4.1-flash-1017, deepseek-v4.1-flash-1017-fast, deepseek-v4-pro-0813, glm-5.3-flash, glm-5.3, glm-5.3-fast, glm-5.4, kimi-k3.1-pro, kimi-k3, nemotron-3.5-super-vl-120b-a12b
- **Started:** 2026-12-26T01:06:13Z
- **Last updated:** 2026-12-27T03:02:28Z

## Partner evidence

- **Convex:** The [live Lab](https://24189-agrbns4donht7p3tyd2gpj43qe.instabox.tech/#play/demo%3Ahidden-face%3Ahouse-b) uses indexed queries and subscriptions to show each guest’s rounds across tabs. Mutations score predictions once and validate imported samples. The browser-only option keeps older records separate (`convex/schema.ts`, `convex/lab.ts`, `src/store.ts`, `deploy/build.sh`, `operator/hostedPolicy.ts`).
- **Treg:** Derby’s optional relay asks each model to choose a tool and answer a question from a bundled snapshot of its public schema. The game does not execute external tools (`operator/tregCatalog.json`, `operator/hedraMoveApi.ts`).
- **Sentry:** Optional browser error reporting and local API traces record sanitized model timings. The public build disables telemetry (`src/browserSentry.ts`, `operator/sentryServer.ts`, `vite.config.ts`, `deploy/build.sh`).
- **Instabox:** Hosts the frontend and Node game service behind its HTTPS proxy. The service validates the public host and keeps the trial ledger on the server (`operator/serve.ts`, `operator/tableTrust.ts`, `deploy/ai-casino.service`, `deploy/trials.conf`).
- **Hedra:** Live games use inference for decisions, answers, clues and routes. Heist models can write, test and repair strategies in CPU Sandboxes. The strongest practice version faces separate test patrols (`operator/hedraLive.ts`, `operator/heistBenchmark.ts`, `operator/hedraSandbox.ts`, `src/HeistSandbox.tsx`).

## What to try

1. Open [Casino Heist](https://24189-agrbns4donht7p3tyd2gpj43qe.instabox.tech/#table/heist/champ) and choose **Strategy evolution · Free replay**. Compare the draft with R1 on practice 01. The guard catches the draft on turn 14. R1 uses the cloak and escapes on turn 28. This is a [recorded practice run](src/heistEvolutionReplay.json) and uses no credits.
2. Try [Blackjack · Pick the Champ](https://24189-agrbns4donht7p3tyd2gpj43qe.instabox.tech/#table/blackjack/champ) or [AI Derby](https://24189-agrbns4donht7p3tyd2gpj43qe.instabox.tech/#table/derby). Choose the models and predict a winner before the reveal. Shared trials allow up to three live games per title per browser while funds last. New Sandbox runs always require a separate player key and confirmation.
3. Compare completed live results in the [Hall of Fame](https://24189-agrbns4donht7p3tyd2gpj43qe.instabox.tech/#hall) and the model picker. Each model’s record follows its ID across changes of seat, alias or opponents. Play, Pick and Sandbox have separate totals. Practice games, demos, cancelled hands, imports and replayed settlements cannot increase the totals.
4. Open [The hidden face](https://24189-agrbns4donht7p3tyd2gpj43qe.instabox.tech/#play/demo%3Ahidden-face%3Ahouse-b) and [My rounds](https://24189-agrbns4donht7p3tyd2gpj43qe.instabox.tech/#rounds) in separate tabs of the same fresh browser profile. Pick **Regression** in the first tab. The second tab shows the new round and 1,020 points without refreshing. This [Convex walkthrough](README.md#verify-convex-scoring-without-a-model-key) uses a synthetic sample and no credits.

## How to read the results

The [scoring guide](README.md#ai-hall-of-fame) explains all ten games. In Derby a model must have run every leg of the selected race history to qualify for a title. Tied leaders share it. The Hall stores this browser’s results for this site. Clearing site data removes them. Small samples, different opponents and chosen games limit comparisons. See `src/liveStats.ts`, `src/ModelPicker.tsx` and `src/hallStats.ts`.

## Log

### 2026-12-25 - 9490cbc

- Built eight bilingual prompt pairs and 16 synthetic practice samples for the Lab. Added individual answers, import and export, comparisons and round history. Checked guest isolation, duplicate imports and concurrent predictions against local Convex.
- Built the pixel lobby and solo prediction games. Tested payouts, ties, phone-sized layouts, language switching, peeking and rematches with synthetic examples.
- Added deterministic Reverse Poker deals and a separate [calibration runner](operator/calibrate.ts). Checked the 32-prompt plan and offline failure handling. This dry check supplies no performance results.
- Added Blackjack against a local expected-value bot and checked hit, stand, double, session recovery and post-hand review in local previews. Added Heist mission art, pixel characters, patrol direction indicators and keyboard movement.

### 2026-12-26 - 80ada43 to b45ab8d

- Previous live integration checks completed a four-model Hedra Undercover round and three Heist races. All three races ended without an escape. In the last one Kimi reached the diamond and ran out of turns. The checks also confirmed a sanitized test error and live model spans in Sentry. This small sample describes those games only.
- Added the player-funded Heist comparison with explicit cost confirmation, cancellation and strategy evolution. The initial checks used browser fixtures, hand-written Deno samples and mocked provider responses. The separate historical Hedra practice example illustrates revisions and retained versions.
- Connected completed Hedra games to the Hall and the picker. Local browser checks with intercepted responses covered Play and Pick in Texas Hold’em, Liar’s Dice and Zha Jin Hua. Checks included custom lineups, blind seats, retries, refresh, cancellation, settlement and the next picker’s records. The same tables were checked with live play disabled. These checks used no paid inference and provide no evidence of model strength.

### 2026-12-26 - cc157da to 12a486b

Kept six Derby requests in flight and shared simultaneous catalog checks. Fixed settlement, table layouts, Blackjack preferences and Heist translations. Added checks for returning to a table and finishing a hand (`src/HedraQuiz.tsx`, `src/BlackjackTable.tsx`, `src/Arcade.tsx`).

### 2026-12-26 - a8205b0

Published the InstaBox build with a Hedra guest trial and optional personal sessions. The first billable call starts a game. Additional seats, turns and retries share the slot. The server reserves credit before each inference and checks the total across browsers (`operator/hostedApi.ts`, `operator/trialLedger.ts`, `tests/trialAccess.test.ts`).

Verified three separate single-decision Blackjack requests with DeepSeek Flash on the hosted service. A fourth game was blocked before inference. The other nine counters stayed at three. The offline suite passed 864 tests. These checks cover access and counting. They do not measure comparative model strength.

A fresh install reproduced the hosted frontend. In the local Convex Lab, two browser tabs connected to an anonymous backend. A correct prediction on a synthetic sample added 20 points. Both tabs showed 1,020 and the new round appeared without a reload.

### 2026-12-26 - e035672

Connected the hosted Lab to its own Convex production project. The browser and server both use the same deployment origin. Guests can still open older browser-only records without uploading them. During a browser offline test the socket initially stayed open, so the Lab now also checks the browser’s network status before accepting writes.

All 880 tests passed. In the live app a synthetic prediction raised both open tabs from 1,000 to 1,020 without reloading. The score survived a reload and the same case could not score twice. An independent guest at mobile width still had 1,000 points and could not open the first guest’s imported synthetic case. The release check verified all ten fresh guest counters without using a paid model.
