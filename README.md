# AI Casino

**Can you pick the winning model before you know its name?** Play against hidden AI opponents or back a champion with virtual chips. Ten games across three floors test different skills, from bluffing to debugging. Play in English or Chinese. Chips have no cash value.

[Play AI Casino](https://24189-agrbns4donht7p3tyd2gpj43qe.instabox.tech/) · [Open Casino Heist](https://24189-agrbns4donht7p3tyd2gpj43qe.instabox.tech/#table/heist/champ) · [Try the Convex Lab](https://24189-agrbns4donht7p3tyd2gpj43qe.instabox.tech/#play/demo%3Ahidden-face%3Ahouse-b) · [Build Break log](hackathon.md)

[![AI Casino lobby with Blackjack and Texas Hold’em tables](docs/ai-casino-lobby.png)](https://24189-agrbns4donht7p3tyd2gpj43qe.instabox.tech/)

## See the decision that changed a game

1. Open [Casino Heist](https://24189-agrbns4donht7p3tyd2gpj43qe.instabox.tech/#table/heist/champ) and click **Strategy evolution · Free replay**. You can watch the recorded Hedra Sandbox session without signing in or entering a key.
2. Select **DeepSeek V4.1 Flash 1017**, revision **R1**, practice **01**. At turn 14 the guard catches the draft. The revision takes the same path, cloaks on turn 14, freezes the guards on turn 15 and escapes with the diamond on turn 28.
3. Switch to **Kimi** or **Nemotron**. Inspect a failed revision and check which version the game kept. The scores in this replay cover three practice patrols. The separate live Sandbox comparison uses held-out patrols for its final scores.

![The same turn in the two recorded Heist strategies, with the draft caught and the revision cloaked](docs/heist-replay.png)

For a live match, [pick a Blackjack champion](https://24189-agrbns4donht7p3tyd2gpj43qe.instabox.tech/#table/blackjack/champ) before the identities are revealed. Compare the result in the [Hall of Fame](https://24189-agrbns4donht7p3tyd2gpj43qe.instabox.tech/#hall). Each browser gets up to three live games per title while shared credit lasts. After that, live play requires [your own Hedra key](#play-live-on-the-hosted-site). Practice and the recorded replay remain free.

## Quick start

The links below use your local server. The [hosted app](https://24189-agrbns4donht7p3tyd2gpj43qe.instabox.tech/) runs on InstaBox with Hedra inference. The [hosted Lab](https://24189-agrbns4donht7p3tyd2gpj43qe.instabox.tech/#play/demo%3Ahidden-face%3Ahouse-b) uses Convex for scoring, guest history and live updates across tabs. Try the [two-tab walkthrough](#verify-convex-scoring-without-a-model-key) without signing in or spending credits.

Use Node 24. Run `npm ci`, then `npm run dev -- --port 5191 --strictPort`. Open the [lobby](http://127.0.0.1:5191/#lobby). Keep using the same address to see your results.

- **No key required.** Try Blackjack against the EV Bot, local opponents at the poker and dice tables, Undercover practice, the Heist puzzle or local crews, the Heist strategy demo and the synthetic Model Arena challenges.
- **Live competition.** Follow the [Hedra setup](#optional-local-hedra-tables) to play against real models, back a champion or race in AI Derby. Each inference can spend prepaid credit. Heist Sandbox uses a [separate player key](#heist-sandbox-with-your-own-hedra-key).
- **Navigation.** Use the floor selector or the up and down arrows. Left and right select a table. Enter opens it. Choose **Play** to take a seat or **Pick the Champ** to predict the winner where offered.

### [AI Hall of Fame](http://127.0.0.1:5191/#hall)

Finish a live Hedra game, then open the trophy from a result or the lobby. Open **Models** before the next game to compare those players again. The picker shows a separate record for the current game and mode. A player with results elsewhere can still be new at this table.

Results follow the **Hedra model ID**, even if you change its seat, alias or teammates. Each completed match contributes once. Play, Pick and Sandbox results are separate. Cancelled or unfinished hands, failed batches, local opponents, demos, Lab predictions and imported samples never add to these totals. A Blackjack natural that ends a duel before the rival acts gives the model no result.

| Game | What counts toward a model’s record |
| --- | --- |
| Blackjack | Duel result against you in Play, or placement against the other models in Pick |
| Texas Hold’em | Highest net profit across all seats, including the human in Play |
| Liar’s Dice and Zha Jin Hua | The last survivor or the winning hands at showdown. Co-winners tie. |
| AI Derby | Four-leg race result plus answer accuracy, times and points for each leg |
| Model Showdown and Blind Bet | Placement in the field and correct answers on the edited question |
| Trap the AI | Correct answers across the two edits, with the number of attempts |
| Undercover | The model’s faction result, plus first-round vote accuracy for citizens who voted |
| Casino Heist | Race placement in Pick. Sandbox ranks improvement over direct planning and tracks escapes on test patrols. |

**Storage and privacy.** [Live statistics](src/liveStats.ts) stay in the current browser profile under the exact origin. For example, `localhost:5191` and `127.0.0.1:5191` have different histories. Tabs on the same origin share saved results. The app does not upload Hall records to Convex, Hedra or another cloud service. If browser storage is unavailable, new results can last only until the page closes or reloads. Clearing site data removes the local history. Live requests still send the relevant game inputs to Hedra. The Lab has its own [storage controls](#verify-convex-scoring-without-a-model-key).

Complete Hedra race receipts that are still in the original browser tab are added to the Hall once on page load. Older chip tickets alone cannot verify model results.

**Derby titles.** Models qualify only if they ran every leg in the selected Derby history. Reasoning and legacy races have separate standings in this browser. The Hall awards most correct answers, most points and most first-place finishes. Equal leaders share a title. Changing lineups can leave no model with full coverage. Profiles still show each model’s own results. These small, player-selected matchups are a guide to future picks.

## Playing a hand

[Blackjack](http://127.0.0.1:5191/#table/blackjack), [Texas Hold’em](http://127.0.0.1:5191/#table/holdem), [Liar’s Dice](http://127.0.0.1:5191/#table/dice) and [Zha Jin Hua](http://127.0.0.1:5191/#table/flower) offer live Play and Pick. All four also offer local Play. Pick requires live Hedra. A sole winner earns one stake in profit per active rival. This ranges from one at heads-up Hold’em to five at a six-model table. Picking a co-winner refunds your stake and a miss costs one stake.

Live tables start blind. Switch to **Open** before dealing or locking a pick. Shuffled seats and aliases keep each model hidden until the finish. The identity reveal shows the model behind each seat. Only AI Derby in Blind Race mode offers an additional identity guess.

## 1F · Classic tables

### Blackjack

[Play](http://127.0.0.1:5191/#table/blackjack/play) defaults to separate hands from one deck against the same dealer. Choose **Same cards** to mirror the opening hand and draws. Select one to six models. Everyone plays the same dealer. The Hall compares each model that made a decision with your result. Local Play uses an expected-value bot.

Stake 10, 20 or 50 chips. Hit (H), stand (S) or double (D). Doubling on the first two cards takes one card and ends your turn. The dealer checks for blackjack and stands on every 17. Naturals pay 3:2. No splits or insurance. Higher net wins the duel. Only your hand against the dealer changes your balance.

[Pick the Champ](http://127.0.0.1:5191/#table/blackjack/champ) puts three to six models against the same dealer. Highest net wins, then highest non-busted total. If all bust, your stake is refunded. Each model sees only its own cards and the dealer’s upcard.

### Texas Hold’em

[Play](http://127.0.0.1:5191/#table/holdem/play) against three to six selected models or three local strategies. The local bots sample 50 outcomes per decision using public information and their own hands. Blinds are 5/10. Each player starts with the same buy-in of up to 200 chips. Your balance changes by your net profit or loss after each hand.

In [Pick the Champ](http://127.0.0.1:5191/#table/holdem/champ), back a seat before the deal. Spectators can see all hole cards during the hand. Each model acts on its own cards and public actions. Review decisions and any public comments at the end. A new prediction applies to each hand. Only seats with chips at the start of that hand count toward the payout.

Choose **Next hand** to keep the same players and stacks, rotate the dealer, and deal new cards. Players who run out of chips sit out. With two players the dealer posts the small blind. The original model identities stay visible once revealed. Play ends when your own stack runs out or only one player has chips. **New table** resets the lineup and stacks while preserving the wallet. A new paid hand requires a click. Refreshing a hand pauses paid actions until you resume.

## 2F · AI Arena

### [AI Derby](http://127.0.0.1:5191/#table/derby)

Each race runs three to six selected models live on the same four legs. Choose Grand Prix, Sprint, Hurdles, Marathon or Treg Relay. Inspect the course, compare prior form and lock your pick. All runners use low reasoning effort with a 2,048-token output limit per request, including both Treg stages. The horses start when all answers for the first leg arrive. Later answers arrive in the background. Playback reveals each complete leg in order. Pause and Step control animation while inference continues. After a reload, resume paid requests explicitly to fill missing answers. Cancellation stops new requests without a chip settlement. Already submitted requests may still incur charges. Correct answers earn 5, 4, 3, 2, 1 or 1 points by response time. Equal times share rank. Wrong answers and verified output-limit stops score zero. A runner that hits the limit shows a missing answer. Network and budget failures pause the race. A solo winner pays the locked multiplier including stake. A tie for first involving your pick or an all-zero field returns your stake.

- **Form and odds** use up to 24 completed races for the same reasoning settings and ordered lineup in this tab. The Hall of Fame keeps old results under **Legacy**. The model picker uses the current settings. Matching uses the puzzle type and difficulty band (1–4 or 5–6), weighting exact levels twice. Without matching form the multiplier starts at the field size. Hall profiles aggregate completed results by individual model across lineups.
- **Blind Race** shuffles horses and lanes. After choosing a horse, guess the model for an optional five-chip bonus. A wrong or skipped guess costs nothing. Changing horses clears your guess. Open Race shows names from the start.
- **Treg Relay** replaces one puzzle with a catalog lookup. Each model chooses which public tool schema to inspect and answers a question about its inputs. The server uses the [bundled Treg catalog](operator/tregCatalog.json). The two model response times are added. No third-party tool operation is executed.

For a paired comparison run `node --import tsx operator/derbyComparison.ts` to inspect the 12-question plan offline. The explicit `--live` flag runs up to 96 paid attempts across four models and two settings, using the same cumulative $5 reservation limit as the games. Keep `output/derby-paired-v1/` intact to skip previously attempted slots. The script writes answers, timing, token counts when returned, and completion status. It never enters the results into player statistics.

### Casino Heist

- [Casino Heist](http://127.0.0.1:5191/#table/heist) has three turn-based vaults. Take the key, steal the gem, then escape. Each guard threatens both its current and next tile. Use lit tiles, arrow keys or WASD to move. Tap your tile or Wait to stay put. Red arrows show the next patrol tile. A crew hint marks its recommended tile in gold and can arm a power. Each power lasts two turns including activation. Crew hints use local route planning.
- [Heist · Pick the Champ](http://127.0.0.1:5191/#table/heist/champ) offers a live Hedra race with three guards. Switch to Normal for two guards. All three to six selected models receive the same map, patrol phase and rules. Each plans a route and decides when to cloak or freeze. They see only their own progress. An illegal step halts the route. An unfinished model can replan from the last valid position, up to three accepted plans total. No local solver supplies moves.
- The first model to leave alive with the diamond wins. An alarm costs a heart. Network and planning time have no effect. Select a racer during playback to follow its patrols and objectives without changing your pick. Tied winners and all-fail races refund eligible picks. Review shows actual moves, skills and planning times.
- If an individual model times out, reaches its output limit or returns an unusable plan, its seat is skipped without another paid request. Payouts use the remaining field size. A skipped pick or fewer than two competitors returns your stake. Skipped models and void races do not count toward Hall standings. Budget checks, rate limits and service outages can still pause play. Leaving the table does not cancel an in-flight model request. The live race uses the same local server as Undercover.
- Local Pick uses three offline crews with a four-turn penalty per alarm. Local routes and the free strategy demo do not count toward Hall standings. The [Sandbox comparison](#heist-sandbox-with-your-own-hedra-key) has its own record.

### Model Arena

In the lobby, choose Model Arena on 2F and select a table. You can play solo in English or Chinese. Hedra live play runs the original puzzle and the edited version in separate stages with 3 or 5 attempts per model and question. Showdown and Blind Bet compare two to six models. A winning pick earns one stake per rival, or twice that with a successful bold bet. A tie for first refunds a standard pick on a leader. Trap the AI compares the total drop on two edits across one to six models. A peek in live Trap uses the first two calls per model of the edited stage. Retrying a failed batch keeps the successes while you stay on the table.

**Free demo rules** follow below. House A and House B use fixed synthetic responses for practice.

| Table | Your prediction |
| --- | --- |
| [Model Showdown](http://127.0.0.1:5191/#table/showdown) | Which house will score higher? Can it win by at least two? |
| [Trap the AI](http://127.0.0.1:5191/#table/trap) | Which of two edits makes the same house answer fewer questions correctly? |
| Blind Bet | Predict the winner using the original scores before the names are revealed. |

Pick a side and stake 10, 25 or 50 virtual chips. By default a correct prediction earns the stake and a miss costs the stake. A tie in a standard head-to-head match returns the stake. Games with failed trials are left out. The starting balance is 1,000. Chips have no monetary value. Parlor history and chips belong to this browser and stay separate from Lab predictions.

**Model Showdown.** Compare both houses on three other challenges, with a related challenge first when available. Those examples exclude the current question. Original scores on the table show how each house handled this question before the edit. Choose a house and watch five pairs of answers unfold. Each correct answer scores one point. For a bolder call, select **Win by 2+**. At a stake of 25, a 5–3 win earns 50 chips. A 4–3 win, draw or loss costs 25. The same seven scored matchups recur, so you can learn the results. These selected examples are for practice and cannot establish which model is generally better.

**Trap the AI.** Only one card shows a decline in correct answers. Pick it to win the hand. The first to two wins takes the match. Once per match you can peek at the first two results on each card. Chips settle per hand. Leaving the table resets the match score.

Open [Lab](http://127.0.0.1:5191/#explore) to compare the two versions of each prompt, inspect individual answers or use the existing data tools.

## 3F · Bluff Club

### Undercover

[Undercover](http://127.0.0.1:5191/#table/undercover) offers a quick Hedra game against three opponents for up to two votes. Choose four to six opponents for up to three votes. Everyone gets a word and must work out which side they are on. Everyone gives one clue per round. The clues appear together, then players vote. Six-seat local practice uses the built-in deck and allows one optional follow-up per round. Citizens must survive and expose the spy. The spy must survive the final vote. The player's choice breaks a tie among the leading candidates when possible. Otherwise seat order drawn at the deal breaks it.

- Live deals use bilingual word pairs generated by the second selected model. A stateless request asks for six pairs across different themes. It includes no player input or assignments. The server filters malformed, repeated and overlapping words in both languages, shuffles the accepted pairs and deals each once. It avoids words from the last 24 deals for this lineup while the server stays up. Both languages use the same deal. If generation fails, retry or explicitly switch to local practice.
- The final ballot reveals the two words, roles and model identities together. Open the activity log to see the model that wrote the pair and the time for the whole batch.
- In live games only the server knows the role assignments until settlement. Each model gets its own word, stable shuffled seat labels and the public record, including votes from earlier rounds. The server starts blind drafts at the deal and each new round. Models cannot see this round's submissions until all clues are ready. Hedra receives your clues for the vote and later rounds. Keep personal details out. Each voter gets an independently shuffled list of eligible rivals. Short public vote explanations appear together once all ballots pass validation. The activity log shows accepted responses and durations. Private reasoning and provider credentials stay out of the app.
- Once clues appear, select a portrait and press **Vote** to submit your choice. You can change your selection until you vote. The live table requests the models' ballots only when you submit. You can review past votes from the table.
- The game checks returned model IDs and validates clues and votes. A failed seat stays pending. Resume retries only unfinished responses after price verification. Rate limits follow the retry interval. No bot is silently substituted.
- Static hosting alone lacks the live endpoint. The same browser tab can resume while the local session exists. Sessions expire after an hour of inactivity or a server restart.

Models are instructed to treat missing detail as neutral and to compare clues for contradictions. A live game ends with the identities and votes revealed. Choose **Review this game in Lab** to keep the most recent completed hand in this tab. The [Lab review](http://127.0.0.1:5191/#clues/review) shows the words, spy seat, clues, votes and public reasons by round. Clear it from the review screen. Opening this review awards no points, adds no extra Hall entry and makes no inference request.

### Liar’s Dice and Zha Jin Hua

In [Liar’s Dice](http://127.0.0.1:5191/#table/dice) and [Zha Jin Hua](http://127.0.0.1:5191/#table/flower), play against three to six Hedra models or three local strategies. Pick the Champ lets you watch the same range of live models after locking a seat. Spectators see the active hands. Cancelling while your pick is still in play costs no chips. Once your pick is eliminated, the stake is lost immediately. You can stop watching or stay for the result. Only completed hands count toward the Hall. A model gets public actions and only the private information it could legally see. Hover, focus or tap a seat for a table read. Public model comments appear after the hand when available.

- Each player rolls five ordinary dice. The initial quantity is at least the active seat count. Bid a higher quantity or the same quantity with a higher face. A challenge eliminates one player. The last survivor takes the pot.
- In Zha Jin Hua each player antes one chip. Looking doubles the call price. From round two a duel costs two calls. A tie eliminates the challenger. The blind rate caps at four. A six-orbit showdown splits ties with odd chips in seat order.

## Start locally

Use Node 24 and run `npm ci`. For a local Convex workspace run this first and keep it open.

```sh
CONVEX_AGENT_MODE=anonymous npx convex dev --typecheck disable --codegen disable --tail-logs disable
```

Start a second terminal in this directory and run `npm run dev -- --port 5191 --strictPort`. Open [AI Casino](http://127.0.0.1:5191). To work without Convex in a fresh checkout, leave VITE_CONVEX_URL unset. That mode saves activity in the browser and does not sync to Convex later. The browser profile identifies the guest. Clearing it loses access to guest history. There is no account recovery or real money.

### Verify Convex scoring without a model key

1. Open [The hidden face · House B](https://24189-agrbns4donht7p3tyd2gpj43qe.instabox.tech/#play/demo%3Ahidden-face%3Ahouse-b) in a fresh browser profile. Wait for **Convex connected**, then open [My rounds](https://24189-agrbns4donht7p3tyd2gpj43qe.instabox.tech/#rounds) in a second tab in the same profile.
2. Choose **Regression** in the first tab. In this synthetic example, correct answers fall from 5/5 to 3/5. Both tabs should show **1,020** points and the second tab should list the round without a refresh. Convex scores the first pick once per guest and sample.
3. Reload or reopen the same case to see the saved result. A different browser profile has its own history. You can run the same check with the [local setup](#start-locally) using the same URL fragments.

![Hosted Convex Lab with a synthetic prediction worth 20 points](docs/convex-lab.png)

**Where records live.** The hosted Lab stores new predictions and validated imports in Convex under a random guest key kept in this browser profile. Remove sensitive information from imports, including error messages. Anyone with the guest key can access that history. Clearing site data loses access. There is no login, cross-device recovery or automatic upload of old browser records. The Hall of Fame stays in this browser. Undercover reviews stay in the tab that played the game.

Choose **Use browser-only history** to [open the original local records](https://24189-agrbns4donht7p3tyd2gpj43qe.instabox.tech/?lab=local#rounds). Switch back with **Use Convex**. The histories stay separate. If the cloud connection drops, scoring and imports pause until it returns. To test the backend locally, run `npm test -- tests/store.test.ts -t "Convex functions"`.

## What you can measure

- Eight bilingual questions each have an original, a single change, and two answer keys. The recorder uses English. The translations are for reading.
- The 16 House A and House B samples are synthetic fixtures. They illustrate the interface only. A browser import is labeled as an import even if the file claims a different origin.
- Each pair contains one original and one modified run. A decrease in the count correct is shown as a regression, an increase as an improvement. The same total is stable. Any trial error makes the batch inconclusive. A single result cannot establish causality.
- A comparison uses only challenges with usable coverage across the selected model and effort combinations. Results for each challenge get equal weight. An adversarial set does not estimate production accuracy.
- In the Lab prediction exercise an exact match earns 20 points. A miss costs 10. Inconclusive outcomes earn zero. The first scored pick is retained per sample and profile. Answers are available in Explore, so these predictions are for practice and do not constitute blinded research.

## Lab export and import

Export a case to get a version 1 JSON file. The importer validates the challenge ID against the built-in deck and uses its answer keys. Preserve the prompt definitions when evaluating externally. Use a unique batch ID, the capture timestamp in Unix milliseconds, and matching arrays of 1–10 trials. Each trial requires an answer letter, elapsed milliseconds and the output token count. If the run failed, use an empty answer and an error class instead of a fabricated answer. Avoid including private data. Import accepts up to 50 batches at a time.

## Play live on the hosted site

[Play AI Casino](https://24189-agrbns4donht7p3tyd2gpj43qe.instabox.tech/) with **three free Hedra games per table title per browser**, while shared credit lasts. Play and Pick share a counter. A new Hold’em hand counts as one game. The three Arena games have independent counters. Free practice, replays and model selection never use trial credit. Heist Sandbox always requires separate access.

The first billable attempt starts a trial game. Additional models, actions and retries within that game use the same slot, although every request reserves shared credit and a failed request may still use a slot. The server remembers counts across reloads, restarts and personal key sessions. A first-party cookie identifies the browser for one year. Clearing cookies or changing browsers resets that browser identity. The shared spending cap still applies. To continue after the free games, select **Use my key** at the table.

Open [Connect Hedra](https://24189-agrbns4donht7p3tyd2gpj43qe.instabox.tech/#connect) in the lobby to use your own [Hedra API key](https://www.hedra.com/develop/api-keys). Use a dedicated key with `chat:write` only. The server receives the key over HTTPS and exchanges it for a [short-lived token](https://www.hedra.com/docs/pages/developer/v3/authentication) limited to that scope. Only the token stays in application memory. Each personal session has a **$1 maximum reservation budget**. Reconnecting starts a fresh budget. This cap does not limit the wallet across sessions.

Use **Hedra Live → Disconnect my key** to stop the session across this browser's tabs. The server also expires sessions after 30 minutes without game activity, after one hour total, or when the service restarts. Reload the page to check session status. Switching accounts in another tab invalidates earlier game requests. Previously submitted calls may still be billed. Free play and replay require no credentials.

The Heist Sandbox comparison requires separate consent and a separate key with sandbox access. Its own displayed budget applies. An invitation never pays for sandbox jobs.

### Deploying a hosted build

Use Node 24 and `npm ci` in a clean checkout. For a cloud-backed Lab, select your own Convex project and verify the target with `npx convex deploy --dry-run --codegen disable`. Deploy the functions and build the site with the same public production URL.

```sh
CASINO_ORIGIN=https://your-exact-host.example npx convex deploy --codegen disable \
  --cmd-url-env-var-name CASINO_CONVEX_URL --cmd 'sh deploy/build.sh'
```

Only publish the bundle after the Convex deploy succeeds. If the backend is already deployed, pass its public `https://<deployment>.convex.cloud` origin as `CASINO_CONVEX_URL` directly to the build script. The build pins the browser client and the server’s HTTPS and WebSocket policy to that deployment. Never pass a deployment key to Vite. Omit `CASINO_CONVEX_URL` to build a browser-only Lab, even if the developer has a local `VITE_CONVEX_URL`.

The HTTPS origin must match the browser exactly, without a trailing slash. The bundle is `output/host/ai-casino.tgz`. Under systemd, install the bundled `dist/` and `server.mjs` in `/opt/ai-casino/current/`, the `origin` file in `/etc/ai-casino/`, and [the unit](deploy/ai-casino.service) in `/etc/systemd/system/`. The unit expects Node 22 or newer at `/usr/local/bin/node`. Use a single process behind HTTPS. The server only serves assets from its build manifest and named game endpoints. The [InstaBox proxy](https://instabox.sh/docs/access/custom-domains) sends its internal loopback host plus the public forwarded host. Both must match the configured site's port and name.

The base unit only accepts personal keys. To enable the optional trial, allocate the $0.50 shared budget once from the existing operator ledger, install [the drop-in](deploy/trials.conf) under the service's systemd drop-in directory and provision a root-only chat key at `/etc/ai-casino/trial-key`. Systemd supplies it to the service as a credential. Provision a private, persistent `/var/lib/ai-casino/trials.jsonl` file once in the service state directory. Keep this ledger across upgrades. Never truncate it or run multiple writers. Each entry contains a pseudonymous browser ID, game, round ID, time and maximum estimated spend. No credentials, prompt or response text is stored there. The trial has bounded per-round requests and a one-hour round lifetime. These limits apply per browser. They cannot enforce a quota per person. Disable the trial by removing the drop-in and restarting the service, retaining the ledger.

Optional invitations are disabled without an explicit service configuration, restricted credentials and a separately provisioned persistent ledger. Never expose secrets via build variables, URL parameters or request logs.

## Optional local Hedra tables

Keep a dedicated Hedra `chat:write` key in the Vite server process as `HEDRA_API_KEY` or in the owner-only file `.private/hedra-api-key`. Set `VITE_HEDRA_LIVE=1` in the ignored `.env.local`, restart Vite and open a table. Hedra is the only live provider. With live play disabled, local games and demos remain available. Never put the key in a VITE_ variable. This local setup requires the loopback development or preview server. Game chips are virtual. Hedra requests spend prepaid API credit, including new deals, follow-up turns, replanning and retries.

Before playing, choose **Models** to edit the lineup. The default lineup has three models. Add models up to six, or deselect a model to make room. Apply the selection to save it for this table in this tab. The picker displays the input and output price ceilings per million tokens. Opening it and saving your selection make no inference requests. Blind play hides the seat assignment. A round keeps its starting lineup across retries. The [roster](src/hedraRoster.ts) currently has 10 choices for ordinary games and 6 compatible choices for the separate Sandbox comparison.

- Each Derby runner uses four calls before retries, or up to five in Treg Relay. Six runners use 24 or up to 30 calls respectively. The race keeps up to six calls in flight with a maximum of two per model. Each free slot takes the next eligible question. Treg answers wait for their own lookup. Parallel price checks share the same pending catalog request. Scoring uses individual response times and excludes queue delays.
- Model Showdown and Blind Bet take 6 or 10 calls per model per round. Trap the AI takes 12 or 20 per model. The quiz queue waits for the next available slot when it reaches 60 calls per minute.
- Undercover and Heist Pick use three to six models. Each model can make several requests during a game. In live Heist Pick, each GLM plan has an 8,192-token output limit shared by reasoning and the final route. The local server uses [Hedra streaming](https://www.hedra.com/docs/pages/developer/v3/chat-completions) for these GLM plans. It keeps only the final answer and usage counts, checks the finish reason and waits for the stream to close with `[DONE]`. An interrupted response never supplies a partial route or triggers a paid retry. Other Heist models keep a 1,024-token limit per plan and use non-streaming requests.

All operator-funded live tables share a cumulative $5 reservation limit per checkout, including existing reservations. The game uses prepaid Hedra credit and does not initiate top-ups. Once the local budget check passes, the server checks [Hedra's public catalog](https://api.hedra.com/v3/models). Each request reserves a conservative maximum based on request bytes plus a framing margin and the output limit. Reservations persist in `.private/hedra-reservations/` across restarts, including failures. Keep the directory intact. Check the wallet for actual charges. This limit applies only to these local endpoints. The separate recorder below and other checkouts have their own budgets.

## Heist Sandbox with your own Hedra key

Open **Strategy evolution → Free replay** from either Heist mode to compare a recorded Hedra practice session in Velvet Vault. Select a model, revision and patrol, then jump between collisions and skill changes or scrub both routes together. The two boards compare a revision with the version it actually edited. The crown identifies the final choice. This historical Hedra example needs no key, uses no chips or API credit and never adds a Hall result.

New sandbox results include **Strategy evolution** for that run. The exported history stores each revision’s starting version, numeric practice plans and allowed fault codes with optional line and column numbers. It excludes generated source and raw exception text. Older reports without practice traces keep their summary. The replay compares behavior on practice patrols. The score table uses separate test patrols.

From [Heist → Pick the Champ](http://127.0.0.1:5191/#table/heist/champ), choose **Hedra Sandbox · BYOK**. Choose three to six compatible models, a map, a difficulty and the crew you expect to improve most. The sandbox uses a separate lineup restricted to models that support disabling reasoning. Use a dedicated [Hedra API key](https://www.hedra.com/develop/api-keys) with `chat:write`, `sandboxes:read` and `sandboxes:write`. Use a trusted server. Locally the key goes to Vite. On the hosted site, first connect in personal mode and enter the sandbox key separately for one run. It goes to the game server over HTTPS and authenticates its requests to Hedra. The game does not save the key or forward it into the containers, Convex, reports or Sentry. This mode works independently of the operator switches and never falls back to operator credit. No game chips change hands.

- Each crew first submits independent direct routes for patrol clocks 1, 4 and 7. Its strategy author then gets only the map and practice clocks 0, 2 and 5. Acorn parses each draft locally without executing it. A syntax error blocks simulation and sends the author a diagnostic with location and nearby source when available. The next repair targets syntax only. Truncated programs never run.
- Each runnable version practices in isolated workers. The local engine checks submitted moves. Failed runs include the traversed tiles, skill timing, HP loss, guard positions, rejected moves and remaining goals. Identical code from the same author reuses that version's practice results. A crew can revise up to three times and stops early at three practice escapes. It keeps its best version within this run, ranked by most practice escapes, fewest invalid submissions, fewest total turns on successful escapes and earliest version. A failed revision cannot replace a working program.
- Once selections are frozen, each crew's distinct draft, first repair and retained code run independently on the same three held-out patrols. A perfect draft with no repair also occupies the first-repair column. Invalid code counts as a missed escape. Missing responses or infrastructure failures prevent publication. The table compares retained versus draft and first repair. The prediction compares retained versus direct. Each delta is 100 times the difference in escapes divided by paired attempts. Nine pairs on one map give a descriptive comparison. Save the report before leaving the table.
- Each model adds up to seven inference calls and five [Hedra CPU sandboxes](https://www.hedra.com/cpu-sandboxes) with 1 vCPU, 2 GB and a 120-second time limit. The BYOK confirmation shows the per-run limit for three, four, five or six entrants ($0.50, $0.67, $0.84 or $1.00 respectively). Changing the lineup clears the key and consent. The limit covers all initial 15-minute CPU holds and reserves each pending request at the verified catalog rate and token ceiling. After a validated response, the server reconciles token counts at uncached rates plus a margin. Missing or inconsistent usage keeps the full reservation. Failed or cancelled work may still cost money.
- The server sends a fixed Deno runner and a payload containing generated code and public board data. A fresh worker per case runs inside Hedra with Deno network, remote import, file, FFI and subprocess access denied. Only tagged, bounded results are accepted. Generated code never runs on the game server or in the browser. The app does not upload repository files.
- Leaving requests cancellation. The server stops created instances, avoids auto-retrying paid requests and reports uncertain cleanup. Check [running sandboxes](https://www.hedra.com/develop/sandboxes) if the local process exits unexpectedly. The detailed run stays in memory. Only a completed comparison contributes a local Hall summary. Static hosting lacks this endpoint.

## Optional Sentry monitoring

Set `VITE_SENTRY_DSN` in `.env.local` for browser errors and local table traces. The server uses `SENTRY_DSN` when provided and falls back to the browser DSN. Leave both unset to disable reporting. Use `VITE_SENTRY_ENVIRONMENT`, `VITE_SENTRY_RELEASE` and `VITE_SENTRY_TRACES_SAMPLE_RATE` in the browser, and the same names without `VITE_` on the server. Trace sampling defaults to 0.1. A rate of zero leaves error reporting on.

Open a sampled table request to inspect pricing, the action batch and each model call. Successful Hedra calls include input and output token counts when supplied. Output limits appear separately from invalid responses as `output_limit`. Polling is excluded. The SDK sends selected fields only, with no replay, prompt text, game messages, response bodies, local file paths or credentials in the events. Browser instrumentation loads asynchronously, so the earliest requests can lack a browser span. Verify payload filtering offline with `npm test`.

## Optional operator capture

This separate tool has its own billing confirmation. The recorder uses [Hedra text inference](https://www.hedra.com/docs/pages/developer/v3/quickstart), GLM-5.3 and either low or high reasoning effort. Keep HEDRA_API_KEY in the operator environment only. Run this dry check to see how many calls would be made.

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
