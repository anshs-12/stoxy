package com.stoxyfinance.controller;

import com.stoxyfinance.config.AuthUtils;
import com.stoxyfinance.exceptions.InsufficientQuantityException;
import com.stoxyfinance.exceptions.ResourceNotFoundException;
import com.stoxyfinance.payload.PortfolioPayload.*;
import com.stoxyfinance.service.portfolio.PortfolioService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;

import java.math.BigDecimal;
import java.util.List;

import static org.hamcrest.Matchers.startsWith;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

class PortfolioControllerTest {

    private static final String EMAIL = "trader@example.com";

    private PortfolioService portfolioService;
    private MockMvc mvc;

    @BeforeEach
    void setUp() {
        portfolioService = mock(PortfolioService.class);
        AuthUtils authUtils = mock(AuthUtils.class);
        when(authUtils.getLoggedInUserEmail()).thenReturn(EMAIL);
        mvc = MvcTestSupport.mvc(new PortfolioController(portfolioService, authUtils));
    }

    private static BuyStockRequestDTO validBuy() {
        return new BuyStockRequestDTO("INFY", 10, new BigDecimal("1500.50"), "NSE_EQ|INE009A01021", "INE009A01021");
    }

    @Test
    void getPortfolio_usesLoggedInEmail() throws Exception {
        when(portfolioService.getPortfolio(EMAIL))
                .thenReturn(PortfolioResponseDTO.builder().portfolioId(7L).totalInvestedValue(new BigDecimal("100")).build());

        mvc.perform(get("/portfolio/"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.portfolioId").value(7))
                .andExpect(jsonPath("$.totalInvestedValue").value(100));
        verify(portfolioService).getPortfolio(EMAIL);
    }

    @Test
    void buyStock_validRequest_returns200AndDelegatesWithEmail() throws Exception {
        when(portfolioService.buyStock(eq(EMAIL), any()))
                .thenReturn(BuyStockResponseDTO.builder().stockSymbol("INFY").quantityBought(10).build());

        mvc.perform(post("/portfolio/buyStock")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(MvcTestSupport.json(validBuy())))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.stockSymbol").value("INFY"))
                .andExpect(jsonPath("$.quantityBought").value(10));
        verify(portfolioService).buyStock(eq(EMAIL), any(BuyStockRequestDTO.class));
    }

    @Test
    void buyStock_quantityZero_returns400InvalidRequest_andServiceNotCalled() throws Exception {
        BuyStockRequestDTO dto = validBuy();
        dto.setQuantity(0);

        mvc.perform(post("/portfolio/buyStock")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(MvcTestSupport.json(dto)))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.success").value(false))
                .andExpect(jsonPath("$.error").value("INVALID_REQUEST"))
                .andExpect(jsonPath("$.message", startsWith("quantity ")))
                .andExpect(jsonPath("$.path").value("/portfolio/buyStock"));
        verifyNoInteractions(portfolioService);
    }

    @Test
    void buyStock_priceAboveMax_returns400() throws Exception {
        BuyStockRequestDTO dto = validBuy();
        dto.setBuyPrice(new BigDecimal("100000.01"));

        mvc.perform(post("/portfolio/buyStock")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(MvcTestSupport.json(dto)))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.message", startsWith("buyPrice ")));
        verifyNoInteractions(portfolioService);
    }

    @Test
    void buyStock_blankSymbol_returns400() throws Exception {
        BuyStockRequestDTO dto = validBuy();
        dto.setStockSymbol("  ");

        mvc.perform(post("/portfolio/buyStock")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(MvcTestSupport.json(dto)))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.message", startsWith("stockSymbol ")));
    }

    @Test
    void sellStock_moreThanHeld_returns400InsufficientQuantity() throws Exception {
        when(portfolioService.sellStock(eq(EMAIL), any()))
                .thenThrow(new InsufficientQuantityException("Only 3 shares held"));
        SellStockRequestDTO dto = new SellStockRequestDTO("INFY", 5, "NSE_EQ|INE009A01021", new BigDecimal("1600"));

        mvc.perform(post("/portfolio/sellStock")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(MvcTestSupport.json(dto)))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error").value("INSUFFICIENT_QUANTITY"))
                .andExpect(jsonPath("$.message").value("Only 3 shares held"));
    }

    @Test
    void sellStock_missingSellingPrice_returns400() throws Exception {
        SellStockRequestDTO dto = new SellStockRequestDTO("INFY", 5, "NSE_EQ|INE009A01021", null);

        mvc.perform(post("/portfolio/sellStock")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(MvcTestSupport.json(dto)))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.message", startsWith("sellingPrice ")));
        verifyNoInteractions(portfolioService);
    }

    @Test
    void transactionsByStock_passesPathVariable() throws Exception {
        when(portfolioService.getTransactionsByStock(EMAIL, "INFY"))
                .thenReturn(List.of(TransactionResponseDTO.builder().stockSymbol("INFY").type("BUY").quantity(2).build()));

        mvc.perform(get("/portfolio/transaction/INFY"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[0].stockSymbol").value("INFY"))
                .andExpect(jsonPath("$[0].type").value("BUY"));
    }

    @Test
    void transactionHistory_userMissing_returns404ResourceNotFound() throws Exception {
        when(portfolioService.getTransactionHistory(EMAIL))
                .thenThrow(new ResourceNotFoundException("User not found with emailId: " + EMAIL));

        mvc.perform(get("/portfolio/transactions"))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.error").value("RESOURCE_NOT_FOUND"));
    }

    @Test
    void exportPdf_returnsPdfBytesAsAttachment() throws Exception {
        byte[] pdf = "%PDF-1.4 fake".getBytes();
        when(portfolioService.getTransactionHistoryPDF(EMAIL)).thenReturn(pdf);

        mvc.perform(get("/portfolio/transactions/export"))
                .andExpect(status().isOk())
                .andExpect(header().string("Content-Type", "application/pdf"))
                .andExpect(header().string("Content-Disposition", "attachment; filename=\"transactions.pdf\""))
                .andExpect(content().bytes(pdf));
    }
}
