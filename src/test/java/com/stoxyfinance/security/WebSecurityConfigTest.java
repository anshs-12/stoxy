package com.stoxyfinance.security;

import com.stoxyfinance.config.AuthUtils;
import com.stoxyfinance.controller.PortfolioController;
import com.stoxyfinance.controller.StockController;
import com.stoxyfinance.payload.PortfolioPayload.PortfolioResponseDTO;
import com.stoxyfinance.payload.StockPayload.StockSearchResponseDTO;
import com.stoxyfinance.security.JWT.AuthEntryPoint;
import com.stoxyfinance.security.JWT.JwtUtils;
import com.stoxyfinance.security.oAuth2.OAuth2SuccessHandler;
import com.stoxyfinance.service.RateLimitService;
import com.stoxyfinance.service.portfolio.PortfolioService;
import com.stoxyfinance.service.stock.StockService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.WebMvcTest;
import org.springframework.context.annotation.Import;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;

import java.util.List;

import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

/**
 * Real SecurityFilterChain (WebSecurityConfig + AuthTokenFilter + RateLimitFilter + AuthEntryPoint),
 * with services and the Redis-backed RateLimitService mocked.
 */
@WebMvcTest(controllers = {PortfolioController.class, StockController.class})
@Import({WebSecurityConfig.class, JwtUtils.class, AuthEntryPoint.class})
@TestPropertySource(properties = {
        "spring.app.jwtSecretKey=dGVzdC1zZWNyZXQta2V5LTAxMjM0NTY3ODlhYmNkZWY=",
        "spring.app.jwtExpirationsMS=3600000",
        "spring.app.jwtCookieName=stoxyJwt",
        "app.frontend.url=http://localhost:5173",
        "spring.security.oauth2.client.registration.google.client-id=test-client",
        "spring.security.oauth2.client.registration.google.client-secret=test-secret"
})
class WebSecurityConfigTest {

    @Autowired MockMvc mvc;
    @Autowired JwtUtils jwtUtils;

    @MockitoBean RateLimitService rateLimitService;
    @MockitoBean OAuth2SuccessHandler oAuth2SuccessHandler;
    @MockitoBean PortfolioService portfolioService;
    @MockitoBean StockService stockService;
    @MockitoBean AuthUtils authUtils;

    @BeforeEach
    void allowAllByDefault() {
        when(rateLimitService.isRequestAllowed(anyString(), anyString())).thenReturn(true);
    }

    @Test
    void protectedEndpoint_anonymous_returns401JsonFromAuthEntryPoint() throws Exception {
        mvc.perform(get("/portfolio/"))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.error").value("UNAUTHORIZED"));
        verifyNoInteractions(portfolioService);
    }

    @Test
    void protectedEndpoint_withValidBearerJwt_reachesController() throws Exception {
        when(authUtils.getLoggedInUserEmail()).thenReturn("trader@example.com");
        when(portfolioService.getPortfolio("trader@example.com"))
                .thenReturn(PortfolioResponseDTO.builder().portfolioId(1L).build());
        String token = jwtUtils.generateJwtTokenFromEmail("trader@example.com");

        mvc.perform(get("/portfolio/").header("Authorization", "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.portfolioId").value(1));
    }

    @Test
    void protectedEndpoint_withForgedJwt_returns401() throws Exception {
        mvc.perform(get("/portfolio/").header("Authorization", "Bearer eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ4In0.bad"))
                .andExpect(status().isUnauthorized());
    }

    @Test
    void publicEndpoint_anonymous_isAllowed() throws Exception {
        when(stockService.searchStockByName("Ta")).thenReturn(new StockSearchResponseDTO(List.of()));

        mvc.perform(get("/stocks/search").param("query", "Ta"))
                .andExpect(status().isOk());
    }

    @Test
    void rateLimitExceeded_returns429_beforeAuthIsEvaluated() throws Exception {
        when(rateLimitService.isRequestAllowed(anyString(), anyString())).thenReturn(false);

        mvc.perform(get("/stocks/search").param("query", "Ta"))
                .andExpect(status().isTooManyRequests())
                .andExpect(jsonPath("$.error").value("RATE_LIMIT_EXCEEDED"));
        verifyNoInteractions(stockService);
    }
}
