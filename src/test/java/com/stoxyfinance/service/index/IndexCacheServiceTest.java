package com.stoxyfinance.service.index;

import com.stoxyfinance.exceptions.ResourceNotFoundException;
import com.stoxyfinance.mapper.IndexMetadataMapper;
import com.stoxyfinance.model.MarketIndex;
import com.stoxyfinance.payload.IndexPayload.IndexDetailResponseDTO;
import com.stoxyfinance.payload.IndexPayload.IndexMetadataDTO;
import com.stoxyfinance.repository.IndexRepository;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.util.Optional;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class IndexCacheServiceTest {

    @Mock private IndexRepository indexRepository;
    @Mock private IndexMetadataMapper indexMetadataMapper;

    @InjectMocks
    private IndexCacheService indexCacheService;

    @Test
    void buildsIndexDetailsFromStoredIndexAndMetadata() {
        MarketIndex nifty = MarketIndex.builder().indexName("Nifty 50").indexSymbol("NIFTY")
                .upstoxInstrumentKey("NSE_INDEX|Nifty 50").build();
        when(indexRepository.findByUpstoxInstrumentKey("NSE_INDEX|Nifty 50")).thenReturn(Optional.of(nifty));
        IndexMetadataDTO metadata = new IndexMetadataDTO();
        when(indexMetadataMapper.toIndexMetadataDTO(nifty)).thenReturn(metadata);

        IndexDetailResponseDTO dto = indexCacheService.getIndexLive("NSE_INDEX|Nifty 50");

        assertThat(dto.getIndexName()).isEqualTo("Nifty 50");
        assertThat(dto.getIndexSymbol()).isEqualTo("NIFTY");
        assertThat(dto.getInstrumentKey()).isEqualTo("NSE_INDEX|Nifty 50");
        assertThat(dto.getIndexMetadataDTO()).isSameAs(metadata);
    }

    @Test
    void unknownIndexThrowsResourceNotFound() {
        when(indexRepository.findByUpstoxInstrumentKey("NSE_INDEX|Nope")).thenReturn(Optional.empty());

        assertThatThrownBy(() -> indexCacheService.getIndicesWeekendClosed("NSE_INDEX|Nope"))
                .isInstanceOf(ResourceNotFoundException.class);
    }
}
