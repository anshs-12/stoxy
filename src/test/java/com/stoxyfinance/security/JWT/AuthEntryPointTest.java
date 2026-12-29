package com.stoxyfinance.security.JWT;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.security.authentication.InsufficientAuthenticationException;

import static org.assertj.core.api.Assertions.assertThat;

class AuthEntryPointTest {

    @Test
    void commence_writes401JsonApiError() throws Exception {
        MockHttpServletRequest request = new MockHttpServletRequest("GET", "/portfolio/");
        request.setServletPath("/portfolio/");
        MockHttpServletResponse response = new MockHttpServletResponse();

        new AuthEntryPoint().commence(request, response, new InsufficientAuthenticationException("Full authentication required"));

        assertThat(response.getStatus()).isEqualTo(401);
        assertThat(response.getContentType()).startsWith(MediaType.APPLICATION_JSON_VALUE);
        JsonNode body = new ObjectMapper().readTree(response.getContentAsString());
        assertThat(body.get("success").asBoolean()).isFalse();
        assertThat(body.get("error").asText()).isEqualTo("UNAUTHORIZED");
        assertThat(body.get("message").asText()).isEqualTo("UnAuthorized Request");
        assertThat(body.get("path").asText()).isEqualTo("/portfolio/");
        assertThat(body.has("time")).as("null time is omitted (JsonInclude.NON_NULL)").isFalse();
    }
}
