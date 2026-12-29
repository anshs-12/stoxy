# Memory leak postmortem: why Render deploys keep failing

> Status: **root cause identified, not fixed yet.** This doc explains what is wrong, why it is wrong,
> how to prove it, and how to fix it yourself. Read it top to bottom once, then use the checklist at the end.

---

## TL;DR

The backend does not leak *heap* objects in the usual sense. It leaks **threads and native memory**
from the Upstox WebSocket reconnect code. Each failed reconnect creates a brand-new `HttpClient` that is
never closed, and the reconnect loop retries **every 5 seconds forever**, including after market close.
On a small Render instance the JVM is only allowed ~25% of RAM for everything outside the heap, so the
leaked threads push the container over its memory limit and Render kills it (exit code 137, "OOM killed").

| # | Problem | File | Severity |
|---|---------|------|----------|
| 1 | New `HttpClient` per connect attempt, never closed | `websocket/UpstoxWebSocketClient.java:62` | **Root cause** |
| 2 | Reconnect retries every 5s forever, ignores market hours, no backoff | `websocket/WebSocketManager.java:22-40` | **Root cause (multiplier)** |
| 3 | Old socket overwritten without closing; two code paths can connect at once | `UpstoxWebSocketClient.java:46-66` | High |
| 4 | Upstox subscriptions only ever grow (`sub`, never `unsub`) | `TickerServiceImpl.java:61,97`, `StockServiceImpl.java:55` | Medium |
| 5 | `-XX:MaxRAMPercentage=75` leaves too little non-heap room | `Dockerfile` | Medium (makes 1–4 fatal) |
| 6 | Fragmented binary frames silently dropped | `websocket/MarketDataHandler.java:89-96` | Bug, not leak |
| 7 | Unused `Executors.newSingleThreadScheduledExecutor()` | `MarketDataHandler.java:44` | Small leak (1 thread) |
| 8 | Possible NPE in subscribe/unsubscribe | `websocket/BroadcastHandler.java:114,122` | Bug |

---

## 1. How the connection code works today

```
             every 60s                               on close (code != 1000)
  @Scheduled maintainConnection()             MarketDataHandler.onClose()
        │                                              │
        │ socket null/closed && market open            ▼
        ▼                                  WebSocketManager.handleDisconnect()
  connectWebsocketToUpstox() ◄──────────────── schedule reconnect() in 5s
        │                                              ▲
        │ new HttpClient()   ← leak                    │ on ANY exception
        │ getWssURL()        ← REST call, can throw    │
        │ buildAsync().join()                          │
        │ activeWebSocketObject = new socket  ← old one never closed
        └──────────────── exception ───────────────────┘
```

Two independent triggers (`maintainConnection` and `reconnect`) both call the same method, with no lock.

---

## 2. What went wrong, one by one

### 2.1 Creating an `HttpClient` per attempt (the real leak)

```java
// UpstoxWebSocketClient.java:60-66 (simplified)
public void connectWebsocketToUpstox() {
    HttpClient httpClient = HttpClient.newBuilder().build();   // ❌ new client every call
    var future = httpClient.newWebSocketBuilder()
            .buildAsync(getWssURL(), marketDataHandler);        // getWssURL() may throw
    activeWebSocketObject = future.join();                      // ❌ old socket dropped, not closed
}
```

**Why this is wrong**

- `java.net.http.HttpClient` is a heavyweight object. Each one owns a **selector manager thread** plus an
  executor for async work. It is designed to be created **once** and shared (like a DB pool), not per request.
- Before Java 21 you could not close it at all. On Java 21 it is `AutoCloseable`, but this code never calls
  `close()` / `shutdownNow()`.
- An unreferenced `HttpClient` only releases its threads when the **garbage collector** notices it is
  unreachable. With a large heap and low allocation rate, GC can run rarely, so the dead clients pile up.
- Each thread reserves a native stack (default ~1 MB of virtual memory, real usage grows with use). That
  memory is **outside the heap**, so heap graphs look healthy while the container dies.
- Worse: `getWssURL()` is evaluated **after** the client is built. If Upstox auth fails (expired token,
  rate limit, network blip), the method throws and you have leaked a client without even connecting.

**Proof (reproduced locally)**: a tiny program that creates an `HttpClient` 720 times (one hour of 5-second
retries) and drops each reference:

| Attempts | Extra live threads |
|---------:|-------------------:|
| 180 | 76 |
| 360 | 256 |
| 540 | 436 |
| 720 | 616 |
| after `System.gc()` | 0 |

Threads only disappear after a full GC. That is the signature of this leak.

**Lesson**: *Expensive clients (HTTP, DB, Redis, gRPC) are singletons. Create them once as a Spring
`@Bean`, inject them, never `new` them inside a method that runs repeatedly.*

### 2.2 The reconnect loop never gives up

```java
// WebSocketManager.java:22-40 (simplified)
public void handleDisconnect(int code) {
    taskScheduler.schedule(this::reconnect, Instant.now().plusSeconds(5));
}
private void reconnect() {
    try { upstoxWebSocketClient.connectWebsocketToUpstox(); }
    catch (Exception e) { handleDisconnect(1006); }   // ❌ retry in 5s, forever
}
```

**Why this is wrong**

- No **market-hours check**. After 15:30 IST Upstox may refuse or close the feed; the loop keeps going all
  night: ~720 attempts/hour, ~12,000 per night. Each attempt leaks a client (2.1).
- No **backoff**. A fixed 5s delay hammers Upstox when it is down or when your token is invalid.
- No **max attempts / circuit breaker**. A permanent error (bad token) is treated like a temporary one.
- `catch (Exception e)` on the whole thing hides *why* it failed. Logs show "reconnect attempt" over and
  over with no clear cause.

**Lesson**: *Every retry loop needs: (1) a condition to stop, (2) exponential backoff with jitter,
(3) a cap, and (4) a log line that says why it failed.*

### 2.3 Two paths can open two sockets

- `maintainConnection()` (every 60s) and `reconnect()` (5s after a close) are both able to call
  `connectWebsocketToUpstox()` at the same moment. Nothing stops both from running.
- `activeWebSocketObject = future.join()` simply **overwrites** the field. The previous socket is not
  `abort()`ed, so it keeps receiving ticks and running `onBinary` → Redis writes → browser broadcasts.
- Upstox limits concurrent feed connections per token. A second connection can make Upstox close the
  first one, which triggers `onClose` → `handleDisconnect` → more reconnects. This can snowball.
- The `TaskScheduler` bean in `AppConfig` is a default `ThreadPoolTaskScheduler` with **pool size 1**,
  shared by every `@Scheduled` job and by `reconnect()`. `future.join()` blocks that single thread, so one
  slow connect stalls all scheduled work.

**Lesson**: *Shared mutable state touched by more than one thread needs a single owner or a lock.
"Replace" always means "close the old one, then set the new one."*

### 2.4 Subscriptions only grow

- `TickerServiceImpl` and `StockServiceImpl` call `onSubscribe(keys, "sub", ...)` whenever a user opens a
  stock that is not already in Redis. Nothing ever sends `"unsub"` to Upstox.
- `BroadcastHandler` correctly tracks which **browsers** want which keys and cleans up on disconnect, but
  that information is never used to unsubscribe **upstream**.
- Effect: by mid-afternoon the backend may be receiving ticks for hundreds of instruments nobody is
  looking at. Every tick = protobuf parse + Redis SET + Redis GET (`generateFullFeedDTO`) + broadcast loop.
  More CPU, more allocation, more Redis connections busy. Not a leak in the strict sense, but unbounded growth.

**Lesson**: *Anything you `subscribe`/`open`/`acquire` needs a matching `unsubscribe`/`close`/`release`.
Reference counting (like the frontend `marketSocket.ts` does) is the standard pattern.*

### 2.5 The JVM memory budget

```dockerfile
ENTRYPOINT ["java","-XX:MaxRAMPercentage=75.0","-jar","/stoxyFinance/app/stoxy_backend.jar"]
```

- On a 512 MB container the heap may grow to ~384 MB. The remaining ~128 MB must hold **metaspace**
  (Spring, Hibernate, Spring AI, Qdrant/gRPC classes are big), **code cache**, **thread stacks**, **direct
  buffers** (Netty/Lettuce/WebFlux), and GC overhead.
- A healthy Spring Boot app with this dependency list already uses a lot of that. The leaked threads from
  2.1 push it over, and the Linux OOM killer ends the process. **The JVM never throws `OutOfMemoryError`**,
  so there is no Java stack trace in the logs. You just see the container restart.

**Lesson**: *Container memory = heap + non-heap. Leave 35–40% for non-heap on small instances, and set
flags so the JVM tells you what happened before it dies.*

### 2.6 Smaller bugs found on the way

- **Fragmented frames** (`MarketDataHandler.onBinary`): the `last` flag is ignored. If Upstox splits a
  message across frames, each piece fails to parse and is dropped with `InvalidProtocolBufferException`.
  Fix: append to a buffer until `last == true`, then parse.
- **Unused executor** (`MarketDataHandler.java:44`): `Executors.newSingleThreadScheduledExecutor()` is never
  used or shut down. Delete it.
- **NPE risk** (`BroadcastHandler.java:114,122`): `sessionSubscriptions.get(id)` can be null if a message
  arrives before the session is registered. Use `computeIfAbsent`.
- **Synchronous broadcast** (`BroadcastHandler.broadcastTick`): one slow browser blocks the Upstox reader
  thread for everyone. Consider `ConcurrentWebSocketSessionDecorator` per session.
- **Rate limiter** (`security/RateLimitFilter.java`): key is `remoteAddr + URI`. Behind Render's proxy,
  `getRemoteAddr()` is probably the proxy IP, so all users share one bucket. The analyze bucket refills over
  3h but its Redis key expires after 2 min, so that limit effectively does nothing.

---

## 3. How to confirm it on Render (do this before fixing)

1. **Exit code**: Render → service → Events/Logs. Look for `exit code 137` or "Out of memory". 137 = killed by
   the kernel, which matches a native-memory leak.
2. **Memory graph**: Render → Metrics. Look for a staircase that climbs steadily, especially after ~15:30 IST
   or after a log line like `Upstox socket closed`.
3. **Thread count** (best evidence). Temporarily enable actuator metrics and watch:
   ```yaml
   management:
     endpoints.web.exposure.include: health,metrics
   ```
   `GET /actuator/metrics/jvm.threads.live`. If it keeps climbing (100 → 300 → 600) the leak is confirmed.
4. **Native memory tracking** (local or staging): add `-XX:NativeMemoryTracking=summary`, then
   `jcmd <pid> VM.native_memory summary`. Watch the `Thread` section grow.
5. **Local reproduction**: run the app with an invalid `UPSTOX_ACCESS_TOKEN` during market hours, so every
   connect fails. Watch `jvm.threads.live` climb every 5 seconds.

---

## 4. How to fix it yourself (in this order)

Each step is small and testable on its own. Write the test in section 5 **first**, watch it fail, then fix.

### Step 1: one shared `HttpClient`
- Declare it once in `AppConfig`:
  ```java
  @Bean
  public HttpClient upstoxHttpClient() {
      return HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(10)).build();
  }
  ```
- Inject it into `UpstoxWebSocketClient` via the constructor. Delete `HttpClient.newBuilder()` from
  `connectWebsocketToUpstox()`.
- Fetch the URL **before** touching the client: `URI url = getWssURL();` then `buildAsync(url, ...)`.

### Step 2: single owner of the connection
- Add a `ReentrantLock` (or make the method `synchronized`) around connect.
- Inside the lock: if a socket is open, return. Otherwise `abort()` any old socket, connect, assign.
- Add a timeout to `join()` (`future.get(15, SECONDS)`) so one connect can never block forever.

### Step 3: a sane reconnect policy
- Only reconnect when `marketStatusService.isMarketOpen()` (or your equivalent) is true.
- Exponential backoff: `delay = min(5s * 2^attempt, 5min)` + random jitter. Reset `attempt` on success.
- Stop after N failures and log an `ERROR` with the cause (e.g. "auth failed, token expired").
- Keep `maintainConnection()` as the only scheduler. Make `handleDisconnect` just mark the socket as
  dead and let `maintainConnection` (or a single backoff scheduler) handle it. One path, not two.
- Give the `ThreadPoolTaskScheduler` a pool size of 2–4 and a thread name prefix (`scheduler-`), so logs and
  thread dumps are readable.

### Step 4: unsubscribe upstream
- In `BroadcastHandler.afterConnectionClosed` (and on browser `unsub`), when a key's subscriber set becomes
  empty, call `upstoxWebSocketClient.onSubscribe(List.of(key), "unsub", mode)`.
- Keep the marquee indices permanently subscribed. Everything else is reference-counted.
- Decide what REST-only callers (`TickerServiceImpl`) should do: either subscribe with a short TTL and
  unsubscribe on a timer, or use REST quotes without subscribing.

### Step 5: memory flags in the Dockerfile
```dockerfile
ENTRYPOINT ["java",
  "-XX:MaxRAMPercentage=60.0",
  "-Xss512k",
  "-XX:+ExitOnOutOfMemoryError",
  "-XX:+HeapDumpOnOutOfMemoryError", "-XX:HeapDumpPath=/tmp",
  "-XX:NativeMemoryTracking=summary",
  "-jar","/stoxyFinance/app/stoxy_backend.jar"]
```
and in `application.yaml`:
```yaml
server:
  tomcat:
    threads:
      max: 50        # default 200 is far too many for 512 MB
```
Optional: `spring.threads.virtual.enabled: true` (Java 21) to make request threads cheap.

### Step 6: the small bugs
- Buffer fragmented frames in `onBinary` until `last`.
- Delete the unused executor in `MarketDataHandler`.
- `computeIfAbsent` in `BroadcastHandler`.
- Use `X-Forwarded-For` (first hop) in `RateLimitFilter`, and make the bucket TTL ≥ its refill period.

---

## 5. Tests that would have caught this

See [`docs/testing.md`](../testing.md) for the full strategy. The leak-specific tests:

1. **Thread-leak regression test** (unit, no Spring):
   ```java
   @Test
   void failedConnectsDoNotLeakThreads() {
       var client = new UpstoxWebSocketClient(sharedHttpClient, failingAuthService, ...);
       int before = Thread.activeCount();
       for (int i = 0; i < 200; i++) {
           assertThrows(Exception.class, client::connectWebsocketToUpstox);
       }
       assertThat(Thread.activeCount() - before).isLessThan(10);
   }
   ```
2. **Reconnect policy test**: fake clock + fake scheduler. Assert: no reconnect scheduled when the market is
   closed; delays are 5s, 10s, 20s, ... capped; attempts stop after N.
3. **Single-connection test**: call `connect` from 10 threads at once (`CountDownLatch`). Assert the fake
   WebSocket factory was invoked exactly once.
4. **Unsubscribe test**: open 2 browser sessions on key X, close both, assert one `unsub` for X was sent upstream.
5. **Fragmented-frame test**: feed `onBinary` two halves of a valid `FeedResponse`; assert one tick is broadcast.

To make these testable you will need to **inject** dependencies (HttpClient or a small
`WebSocketConnector` interface, a `Clock`, the scheduler) rather than creating them inside methods.
Testable code and leak-free code tend to be the same code.

---

## 6. General lessons (keep these in mind when writing code by hand)

1. **Ownership**: for every resource you create (client, socket, thread, executor, subscription), know who
   closes it and when. If you cannot point at the `close()`, it leaks.
2. **Singletons for heavy clients**: HTTP clients, DB pools, Redis connections, LLM clients. Create them once as beans.
3. **Retries need limits**: stop condition, backoff, jitter, cap, and a clear log of the cause.
4. **One writer per piece of shared state**: or a lock. "Last write wins" on a socket field leaks sockets.
5. **Don't swallow exceptions**: `catch (Exception ignored)` turns a loud bug into a silent leak.
6. **Containers ≠ heap**: measure RSS and thread count, not just heap. Leave headroom for non-heap.
7. **Inject time, schedulers and factories**: it makes the code testable, and tests catch these bugs early.
8. **Symmetric APIs**: every `sub` has an `unsub`, every `open` a `close`, every `acquire` a `release`.

---

## 7. Fix checklist

- [ ] Confirm on Render: exit 137 + climbing `jvm.threads.live`
- [ ] Write thread-leak regression test (fails today)
- [ ] Shared `HttpClient` bean; URL fetched before connect
- [ ] Lock around connect; abort old socket; timeout on join
- [ ] Reconnect only during market hours, exponential backoff, cap
- [ ] Scheduler pool size > 1, named threads
- [ ] Upstream `unsub` when last browser leaves
- [ ] Dockerfile: `MaxRAMPercentage=60`, `-Xss512k`, `ExitOnOutOfMemoryError`, heap dump
- [ ] `server.tomcat.threads.max` lowered
- [ ] Fragmented frames, unused executor, NPE, rate-limit key
- [ ] Re-run the regression test (passes) + watch thread count on Render for a full trading day
