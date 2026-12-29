package com.stoxyfinance.security;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.stoxyfinance.service.RateLimitService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Disabled;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockFilterChain;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.*;

class RateLimitFilterTest {

    private RateLimitService rateLimitService;
    private RateLimitFilter filter;
    private MockHttpServletResponse response;
    private MockFilterChain chain;

    @BeforeEach
    void setUp() {
        rateLimitService = mock(RateLimitService.class);
        filter = new RateLimitFilter(rateLimitService);
        response = new MockHttpServletResponse();
        chain = new MockFilterChain();
    }

    private static MockHttpServletRequest request(String uri, String remoteAddr) {
        MockHttpServletRequest r = new MockHttpServletRequest("GET", uri);
        r.setRequestURI(uri);
        r.setServletPath(uri);
        r.setRemoteAddr(remoteAddr);
        return r;
    }

    @Test
    void allowed_continuesChain() throws Exception {
        when(rateLimitService.isRequestAllowed(anyString(), anyString())).thenReturn(true);
        MockHttpServletRequest req = request("/stocks/search", "10.0.0.1");

        filter.doFilter(req, response, chain);

        assertThat(chain.getRequest()).isSameAs(req);
        assertThat(response.getStatus()).isEqualTo(200);
    }

    @Test
    void exhausted_returns429Json_andDoesNotContinueChain() throws Exception {
        when(rateLimitService.isRequestAllowed(anyString(), anyString())).thenReturn(false);

        filter.doFilter(request("/analyze/stock", "10.0.0.1"), response, chain);

        assertThat(chain.getRequest()).as("chain must not be invoked").isNull();
        assertThat(response.getStatus()).isEqualTo(429);
        JsonNode body = new ObjectMapper().readTree(response.getContentAsString());
        assertThat(body.get("error").asText()).isEqualTo("RATE_LIMIT_EXCEEDED");
        assertThat(body.get("message").asText()).isEqualTo("Too Many Requests");
        assertThat(body.get("path").asText()).isEqualTo("/analyze/stock");
        assertThat(body.get("success").asBoolean()).isFalse();
    }

    @Test
    void keyIsRemoteAddrPlusFullRequestUri() throws Exception {
        when(rateLimitService.isRequestAllowed(anyString(), anyString())).thenReturn(true);
        MockHttpServletRequest req = new MockHttpServletRequest("GET", "/api/v2/auth/userInfo");
        req.setRemoteAddr("203.0.113.9");

        filter.doFilter(req, response, chain);

        verify(rateLimitService).isRequestAllowed("203.0.113.9", "/api/v2/auth/userInfo");
    }

    @Test
    void behindProxy_currentlyKeysOnProxyIp_soAllClientsShareOneBucket() throws Exception {
        // Documents current behaviour (see the @Disabled test below for the desired one).
        when(rateLimitService.isRequestAllowed(anyString(), anyString())).thenReturn(true);
        MockHttpServletRequest req = request("/stocks/search", "10.10.0.1"); // Render / LB internal IP
        req.addHeader("X-Forwarded-For", "198.51.100.7, 10.10.0.1");

        filter.doFilter(req, response, chain);

        verify(rateLimitService).isRequestAllowed("10.10.0.1", "/stocks/search");
    }

    @Test
    @Disabled("Known bug - see docs/backend/memory-leak-postmortem.md §2.6: behind Render's proxy getRemoteAddr() is "
            + "the proxy IP, so every user shares one bucket; key should use the first X-Forwarded-For hop")
    void behindProxy_shouldKeyOnFirstXForwardedForHop() throws Exception {
        when(rateLimitService.isRequestAllowed(anyString(), anyString())).thenReturn(true);
        MockHttpServletRequest req = request("/stocks/search", "10.10.0.1");
        req.addHeader("X-Forwarded-For", "198.51.100.7, 10.10.0.1");

        filter.doFilter(req, response, chain);

        verify(rateLimitService).isRequestAllowed("198.51.100.7", "/stocks/search");
    }
}
