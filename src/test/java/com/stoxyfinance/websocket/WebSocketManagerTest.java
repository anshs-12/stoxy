package com.stoxyfinance.websocket;

import com.stoxyfinance.exceptions.UpstoxFeedException;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Disabled;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.scheduling.TaskScheduler;
import org.springframework.test.util.ReflectionTestUtils;

import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.within;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

class WebSocketManagerTest {

    private TaskScheduler taskScheduler;
    private UpstoxWebSocketClient upstoxClient;
    private WebSocketManager manager;

    @BeforeEach
    void setUp() {
        taskScheduler = mock(TaskScheduler.class);
        upstoxClient = mock(UpstoxWebSocketClient.class);
        manager = new WebSocketManager(taskScheduler);
        ReflectionTestUtils.setField(manager, "upstoxWebSocketClient", upstoxClient);
    }

    @Test
    void handleDisconnectSchedulesReconnectAboutFiveSecondsLater() {
        Instant before = Instant.now();

        manager.handleDisconnect(1006);

        ArgumentCaptor<Instant> at = ArgumentCaptor.forClass(Instant.class);
        verify(taskScheduler).schedule(any(Runnable.class), at.capture());
        assertThat(Duration.between(before, at.getValue()).toMillis()).isCloseTo(5000L, within(500L));
        verifyNoInteractions(upstoxClient); // nothing happens until the scheduled task fires
    }

    @Test
    void scheduledTaskReconnectsToUpstox() {
        manager.handleDisconnect(1006);
        ArgumentCaptor<Runnable> task = ArgumentCaptor.forClass(Runnable.class);
        verify(taskScheduler).schedule(task.capture(), any(Instant.class));

        task.getValue().run();

        verify(upstoxClient).connectWebsocketToUpstox();
        verify(taskScheduler, times(1)).schedule(any(Runnable.class), any(Instant.class));
    }

    @Test
    void failedReconnectSchedulesAnotherAttempt() {
        doThrow(new UpstoxFeedException("auth failed")).when(upstoxClient).connectWebsocketToUpstox();
        manager.handleDisconnect(1006);
        ArgumentCaptor<Runnable> task = ArgumentCaptor.forClass(Runnable.class);
        verify(taskScheduler).schedule(task.capture(), any(Instant.class));

        task.getValue().run();

        verify(taskScheduler, times(2)).schedule(any(Runnable.class), any(Instant.class));
    }

    // --- Known bugs: describe the correct behaviour, enable after fixing ---

    /** Runs every scheduled reconnect (each one failing) up to {@code maxRuns}, recording the delays. */
    private List<Long> runFailingReconnects(int maxRuns) {
        doThrow(new UpstoxFeedException("auth failed")).when(upstoxClient).connectWebsocketToUpstox();
        List<Long> delaysMs = new ArrayList<>();
        List<Runnable> pending = new ArrayList<>();
        when(taskScheduler.schedule(any(Runnable.class), any(Instant.class))).thenAnswer(inv -> {
            delaysMs.add(Duration.between(Instant.now(), inv.<Instant>getArgument(1)).toMillis());
            pending.add(inv.getArgument(0));
            return null;
        });
        manager.handleDisconnect(1006);
        for (int i = 0; i < maxRuns && !pending.isEmpty(); i++) {
            pending.remove(0).run();
        }
        return delaysMs;
    }

    @Test
    @Disabled("Known bug - see docs/backend/memory-leak-postmortem.md")
    void reconnectBacksOffBetweenFailedAttempts() {
        List<Long> delays = runFailingReconnects(5);

        assertThat(delays).hasSizeGreaterThanOrEqualTo(3);
        assertThat(delays.get(2)).isGreaterThan(delays.get(0));
    }

    @Test
    @Disabled("Known bug - see docs/backend/memory-leak-postmortem.md")
    void reconnectGivesUpAfterBoundedNumberOfFailures() {
        runFailingReconnects(1_000);

        // a permanent error (e.g. expired token) must not be retried forever
        verify(upstoxClient, atMost(20)).connectWebsocketToUpstox();
    }
}
