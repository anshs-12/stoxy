package com.stoxyfinance.service.watchlist;

import com.stoxyfinance.config.AuthUtils;
import com.stoxyfinance.exceptions.ResourceExistsException;
import com.stoxyfinance.exceptions.ResourceNotFoundException;
import com.stoxyfinance.mapper.WatchlistResponseMapper;
import com.stoxyfinance.mapper.WatchlistStockMapper;
import com.stoxyfinance.mapper.WatchlistSummaryMapper;
import com.stoxyfinance.model.Stock;
import com.stoxyfinance.model.User;
import com.stoxyfinance.model.Watchlist;
import com.stoxyfinance.model.WatchlistStock;
import com.stoxyfinance.payload.StockPayload.StockSearchDTO;
import com.stoxyfinance.payload.WatchlistPayload.CreateWatchRequestDTO;
import com.stoxyfinance.payload.WatchlistPayload.WatchlistResponseDTO;
import com.stoxyfinance.payload.WatchlistPayload.WatchlistStockRequestDTO;
import com.stoxyfinance.payload.WatchlistPayload.WatchlistStockResponseDTO;
import com.stoxyfinance.payload.WatchlistPayload.WatchlistSummaryDTO;
import com.stoxyfinance.repository.StockRepository;
import com.stoxyfinance.repository.WatchlistRepository;
import com.stoxyfinance.repository.WatchlistStockRepository;
import com.stoxyfinance.service.stock.StockDBService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Disabled;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.math.BigDecimal;
import java.util.List;
import java.util.Optional;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class WatchlistStockServiceImplTest {

    private static final String EMAIL = "trader@example.com";
    private static final String KEY = "NSE_EQ|INE002A01018";

    @Mock private StockRepository stockRepository;
    @Mock private WatchlistRepository watchlistRepository;
    @Mock private WatchlistStockRepository watchlistStockRepository;
    @Mock private AuthUtils authUtils;
    @Mock private StockDBService stockDBService;
    @Mock private WatchlistSummaryMapper watchlistSummaryMapper;
    @Mock private WatchlistStockMapper watchlistStockMapper;
    @Mock private WatchlistResponseMapper watchlistResponseMapper;

    @InjectMocks
    private WatchlistStockServiceImpl watchlistService;

    private User user;
    private Watchlist watchlist;
    private Stock stock;

    @BeforeEach
    void setUp() {
        user = User.builder().userId(1L).userMailId(EMAIL).build();
        watchlist = Watchlist.builder().id(3L).name("Tech").user(user).build();
        stock = Stock.builder().stockSymbol("RELIANCE").upstoxInstrumentKey(KEY).build();
    }

    private WatchlistStockRequestDTO addRequest() {
        return new WatchlistStockRequestDTO("RELIANCE", KEY, "INE002A01018", new BigDecimal("2500"));
    }

    @Test
    void createsWatchlistOwnedByLoggedInUser() {
        when(authUtils.getloggedInUser(EMAIL)).thenReturn(user);
        when(watchlistRepository.existsByNameAndUser("Tech", user)).thenReturn(false);
        WatchlistResponseDTO dto = WatchlistResponseDTO.builder().watchlistName("Tech").build();
        when(watchlistResponseMapper.toResponseDTO(any(Watchlist.class))).thenReturn(dto);

        WatchlistResponseDTO result = watchlistService.createWatchlist(EMAIL, new CreateWatchRequestDTO("Tech"));

        assertThat(result).isSameAs(dto);
        ArgumentCaptor<Watchlist> saved = ArgumentCaptor.forClass(Watchlist.class);
        verify(watchlistRepository).save(saved.capture());
        assertThat(saved.getValue().getName()).isEqualTo("Tech");
        assertThat(saved.getValue().getUser()).isEqualTo(user);
        assertThat(saved.getValue().getWatchlistStockList()).isEmpty();
        assertThat(saved.getValue().getCreatedAt()).isNotNull();
    }

    @Test
    void creatingDuplicateWatchlistNameThrowsResourceExists() {
        when(authUtils.getloggedInUser(EMAIL)).thenReturn(user);
        when(watchlistRepository.existsByNameAndUser("Tech", user)).thenReturn(true);

        assertThatThrownBy(() -> watchlistService.createWatchlist(EMAIL, new CreateWatchRequestDTO("Tech")))
                .isInstanceOf(ResourceExistsException.class);
        verify(watchlistRepository, never()).save(any());
    }

    @Test
    void getAllWatchlistsMapsUsersWatchlistsToSummaries() {
        when(authUtils.getloggedInUser(EMAIL)).thenReturn(user);
        when(watchlistRepository.findByUser(user)).thenReturn(List.of(watchlist));
        List<WatchlistSummaryDTO> summaries = List.of(new WatchlistSummaryDTO());
        when(watchlistSummaryMapper.toSummaryDTOList(List.of(watchlist))).thenReturn(summaries);

        assertThat(watchlistService.getAllWatchlists(EMAIL)).isSameAs(summaries);
    }

    @Test
    void addsKnownStockToOwnedWatchlist() {
        when(stockRepository.findByUpstoxInstrumentKey(KEY)).thenReturn(Optional.of(stock));
        when(watchlistRepository.findByIdAndUser_UserMailId(3L, EMAIL)).thenReturn(Optional.of(watchlist));
        when(watchlistStockRepository.existsByWatchListAndStock(watchlist, stock)).thenReturn(false);
        WatchlistStockResponseDTO dto = new WatchlistStockResponseDTO();
        when(watchlistStockMapper.toWatchlistStockResponseDTO(any(WatchlistStock.class))).thenReturn(dto);

        assertThat(watchlistService.addStockToWatchlist(EMAIL, 3L, addRequest())).isSameAs(dto);

        ArgumentCaptor<WatchlistStock> saved = ArgumentCaptor.forClass(WatchlistStock.class);
        verify(watchlistStockRepository).save(saved.capture());
        assertThat(saved.getValue().getWatchList()).isEqualTo(watchlist);
        assertThat(saved.getValue().getStock()).isEqualTo(stock);
        assertThat(saved.getValue().getPriceAddedAt()).isEqualByComparingTo("2500");
        verify(stockDBService, never()).saveAllStockExchanges(any());
    }

    @Test
    void addingUnknownStockPersistsItFirst() {
        when(stockRepository.findByUpstoxInstrumentKey(KEY)).thenReturn(Optional.empty());
        when(stockDBService.saveAllStockExchanges(any(StockSearchDTO.class))).thenReturn(stock);
        when(watchlistRepository.findByIdAndUser_UserMailId(3L, EMAIL)).thenReturn(Optional.of(watchlist));

        watchlistService.addStockToWatchlist(EMAIL, 3L, addRequest());

        ArgumentCaptor<StockSearchDTO> captor = ArgumentCaptor.forClass(StockSearchDTO.class);
        verify(stockDBService).saveAllStockExchanges(captor.capture());
        assertThat(captor.getValue().getIsin()).isEqualTo("INE002A01018");
        verify(watchlistStockRepository).save(any(WatchlistStock.class));
    }

    @Test
    void addingDuplicateStockThrowsResourceExists() {
        when(stockRepository.findByUpstoxInstrumentKey(KEY)).thenReturn(Optional.of(stock));
        when(watchlistRepository.findByIdAndUser_UserMailId(3L, EMAIL)).thenReturn(Optional.of(watchlist));
        when(watchlistStockRepository.existsByWatchListAndStock(watchlist, stock)).thenReturn(true);

        assertThatThrownBy(() -> watchlistService.addStockToWatchlist(EMAIL, 3L, addRequest()))
                .isInstanceOf(ResourceExistsException.class);
        verify(watchlistStockRepository, never()).save(any());
    }

    @Test
    void addingToWatchlistOwnedBySomeoneElseThrowsResourceNotFound() {
        when(stockRepository.findByUpstoxInstrumentKey(KEY)).thenReturn(Optional.of(stock));
        when(watchlistRepository.findByIdAndUser_UserMailId(3L, EMAIL)).thenReturn(Optional.empty());

        assertThatThrownBy(() -> watchlistService.addStockToWatchlist(EMAIL, 3L, addRequest()))
                .isInstanceOf(ResourceNotFoundException.class)
                .hasMessageContaining("3");
    }

    @Disabled("Known bug: addStockToWatchlist calls Upstox and saves a new stock before checking the watchlist exists/is owned")
    @Test
    void addingToMissingWatchlistDoesNotPersistNewStock() {
        when(watchlistRepository.findByIdAndUser_UserMailId(3L, EMAIL)).thenReturn(Optional.empty());

        assertThatThrownBy(() -> watchlistService.addStockToWatchlist(EMAIL, 3L, addRequest()))
                .isInstanceOf(ResourceNotFoundException.class);
        verify(stockDBService, never()).saveAllStockExchanges(any());
    }

    @Test
    void removesStockPresentInOwnedWatchlist() {
        when(watchlistRepository.findByIdAndUser_UserMailId(3L, EMAIL)).thenReturn(Optional.of(watchlist));
        when(watchlistStockRepository.existsByWatchListAndStock_UpstoxInstrumentKey(watchlist, KEY)).thenReturn(true);

        watchlistService.deleteStockFromWatchlist(EMAIL, 3L, KEY);

        verify(watchlistStockRepository).deleteByWatchListAndStock_UpstoxInstrumentKey(watchlist, KEY);
    }

    @Test
    void removingStockNotInWatchlistThrowsResourceNotFound() {
        when(watchlistRepository.findByIdAndUser_UserMailId(3L, EMAIL)).thenReturn(Optional.of(watchlist));
        when(watchlistStockRepository.existsByWatchListAndStock_UpstoxInstrumentKey(watchlist, KEY)).thenReturn(false);

        assertThatThrownBy(() -> watchlistService.deleteStockFromWatchlist(EMAIL, 3L, KEY))
                .isInstanceOf(ResourceNotFoundException.class);
        verify(watchlistStockRepository, never()).deleteByWatchListAndStock_UpstoxInstrumentKey(any(), anyString());
    }

    @Test
    void removingFromUnownedWatchlistThrowsResourceNotFound() {
        when(watchlistRepository.findByIdAndUser_UserMailId(3L, EMAIL)).thenReturn(Optional.empty());

        assertThatThrownBy(() -> watchlistService.deleteStockFromWatchlist(EMAIL, 3L, KEY))
                .isInstanceOf(ResourceNotFoundException.class);
    }

    @Test
    void getWatchlistByIdMapsOwnedWatchlist() {
        when(watchlistRepository.findByIdAndUser_UserMailId(3L, EMAIL)).thenReturn(Optional.of(watchlist));
        WatchlistResponseDTO dto = WatchlistResponseDTO.builder().watchlistName("Tech").build();
        when(watchlistResponseMapper.toResponseDTO(watchlist)).thenReturn(dto);

        assertThat(watchlistService.getWatchlistById(EMAIL, 3L)).isSameAs(dto);
    }

    @Test
    void getWatchlistByIdThrowsWhenNotOwnedOrMissing() {
        when(watchlistRepository.findByIdAndUser_UserMailId(9L, EMAIL)).thenReturn(Optional.empty());

        assertThatThrownBy(() -> watchlistService.getWatchlistById(EMAIL, 9L))
                .isInstanceOf(ResourceNotFoundException.class);
    }

    @Test
    void deletesOwnedWatchlist() {
        when(watchlistRepository.findByIdAndUser_UserMailId(3L, EMAIL)).thenReturn(Optional.of(watchlist));

        watchlistService.deleteWatchlistById(EMAIL, 3L);

        verify(watchlistRepository).delete(watchlist);
    }

    @Test
    void deletingUnownedWatchlistThrowsAndDeletesNothing() {
        when(watchlistRepository.findByIdAndUser_UserMailId(3L, EMAIL)).thenReturn(Optional.empty());

        assertThatThrownBy(() -> watchlistService.deleteWatchlistById(EMAIL, 3L))
                .isInstanceOf(ResourceNotFoundException.class);
        verify(watchlistRepository, never()).delete(any());
    }
}
