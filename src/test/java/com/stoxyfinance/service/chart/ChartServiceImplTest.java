package com.stoxyfinance.service.chart;

import com.stoxyfinance.payload.ChartsPayload.CandleDataDTO;
import com.stoxyfinance.payload.MarketStatusResponse;
import com.stoxyfinance.service.MarketStatusService;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.verifyNoMoreInteractions;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class ChartServiceImplTest {

    private static final String KEY = "NSE_EQ|INFY";

    @Mock private MarketStatusService marketStatusService;
    @Mock private ChartCacheService chartCacheService;

    @InjectMocks
    private ChartServiceImpl chartService;

    private final List<CandleDataDTO> candles = List.of(CandleDataDTO.builder().date("2026-01-01").build());

    private void marketStatus(boolean open, String nextOpeningDay) {
        when(marketStatusService.isMarketOpen()).thenReturn(MarketStatusResponse.builder()
                .isOpen(open).nextOpeningDay(nextOpeningDay).build());
    }

    @Test
    void historyUsesLiveCacheWithSameArgumentsWhenMarketIsOpen() {
        marketStatus(true, "TUESDAY");
        when(chartCacheService.getHistoryLive(KEY, "days", "1", "1Y")).thenReturn(candles);

        assertThat(chartService.getHistoricalData(KEY, "days", "1", "1Y")).isSameAs(candles);
        verifyNoMoreInteractions(chartCacheService);
    }

    @Test
    void historyUsesWeekendCacheWhenNextOpeningIsMonday() {
        marketStatus(false, "MONDAY");
        when(chartCacheService.getHistoryWeekendClosed(KEY, "weeks", "1", "5Y")).thenReturn(candles);

        assertThat(chartService.getHistoricalData(KEY, "weeks", "1", "5Y")).isSameAs(candles);
    }

    @Test
    void historyUsesWeekdayClosedCacheOtherwise() {
        marketStatus(false, "WEDNESDAY");
        when(chartCacheService.getHistoryWeekDayClosed(KEY, "days", "1", "1M")).thenReturn(candles);

        assertThat(chartService.getHistoricalData(KEY, "days", "1", "1M")).isSameAs(candles);
    }

    @Test
    void intradayUsesLiveCacheWhenMarketIsOpen() {
        marketStatus(true, "TUESDAY");
        when(chartCacheService.getIntradayLive(KEY, "minutes", "5")).thenReturn(candles);

        assertThat(chartService.getIntradayData(KEY, "minutes", "5")).isSameAs(candles);
    }

    @Test
    void intradayUsesWeekendCacheWhenNextOpeningIsMonday() {
        marketStatus(false, "MONDAY");
        when(chartCacheService.getIntradayWeekendClosed(KEY, "minutes", "1")).thenReturn(candles);

        assertThat(chartService.getIntradayData(KEY, "minutes", "1")).isSameAs(candles);
    }

    @Test
    void intradayUsesWeekdayClosedCacheOtherwise() {
        marketStatus(false, "FRIDAY");
        when(chartCacheService.getIntradayWeekDayClosed(KEY, "minutes", "1")).thenReturn(candles);

        assertThat(chartService.getIntradayData(KEY, "minutes", "1")).isSameAs(candles);
    }
}
