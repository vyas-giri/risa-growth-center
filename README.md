# CampusFest Attendee Growth Center

**RISA Labs · Growth APM assignment · Challenge A (Attendee Growth) · Vyas Giri, IIT (BHU)**

A working command center for a college-festival attendee campaign:

1. **Measure:** the full funnel for any date, campaign KPIs, targets vs actuals, conversion, budget and a labelled projection.
2. **Diagnose:** Scale / Change / Stop signals for every campaign, spend vs registration share, funnel leaks, cancellations and low show-up.
3. **Decide:** a budget-allocation view and one-click "make this a task" on every insight.
4. **Execute:** campaigns (status, owner, planned budget, thresholds), a task board, spend corrections and target versions. Everything persists and every edit flows back into the analytics.
5. **AI Growth Analyst:** a chat copilot that answers from the live database through tools. It does exact arithmetic, says when the data cannot answer, and turns insights into tasks or campaign changes, which only happen after the user confirms.

Code: [github.com/vyas-giri/risa-growth-center](https://github.com/vyas-giri/risa-growth-center) · Live app: see the repository’s **Deployments** (Vercel) on GitHub · Strategy deck: `RISA_Growth_APM_Vyas_Giri.pdf` (3 slides)

![Overview](docs/overview.png)

---

## Contents

1. [Research and the 2025 baseline](#1-research-and-the-2025-baseline)
2. [Target model and calculations](#2-target-model-and-calculations)
3. [Prioritization framework and the five bets](#3-prioritization-framework-and-the-five-bets)
4. [Experiment thresholds](#4-experiment-thresholds)
5. [The product](#5-the-product)
6. [The AI Growth Analyst](#6-the-ai-growth-analyst)
7. [Demo workflow](#7-demo-workflow)
8. [Setup and deployment](#8-setup-and-deployment)
9. [Testing](#9-testing)
10. [Data sources, tools and what was reused](#10-data-sources-tools-and-what-was-reused)
11. [Assumptions and known limitations](#11-assumptions-and-known-limitations)

---

## 1. Research and the 2025 baseline

**Data:** the provided *Attendee Dataset* (CampusFest 2025, fictional, 15 Jan to 20 Apr 2025, event on 12 and 13 Apr). It has nine source sheets: event, targets, campaigns, daily marketing, people, interactions, registrations, registration history and check-ins.

**Cleaning rules, as the dataset guide requires. The app and the analysis scripts apply the same rules:**

| Rule | How it's applied |
| --- | --- |
| Import-retry copies repeat a stable ID | Deduplicate on `activity_id`, `person_id`, `interaction_id`, `registration_id`, `history_id` and `event_id`. The raw tables keep every row; materialized, indexed `v_*` copies hold one row per ID. |
| A snapshot is the end of the selected day (Asia/Kolkata) | Every query filters to `< day after the selected date`. Timestamps are stored as IST wall time. |
| Latest eligible full-state version | Registration status = latest `registration_history` row at or before the snapshot. Targets = latest version effective at or before the snapshot. |
| Verified visitor | Distinct **external** person with an `admitted` + `verified` check-in. Internal, staff and test people are excluded. |
| Anonymous counts aren't people | Impressions, clicks, sessions and form starts are shown as activity, never as people. |
| Spend | Net posted ledger on or before the date. Negative rows are vendor credits. |
| Attribution | Identified people and visitors use their first-touch campaign. Registrations use the registration's campaign. In 2025 the two agree for every registrant. |

**2025 at the final snapshot (20 Apr):**

| Metric | Value | Goal (revised plan, from 15 Mar) |
| --- | --- | --- |
| Identified external people | 3,625 (3,500 from campaigns, 125 walk-ins) | 3,600 |
| Registered people | 2,800 | 3,200 |
| Confirmed (latest status) | 2,500 (183 cancelled, 88 waitlisted, 29 still interested) | |
| Verified visitors | **2,050** (1,925 registrants + 125 walk-ins) | **2,200**: missed by 150 |
| Net spend | ₹2,74,000 | ₹3,00,000 budget |
| Cost per visitor | ₹134 | |

**By campaign (20 Apr):**

| Campaign | Spend | Identified | Registered | Confirmed | Visitors | Show-up (visitors ÷ registrants) | ₹ per visitor |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Student Referrals | ₹19,000 | 410 | 350 | 320 | 275 | 79% | **₹69** |
| Organic Search | ₹14,000 | 290 | 250 | 225 | 195 | 78% | ₹72 |
| College Partnerships | ₹31,000 | 500 | 450 | 420 | 385 | **86%** | ₹81 |
| Community Groups | ₹16,000 | 250 | 200 | 185 | 165 | 83% | ₹97 |
| Campus Ambassadors | ₹42,000 | 600 | 520 | 480 | 390 | 75% | ₹108 |
| Paid Social | ₹93,000 | 960 | 680 | 580 | 340 | 50% | **₹274** |
| Creator Partners | ₹59,000 | 490 | 350 | 290 | 175 | 50% | **₹337** |

**Findings that drive the strategy:**

- **Spend mix:** paid social and creators took **55% of spend for 27% of campaign visitors**.
- **Fatigue:** paid social's weekly cost per registration was about ₹126–137 in February and **₹369–411 in two March weeks**. College partnerships and referrals got cheaper late (₹29–74 per registration).
- **No-shows:** **575 confirmed registrants never showed up.** Nurture email made no difference to show-up (77.2% with vs 76.9% without). Registrants who downloaded the programme showed up 82.4% vs 70.6%; this is a correlation, so it is tested with a holdout (bet 4).
- **Lost demand:** 88 waitlisted people never attended. 700 identified people never registered, and 275 of them started the form and abandoned it.

**City choice: Bengaluru.** Bengaluru Urban has **1,106 colleges, the most of any district in India** (AISHE 2021-22; Jaipur is second with 703) ([Careers360](https://news.careers360.com/up-has-highest-number-of-colleges-in-country-followed-maharashtra-karnataka-aishe-report)). The three best 2025 channels (college clubs, ambassadors and referrals) all scale with the number of colleges in reach.

## 2. Target model and calculations

`analysis/model.py`. For each channel: **spend → identified people → registrants → confirmed → verified visitors**, using that channel's own 2025 rates:

- cost per identified person = 2025 spend ÷ 2025 identified people
- registration rate = registrants ÷ identified
- confirmation rate = confirmed ÷ registrants
- show-up = visitors ÷ confirmed

**Assumptions** (every one is listed in the deck's speaker notes too):

| Assumption | Base | Stretch |
| --- | --- | --- |
| Budget | ₹3,00,000 (2025 revised plan); ₹35K held in reserve, unspent | Reserve added to college clubs |
| People beyond the 2025 volume of a channel cost more (diminishing returns) | +30% | +15% (Bengaluru college density) |
| Paid channels' cost per person | as 2025 | 15% cheaper: early flights and retargeting only (Feb 2025 cost per registration was ~20% below the average) |
| Show-up engine removes confirmed no-shows | 15% | 30% |
| Waitlist backfill | 40 | 70 |
| Walk-ins | 125 (2025) | 250 (on-spot desk) |
| Venue capacity | 2,500 per day | 2,500 per day |

**Spend plan (₹):** College 60K, Ambassadors 60K, Referrals 35K, Community 20K, Organic 15K, Paid Social 45K, Creators 15K, show-up engine 15K, reserve 35K.

**Result:**

| | 2025 actual | Base | Stretch |
| --- | --- | --- | --- |
| Identified (campaigns) | 3,500 | 3,526 | 4,237 |
| Registered | 2,800 | 2,962 | 3,579 |
| Confirmed | 2,500 | 2,700 | 3,268 |
| **Verified visitors** | **2,050** | **2,478 (+21%)** | **3,220 (+57%)** |
| Cost per visitor | ₹134 | ₹107 | ₹93 |
| Busiest day (70% of unique visitors, as in 2025) | 1,430 | ~1,730 | ~2,250 |

The base case reaches about the same number of people as 2025 but turns more of them into visitors. The gain comes from moving money between channels, not from assuming better conversion.

## 3. Prioritization framework and the five bets

**Score = extra verified visitors in the base case × confidence (High 1.0, Medium 0.7).** The split of the gain across bets comes from `analysis/decompose.py`.

| # | Bet | Extra visitors (base / stretch) | Budget change | Confidence | Score |
| --- | --- | --- | --- | --- | --- |
| 1 | College club partnerships (group sign-ups) | +277 / +691 | +₹29K (+₹35K reserve in stretch) | High | 277 |
| 2 | Referral loop (reward when a friend checks in) | +178 / +201 | +₹16K | High | 178 |
| 3 | Ambassadors paid per verified attendee | +129 / +145 | +₹18K | Medium | 90 |
| 4 | Show-up engine (WhatsApp reconfirm, reminders, waitlist backfill) | +108 / +353 | +₹15K | Medium | 76 |
| 5 | Paid → early flights and retargeting only | −306 / −269 | −₹92K (funds 1–4) | High | enabler |

Small top-ups to organic and community add +42 / +48. The total gain is +428 (base) and +1,170 (stretch).

- **Double down** on #1 and #2. The reserve goes to whichever first beats ₹70 per registration.
- **Reject:**
  - scaling creators (₹337 per visitor)
  - more nurture email (no show-up effect)
  - cold paid prospecting after week 6

## 4. Experiment thresholds

The thresholds are anchored to 2025 actuals, measured weekly as the **last-14-day cost per registration**, and stored per campaign in the app so they can be edited.

| Campaign | Scale if ≤ | Stop if > |
| --- | --- | --- |
| College Partnerships | ₹70 | ₹150 |
| Campus Ambassadors | ₹80 | ₹130 |
| Student Referrals | ₹60 | ₹100 |
| Community Groups / Organic | ₹80 | ₹150 |
| Paid Social / Creators | ₹130 | ₹250 |

Anything between the two lines is **Change**. The show-up engine is judged on its reconfirmation rate (scale at ≥ 85%, change below 70%), an opt-out rate under 5% per message, and a 10% no-reminder holdout. Pacing guardrail: if registrations trail plan by more than 10% at week 6, move the reserve to the best channel.

## 5. The product

The app replays the 2025 campaign as if our team were running it with this command center. Pick any snapshot date (quick buttons for launch, 1 Mar, the revised-plan date, 1 Apr, event day and final), and every number is recomputed as it stood that evening. No later outcome ever leaks into an earlier date.

| Tab | What it does |
| --- | --- |
| **Overview** | KPI cards vs the target version in force; budget used; the funnel; weekly registrations vs cost per registration; a pre-event **projection** (labelled as an assumption, with editable show-up and walk-in assumptions); "What's working and what isn't" insights, each with a one-click task; campaigns ranked by cost with their Scale/Change/Stop signal |
| **Campaigns** | Full metrics per campaign (spend vs plan, identified, registered, confirmed, visitors, conversion, show-up, cost per registration and visitor, spend share vs registration share), a weekly trend per campaign, editing of status, owner, planned budget and scale/stop lines, and a budget-allocation decision panel |
| **Tasks** | A kanban board (to do / in progress / done) with owner, due date, priority, linked campaign and the reason. Tasks the copilot proposes are tagged "from copilot" |
| **Data & settings** | Add spend entries or credits, add a new target/budget version, edit projection assumptions, upload a changed workbook (same sheets) or reload the original, and a change log of every write |

**Persistence:** Postgres. The raw tables, materialized deduplicated copies (refreshed after every data change) and app tables (tasks, settings, change log) are in `lib/schema.sql`. On first run the app creates the schema and loads the bundled workbook by itself.

**Stack:** Next.js 14 (App Router) and TypeScript; Postgres via `pg` (Neon or Supabase in production; PGlite, an embedded Postgres, for local runs and tests); Recharts; zod for input validation; SheetJS to read the workbook; Gemini through its OpenAI-compatible API.

![Campaigns](docs/campaigns.png)

## 6. The AI Growth Analyst

`lib/copilot.ts` and `lib/tools.ts`. It is a tool-calling agent: the model never sees a data dump, and it must call tools that query the live database for the dashboard's selected date.

| Tool | Purpose |
| --- | --- |
| `get_overview` | Funnel, conversion, spend, targets in force, budget used, projection |
| `get_campaigns` | All campaign metrics plus the Scale/Change/Stop signal and its reason |
| `get_weekly_trend` | Weekly identified, registrations, spend, visitors and cost per registration, overall or per campaign |
| `get_engagement` / `get_showup_by_engagement` | Interaction counts; show-up with vs without each engagement (labelled as correlation) |
| `get_target_versions`, `list_tasks` | Targets history; the task board |
| `run_sql` | **Read-only** SQL for unfamiliar questions: a single SELECT or WITH query, wrapped in a subquery with LIMIT 200 and a 15 s statement timeout. Writes, multiple statements and comments are rejected |
| `calculate` | Exact arithmetic for every derived number |
| `propose_task`, `propose_campaign_change` | Create **proposals only**. The UI shows Confirm and Dismiss, and nothing is written until the user confirms |

**Behaviour, set in the system prompt:**

- Every number comes from a tool result.
- Arithmetic goes through `calculate`.
- Evidence is kept separate from assumptions, and correlation is never presented as cause.
- When the data can't answer a question (for example colleges, demographics, revenue or satisfaction), it says so, says what data would answer it, and offers the closest thing the data does show.

Follow-up questions work because the conversation history is sent with each question. Each answer has a "Data used" panel listing the exact tool calls and arguments. If a tool fails, the error goes back to the model rather than crashing the request.

![Copilot](docs/copilot.png)

## 7. Demo workflow

1. Set the snapshot to **20 Mar 2025**.
2. Ask: *"Which campaigns should we scale, change or stop right now, and why?"*
   - The copilot calls `get_campaigns`.
   - It reports that **Paid Social crossed its stop line**: its last-14-day cost per registration is ₹348, above the ₹250 stop line.
   - It reports that Referrals (₹36), Organic (₹39) and Ambassadors (₹47) are under their scale lines.
3. Follow up: *"How much budget would pausing paid social free, and what would it buy in referrals?"* The copilot uses `get_campaigns` and `calculate`.
4. Ask: *"Create a task for Arjun to pause paid prospecting and keep retargeting."* A proposed task appears. Click **Confirm**, and it shows on the Tasks board with the reason attached.
5. Ask: *"Which colleges do our visitors come from?"* The copilot explains that the dataset has no college field, offers visitors by campaign instead, and suggests collecting college at registration.
6. Change the data: on **Data & settings**, add a ₹20,000 Paid Social spend entry dated 18 Mar. The signal, the KPIs and the copilot's next answer all update.

## 8. Setup and deployment

**Local, with zero setup** (embedded Postgres, data loaded on first request):

```bash
npm install
PGLITE_DIR=.pglite GEMINI_API_KEY=your_key npm run dev   # http://localhost:3000
```

**Production (Vercel, free tier):**

1. Import this GitHub repository into Vercel. The framework preset is Next.js.
2. In the Vercel project, go to **Storage**, choose **Create Database**, and pick **Neon (Postgres)**. Connect it to the project; this sets `DATABASE_URL`. (Supabase also works: paste its connection string as `DATABASE_URL`.)
3. Get a free API key at [Google AI Studio](https://aistudio.google.com/apikey) and add it as the environment variable `GEMINI_API_KEY`.
4. Deploy. The first page load creates the tables and loads the dataset, which takes about 5–10 s once.

**Optional environment variables:**

| Variable | Default | Purpose |
| --- | --- | --- |
| `LLM_MODEL` | `gemini-2.5-flash` | Which Gemini model to use |
| `LLM_BASE_URL` + `LLM_API_KEY` | Gemini | Point at any other OpenAI-compatible provider |

## 9. Testing

```bash
npm test        # 15 tests (vitest, embedded Postgres)
npm run typecheck
```

| Area | What the tests check |
| --- | --- |
| Cleaning | Import-retry copies are deduplicated |
| Final snapshot | Every Part 1 number is reproduced: 3,625 / 2,800 / 2,500 / 2,050, ₹2,74,000, per-campaign cost per visitor |
| Snapshots | No visitors before the event, the launch-plan targets apply before 15 Mar, and weekly series stop at the selected date |
| Changed data | A manual spend entry changes spend and cost per registration from its date onward only; a new target version applies from its effective date; changing thresholds or status changes the signal |
| Copilot (scripted fake model, real tools and database) | Answers come from tool results; history is passed for follow-ups; rejected SQL comes back as an error the model can explain; proposals don't create tasks; the selected snapshot date is respected; the calculator and the SQL guard behave |

I also ran the full app end to end against a real Postgres 16 server, with an OpenAI-compatible stand-in for Gemini (`tests/e2e/fake-llm.mjs`), to exercise the real HTTP path. The dashboard API responds in about 40 ms.

## 10. Data sources, tools and what was reused

**Data sources:**

- RISA attendee dataset (provided).
- AISHE 2021-22 district college counts, via [Careers360](https://news.careers360.com/up-has-highest-number-of-colleges-in-country-followed-maharashtra-karnataka-aishe-report).
- Everything else is derived from the dataset. Scenario numbers in section 2 are assumptions and are labelled as such.

**Tools and plans:**

- **Code:** Next.js, React, TypeScript, pg, PGlite, Recharts, zod and SheetJS (all open source).
- **Model:** Google Gemini on the free tier through AI Studio.
- **Hosting:** Vercel Hobby and Neon free tier.
- **Analysis:** Python and pandas.
- **AI assistance:** I used Claude (Anthropic) as an AI assistant for the analysis, the deck and the code.
- **Verification:** every number in the deck and the README was re-derived by the scripts in `analysis/` and checked by the automated tests.

**Reused vs written:**

- No templates were used.
- Library code is used as published.
- The agent loop, tools, SQL guard, analytics queries and UI were written for this project.

## 11. Assumptions and known limitations

- **No login.** Anyone with the link can edit data, tasks and campaigns. Every write is recorded in the change log, and "Reload original data" restores the dataset (tasks are kept).
- **Attribution.** Attribution is first-touch for people and visitors, and the registration's campaign for registrations. No multi-touch attribution is attempted.
- **Projections.** Pre-event projections are simple: the recent run-rate plus assumed show-up and walk-ins. They are always labelled as assumptions and can be edited in settings.
- **The 2026 plan is not simulated in the app.** The app replays the 2025 data, and planned budgets and thresholds come from the Part 1 plan. "Spend vs plan" therefore shows how 2025 spending departed from our allocation.
- **Model limits.** The copilot's quality depends on the model. It is constrained by its tools and rules, but a model can still misread a question. The "Data used" panel lets you check every answer.
- **Upload format.** Uploaded workbooks must keep the original sheet and column names.
