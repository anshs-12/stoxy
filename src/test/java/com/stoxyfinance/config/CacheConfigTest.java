package com.stoxyfinance.config;

import org.junit.jupiter.api.Test;
import org.springframework.data.redis.cache.RedisCacheConfiguration;
import org.springframework.data.redis.cache.RedisCacheManager;
import org.springframework.data.redis.connection.RedisConnectionFactory;

import java.time.Duration;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verifyNoInteractions;

class CacheConfigTest {

    private final RedisConnectionFactory connectionFactory = mock(RedisConnectionFactory.class);

    private Map<String, RedisCacheConfiguration> configs() {
        RedisCacheManager manager = (RedisCacheManager) new CacheConfig(connectionFactory).cacheManager();
        manager.afterPropertiesSet();
        return manager.getCacheConfigurations();
    }

    private static Duration ttl(RedisCacheConfiguration config) {
        return config.getTtlFunction().getTimeToLive("key", "value");
    }

    @Test
    void everyCacheNameUsedByServicesHasAnExplicitTtl() {
        assertThat(configs()).containsOnlyKeys(
                "indicesLive", "indicesWeekDayClosed", "indicesWeekendClosed",
                "stockLive", "stockWeekDayClosed", "stockWeekendClosed",
                "chartsIntradayLive", "chartsIntradayWeekDayClosed", "chartsIntradayWeekendClosed",
                "chartsHistoryLive", "chartsHistoryWeekDayClosed", "chartsHistoryWeekendClosed");
    }

    @Test
    void liveCachesExpireQuicklyAndClosedMarketCachesLiveUntilNextOpen() {
        Map<String, RedisCacheConfiguration> configs = configs();

        assertThat(ttl(configs.get("indicesLive"))).isEqualTo(Duration.ofSeconds(15));
        assertThat(ttl(configs.get("stockLive"))).isEqualTo(Duration.ofSeconds(15));
        assertThat(ttl(configs.get("chartsIntradayLive"))).isEqualTo(Duration.ofSeconds(60));
        assertThat(ttl(configs.get("stockWeekDayClosed"))).isEqualTo(Duration.ofMinutes(1065));
        assertThat(ttl(configs.get("chartsHistoryWeekendClosed"))).isEqualTo(Duration.ofMinutes(3945));
    }

    @Test
    void unknownCacheNamesFallBackToSixtySecondsInsteadOfLivingForever() {
        RedisCacheManager manager = (RedisCacheManager) new CacheConfig(connectionFactory).cacheManager();
        manager.afterPropertiesSet();

        var cache = (org.springframework.data.redis.cache.RedisCache) manager.getCache("somethingNew");

        assertThat(ttl(cache.getCacheConfiguration())).isEqualTo(Duration.ofSeconds(60));
        verifyNoInteractions(connectionFactory);
    }
}
