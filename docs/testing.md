# Testing strategy

> Goal: every bug we fix gets a test, every new feature ships with tests, and CI refuses to deploy a red build.

## Where we are today

| Area | Tests | Notes |
|------|-------|-------|
| Backend (Spring Boot) | 1 (`LiveStockCheckerApplicationTests.contextLoads`) | Needs real Postgres, Redis, Groq, Qdrant, so it cannot run in CI as-is |
| Frontend (React/Vite) | 0 | No Vitest or Testing Library installed |
| CI (`.github/workflows/docker-image.yml`) | none run | Docker build uses `mvn clean -DskipTests package` |
| E2E | 0 | |

So today nothing stops a broken build or a leak from reaching Render.

---

## The test pyramid for this repo

```
            ▲  few, slow       E2E (Playwright): login, open stock, live chart, analyze
           ╱ ╲
          ╱   ╲                Integration: Testcontainers (Postgres, Redis), WireMock (Upstox, Tavily, Groq)
         ╱     ╲
        ╱       ╲              Slice: @WebMvcTest controllers, @DataJpaTest repositories
       ╱_________╲  many, fast Unit: services, mappers, websocket logic, utils (JUnit 5 + Mockito / Vitest)
```

Rule of thumb: ~70% unit, ~20% slice/integration, ~10% E2E.

---

## Backend

### Tooling (add to `pom.xml`, test scope)
- `spring-boot-starter-test` (already there): JUnit 5, Mockito, AssertJ
- `spring-security-test` (already there)
- `org.testcontainers:junit-jupiter`, `postgresql`, plus `com.redis:testcontainers-redis` (or a generic container)
- `org.wiremock:wiremock-standalone` (fake Upstox / Tavily / Groq HTTP)
- `org.awaitility:awaitility` (async assertions for websocket/scheduler code)

### Folder layout (mirror `src/main`)
```
src/test/java/com/stoxyfinance/
  unit/                     plain JUnit, no Spring context, milliseconds each
    websocket/  service/  mapper/  security/
  slice/                    @WebMvcTest / @DataJpaTest
  integration/              @SpringBootTest + Testcontainers + WireMock
  support/                  test fixtures, builders, fake clocks
src/test/resources/
  application-test.yaml     points at containers, disables Upstox scheduler
  fixtures/upstox/*.json, *.bin   recorded responses / protobuf frames
```

### What to test first (highest value)

1. **WebSocket / Upstox client** (see `docs/backend/memory-leak-postmortem.md` §5)
   - No thread growth after N failed connects
   - Only one connection under concurrent connect calls
   - Reconnect: none when market closed, exponential backoff, cap
   - `unsub` sent upstream when the last browser leaves
   - Fragmented binary frames parsed correctly
2. **`MarketDataHandler.onBinary`**: feed recorded protobuf frames from `fixtures/`, assert Redis writes and broadcast payloads.
3. **`BroadcastHandler`**: subscribe/unsubscribe bookkeeping, cleanup on close, code 4000 when market closed.
4. **`TickerServiceImpl`**: Redis hit vs miss → REST fallback (WireMock) → subscription.
5. **`RateLimitFilter`**: uses `X-Forwarded-For`, separate buckets per user, analyze limit actually blocks.
6. **`ChartCacheService`**: correct Upstox URL per range/interval, caching works (call twice, one HTTP hit).
7. **Controllers** (`@WebMvcTest`): status codes, validation errors, auth required where expected.
8. **Repositories** (`@DataJpaTest` + Postgres container): custom queries and `Specification`s for the screener.
9. **AI services**: mock `ChatClient`; assert tools are registered and prompts contain instrumentKey/name.
   Do not call a real LLM in CI.

### Make code testable while you fix it
- Inject `Clock` instead of calling `LocalTime.now()` / `ZonedDateTime.now()` directly (market hours!).
- Inject `HttpClient` / a small `UpstoxConnector` interface instead of `new`-ing inside methods.
- Inject `TaskScheduler`, so tests can use a fake that runs tasks immediately or records delays.
- Keep business logic out of controllers and websocket handlers; put it in services you can unit-test.

### Fix the existing test
`contextLoads` should run with profile `test`, containers for Postgres/Redis, Qdrant/AI auto-config
disabled or mocked, and the Upstox `@Scheduled` job turned off (e.g. `@ConditionalOnProperty("upstox.feed.enabled")`).

---

## Frontend

### Tooling
```
npm i -D vitest @testing-library/react @testing-library/user-event @testing-library/jest-dom jsdom msw @playwright/test
```
- **Vitest** for unit/component tests (same config as Vite)
- **MSW** to fake the REST API
- A tiny fake `WebSocket` class for `marketSocket` tests
- **Playwright** for E2E

### What to test first
1. `lib/marketSocket.ts`: ref-counted subscribe/unsub, resubscribe on reconnect, no retry after code 4000, backoff.
2. `components/ui/StockChart.tsx` helpers: 09:15 bucket math, day/week/month rollover, live tick glide ends on the exact price.
3. `lib/utils.ts`: `isMarketOpen` with a faked clock (weekends, 09:14, 09:15, 15:30, 15:31).
4. `lib/api.ts` caching: stale-while-revalidate returns cached data then refreshes.
5. Hooks: `useStockDetails`, `useIndexDetail` with MSW (loading → data → error → cached fallback).
6. E2E (Playwright + mock backend): open a stock page, chart renders, live ticks move the last point,
   analyze button shows a response, watchlist add/remove.

A mock backend + streaming WebSocket like the one used to verify the live chart can live in
`frontend/e2e/mock-server.mjs` and be reused by Playwright.

---

## CI

Add a test job **before** the Docker build and make the deploy depend on it:

```yaml
jobs:
  test-backend:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-java@v4
        with: { distribution: temurin, java-version: '21', cache: maven }
      - run: ./mvnw -B verify          # Testcontainers works on GitHub runners
  test-frontend:
    runs-on: ubuntu-latest
    defaults: { run: { working-directory: frontend } }
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with: { node-version: 20, cache: npm, cache-dependency-path: frontend/package-lock.json }
      - run: npm ci && npx tsc --noEmit && npx vitest run
  build-and-deploy:
    needs: [test-backend]
    # existing docker build/push + Render hook
```

Also add `paths` filters so frontend-only pushes don't redeploy the backend.

---

## Habits

- **Bug → test first.** Reproduce the bug in a failing test, then fix. The test stays forever.
- **One behaviour per test**, named as a sentence: `reconnectIsNotScheduledWhenMarketClosed`.
- **No real network in tests.** Upstox, Groq, Tavily, Qdrant are always faked or containerised.
- **Fake time.** Anything involving market hours takes a `Clock`.
- **Coverage is a signal, not a goal.** Aim for the websocket, ticker, rate-limit and portfolio code to be well covered first.
