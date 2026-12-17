package com.stockChecker.live_stock_checker.service;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.stockChecker.live_stock_checker.exceptions.UpstoxFeedException;
import com.stockChecker.live_stock_checker.payload.ChartsPayload.CandleDataDTO;
import com.stockChecker.live_stock_checker.payload.MarketStatusResponse;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.web.client.RestClient;

import java.time.Duration;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.function.Supplier;

@Service
@RequiredArgsConstructor
@Slf4j
public class ChartServiceImpl implements ChartService {

    private static final ZoneId IST = ZoneId.of("Asia/Kolkata");
    private static final Duration HISTORY_TTL = Duration.ofMinutes(5);
    private static final Duration INTRADAY_TTL = Duration.ofSeconds(15);
    private static final int MAX_CACHE_ENTRIES = 256;

    private final MarketStatusService marketStatusService;
    private final RestClient restClient;
    private final ObjectMapper objectMapper;
    private final Map<String, CacheEntry> cache = new ConcurrentHashMap<>();

    @Override
    public List<CandleDataDTO> getHistoricalData(String instrumentKey, String unit, String interval,
                                                 String range, String fromDate, String toDate) {
        String safeToDate = isBlank(toDate) ? LocalDate.now(IST).toString() : toDate;
        String safeFromDate = isBlank(fromDate) ? calculateFromDate(range, safeToDate) : fromDate;
        String cacheKey = "history:" + instrumentKey + ":" + unit + ":" + interval + ":" + safeFromDate + ":" + safeToDate;

        return cached(cacheKey, HISTORY_TTL, () -> {
            JsonNode candles = fetchHistoricalCandles(instrumentKey, unit, interval, safeFromDate, safeToDate);
            return parseCandles(candles);
        });
    }

    @Override
    public List<CandleDataDTO> getIntradayData(String instrumentKey, String unit, String interval) {
        String cacheKey = "intraday:" + instrumentKey + ":" + unit + ":" + interval;

        return cached(cacheKey, INTRADAY_TTL, () -> {
            LocalDate fromDate = LocalDate.now(IST).minusDays(1);
            boolean isOpen = false;

            try {
                MarketStatusResponse status = marketStatusService.isMarketOpen();
                isOpen = Boolean.TRUE.equals(status.getIsOpen());
                if (!isBlank(status.getLastClosingDate())) {
                    fromDate = LocalDate.parse(status.getLastClosingDate());
                }
            } catch (Exception e) {
                log.warn("Could not resolve market status for chart ({}), defaulting to historical", e.getMessage());
            }

            JsonNode candles = isOpen
                    ? fetchIntradayCandles(instrumentKey, unit, interval)
                    : fetchHistoricalCandles(instrumentKey, unit, interval, fromDate.toString(), LocalDate.now(IST).toString());
            return parseCandles(candles);
        });
    }

    private List<CandleDataDTO> cached(String key, Duration ttl, Supplier<List<CandleDataDTO>> loader) {
        CacheEntry entry = cache.get(key);
        if (entry != null && !entry.isExpired()) {
            return entry.candles();
        }

        List<CandleDataDTO> candles = loader.get();
        if (candles == null) {
            candles = List.of();
        }
        cache.put(key, new CacheEntry(candles, System.currentTimeMillis() + ttl.toMillis()));

        if (cache.size() > MAX_CACHE_ENTRIES) {
            cache.entrySet().removeIf(e -> e.getValue().isExpired());
        }
        return candles;
    }

    private String calculateFromDate(String range, String toDate) {
        LocalDate end = LocalDate.parse(toDate);
        String safeRange = isBlank(range) ? "1M" : range.toUpperCase();
        return switch (safeRange) {
            case "1D" -> end.minusDays(1).toString();
            case "1W" -> end.minusWeeks(1).toString();
            case "1M" -> end.minusMonths(1).toString();
            case "3M" -> end.minusMonths(3).toString();
            case "6M" -> end.minusMonths(6).toString();
            case "1Y" -> end.minusYears(1).toString();
            case "3Y" -> end.minusYears(3).toString();
            case "5Y" -> end.minusYears(5).toString();
            case "10Y" -> end.minusYears(10).toString();
            default -> end.minusMonths(1).toString();
        };
    }

    private List<CandleDataDTO> parseCandles(JsonNode candles) {
        List<CandleDataDTO> candleList = new ArrayList<>();
        if (candles == null || !candles.isArray()) {
            return candleList;
        }

        for (int i = candles.size() - 1; i >= 0; i--) {
            JsonNode candle = candles.get(i);
            if (candle == null || candle.size() < 5) {
                continue;
            }
            candleList.add(CandleDataDTO.builder()
                    .date(candle.get(0).asText())
                    .open(candle.get(1).decimalValue())
                    .high(candle.get(2).decimalValue())
                    .low(candle.get(3).decimalValue())
                    .close(candle.get(4).decimalValue())
                    .volume(candle.size() > 5 ? candle.get(5).asLong(0) : 0L)
                    .build());
        }
        return candleList;
    }

    private JsonNode fetchHistoricalCandles(String instrumentKey, String unit, String interval,
                                            String fromDate, String toDate) {
        String response = restClient.get()
                .uri("v3/historical-candle/{instrumentKey}/{unit}/{interval}/{toDate}/{fromDate}",
                        instrumentKey, unit, interval, toDate, fromDate)
                .retrieve()
                .body(String.class);
        return readCandles(response, instrumentKey);
    }

    private JsonNode fetchIntradayCandles(String instrumentKey, String unit, String interval) {
        String response = restClient.get()
                .uri("v3/historical-candle/intraday/{instrumentKey}/{unit}/{interval}",
                        instrumentKey, unit, interval)
                .retrieve()
                .body(String.class);
        return readCandles(response, instrumentKey);
    }

    private JsonNode readCandles(String response, String instrumentKey) {
        try {
            JsonNode root = objectMapper.readTree(response);
            if (root.has("status") && !"success".equalsIgnoreCase(root.path("status").asText())) {
                throw new UpstoxFeedException("Failed to fetch candle data for: " + instrumentKey
                        + " - " + root.path("errors"));
            }
            return root.path("data").path("candles");
        } catch (JsonProcessingException ex) {
            throw new UpstoxFeedException("Failed to parse candle data for: " + instrumentKey);
        }
    }

    private static boolean isBlank(String value) {
        return value == null || value.isBlank();
    }

    private record CacheEntry(List<CandleDataDTO> candles, long expiresAt) {
        boolean isExpired() {
            return System.currentTimeMillis() > expiresAt;
        }
    }
}
