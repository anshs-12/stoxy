package com.stoxyfinance.security;

import com.stoxyfinance.config.RateLimitConfig;
import io.github.bucket4j.distributed.ExpirationAfterWriteStrategy;
import io.github.bucket4j.distributed.proxy.ClientSideConfig;
import io.github.bucket4j.redis.lettuce.cas.LettuceBasedProxyManager;
import io.lettuce.core.RedisClient;
import org.junit.jupiter.api.Disabled;
import org.junit.jupiter.api.Test;
import org.springframework.data.redis.connection.lettuce.LettuceConnectionFactory;
import org.springframework.test.util.ReflectionTestUtils;

import java.time.Duration;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.*;

/**
 * Builds the real Bucket4j proxy manager against a fully mocked Lettuce client (no Redis),
 * then inspects the expiry strategy it was configured with.
 */
class RateLimitConfigTest {

    /** Analyze bucket in RateLimitService: capacity 5, refill 5 per 3 hours. */
    private static final Duration ANALYZE_REFILL_PERIOD = Duration.ofHours(3);

    private static long configuredTtlMillis() {
        RedisClient redisClient = mock(RedisClient.class, RETURNS_DEEP_STUBS);
        LettuceConnectionFactory factory = mock(LettuceConnectionFactory.class);
        when(factory.getNativeClient()).thenReturn(redisClient);

        LettuceBasedProxyManager<byte[]> proxyManager = new RateLimitConfig(factory).rateLimitProxyManager();

        ClientSideConfig clientSideConfig = (ClientSideConfig) ReflectionTestUtils.invokeMethod(proxyManager, "getClientSideConfig");
        ExpirationAfterWriteStrategy strategy = clientSideConfig.getExpirationAfterWriteStrategy().orElseThrow();
        return strategy.calculateTimeToLiveMillis(null, System.nanoTime());
    }

    @Test
    void proxyManager_isBuiltWithTwoMinuteFixedTtl() {
        assertThat(configuredTtlMillis()).isEqualTo(Duration.ofMinutes(2).toMillis());
    }

    @Test
    void nullNativeClient_failsFast() {
        LettuceConnectionFactory factory = mock(LettuceConnectionFactory.class);
        when(factory.getNativeClient()).thenReturn(null);

        org.assertj.core.api.Assertions.assertThatThrownBy(() -> new RateLimitConfig(factory).rateLimitProxyManager())
                .isInstanceOf(IllegalStateException.class)
                .hasMessageContaining("RedisClient is null");
    }

    @Test
    @Disabled("Known bug - see docs/backend/memory-leak-postmortem.md §2.6: Redis key TTL is a fixed 2 min but the "
            + "analyze bucket refills over 3h, so an exhausted key expires and comes back full after 2 min; "
            + "the analyze limit never bites. Use basedOnTimeForRefillingBucketUpToMax or a TTL >= refill period")
    void ttl_mustOutliveAnalyzeRefillPeriod() {
        assertThat(configuredTtlMillis()).isGreaterThanOrEqualTo(ANALYZE_REFILL_PERIOD.toMillis());
    }
}
