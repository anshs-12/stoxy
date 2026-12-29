# 02: Stoxy assistant (site-wide chatbot)

> Status: **draft design**. Depends on the chat infrastructure from [01-ai-chat.md](01-ai-chat.md).

## Problem

Users don't know where things are, what a metric means, or how to express "cheap IT stocks with good ROE"
in the screener's filters. They also can't ask questions about **their own** portfolio and watchlists.

## Goal

A floating assistant available on every page that can:
1. **Navigate**: "take me to Reliance", "open my watchlist", "show Nifty Bank".
2. **Explain**: "what is P/B?", "what does circuit limit mean?" (grounded in the Learn content).
3. **Screen in plain English**: "large-cap pharma with P/E under 25 and ROE above 15%" → screener filters → results.
4. **Answer about my stuff** (logged in): "how is my portfolio doing today?", "which watchlist stock fell most?"
5. **Hand off** to the per-stock chat (doc 01) or the research swarm (doc 03) when the question needs it.

### Non-goals (v1)
- Placing trades, changing portfolio data via chat (read-only first; writes later with confirmation).
- Support tickets / human handoff.

## Design: router + skills

```
User message
   ▼
Router (small fast model, structured output)
   → { intent: navigate | explain | screen | portfolio | stock_question | research | smalltalk | out_of_scope,
       entities: { symbols[], sector, metrics{}, watchlistName } }
   ▼
Skill handler (each is a ChatClient call with its own prompt + tools, or plain code)
   ├─ navigate   → resolve symbol via search API → return { action: "navigate", url }
   ├─ explain    → RAG over Learn/glossary docs (Qdrant collection "learn")
   ├─ screen     → model fills a typed ScreenerQuery (JSON schema) → existing /stocks/search/screen
   ├─ portfolio  → user-scoped tools (portfolio, transactions, watchlists) → summary
   ├─ stock_q    → delegate to doc-01 chat for that instrument
   ├─ research   → enqueue swarm job (doc 03), reply with job link
   └─ out_of_scope / advice → polite refusal + what it can do
```

Why a router instead of one giant prompt with every tool:
- Smaller prompts per skill → cheaper, faster, fewer wrong tool calls.
- Each skill is testable on its own.
- Security: portfolio tools are only attached when the user is authenticated **and** intent = portfolio.

## Actions protocol (frontend ↔ backend)

The assistant can return UI actions alongside text:

```json
{ "type": "action", "action": "navigate", "url": "/stocks/RELIANCE" }
{ "type": "action", "action": "apply_screener", "query": { "sector": "Pharma", "peMax": 25, "roeMin": 15, "marketCap": "large" } }
{ "type": "action", "action": "open_chat", "instrumentKey": "NSE_EQ|INE002A01018" }
```

The frontend executes navigation actions only after the stream finishes; destructive actions (future) always need a confirm click.

## Tools / data

| Tool | Scope | Notes |
|------|-------|-------|
| `searchInstruments(query)` | public | wraps existing stock/index search |
| `runScreener(ScreenerQuery)` | public | typed object, validated server-side; never raw SQL |
| `getPortfolioSummary()` | user | userId taken from the security context, **never from model args** |
| `getTransactions(symbol?)` | user | same |
| `getWatchlists()` / `getWatchlist(id)` | user | same, ownership checked |
| `searchLearn(query)` | public | Qdrant collection built from Learn pages + glossary |
| `marketStatus()` | public | open/closed, next open |

**Security rule**: user-scoped tools read the user from `SecurityContextHolder`, so a prompt like
"show user 42's portfolio" can't work even if the model tries.

## Frontend

- `components/assistant/AssistantLauncher.tsx` (floating button, `Cmd/Ctrl+K` shortcut).
- Shares `chatStream.ts` and message components with doc 01.
- Page-aware suggestions: on screener → "describe the stocks you want"; on portfolio → "explain today's P&L".
- Lazy-load the assistant bundle so it doesn't slow first paint.

## Memory

- Short-term: last ~10 turns per assistant session (same JDBC memory as doc 01, separate conversation type).
- Long-term (later, opt-in): user preferences ("I care about dividends", "I trade F&O"), stored as explicit
  settings the user can view and delete, not hidden model memory.

## Guardrails

- Advice requests ("should I buy?", "will it go up?") → refuse + offer data/explanations.
- No tax/legal/personal planning.
- Prompt injection: tool outputs delimited; router ignores instructions coming from retrieved text.
- PII: never echo full portfolio values into logs; redact in observability.

## Testing

- **Router evals**: ~200 labelled utterances (Hinglish included: "reliance ka chart dikhao") → intent accuracy ≥ 95%.
- **Screener extraction**: utterance → expected `ScreenerQuery` JSON (exact-match on fields).
- **Authorization**: anonymous user asking portfolio questions → no user tools attached, login prompt.
- **Cross-user**: user A can never get user B's data (integration test with two users).
- **Actions**: navigate intents produce valid in-app URLs only (no external links).

## Milestones

1. Launcher UI + navigate + explain (Learn RAG).
2. Natural-language screener.
3. Portfolio / watchlist Q&A (authenticated).
4. Hand-off to stock chat + research swarm.
5. Router evals in CI; usage dashboard.

## Open questions

- Hinglish / Hindi support in v1?
- Same model for router and skills, or a tiny model for routing?
- Should the screener action auto-run or just prefill filters for review?
