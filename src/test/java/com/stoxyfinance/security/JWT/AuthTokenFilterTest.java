package com.stoxyfinance.security.JWT;

import jakarta.servlet.FilterChain;
import jakarta.servlet.http.Cookie;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockFilterChain;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

class AuthTokenFilterTest {

    private JwtUtils jwtUtils;
    private AuthTokenFilter filter;
    private MockHttpServletResponse response;
    private MockFilterChain chain;

    @BeforeEach
    void setUp() {
        jwtUtils = JwtUtilsTest.newJwtUtils(JwtUtilsTest.SECRET, 60_000);
        filter = new AuthTokenFilter(jwtUtils);
        response = new MockHttpServletResponse();
        chain = new MockFilterChain();
        SecurityContextHolder.clearContext();
    }

    @AfterEach
    void tearDown() {
        SecurityContextHolder.clearContext();
    }

    @Test
    void validBearerToken_setsAuthenticationWithEmailPrincipal() throws Exception {
        MockHttpServletRequest request = new MockHttpServletRequest();
        request.addHeader("Authorization", "Bearer " + jwtUtils.generateJwtTokenFromEmail("trader@example.com"));

        filter.doFilter(request, response, chain);

        Authentication auth = SecurityContextHolder.getContext().getAuthentication();
        assertThat(auth).isNotNull();
        assertThat(auth.getPrincipal()).isEqualTo("trader@example.com");
        assertThat(auth.isAuthenticated()).isTrue();
        assertThat(chain.getRequest()).isSameAs(request);
    }

    @Test
    void validCookieToken_isUsedWhenNoHeader() throws Exception {
        MockHttpServletRequest request = new MockHttpServletRequest();
        request.setCookies(new Cookie(JwtUtilsTest.COOKIE, jwtUtils.generateJwtTokenFromEmail("cookie@example.com")));

        filter.doFilter(request, response, chain);

        assertThat(SecurityContextHolder.getContext().getAuthentication().getPrincipal()).isEqualTo("cookie@example.com");
    }

    @Test
    void headerTakesPrecedenceOverCookie() throws Exception {
        MockHttpServletRequest request = new MockHttpServletRequest();
        request.addHeader("Authorization", "Bearer " + jwtUtils.generateJwtTokenFromEmail("header@example.com"));
        request.setCookies(new Cookie(JwtUtilsTest.COOKIE, jwtUtils.generateJwtTokenFromEmail("cookie@example.com")));

        filter.doFilter(request, response, chain);

        assertThat(SecurityContextHolder.getContext().getAuthentication().getPrincipal()).isEqualTo("header@example.com");
    }

    @Test
    void noToken_leavesContextEmpty_andContinuesChain() throws Exception {
        MockHttpServletRequest request = new MockHttpServletRequest();

        filter.doFilter(request, response, chain);

        assertThat(SecurityContextHolder.getContext().getAuthentication()).isNull();
        assertThat(chain.getRequest()).isSameAs(request);
    }

    @Test
    void malformedToken_leavesContextEmpty_andContinuesChain() throws Exception {
        MockHttpServletRequest request = new MockHttpServletRequest();
        request.addHeader("Authorization", "Bearer garbage");

        filter.doFilter(request, response, chain);

        assertThat(SecurityContextHolder.getContext().getAuthentication()).isNull();
        assertThat(chain.getRequest()).isSameAs(request);
    }

    @Test
    void forgedToken_signatureExceptionIsSwallowed_contextEmpty_chainContinues() throws Exception {
        String foreign = JwtUtilsTest.newJwtUtils(JwtUtilsTest.OTHER_SECRET, 60_000).generateJwtTokenFromEmail("attacker@example.com");
        MockHttpServletRequest request = new MockHttpServletRequest();
        request.addHeader("Authorization", "Bearer " + foreign);

        filter.doFilter(request, response, chain);

        assertThat(SecurityContextHolder.getContext().getAuthentication()).isNull();
        assertThat(chain.getRequest()).isSameAs(request);
        assertThat(response.getStatus()).isEqualTo(200);
    }

    @Test
    void unexpectedExceptionInJwtUtils_stillContinuesChain() throws Exception {
        JwtUtils broken = mock(JwtUtils.class);
        when(broken.getJwtFromHeader(any())).thenThrow(new IllegalStateException("boom"));
        FilterChain mockChain = mock(FilterChain.class);
        MockHttpServletRequest request = new MockHttpServletRequest();

        new AuthTokenFilter(broken).doFilter(request, response, mockChain);

        verify(mockChain).doFilter(request, response);
        assertThat(SecurityContextHolder.getContext().getAuthentication()).isNull();
    }
}
