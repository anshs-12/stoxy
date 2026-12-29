package com.stoxyfinance.repository;

import com.stoxyfinance.model.OAuth2Provider;
import com.stoxyfinance.model.Portfolio;
import com.stoxyfinance.model.PortfolioStock;
import com.stoxyfinance.model.PortfolioTransaction;
import com.stoxyfinance.model.Stock;
import com.stoxyfinance.model.TransactionType;
import com.stoxyfinance.model.User;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.jdbc.AutoConfigureTestDatabase;
import org.springframework.boot.test.autoconfigure.orm.jpa.DataJpaTest;
import org.springframework.test.context.ActiveProfiles;

import java.math.BigDecimal;
import java.time.LocalDateTime;

import static org.assertj.core.api.Assertions.assertThat;

@DataJpaTest
@ActiveProfiles("test")
@AutoConfigureTestDatabase(replace = AutoConfigureTestDatabase.Replace.NONE)
class PortfolioRepositoryTest {

    @Autowired private UserRepository userRepository;
    @Autowired private StockRepository stockRepository;
    @Autowired private PortfolioRepository portfolioRepository;
    @Autowired private PortfolioStockRepository portfolioStockRepository;
    @Autowired private PortfolioTransactionRepository transactionRepository;

    private User user;
    private Portfolio portfolio;
    private Stock tcs;
    private Stock infy;

    @BeforeEach
    void seed() {
        user = userRepository.save(User.builder().name("Alice").userMailId("alice@example.com").authProvider(OAuth2Provider.GOOGLE).build());
        portfolio = portfolioRepository.save(Portfolio.builder().user(user).createdAt(LocalDateTime.now()).build());
        tcs = stockRepository.save(StockRepositoryTest.stock("TCS", "Tata Consultancy Services", "NSE_EQ|TCS"));
        infy = stockRepository.save(StockRepositoryTest.stock("INFY", "Infosys", "NSE_EQ|INFY"));
    }

    @Test
    void findByUserReturnsTheUsersPortfolio() {
        User other = userRepository.save(User.builder().name("Bob").userMailId("bob@example.com").authProvider(OAuth2Provider.GOOGLE).build());

        assertThat(portfolioRepository.findByUser(user)).get().extracting(Portfolio::getId).isEqualTo(portfolio.getId());
        assertThat(portfolioRepository.findByUser(other)).isEmpty();
    }

    @Test
    void portfolioStockLookupByInstrumentKeyFindsTheHolding() {
        portfolioStockRepository.save(PortfolioStock.builder().portfolio(portfolio).stock(tcs).totalQuantity(5).avgBuyPrice(new BigDecimal("3500.00")).build());
        portfolioStockRepository.save(PortfolioStock.builder().portfolio(portfolio).stock(infy).totalQuantity(2).avgBuyPrice(new BigDecimal("1500.00")).build());

        assertThat(portfolioStockRepository.findByPortfolio(portfolio)).hasSize(2);
        assertThat(portfolioStockRepository.findByPortfolioAndStock_upstoxInstrumentKey(portfolio, "NSE_EQ|TCS"))
                .get().extracting(PortfolioStock::getTotalQuantity).isEqualTo(5);
        assertThat(portfolioStockRepository.findByPortfolioAndStock_upstoxInstrumentKey(portfolio, "NSE_EQ|WIPRO")).isEmpty();
    }

    @Test
    void transactionsAreReturnedNewestFirst() {
        LocalDateTime now = LocalDateTime.now().withNano(0);
        transactionRepository.save(tx("TCS", TransactionType.BUY, now.minusDays(2)));
        transactionRepository.save(tx("INFY", TransactionType.BUY, now));
        transactionRepository.save(tx("TCS", TransactionType.SELL, now.minusDays(1)));

        assertThat(transactionRepository.findByPortfolioOrderByTransactionAtDesc(portfolio))
                .extracting(PortfolioTransaction::getTransactionAt)
                .containsExactly(now, now.minusDays(1), now.minusDays(2));
    }

    @Test
    void transactionsCanBeFilteredBySymbolAndTypeIsStoredAsText() {
        transactionRepository.save(tx("TCS", TransactionType.BUY, LocalDateTime.now()));
        transactionRepository.save(tx("TCS", TransactionType.SELL, LocalDateTime.now()));
        transactionRepository.save(tx("INFY", TransactionType.BUY, LocalDateTime.now()));

        assertThat(transactionRepository.findByPortfolioAndStockSymbol(portfolio, "TCS"))
                .extracting(PortfolioTransaction::getType)
                .containsExactlyInAnyOrder(TransactionType.BUY, TransactionType.SELL);
    }

    private PortfolioTransaction tx(String symbol, TransactionType type, LocalDateTime at) {
        return PortfolioTransaction.builder().portfolio(portfolio).stockSymbol(symbol).instrumentKey("NSE_EQ|" + symbol)
                .quantity(1).price(new BigDecimal("100.00")).type(type).transactionAt(at).build();
    }
}
