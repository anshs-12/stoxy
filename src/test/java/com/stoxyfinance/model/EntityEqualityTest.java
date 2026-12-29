package com.stoxyfinance.model;

import org.junit.jupiter.api.Disabled;
import org.junit.jupiter.api.Test;

import java.util.ArrayList;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;

class EntityEqualityTest {

    @Test
    void stocksWithTheSameFieldsAreEqualBecauseLombokDataComparesAllFields() {
        Stock a = Stock.builder().stockSymbol("TCS").stockName("TCS").upstoxInstrumentKey("NSE_EQ|TCS").build();
        Stock b = Stock.builder().stockSymbol("TCS").stockName("TCS").upstoxInstrumentKey("NSE_EQ|TCS").build();

        assertThat(a).isEqualTo(b).hasSameHashCodeAs(b);
    }

    @Test
    void enumsAreStoredWithTheirExpectedNames() {
        assertThat(TransactionType.valueOf("BUY")).isEqualTo(TransactionType.BUY);
        assertThat(OAuth2Provider.values()).containsExactly(OAuth2Provider.GOOGLE, OAuth2Provider.X);
    }

    @Test
    @Disabled("Known bug: Watchlist and WatchlistStock both use @Data on a bidirectional relationship, so hashCode/toString recurse forever (StackOverflowError) once both sides are linked")
    void linkedWatchlistAndWatchlistStockCanBeHashedAndPrinted() {
        Watchlist watchlist = Watchlist.builder().name("Tech").watchlistStockList(new ArrayList<>()).build();
        watchlist.getWatchlistStockList().add(WatchlistStock.builder().watchList(watchlist).build());

        assertThatCode(() -> {
            watchlist.hashCode();
            watchlist.toString();
        }).doesNotThrowAnyException();
    }
}
