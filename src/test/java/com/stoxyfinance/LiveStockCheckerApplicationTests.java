package com.stoxyfinance;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.boot.test.context.SpringBootTest;

/**
 * Full application boot. Needs the real Postgres/Redis/Groq/Qdrant environment,
 * so it only runs when those variables are present (e.g. locally with a filled .env),
 * not in CI. Everything else in src/test runs without external services.
 */
@SpringBootTest
@EnabledIfEnvironmentVariable(named = "database_url", matches = ".+")
class LiveStockCheckerApplicationTests {

	@Test
	void contextLoads() {
	}

}
