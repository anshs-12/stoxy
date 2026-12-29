package com.stoxyfinance.tool;

import com.stoxyfinance.payload.IndexPayload.IndexDetailResponseDTO;
import com.stoxyfinance.payload.WebsocketPayload.FullFeedDataDTO;
import com.stoxyfinance.service.ai.NewsAnalysisService;
import com.stoxyfinance.service.index.IndexService;
import com.stoxyfinance.service.ticker.TickerService;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class IndexAnalysisToolTest {

    private static final String KEY = "NSE_INDEX|Nifty 50";

    @Mock private IndexService indexService;
    @Mock private TickerService tickerService;
    @Mock private NewsAnalysisService newsAnalysisService;

    @InjectMocks
    private IndexAnalysisTool tool;

    @Test
    void indexDetailsDelegateToIndexService() {
        IndexDetailResponseDTO dto = new IndexDetailResponseDTO();
        when(indexService.getIndexByInstrumentKey(KEY)).thenReturn(dto);

        assertThat(tool.getMarketIndexDetails(KEY)).isSameAs(dto);
    }

    @Test
    void tickerInfoReturnsNullWhenFeedHasNoEntryForKey() {
        when(tickerService.getLiveFullFeedData(List.of(KEY))).thenReturn(Map.of("OTHER", new FullFeedDataDTO()));

        assertThat(tool.getTickerInfo(KEY)).isNull();
    }

    @Test
    void indexNewsDelegatesToNewsService() {
        when(newsAnalysisService.getMarketIndexNews("NIFTY")).thenReturn("news");

        assertThat(tool.getMarketIndexNews("NIFTY")).isEqualTo("news");
    }
}
