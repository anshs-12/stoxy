package com.stoxyfinance.controller;

import com.stoxyfinance.payload.UserInfoResponseDTO;
import com.stoxyfinance.security.JWT.JwtUtils;
import com.stoxyfinance.service.auth.AuthService;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpHeaders;
import org.springframework.http.ResponseCookie;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.test.web.servlet.MockMvc;

import java.util.List;

import static org.hamcrest.Matchers.containsString;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

class AuthControllerTest {

    private AuthService authService;
    private JwtUtils jwtUtils;
    private MockMvc mvc;

    @BeforeEach
    void setUp() {
        authService = mock(AuthService.class);
        jwtUtils = mock(JwtUtils.class);
        mvc = MvcTestSupport.mvc(new AuthController(authService, jwtUtils));
    }

    @AfterEach
    void clearContext() {
        SecurityContextHolder.clearContext();
    }

    @Test
    void userInfo_readsEmailFromSecurityContext() throws Exception {
        SecurityContextHolder.getContext().setAuthentication(
                new UsernamePasswordAuthenticationToken("trader@example.com", null, List.of()));
        when(authService.getUserInfo("trader@example.com")).thenReturn(
                UserInfoResponseDTO.builder().userName("Trader").userEmailId("trader@example.com").providerType("GOOGLE").build());

        mvc.perform(get("/auth/userInfo"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.userEmailId").value("trader@example.com"))
                .andExpect(jsonPath("$.providerType").value("GOOGLE"));
    }

    @Test
    void logout_setsExpiredCookie() throws Exception {
        when(jwtUtils.generateCleanJwtCookie()).thenReturn(
                ResponseCookie.from("stoxyJwt", "").path("/").maxAge(0).httpOnly(true).secure(true).sameSite("None").build());

        mvc.perform(get("/auth/logout"))
                .andExpect(status().isOk())
                .andExpect(content().string("User has been logout!"))
                .andExpect(header().string(HttpHeaders.SET_COOKIE, containsString("stoxyJwt=")))
                .andExpect(header().string(HttpHeaders.SET_COOKIE, containsString("Max-Age=0")));
    }
}
