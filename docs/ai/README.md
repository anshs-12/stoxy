# Stoxy AI roadmap

Three features, built in this order. Each one reuses what the previous one built.

| # | Doc | What it is | Builds on |
|---|-----|------------|-----------|
| 1 | [01-ai-chat.md](01-ai-chat.md) | Conversational "Ask about this stock/index" on detail pages: streaming, memory, tools | Existing `/analyze` + tools |
| 2 | [02-chatbot.md](02-chatbot.md) | Site-wide assistant: navigation, learn, screener in plain English, portfolio Q&A | Chat infra from #1 |
| 3 | [03-agent-swarm.md](03-agent-swarm.md) | Multi-agent research desk: specialist agents + critic produce a full report as a background job | Tools + memory from #1/#2 |

## What exists today

- **Spring AI** `ChatClient` (`config/AiConfig.java`), OpenAI-compatible starter pointed at **Groq**
  (`GROQ_API_KEY`, `GROQ_BASE_URL`, `GROQ_MODEL`). System prompt: "Stoxy AI", no buy/sell advice,
  ends with "This is not financial advice."
- **Tools**: `tool/StockAnalysisTools.java` (stock details, live ticker, news) and
  `tool/IndexAnalysisTool.java` (index details, ticker, news).
- **RAG for news**: `service/ai/NewsAnalysisServiceImpl.java` searches **Qdrant** (top 8, filtered by
  `ticker`); if fewer than 3 hits it calls **Tavily**, stores results in Qdrant, searches again.
- **Endpoints**: `POST /analyze/stock`, `POST /analyze/index` return a single blocking string (frontend timeout 120s).

## Known gaps to fix before building more

1. News in Qdrant has **no date metadata or expiry**. Once 3+ docs exist for a ticker, Tavily is never called
   again, so analysis can quote weeks-old news as "recent". Add `publishedAt` and filter on it.
2. `vectorStore.add` can insert **duplicates** of the same article on every fallback. Use a stable id (URL hash).
3. Responses are **blocking**: no streaming, so the user stares at a spinner for 10–30s.
4. The analyze **rate limit does not work** (bucket key TTL 2 min < 3h refill; proxy IP shared). See the postmortem doc.
5. No **evals**: nothing measures whether answers are correct, grounded or compliant.
6. No **cost/usage tracking** per user.

## Shared principles (apply to all three)

- **Grounded, not guessed**: numbers come from tools, never from model memory. Every answer can cite its sources.
- **Compliance**: never buy/sell/hold advice, no personalised financial planning, always the disclaimer.
- **Provider-agnostic**: keep everything behind Spring AI's `ChatClient`/`ChatModel`, so Groq, OpenAI, Anthropic or local models are a config change.
- **Streaming by default** (SSE) for anything user-facing.
- **Budgets**: per-request token cap, per-user daily quota, per-agent step limit.
- **Observability**: log prompt id, model, tokens, latency, tool calls, cost for every request.
- **Evals in CI**: a fixed set of questions with expected properties (numbers match tool output, disclaimer present, no advice).
