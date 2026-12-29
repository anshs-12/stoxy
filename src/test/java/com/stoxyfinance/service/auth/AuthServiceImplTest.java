package com.stoxyfinance.service.auth;

import com.stoxyfinance.model.OAuth2Provider;
import com.stoxyfinance.model.User;
import com.stoxyfinance.payload.UserInfoResponseDTO;
import com.stoxyfinance.repository.UserRepository;
import com.stoxyfinance.security.JWT.JwtUtils;
import jakarta.servlet.http.HttpServletRequest;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.util.Optional;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class AuthServiceImplTest {

    @Mock private UserRepository userRepository;
    @Mock private JwtUtils jwtUtils;
    @Mock private HttpServletRequest request;

    @InjectMocks
    private AuthServiceImpl authService;

    @Test
    void returnsUserProfileWithProviderAndTokenFromCookie() {
        when(userRepository.findByUserMailId("a@b.com")).thenReturn(Optional.of(
                User.builder().userMailId("a@b.com").name("Ansh").authProvider(OAuth2Provider.GOOGLE).build()));
        when(jwtUtils.getJwtFromCookie(request)).thenReturn("jwt-token");

        UserInfoResponseDTO dto = authService.getUserInfo("a@b.com");

        assertThat(dto.getUserEmailId()).isEqualTo("a@b.com");
        assertThat(dto.getUserName()).isEqualTo("Ansh");
        assertThat(dto.getProviderType()).isEqualTo("GOOGLE");
        assertThat(dto.getJwtToken()).isEqualTo("jwt-token");
    }

    @Test
    void unknownEmailThrowsWithoutReadingToken() {
        when(userRepository.findByUserMailId("ghost@b.com")).thenReturn(Optional.empty());

        assertThatThrownBy(() -> authService.getUserInfo("ghost@b.com"))
                .isInstanceOf(RuntimeException.class)
                .hasMessageContaining("exists");
        verifyNoInteractions(jwtUtils);
    }
}
