package com.stoxyfinance.mapper;

import com.stoxyfinance.model.Stock;
import com.stoxyfinance.model.Watchlist;
import com.stoxyfinance.model.WatchlistStock;
import com.stoxyfinance.payload.WatchlistPayload.WatchlistResponseDTO;
import com.stoxyfinance.payload.WatchlistPayload.WatchlistStockResponseDTO;
import com.stoxyfinance.payload.WatchlistPayload.WatchlistSummaryDTO;
import org.junit.jupiter.api.Test;
import org.mapstruct.factory.Mappers;
import org.springframework.test.util.ReflectionTestUtils;

import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;

class WatchlistMapperTest {

    private final WatchlistStockMapper stockMapper = Mappers.getMapper(WatchlistStockMapper.class);
    private final WatchlistSummaryMapper summaryMapper = Mappers.getMapper(WatchlistSummaryMapper.class);
    private final WatchlistResponseMapper responseMapper = Mappers.getMapper(WatchlistResponseMapper.class);

    private final LocalDateTime created = LocalDateTime.of(2026, 3, 1, 9, 15);
    private final Stock tcs = Stock.builder().stockName("Tata Consultancy Services").stockSymbol("TCS").upstoxInstrumentKey("NSE_EQ|TCS").build();

    private Watchlist watchlist() {
        Watchlist w = Watchlist.builder().id(42L).name("Tech").createdAt(created).build();
        w.setWatchlistStockList(List.of(WatchlistStock.builder().watchList(w).stock(tcs)
                .priceAddedAt(new BigDecimal("3500.50")).addedAt(created).build()));
        return w;
    }

    @Test
    void watchlistStockMapperFlattensTheNestedStock() {
        WatchlistStockResponseDTO dto = stockMapper.toWatchlistStockResponseDTO(watchlist().getWatchlistStockList().get(0));

        assertThat(dto).isEqualTo(new WatchlistStockResponseDTO("Tata Consultancy Services", "TCS", "NSE_EQ|TCS", new BigDecimal("3500.50"), created));
    }

    @Test
    void watchlistStockMapperToleratesAMissingStock() {
        WatchlistStockResponseDTO dto = stockMapper.toWatchlistStockResponseDTO(WatchlistStock.builder().priceAddedAt(BigDecimal.ONE).build());

        assertThat(dto.getStockSymbol()).isNull();
        assertThat(dto.getPriceAddedAt()).isEqualTo(BigDecimal.ONE);
    }

    @Test
    void summaryMapperRenamesIdAndNameForEveryWatchlist() {
        List<WatchlistSummaryDTO> dtos = summaryMapper.toSummaryDTOList(List.of(watchlist()));

        assertThat(dtos).containsExactly(new WatchlistSummaryDTO(42L, "Tech", created));
    }

    @Test
    void responseMapperUsesTheStockMapperForNestedStocks() {
        ReflectionTestUtils.setField(responseMapper, "watchlistStockMapper", stockMapper);

        WatchlistResponseDTO dto = responseMapper.toResponseDTO(watchlist());

        assertThat(dto.getWatchlistName()).isEqualTo("Tech");
        assertThat(dto.getCreatedAt()).isEqualTo(created);
        assertThat(dto.getWatchlistStocks()).extracting(WatchlistStockResponseDTO::getInstrumentKey).containsExactly("NSE_EQ|TCS");
    }

    @Test
    void responseMapperKeepsNullStockListAsNull() {
        ReflectionTestUtils.setField(responseMapper, "watchlistStockMapper", stockMapper);

        assertThat(responseMapper.toResponseDTO(Watchlist.builder().name("Empty").build()).getWatchlistStocks()).isNull();
    }
}
