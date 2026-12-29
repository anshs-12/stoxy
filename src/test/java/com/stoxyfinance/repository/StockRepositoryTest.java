package com.stoxyfinance.repository;

import com.stoxyfinance.model.Stock;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.jdbc.AutoConfigureTestDatabase;
import org.springframework.boot.test.autoconfigure.orm.jpa.DataJpaTest;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.test.context.ActiveProfiles;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

@DataJpaTest
@ActiveProfiles("test")
@AutoConfigureTestDatabase(replace = AutoConfigureTestDatabase.Replace.NONE)
class StockRepositoryTest {

    @Autowired
    private StockRepository stockRepository;

    @BeforeEach
    void seed() {
        stockRepository.save(stock("RELIANCE", "Reliance Industries", "NSE_EQ|INE002A01018"));
        stockRepository.save(stock("TCS", "Tata Consultancy Services", "NSE_EQ|INE467B01029"));
        stockRepository.save(stock("TATAMOTORS", "Tata Motors", "NSE_EQ|INE155A01022"));
    }

    static Stock stock(String symbol, String name, String key) {
        return Stock.builder().stockSymbol(symbol).stockName(name).upstoxInstrumentKey(key)
                .exchange("NSE").segment("NSE_EQ").build();
    }

    @Test
    void searchStocksMatchesPartOfTheNameIgnoringCase() {
        assertThat(stockRepository.searchStocks("tata"))
                .extracting(Stock::getStockSymbol)
                .containsExactlyInAnyOrder("TCS", "TATAMOTORS");
    }

    @Test
    void searchStocksMatchesTheSymbolIgnoringCase() {
        assertThat(stockRepository.searchStocks("relia"))
                .extracting(Stock::getStockSymbol)
                .containsExactly("RELIANCE");
    }

    @Test
    void searchStocksReturnsEmptyListWhenNothingMatches() {
        assertThat(stockRepository.searchStocks("zzz")).isEmpty();
    }

    @Test
    void findByUpstoxInstrumentKeyReturnsTheExactStock() {
        assertThat(stockRepository.findByUpstoxInstrumentKey("NSE_EQ|INE467B01029"))
                .get().extracting(Stock::getStockSymbol).isEqualTo("TCS");
        assertThat(stockRepository.findByUpstoxInstrumentKey("NSE_EQ|missing")).isEmpty();
    }

    @Test
    void duplicateInstrumentKeyIsRejectedByTheDatabase() {
        assertThatThrownBy(() -> stockRepository.saveAndFlush(stock("DUP", "Duplicate", "NSE_EQ|INE002A01018")))
                .isInstanceOf(DataIntegrityViolationException.class);
    }
}
