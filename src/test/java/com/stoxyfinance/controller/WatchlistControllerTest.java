package com.stoxyfinance.controller;

import com.stoxyfinance.config.AuthUtils;
import com.stoxyfinance.exceptions.ResourceExistsException;
import com.stoxyfinance.exceptions.ResourceNotFoundException;
import com.stoxyfinance.payload.WatchlistPayload.*;
import com.stoxyfinance.service.watchlist.WatchlistService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;

import java.math.BigDecimal;
import java.util.List;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

class WatchlistControllerTest {

    private static final String EMAIL = "trader@example.com";

    private WatchlistService watchlistService;
    private MockMvc mvc;

    @BeforeEach
    void setUp() {
        watchlistService = mock(WatchlistService.class);
        AuthUtils authUtils = mock(AuthUtils.class);
        when(authUtils.getLoggedInUserEmail()).thenReturn(EMAIL);
        mvc = MvcTestSupport.mvc(new WatchlistController(watchlistService, authUtils));
    }

    @Test
    void create_returns201WithBody() throws Exception {
        when(watchlistService.createWatchlist(eq(EMAIL), any()))
                .thenReturn(WatchlistResponseDTO.builder().watchlistName("Tech").watchlistStocks(List.of()).build());

        mvc.perform(post("/watchlist/create")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"watchlistName\":\"Tech\"}"))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.watchlistName").value("Tech"));
    }

    @Test
    void create_duplicateName_returns409() throws Exception {
        when(watchlistService.createWatchlist(eq(EMAIL), any()))
                .thenThrow(new ResourceExistsException("Watchlist Tech already exists"));

        mvc.perform(post("/watchlist/create")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"watchlistName\":\"Tech\"}"))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.error").value("RESOURCE_ALREADY_EXISTS"));
    }

    @Test
    void getAll_returnsSummaries() throws Exception {
        when(watchlistService.getAllWatchlists(EMAIL)).thenReturn(List.of(
                WatchlistSummaryDTO.builder().watchlistId(1L).watchlistName("Tech").build(),
                WatchlistSummaryDTO.builder().watchlistId(2L).watchlistName("Banks").build()));

        mvc.perform(get("/watchlist/"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(2))
                .andExpect(jsonPath("$[1].watchlistId").value(2));
    }

    @Test
    void addStock_valid_passesPathIdAndEmail() throws Exception {
        when(watchlistService.addStockToWatchlist(eq(EMAIL), eq(42L), any()))
                .thenReturn(WatchlistStockResponseDTO.builder().build());
        WatchlistStockRequestDTO dto = new WatchlistStockRequestDTO("INFY", "NSE_EQ|INE009A01021", "INE009A01021", new BigDecimal("1500"));

        mvc.perform(post("/watchlist/42/stocks")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(MvcTestSupport.json(dto)))
                .andExpect(status().isOk());
        verify(watchlistService).addStockToWatchlist(eq(EMAIL), eq(42L), any(WatchlistStockRequestDTO.class));
    }

    @Test
    void addStock_negativePrice_returns400() throws Exception {
        WatchlistStockRequestDTO dto = new WatchlistStockRequestDTO("INFY", "NSE_EQ|INE009A01021", "INE009A01021", new BigDecimal("-1"));

        mvc.perform(post("/watchlist/42/stocks")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(MvcTestSupport.json(dto)))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error").value("INVALID_REQUEST"));
        verifyNoInteractions(watchlistService);
    }

    @Test
    void deleteStock_returns204_andPassesInstrumentKey() throws Exception {
        mvc.perform(delete("/watchlist/42/stocks").param("stockInstrumentKey", "NSE_EQ|INE009A01021"))
                .andExpect(status().isNoContent());
        verify(watchlistService).deleteStockFromWatchlist(EMAIL, 42L, "NSE_EQ|INE009A01021");
    }

    @Test
    void getById_notOwnedOrMissing_returns404() throws Exception {
        when(watchlistService.getWatchlistById(EMAIL, 99L))
                .thenThrow(new ResourceNotFoundException("Watchlist not found: 99"));

        mvc.perform(get("/watchlist/99"))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.error").value("RESOURCE_NOT_FOUND"))
                .andExpect(jsonPath("$.path").value("/watchlist/99"));
    }

    @Test
    void deleteWatchlist_returns204() throws Exception {
        mvc.perform(delete("/watchlist/5")).andExpect(status().isNoContent());
        verify(watchlistService).deleteWatchlistById(EMAIL, 5L);
    }
}
