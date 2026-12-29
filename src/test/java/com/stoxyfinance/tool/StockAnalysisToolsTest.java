package com.stoxyfinance.tool;

import com.stoxyfinance.payload.StockPayload.StockDetailResponseDTO;
import com.stoxyfinance.payload.StockPayload.StockSearchDTO;
import com.stoxyfinance.payload.WebsocketPayload.FullFeedDataDTO;
import com.stoxyfinance.service.ai.NewsAnalysisService;
import com.stoxyfinance.service.stock.StockService;
import com.stoxyfinance.service.ticker.TickerService;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class StockAnalysisToolsTest {

    private static final String KEY = "NSE_EQ|INFY";

    @Mock private StockService stockService;
    @Mock private TickerService tickerService;
    @Mock private NewsAnalysisService newsAnalysisService;

    @InjectMocks
    private StockAnalysisTools tools;

    @Test
    void stockDetailsAreLookedUpByInstrumentKey() {
        StockDetailResponseDTO dto = new StockDetailResponseDTO();
        when(stockService.getStockDetails(any(StockSearchDTO.class))).thenReturn(dto);

        assertThat(tools.getStockDetails(KEY)).isSameAs(dto);
        ArgumentCaptor<StockSearchDTO> captor = ArgumentCaptor.forClass(StockSearchDTO.class);
        verify(stockService).getStockDetails(captor.capture());
        assertThat(captor.getValue().getInstrumentKey()).isEqualTo(KEY);
    }

    @Test
    void tickerInfoReturnsFullFeedForRequestedKey() {
        FullFeedDataDTO feed = FullFeedDataDTO.builder().instrumentKey(KEY).build();
        when(tickerService.getLiveFullFeedData(List.of(KEY))).thenReturn(Map.of(KEY, feed));

        assertThat(tools.getTickerInfo(KEY)).isSameAs(feed);
    }

    @Test
    void stockNewsDelegatesToNewsService() {
        when(newsAnalysisService.getStockNews("Infosys")).thenReturn("news");

        assertThat(tools.getStockNews("Infosys")).isEqualTo("news");
    }
}
