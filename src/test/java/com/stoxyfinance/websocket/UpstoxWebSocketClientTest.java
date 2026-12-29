package com.stoxyfinance.websocket;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.stoxyfinance.exceptions.UpstoxFeedException;
import com.stoxyfinance.payload.MarketStatusResponse;
import com.stoxyfinance.service.MarketStatusService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Disabled;
import org.junit.jupiter.api.Test;
import org.mockito.Answers;
import org.mockito.ArgumentCaptor;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.web.client.RestClient;

import java.net.http.WebSocket;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.concurrent.CompletableFuture;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

class UpstoxWebSocketClientTest {

    private final ObjectMapper objectMapper = new ObjectMapper();
    private RestClient restClient;
    private MarketDataHandler marketDataHandler;
    private MarketStatusService marketStatusService;
    private UpstoxWebSocketClient client;

    @BeforeEach
    void setUp() {
        restClient = mock(RestClient.class, Answers.RETURNS_DEEP_STUBS);
        marketDataHandler = mock(MarketDataHandler.class);
        marketStatusService = mock(MarketStatusService.class);
        client = new UpstoxWebSocketClient(restClient, objectMapper, marketDataHandler, marketStatusService);
    }

    private void marketOpen(boolean open) {
        when(marketStatusService.isMarketOpen()).thenReturn(MarketStatusResponse.builder().isOpen(open).build());
    }

    private WebSocket activeSocket(boolean outputClosed) {
        WebSocket ws = mock(WebSocket.class);
        when(ws.isOutputClosed()).thenReturn(outputClosed);
        ReflectionTestUtils.setField(client, "activeWebSocketObject", ws);
        return ws;
    }

    private void authorizeReturns(String body) {
        when(restClient.get().uri(anyString()).retrieve().body(String.class)).thenReturn(body);
    }

    private static int selectorThreadCount() {
        return (int) Thread.getAllStackTraces().keySet().stream()
                .filter(t -> t.getName().contains("SelectorManager")).count();
    }

    @Test
    void maintainConnectionDoesNothingWhileSocketIsOpen() {
        activeSocket(false);

        client.maintainConnection();

        verifyNoInteractions(marketStatusService, restClient);
    }

    @Test
    void maintainConnectionDoesNotConnectWhenMarketClosed() {
        marketOpen(false);

        client.maintainConnection();

        verifyNoInteractions(restClient);
    }

    @Test
    void maintainConnectionTriesToReconnectWhenSocketClosedAndMarketOpen() {
        activeSocket(true);
        marketOpen(true);
        authorizeReturns("{\"status\":\"error\"}");

        client.maintainConnection();

        verify(restClient, atLeastOnce()).get();
    }

    @Test
    void maintainConnectionSwallowsConnectFailures() {
        marketOpen(true);
        when(restClient.get()).thenThrow(new RuntimeException("network down"));

        assertThatCode(client::maintainConnection).doesNotThrowAnyException();
    }

    @Test
    void connectFailsWithUpstoxFeedExceptionWhenAuthorizeIsNotSuccess() {
        authorizeReturns("{\"status\":\"error\"}");

        assertThatThrownBy(client::connectWebsocketToUpstox).isInstanceOf(UpstoxFeedException.class);
        assertThat(client.getActiveWebsocket()).isNull();
    }

    @Test
    void onSubscribeSendsUpstoxJsonShape() throws Exception {
        WebSocket ws = activeSocket(false);

        client.onSubscribe(List.of("NSE_EQ|A", "NSE_EQ|B"), "sub", "full");

        ArgumentCaptor<ByteBuffer> buf = ArgumentCaptor.forClass(ByteBuffer.class);
        verify(ws).sendBinary(buf.capture(), eq(true));
        JsonNode json = objectMapper.readTree(StandardCharsets.UTF_8.decode(buf.getValue()).toString());
        assertThat(json.get("guid").asText()).isNotBlank();
        assertThat(json.get("method").asText()).isEqualTo("sub");
        assertThat(json.at("/data/mode").asText()).isEqualTo("full");
        assertThat(json.at("/data/instrumentKeys").toString()).isEqualTo("[\"NSE_EQ|A\",\"NSE_EQ|B\"]");
    }

    @Test
    void gracefulShutdownClosesOpenSocketWithNormalClosure() {
        WebSocket ws = activeSocket(false);
        when(ws.sendClose(anyInt(), anyString())).thenReturn(CompletableFuture.completedFuture(ws));

        client.gracefulShutdown();

        verify(ws).sendClose(WebSocket.NORMAL_CLOSURE, "shutdown");
    }

    @Test
    void gracefulShutdownSkipsAlreadyClosedOrMissingSocket() {
        assertThatCode(client::gracefulShutdown).doesNotThrowAnyException();

        WebSocket ws = activeSocket(true);
        client.gracefulShutdown();

        verify(ws, never()).sendClose(anyInt(), anyString());
    }

    // --- Known bugs: describe the correct behaviour, enable after fixing ---

    @Test
    @Disabled("Known bug - see docs/backend/memory-leak-postmortem.md")
    void failedConnectAttemptsDoNotLeakHttpClientThreads() {
        authorizeReturns("{\"status\":\"error\"}");
        int before = selectorThreadCount();

        for (int i = 0; i < 20; i++) {
            assertThatThrownBy(client::connectWebsocketToUpstox).isInstanceOf(UpstoxFeedException.class);
        }

        assertThat(selectorThreadCount() - before).isLessThanOrEqualTo(1);
    }

    @Test
    @Disabled("Known bug - see docs/backend/memory-leak-postmortem.md")
    void connectDoesNothingWhenMarketClosed() {
        // reconnect() calls connectWebsocketToUpstox directly, so the guard must live here (or in the manager)
        marketOpen(false);

        assertThatCode(client::connectWebsocketToUpstox).doesNotThrowAnyException();
        verifyNoInteractions(restClient);
    }

    @Test
    @Disabled("Known bug - see docs/backend/memory-leak-postmortem.md")
    void reconnectAbortsStaleSocketBeforeReplacingIt() {
        WebSocket stale = activeSocket(true);
        when(stale.isInputClosed()).thenReturn(false); // half-closed: still receiving ticks
        marketOpen(true);
        authorizeReturns("{\"status\":\"error\"}");

        client.maintainConnection();

        verify(stale).abort();
    }
}
