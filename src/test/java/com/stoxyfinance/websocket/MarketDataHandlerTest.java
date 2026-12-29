package com.stoxyfinance.websocket;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.stoxyfinance.payload.WebsocketPayload.FullFeedDataDTO;
import com.stoxyfinance.payload.WebsocketPayload.LtpcDataDTO;
import com.stoxyfinance.service.index.IndexService;
import com.upstox.marketdatafeederv3udapi.rpc.proto.MarketDataFeedV3;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Disabled;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.data.redis.core.RedisTemplate;
import org.springframework.data.redis.core.ValueOperations;
import org.springframework.test.util.ReflectionTestUtils;

import java.lang.reflect.Field;
import java.net.http.WebSocket;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.Arrays;
import java.util.List;
import java.util.concurrent.ExecutorService;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

class MarketDataHandlerTest {

    private static final String NIFTY = "NSE_INDEX|Nifty 50";
    private static final String RELIANCE = "NSE_EQ|INE002A01018";

    private final ObjectMapper objectMapper = new ObjectMapper();
    private IndexService indexService;
    private WebSocketManager webSocketManager;
    private BroadcastHandler broadcastHandler;
    private RedisTemplate<String, Object> redisTemplate;
    private ValueOperations<String, Object> valueOps;
    private WebSocket webSocket;
    private MarketDataHandler handler;

    @BeforeEach
    @SuppressWarnings("unchecked")
    void setUp() {
        indexService = mock(IndexService.class);
        webSocketManager = mock(WebSocketManager.class);
        broadcastHandler = mock(BroadcastHandler.class);
        redisTemplate = mock(RedisTemplate.class);
        valueOps = mock(ValueOperations.class);
        when(redisTemplate.opsForValue()).thenReturn(valueOps);
        webSocket = mock(WebSocket.class);
        handler = new MarketDataHandler(indexService, objectMapper, webSocketManager, broadcastHandler, redisTemplate);
    }

    @AfterEach
    void tearDown() {
        // the handler creates its own (unused) executor; stop its thread so tests don't pile them up
        Object scheduler = ReflectionTestUtils.getField(handler, "scheduler");
        if (scheduler instanceof ExecutorService es) es.shutdownNow();
    }

    private static MarketDataFeedV3.LTPC ltpc(double ltp, long ltt, double cp) {
        return MarketDataFeedV3.LTPC.newBuilder().setLtp(ltp).setLtt(ltt).setCp(cp).build();
    }

    private static ByteBuffer frame(MarketDataFeedV3.Type type, String key, MarketDataFeedV3.Feed feed) {
        return ByteBuffer.wrap(MarketDataFeedV3.FeedResponse.newBuilder()
                .setType(type).putFeeds(key, feed).build().toByteArray());
    }

    private static MarketDataFeedV3.Feed ltpcFeed(double ltp) {
        return MarketDataFeedV3.Feed.newBuilder().setLtpc(ltpc(ltp, 111L, 90.0)).build();
    }

    private static MarketDataFeedV3.Feed marketFullFeed() {
        return MarketDataFeedV3.Feed.newBuilder().setFullFeed(MarketDataFeedV3.FullFeed.newBuilder()
                .setMarketFF(MarketDataFeedV3.MarketFullFeed.newBuilder()
                        .setLtpc(ltpc(2500.5, 222L, 2480.0))
                        .setMarketLevel(MarketDataFeedV3.MarketLevel.newBuilder()
                                .addBidAskQuote(MarketDataFeedV3.Quote.newBuilder()
                                        .setBidQ(10).setBidP(2500.0).setAskQ(20).setAskP(2501.0)))
                        .setAtp(2490.0).setVtt(1_000_000L).setOi(0).setIv(0)
                        .setTbq(5000).setTsq(7000))).build();
    }

    private static MarketDataFeedV3.Feed indexFullFeed() {
        return MarketDataFeedV3.Feed.newBuilder().setFullFeed(MarketDataFeedV3.FullFeed.newBuilder()
                .setIndexFF(MarketDataFeedV3.IndexFullFeed.newBuilder()
                        .setLtpc(ltpc(24000.0, 333L, 23900.0)))).build();
    }

    @Test
    void onOpenRequestsFirstFrameAndSubscribesMarqueeIndicesInLtpcMode() throws Exception {
        when(indexService.getMarqueeIndices()).thenReturn(List.of(NIFTY, "NSE_INDEX|Nifty Bank"));

        handler.onOpen(webSocket);

        verify(webSocket).request(1);
        ArgumentCaptor<ByteBuffer> buf = ArgumentCaptor.forClass(ByteBuffer.class);
        verify(webSocket).sendBinary(buf.capture(), eq(true));
        JsonNode json = objectMapper.readTree(StandardCharsets.UTF_8.decode(buf.getValue()).toString());
        assertThat(json.get("method").asText()).isEqualTo("sub");
        assertThat(json.get("guid").asText()).isNotBlank();
        assertThat(json.at("/data/mode").asText()).isEqualTo("ltpc");
        assertThat(json.at("/data/instrumentKeys").toString()).isEqualTo("[\"NSE_INDEX|Nifty 50\",\"NSE_INDEX|Nifty Bank\"]");
    }

    @Test
    void ltpcTickIsCachedForThreeMinutesAndBroadcast() {
        handler.onBinary(webSocket, frame(MarketDataFeedV3.Type.live_feed, RELIANCE, ltpcFeed(2500.0)), true);

        ArgumentCaptor<LtpcDataDTO> dto = ArgumentCaptor.forClass(LtpcDataDTO.class);
        verify(valueOps).set(eq("LTPC:" + RELIANCE), dto.capture(), eq(Duration.ofMinutes(3)));
        assertThat(dto.getValue().getInstrumentKey()).isEqualTo(RELIANCE);
        assertThat(dto.getValue().getLastTradedPrice()).isEqualByComparingTo("2500.0");
        assertThat(dto.getValue().getLastTradedTime()).isEqualTo(111L);
        assertThat(dto.getValue().getClosePrice()).isEqualByComparingTo("90.0");
        verify(broadcastHandler).broadcastTick(RELIANCE, dto.getValue(), null);
    }

    @Test
    void marketFullFeedTickCachesLtpcAndFullAndBroadcastsBoth() {
        handler.onBinary(webSocket, frame(MarketDataFeedV3.Type.live_feed, RELIANCE, marketFullFeed()), true);

        verify(valueOps).set(eq("LTPC:" + RELIANCE), any(LtpcDataDTO.class), eq(Duration.ofMinutes(3)));
        ArgumentCaptor<FullFeedDataDTO> full = ArgumentCaptor.forClass(FullFeedDataDTO.class);
        verify(valueOps).set(eq("FULL:" + RELIANCE), full.capture(), eq(Duration.ofMinutes(3)));
        FullFeedDataDTO f = full.getValue();
        assertThat(f.getLastTradedPrice()).isEqualByComparingTo("2500.5");
        assertThat(f.getAverageTradedPrice()).isEqualByComparingTo("2490.0");
        assertThat(f.getVolumeTradedToday()).isEqualTo(1_000_000L);
        assertThat(f.getTotalBuyQuantity()).isEqualTo(5000L);
        assertThat(f.getTotalSellQuantity()).isEqualTo(7000L);
        assertThat(f.getMarketLevel()).singleElement().satisfies(q -> {
            assertThat(q.getBidQuantity()).isEqualTo(10L);
            assertThat(q.getAskPrice()).isEqualByComparingTo("2501.0");
        });
        verify(broadcastHandler).broadcastTick(eq(RELIANCE), any(LtpcDataDTO.class), eq(f));
    }

    @Test
    void indexFullFeedTickUsesZeroesForStockOnlyFields() {
        handler.onBinary(webSocket, frame(MarketDataFeedV3.Type.live_feed, NIFTY, indexFullFeed()), true);

        ArgumentCaptor<FullFeedDataDTO> full = ArgumentCaptor.forClass(FullFeedDataDTO.class);
        verify(valueOps).set(eq("FULL:" + NIFTY), full.capture(), eq(Duration.ofMinutes(3)));
        FullFeedDataDTO f = full.getValue();
        assertThat(f.getLastTradedPrice()).isEqualByComparingTo("24000.0");
        assertThat(f.getVolumeTradedToday()).isZero();
        assertThat(f.getAverageTradedPrice()).isEqualByComparingTo("0");
        assertThat(f.getMarketLevel()).isEmpty();
        verify(broadcastHandler).broadcastTick(eq(NIFTY), any(LtpcDataDTO.class), eq(f));
    }

    @Test
    void fullFeedKeepsCircuitLimitsAlreadyInRedis() {
        when(valueOps.get("FULL:" + RELIANCE)).thenReturn(
                FullFeedDataDTO.builder().upperCircuit(2750.0).lowerCircuit(2250.0).build());

        handler.onBinary(webSocket, frame(MarketDataFeedV3.Type.live_feed, RELIANCE, marketFullFeed()), true);

        ArgumentCaptor<FullFeedDataDTO> full = ArgumentCaptor.forClass(FullFeedDataDTO.class);
        verify(valueOps).set(eq("FULL:" + RELIANCE), full.capture(), any(Duration.class));
        assertThat(full.getValue().getUpperCircuit()).isEqualTo(2750.0);
        assertThat(full.getValue().getLowerCircuit()).isEqualTo(2250.0);
    }

    @Test
    void nonLiveFeedMessagesAreIgnored() {
        handler.onBinary(webSocket, frame(MarketDataFeedV3.Type.initial_feed, RELIANCE, ltpcFeed(1.0)), true);

        verifyNoInteractions(valueOps, broadcastHandler);
        verify(webSocket).request(1);
    }

    @Test
    void garbageBytesAreSwallowedAndNextFrameIsStillRequested() {
        ByteBuffer garbage = ByteBuffer.wrap(new byte[]{(byte) 0xFF, (byte) 0xFF, (byte) 0xFF, 0x01});

        assertThatCode(() -> handler.onBinary(webSocket, garbage, true)).doesNotThrowAnyException();

        verify(webSocket).request(1);
        verifyNoInteractions(broadcastHandler);
    }

    @Test
    void redisFailureStillBroadcastsTheTick() {
        doThrow(new RuntimeException("redis down")).when(valueOps).set(anyString(), any(), any(Duration.class));

        handler.onBinary(webSocket, frame(MarketDataFeedV3.Type.live_feed, RELIANCE, ltpcFeed(5.0)), true);

        verify(broadcastHandler).broadcastTick(eq(RELIANCE), any(LtpcDataDTO.class), isNull());
    }

    @Test
    void abnormalCloseAsksManagerToReconnect() {
        handler.onClose(webSocket, 1006, "abnormal");

        verify(webSocketManager).handleDisconnect(1006);
    }

    @Test
    void normalCloseDoesNotReconnect() {
        handler.onClose(webSocket, 1000, "bye");

        verifyNoInteractions(webSocketManager);
    }

    // --- Known bugs: describe the correct behaviour, enable after fixing ---

    @Test
    @Disabled("Known bug - see docs/backend/memory-leak-postmortem.md")
    void fragmentedBinaryFramesAreReassembledBeforeParsing() {
        byte[] whole = frame(MarketDataFeedV3.Type.live_feed, RELIANCE, ltpcFeed(2500.0)).array();
        int mid = whole.length / 2;

        handler.onBinary(webSocket, ByteBuffer.wrap(Arrays.copyOfRange(whole, 0, mid)), false);
        handler.onBinary(webSocket, ByteBuffer.wrap(Arrays.copyOfRange(whole, mid, whole.length)), true);

        verify(broadcastHandler, times(1)).broadcastTick(eq(RELIANCE), any(LtpcDataDTO.class), isNull());
    }

    @Test
    @Disabled("Known bug - see docs/backend/memory-leak-postmortem.md")
    void handlerDoesNotOwnAnUnusedExecutorThread() {
        Field[] executorFields = Arrays.stream(MarketDataHandler.class.getDeclaredFields())
                .filter(f -> ExecutorService.class.isAssignableFrom(f.getType()))
                .toArray(Field[]::new);

        assertThat(executorFields).isEmpty();
    }
}
