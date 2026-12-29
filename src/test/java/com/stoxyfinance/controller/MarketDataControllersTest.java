package com.stoxyfinance.controller;

import com.stoxyfinance.exceptions.IndexNotFoundException;
import com.stoxyfinance.exceptions.UpstoxFeedException;
import com.stoxyfinance.payload.ChartsPayload.CandleDataDTO;
import com.stoxyfinance.payload.HealthResponseDTO;
import com.stoxyfinance.payload.IndexPayload.IndexDetailResponseDTO;
import com.stoxyfinance.payload.IndexPayload.IndexSearchDTO;
import com.stoxyfinance.payload.IndexPayload.IndexSearchResponseDTO;
import com.stoxyfinance.payload.MarketHolidayResponse;
import com.stoxyfinance.payload.MarketStatusResponse;
import com.stoxyfinance.payload.WebsocketPayload.LtpcDataDTO;
import com.stoxyfinance.service.HealthService;
import com.stoxyfinance.service.MarketStatusService;
import com.stoxyfinance.service.chart.ChartService;
import com.stoxyfinance.service.index.IndexAnalysisService;
import com.stoxyfinance.service.index.IndexService;
import com.stoxyfinance.service.stock.StockAnalysisService;
import com.stoxyfinance.service.ticker.TickerService;
import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;

import java.math.BigDecimal;
import java.util.List;
import java.util.Map;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

/** Thin read-only controllers: charts, index, ticker, market status, health, analysis. */
class MarketDataControllersTest {

    @Nested
    class Charts {
        private final ChartService chartService = mock(ChartService.class);

        @Test
        void history_defaults_unitDays_interval1_range1M() throws Exception {
            when(chartService.getHistoricalData(any(), any(), any(), any())).thenReturn(List.of());

            MvcTestSupport.mvc(new ChartController(chartService))
                    .perform(get("/charts/NSE_EQ|INE009A01021/history"))
                    .andExpect(status().isOk())
                    .andExpect(content().json("[]"));
            verify(chartService).getHistoricalData("NSE_EQ|INE009A01021", "days", "1", "1M");
        }

        @Test
        void intraday_forwardsParams_andSerialisesCandles() throws Exception {
            when(chartService.getIntradayData("KEY", "minutes", "5")).thenReturn(List.of(
                    CandleDataDTO.builder().date("2026-12-28T09:15").open(new BigDecimal("10.5")).volume(100L).build()));

            MvcTestSupport.mvc(new ChartController(chartService))
                    .perform(get("/charts/KEY/intraday").param("interval", "5"))
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$[0].open").value(10.5))
                    .andExpect(jsonPath("$[0].volume").value(100));
        }

        @Test
        void upstoxFailure_mapsTo503() throws Exception {
            when(chartService.getIntradayData(any(), any(), any())).thenThrow(new UpstoxFeedException("feed down"));

            MvcTestSupport.mvc(new ChartController(chartService))
                    .perform(get("/charts/KEY/intraday"))
                    .andExpect(status().isServiceUnavailable())
                    .andExpect(jsonPath("$.error").value("UPSTOX_FEED_ERROR"));
        }
    }

    @Nested
    class Index {
        private final IndexService indexService = mock(IndexService.class);

        @Test
        void byInstrumentKey_unknown_returns404IndexNotFound() throws Exception {
            when(indexService.getIndexByInstrumentKey("BAD")).thenThrow(new IndexNotFoundException("no index BAD"));

            MvcTestSupport.mvc(new IndexController(indexService))
                    .perform(get("/index/search/BAD"))
                    .andExpect(status().isNotFound())
                    .andExpect(jsonPath("$.error").value("INDEX_NOT_FOUND"));
        }

        @Test
        void byInstrumentKey_found_returns200() throws Exception {
            when(indexService.getIndexByInstrumentKey("NSE_INDEX|Nifty 50")).thenReturn(new IndexDetailResponseDTO());

            MvcTestSupport.mvc(new IndexController(indexService))
                    .perform(get("/index/search/{key}", "NSE_INDEX|Nifty 50"))
                    .andExpect(status().isOk());
            verify(indexService).getIndexByInstrumentKey("NSE_INDEX|Nifty 50");
        }

        @Test
        void search_returnsList() throws Exception {
            when(indexService.searchIndices("nifty")).thenReturn(new IndexSearchResponseDTO(
                    List.of(IndexSearchDTO.builder().indexName("Nifty 50").build())));

            MvcTestSupport.mvc(new IndexController(indexService))
                    .perform(get("/index/search").param("query", "nifty"))
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$.indexSearchDTOList[0].indexName").value("Nifty 50"));
        }
    }

    @Nested
    class Ticker {
        private final TickerService tickerService = mock(TickerService.class);

        @Test
        void ltpc_bindsCommaSeparatedKeys_andUsesShortJsonNames() throws Exception {
            when(tickerService.getLiveLtpcData(List.of("A", "B"))).thenReturn(Map.of(
                    "A", LtpcDataDTO.builder().instrumentKey("A").lastTradedPrice(new BigDecimal("101.5")).build()));

            MvcTestSupport.mvc(new TickerController(tickerService))
                    .perform(get("/ticker/live/ltpc").param("instrumentKeyList", "A,B"))
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$.A.ltp").value(101.5))
                    .andExpect(jsonPath("$.A.lastTradedPrice").doesNotExist());
            verify(tickerService).getLiveLtpcData(List.of("A", "B"));
        }

        @Test
        void fullFeed_returnsMap() throws Exception {
            when(tickerService.getLiveFullFeedData(List.of("A"))).thenReturn(Map.of());

            MvcTestSupport.mvc(new TickerController(tickerService))
                    .perform(get("/ticker/live/fullFeed").param("instrumentKeyList", "A"))
                    .andExpect(status().isOk())
                    .andExpect(content().json("{}"));
        }
    }

    @Nested
    class Market {
        private final MarketStatusService marketStatusService = mock(MarketStatusService.class);

        @Test
        void status_returnsIsOpen() throws Exception {
            when(marketStatusService.isMarketOpen()).thenReturn(MarketStatusResponse.builder().isOpen(true).build());

            MvcTestSupport.mvc(new MarketStatusController(marketStatusService))
                    .perform(get("/market/status"))
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$.isOpen").value(true));
        }

        @Test
        void holidays_returnsList() throws Exception {
            when(marketStatusService.getHolidays()).thenReturn(List.of(new MarketHolidayResponse("2026-01-26", "Republic Day")));

            MvcTestSupport.mvc(new MarketStatusController(marketStatusService))
                    .perform(get("/market/holidays"))
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$[0].holidayName").value("Republic Day"));
        }
    }

    @Nested
    class Health {
        @Test
        void health_returnsServiceStatus() throws Exception {
            HealthService healthService = mock(HealthService.class);
            when(healthService.getHealth()).thenReturn(HealthResponseDTO.builder().status("UP").redis("UP").build());

            MvcTestSupport.mvc(new HealthController(healthService))
                    .perform(get("/health"))
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$.status").value("UP"))
                    .andExpect(jsonPath("$.redis").value("UP"));
        }
    }

    @Nested
    class Analysis {
        private final StockAnalysisService stockAnalysisService = mock(StockAnalysisService.class);
        private final IndexAnalysisService indexAnalysisService = mock(IndexAnalysisService.class);

        @Test
        void stockAnalysis_returnsLlmTextVerbatim() throws Exception {
            when(stockAnalysisService.getStockAnalysis(any())).thenReturn("INFY looks fairly valued.");

            MvcTestSupport.mvc(new AnalysisController(stockAnalysisService, indexAnalysisService))
                    .perform(post("/analyze/stock").contentType(MediaType.APPLICATION_JSON)
                            .content("{\"stockSymbol\":\"INFY\"}"))
                    .andExpect(status().isOk())
                    .andExpect(content().string("INFY looks fairly valued."));
        }

        @Test
        void indexAnalysis_llmFailure_mapsTo500WithErrorBody() throws Exception {
            when(indexAnalysisService.getIndexAnalysis(any())).thenThrow(new RuntimeException("LLM timeout"));

            MvcTestSupport.mvc(new AnalysisController(stockAnalysisService, indexAnalysisService))
                    .perform(post("/analyze/index").contentType(MediaType.APPLICATION_JSON)
                            .content("{\"indexName\":\"Nifty 50\"}"))
                    .andExpect(status().isInternalServerError())
                    .andExpect(jsonPath("$.error").value("INTERNAL_SERVER_ERROR"))
                    .andExpect(jsonPath("$.message").value("LLM timeout"));
        }
    }
}
