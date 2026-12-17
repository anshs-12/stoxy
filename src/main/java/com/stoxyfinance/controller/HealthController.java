package com.stoxyfinance.controller;

import com.stoxyfinance.payload.HealthResponseDTO;
import com.stoxyfinance.service.HealthService;
import com.stoxyfinance.service.HealthServiceImpl;
import lombok.RequiredArgsConstructor;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequiredArgsConstructor
@RequestMapping
public class HealthController {

    private final HealthService healthService;

    @GetMapping("/health")
    public ResponseEntity<HealthResponseDTO> getHealthStatus(){
        return ResponseEntity.ok(healthService.getHealth());
    }
}
