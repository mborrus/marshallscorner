# NYRR Team Standings & Promotion Forecast — Notes

Everything learned building `/nyrr` (Oct 2026), so the next round of work starts from here.
Focus team: **Manhattan Track Club (`ManTC`)**, in **Open Men B** and **Open Women B**.
**Top 2 in a division get promoted** to the next level (A).

## Where things live

| What | Where |
|---|---|
| Page (tabs, live standings, race-by-race) | `src/app/nyrr/page.tsx` |
| Forecast view, range chart, tabs | `src/app/nyrr/ForecastView.tsx`, `RangeChart.tsx`, `DivisionTabs.tsx`, `PointsChart.tsx` |
| Live standings fetch (ISR, 6h) | `src/lib/nyrr/standings.ts` |
| Model + simulation (pure functions, all tuned constants) | `src/lib/nyrr/model.ts` |
| NYRR API data collection | `src/lib/nyrr/collect.ts` |
| Forecast/lineup types + readers | `src/lib/nyrr/forecast.ts` |
| Build step → `content/nyrr/generated/forecast.json` | `scripts/build_nyrr_forecast.ts` (`npm run build:nyrr`, part of `prebuild`) |
| Team sign-up / asked lists (hashed names) | `content/nyrr/lineups.json`, written by `scripts/nyrr_lineup.ts` |
| Backtests and calibration analyses | `scripts/nyrr_research/` (see bottom) |

Tests: `npm test` (node's test runner via tsx; `src/lib/nyrr/*.test.ts`) covers scoring, ties,
odds summing to 2 and 1, lineups, as-of seasons, turnout, projections, course and name matching.

The build checks the forecast before writing it (odds add up, values in range, every remaining
race has a predicted time, history covers every completed race, outright and tied odds bracket the split
ones) and gives up after 5 minutes. On any failure it keeps the last good `forecast.json` and the site build
continues. With `NYRR_STRICT=1` (the weekly job) a failed run exits with an error instead, and waits up to 12
minutes.

**NYRR rate limits.** A build makes ~1,100 requests. Sent 8 at a time with no gaps, GitHub's runner got
HTTP 429 on Nov 3 and the forecast silently wasn't rebuilt (the job still said success and committed only
the snapshot). `fetchNyrr` now spaces requests 60 ms apart (a build takes ~1.5–2.5 min) and on a 429 holds
every request back (5 s, 10 s, 20 s, 40 s, 60 s, or NYRR's `retry-after`) before trying again.

`NYRR_YEAR=2025 npm run build:nyrr` rebuilds a past season (useful for checking a finished season or a
big division). MTC was in the C divisions in 2025 (~300 teams each; men 2nd, women 1st, so both were
promoted to B for 2026). The fit and the simulation's standings are written to stay fast for divisions that
size (indexed observations, one sort per simulated season); a 2025 C-division rebuild takes ~2 minutes.

The live standings refresh hourly; the forecast refreshes on deploy and from the weekly job below. If NYRR's
site doesn't answer (it sometimes fails during a build, and ISR would then cache the error page), `/nyrr`
falls back to the standings saved in `forecast.json` (`standingsFromForecast`) with a note saying how old
they are, and tries again within the hour.

**Weekly job** (`.github/workflows/nyrr-weekly.yml`, Tuesdays and Fridays 15:17 UTC, plus a manual "Run
workflow" button): `scripts/nyrr_snapshot.ts` fetches MTC's divisions (points per team per race) and saves
`content/nyrr/snapshots/<date>.json` only if it differs from the latest one. No change → the job stops there
(no rebuild, commit or deploy). Change → `npm run build:nyrr` with `NYRR_STRICT=1` (one retry after 3
minutes) and one commit of `content/nyrr`, whose push triggers a Vercel deploy. If the rebuild fails the job
fails and commits nothing, so the next run sees the same new results and tries again. The snapshots are the
"as posted" record that NYRR doesn't keep (first one: Oct 30, 2026). If new results are out, the page shows
a "forecast is out of date" note. If NYRR is unreachable during a site build, the last committed
`forecast.json` is kept.

## NYRR API (`https://rmsprodapi.nyrr.org/api/v2`, all POST JSON)

Same endpoints as the `mborrus/nyrr-results-api` package; the site calls them with `fetch` directly.

- `ClubStandings/getYears`, `getDivisionsResults {year}` (all divisions, no per-race detail),
  `getDivisionResults {year, divisionCode}` (per-race points in `eventDetails`), `getTeams {year}`.
- `awards/teamAwards {eventCode, teamCode, gender, minimumAge:"0"}` → team score:
  `summaryTime` (ms, sum of scorers) and `runnersCount`. Empty when no full team.
- `awards/teamAwardRunners {eventCode, teamCode, teamGender, teamMinimumAge}` → the scorers only.
- `teams/teamRunners {eventCode, teamCode, pageIndex, pageSize}` → **every** team finisher
  (both genders; filter by `gender`). `eventCode` is required. Max useful `pageSize` 100.
- `runners/races {runnerId}` → all of a runner's NYRR races (not used yet; could improve projections).

Quirks:
- **`runnerId` is per race result, not per person.** Match people by name (`runnerKey`).
- Names vary: Matt/Matthew, Jackie/Jacqueline, Kim/Kimberly, Howie/Howard. `sameRunner()`
  matches same last name + first 3 letters of first name.
- Upcoming events have `_draft` codes (`M2026_draft`, `26TC15K_draft`); codes may change when published.
  Match races across years by `raceKey(eventName)` (strips years).
- A race can be "published" with 0 points for everyone (2025 SI Half `25SIHALF_draft`) — treat as dropped.
- Python `urllib` gets **403 without a User-Agent**; curl and Node fetch are fine.
- Division "C" includes hundreds of teams; leave it out of calibration.
- In the cloud dev container, Node needs `NODE_USE_ENV_PROXY=1 NODE_EXTRA_CA_CERTS=/root/.ccr/ca-bundle.crt`.
  Set `NYRR_CACHE_DIR` to cache API responses between runs.

## Scoring rules (verified against standings)

- Team places within a division score **15, 12, 10, 8, 6, 5, 4, 3, 2, 1**; full teams placing
  11th+ get **1**; no full team gets **0** (one oddity: MTC men got 1 pt at 2026 Queens 10K
  without an award row).
- Team score = combined time of the top N team finishers of that gender. **N = 5 at most races,
  3 at the NYC Marathon, 10 at the Team Championships.**
- **Team Championships count double** (30, 24, 20, …).
- **The year-end ranking drops each team's lowest race score: one in 2025 and 2026, two before that**
  (a missed race counts as 0). **2026: one score dropped, best 11 of 12** (a teammate confirmed it on Nov 12,
  after we had assumed two). It matches NYRR's data: in final standings NYRR blanks each team's dropped
  scores (`points: null`, different races for each team) and `totalPoints` / `teamPlace` use the rest.
  2022 best 9 of 11, 2023 best 8 of 10, 2024 best 9 of 11 (two blanked per team); **2025 best 9 of 10 (one
  blanked per team)**. Older club pages still say two (NY Flyers' 2024 page: "the lowest two scores for each
  club will be automatically dropped"). NYRR's own rules page sits behind a waiting room. `droppedRaces` in
  `DEFAULT_PARAMS` is 1 and needs checking each season.
  During a season NYRR's running totals add every race. `counted` in `forecast.json` = points so far with
  the lowest already dropped: the final is this plus what's scored in the races left, unless a new score is
  lower than the one left out (then the new one is left out instead).
  **Side effect for past seasons:** a blanked score looks like a missed race in the points data, so
  "fielded" must come from the team award (it does), and past-season backtests must not drop scores again
  (`season_backtest.ts` passes `droppedRaces: 0`). Promotions 2022–2025 all match the post-drop top 2.
- **NYRR's team-results lookup (`awards/teamAwards`) leaves out some full teams** (often ones placed 10th+:
  e.g. Van Cortlandt men, QDR/Taconic/West Side women at the 2026 marathon, all given 1 point). So
  "fielded a full team" = a listed team score **or** any points that race (`TeamRace.fielded`), including in
  past-season attendance (`seasonPoints`). Before this fix turnout was undercounted; turnout Brier in the
  pre-marathon backtest 0.094 → 0.073, and marathon turnout turned out to be ~98% (model said ~91%).
- **Age-group divisions** (40M, 50W, …) score only older runners (team awards with `minimumAge` 40+). The
  forecast and tabs cover open A/B/C divisions only (`isOpenDivision`). MTC men scored in 40M at the 2026
  marathon; including it made the build 6+ minutes and gave two "men" tabs.
- **Ties share a place**, including 1st: CPTC and Running for Ayotzinapa both finished the 2025 40M division
  on 112 and both are listed in place 1 (also BTR and NYAC level in 2nd in 2025 AM, 2024 AM 4th, several 6ths). No tiebreak shows in the data and
  none was found written down (searched Nov 11). No tie has landed on a promotion line in 2022–2025, so how
  NYRR would pick between two teams level for 2nd is unknown. The sim reports ties as their own outcome
  (`pFirstOutright` / `pFirstTied`, `pTop2Outright` / `pTop2Tied`, and the same per needs row); `pFirst` and
  `pTop2` still split a tie evenly for charts and checks. `scripts/nyrr_research/ties.ts` lists past ties.
- One unexplained case: URC at 2026 Team Champs placed 2nd on time but got 12 pts (probably a DQ).
- 2026 remaining races (as of Oct 24): **NYC Marathon (Nov 1)** and **Ted Corbitt 15K (Dec 5)**.
  Both counted in 2022–2025 too.

## The model

### Team strength (team level)
- Per race, team score `x = log(average scorer time)`. Fit `x = teamStrength + raceEffect`
  (weighted alternating least squares) so course/weather/distance drop out.
- Data: this season's races **plus last season's** (`collectPastScores`: every current team's
  scores at last year's club races, whatever division it was in).
- Weights: recency half-life **90 days** × distance similarity `exp(-|log(D_target/D)| / 1.5)`.
  With 90 days, last season counts a lot before the first races and fades to almost nothing.
- Team noise = shrunk residual SD (prior of 3 races at `teamSigmaPrior` 0.045; residual degrees of
  freedom = races − 1) + strength standard error.
- Target race time level: Riegel (exponent 1.06) from the most similar races, plus a per-course
  offset (`COURSE_OFFSETS`) or the marathon offset (−3.2%, negative because only 3 scorers count).

### Key findings that shaped it
1. **Teams bunch up at the marathon.** Only ~60% of the gap between teams carries over
   (`strengthScaleMarathon = 0.6`; 0.57 before last season's data was added); the 15K keeps ~100%. Strong teams run ~4% slower than
   their form, weak teams ~2% faster. Ignoring this made the first version say Men B needed a
   **2:28** top-3 average to win the marathon; real Men B winners were 2:44 / 2:49 / 2:35 / 2:38
   (2022–2025). After the fix every B-division winner fell inside the model's 10–90% range.
2. Extra race-day noise on top of team consistency: marathon 0.031, other 0.02 (log scale).
   **The marathon differs by division level** (`paramsForDivision`, 8 marathons each, 2022–2025):
   A teams carry ~74% of their gap into the marathon (extra noise 0.02, level −0.4%), B teams only ~32%
   (B women ~19%; extra noise 0.04, level −5.1%). Separate settings left promotion odds the same but fixed
   A-division winning times (were 3–7 min too fast) and cut the time-level error 0.038 → 0.031.
3. **Turnout matters a lot** and team history at the *same race* is the best predictor
   (`historyWeight = 6`: a past season at that race counts like 6 of this season's races).
   Participation Brier went 0.115 (no history) → 0.088.
4. Backtest (2022–2025 A+B, from the pre-marathon point): final top-2 Brier **0.020** vs
   **0.027** for "current top 2". 50/50 calls came true about half the time.

### Whole-season backtest (`season_backtest.ts`, Oct 30)
Replays every 2022–2025 A/B season race by race: promotion odds after each race vs final top 2, and
each team's predicted time and turnout at the next race.

| Races left | Model Brier | "Current top 2" Brier |
|---|---|---|
| 1–2 | 0.019 | 0.029 |
| 3–5 | 0.024 | 0.033 |
| 6–8 | 0.035 | 0.083 |
| 9+ | 0.069 | 0.142 |

What it found and what changed:
- **One-race bug:** with one race of data a team's spread came out as zero, so next-race time
  predictions were 2.2× too confident. Fixed with a fixed prior spread and races − 1 degrees of freedom.
- **Turnout was underpredicted early** (61% vs 79% actual after race 1) because the formula started from
  50%. Now starts from 80% (`turnoutPrior`). Turnout Brier after race 1: 0.153 → 0.116.
- **Teams written off early** (no full team in the first races → assumed weakest; URC 2022, WSX 2023,
  LWTC 2023 later went top 2). Adding last season's results fixed most: early log-loss 0.274 → 0.227,
  confident early misses 5 → 1. Overall season log-loss 0.124 → 0.114.
- Recency half-life: 90 days beat 120 and 180; 60–75 about the same.
- **Tried and dropped (made things worse):** a season-long turnout slump per team (correlated turnout),
  and form that drifts race to race. The one big late collapse (team "101", 2024 Women B: led 82–53 after
  Team Champs, finished 3rd after skipping races) looks like a one-off.
- Overall calibration is good; remaining weak spot: calls above 98% are right ~95% of the time.
- **Courses have stable personalities** (team time vs Riegel from similar races, ±~2% year to year):
  5th Ave Mile −6%, Brooklyn Half −5%, NYC Half −3%, Bronx 10M −2%, Queens 10K −1.4%, Team Champs +1%,
  SI Half +3%, Harlem 5K +3.4%, Ted Corbitt +4.3%. These only move predicted times, not odds.

### Corbitt 15K backtest, Men B (`corbitt_backtest.ts`, Dec 4, 2026)
The model rerun just before each past Corbitt, with no sign-up lists, vs the real team averages
(5 scorers). "Miss" is actual minus predicted median; + means slower than predicted.

| Year | 1st pred / actual | 2nd pred / actual | 3rd pred / actual |
|---|---|---|---|
| 2023 | 56:45 / 55:23 (−1:21) | 1:00:26 / 59:57 (−0:29) | 1:02:59 / 1:04:50 (+1:51) |
| 2024 | 55:19 / 57:23 (+2:04) | 58:45 / 58:53 (+0:08) | 1:01:00 / 1:01:25 (+0:24) |
| 2025 | 55:50 / 57:46 (+1:56) | 58:20 / 1:01:51 (+3:31) | 1:00:01 / 1:05:24 (+5:23) |
| 2026 (same method) | 54:41 | 56:55 | 58:36 |

- On average the predicted 1st was ~0:53 too fast, 2nd ~1:03 too fast, 3rd ~2:33 too fast.
  Seven of the nine actuals landed inside the 10–90% range; 2025's 2nd and 3rd were slower than it.
- 2025's big miss was turnout: Henwood's Hounds (in the promotion fight) didn't field a full team,
  so slower teams took 2nd and 3rd.
- Per team (26 team results): actual was 2.9% slower than predicted on average, typical miss 6.8%.
  The large misses are back-of-division teams scraping together 5 runners (+10% to +18%); the
  contending teams were within about ±5%.
- Why 2026 looks faster: four teams (Rebeldes, Lone Wolf, Hellgate, MTC) are each predicted at
  about 57:30–58:05, where past years had one strong team and a gap. With several close teams,
  the 2nd-best average is likely to be fast.

### Runner-level findings (2023–2025 A+B rosters, ~18,000 runner-seasons)
Chance a runner races it for the team, by club races run before the marathon:

| Races | Marathon (no / yes ran it last year) | Corbitt 15K (no / yes) |
|---|---|---|
| 1 | 19% / 36% | 4% / 14% |
| 2 | 30% / 53% | 8% / 24% |
| 3 | 34% / 64% | 11% / 27% |
| 4–5 | 40% / 73% | 15% / 36% |
| 6–7 | 48% / 85% | 26% / 47% |
| 8+ | 54% / 90% | 56% / 74% |

- **Speed doesn't predict marathon attendance** (fastest regulars ~50%, same as others). At the
  15K, faster runners attend a bit more (29% vs 17%).
- **31% of marathon team scorers had not run a single earlier club race that year for the team**
  (14% at the Corbitt). Half of all team marathon finishers are "unknowns". So rosters can't
  predict marathon lineups.
- Result: adding runner-level turnout to team turnout **hurt** at the marathon in every test
  year (weight 0) and **helped slightly** at the 15K in every test year (weight 0.25).
- Individual times vs straight Riegel 1.06 projection: marathon **+6.4%** slower (median), 15K **+1.7%**.
  The marathon penalty is about the same projecting from a 5K (+6.1%), 10K (+6.7%) or half (+5.5%), so it's
  a "marathons are hard" effect, applied only to results at least 1.3x shorter (not to a past marathon).
- `runners/races` (person-level history, incl. non-club races) is used when a runner has no comparable club
  result this season: their comparable NYRR races in the 13 months before. Tested on 2024–2025
  (`fallback_projection.ts`): marathon error spread 0.149 → 0.127 (361 runners), 15K median abs error
  10.6% → 3.3% (18 runners). 18 months let stale results override fresh form.
  Residual spread is skewed (blow-ups); the sim samples empirical quantiles (`RUNNER_RESIDUALS`).
- Simulating a team's top-k from its finishers this way is unbiased for 3–15 finishers
  (−1% to +0.6%), ~82% of real team scores inside the 10–90% range. Slightly fast (+2%) for 16+.

### Known lineups (`content/nyrr/lineups.json`)
- When MTC's list for a race exists, MTC is simulated **runner by runner** for that race; other
  teams stay team-level.
- `signed-up` list: listed runners 85% to finish; unlisted roster runners keep 25% of their usual chance.
- `asked` list (invited, not confirmed): listed runners max(50%, usual); everyone else keeps their usual chance.
  **The 50% is an uncalibrated assumption.**
- Names are stored as SHA-256 hashes of `runnerKey` because the repo is public and lists come from a
  private team app. **The page never shows who is on a list** (Marshall's call, Oct 30): no marks, the
  runner table shows each runner's usual history-based chance (not the list-adjusted one), sorts by
  projected time, leaves out list-only runners who haven't raced this year, and per-runner scoring shares
  stay out of `forecast.json`. Only counts ("9 signed up") appear. The lists still drive the team odds.
- Signed-up runners not on this year's roster are pulled from last year's MTC results.
- Update: `npx tsx scripts/nyrr_lineup.ts [--asked] 2026 "TCS New York City Marathon" ManTC "Name" ...`
  (re-running replaces that race's list; it prints who matched).

## Snapshot (Oct 24, 2026, with lineups)

- **Men B:** MTC 4th, 97 pts (Rebeldes 133, Hellgate 105, Lone Wolf 102). Promotion ~7%.
  Marathon sign-ups (9 matched men) project ~2:51 top-3 average; Greg F. and Joe D. (fastest)
  not signed up. Winning the marathon needs ~2:35:30. MTC is competitive at the 15K
  (~57:27 vs Rebeldes 56:58) if the asked group shows.
- **Women B:** MTC 2nd, 100 pts (NY Flyers 126, POLSKA 92, UES 84). Promotion ~95%. Main risk
  was not fielding 3 at the marathon; the sign-up list removes it.
- 2 names on the marathon list had no MTC results since 2024 and aren't counted.
- **Oct 30 update** (after recalibration, last-season data, B-division marathon settings, runner fallback):
  men ~6%, women ~91%. Marathon is close to a toss-up in B (Rebeldes win it ~20%, MTC men ~3% with the
  signed-up lineup). Men: winning the marathon → ~51% promotion; winning both races → ~92%. Women: any full
  team at the Corbitt → ~100%; with no Corbitt team it depends on the marathon (5th → ~44%).

## Season history (standings at each point in time)

Each division's `history` in `forecast.json` (built by `buildHistory` in the build script) has, for every
completed race: each team's race place among full teams, team average time, points, running total,
standing after the race, and the promotion/title odds the model would have given right then (team model
only, 10,000 sims, no lineups). Plus MTC's finishers at that race and who scored. The page shows it as an
odds-over-time chart and a race picker (`src/app/nyrr/SeasonHistory.tsx`).

- This is "as recorded now": built from today's per-race points and results. NYRR has no change log, so
  what the site showed on a given day (before any corrections) can't be recovered. The weekly job's
  snapshots capture it from Oct 30, 2026 on.
- Early-season odds were checked in the whole-season backtest (above) and improved with last season's data.
  With last season included, MTC women start at 69% after race 1 (they were strong in 2025) instead of 0%.
- `focusMargins` per race: seconds per scorer to the team one place up/down and the points at stake, or for a
  race without a full team, the points a typical MTC team would likely have scored
  (`expectedPointsIfFielded`: MTC's form going in vs the other teams' actual times that day). The page sums
  these as "points left on the table" and lists close calls (under 20s per runner from the next place up).
- 2026 (Oct 30): MTC men left ~17 pts on the table (Queens 10K, 5th Ave Mile) and are 8 pts from 2nd; close
  calls 5s/runner at Run as One and 14s at the SI Half. MTC women left ~54 pts across 4 missed races.
- 2026 story: MTC men peaked at 77% after winning Team Champs (race 6), then fell after no full team at the
  5th Ave Mile and a 5th at the Bronx 10M. MTC women went from 0% to 86% by winning 4 of the last 5 races.

## Page extras

- **Next-race walkthrough** (`RaceWalkthrough.tsx`, Nov 2): replaces the old contenders table and "what MTC
  needs" table with seven steps: counted points (and what a win adds), each team's race-by-race form vs the
  division with its fitted strength (`form` in `forecast.json`: `exp(score - raceEffect) - 1` per race, with
  the race's weight toward the next race), predicted time ranges (`p10/p90AvgSeconds`), turnout, simulated
  finishing places (`placeOdds`), what each focus-team place means, and final standings. Bars are HTML so
  they stay readable on phones. MTC's time comes from its entry list, so it can beat its own season form
  (the page says so).

- **Final place odds** for MTC (from the simulation's `placeDistribution`), above the forecast callout.
- **Both-races grid** (`scenarios` in `forecast.json`, from `simulate`): promotion chance for each pair of
  MTC places at the next two races (null = no full team). Cells with <100 sims show "·". Oct 30: men need
  roughly a marathon win + Corbitt win (92%), 2nd + 1st is 58%; women are ~100% with any full Corbitt team.
- **Season leaderboard** (`leaderboard` in `forecast.json`): each MTC runner's races, times among the team's
  scorers (top N at races where MTC had a full team), and best age grade (`ageGradePercent` from
  `teams/teamRunners`, kept on each roster result).

- **Nov 2 (after the marathon, with the drop rule):** men B counted Rebeldes 133, Lone Wolf 107,
  Hellgate 106, MTC 102 → MTC promotion ~49%; a Corbitt win → certain, 2nd → ~57%. Women B: promotion
  locked, title ~41% (NY Flyers 126 counted vs MTC 115). Marathon: MTC men 6th (+5), women 1st (+15).

- **A teammate's Corbitt projection sheet (Nov 2) checked:** effective totals (Hellgate 102, Lone Wolf 101, MTC 101;
  NY Flyers floor 126; POLSKA max 107), every scenario row, and the Bronx/SI/Corbitt-2025 team times all match
  NYRR data. Only caveat: "whoever of the three finishes highest takes 2nd" fails for low finishes, because a
  score below a team's second-lowest is dropped instead (Lone Wolf's floor is 107); her "5th or lower: risky"
  row covers it. Her runner estimates use registration paces, ~3–5% faster than our results-based projections.
- **Marathon prediction vs result (Nov 1):** all 26 division teams fielded (model gave some weak teams low
  odds: the awards bug above). Winners: women MTC (model favourite, 40%); men URC (7%; favourite Rebeldes 20%
  finished 5th) — consistent with B marathons being near toss-ups. MTC top-3 averages: men predicted 2:50:56
  vs 2:45:38 actual (−3.1%), women 3:11:18 vs 3:08:50 (−1.3%). Team-time rank correlation 0.48 (men),
  0.40 (women). MTC individuals: men median +0.9% vs projection (wide spread: some ran easy), women −3.6%.
- **Line-by-line review (Nov 2) fixed:** final place odds counted ties as a full 1st (women showed 67% 1st vs
  51% title) — ties now split; "gap to 2nd" used one drop while the teammate's sheet used two — now two;
  season-chart last point (no lineups, 18%) vs headline (51%) — now explained on the page; "no team" shown
  next to +1 points; "5 finished; fewer than 5"; the needs table showed "promoted 100%" on every row once
  promotion was locked — it now shows title odds then.

- **Nov 11 review ("what can be better")** (the standings numbers in it assumed two dropped scores; see Nov 12 below)**:**
  - **Exact rules** (`outcomeRules` in `model.ts`, `rules` in `forecast.json`, shown in the callout and step
    6): with one race left the outcome is arithmetic. Men B: MTC is promoted if it finishes top 4 among
    division teams and ahead of both Lone Wolf and Hellgate; 5th can only tie Lone Wolf on 107. Women B: MTC
    wins the title outright with 1st and Flyers 3rd or lower, or 2nd and Flyers 4th or lower; **1st with
    Flyers 2nd is a tie on 130**, the single most likely outcome. The old page showed "51% title", which was
    ~35% outright + ~32% tie counted as half.
  - **Last-race effect** (`lastRaceFightShift`, `simulateSeason`): `season_backtest.ts` output joined on
    odds before the final race. Teams whose top-2 or title odds were between 5% and 95% going into the last
    race (21 that fielded, 2022–2025 A+B) ran it **3.45% faster than predicted (se 0.9)**; equally strong
    teams with nothing open −0.6% (se 1.5, n=21); everyone else +0.4%. No such gap at earlier races
    (−0.0%, n=289). Most likely they send their best lineup. In both B-division fights for the last
    promotion spot (2024 BW, 2025 BM) the favourite failed to field a team and the underdog ran 5–8% faster
    than predicted and went up. Applied as −2.5% (between the −2.0% for all top-3 teams at the last race
    and the −3.45% subgroup) to teams whose place is open after a first simulation pass, except a team run
    from a lineup list (its list already says who runs). In the backtest it barely moves the score (Brier
    with one race left 0.0182 → 0.0178) because it shifts all contenders alike; it matters when one team
    has a list and its rivals don't. Effect on Nov 11: men's promotion 51% → 35% (19% with no list at all),
    women's outright title 35% → 25% (+34% tie). Small sample: re-check after the 2026 Corbitt.
  - **`withoutLineup`** in `forecast.json`: the focus team's odds with its lists ignored, shown next to the
    headline so the reader sees how much rests on the list.

- **Nov 12: one dropped score, not two.** With best 11 of 12: men B counted Rebeldes 133, Lone Wolf 107,
  Hellgate 106, MTC 102. MTC needs 1st with Lone Wolf 4th or lower and Hellgate 3rd or lower, or 2nd with
  both 5th or lower; promotion 8% outright plus 5% level on points (was 35% with two drops). Women B is
  decided: NY Flyers can't finish below 132 and MTC can't pass 130, POLSKA can't reach MTC's 115, so MTC is
  2nd and promoted whatever happens at the Corbitt. The page shows an "Already decided" box when nothing is
  open for the focus team. (A one-promotion-spot version was shipped by mistake in #19 and reverted; two
  teams still move up.)

- **Nov 18: Corbitt list updated** from the team app's "Going" list: 10 runners (7 men, 3 women), all
  on the Nov 2 list; 4 from that list are no longer going (1 man, 3 women). One man is back from injury
  and slower than his results; no adjustment made (the user's call). Men B: MTC predicted ~58:01 top-5
  average (was 57:13), mostly 2nd–4th in the race; promotion 6% outright plus 4% level on points. Women:
  3 listed, so MTC fields a full team only ~19% of the time; the result is decided anyway (2nd, promoted).

- **Nov 18: ties explained on the page.** The page says "tied on points" (was "level"), with a one-line
  definition under the headline cards whenever a tie has a real chance. The "Final place" row now shows
  each place alone plus "+ x% tied" (`placeClear` / `placeShared` in `forecast.json`) instead of counting
  a tie as half, which had shown 8% for 2nd next to a 6% promotion chance. The season chart and history
  table still count a tie as half, and say so.

## Gaps and ideas

- How NYRR settles a tie for a promotion spot (ask NYRR or the club council).
- Past-season turnout is slightly undercounted: a year-end dropped score is blanked, and if that race's team
  award is also missing (the 10th+ finishers `awards/teamAwards` leaves out), the team looks absent. At most
  two races per team per past year, and rarely for the top teams.
- The last-race effect is from 21 teams and one −2.5% number for everyone; it could depend on how close the
  fight is. Whether MTC's own listed runners also beat their projections in a decisive race is unknown
  (at the 2026 marathon MTC's list-based team times were 1–3% too slow).

- Marathon entry depends on lottery / 9+1 / time qualifiers; last year's 9+1 completion could predict this year's entry.
- Runner-level sim ignores teammates outside the roster (31% of marathon scorers historically).
- The 50% "asked" chance and 85% "signed-up" chance aren't calibrated.
- Ted Corbitt 15K by division level (8 races each): A teams carry ~96% of their gap, B teams ~130% (gaps
  widen; B model spread 0.087 vs actual 0.065). Not applied: it would need a Corbitt-only setting and the
  sample is small. Worth revisiting with 2026 results.
- The "needs" table only covers the next race.

## Night at the Races field events (`/nyrr/night-at-the-races`)

A separate indoor series at the Armory with its own club points, not part of the NYRR club standings above.
`scripts/nyrr_research/nar_field_events.ts` pulls the per-event result files that armorytrack.live loads
(`data.athletic.live/ind_res_list/_doc/<eventId>`, event ids hard-coded per meet) and writes
`content/nyrr/night-at-the-races-2025-26.json`. Not in `prebuild`; rerun by hand.

- Scoring from the official `pt` field: top 8 score 10-8-6-5-4-3-2-1 at each meet, Champs double. Points
  count across all heats, except meet #5 where only the seeded mile heat scored. 60m scores the final.
- Unattached athletes got points at meet #3 only. Spellings of the same club are merged (`ALIAS`).
- An athlete can appear in a combined "Mixed" doc and a men's/women's doc, or a 60m prelim and final, so
  each athlete's best points per meet and event is kept once.
- 2025–26: MTC scored 0 (6 entries). One man and one woman in every field event, finishing right behind the
  last scorer, would have been 153 points (159 if squeezing into 8th where 8 already scored): 3rd of 60,
  behind Central Park TC (600) and Dashing Whippets (488). Women 112, men 41–47; 76 at Champs.
- Assumes other clubs enter as they did. Club totals aren't checked against an official team table.

## Research scripts (`scripts/nyrr_research/`)

Run from the repo root with `NYRR_CACHE_DIR=<dir>` (plus the proxy env vars in the cloud
container). Data goes to `.nyrr-research/` (gitignored; override with `NYRR_RESEARCH_DIR`).

| Script | What it answers |
|---|---|
| `backtest.ts` | Team model calibration + promotion Brier (`PARAMS='{...}'` to try settings) |
| `winning_times.ts` | Simulated vs real winning marathon times (the 2:28 bug check) |
| `strength_scale.ts` | Fits marathon/15K gap shrinkage, extra noise and time level (`DIVS=AM,AW` for one level) |
| `unknown_scorers.ts` | Share of scorers with no earlier club race |
| `collect_runner_seasons.ts` → `runners.json` | Runner-season dataset (slow first run) |
| `attendance_table.py` | Attendance table above |
| `runner_calibration.py` | Individual time offsets, residual quantiles, top-k sim bias |
| `turnout_rows.ts` → `partrows.json`, then `turnout_blend.py` | Runner vs team turnout blend test |
| `fallback_projection.ts` | Short club races vs other NYRR races for projecting the Marathon/15K |
| `season_backtest.ts` → then `season_backtest_report.py` | Whole-season replay: odds by races left, next-race time/turnout accuracy (`PARAMS`, `PAST=0`, `YEARS`, `FIGHT=0` to turn off the last-race shift) |
| `corbitt_backtest.ts` | Predicted vs actual 1st/2nd/3rd team averages and per-team times at the Corbitt (`YEARS`, `DIV`) |
| `ties.ts` | Past seasons' ties on final points and the place NYRR gave each team |
| `nar_field_events.ts` | Night at the Races club totals and the field-event projection (no NYRR cache needed) |
