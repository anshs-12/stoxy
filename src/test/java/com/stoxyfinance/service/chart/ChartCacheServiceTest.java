package com.stoxyfinance.service.chart;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.stoxyfinance.exceptions.UpstoxFeedException;
import com.stoxyfinance.payload.ChartsPayload.CandleDataDTO;
import com.stoxyfinance.payload.MarketStatusResponse;
import com.stoxyfinance.service.MarketStatusService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.mockito.Answers;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.web.client.RestClient;

import java.time.LocalDate;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class ChartCacheServiceTest {

    private static final String KEY = "NSE_EQ|INFY";
    private static final String HISTORY = "v3/historical-candle/{instrumentKey}/{unit}/{interval}/{toDate}/{fromDate}";
    private static final String INTRADAY = "v3/historical-candle/intraday/{instrumentKey}/{unit}/{interval}";
    private static final String TWO_CANDLES = """
            {"status":"success","data":{"candles":[
              ["2026-01-02T00:00:00+05:30",110.5,115,108,112.25,2000,0],
              ["2026-01-01T00:00:00+05:30",100,105,99,104,1000,0]
            ]}}
            """;
    private static final String NO_CANDLES = "{\"status\":\"success\",\"data\":{\"candles\":[]}}";

    @Mock private MarketStatusService marketStatusService;
    @Mock(answer = Answers.RETURNS_DEEP_STUBS) private RestClient restClient;

    private ChartCacheService chartCacheService;

    @BeforeEach
    void setUp() {
        chartCacheService = new ChartCacheService(marketStatusService, restClient, new ObjectMapper());
    }

    private void stubHistory(String json) {
        when(restClient.get().uri(eq(HISTORY), any(Object[].class)).retrieve().body(String.class)).thenReturn(json);
    }

    private void stubIntraday(String json) {
        when(restClient.get().uri(eq(INTRADAY), any(Object[].class)).retrieve().body(String.class)).thenReturn(json);
    }

    @ParameterizedTest(name = "range {0} starts {1} months back")
    @CsvSource({"1W,0", "1M,1", "3M,3", "6M,6", "1Y,12", "3Y,36", "5Y,60", "10Y,120", "garbage,1"})
    void historyRangeIsTranslatedIntoFromDate(String range, int monthsBack) {
        stubHistory(TWO_CANDLES);
        LocalDate today = LocalDate.now();
        String expectedFrom = range.equals("1W") ? today.minusWeeks(1).toString() : today.minusMonths(monthsBack).toString();

        chartCacheService.getHistoryLive(KEY, "days", "1", range);

        verify(restClient.get()).uri(HISTORY, KEY, "days", "1", today.toString(), expectedFrom);
    }

    @Test
    void candlesAreReturnedOldestFirstWithAllOhlcvFields() {
        stubHistory(TWO_CANDLES);

        List<CandleDataDTO> candles = chartCacheService.getHistoryWeekDayClosed(KEY, "days", "1", "1M");

        assertThat(candles).extracting(CandleDataDTO::getDate)
                .containsExactly("2026-01-01T00:00:00+05:30", "2026-01-02T00:00:00+05:30");
        CandleDataDTO latest = candles.get(1);
        assertThat(latest.getOpen()).isEqualByComparingTo("110.5");
        assertThat(latest.getHigh()).isEqualByComparingTo("115");
        assertThat(latest.getLow()).isEqualByComparingTo("108");
        assertThat(latest.getClose()).isEqualByComparingTo("112.25");
        assertThat(latest.getVolume()).isEqualTo(2000);
    }

    @Test
    void intradayCandlesAreUsedDirectlyWhenPresent() {
        stubIntraday(TWO_CANDLES);

        assertThat(chartCacheService.getIntradayLive(KEY, "minutes", "1")).hasSize(2);
        verifyNoInteractions(marketStatusService);
    }

    @Test
    void emptyIntradayFallsBackToHistoryFromLastClosingDate() {
        stubIntraday(NO_CANDLES);
        stubHistory(TWO_CANDLES);
        when(marketStatusService.isMarketOpen()).thenReturn(MarketStatusResponse.builder()
                .isOpen(false).lastClosingDate("2026-01-02").build());

        List<CandleDataDTO> candles = chartCacheService.getIntradayWeekendClosed(KEY, "minutes", "1");

        assertThat(candles).hasSize(2);
        verify(restClient.get()).uri(HISTORY, KEY, "minutes", "1", LocalDate.now().toString(), "2026-01-02");
    }

    @Test
    void malformedHistoryResponseThrowsUpstoxFeedException() {
        stubHistory("<<not json>>");

        assertThatThrownBy(() -> chartCacheService.getHistoryLive(KEY, "days", "1", "1M"))
                .isInstanceOf(UpstoxFeedException.class);
    }

    @Test
    void malformedIntradayResponseThrowsUpstoxFeedException() {
        stubIntraday("<<not json>>");

        assertThatThrownBy(() -> chartCacheService.getIntradayLive(KEY, "minutes", "1"))
                .isInstanceOf(UpstoxFeedException.class);
    }
}
