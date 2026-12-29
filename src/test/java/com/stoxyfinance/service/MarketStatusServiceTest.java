package com.stoxyfinance.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.stoxyfinance.payload.MarketHolidayResponse;
import com.stoxyfinance.payload.MarketStatusResponse;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Answers;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.web.client.RestClient;

import java.time.DayOfWeek;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.ZoneId;
import java.time.ZonedDateTime;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assumptions.assumeThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class MarketStatusServiceTest {

    private static final String HOLIDAYS = "/v2/market/holidays/";
    private static final String TIMINGS = "/v2/market/timings/{date}";
    private static final ZoneId IST = ZoneId.of("Asia/Kolkata");

    @Mock(answer = Answers.RETURNS_DEEP_STUBS)
    private RestClient restClient;

    private MarketStatusService marketStatusService;

    @BeforeEach
    void setUp() {
        marketStatusService = new MarketStatusService(new ObjectMapper(), restClient);
    }

    private void stubHolidays(String json) {
        when(restClient.get().uri(eq(HOLIDAYS)).retrieve().body(String.class)).thenReturn(json);
    }

    private void stubNseTimings(long start, long end) {
        when(restClient.get().uri(eq(TIMINGS), any(Object[].class)).retrieve().body(String.class)).thenReturn("""
                {"status":"success","data":[
                  {"exchange":"BSE","start_time":0,"end_time":0},
                  {"exchange":"NSE","start_time":%d,"end_time":%d}
                ]}
                """.formatted(start, end));
    }

    private static boolean isWeekend(DayOfWeek d) {
        return d == DayOfWeek.SATURDAY || d == DayOfWeek.SUNDAY;
    }

    @Test
    void holidaysKeepOnlyNseTradingHolidaysSortedByDateWithNameFallbacks() {
        stubHolidays("""
                {"data":[
                  {"date":"2026-10-02","description":"Gandhi Jayanti","holiday_type":"TRADING_HOLIDAY","closed_exchanges":["NSE","BSE"]},
                  {"date":"2026-01-26","description":"","holiday_name":"Republic Day","holiday_type":"TRADING_HOLIDAY","closed_exchanges":["NSE"]},
                  {"date":"2026-03-03","description":"Holi","holiday_type":"SETTLEMENT_HOLIDAY","closed_exchanges":["NSE"]},
                  {"date":"2026-04-14","description":"MCX only","holiday_type":"TRADING_HOLIDAY","closed_exchanges":["MCX"]},
                  {"date":"2026-11-08","holiday_type":"TRADING_HOLIDAY","closed_exchanges":["NSE"]}
                ]}
                """);

        List<MarketHolidayResponse> holidays = marketStatusService.getHolidays();

        assertThat(holidays).extracting(MarketHolidayResponse::getDate)
                .containsExactly("2026-01-26", "2026-10-02", "2026-11-08");
        assertThat(holidays).extracting(MarketHolidayResponse::getHolidayName)
                .containsExactly("Republic Day", "Gandhi Jayanti", "2026-11-08");
    }

    @Test
    void holidaysAreCachedAfterFirstSuccessfulLoad() {
        stubHolidays("""
                {"data":[{"date":"2026-01-26","description":"Republic Day","holiday_type":"TRADING_HOLIDAY","closed_exchanges":["NSE"]}]}
                """);

        marketStatusService.getHolidays();
        marketStatusService.getHolidays();

        verify(restClient.get(), times(1)).uri(HOLIDAYS);
    }

    @Test
    void malformedHolidayResponseYieldsEmptyListInsteadOfFailing() {
        stubHolidays("not json");

        assertThat(marketStatusService.getHolidays()).isEmpty();
    }

    @Test
    void marketIsClosedAndNextOpeningSkipsTodayWhenTodayIsAnNseHoliday() {
        LocalDate today = ZonedDateTime.now(IST).toLocalDate();
        stubHolidays("""
                {"data":[{"date":"%s","description":"Test Holiday","holiday_type":"TRADING_HOLIDAY","closed_exchanges":["NSE"]}]}
                """.formatted(today));
        marketStatusService.getHolidays();

        MarketStatusResponse status = marketStatusService.isMarketOpen();

        assertThat(status.getIsOpen()).isFalse();
        assertThat(status.getNextOpeningDate()).isNotEqualTo(today.toString());
        assertThat(status.getLastClosingDate()).isNotEqualTo(today.toString());
        verify(restClient.get(), never()).uri(eq(TIMINGS), any(Object[].class));
    }

    @Test
    void nextOpeningAndLastClosingNeverFallOnWeekends() {
        LocalDate today = ZonedDateTime.now(IST).toLocalDate();
        stubHolidays("""
                {"data":[{"date":"%s","description":"Test Holiday","holiday_type":"TRADING_HOLIDAY","closed_exchanges":["NSE"]}]}
                """.formatted(today));
        marketStatusService.getHolidays();

        MarketStatusResponse status = marketStatusService.isMarketOpen();

        assertThat(isWeekend(LocalDate.parse(status.getNextOpeningDate()).getDayOfWeek())).isFalse();
        assertThat(isWeekend(LocalDate.parse(status.getLastClosingDate()).getDayOfWeek())).isFalse();
        assertThat(status.getNextOpeningDay()).isEqualTo(LocalDate.parse(status.getNextOpeningDate()).getDayOfWeek().toString());
        assertThat(status.getNextOpeningTime()).isEqualTo(LocalTime.of(9, 15));
        assertThat(status.getLastClosingTime()).isEqualTo(LocalTime.of(15, 30));
    }

    @Test
    void marketIsOpenOnTradingDayWhenNowIsInsideNseSessionWindow() {
        assumeThat(isWeekend(ZonedDateTime.now(IST).getDayOfWeek())).isFalse();
        long now = System.currentTimeMillis();
        stubNseTimings(now - 3_600_000, now + 3_600_000);

        assertThat(marketStatusService.isMarketOpen().getIsOpen()).isTrue();
    }

    @Test
    void marketIsClosedOnTradingDayWhenNowIsOutsideNseSessionWindow() {
        assumeThat(isWeekend(ZonedDateTime.now(IST).getDayOfWeek())).isFalse();
        long now = System.currentTimeMillis();
        stubNseTimings(now - 7_200_000, now - 3_600_000);

        assertThat(marketStatusService.isMarketOpen().getIsOpen()).isFalse();
    }

    @Test
    void marketTimingsAreCachedBetweenCalls() {
        assumeThat(isWeekend(ZonedDateTime.now(IST).getDayOfWeek())).isFalse();
        long now = System.currentTimeMillis();
        stubNseTimings(now - 3_600_000, now + 3_600_000);

        marketStatusService.isMarketOpen();
        marketStatusService.isMarketOpen();

        verify(restClient.get(), times(1)).uri(eq(TIMINGS), any(Object[].class));
    }
}
