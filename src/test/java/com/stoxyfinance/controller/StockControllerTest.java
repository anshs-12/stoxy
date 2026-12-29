package com.stoxyfinance.controller;

import com.stoxyfinance.exceptions.StockNotFoundException;
import com.stoxyfinance.payload.StockPayload.StockDetailResponseDTO;
import com.stoxyfinance.payload.StockPayload.StockScreenerDTO;
import com.stoxyfinance.payload.StockPayload.StockSearchDTO;
import com.stoxyfinance.payload.StockPayload.StockSearchResponseDTO;
import com.stoxyfinance.service.stock.StockService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Disabled;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;

import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

class StockControllerTest {

    private StockService stockService;
    private MockMvc mvc;

    @BeforeEach
    void setUp() {
        stockService = mock(StockService.class);
        mvc = MvcTestSupport.mvc(new StockController(stockService));
    }

    @Test
    void search_passesQueryToService_andReturnsContent() throws Exception {
        StockSearchDTO tata = StockSearchDTO.builder().stockName("Tata Motors").stockSymbol("TATAMOTORS").build();
        when(stockService.searchStockByName("Ta")).thenReturn(new StockSearchResponseDTO(List.of(tata)));

        mvc.perform(get("/stocks/search").param("query", "Ta"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.content[0].stockSymbol").value("TATAMOTORS"))
                .andExpect(jsonPath("$.content.length()").value(1));
        verify(stockService).searchStockByName("Ta");
    }

    @Test
    void details_unknownSymbol_returns404WithStockNotFoundBody() throws Exception {
        when(stockService.getStockDetails(any())).thenThrow(new StockNotFoundException("Stock not found: NOPE"));

        mvc.perform(post("/stocks/details")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"stockSymbol\":\"NOPE\"}"))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.success").value(false))
                .andExpect(jsonPath("$.error").value("STOCK_NOT_FOUND"))
                .andExpect(jsonPath("$.message").value("Stock not found: NOPE"))
                .andExpect(jsonPath("$.path").value("/stocks/details"));
    }

    @Test
    void details_bindsRequestBodyIntoDto() throws Exception {
        when(stockService.getStockDetails(any())).thenReturn(new StockDetailResponseDTO());

        mvc.perform(post("/stocks/details")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"stockSymbol\":\"INFY\",\"instrumentKey\":\"NSE_EQ|INE009A01021\"}"))
                .andExpect(status().isOk());

        ArgumentCaptor<StockSearchDTO> captor = ArgumentCaptor.forClass(StockSearchDTO.class);
        verify(stockService).getStockDetails(captor.capture());
        assertThat(captor.getValue().getStockSymbol()).isEqualTo("INFY");
        assertThat(captor.getValue().getInstrumentKey()).isEqualTo("NSE_EQ|INE009A01021");
    }

    @Test
    void screen_appliesDefaultPagingAndSorting_whenParamsOmitted() throws Exception {
        when(stockService.searchScreenStocks(any(), any(), any(), any(), any(), any(), any(), any()))
                .thenReturn(new StockScreenerDTO());

        mvc.perform(get("/stocks/search/screen")).andExpect(status().isOk());

        verify(stockService).searchScreenStocks(null, null, null, null, 0, 15, "stockName", "asc");
    }

    @Test
    void screen_forwardsAllFilters() throws Exception {
        when(stockService.searchScreenStocks(any(), any(), any(), any(), any(), any(), any(), any()))
                .thenReturn(new StockScreenerDTO());

        mvc.perform(get("/stocks/search/screen")
                        .param("minPe", "5.5").param("maxPe", "30")
                        .param("sector", "IT").param("industry", "Software")
                        .param("pageNumber", "2").param("pageSize", "50")
                        .param("sortBy", "pe").param("sortOrder", "desc"))
                .andExpect(status().isOk());

        verify(stockService).searchScreenStocks(5.5, 30.0, "IT", "Software", 2, 50, "pe", "desc");
    }

    @Test
    void search_missingQueryParam_currentlyFallsIntoCatchAll500() throws Exception {
        // Documents current behaviour: GlobalExceptionHandler's @ExceptionHandler(Exception.class)
        // swallows Spring's MissingServletRequestParameterException and turns a client error into a 500.
        mvc.perform(get("/stocks/search"))
                .andExpect(status().isInternalServerError())
                .andExpect(jsonPath("$.error").value("INTERNAL_SERVER_ERROR"));
        verifyNoInteractions(stockService);
    }

    @Test
    @Disabled("Known bug - GlobalExceptionHandler's catch-all @ExceptionHandler(Exception.class) maps "
            + "missing/invalid request params (MissingServletRequestParameterException) to 500 instead of 400")
    void search_missingQueryParam_shouldReturn400() throws Exception {
        mvc.perform(get("/stocks/search"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error").value("INVALID_REQUEST"));
    }
}
