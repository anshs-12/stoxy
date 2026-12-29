# 03: Research desk (AI agent swarm)

> Status: **draft design**. Depends on tools/memory from [01](01-ai-chat.md) and the router from [02](02-chatbot.md).

## Problem

Single-prompt analysis is shallow: one model call has to fetch data, reason about valuation, technicals,
news and risk, and write, all at once, in under ~30s. Quality varies, numbers sometimes don't line up, and
there's no self-checking.

## Goal

A "Deep research" button that produces a **structured, sourced research report** on a stock, index, sector
or comparison, written by several specialist agents working in parallel, checked by a critic, and delivered
as a background job (1–3 min) the user can come back to.

Example requests:
- "Deep dive on HDFC Bank"
- "Compare TCS vs Infosys vs HCL for the last 2 years"
- "How exposed is my portfolio to IT sector risk?" (authenticated)
- "What's driving Nifty Pharma this week?"

### Non-goals
- Autonomous trading or order placement. Ever.
- Unbounded agents that loop forever: every agent has a step and token budget.

## Agents

| Agent | Responsibility | Tools | Output (typed) |
|-------|----------------|-------|----------------|
| **Planner / Orchestrator** | Parses the request, picks instruments, decides which specialists run, merges results | search, market status | `ResearchPlan` |
| **Fundamentals** | Valuation, profitability, growth, balance sheet vs sector peers | stock details, peers, (later) financial statements | `FundamentalsFindings` |
| **Technicals** | Trend, support/resistance, volume, volatility from candles | intraday/history candles, computed indicators (code, not LLM math) | `TechnicalFindings` |
| **News & sentiment** | Recent events, announcements, sentiment, dated and sourced | Qdrant news (with `publishedAt`), Tavily | `NewsFindings` |
| **Macro & sector** | Index/sector context, relative strength vs Nifty/sector index | index details, index candles | `SectorFindings` |
| **Risk** | Concentration, drawdowns, event risk, (portfolio mode) exposure | candles, portfolio tools (user-scoped) | `RiskFindings` |
| **Critic / Verifier** | Checks every number against tool outputs, flags contradictions and advice language, requests one revision | read-only access to all findings + raw tool results | `Review { issues[], approved }` |
| **Writer** | Turns approved findings into the final report with citations and disclaimer | none | `Report` (markdown + JSON) |

**Principle**: LLMs reason and write; **code computes**. Indicators (RSI, moving averages, drawdown, CAGR)
are calculated in Java and passed in as facts, so the model never does arithmetic it can get wrong.

## Flow

```
POST /research  →  ResearchJob(id, status=QUEUED)  →  202 { jobId }
                         │
                         ▼
                   Orchestrator
                     │  plan = Planner(request)
                     │  parallel fan-out (virtual threads / CompletableFuture, each with timeout)
        ┌────────────┼────────────┬─────────────┬──────────┐
        ▼            ▼            ▼             ▼          ▼
  Fundamentals   Technicals   News&Sentiment  Sector     Risk
        └────────────┴────────────┴─────────────┴──────────┘
                     │  findings[] (typed JSON, with source refs)
                     ▼
                  Critic ──issues──► affected agent(s) revise once
                     │ approved
                     ▼
                  Writer → Report
                     │
   job status: QUEUED → PLANNING → RESEARCHING → REVIEWING → WRITING → DONE | FAILED
   progress events → SSE /research/{jobId}/events  (frontend shows a live timeline)
```

### Why this shape (orchestrator + workers + critic) and not free-form agents chatting
- Predictable cost and latency: fixed fan-out, one revision round max.
- Each agent has a narrow prompt and few tools → fewer hallucinations, easier to test.
- Typed outputs (Spring AI structured output / JSON schema) let code merge results and the critic diff numbers.
- Easy to add/remove specialists without touching the others.

## Implementation notes (Spring Boot)

- **Job store**: `research_job` table (`id, userId, request, status, plan json, findings json, report md,
  tokens, costUsd, createdAt, finishedAt, error`).
- **Execution**: start with in-process async (`@Async` on a bounded executor or virtual threads). If load grows,
  move to a queue (Redis Streams) + worker so jobs survive restarts and don't compete with API traffic.
- **Budgets** per job: max tokens (e.g. 60k), max tool calls per agent (≤ 6), wall-clock timeout (3 min),
  per-user daily job quota (e.g. 5 free).
- **Caching**: identical request for the same instrument within 30 min → return the cached report.
- **Models**: small/fast model for specialists, stronger model for critic + writer. All behind `ChatClient`
  beans with qualifiers (`@Qualifier("fastChat")`, `@Qualifier("strongChat")`).
- **Observability**: one trace per job with a span per agent: tokens, latency, tool calls, revision count.
- **Memory hygiene**: none of this should create HTTP clients or executors per request (see the postmortem doc).
  Shared beans only.

## Report format

```markdown
# HDFC Bank: research report (generated 29 Dec 2026, 11:05 IST)
## Summary (3–5 bullets, each with a number + source)
## Fundamentals      … [src: stock details @ 11:04]
## Price & technicals … [src: candles 1D/1Y]
## News & events      … [src: url, date]
## Sector context
## Risks
## What would change this view (signals to watch, not advice)
---
Sources · Methodology · This is not financial advice.
```

Also stored as JSON so the frontend can render sections, charts and source chips.

## Frontend

- "Deep research" button on stock/index pages + entry from the assistant (doc 02).
- Job page `/research/:jobId`: live timeline of agents (planning → each specialist ✓ → review → writing),
  then the report. Notification/toast when it finishes if the user navigated away.
- "My research" list on the profile page.
- Export to PDF (openpdf is already a dependency).

## Testing & evals

- **Unit**: each agent with a fake `ChatModel` returning scripted structured output; orchestrator handles
  timeouts, one agent failing (report still produced with a "data unavailable" section), budget exceeded.
- **Critic tests**: findings with a wrong number vs tool data → critic must flag it; advice language
  ("you should buy") → flagged.
- **Golden reports**: ~20 fixed instruments with frozen tool fixtures → report structure, citations present,
  every number traceable to a fixture.
- **Cost regression**: average tokens per job tracked in CI with the fake model's token counts, nightly with real models.

## Milestones

1. Job table + async orchestrator + SSE progress with **two** agents (Fundamentals, News) + Writer.
2. Add Technicals (computed indicators) and Sector.
3. Critic with one revision loop.
4. Portfolio mode + Risk agent (authenticated).
5. Queue-based workers, caching, quotas, PDF export.

## Risks

| Risk | Mitigation |
|------|-----------|
| Cost blow-up | Hard token/tool budgets, quotas, caching |
| Hallucinated numbers | Code computes metrics; critic verifies against raw tool output |
| Stale news presented as current | `publishedAt` filter; writer must show dates |
| Regulatory (advice) | System prompts + critic check + disclaimer; never buy/sell/hold or target prices |
| Slow/unstable provider | Per-agent timeouts, partial reports, provider fallback via config |
| Memory/thread pressure on 512 MB | Bounded executor, virtual threads, no per-request clients; or a separate worker service |
