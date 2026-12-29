package com.stoxyfinance.websocket;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.stoxyfinance.payload.MarketStatusResponse;
import com.stoxyfinance.payload.WebsocketPayload.FullFeedDataDTO;
import com.stoxyfinance.payload.WebsocketPayload.LtpcDataDTO;
import com.stoxyfinance.service.MarketStatusService;
import com.stoxyfinance.service.index.IndexService;
import com.stoxyfinance.service.ticker.TickerService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Disabled;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.web.socket.CloseStatus;
import org.springframework.web.socket.TextMessage;
import org.springframework.web.socket.WebSocketSession;

import java.io.IOException;
import java.math.BigDecimal;
import java.util.List;
import java.util.Map;
import java.util.Set;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyList;
import static org.mockito.Mockito.*;

class BroadcastHandlerTest {

    private static final String NIFTY = "NSE_INDEX|Nifty 50";
    private static final String RELIANCE = "NSE_EQ|INE002A01018";
    private static final String TCS = "NSE_EQ|INE467B01029";

    private final ObjectMapper objectMapper = new ObjectMapper();
    private TickerService tickerService;
    private MarketStatusService marketStatusService;
    private IndexService indexService;
    private BroadcastHandler handler;

    @BeforeEach
    void setUp() {
        tickerService = mock(TickerService.class);
        marketStatusService = mock(MarketStatusService.class);
        indexService = mock(IndexService.class);
        when(indexService.getMarqueeIndices()).thenReturn(List.of(NIFTY));
        marketOpen(true);
        handler = new BroadcastHandler(objectMapper, tickerService, marketStatusService, indexService);
        handler.init();
    }

    private void marketOpen(boolean open) {
        when(marketStatusService.isMarketOpen()).thenReturn(MarketStatusResponse.builder().isOpen(open).build());
    }

    private WebSocketSession session(String id) {
        WebSocketSession s = mock(WebSocketSession.class);
        when(s.getId()).thenReturn(id);
        when(s.isOpen()).thenReturn(true);
        return s;
    }

    private WebSocketSession connected(String id) throws Exception {
        WebSocketSession s = session(id);
        handler.afterConnectionEstablished(s);
        return s;
    }

    private void send(WebSocketSession s, String method, String mode, String... keys) throws Exception {
        String json = objectMapper.writeValueAsString(Map.of(
                "guid", "g",
                "method", method,
                "data", Map.of("mode", mode, "instrumentKeys", List.of(keys))));
        handler.handleTextMessage(s, new TextMessage(json));
    }

    private static LtpcDataDTO ltpc(String key) {
        return LtpcDataDTO.builder().instrumentKey(key).lastTradedPrice(BigDecimal.TEN)
                .lastTradedTime(1L).closePrice(BigDecimal.ONE).build();
    }

    @SuppressWarnings("unchecked")
    private Map<String, Set<WebSocketSession>> instrumentSubscribers() {
        return (Map<String, Set<WebSocketSession>>) ReflectionTestUtils.getField(handler, "instrumentSubscribers");
    }

    @SuppressWarnings("unchecked")
    private Map<String, Set<String>> sessionSubscriptions() {
        return (Map<String, Set<String>>) ReflectionTestUtils.getField(handler, "sessionSubscriptions");
    }

    @Test
    void closesWith4000WhenMarketClosed() throws Exception {
        marketOpen(false);
        WebSocketSession s = session("s1");

        handler.afterConnectionEstablished(s);

        ArgumentCaptor<CloseStatus> status = ArgumentCaptor.forClass(CloseStatus.class);
        verify(s).close(status.capture());
        assertThat(status.getValue().getCode()).isEqualTo(4000);
        assertThat(sessionSubscriptions()).doesNotContainKey("s1");
    }

    @Test
    void registersEmptySubscriptionSetWhenMarketOpen() throws Exception {
        WebSocketSession s = connected("s1");

        verify(s, never()).close(any());
        assertThat(sessionSubscriptions()).containsEntry("s1", Set.of());
    }

    @Test
    void subscribeRecordsSessionInBothMaps() throws Exception {
        WebSocketSession s = connected("s1");

        send(s, "sub", "ltpc", RELIANCE, TCS);

        assertThat(instrumentSubscribers().get(RELIANCE)).containsExactly(s);
        assertThat(instrumentSubscribers().get(TCS)).containsExactly(s);
        assertThat(sessionSubscriptions().get("s1")).containsExactlyInAnyOrder(RELIANCE, TCS);
    }

    @Test
    void ltpcModeAsksTickerServiceForLtpcData() throws Exception {
        WebSocketSession s = connected("s1");

        send(s, "sub", "ltpc", RELIANCE);

        verify(tickerService).getLiveLtpcData(List.of(RELIANCE));
        verify(tickerService, never()).getLiveFullFeedData(anyList());
    }

    @Test
    void fullFeedModeAsksTickerServiceForFullFeedData() throws Exception {
        WebSocketSession s = connected("s1");

        send(s, "sub", "fullFeed", RELIANCE);

        verify(tickerService).getLiveFullFeedData(List.of(RELIANCE));
        verify(tickerService, never()).getLiveLtpcData(anyList());
    }

    @Test
    void tickerServiceFailureDoesNotBreakTheSession() throws Exception {
        WebSocketSession s = connected("s1");
        when(tickerService.getLiveLtpcData(anyList())).thenThrow(new RuntimeException("upstox down"));

        assertThatCode(() -> send(s, "sub", "ltpc", RELIANCE)).doesNotThrowAnyException();
        assertThat(instrumentSubscribers()).containsKey(RELIANCE);
    }

    @Test
    void malformedJsonIsIgnored() throws Exception {
        WebSocketSession s = connected("s1");

        assertThatCode(() -> handler.handleTextMessage(s, new TextMessage("{not json")))
                .doesNotThrowAnyException();
        assertThat(instrumentSubscribers()).isEmpty();
        verifyNoInteractions(tickerService);
    }

    @Test
    void unsubRemovesSessionAndDropsEmptyInstrument() throws Exception {
        WebSocketSession s = connected("s1");
        send(s, "sub", "ltpc", RELIANCE);

        send(s, "unsub", "ltpc", RELIANCE);

        assertThat(instrumentSubscribers()).doesNotContainKey(RELIANCE);
        assertThat(sessionSubscriptions().get("s1")).isEmpty();
    }

    @Test
    void unsubKeepsOtherSessionsSubscribed() throws Exception {
        WebSocketSession a = connected("a");
        WebSocketSession b = connected("b");
        send(a, "sub", "ltpc", RELIANCE);
        send(b, "sub", "ltpc", RELIANCE);

        send(a, "unsub", "ltpc", RELIANCE);

        assertThat(instrumentSubscribers().get(RELIANCE)).containsExactly(b);
    }

    @Test
    void unsubNeverRemovesMarqueeIndices() throws Exception {
        WebSocketSession s = connected("s1");
        send(s, "sub", "ltpc", NIFTY);

        send(s, "unsub", "ltpc", NIFTY);

        assertThat(instrumentSubscribers().get(NIFTY)).containsExactly(s);
        assertThat(sessionSubscriptions().get("s1")).contains(NIFTY);
    }

    @Test
    void afterConnectionClosedRemovesSessionEverywhere() throws Exception {
        WebSocketSession a = connected("a");
        WebSocketSession b = connected("b");
        send(a, "sub", "ltpc", RELIANCE, TCS);
        send(b, "sub", "ltpc", TCS);

        handler.afterConnectionClosed(a, CloseStatus.NORMAL);

        assertThat(sessionSubscriptions()).doesNotContainKey("a");
        assertThat(instrumentSubscribers()).doesNotContainKey(RELIANCE);
        assertThat(instrumentSubscribers().get(TCS)).containsExactly(b);
    }

    @Test
    void afterConnectionClosedForUnknownSessionIsHarmless() {
        assertThatCode(() -> handler.afterConnectionClosed(session("ghost"), CloseStatus.NORMAL))
                .doesNotThrowAnyException();
    }

    @Test
    void broadcastTickSendsOnlyToSubscribedSessions() throws Exception {
        WebSocketSession subscribed = connected("a");
        WebSocketSession other = connected("b");
        send(subscribed, "sub", "ltpc", RELIANCE);
        send(other, "sub", "ltpc", TCS);

        handler.broadcastTick(RELIANCE, ltpc(RELIANCE), null);

        ArgumentCaptor<TextMessage> msg = ArgumentCaptor.forClass(TextMessage.class);
        verify(subscribed).sendMessage(msg.capture());
        JsonNode json = objectMapper.readTree(msg.getValue().getPayload());
        assertThat(json.get("instrumentKey").asText()).isEqualTo(RELIANCE);
        assertThat(json.get("ltp").decimalValue()).isEqualByComparingTo("10");
        verify(other, never()).sendMessage(any());
    }

    @Test
    void broadcastTickWithNoSubscribersSendsNothing() throws Exception {
        WebSocketSession s = connected("a");

        handler.broadcastTick(RELIANCE, ltpc(RELIANCE), null);

        verify(s, never()).sendMessage(any());
    }

    @Test
    void broadcastTickSendsFullFeedThenLtpc() throws Exception {
        WebSocketSession s = connected("a");
        send(s, "sub", "fullFeed", RELIANCE);
        FullFeedDataDTO full = FullFeedDataDTO.builder().instrumentKey(RELIANCE)
                .lastTradedPrice(BigDecimal.TEN).upperCircuit(12.0).build();

        handler.broadcastTick(RELIANCE, ltpc(RELIANCE), full);

        ArgumentCaptor<TextMessage> msg = ArgumentCaptor.forClass(TextMessage.class);
        verify(s, times(2)).sendMessage(msg.capture());
        assertThat(objectMapper.readTree(msg.getAllValues().get(0).getPayload()).has("upper_circuit")).isTrue();
        assertThat(objectMapper.readTree(msg.getAllValues().get(1).getPayload()).has("upper_circuit")).isFalse();
    }

    @Test
    void broadcastTickSkipsClosedSessions() throws Exception {
        WebSocketSession s = connected("a");
        send(s, "sub", "ltpc", RELIANCE);
        when(s.isOpen()).thenReturn(false);

        handler.broadcastTick(RELIANCE, ltpc(RELIANCE), null);

        verify(s, never()).sendMessage(any());
    }

    @Test
    void failingSessionDoesNotStopDeliveryToOthers() throws Exception {
        WebSocketSession broken = connected("a");
        WebSocketSession healthy = connected("b");
        send(broken, "sub", "ltpc", RELIANCE);
        send(healthy, "sub", "ltpc", RELIANCE);
        doThrow(new IOException("pipe")).when(broken).sendMessage(any());

        assertThatCode(() -> handler.broadcastTick(RELIANCE, ltpc(RELIANCE), null)).doesNotThrowAnyException();

        verify(healthy).sendMessage(any());
    }

    // --- Known bugs: describe the correct behaviour, enable after fixing ---

    @Test
    @Disabled("Known bug - see docs/backend/memory-leak-postmortem.md")
    void subscribeFromUnregisteredSessionDoesNotThrow() {
        // e.g. the market closed at connect time (4000) but the client still sent a subscribe frame
        WebSocketSession s = session("never-registered");

        assertThatCode(() -> send(s, "sub", "ltpc", RELIANCE)).doesNotThrowAnyException();
        assertThatCode(() -> send(s, "unsub", "ltpc", RELIANCE)).doesNotThrowAnyException();
    }

    @Test
    @Disabled("Known bug - see docs/backend/memory-leak-postmortem.md")
    void lastBrowserLeavingTriggersUpstreamUnsubscribe() throws Exception {
        WebSocketSession s = connected("a");
        send(s, "sub", "ltpc", RELIANCE);
        clearInvocations(tickerService);

        handler.afterConnectionClosed(s, CloseStatus.NORMAL);

        // Whatever the fix looks like, some collaborator must be told to "unsub" RELIANCE from Upstox.
        boolean unsubscribedUpstream = mockingDetails(tickerService).getInvocations().stream()
                .anyMatch(i -> i.getMethod().getName().toLowerCase().contains("unsub")
                        && i.getArguments().length > 0
                        && String.valueOf(i.getArguments()[0]).contains(RELIANCE));
        assertThat(unsubscribedUpstream).isTrue();
    }
}
