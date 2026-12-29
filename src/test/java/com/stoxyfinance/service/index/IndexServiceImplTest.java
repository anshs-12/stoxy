package com.stoxyfinance.service.index;

import com.stoxyfinance.mapper.IndexSearchMapper;
import com.stoxyfinance.model.MarketIndex;
import com.stoxyfinance.payload.IndexPayload.IndexDetailResponseDTO;
import com.stoxyfinance.payload.IndexPayload.IndexSearchDTO;
import com.stoxyfinance.payload.IndexPayload.IndexSearchResponseDTO;
import com.stoxyfinance.payload.MarketStatusResponse;
import com.stoxyfinance.repository.IndexRepository;
import com.stoxyfinance.service.MarketStatusService;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class IndexServiceImplTest {

    private static final String NIFTY = "NSE_INDEX|Nifty 50";

    @Mock private IndexRepository indexRepository;
    @Mock private MarketStatusService marketStatusService;
    @Mock private IndexCacheService indexCacheService;
    @Mock private IndexSearchMapper indexSearchMapper;

    @InjectMocks
    private IndexServiceImpl indexService;

    private void marketStatus(boolean open, String nextOpeningDay) {
        when(marketStatusService.isMarketOpen()).thenReturn(MarketStatusResponse.builder()
                .isOpen(open).nextOpeningDay(nextOpeningDay).build());
    }

    @Test
    void indexDetailsComeFromLiveCacheWhenMarketIsOpen() {
        marketStatus(true, "FRIDAY");
        IndexDetailResponseDTO dto = IndexDetailResponseDTO.builder().indexSymbol("NIFTY").build();
        when(indexCacheService.getIndexLive(NIFTY)).thenReturn(dto);

        assertThat(indexService.getIndexByInstrumentKey(NIFTY)).isSameAs(dto);
    }

    @Test
    void indexDetailsComeFromWeekendCacheWhenNextOpeningIsMonday() {
        marketStatus(false, "MONDAY");
        IndexDetailResponseDTO dto = new IndexDetailResponseDTO();
        when(indexCacheService.getIndicesWeekendClosed(NIFTY)).thenReturn(dto);

        assertThat(indexService.getIndexByInstrumentKey(NIFTY)).isSameAs(dto);
    }

    @Test
    void indexDetailsComeFromWeekdayCacheWhenClosedMidWeek() {
        marketStatus(false, "THURSDAY");
        IndexDetailResponseDTO dto = new IndexDetailResponseDTO();
        when(indexCacheService.getIndicesWeekdayClosed(NIFTY)).thenReturn(dto);

        assertThat(indexService.getIndexByInstrumentKey(NIFTY)).isSameAs(dto);
    }

    @Test
    void searchWithNoMatchesReturnsEmptyListWithoutMapping() {
        when(indexRepository.searchIndices("xyz")).thenReturn(List.of());

        IndexSearchResponseDTO result = indexService.searchIndices("xyz");

        assertThat(result.getIndexSearchDTOList()).isEmpty();
        verifyNoInteractions(indexSearchMapper);
    }

    @Test
    void searchMapsMatchingIndices() {
        List<MarketIndex> indices = List.of(MarketIndex.builder().indexSymbol("NIFTY").build());
        when(indexRepository.searchIndices("nif")).thenReturn(indices);
        List<IndexSearchDTO> mapped = List.of(IndexSearchDTO.builder().indexSymbol("NIFTY").build());
        when(indexSearchMapper.toIndexSearchDTO(indices)).thenReturn(mapped);

        assertThat(indexService.searchIndices("nif").getIndexSearchDTOList()).isSameAs(mapped);
    }

    @Test
    void marqueeReturnsInstrumentKeysInPriorityOrder() {
        when(indexRepository.findTop15ByOrderByIndexPriorityAsc()).thenReturn(List.of(
                MarketIndex.builder().upstoxInstrumentKey(NIFTY).build(),
                MarketIndex.builder().upstoxInstrumentKey("NSE_INDEX|Nifty Bank").build()));

        assertThat(indexService.getMarqueeIndices()).containsExactly(NIFTY, "NSE_INDEX|Nifty Bank");
    }
}
