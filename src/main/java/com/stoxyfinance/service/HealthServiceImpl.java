package com.stoxyfinance.service;

import com.stoxyfinance.payload.HealthResponseDTO;
import lombok.RequiredArgsConstructor;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.actuate.health.HealthEndpoint;
import org.springframework.stereotype.Service;


import java.time.Instant;

@Service
@RequiredArgsConstructor
public class HealthServiceImpl implements HealthService {

    @Value("${git.commit.id.abbrev:unknown}")
    private String commit;

    @Value("${project.version:unknown}")
    private String version;

    @Value("${spring.profiles.active:default}")
    private String environment;

    private final HealthEndpoint healthEndpoint;


    public HealthResponseDTO getHealth() {

        String status = healthEndpoint.health()
                .getStatus()
                .getCode();

        String database = getDependencyStatus("db");

        String redis = getDependencyStatus("redis");

        return HealthResponseDTO.builder()
                .status(status)
                .database(database)
                .redis(redis)
                .application("stoxy-finance")
                .version(version)
                .commit(commit)
                .environment(environment)
                .timestamp(Instant.now())
                .build();
    }

    private String getDependencyStatus(String dependency) {
        var health = healthEndpoint.healthForPath(dependency);

        return health != null
                ? health.getStatus().getCode()
                : "UNKNOWN";
    }
}
