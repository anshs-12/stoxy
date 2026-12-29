package com.stoxyfinance.service.ticker;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.stoxyfinance.exceptions.UpstoxFeedException;
import com.stoxyfinance.payload.MarketStatusResponse;
import com.stoxyfinance.payload.WebsocketPayload.FullFeedDataDTO;
import com.stoxyfinance.payload.WebsocketPayload.LtpcDataDTO;
import com.stoxyfinance.service.MarketStatusService;
import com.stoxyfinance.websocket.UpstoxWebSocketClient;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Answers;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.data.redis.core.RedisTemplate;
import org.springframework.data.redis.core.ValueOperations;
import org.springframework.web.client.RestClient;

import java.math.BigDecimal;
import java.time.Duration;
import java.util.Arrays;
import java.util.List;
import java.util.Map;
import java.util.function.Function;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyList;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.lenient;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class TickerServiceImplTest {

    private static final String QUOTE_JSON = """
            {"status":"success","data":{
              "NSE_EQ:INFY":{
                "instrument_token":"NSE_EQ|INFY",
                "last_price":110.0,
                "net_change":10.0,
                "last_trade_time":1700000000000,
                "average_price":105.5,
                "volume":1234,
                "total_buy_quantity":50,
                "total_sell_quantity":60,
                "upper_circuit_limit":121.0,
                "lower_circuit_limit":99.0,
                "ohlc":{"close":95.0},
                "depth":{"buy":[{"quantity":10,"price":109.5}],"sell":[{"quantity":20,"price":110.5}]}
              }
            }}
            """;

    @Mock(answer = Answers.RETURNS_DEEP_STUBS)
    private RestClient restClient;
    @Mock
    private RedisTemplate<String, Object> redisTemplate;
    @Mock
    private ValueOperations<String, Object> valueOperations;
    @Mock
    private UpstoxWebSocketClient upstoxWebSocketClient;
    @Mock
    private MarketStatusService marketStatusService;

    private TickerServiceImpl tickerService;

    @BeforeEach
    void setUp() {
        tickerService = new TickerServiceImpl(restClient, redisTemplate, upstoxWebSocketClient,
                marketStatusService, new ObjectMapper());
        lenient().when(redisTemplate.opsForValue()).thenReturn(valueOperations);
    }

    private void stubQuoteResponse(String json) {
        when(restClient.get().uri(any(Function.class)).retrieve().body(String.class)).thenReturn(json);
    }

    private void marketOpen(boolean open) {
        when(marketStatusService.isMarketOpen()).thenReturn(MarketStatusResponse.builder().isOpen(open).build());
    }

    @Test
    void returnsCachedLtpcWithoutCallingRestWhenAllKeysAreInRedis() {
        LtpcDataDTO tcs = LtpcDataDTO.builder().instrumentKey("NSE_EQ|TCS").lastTradedPrice(BigDecimal.TEN).build();
        when(valueOperations.multiGet(List.of("LTPC:NSE_EQ|TCS"))).thenReturn(Arrays.asList(tcs));

        Map<String, LtpcDataDTO> result = tickerService.getLiveLtpcData(List.of("NSE_EQ|TCS"));

        assertThat(result).containsEntry("NSE_EQ|TCS", tcs);
        verifyNoInteractions(upstoxWebSocketClient, marketStatusService);
        verify(restClient, never()).get();
    }

    @Test
    void fetchesMissingLtpcKeysFromRestAndSubscribesOnlyThoseWhenMarketIsOpen() {
        LtpcDataDTO tcs = LtpcDataDTO.builder().instrumentKey("NSE_EQ|TCS").lastTradedPrice(BigDecimal.TEN).build();
        when(valueOperations.multiGet(List.of("LTPC:NSE_EQ|TCS", "LTPC:NSE_EQ|INFY")))
                .thenReturn(Arrays.asList(tcs, null));
        stubQuoteResponse(QUOTE_JSON);
        marketOpen(true);

        Map<String, LtpcDataDTO> result = tickerService.getLiveLtpcData(List.of("NSE_EQ|TCS", "NSE_EQ|INFY"));

        assertThat(result).containsEntry("NSE_EQ|TCS", tcs);
        assertThat(result.get("NSE_EQ|INFY").getLastTradedPrice()).isEqualByComparingTo("110.0");
        verify(upstoxWebSocketClient).onSubscribe(List.of("NSE_EQ|INFY"), "sub", "ltpc");
    }

    @Test
    void servesRestSnapshotWithoutSubscribingWhenMarketIsClosed() {
        when(valueOperations.multiGet(anyList())).thenReturn(Arrays.asList((Object) null));
        stubQuoteResponse(QUOTE_JSON);
        marketOpen(false);

        Map<String, LtpcDataDTO> result = tickerService.getLiveLtpcData(List.of("NSE_EQ|INFY"));

        assertThat(result.get("NSE_EQ|INFY")).isNotNull();
        verifyNoInteractions(upstoxWebSocketClient);
    }

    @Test
    void stillReturnsRestDataWhenWebSocketSubscribeFails() {
        when(valueOperations.multiGet(anyList())).thenReturn(Arrays.asList((Object) null));
        stubQuoteResponse(QUOTE_JSON);
        marketOpen(true);
        doThrow(new RuntimeException("socket down")).when(upstoxWebSocketClient)
                .onSubscribe(anyList(), anyString(), anyString());

        Map<String, LtpcDataDTO> result = tickerService.getLiveLtpcData(List.of("NSE_EQ|INFY"));

        assertThat(result.get("NSE_EQ|INFY").getClosePrice()).isEqualByComparingTo("100.0");
    }

    @Test
    void throwsWhenRedisMultiGetReturnsUnexpectedSize() {
        when(valueOperations.multiGet(anyList())).thenReturn(List.of());

        assertThatThrownBy(() -> tickerService.getLiveLtpcData(List.of("NSE_EQ|INFY")))
                .isInstanceOf(UpstoxFeedException.class);
    }

    @Test
    void fetchesMissingFullFeedKeysAndSubscribesInFullMode() {
        when(valueOperations.multiGet(List.of("FULL:NSE_EQ|INFY"))).thenReturn(Arrays.asList((Object) null));
        stubQuoteResponse(QUOTE_JSON);
        marketOpen(true);

        Map<String, FullFeedDataDTO> result = tickerService.getLiveFullFeedData(List.of("NSE_EQ|INFY"));

        FullFeedDataDTO infy = result.get("NSE_EQ|INFY");
        assertThat(infy.getVolumeTradedToday()).isEqualTo(1234);
        assertThat(infy.getUpperCircuit()).isEqualTo(121.0);
        assertThat(infy.getMarketLevel()).hasSize(5);
        assertThat(infy.getMarketLevel().get(0).getBidQuantity()).isEqualTo(10);
        assertThat(infy.getMarketLevel().get(4).getAskQuantity()).isZero();
        verify(upstoxWebSocketClient).onSubscribe(List.of("NSE_EQ|INFY"), "sub", "full");
    }

    @Test
    void returnsCachedFullFeedWithoutRestCall() {
        FullFeedDataDTO cached = FullFeedDataDTO.builder().instrumentKey("NSE_EQ|INFY").build();
        when(valueOperations.multiGet(anyList())).thenReturn(Arrays.asList(cached));

        assertThat(tickerService.getLiveFullFeedData(List.of("NSE_EQ|INFY"))).containsEntry("NSE_EQ|INFY", cached);
        verify(restClient, never()).get();
    }

    @Test
    void derivesPreviousCloseFromNetChangeAndCachesBothModesForTwoHours() {
        stubQuoteResponse(QUOTE_JSON);
        Map<String, LtpcDataDTO> ltpc = new java.util.HashMap<>();
        Map<String, FullFeedDataDTO> full = new java.util.HashMap<>();

        tickerService.fetchMarketQuoteData(ltpc, full, List.of("NSE_EQ|INFY"));

        assertThat(ltpc.get("NSE_EQ|INFY").getClosePrice()).isEqualByComparingTo("100.0");
        verify(valueOperations).set(eq("LTPC:NSE_EQ|INFY"), any(LtpcDataDTO.class), eq(Duration.ofHours(2)));
        verify(valueOperations).set(eq("FULL:NSE_EQ|INFY"), any(FullFeedDataDTO.class), eq(Duration.ofHours(2)));
    }

    @Test
    void fallsBackToOhlcCloseWhenNetChangeIsMissing() {
        stubQuoteResponse("""
                {"data":{"x":{"instrument_token":"NSE_EQ|INFY","last_price":110.0,"ohlc":{"close":95.0}}}}
                """);
        Map<String, LtpcDataDTO> ltpc = new java.util.HashMap<>();

        tickerService.fetchMarketQuoteData(ltpc, new java.util.HashMap<>(), List.of("NSE_EQ|INFY"));

        assertThat(ltpc.get("NSE_EQ|INFY").getClosePrice()).isEqualByComparingTo("95.0");
    }

    @Test
    void throwsUpstoxFeedExceptionWhenQuoteResponseIsNotJson() {
        stubQuoteResponse("not-json{");

        assertThatThrownBy(() -> tickerService.fetchMarketQuoteData(
                new java.util.HashMap<>(), new java.util.HashMap<>(), List.of("NSE_EQ|INFY")))
                .isInstanceOf(UpstoxFeedException.class);
    }
}
