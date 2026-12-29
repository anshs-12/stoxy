package com.stoxyfinance.service.stock;

import com.stoxyfinance.model.Company;
import com.stoxyfinance.model.Stock;
import com.stoxyfinance.model.StockFinancials;
import com.stoxyfinance.payload.StockPayload.StockDetailResponseDTO;
import com.stoxyfinance.payload.StockPayload.StockSearchDTO;
import com.stoxyfinance.repository.StockRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.modelmapper.ModelMapper;

import java.util.Optional;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class StockCacheServiceTest {

    @Mock private StockRepository stockRepository;
    @Mock private StockDBService stockDBService;

    private StockCacheService stockCacheService;

    private final StockSearchDTO request = StockSearchDTO.builder()
            .stockSymbol("INFY").instrumentKey("NSE_EQ|INFY").isin("INE009A01021").build();

    @BeforeEach
    void setUp() {
        stockCacheService = new StockCacheService(stockRepository, new ModelMapper(), stockDBService);
    }

    @Test
    void assemblesDetailsFromStoredStockWithCompanyAndFinancials() {
        Stock stored = Stock.builder().stockName("Infosys").stockSymbol("INFY").exchange("NSE")
                .isin("INE009A01021").upstoxInstrumentKey("NSE_EQ|INFY")
                .company(Company.builder().companyName("Infosys Ltd").sector("IT").build())
                .stockFinancials(StockFinancials.builder().pe(24.5).sectorPe(30.0).roe(31.0).build())
                .build();
        when(stockRepository.findByUpstoxInstrumentKey("NSE_EQ|INFY")).thenReturn(Optional.of(stored));

        StockDetailResponseDTO dto = stockCacheService.getStockLive(request);

        assertThat(dto.getStockSymbol()).isEqualTo("INFY");
        assertThat(dto.getInstrumentKey()).isEqualTo("NSE_EQ|INFY");
        assertThat(dto.getCompanyResponseDTO().getSector()).isEqualTo("IT");
        assertThat(dto.getStockFinancialsDTO().getPe()).isEqualTo(24.5);
        assertThat(dto.getStockFinancialsDTO().getSectorPe()).isEqualTo(30.0);
        assertThat(dto.getStockFinancialsDTO().getRoe()).isEqualTo(31.0);
        verify(stockDBService, never()).saveAllStockExchanges(any());
    }

    @Test
    void savesStockViaDbServiceWhenNotStoredAndToleratesMissingCompanyAndFinancials() {
        when(stockRepository.findByUpstoxInstrumentKey("NSE_EQ|INFY")).thenReturn(Optional.empty());
        when(stockDBService.saveAllStockExchanges(request)).thenReturn(
                Stock.builder().stockSymbol("INFY").upstoxInstrumentKey("NSE_EQ|INFY").build());

        StockDetailResponseDTO dto = stockCacheService.getStockWeekdayClosed(request);

        assertThat(dto.getStockSymbol()).isEqualTo("INFY");
        assertThat(dto.getCompanyResponseDTO()).isNull();
        assertThat(dto.getStockFinancialsDTO()).isNull();
    }
}
