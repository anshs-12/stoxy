package com.stoxyfinance.payload;

import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.time.Instant;

@Data
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class HealthResponseDTO {
    String status;
    String application;
    String version;
    String commit;
    String environment;
    Instant timestamp;

    private String database;
    private String redis;
}
