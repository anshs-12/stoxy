package com.stoxyfinance.service;

import com.stoxyfinance.payload.HealthResponseDTO;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.boot.actuate.health.Health;
import org.springframework.boot.actuate.health.HealthEndpoint;
import org.springframework.boot.actuate.health.Status;
import org.springframework.test.util.ReflectionTestUtils;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class HealthServiceImplTest {

    @Mock private HealthEndpoint healthEndpoint;

    @InjectMocks
    private HealthServiceImpl healthService;

    @BeforeEach
    void setUp() {
        ReflectionTestUtils.setField(healthService, "commit", "abc1234");
        ReflectionTestUtils.setField(healthService, "version", "1.2.0");
        ReflectionTestUtils.setField(healthService, "environment", "prod");
    }

    @Test
    void reportsOverallAndDependencyStatusWithBuildInfo() {
        when(healthEndpoint.health()).thenReturn(Health.up().build());
        when(healthEndpoint.healthForPath("db")).thenReturn(Health.up().build());
        when(healthEndpoint.healthForPath("redis")).thenReturn(Health.down().build());

        HealthResponseDTO dto = healthService.getHealth();

        assertThat(dto.getStatus()).isEqualTo("UP");
        assertThat(dto.getDatabase()).isEqualTo("UP");
        assertThat(dto.getRedis()).isEqualTo("DOWN");
        assertThat(dto.getApplication()).isEqualTo("stoxy-finance");
        assertThat(dto.getVersion()).isEqualTo("1.2.0");
        assertThat(dto.getCommit()).isEqualTo("abc1234");
        assertThat(dto.getEnvironment()).isEqualTo("prod");
        assertThat(dto.getTimestamp()).isNotNull();
    }

    @Test
    void missingDependencyIndicatorIsReportedAsUnknown() {
        when(healthEndpoint.health()).thenReturn(Health.status(Status.OUT_OF_SERVICE).build());
        when(healthEndpoint.healthForPath("db")).thenReturn(null);
        when(healthEndpoint.healthForPath("redis")).thenReturn(null);

        HealthResponseDTO dto = healthService.getHealth();

        assertThat(dto.getStatus()).isEqualTo("OUT_OF_SERVICE");
        assertThat(dto.getDatabase()).isEqualTo("UNKNOWN");
        assertThat(dto.getRedis()).isEqualTo("UNKNOWN");
    }
}
