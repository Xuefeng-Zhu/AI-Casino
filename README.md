# AI Casino

Watch AI models compete, play against local strategies and predict model outcomes across three casino floors. Chips have no cash value. Predictions never change model scores.

## Quick start

Use Node 24. Run `npm ci`, then `npm run dev -- --port 5191 --strictPort`. Local play and the recorded races work without credentials. For live Heist and Undercover, set `NEON_AI_GATEWAY_BASE_URL` and `NEON_AI_GATEWAY_API_KEY` in the server environment before starting Vite. Keep both out of client code and version control.

## [Casino lobby](http://127.0.0.1:5191/#lobby)

Use the floor selector or up/down arrows. Left/right selects a table and Enter opens it. All three floors share local virtual chips with no cash value. On 2F, the center Model Arena opens the three classic synthetic prediction tables. Classic tables on 1F have two modes each.

- [Blackjack · Pick the Champ](http://127.0.0.1:5191/#table/blackjack/champ) replays 18 recorded hands with 75 decisions from Opus, Sonnet and Kimi. Their displayed records come from a separate 32-hand pilot. Highest net against the dealer wins, then highest non-busted total. All busts refund. Review shows system-computed expected returns.
- [Texas Hold’em · Play](http://127.0.0.1:5191/#table/holdem) deals fresh hands against three local strategies. The bots sample 50 outcomes per decision using only the public state and their own cards. Blinds are 5/10, with equal starting stacks capped at 200. Only your net changes your balance.
- [Texas Hold’em · Pick the Champ](http://127.0.0.1:5191/#table/holdem/champ) replays nine recorded hands with 51 decisions. A spectator sees all hole cards before picking the highest net earner. Review shows each model's short public comment, which may contain errors.

Both prediction modes pay a net two stakes for a sole winner, refund a shared winner you picked, and deduct one stake for a miss. Recorded hands repeat and are not a skill ranking. No model calls are made in the browser. With local operator logs present, run `node --import tsx operator/exportRace.ts` and `node --import tsx operator/exportHoldem.ts` to validate and regenerate the replays.

### 2F · AI Arena

- [AI Derby](http://127.0.0.1:5191/#table/derby) draws one question per category from 16 shared Neon questions. The three lanes use recorded final answers and wall-clock times, including network latency. Opus, Sonnet and Kimi answered all 16 correctly. Kimi was fastest on 14. The game measures speed on this sample only.
- In Handicap, each correct time is divided by that lane's mean for the category. Raw speed uses milliseconds. Correct lanes earn 3, 2 or 1 points in order, with equal times sharing a rank. Errors score zero. Choose one leg for double points before starting. Form includes the full selected category. Review shows each question and recorded response. To regenerate the sanitized deck from local captures, run `node --import tsx operator/runDerby.ts --offline`. Derby makes no requests to Neon.
- [Casino Heist](http://127.0.0.1:5191/#table/heist) has three turn-based vaults. Take the key, steal the gem, then escape. Each guard threatens both its current and next tile. Use lit tiles, arrow keys or WASD to move. Tap your tile or Wait to stay put. Red arrows show the next patrol tile. A crew hint marks its recommended tile in gold and can arm a power. Each power lasts two turns including activation. Crew hints use local route planning.
- [Heist · Pick the Champ](http://127.0.0.1:5191/#table/heist/champ) defaults to Neon Live with three guards. Switch to Normal for two guards. Opus, Sonnet and Kimi receive the same map, patrol phase and rules. Each plans a route and decides when to cloak or freeze. They see only their own progress. An illegal step halts the route. An unfinished model can replan from the last valid position, up to three accepted plans total. No local solver supplies moves.
- The first model to leave alive with the diamond wins. An alarm costs a heart. Network and planning time have no effect. Select a racer during playback to follow its patrols and objectives without changing your pick. Tied winners and all-fail races refund eligible picks. Review shows actual moves, skills and planning times.
- Live uses low effort and requires zero prices in both the public catalog and account before each batch. When a response fails, retry requests only unfinished lanes. Leaving the table does not cancel an in-flight model request. The live route needs the same local server as Undercover.
- Replay uses six fixed Neon races in `src/heistReplay.json` at patrol phase 0. Normal used high effort. High alert used low effort and a shorter planning instruction. Within each race, all three models used the same instructions and effort. These examples do not establish relative model strength. To revalidate local captures if available, run `node --import tsx operator/runNeonHeist.ts --offline`. Local mode keeps the three offline crews and their four-turn penalty per alarm.
- Model Arena is the center entrance to [Model Showdown](http://127.0.0.1:5191/#table/showdown), Blind Bet and Trap the AI. Their synthetic records remain separate from Derby.

### 3F · Bluff Club

[Undercover](http://127.0.0.1:5191/#table/undercover) defaults to a live Neon game against Opus, Sonnet and Kimi for up to two votes. Choose + DeepSeek for four opponents and up to three votes. Local practice keeps the six-seat offline game. Choose a role, give a clue, optionally ask one opponent for another clue and vote. Citizens must survive and expose the spy. The spy must survive the final vote. The player's choice breaks a tie among the leading candidates when possible. Otherwise seat order drawn at the deal breaks it.

- The server sends each active model its own role, word, public clue history and eligible seats for voting. Your clues leave the machine in Live mode. Keep personal details out. Models speak in parallel after your clue and vote without seeing anyone else's current ballot. In-game activity shows accepted responses and durations. Reasoning and provider credentials stay out of the app.
- Each batch requires zero prices from the Neon public catalog and the account endpoint. The game uses low reasoning effort, checks returned model IDs and validates clues and votes. A failed seat stays pending. Resume retries only unfinished responses after price verification. Rate limits follow the retry interval. No bot is silently substituted.
- Run the local Vite development or preview server on 127.0.0.1 with NEON_AI_GATEWAY_BASE_URL and NEON_AI_GATEWAY_API_KEY in its environment. This workstation can also use an ignored .private/undercover-gateway address and the existing ~/.neon-ai-gateway-token. Static hosting alone lacks the live endpoint. The same browser tab can resume while the local session exists. Sessions expire after an hour of inactivity or a server restart.

[Liar’s Dice](http://127.0.0.1:5191/#table/dice) and [Zha Jin Hua](http://127.0.0.1:5191/#table/flower) open with the same mode choice as both 1F games. Append /play or /champ to enter a specific mode. Hover, focus or tap an AI seat for a table read. Only finished hands include recorded public comments where available. Replays support pause, step, resume and skip.

- Play against three local strategies. Dice uses five ordinary dice per seat and eliminates one player per challenge. The initial quantity is at least the active seat count. Bid a higher quantity or the same quantity with a higher face. The last player takes the pot.
- In Zha Jin Hua each player antes one chip. Looking doubles the call price. A duel from round two costs two calls, ties eliminate the challenger. The blind rate caps at four. A six-orbit showdown splits ties with odd chips in seat order. Local bots react to public actions in the current hand.
- Pick the Champ shows six recorded Neon matches per table, 34 dice actions and 51 card actions. Spectators see all active hands. The models only receive public actions and their own visible information. These small repeating samples do not establish skill rankings.
- The operator can validate local captures offline with `node --import tsx operator/runNeonClub.ts dice --offline` or the same command with flower. These two tables make no inference requests during play.

## [Blackjack Duel](http://127.0.0.1:5191/#table/blackjack)

The default deals separate cards to you and your rival against one dealer. Use **Separate hands ⇄** to switch to **Same cards** for a controlled comparison. The rival menu offers Claude Opus 5.6, Claude Sonnet 5.6, Kimi K3.1 Pro Fast and a local EV Bot. The three Neon seats replay actual decisions on 32 curated deals. The same set repeats, and neither the opponent nor the dealer reacts to the human seat's cards. In separate mode your cards are randomly drawn from the remainder of that deck. EV Bot uses fresh shuffled deals.

Choose 10, 20 or 50 virtual chips, deal, then hit (H), stand (S) or double (D). Doubling takes one card and ends your turn. Recorded seats require enough chips to cover a double. Dealer checks for blackjack and stands on soft 17. Naturals pay 3:2. No splits or insurance. Higher net return wins the duel. Only your hand changes the virtual balance. The scoreboard covers duels among the last 50 Parlor results. An unfinished hand resumes in the same tab with session storage.

**Review** shows each recorded model's sequence on the rival hand. Its single-deck opening reference considers the exact visible cards and the dealer's negative peek, assuming optimal continuation. The separate what-if table evaluates your own choices with EV Bot, which approximates an infinite deck. Playing makes no external calls and changes no Lab scores.

### Local Neon pilot

The operator runs outside the browser. With NEON_AI_GATEWAY_BASE_URL and NEON_AI_GATEWAY_API_KEY configured privately, run `node --import tsx operator/runNeonBlackjack.ts --only=Opus` for a single hand. Use --full for the set and --only=Sonnet or --only=Kimi to target another seat. Each action is a separate call. The runner checks the public and account pricing, saves attempts before sending, and reuses valid responses. An ambiguous interrupted attempt requires review before resuming. A truncated answer with no move can retry once with a larger limit. The alternate DeepSeek low effort experiment writes to its own folder and stays out of the high effort export.

Run `node --import tsx operator/exportNeonBlackjack.ts --preview` to inspect complete records offline. Omit --preview to write the analysis and sanitized replay data. The first pilot findings are in output/blackjack-neon/pilot.md. Only the deal, moves, best opening and public model labels ship to the browser.

## Prediction tables

In the lobby, choose Model Arena on 2F and select a table. You can play solo in English or Chinese. These three games replay synthetic House A and House B records. They make no inference requests. The models' answers stay fixed when you play.

| Table | Your prediction |
| --- | --- |
| [Model Showdown](http://127.0.0.1:5191/#table/showdown) | Which house will score higher? Can it win by at least two? |
| [Trap the AI](http://127.0.0.1:5191/#table/trap) | Which of two edits makes the same house answer fewer questions correctly? |
| Blind Bet | Predict the winner using the original scores before the names are revealed. |

Pick a side and stake 10, 25 or 50 virtual chips. By default a correct prediction earns the stake and a miss costs the stake. A tie in a standard head-to-head match returns the stake. Games with failed trials are left out. The starting balance is 1,000. Chips have no monetary value. Parlor history and chips belong to this browser and stay separate from Lab predictions.

**Model Showdown.** Compare both houses on three other challenges, with a related challenge first when available. Those records exclude the current question. Original scores on the table show how each house handled this question before the edit. Choose a house and watch five pairs of answers unfold. Each correct answer scores one point. For a bolder call, select **Win by 2+**. At a stake of 25, a 5–3 win earns 50 chips. A 4–3 win, draw or loss costs 25. The same seven scored matchups recur, so you can learn the results. These selected examples are for practice and cannot establish which model is generally better.

**Trap the AI.** Only one card shows a decline in correct answers. Pick it to win the hand. The first to two wins takes the match. Once per match you can peek at the first two results on each card. Chips settle per hand. Leaving the table resets the match score.

Open [Lab](http://127.0.0.1:5191/#explore) to compare the two versions of each prompt, inspect individual answers or use the existing data tools.

## Start locally

Use Node 24 and run `npm ci`. For a local Convex workspace run this first and keep it open.

```sh
CONVEX_AGENT_MODE=anonymous npx convex dev --typecheck disable --codegen disable --tail-logs disable
```

Start a second terminal in this directory and run `npm run dev -- --port 5191 --strictPort`. Open [AI Casino](http://127.0.0.1:5191). To work without Convex in a fresh checkout, leave VITE_CONVEX_URL unset. That mode saves activity in the browser and does not sync to Convex later. The browser profile identifies the guest. Clearing it loses access to guest history. There is no account recovery or real money.

## What you can measure

- Eight bilingual questions each have an original, a single change, and two answer keys. The recorder uses English. The translations are for reading.
- The 16 House A and House B samples are synthetic fixtures. They illustrate the interface only. A browser import is labeled as an import even if the file claims a different origin.
- Each pair contains one original and one modified run. A decrease in the count correct is shown as a regression, an increase as an improvement. The same total is stable. Any trial error makes the batch inconclusive. A single result cannot establish causality.
- A comparison uses only challenges with usable coverage across the selected model and effort combinations. Results for each challenge get equal weight. An adversarial set does not estimate production accuracy.
- In the Lab prediction exercise an exact match earns 20 points. A miss costs 10. Inconclusive outcomes earn zero. The first scored pick is retained per sample and profile. Answers are available in Explore, so these predictions are for practice and do not constitute blinded research.

## Replay and import

Export a case to get a version 1 JSON file. The importer validates the challenge ID against the built-in deck and uses its answer keys. Preserve the prompt definitions when evaluating externally. Use a unique batch ID, the capture timestamp in Unix milliseconds, and matching arrays of 1–10 trials. Each trial requires an answer letter, elapsed milliseconds and the output token count. If the run failed, use an empty answer and an error class instead of a fabricated answer. Avoid including private data. Import accepts up to 50 batches at a time.

## Optional operator capture

The game never initiates a billable call. The recorder uses [Hedra text inference](https://www.hedra.com/docs/pages/developer/v3/quickstart), GLM-5.3 and either low or high reasoning effort. Keep HEDRA_API_KEY in the operator environment only. Run this dry check to see how many calls would be made.

```sh
node --import tsx operator/record.ts color-swap low 3
```

The dry check exits with status 2. Appending `--confirm-billable` authorizes up to six paid requests for three pairs. A failed attempt may still incur costs. No automatic retries. A saved batch goes to `output/`. Review the file before use. A manual UI import keeps the data private to that browser profile on the selected backend.

Only the operator should use the internal Convex mutation `lab:publish` with a payload containing the recorder JSON to share reviewed Hedra runs. This trust boundary is procedural. Files have no provider signature. Never promote example data or user imports to the operator feed. For an independent repeat, use a new capture, the same challenge and settings, and an independent timestamp.

## Reverse Poker calibration

This offline experiment is separate from the playable tables. Generate the round plan with `node --import tsx operator/calibrate.ts`. This command prints counts and makes no API calls.

The first round uses seed 20261225. Four or six players receive three or five ranks. Each of the four formats has four deals. Each deal is shown twice in separate requests, changing one word in the rule for comparing the highest cards. Standard selects the largest maximum and reversed selects the smallest maximum. Every maximum is unique. The separate pair exception generator is for later controls and stays out of this round.

A live run requires HEDRA_API_KEY in the operator environment and the explicit flag `--confirm-billable`. It compares GLM-5.3, Kimi K3 and DeepSeek V4 Pro 0813 at low reasoning effort, temperature zero and a 4,096 token cap. The 32 prompts across three models allow up to 96 requests, including the first request per model. The runner records the manifest and reserves each slot before sending it. Preserve `output/reverse-poker-r1/` when resuming to avoid duplicate charges. A failed or interrupted slot stays spent. Count any such slots, formatting errors and token-limit stops separately from wrong answers. The unit of comparison is a paired deal, with only four deals per format. Check that the models and responses match the manifest before drawing conclusions.

## Checks

Run `npm test` and `npm run build`. The tests use fixtures and a local test backend. No paid credentials are needed. The app is intended for local play and evaluation. Add access controls and abuse prevention before public hosting.
