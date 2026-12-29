package com.stoxyfinance.service.stock;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.stoxyfinance.exceptions.UpstoxFeedException;
import com.stoxyfinance.model.Company;
import com.stoxyfinance.model.Stock;
import com.stoxyfinance.model.StockFinancials;
import com.stoxyfinance.payload.MarketStatusResponse;
import com.stoxyfinance.payload.StockPayload.StockDetailResponseDTO;
import com.stoxyfinance.payload.StockPayload.StockScreenerDTO;
import com.stoxyfinance.payload.StockPayload.StockSearchDTO;
import com.stoxyfinance.payload.StockPayload.StockSearchResponseDTO;
import com.stoxyfinance.repository.StockRepository;
import com.stoxyfinance.service.MarketStatusService;
import com.stoxyfinance.websocket.UpstoxWebSocketClient;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Answers;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.modelmapper.ModelMapper;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageImpl;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Pageable;
import org.springframework.data.domain.Sort;
import org.springframework.data.jpa.domain.Specification;
import org.springframework.web.client.RestClient;

import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyList;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class StockServiceImplTest {

    private static final String SEARCH_PATH = "/v2/instruments/search?query={stockSymbol}";

    @Mock private StockRepository stockRepository;
    @Mock private MarketStatusService marketStatusService;
    @Mock private StockCacheService stockCacheService;
    @Mock(answer = Answers.RETURNS_DEEP_STUBS) private RestClient restClient;
    @Mock private UpstoxWebSocketClient upstoxWebSocketClient;

    private StockServiceImpl stockService;

    private final StockSearchDTO request = StockSearchDTO.builder()
            .stockSymbol("INFY").instrumentKey("NSE_EQ|INFY").isin("INE009A01021").build();

    @BeforeEach
    void setUp() {
        stockService = new StockServiceImpl(stockRepository, new ModelMapper(), new ObjectMapper(),
                marketStatusService, stockCacheService, restClient, upstoxWebSocketClient);
    }

    private void marketStatus(boolean open, String nextOpeningDay) {
        when(marketStatusService.isMarketOpen()).thenReturn(MarketStatusResponse.builder()
                .isOpen(open).nextOpeningDay(nextOpeningDay).build());
    }

    @Test
    void stockDetailsUseLiveCacheAndSubscribeWhenMarketIsOpen() {
        marketStatus(true, "TUESDAY");
        StockDetailResponseDTO live = StockDetailResponseDTO.builder().stockSymbol("INFY").build();
        when(stockCacheService.getStockLive(request)).thenReturn(live);

        assertThat(stockService.getStockDetails(request)).isSameAs(live);
        verify(upstoxWebSocketClient).onSubscribe(List.of("NSE_EQ|INFY"), "sub", "full");
    }

    @Test
    void stockDetailsStillServedWhenWebSocketSubscribeFails() {
        marketStatus(true, "TUESDAY");
        doThrow(new RuntimeException("down")).when(upstoxWebSocketClient).onSubscribe(anyList(), anyString(), anyString());
        StockDetailResponseDTO live = new StockDetailResponseDTO();
        when(stockCacheService.getStockLive(request)).thenReturn(live);

        assertThat(stockService.getStockDetails(request)).isSameAs(live);
    }

    @Test
    void stockDetailsUseWeekendCacheWhenNextOpeningIsMonday() {
        marketStatus(false, "MONDAY");
        StockDetailResponseDTO weekend = new StockDetailResponseDTO();
        when(stockCacheService.getStockWeekendClosed(request)).thenReturn(weekend);

        assertThat(stockService.getStockDetails(request)).isSameAs(weekend);
        verifyNoInteractions(upstoxWebSocketClient);
    }

    @Test
    void stockDetailsUseWeekdayClosedCacheOtherwise() {
        marketStatus(false, "WEDNESDAY");
        StockDetailResponseDTO weekday = new StockDetailResponseDTO();
        when(stockCacheService.getStockWeekdayClosed(request)).thenReturn(weekday);

        assertThat(stockService.getStockDetails(request)).isSameAs(weekday);
    }

    @Test
    void searchReturnsDatabaseMatchesWithoutCallingUpstox() {
        when(stockRepository.searchStocks("inf")).thenReturn(List.of(
                Stock.builder().stockSymbol("INFY").stockName("Infosys").upstoxInstrumentKey("NSE_EQ|INFY").build()));

        StockSearchResponseDTO result = stockService.searchStockByName("inf");

        assertThat(result.getContent()).extracting(StockSearchDTO::getStockSymbol).containsExactly("INFY");
        verify(restClient, never()).get();
    }

    @Test
    void searchFallsBackToUpstoxAndKeepsOnlyIndianEquities() {
        when(stockRepository.searchStocks("tata")).thenReturn(List.of());
        when(restClient.get().uri(eq(SEARCH_PATH), any(Object[].class)).retrieve().body(String.class)).thenReturn("""
                {"status":"success","data":[
                  {"isin":"INE155A01022","trading_symbol":"TATAMOTORS","short_name":"Tata Motors","name":"TATA MOTORS LTD","exchange":"NSE","instrument_key":"NSE_EQ|INE155A01022"},
                  {"isin":"US0000000001","trading_symbol":"TTM","short_name":"Tata ADR","name":"TATA ADR","exchange":"NYSE","instrument_key":"X|1"}
                ]}
                """);

        StockSearchResponseDTO result = stockService.searchStockByName("tata");

        assertThat(result.getContent()).hasSize(1);
        StockSearchDTO hit = result.getContent().get(0);
        assertThat(hit.getStockSymbol()).isEqualTo("TATAMOTORS");
        assertThat(hit.getCompanyName()).isEqualTo("TATA MOTORS LTD");
        assertThat(hit.getInstrumentKey()).isEqualTo("NSE_EQ|INE155A01022");
    }

    @Test
    void upstoxSearchFailureStatusThrowsUpstoxFeedException() {
        when(stockRepository.searchStocks("zzz")).thenReturn(List.of());
        when(restClient.get().uri(eq(SEARCH_PATH), any(Object[].class)).retrieve().body(String.class))
                .thenReturn("{\"status\":\"error\"}");

        assertThatThrownBy(() -> stockService.searchStockByName("zzz")).isInstanceOf(UpstoxFeedException.class);
    }

    @Test
    void malformedUpstoxSearchResponseThrowsUpstoxFeedException() {
        when(stockRepository.searchStocks("zzz")).thenReturn(List.of());
        when(restClient.get().uri(eq(SEARCH_PATH), any(Object[].class)).retrieve().body(String.class))
                .thenReturn("<html>");

        assertThatThrownBy(() -> stockService.searchStockByName("zzz")).isInstanceOf(UpstoxFeedException.class);
    }

    @Test
    @SuppressWarnings("unchecked")
    void screenerBuildsPageRequestWithRequestedSortAndMapsPageDetails() {
        Stock infy = Stock.builder().stockName("Infosys").stockSymbol("INFY")
                .company(Company.builder().sector("IT").build())
                .stockFinancials(StockFinancials.builder().pe(25.0).build()).build();
        Page<Stock> page = new PageImpl<>(List.of(infy), PageRequest.of(1, 10), 25);
        when(stockRepository.findAll(any(Specification.class), any(Pageable.class))).thenReturn(page);

        StockScreenerDTO result = stockService.searchScreenStocks(10.0, 30.0, "IT", " ", 1, 10, "stockName", "ASC");

        ArgumentCaptor<Pageable> pageable = ArgumentCaptor.forClass(Pageable.class);
        verify(stockRepository).findAll(any(Specification.class), pageable.capture());
        assertThat(pageable.getValue().getPageNumber()).isEqualTo(1);
        assertThat(pageable.getValue().getPageSize()).isEqualTo(10);
        assertThat(pageable.getValue().getSort().getOrderFor("stockName").getDirection()).isEqualTo(Sort.Direction.ASC);
        assertThat(result.getTotalElements()).isEqualTo(25);
        assertThat(result.getTotalPages()).isEqualTo(3);
        assertThat(result.getContent()).hasSize(1);
        assertThat(result.getContent().get(0).getStockSymbol()).isEqualTo("INFY");
        assertThat(result.getContent().get(0).getStockFinancialsDTO().getPe()).isEqualTo(25.0);
    }

    @Test
    @SuppressWarnings("unchecked")
    void screenerDefaultsToDescendingForAnyNonAscOrder() {
        when(stockRepository.findAll(any(Specification.class), any(Pageable.class))).thenReturn(Page.empty());

        stockService.searchScreenStocks(null, null, null, null, 0, 20, "pe", "whatever");

        ArgumentCaptor<Pageable> pageable = ArgumentCaptor.forClass(Pageable.class);
        verify(stockRepository).findAll(any(Specification.class), pageable.capture());
        assertThat(pageable.getValue().getSort().getOrderFor("pe").getDirection()).isEqualTo(Sort.Direction.DESC);
    }
}
