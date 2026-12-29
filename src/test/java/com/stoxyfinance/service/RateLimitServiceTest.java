package com.stoxyfinance.service;

import io.github.bucket4j.BucketConfiguration;
import io.github.bucket4j.distributed.BucketProxy;
import io.github.bucket4j.redis.lettuce.cas.LettuceBasedProxyManager;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.mockito.ArgumentCaptor;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.function.Supplier;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class RateLimitServiceTest {

    @Mock private LettuceBasedProxyManager<byte[]> proxyManager;
    @Mock private BucketProxy bucket;

    @InjectMocks
    private RateLimitService rateLimitService;

    @ParameterizedTest(name = "{0} gets capacity {1} per {2} minutes")
    @CsvSource({
            "/api/auth/login, 5, 1",
            "/api/stocks/analyze, 5, 180",
            "/api/stocks/search, 100, 1"
    })
    @SuppressWarnings("unchecked")
    void requestTypeSelectsMatchingBucketConfiguration(String requestType, long capacity, long refillMinutes) {
        when(proxyManager.getProxy(any(byte[].class), any(Supplier.class))).thenReturn(bucket);
        when(bucket.tryConsume(1)).thenReturn(true);

        rateLimitService.isRequestAllowed("10.0.0.1", requestType);

        ArgumentCaptor<byte[]> key = ArgumentCaptor.forClass(byte[].class);
        ArgumentCaptor<Supplier<BucketConfiguration>> config = ArgumentCaptor.forClass(Supplier.class);
        verify(proxyManager).getProxy(key.capture(), config.capture());
        assertThat(new String(key.getValue(), StandardCharsets.UTF_8)).isEqualTo("10.0.0.1:" + requestType);
        var bandwidth = config.getValue().get().getBandwidths()[0];
        assertThat(bandwidth.getCapacity()).isEqualTo(capacity);
        assertThat(bandwidth.getRefillTokens()).isEqualTo(capacity);
        assertThat(bandwidth.getRefillPeriodNanos()).isEqualTo(Duration.ofMinutes(refillMinutes).toNanos());
    }

    @Test
    @SuppressWarnings("unchecked")
    void returnsFalseWhenBucketIsExhausted() {
        when(proxyManager.getProxy(any(byte[].class), any(Supplier.class))).thenReturn(bucket);
        when(bucket.tryConsume(1)).thenReturn(false);

        assertThat(rateLimitService.isRequestAllowed("10.0.0.1", "/api/auth/login")).isFalse();
    }

    @Test
    @SuppressWarnings("unchecked")
    void returnsTrueWhileTokensRemain() {
        when(proxyManager.getProxy(any(byte[].class), any(Supplier.class))).thenReturn(bucket);
        when(bucket.tryConsume(1)).thenReturn(true);

        assertThat(rateLimitService.isRequestAllowed("10.0.0.1", "/api/indices")).isTrue();
    }
}
