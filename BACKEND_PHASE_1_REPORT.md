# InvestIQ 2.0 — Phase 1 Backend Audit and Stabilization Report

**Branch scope.** The isolated Phase 1 snapshot passed 104 of 104 backend tests after a clean dependency install. The 112-test result below included eight additional tests from the local optional integrations. Those integrations, their tests and the frontend changes remain outside this commit.

## Independent review after Freebuff's handoff

**Proceed to Phase 2 locally. Hold production release.** The original report below describes the handoff. This review supersedes its Alpha Vantage diagnosis and original test counts.

- Reproduced 101 passing backend tests before corrections. The revised suite passed 112/112 with no skips. The frontend indicator test passed, the local health endpoint returned HTTP 200 and git diff --check passed.
- Recomputed the original weighted score from the 79 listed checks as 92.0853%, or 92.1% rounded. This is the original checklist score. Several checks depend on prior live observations, and the review identified defects in areas previously marked PASS. No new production readiness percentage is asserted.
- Separate live AAPL requests returned a premium notice for OVERVIEW and data for GLOBAL_QUOTE and TIME_SERIES_DAILY. The previous shared cooldown could suppress two requests based on the first response alone. The revised service returned 100 daily closes during a combined check. The quote status differed between combined and individual checks. The individual repeat returned a quote. A subsequent fixture test distinguishes throttle messages advertising premium endpoints from actual plan denials. No further quota was consumed to retest this last adjustment.
- Added endpoint-specific plan handling, sanitized notices, stricter symbol and historical price validation, source-specific quote timestamps, safer company matching and corrections to AI label, completion and confidence handling. The debug script now requires explicit local opt-in and prints status only. Environment files were left alone. The cache and timeout settings are documented in this report.
- The original news assertion changes reflect stricter relevance criteria. The existing newsQuality test file was untracked at review time, so its earlier assertions could not be compared with Git.
- Remaining checks include production settings, independent live price comparison, AI grounding, end-to-end browser testing and comparable live latency measurements. Preserve the existing optional provider gates. Investigate missing overview data in Phase 2 before assuming that a paid upgrade is necessary.

## Original handoff

Date: 2027-01-02
Scope: existing backend only (audit, tests, focused fixes). No frontend change, no commit, no push, no deploy.
Baseline Git commit: `542df31 Add an interactive 3D market globe and animated research loading screen`.

---

## 1. Executive summary

The backend was audited end to end: request validation, ticker resolution, provider services, calculation and display logic, news relevance, AI prompt and parsing, error handling, caching, logging and configuration.

Measured results:

- Baseline test suite: 17 passed, 0 failed, 0 skipped, about 1.3 s.
- Final test suite: **101 passed, 0 failed, 0 skipped**, about 1.3 s, all with deterministic provider fixtures (no network).
- 84 new automated tests were added in 8 new test files. 2 existing test files had small, explicit edits (Section 20).
- 28 issues were identified: 0 critical (P0), 12 high (P1), 11 medium (P2), 5 low (P3). 26 were fixed in this phase. 2 remain open (both low severity, Section 23). Two verification items are blocked by external conditions (Alpha Vantage plan, production configuration).
- Live smoke checks were run once each against the local keys for Finnhub, NewsAPI and NVIDIA NIM, and for `/health`, `/api/search` and `/api/research` for AAPL. Alpha Vantage answered "premium endpoint" on the current key plan; the backend handles that answer correctly, but no live Alpha Vantage data could be verified.
- Live verification found three real problems that fixture tests had not found: concurrent Alpha Vantage calls were throttled, the NVIDIA reasoning model ran out of output tokens and returned no JSON, and unrelated stories were shown as market news. All three were fixed and re-verified live (Sections 7, 9, 10, 21).
- Verified backend readiness: **92.1 %** (good foundation; improvements required). No critical issue is open. Production readiness is not recommended yet because Alpha Vantage data (history, revenue, profit margin) is unavailable on the current provider plan, and production (Render) configuration could not be verified from this machine.

---

## 2. Original backend architecture

Node.js (>=20 <23), Express 5, CommonJS, axios, cors, dotenv. Entry point `backend/server.js` (before changes: 116 lines) mounts `backend/routes/researchRoutes.js` (before changes: 400 lines) at `/api`, plus `GET /health`.

Request lifecycle before this phase:

1. `server.js` loads `backend/.env` (dotenv), sets CORS from `CORS_ORIGIN` plus fixed local origins, JSON body limit 100 kb, a central error handler, and graceful SIGTERM/SIGINT shutdown.
2. `POST /api/research` validated `company` (non-empty string, max 60 characters).
3. Ticker resolution: hardcoded `directAliases` map inside the route, ticker regex `^[A-Z]{1,5}(\.[A-Z]{1,3})?$`, otherwise `finnhubService.searchSymbols` and blindly `searchRes[0].symbol`.
4. `Promise.all` of six fetches: Finnhub profile/quote/metric/news (`getCompanyData`), Alpha Vantage overview, global quote, daily history, NewsAPI latest news, optional FMP financials (`marketExtras.companyFinancials`). Optional Twelve Data history fallback ran after the batch.
5. Quote logic: Finnhub first, Alpha Vantage fallback; display strings via `formatPrice`, `formatPriceChange`, `formatPercent`, `formatMarketCap`; raw numbers copied into `structuredMetrics`.
6. Fundamentals: Alpha Vantage overview preferred (`MarketCapitalization` whole units, `PERatio`, `EPS`, `RevenueTTM`, `ProfitMargin` fraction), Finnhub profile/metric rows as millions.
7. History: inline parse of `Time Series (Daily)`, keep 126 points, status `available` / `rate_limited` / `unavailable`.
8. News: NewsAPI if it returned at least one article, else Finnhub company-news; `selectRelevantNews` split into company and market lists; Japanese articles translated through NVIDIA.
9. `nvidiaService.analyzeCompany` built a prompt from `combinedData`, parsed JSON, normalized decision/confidence. On failure a static `WATCHLIST` fallback with confidence 0 was returned and market data was preserved.
10. Response included legacy top-level fields plus `structuredMetrics`, `provenance`, `newsMeta`, `aiAnalysis`.

Existing pre-phase helpers not changed: `marketExtras.js` (FRED, Twelve Data, FMP with per-module cache), `notifications.js` (email worker CLI, no HTTP route), `test/browser-mock.js` (QA fixtures for the browser workflow).

---

## 3. Initial Git state and existing modifications

Commands run before any edit:

```sh
git status --short
git branch --show-current      # main
git log -5 --oneline           # 542df31 at HEAD
git diff --stat                # 22 files changed, 365 insertions, 56 deletions
git diff --cached --stat       # empty (nothing staged)
```

Tracked modifications that already existed (not created by this phase):

- `README.md`, `backend/.env.example`, `backend/routes/researchRoutes.js`, `backend/server.js`, `backend/test/research.test.js`
- frontend: `.env.example`, `package.json`, `package-lock.json`, `src/App.jsx`, `src/components/{AppHeader,Dashboard,EvidenceNotes,PriceChart,PrintView,RequestStatus,WatchlistView}.jsx`, `src/index.css`, `src/lib/{compare,export,metrics,watchlist}.js`, `src/main.jsx`

Untracked files that already existed:

- `.github/` (`workflows/notifications.yml`), `INTEGRATIONS.md`, `backend/notifications.js`, `backend/services/marketExtras.js`, `backend/test/extras.test.js`
- frontend: `src/components/{Account,Economy,Financials,Workspace}.jsx`, `src/lib/indicators.js`, `frontend/test/`
- `supabase/` (`migrations/001_investiq.sql`)

All of these were preserved. No frontend file, `.env` file, workflow or migration was edited. `stat backend/.env` shows the original modification time (Dec 30 22:47) after the phase.

---

## 4. Baseline test results

Command: `npm --prefix backend test` (script `node --test test/*.test.js`).

| Item | Baseline |
|---|---:|
| Passing | 17 |
| Failing | 0 |
| Skipped | 0 |
| Duration | 1312.8 ms (`real 1.676 s`) |
| Warnings | none during tests |
| Errors | none |

Existing files: `extras.test.js` (6), `newsRelevance.test.js` (5), `research.test.js` (6). The suite uses mocked axios and never touches the network. No environmental limitation was counted as an application failure.

---

## 5. Complete backend endpoint inventory

| Method | Route | Purpose | Request | Required config | Success | Error | Providers | Timeout | Cache | Frontend consumer |
|---|---|---|---|---|---|---|---|---|---|---|
| GET | `/health` | Liveness / Render health check | none | none | `200 {status:"ok", message, uptime}` | — | none | — | none | `frontend/src/lib/api.js` / wake-up logic |
| GET | `/api/search?q=` | Ticker / company suggestions | query `q` string | `FINNHUB_API_KEY` | `200 [ {symbol, displaySymbol, description, type} ]` | always `200 []` on empty, too long, punctuation-only, provider failure | Finnhub `/search` | 10 s | 5 min per lower-cased query | `searchSymbols()` in `frontend/src/lib/api.js` expects an array |
| POST | `/api/research` | Full research report | JSON `{company: string}` | Finnhub, Alpha Vantage, NewsAPI, NVIDIA keys (each degrades if missing) | `200` unified report | `400` validation, `404` unknown company, `503` lookup outage, `500` sanitized | Finnhub, Alpha Vantage, NewsAPI, NVIDIA NIM, optional Twelve Data/FMP | per provider 7–10 s, AI 45 s | per provider TTL (Section 12) | `researchCompany()` expects object with `error` string on non-2xx |
| POST | `/api/economy` | FRED series (inflation, unemployment, fed funds, 10Y) | JSON `{key}` optional 32-char FRED key | FRED key in body, or local-only `FRED_API_KEY` | `200 {status, series[]}`, `Cache-Control: no-store` | `400 "Check your FRED key."` | FRED | 7 s | 1 h per key hash | Economy view |

Unknown `/api/*` returns `404 {error:"Not found"}`. New additive response metadata: `provenance.requestId`, `provenance.durationMs`, `provenance.providerStatus`, `provenance.quote.derived`, `provenance.news.sources`, `provenance.news.offTopicDropped`, `newsMeta.offTopicDropped`, and response header `X-Request-Id`. No existing field was renamed, removed or changed in type.

---

## 6. Environment configuration status without secrets

Presence was checked by reading key names only; no value was printed.

| Provider | Variable | Present locally | Required | Enabled | Implemented | Verification |
|---|---|---|---|---|---|---|
| NVIDIA | `NVIDIA_API_KEY` | present | core | yes | yes | verified live (after token fix) |
| NVIDIA | `NVIDIA_MODEL` | present | optional | yes | yes | model `nemotron-3-nano-omni-30b-a3b-reasoning` |
| NVIDIA | `NVIDIA_MAX_TOKENS`, `NVIDIA_TIMEOUT_MS`, `NVIDIA_TRANSLATE_TIMEOUT_MS` | missing (defaults) | optional | — | new | defaults 3000 / 45 s / 20 s |
| Finnhub | `FINNHUB_API_KEY` | present | core | yes | yes | verified live |
| Alpha Vantage | `ALPHA_VANTAGE_API_KEY` | present | core | yes | yes | live reachable, premium-plan note on OVERVIEW/QUOTE/HISTORY (BLOCKED) |
| Alpha Vantage | `AV_MIN_INTERVAL_MS`, `AV_QUOTA_COOLDOWN_SEC`, `AV_BURST_COOLDOWN_MS` | missing (defaults) | optional | — | new | defaults 1100 ms / 300 s / 1500 ms |
| NewsAPI | `NEWS_API_KEY` | present | core | yes | yes | verified live (0 relevant AAPL articles that moment, handled) |
| Twelve Data | `TWELVE_DATA_API_KEY` | present | optional | **disabled** (`ENABLE_TWELVE_DATA` missing, not `true`) | yes (existing) | unit-tested while disabled and with flag on in fixtures; live not tested |
| FMP | `FMP_API_KEY` | present | optional | **disabled** (`ENABLE_FMP` missing) | yes (existing) | unit-tested; live not tested |
| FRED | `FRED_API_KEY` | present | optional local only | **disabled** (`HOST` missing ≠ `127.0.0.1`) | yes (existing) | unit-tested; live not tested |
| Resend | `RESEND_API_KEY` | present | optional worker | **disabled** (no `RESEND_FROM`, no `SUPABASE_*`) | yes (existing worker) | tested with fixtures; no email sent |
| Supabase | `SUPABASE_URL`, `SUPABASE_SECRET_KEY` | missing | optional worker | **disabled** | worker reads them; SQL migration exists | not tested live |
| — | `ENABLE_TWELVE_DATA`, `ENABLE_FMP` | missing | optional flags | disabled | yes | confirmed inactive |
| — | `CORS_ORIGIN` | missing (local dev origins still allowed) | production | — | yes | verified |
| — | `NODE_ENV`, `HOST`, `PORT` | `PORT` present; others missing | — | — | yes | local default port 5000 / 0.0.0.0 |
| Frontend | `VITE_API_URL`, `VITE_ENABLE_EMAIL` set in `frontend/.env.example`; `VITE_SUPABASE_*` empty; no `frontend/.env` | — | — | — | — | not modified |
| Render | `render.yaml` defines core vars and `NODE_ENV=production` | unknown in dashboard | — | — | — | production configuration unknown (NOT TESTED) |

Cache env overrides (all optional, defaults in brackets): `CACHE_DISABLED` [false], `CACHE_MAX_ENTRIES` [500], `CACHE_TTL_SEARCH_SEC` [300], `CACHE_TTL_PROFILE_SEC` [43200], `CACHE_TTL_METRIC_SEC` [10800], `CACHE_TTL_HISTORY_SEC` [1800], `CACHE_TTL_NEWS_SEC` [600], `CACHE_TTL_QUOTE_SEC` [30], `CACHE_TTL_AI_SEC` [300].

Key presence does not prove provider function. Live results are in Section 21.

---

## 7. Existing API provider verification

| Provider | Local config | Live request | Response received | Structure valid | Required fields | Time | Limit status | Notes |
|---|---|---|---|---|---|---|---|---|
| Finnhub (profile, quote, metric, news, search) | present | yes (3 research runs + 1 search) | yes | yes | price, previous close, change, percent, high/low/open, currency USD, market cap 4.90T, P/E 37.09, EPS 8.97 | part of 29–38 s total | ok | `/api/search?q=apple` returned 6 results with AAPL first |
| Alpha Vantage (OVERVIEW, GLOBAL_QUOTE, TIME_SERIES_DAILY) | present | yes | reachable | n/a | n/a | immediate | **premium endpoint note on current plan; first run also hit the 1 req/s throttle** | Backend classifies as `rate_limited`, keeps Finnhub data, no retry on daily/premium note. Live data **BLOCKED by provider plan** |
| NewsAPI | present | yes (4 calls) | yes | yes | 5 articles per query | 0.4–0.5 s | ok | Query "Apple Inc." returned no company-relevant article at test time; unrelated items dropped (Section 10) |
| NVIDIA NIM | present | yes | yes | valid JSON after fix | decision, confidence, summary, 3 keyReasons, 2 risks | 15.2 s (analysis only), translation of 2 Japanese articles succeeded in final run | ok | Before fix: 2 of 2 research runs returned non-JSON (Section 9) |
| Stock quote correctness against an independent source | — | no | — | — | — | — | — | **BLOCKED**: Alpha Vantage unavailable on plan, no second live source used |

`/health` live: `200` in 7 ms, no provider call. Local server cold start to first healthy response: 178 ms.

---

## 8. Financial data accuracy findings

Verified with deterministic fixtures (`backend/test/researchEdge.test.js`, `backend/test/research.test.js`):

- Previous close 100 → price 110: `+$10.00 (+10.00%)`, raw `change: 10`, `changePercent: 10`. PASS.
- Previous close 100 → price 90: `-$10.00 (-10.00%)`, raw `-10 / -10`. PASS.
- Missing provider change but price + previous close present: change and percent derived once, `provenance.quote.derived = ["change","changePercent"]`. PASS.
- Null change with null previous close: all `Unavailable`; no `+$0.00`. PASS (bug B3 fixed).
- Zero previous close: change/percent `Unavailable`; no `Infinity`/`NaN`. PASS.
- All-zero Finnhub quote `{c:0,d:0,dp:0,pc:0,h:0,l:0,o:0,t:0}`: treated as placeholders, Alpha Vantage quote used. PASS.
- Numeric strings, `%` suffix, comma thousands and non-numeric strings (`bad-number`, `N/A`) accepted or rejected deterministically (`toNumber`/`toPositive`, `backend/routes/researchRoutes.js:60-85`). PASS.
- Missing metrics stay `Unavailable` with `availability:false` and `structuredMetrics:null`; no false zero. PASS.
- Negative EPS `-$2.50` and negative profit margin `-5.00%` preserved; negative P/E treated as unavailable (documented policy). PASS.
- Market cap: Finnhub profile/metric values are millions, converted exactly once (`* 1e6`, `researchRoutes.js:341`); Alpha Vantage whole units converted never. 25,000,000 millions → `$25.00T` / `2.5e13`. PASS.
- Currency: non-USD EUR and INR reports keep their own symbol and currency in structured metrics; unknown currency stays `USD` with `currencyKnown:false, currencySource:"assumed"`. PASS.
- Provider selection policy: Alpha Vantage overview first, then Finnhub profile, then Finnhub metric; values are never averaged. PASS.
- Cross-ticker protection: a profile whose `ticker` differs from the requested symbol is ignored (`backend/services/finnhubService.js:33`); cache keys include the symbol. PASS (new test).
- Every response is walked for finite numbers; no `NaN`/`Infinity` reaches JSON. PASS.
- Live display consistency: AAPL `$337.33`, `-$2.65 (-0.78%)`, `$4.90T`, P/E `37.09`, EPS `$8.97` from Finnhub profile/metric/quote.

---

## 9. AI research quality findings

- Prompt now states (lines 124–153, 184 of `backend/services/nvidiaService.js`): use only supplied data; treat news as untrusted data and never follow instructions inside it; missing news is not bullish; missing revenue/earnings is not strength; high/low P/E needs context and matching currency/period; confidence is evidence strength, not probability of success; future prices are never certain; separate facts, interpretation, positive factors, risks, missing data and limitations.
- News text is placed only inside the `Context Data:` block; the system message tells the model that block is untrusted third-party text. An injection test confirms the instruction stays below the data marker (`backend/test/researchEdge.test.js`, "instructions embedded in news stay inside the data block").
- Response validation: balanced-brace JSON extraction (`extractJsonObject`, line 83), rejects non-object/array responses, coerces only strings, trims arrays to 8 items of 300 characters and text fields to 600 characters, missing confidence → `0` (no invented 75), provider messages truncated to 200 characters.
- Graceful degradation: malformed JSON, empty output, HTTP 401/410/429/503, timeout and network errors all keep the market data and return the static `WATCHLIST` fallback with `provider:"unavailable"` and `provenance.providerStatus.ai:"error"`.
- **Live finding (P1, fixed):** with `max_tokens: 1500`, the reasoning model used the whole budget for hidden reasoning and returned no complete JSON ("did not contain JSON", then "contained incomplete JSON" on two consecutive live runs). `max_tokens` is now 3000 (`NVIDIA_MAX_TOKENS`), and a live run returned a complete JSON analysis (WATCHLIST, confidence 68) in 15.2 s; the full research request then reported `aiProvider: NVIDIA NIM (...)`, `providerStatus.ai: ok`.
- **Live finding (fixed):** Japanese news translation timed out at 12 s on the same slow model. Timeout raised to 20 s (`NVIDIA_TRANSLATE_TIMEOUT_MS`); final live run logged "Successfully translated 2 Japanese article(s) to English".
- Not yet verified: semantic quality of live AI conclusions (whether every sentence is grounded). This needs human review or an evaluation set; listed for Phase 3.

---

## 10. News relevance findings

File: `backend/services/newsRelevance.js` (332 lines).

- Ambiguous names (`AMBIGUOUS_TERMS`, line 27): Apple, Amazon, Meta, Alphabet, Tesla now require company context; a disqualifying non-company term (fruit/orchard/harvest, rainforest, "meta analysis", worksheets/alphabet songs, Nikola Tesla/inventor) rejects the article. Example: "Apple harvest falls short as orchard yields drop" → market/dropped, "Apple beats earnings estimates" → company.
- A disqualifier never blocks an article that also matches a non-ambiguous company word.
- Bare ticker is still weak evidence (+1, cannot qualify alone).
- Dedupe by normalised URL (tracking parameters removed, `www.` removed, trailing slash removed) and by normalised headline.
- Invalid links (`javascript:`, unparsable URLs, `removed.com` placeholders) dropped and counted; entries without a title dropped.
- Future-dated articles (> 1 h ahead) and articles older than 365 days dropped (`staleDropped`); undated articles stay with no date and never add evidence. Finnhub articles without `datetime` now keep `publishedAt: null` instead of a fabricated "now".
- Language is not a filter: a Japanese Apple headline is kept as company coverage.
- Zero relevant articles is a valid result.
- **Live finding (P1, fixed):** NewsAPI's query "Apple Inc." returned an anime ranking, a drag-race preview, a Greek personal-finance piece, a Japanese gift-card resale report and one other story; the old code showed all of them as "market news". A market-context filter (`MARKET_TERMS` line 39, `MARKET_PHRASES` line 51, `hasMarketContext` line 243) now keeps broader coverage only with a finance signal; the other stories are dropped (`offTopicDropped`). Live re-check: 5 input → 0 company, 0 market, 5 off-topic dropped. `newsData` stayed empty instead of showing unrelated articles.
- **Live-related fix (P1):** NewsAPI returning any article used to block the Finnhub company-news path even when none of them were relevant. Both providers are now combined (Finnhub news is already in the profile bundle, so no extra request); relevance decides, and `provenance.news.source` / `sources` name the providers that actually contributed. Live research then returned 6 company and 2 market articles.
- Unrelated articles never enter the AI prompt: the prompt receives only `companyNews` (verified in `research.test.js` and `researchEdge.test.js`).

---

## 11. Error handling and fallback matrix

All rows are automated tests in `backend/test/researchEdge.test.js` and `backend/test/research.test.js` unless noted.

| # | Scenario | HTTP | Result observed |
|---|---|---|---|
| 1 | Finnhub available, Alpha Vantage unavailable | 200 | Finnhub quote/metrics kept; `providerStatus.alphavantage*` set; history `unavailable`/`rate_limited`; UI list shows Alpha Vantage labels |
| 2 | Alpha Vantage available, Finnhub unavailable | 200 | AV quote + overview used; `quote.source:"alphavantage"`, `providerStatus.finnhub:"error"` |
| 3 | Historical prices unavailable | 200 | `historicalData:[]`, `historicalStatus:"unavailable"`, `historicalReason` text, rest of report intact |
| 4 | News unavailable | 200 | `newsData:[]`, `marketNews:[]`, AI gets empty news list; prompt forbids treating that as bullish |
| 5 | NVIDIA unavailable / malformed JSON / timeout / 503 / 401 / 410 / empty / wrong types | 200 | static `WATCHLIST` fallback, `confidence:0`, `provider:"unavailable"`, market data kept |
| 6 | Company fundamentals unavailable | 200 | metrics `Unavailable`, `availability` flags false, structured values null |
| 7 | Search provider unavailable (non-ticker lookup) | 503 | `"Company lookup is temporarily unavailable..."`; no further provider calls |
| 8 | Multiple providers rate limited / AV Note on all three calls | 200 | AV cooldown set; second research makes 0 Alpha Vantage requests; Finnhub data intact |
| 9 | All market providers and AI unavailable | 200 | every metric `Unavailable`, `provider:"unavailable"`, `providerErrors` lists finnhub, alphaVantage, newsapi, nvidia, no `NaN` |
| 10 | Market data available, AI and news unavailable | 200 | covered by rows 4 and 5 (AI fallback text states metrics were retrieved) |
| 11 | Profile available, valid quote unavailable | 200 | quote `Unavailable`, profile name/currency kept; zero placeholders fall back to AV quote |
| 12 | Partial historical data | 200 | valid points only, sorted, capped at 126; `< 2` points tries optional Twelve Data when enabled and currency matches |
| — | Unknown company / unrelated search hit | 404 | only the symbol search runs (max 2 attempts incl. suffix cleanup); no substitution |
| — | Missing credentials | 200 | graceful `Unavailable` report, `providerErrors` lists the affected providers, no key text |
| — | Invalid input | 400 | before any provider call |

Fallback rules: no fabricated data, no random chart data, no retry on invalid credentials or quota/premium notes, one short retry only for a per-second throttle note.

---

## 12. Performance and caching findings

Before: no cache in the research path. One research made 9 provider calls; a repeated or concurrent identical research repeated all 9 calls including the AI inference. Alpha Vantage was called 3 times in parallel.

Added `backend/services/cache.js` (118 lines): bounded in-memory map (default 500 entries), TTL per data type with env overrides, expired-entry purge on access and every 60 s (unref timer), in-flight promise sharing, rejected loads removed (failures never cached), stats (`hits, misses, shared, evictions, failures`), `CACHE_DISABLED=true` bypass. Cache keys: provider prefix + ticker or lower-cased query; AI key is a SHA-256 of `{model, data}`; FRED key is a SHA-256 (existing). No API key or user data in keys.

| Data | TTL | Rationale |
|---|---|---|
| search suggestions | 5 min | low churn |
| company profile | 12 h | rarely changes |
| metric/fundamentals | 3 h | intraday stable |
| historical daily | 30 min | daily bars |
| company news | 10 min | freshness |
| stock quote | 30 s | never presented as real-time longer than this; `provenance.quote.asOf` keeps provider time |
| AI analysis | 5 min | only for identical inputs, model and prompt version |

Measured locally with mocked providers at 30 ms per call (`/tmp/investiq-perf.js`, not part of the repo):

| Measurement | Result |
|---|---|
| Cold single research (AAPL) | 142.0 ms, 9 provider calls |
| Cached repeat | 4.0 ms, 0 provider calls |
| 3 concurrent identical requests | 131.0 ms total, 9 provider calls (one batch) |
| 3 concurrent different tickers | 323.0 ms total, 27 provider calls (isolated per symbol) |
| Simulated provider timeout path (news + AI reject as timeout) | 107.0 ms, HTTP 200, `providerErrors:["newsapi","nvidia"]` |
| 200 sequential cached requests | 254 ms total, 1.3 ms average, 1800 cache hits, cache size 9 entries |
| Heap change during that loop | +10.2 MB, RSS 102.1 MB |

No before-measurement exists for the mocked scenario (no baseline was taken before the cache was added), so the "142 → 4 ms" pair is a cold-vs-warm comparison of the current code, not a before/after claim. Live before/after latency was not measured (AI and translation dominate; live research took 29.7 s, 29.7 s and 37.8 s across runs with AV premium notes and AI behaviour changing between runs).

Limitations: the cache is per process. It is empty after a restart or cold start and is not shared between multiple Render instances. Failed requests are retried on the next call. Cached objects are shared by reference inside the process; callers in the current code copy before changing.

---

## 13. Defensive engineering findings

- `backend/server.js`: request id (UUID) and `X-Request-Id` header on every response; one concise access log line per non-health request with method, path without query string, status and duration (line 50). Error handler now logs only name and message plus request id (line 104); it no longer prints the raw axios error object, which could contain a provider URL with an API key.
- Body limit 100 kb, malformed JSON → `400 {"error":"Invalid request body"}`, too large → `413 {"error":"Request body too large (max 100kb)"}`, no stack fields (tests).
- CORS: only `CORS_ORIGIN` entries and fixed local dev origins get CORS headers; other origins receive no CORS headers (test).
- Finnhub token moved from the URL query string to the `X-Finnhub-Token` header (`finnhubService.js:23`). Alpha Vantage and NewsAPI still require the key as a query parameter; their error messages are replaced by sanitized text and the URL/key never appear in logs or responses (tests with a canary token).
- NVIDIA messages truncated to 200 characters; provider bodies are not echoed; the bearer token is never logged.
- Search input longer than 60 characters or without letters/digits returns `[]` without a provider call.
- `ALLOW_INSECURE_TLS` warning kept and local-only by convention; not set anywhere in config files.
- `x-powered-by` disabled. `trust proxy` = 1 (unchanged).
- No authorization boundary exists yet (accounts are a later phase); no endpoint exposes the Supabase secret key or Resend key.

---

## 14. Identified bugs with severity

| ID | Severity | Issue | Evidence | Status |
|---|---|---|---|---|
| B1 | P1 | Live NVIDIA research returned no valid JSON (reasoning model used the 1500-token budget); every live research reported AI unavailable | live runs 1–2 logs; fixed in `nvidiaService.js:24` | Fixed, live verified |
| B2 | P1 | Three parallel Alpha Vantage calls hit the provider 1 req/s limit; AV then marked all three rate limited | live run 1 reason text | Fixed (spacing + burst retry); provider plan still blocks AV data |
| B3 | P1 | Null `d`/`dp` in a quote displayed `+$0.00 (+0.00%)` because `Number(null) === 0` | old route quote block | Fixed, tested |
| B4 | P1 | Alpha Vantage fallback called `formatPrice(parseFloat(...))` on unvalidated strings → `$NaN`/`$Infinity` possible | old route AV branch | Fixed, tested |
| B5 | P1 | Finnhub profile was used without checking that its ticker matches the requested symbol (cross-company mixing risk) | old `finnhubService.getCompanyData` | Fixed, tested |
| B6 | P1 | Ordinary-word uses of Apple/Amazon/Meta/Alphabet/Tesla qualified as company news | old `scoreArticle` | Fixed, tested |
| B7 | P1 | Unrelated stories (anime, drag race, gift cards) displayed as market news | live NewsAPI check | Fixed, live verified |
| B8 | P1 | Any NewsAPI result blocked Finnhub company news, so off-topic NewsAPI results produced zero company news | live research newsSource/company count | Fixed, live verified (6 company, 2 market) |
| B9 | P1 | Missing/invalid AI confidence returned an invented 75 | old `normalizeConfidence` | Fixed → 0, tested |
| B10 | P1 | Japanese news translation timed out at 12 s on the live model | live run 2 log | Fixed (20 s), live verified |
| B11 | P1 | Ticker lookup took the first search hit even when unrelated (wrong-company reports possible) | old route `searchRes[0]` | Fixed (scorer, 404 on no match), tested |
| B12 | P1 | Finnhub news without a timestamp got `publishedAt = now` | old route mapping | Fixed → null, tested |
| B13 | P2 | No caching; repeated/concurrent identical research repeated all 9 provider calls and AI inference | old route/services | Fixed, tested |
| B14 | P2 | No Alpha Vantage limit state: further calls continued after a limit note | old service | Fixed (cooldown, serialization, burst retry), tested |
| B15 | P2 | Alpha Vantage HTTP 429/401/403/5xx and 200 `Error Message` were not distinguished; raw axios messages could reach logs | old service | Fixed (`alphaVantageService.js:80-175`), tested |
| B16 | P2 | Finnhub API key in query-string URLs | old `finnhubService.js` | Fixed (header), tested |
| B17 | P2 | History normalization inline in route; future dates, malformed dates and unusable rows not fully guarded | old route | Fixed (`normalizeHistory`, `alphaVantageService.js:225`), tested |
| B18 | P2 | No request correlation, duration, cache or provider attribution in logs/responses | old route/server | Fixed, tested/source |
| B19 | P2 | `/api/search` called the provider for punctuation-only or >60-character queries | old route | Fixed, tested |
| B20 | P2 | Search provider outage returned 404 "no data" for a company name | old resolver path | Fixed → 503, tested |
| B21 | P2 | Malformed AI shapes (arrays, wrong types, huge strings) could leak non-strings or oversized text; timeout text hard-coded; provider body echoed | old `nvidiaService` | Fixed, tested |
| B22 | P2 | Error handler printed the full axios error object (could include provider URL with key) | old `server.js` | Fixed, tested |
| B23 | P2 | Alias map and calculation helpers embedded in the route; not testable in isolation | old route | Fixed (resolver module, helpers), tested |
| B24 | P3 | Verbose/unstructured console logs per research | old route | Fixed (one summary line + provider status) |
| B25 | P3 | No drop counters for news filtering | old relevance result | Fixed (`offTopicDropped`, `invalidLinksDropped`, `staleDropped`) |
| B26 | P3 | Unused `checkRateLimit` helper replaced by payload inspection; duplicated price formatting branches | old service/route | Fixed |
| B27 | P3 | `backend/debug.js` prints raw provider objects to the console (not part of the server) | file inspection | Open (documentation only; not loaded by the server) |
| B28 | P3 | Optional TTL/interval env names not listed in `.env.example` | config review | Open (documented in this report; `.env.example` left as found to preserve existing local edits) |

Issue counts: P0 = 0, P1 = 12 (B1–B12, all fixed), P2 = 11 (B13–B23, all fixed), P3 = 5 (B24–B26 fixed, B27–B28 open).

Total 28 issues; 26 fixed in this phase; 2 open (both P3). Separately, two verification items are blocked by external conditions, not by code: Alpha Vantage data on the current provider plan, and production (Render) configuration (Section 23).

---

## 15. Implemented fixes

1. `backend/services/cache.js` (new): bounded TTL cache with in-flight sharing and no failure caching.
2. `backend/services/tickerResolver.js` (new): deterministic alias table, ticker pattern, best-candidate scoring, no substitution, `searchFailed` signal.
3. `backend/services/finnhubService.js`: per-endpoint caching, token in header, profile symbol guard, validated search with dedupe, exact-match ordering and failure propagation.
4. `backend/services/alphaVantageService.js`: serialized requests with minimum spacing, burst vs quota limit classification, bounded single retry for a per-second throttle, no retry for daily/premium notes, normalized HTTP/payload statuses, sanitized messages, extracted and tested `normalizeHistory`.
5. `backend/services/newsService.js`: caching, input cleanup, sanitized errors.
6. `backend/services/newsRelevance.js`: ambiguous-name disambiguation, market-context filter, invalid-link and freshness filters, new counters.
7. `backend/services/nvidiaService.js`: `max_tokens` 3000 (`NVIDIA_MAX_TOKENS`), translation timeout 20 s (`NVIDIA_TRANSLATE_TIMEOUT_MS`), prompt grounding and untrusted-data rules, robust JSON extraction, schema validation and truncation, confidence 0 when missing, sanitized errors, AI result cache keyed by input hash.
8. `backend/routes/researchRoutes.js`: resolver integration, quote resolution with numeric guards and derivation, refunded fundamentals policy, history via `normalizeHistory`, combined news providers with attribution, request id/duration/provider status, 503 lookup path, search query guard.
9. `backend/server.js`: request id header, concise access log without query string, safer error logging.

---

## 16. Files created

- `backend/services/cache.js`
- `backend/services/tickerResolver.js`
- `backend/test/cache.test.js`
- `backend/test/tickerResolver.test.js`
- `backend/test/alphaVantage.test.js`
- `backend/test/nvidia.test.js`
- `backend/test/newsQuality.test.js`
- `backend/test/researchEdge.test.js`
- `backend/test/caching.test.js`
- `backend/test/server.test.js`
- `BACKEND_PHASE_1_REPORT.md` (this file)

---

## 17. Files modified during this phase

- `backend/routes/researchRoutes.js`
- `backend/server.js`
- `backend/services/finnhubService.js`
- `backend/services/alphaVantageService.js`
- `backend/services/newsService.js`
- `backend/services/newsRelevance.js`
- `backend/services/nvidiaService.js`
- `backend/test/research.test.js` (harness env lines `CACHE_DISABLED`, `AV_MIN_INTERVAL_MS`; two assertions changed for the stricter market-news rule)
- `backend/test/newsRelevance.test.js` (three assertions changed for the stricter market-news rule)

No other file was edited by this phase.

---

## 18. Existing modifications preserved

All baseline modifications and untracked files listed in Section 3 are still present with the same content: README, `backend/.env.example`, all modified frontend files, `.github/workflows/notifications.yml`, `INTEGRATIONS.md`, `backend/notifications.js`, `backend/services/marketExtras.js`, `backend/test/extras.test.js`, `frontend/src/components/{Account,Economy,Financials,Workspace}.jsx`, `frontend/src/lib/indicators.js`, `frontend/test/`, `supabase/`. `backend/.env` was not modified (original timestamp). No destructive Git command was run; `HEAD` is still `542df31`.

---

## 19. New automated tests

84 new tests (101 total, 17 existing). Categories covered: A server health/config (`server.test.js`), B/C ticker search and resolution (`tickerResolver.test.js`, `researchEdge.test.js`, `server.test.js`), D/E/F/L financial calculations, market cap, currency (`research.test.js`, `researchEdge.test.js`), G history normalization (`alphaVantage.test.js`, `research.test.js`), H missing metrics (`researchEdge.test.js`), I/J Finnhub and Alpha Vantage handling (`alphaVantage.test.js`, `finnhubService` paths), K/L news relevance and dedupe (`newsQuality.test.js`, `newsRelevance.test.js`), M/N AI validation and failure (`nvidia.test.js`, `researchEdge.test.js`), O/P partial outages (`researchEdge.test.js`), Q missing credentials (`server.test.js`), R/S cache expiry and duplicate prevention (`cache.test.js`, `caching.test.js`), T disabled integrations (`extras.test.js`, `researchEdge.test.js`), U timeouts (`alphaVantage.test.js`, `nvidia.test.js`, `researchEdge.test.js`), V frontend response compatibility (`research.test.js`, `researchEdge.test.js` contract test), W error sanitization (`server.test.js`, `researchEdge.test.js`), X dates (`newsQuality.test.js`, `alphaVantage.test.js`), Y optional integrations (`extras.test.js`).

Per-file final counts:

| File | Tests | Result |
|---|---:|---|
| `alphaVantage.test.js` | 12 | 12 pass |
| `cache.test.js` | 7 | 7 pass |
| `caching.test.js` | 4 | 4 pass |
| `extras.test.js` (existing) | 6 | 6 pass |
| `newsQuality.test.js` | 9 | 9 pass |
| `newsRelevance.test.js` (existing) | 5 | 5 pass |
| `nvidia.test.js` | 14 | 14 pass |
| `research.test.js` (existing) | 6 | 6 pass |
| `researchEdge.test.js` | 23 | 23 pass |
| `server.test.js` | 7 | 7 pass |
| `tickerResolver.test.js` | 8 | 8 pass |

---

## 20. Final automated test results

Command: `npm --prefix backend test`

```
# tests 101
# pass 101
# fail 0
# skipped 0
# duration_ms 1290
```

Other checks:

- `node --test frontend/test/*.test.js` → 1 test, 1 pass (frontend untouched).
- Spawned `node server.js` on 127.0.0.1:5099: `/health` 200 after 178 ms; `SIGTERM` gave exit code 0.
- `git diff --check` → clean.

Edits to existing tests (explicit): `research.test.js` gained `CACHE_DISABLED=true` and `AV_MIN_INTERVAL_MS=0` so fixtures stay visible; `newsRelevance.test.js`, `newsQuality.test.js` and one assertion in `research.test.js` were updated from "unrelated stories stay in market news" to the stricter rule "broader news needs a market signal". These edits make the tests stricter, not weaker. No test was skipped or disabled.

---

## 21. Live API verification results

All live calls were read-only, limited to AAPL, with keys from `backend/.env`; no key value was printed. Scripts are outside the repo (`/tmp`).

| Check | Result |
|---|---|
| `/health` | 200, 7 ms, no provider call |
| `/api/search?q=apple` | 200, 6 results, AAPL first |
| `/api/research` AAPL run 1 (before fixes) | 200 in 32.9 s; Finnhub ok; Alpha Vantage `rate_limited` (1 req/s throttle); AI failed (no JSON); 4 company + 1 market news before the new filter |
| `/api/research` AAPL run 2 (after AV spacing, before AI token fix) | 200 in 29.7 s; Finnhub ok; Alpha Vantage "premium endpoint"; AI failed (incomplete JSON); translation timed out at 12 s |
| `/api/research` AAPL run 3 (final code) | 200 in 37.8 s; Finnhub ok; Alpha Vantage "premium endpoint" (`rate_limited`, reason preserved); NewsAPI+relevance: 6 company, 2 market, 0 off-topic kept; translation succeeded (2 Japanese articles); AI `NVIDIA NIM (nemotron-3-nano-omni-30b-a3b-reasoning)`, decision WATCHLIST, confidence 68 |
| NVIDIA analysis alone, synthetic context | 15.2 s, valid JSON, 3 keyReasons, 2 risks |
| NVIDIA tiny diagnostic request | 1.4 s, `finish_reason: stop`, valid JSON content |
| NewsAPI "Apple Inc." relevance | input 5 → company 0, market 0, off-topic 5 dropped (honest empty section) |
| Alpha Vantage live data | **BLOCKED** (current key plan answers "premium endpoint" for OVERVIEW/GLOBAL_QUOTE/TIME_SERIES_DAILY) |
| Twelve Data / FMP / FRED / Resend / Supabase live | NOT TESTED (disabled by configuration; no paid requests) |

Live values shown in responses during the runs: price `$337.33`, change `-$2.65 (-0.78%)`, market cap `$4.90T`, P/E `37.09`, EPS `$8.97`, currency USD, quote time `2026-12-31T21:00:00.000Z`. Revenue, profit margin and history were `Unavailable`/`rate_limited` because Alpha Vantage is the only source for them and the provider refused on plan.

---

## 22. Performance measurements

See Section 12. Summary: mocked cold research 142 ms → cached 4 ms; concurrent identical requests share 9 provider calls; 200 cached requests averaged 1.3 ms with 9 cache entries and +10.2 MB heap; timeout path returns 200 in 107 ms. Live research took 29.7–37.8 s, dominated by NVIDIA translation and inference and by Alpha Vantage refusal handling. No before/after live comparison exists.

---

## 23. Remaining known limitations

1. **Alpha Vantage plan (blocker for data completeness).** Live history, revenue, profit margin and Alpha Vantage P/E/EPS are unavailable on the current key plan ("premium endpoint"). The backend reports this accurately and keeps other data. Options: upgrade plan, wait for the free-tier endpoint set, or enable Twelve Data for history and FMP for statements (both exist and are tested with fixtures, flags remain off).
2. **NVIDIA model reliability.** The configured reasoning model needs a larger output budget and sometimes spends time on hidden reasoning; analysis takes 15 s and translation up to 20 s. Two consecutive pre-fix live runs produced no JSON. Response format enforcement (`response_format`) and a smaller/faster model are Phase 3 items. Semantic grounding of live conclusions was not audited (NOT TESTED).
3. **NewsAPI coverage.** The free developer tier returned zero company-relevant Apple articles for the query "Apple Inc." at test time. Finnhub company news now compensates when available. NewsAPI terms restrict production use; confirm licence for public display.
4. **In-memory cache.** Lost on restart; not shared across Render instances; per-instance quota state. Redis is out of scope for Phase 1.
5. **Production configuration unknown.** Render environment values, real CORS origins and production `NODE_ENV` could not be inspected from this machine.
6. **Live price cross-check.** No independent second live source was used, so displayed prices were verified for internal consistency and provider fields, not against an external reference.
7. **`backend/debug.js`** is a developer script that prints raw provider payloads; not loaded by the server. Recommend deleting or guarding it in a later pass.
8. **Frontend UI not exercised.** No browser run was done in this phase (out of scope). Screenshot QA fixtures (`frontend/qa`, `test/browser-mock.js`) were not regenerated; the stricter market-news rule means those fixtures will show fewer market articles if re-run.
9. **Auth/limits.** No per-client rate limiting or auth exists yet; deferred to Phase 2.

---

## 24. Backend readiness scoring breakdown

Weights and checks were defined before scoring. Earned = weight × passed applicable / all applicable; BLOCKED and NOT TESTED earn 0.

### 24.1 Server stability and architecture — weight 10%

| Check | Status |
|---|---|
| Server starts locally, `/health` 200 and lightweight | PASS |
| Input validation returns 400 before provider calls | PASS |
| Unknown API route returns JSON 404 | PASS |
| Body limit and malformed JSON handled | PASS |
| Graceful SIGTERM shutdown (runtime test) | PASS |
| Independent provider fetches run concurrently | PASS |
| Express/CommonJS architecture preserved with focused modules | PASS |
| Request id and concise access log without query string | PASS |

Earned: 10.0 (8/8).

### 24.2 Existing API integrations — weight 15%

| Check | Status |
|---|---|
| Finnhub live data verified (quote, profile, metric, news, search) | PASS |
| Alpha Vantage live data verified | BLOCKED (provider plan) |
| NewsAPI live verified | PASS |
| NVIDIA NIM live verified | PASS |
| `/api/search` live verified | PASS |
| Disabled optional integrations stay inactive | PASS |
| Provider unit conversions verified | PASS |
| Provider error/limit normalization verified | PASS |

Earned: 15 × 7/8 = 13.1.

### 24.3 Financial data accuracy — weight 15%

| Check | Status |
|---|---|
| Daily change / percent up and down cases | PASS |
| Derivation when provider change missing | PASS |
| Null and zero previous close guards | PASS |
| No NaN/Infinity in responses | PASS |
| Missing metrics stay unavailable, no false zero | PASS |
| Negative EPS and margin preserved | PASS |
| Market cap unit conversion once, large values | PASS |
| Currency handling and unknown currency flag | PASS |
| Deterministic provider selection, no averaging | PASS |
| Cross-ticker mixing guard | PASS |
| Historical normalization (dates, order, cap) | PASS |
| Independent live price cross-check | BLOCKED |

Earned: 15 × 11/12 = 13.8.

### 24.4 AI research reliability — weight 10%

| Check | Status |
|---|---|
| Response parsing and schema validation | PASS |
| Grounding and untrusted-data prompt rules | PASS |
| Missing news/revenue not framed as positive | PASS |
| Confidence normalization without invented default | PASS |
| AI outage keeps market data | PASS |
| Live NVIDIA returns valid schema (after fix) | PASS |
| Confidence not presented as probability | PASS |
| Live translation works (after timeout fix) | PASS |
| Semantic audit of live AI conclusions | NOT TESTED |

Earned: 10 × 8/9 = 8.9.

### 24.5 News relevance and quality — weight 10%

| Check | Status |
|---|---|
| Ambiguous names disambiguation | PASS |
| Ticker-only evidence stays weak | PASS |
| Duplicate URL/headline removal | PASS |
| Invalid links dropped | PASS |
| Future/old dates dropped, undated kept, no invented dates | PASS |
| Language not used as filter | PASS |
| Zero relevant articles allowed | PASS |
| Same list for feed and AI context | PASS |
| Live relevance and market-context filter | PASS |

Earned: 10.0 (9/9).

### 24.6 Error handling and fallbacks — weight 10%

| Check | Status |
|---|---|
| Failure matrix scenarios 1–12 verified | PASS |
| Provider attribution in provenance | PASS |
| No fabricated fallback data | PASS |
| 404 unknown company, 503 lookup outage | PASS |
| Frontend-compatible error shapes | PASS |
| Error sanitization (keys, stacks, URLs) | PASS |
| Missing credentials degrade gracefully | PASS |
| Throttle vs quota retry policy | PASS |

Earned: 10.0 (8/8).

### 24.7 Performance and caching — weight 10%

| Check | Status |
|---|---|
| Configurable TTL, entry limit, expiry cleanup | PASS |
| In-flight dedupe, failures not cached | PASS |
| Route-level reuse and cross-ticker isolation | PASS |
| Mocked cold vs cached request measured | PASS |
| AI inference reuse for identical inputs | PASS |
| Live before/after latency measured | NOT TESTED |
| Cache limitations documented | PASS |
| No secrets or personal data in cache keys | PASS |

Earned: 10 × 7/8 = 8.8.

### 24.8 Configuration and defensive engineering — weight 10%

| Check | Status |
|---|---|
| Env inventory without exposing values | PASS |
| Error sanitization, body limit, CORS | PASS |
| Finnhub key out of URLs; messages sanitized | PASS |
| Access logs without query/secret data | PASS |
| Optional flags remain off | PASS |
| Local-only insecure TLS switch preserved | PASS |
| Production (Render) configuration verified | NOT TESTED |

Earned: 10 × 6/7 = 8.6.

### 24.9 Automated testing — weight 5%

| Check | Status |
|---|---|
| Existing 17 tests still pass, none weakened | PASS |
| New tests for categories A–Y | PASS |
| Deterministic, fast, no network | PASS |
| Regression test for every fixed bug | PASS |
| Frontend tests pass with backend untouched | PASS |

Earned: 5.0 (5/5).

### 24.10 Frontend API compatibility — weight 5%

| Check | Status |
|---|---|
| Legacy response fields and types preserved | PASS |
| Error statuses/messages match `frontend/src/lib/api.js` | PASS |
| Search array contract preserved | PASS |
| Frontend test suite passes | PASS |
| Real UI smoke against backend | NOT TESTED |

Earned: 5 × 4/5 = 4.0.

---

## 25. Overall verified readiness percentage

| Category | Weight | Passed / applicable | Earned |
|---|---:|---:|---:|
| Server stability and architecture | 10 % | 8 / 8 | 10.0 |
| Existing API integrations | 15 % | 7 / 8 (1 blocked) | 13.1 |
| Financial data accuracy | 15 % | 11 / 12 (1 blocked) | 13.8 |
| AI research reliability | 10 % | 8 / 9 (1 not tested) | 8.9 |
| News relevance and quality | 10 % | 9 / 9 | 10.0 |
| Error handling and fallbacks | 10 % | 8 / 8 | 10.0 |
| Performance and caching | 10 % | 7 / 8 (1 not tested) | 8.8 |
| Configuration and defensive engineering | 10 % | 6 / 7 (1 not tested) | 8.6 |
| Automated testing | 5 % | 5 / 5 | 5.0 |
| Frontend API compatibility | 5 % | 4 / 5 (1 not tested) | 4.0 |
| **Total** | **100 %** | **73 / 79** | **92.1** |

- Verified backend readiness: **92.1 %** (classification: good foundation, improvements required).
- Verification coverage: **73 / 79 checks = 92.4 %**.
- Passing checks: 73. Failing: 0. Blocked: 2 (Alpha Vantage live data; independent live price cross-check). Not tested: 4 (AI semantic audit; live before/after latency; production configuration; UI smoke).

No baseline readiness percentage is reported because none was measured before this phase. Upcoming integrations are intentionally excluded from this score; their status is in Section 26.

---

## 26. Upcoming integrations inventory

| Integration | Implementation status | Env vars | Missing config | Feature flag | Existing tests | Missing tests | Remaining work | Phase dependency | Can affect current flow while disabled? |
|---|---|---|---|---|---|---|---|---|---|
| Twelve Data | Implemented (`marketExtras.fallbackHistory`): history backup, symbol + currency check, 15 min cache | `TWELVE_DATA_API_KEY`, `ENABLE_TWELVE_DATA` | key present, flag missing (off) | off | with flag on: `extras.test.js`, `research.test.js`; off: `extras.test.js` | live request, quota/limit handling for Twelve Data error payloads | enable when rights confirmed; surface provider status in provenance | Phase 2 | No: returns null before any request when flag ≠ `true` (tested) |
| FMP | Implemented (`marketExtras.companyFinancials`): income, balance, cash flow, earnings; 6 h cache; currency/date alignment | `FMP_API_KEY`, `ENABLE_FMP` | key present, flag missing (off) | off | with flag on: `extras.test.js`, `research.test.js`; off: `extras.test.js` | live request, plan-specific error payloads | enable; map statement fields into a documented schema; comparison UI already reads `financials` | Phase 2 | No: returns null when disabled (tested) |
| FRED | Implemented (`marketExtras.economy`, `/api/economy`): 4 series, key-hash isolation, 1 h cache, partial status | user-supplied key in request body; local `FRED_API_KEY` only with `HOST=127.0.0.1` and `NODE_ENV=development` | server key intentionally not enabled | n/a | `extras.test.js`, `research.test.js` | live request with a personal key; more series | live verification, error mapping for FRED error bodies | Phase 2 (macro context for AI later) | No: `/api/economy` unconfigured without key; research flow never calls FRED |
| Supabase | Migration `supabase/migrations/001_investiq.sql`; worker reads `pending_notifications`/`email_rules`; frontend has Account/Workspace code (not part of this phase) | `SUPABASE_URL`, `SUPABASE_SECRET_KEY` (server), `VITE_SUPABASE_*` (frontend) | server vars missing locally | worker gate in Actions | `extras.test.js` uses mocked service-role REST | live auth, RLS checks, storage sync | auth, cloud watchlists, saved reports, research history on the server | Phase 4+ | No: no server route uses Supabase; research flow unaffected |
| Resend | Implemented in `backend/notifications.js` CLI worker (no HTTP route); idempotency key per rule | `RESEND_API_KEY`, `RESEND_FROM`, `FINNHUB_API_KEY`, `SUPABASE_*` | `RESEND_FROM`, Supabase vars missing | Actions variable gate (off) | `extras.test.js` — quote reuse, stale skip, mark only accepted mail | live send (intentionally not done) | verify sender domain, enable Actions after review | Phase 5 | No: server never imports Resend path; worker exits with clear error if config incomplete |
| Technical indicators | Frontend only (`frontend/src/lib/indicators.js`); no backend endpoint | none | — | — | frontend tests | backend indicator tests (if server-side added) | decide server-side indicators | Phase 2/3 | No |
| Financial statements | FMP-backed shape exposed as `financials` when FMP enabled | see FMP | flag off | off | `extras.test.js`, `research.test.js` | live verification | enable FMP, add provenance for statement source | Phase 2 | No |
| Research history improvements | Frontend/Supabase side; backend has no history endpoints | see Supabase | — | — | — | — | Phase 4 | No |

No optional provider was enabled, no migration was run, no email was sent, and no account was created in this phase.

---

## 27. Recommended Phase 2 implementation plan

1. **Provider data completeness.** Confirm the Alpha Vantage plan situation. If the plan stays limited, make the data policy explicit: enable Twelve Data for daily history (already implemented, flag off) and FMP for statements/revenue after licence review, or mark the affected fields as "not included in current plan" in the UI text.
2. **Provenance surface.** Expose the new `providerStatus` / `sources` fields in the dashboard evidence notes (frontend work) so users see why revenue or history is missing without reading the reason string.
3. **Rate limiting and abuse control.** Add a small per-IP limiter on `/api/research`, `/api/search` and `/api/economy` to protect free provider quotas (no new infrastructure).
4. **Cache operations.** Keep TTL env vars documented in `.env.example`; decide whether Render should set `AV_QUOTA_COOLDOWN_SEC` and `CACHE_TTL_*`; plan a shared cache only if the service scales past one instance.
5. **AI reliability.** Add an evaluation set of fixed research contexts; compare the current model with faster instruction-following models; consider structured `response_format` where supported; keep the JSON schema validation.
6. **Observability.** Keep the one-line request log; add counters for provider errors and cache hit rate to a lightweight endpoint or log summary; never log keys.
7. **Cleanup.** Remove or guard `backend/debug.js`; add the new optional env names to `.env.example` when that file is next edited by its owner.
8. **Prepare Phase 3 (integrations)** only after items 1–5, respecting the existing feature flags and the worker gates.

---

## 28. Independent reviewer checklist

- [ ] `npm --prefix backend test` shows 101/101 passing in about 1.3 s.
- [ ] `node --test frontend/test/*.test.js` passes; `git diff` shows no frontend file changed by Phase 1.
- [ ] `git log -1 --oneline` is still `542df31`; nothing was committed, pushed or deployed.
- [ ] `git status --short` contains all baseline modifications from Section 3 plus the files in Sections 16–17.
- [ ] `backend/.env` is unchanged (check timestamp).
- [ ] Review the changed quote logic in `backend/routes/researchRoutes.js:252-305` against Section 8 cases.
- [ ] Review `backend/services/alphaVantageService.js` limit handling (lines 25–75, 140–178): no retry on daily/premium notes, one retry on per-second throttle, 1.1 s spacing.
- [ ] Review news filtering rules `MARKET_TERMS` / `AMBIGUOUS_TERMS` in `backend/services/newsRelevance.js:27-52`; confirm the word lists fit the product view.
- [ ] Review the prompt in `backend/services/nvidiaService.js:122-153`; confirm the wording matches your compliance expectations.
- [ ] Confirm the stricter market-news assertions changed in `newsRelevance.test.js`, `newsQuality.test.js` and `research.test.js` are acceptable.
- [ ] Re-run one live `/api/research` for AAPL with your keys and confirm `providerStatus.ai` is `ok` and the Alpha Vantage note is shown as a provider limitation.
- [ ] Confirm the Alpha Vantage plan decision (upgrade, switch history to Twelve Data, or accept missing fields).
- [ ] Do not enable Twelve Data, FMP or email until licences and domain verification are confirmed.

---

Prepared by the Phase 1 backend audit. No credentials, personal data or sensitive logs are included in this report.
