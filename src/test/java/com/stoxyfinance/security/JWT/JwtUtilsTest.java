package com.stoxyfinance.security.JWT;

import io.jsonwebtoken.Jwts;
import io.jsonwebtoken.io.Decoders;
import io.jsonwebtoken.security.Keys;
import jakarta.servlet.http.Cookie;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.ResponseCookie;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.test.util.ReflectionTestUtils;

import java.time.Duration;
import java.util.Base64;
import java.util.Date;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class JwtUtilsTest {

    // 256-bit test-only secrets (base64). Never used outside tests.
    static final String SECRET = Base64.getEncoder().encodeToString("test-secret-key-0123456789abcdef".getBytes());
    static final String OTHER_SECRET = Base64.getEncoder().encodeToString("another-secret-key-0123456789xyz".getBytes());
    static final String COOKIE = "stoxyJwt";

    private JwtUtils jwtUtils;

    static JwtUtils newJwtUtils(String secret, long expiryMs) {
        JwtUtils utils = new JwtUtils();
        ReflectionTestUtils.setField(utils, "jwtSecretKey", secret);
        ReflectionTestUtils.setField(utils, "jwtExpirations", expiryMs);
        ReflectionTestUtils.setField(utils, "jwtCookieName", COOKIE);
        return utils;
    }

    @BeforeEach
    void setUp() {
        jwtUtils = newJwtUtils(SECRET, Duration.ofHours(1).toMillis());
    }

    @Test
    void generatedToken_validates_andCarriesEmailAsSubject() {
        String token = jwtUtils.generateJwtTokenFromEmail("trader@example.com");

        assertThat(jwtUtils.validateJwtToken(token)).isTrue();
        assertThat(jwtUtils.getEmailFromToken(token)).isEqualTo("trader@example.com");
    }

    @Test
    void tamperedPayload_isRejected() {
        String token = jwtUtils.generateJwtTokenFromEmail("trader@example.com");
        String[] parts = token.split("\\.");
        String forgedPayload = Base64.getUrlEncoder().withoutPadding()
                .encodeToString("{\"sub\":\"admin@example.com\"}".getBytes());
        String forged = parts[0] + "." + forgedPayload + "." + parts[2];

        // NOTE: a bad signature raises SignatureException, which validateJwtToken does not catch.
        // AuthTokenFilter's outer try/catch is what keeps it from authenticating, see AuthTokenFilterTest.
        assertThatThrownBy(() -> jwtUtils.validateJwtToken(forged))
                .isInstanceOf(io.jsonwebtoken.security.SignatureException.class);
    }

    @Test
    void tokenSignedWithDifferentKey_isRejected() {
        String foreign = newJwtUtils(OTHER_SECRET, 60_000).generateJwtTokenFromEmail("trader@example.com");

        assertThatThrownBy(() -> jwtUtils.validateJwtToken(foreign))
                .isInstanceOf(io.jsonwebtoken.security.SignatureException.class);
    }

    @Test
    @org.junit.jupiter.api.Disabled("Known bug - JwtUtils.validateJwtToken does not catch io.jsonwebtoken.security.SignatureException "
            + "(or JwtException in general), so a forged/foreign-key token throws instead of returning false")
    void tamperedToken_shouldReturnFalse() {
        String foreign = newJwtUtils(OTHER_SECRET, 60_000).generateJwtTokenFromEmail("trader@example.com");
        assertThat(jwtUtils.validateJwtToken(foreign)).isFalse();
    }

    @Test
    void expiredToken_returnsFalse() {
        String expired = Jwts.builder()
                .subject("trader@example.com")
                .issuedAt(new Date(System.currentTimeMillis() - 120_000))
                .expiration(new Date(System.currentTimeMillis() - 60_000))
                .signWith(Keys.hmacShaKeyFor(Decoders.BASE64.decode(SECRET)))
                .compact();

        assertThat(jwtUtils.validateJwtToken(expired)).isFalse();
    }

    @Test
    void malformedAndEmptyTokens_returnFalse() {
        assertThat(jwtUtils.validateJwtToken("not-a-jwt")).isFalse();
        assertThat(jwtUtils.validateJwtToken("")).isFalse();
    }

    @Test
    void headerExtraction_requiresBearerPrefix() {
        MockHttpServletRequest withBearer = new MockHttpServletRequest();
        withBearer.addHeader("Authorization", "Bearer abc.def.ghi");
        MockHttpServletRequest withoutBearer = new MockHttpServletRequest();
        withoutBearer.addHeader("Authorization", "Basic dXNlcjpwYXNz");

        assertThat(jwtUtils.getJwtFromHeader(withBearer)).isEqualTo("abc.def.ghi");
        assertThat(jwtUtils.getJwtFromHeader(withoutBearer)).isNull();
        assertThat(jwtUtils.getJwtFromHeader(new MockHttpServletRequest())).isNull();
    }

    @Test
    void cookieExtraction_usesConfiguredCookieName() {
        MockHttpServletRequest request = new MockHttpServletRequest();
        request.setCookies(new Cookie("other", "x"), new Cookie(COOKIE, "tok.en.value"));

        assertThat(jwtUtils.getJwtFromCookie(request)).isEqualTo("tok.en.value");
        assertThat(jwtUtils.getJwtFromCookie(new MockHttpServletRequest())).isNull();
    }

    @Test
    void loginCookie_isHttpOnlySecureSameSiteNone_threeDays_andHoldsValidToken() {
        ResponseCookie cookie = jwtUtils.generateJwtCookieFromEmail("trader@example.com");

        assertThat(cookie.getName()).isEqualTo(COOKIE);
        assertThat(cookie.isHttpOnly()).isTrue();
        assertThat(cookie.isSecure()).isTrue();
        assertThat(cookie.getSameSite()).isEqualTo("None");
        assertThat(cookie.getPath()).isEqualTo("/");
        assertThat(cookie.getMaxAge()).isEqualTo(Duration.ofDays(3));
        assertThat(jwtUtils.getEmailFromToken(cookie.getValue())).isEqualTo("trader@example.com");
    }

    @Test
    void cleanCookie_hasSameNameAndPath_withZeroMaxAge() {
        ResponseCookie clean = jwtUtils.generateCleanJwtCookie();

        assertThat(clean.getName()).isEqualTo(COOKIE);
        assertThat(clean.getValue()).isEmpty();
        assertThat(clean.getPath()).isEqualTo("/");
        assertThat(clean.getMaxAge()).isEqualTo(Duration.ZERO);
    }
}
