package com.stoxyfinance.repository;

import com.stoxyfinance.model.OAuth2Provider;
import com.stoxyfinance.model.Stock;
import com.stoxyfinance.model.User;
import com.stoxyfinance.model.Watchlist;
import com.stoxyfinance.model.WatchlistStock;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.jdbc.AutoConfigureTestDatabase;
import org.springframework.boot.test.autoconfigure.orm.jpa.DataJpaTest;
import org.springframework.boot.test.autoconfigure.orm.jpa.TestEntityManager;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.test.context.ActiveProfiles;

import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.util.ArrayList;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

@DataJpaTest
@ActiveProfiles("test")
@AutoConfigureTestDatabase(replace = AutoConfigureTestDatabase.Replace.NONE)
class UserAndWatchlistRepositoryTest {

    @Autowired private UserRepository userRepository;
    @Autowired private WatchlistRepository watchlistRepository;
    @Autowired private WatchlistStockRepository watchlistStockRepository;
    @Autowired private StockRepository stockRepository;
    @Autowired private TestEntityManager em;

    private User alice;
    private User bob;
    private Stock tcs;

    @BeforeEach
    void seed() {
        alice = userRepository.save(User.builder().name("Alice").userMailId("alice@example.com").authProvider(OAuth2Provider.GOOGLE).build());
        bob = userRepository.save(User.builder().name("Bob").userMailId("bob@example.com").authProvider(OAuth2Provider.GOOGLE).build());
        tcs = stockRepository.save(StockRepositoryTest.stock("TCS", "Tata Consultancy Services", "NSE_EQ|TCS"));
    }

    private Watchlist watchlist(String name, User owner) {
        return watchlistRepository.save(Watchlist.builder().name(name).user(owner)
                .createdAt(LocalDateTime.now()).watchlistStockList(new ArrayList<>()).build());
    }

    @Test
    void findByUserMailIdFindsTheUserByEmail() {
        assertThat(userRepository.findByUserMailId("alice@example.com")).get().extracting(User::getName).isEqualTo("Alice");
        assertThat(userRepository.findByUserMailId("nobody@example.com")).isEmpty();
    }

    @Test
    void duplicateEmailIsRejectedByTheDatabase() {
        assertThatThrownBy(() -> userRepository.saveAndFlush(
                User.builder().name("Alice 2").userMailId("alice@example.com").authProvider(OAuth2Provider.X).build()))
                .isInstanceOf(DataIntegrityViolationException.class);
    }

    @Test
    void existsByNameAndUserIsScopedToTheOwner() {
        watchlist("Tech", alice);

        assertThat(watchlistRepository.existsByNameAndUser("Tech", alice)).isTrue();
        assertThat(watchlistRepository.existsByNameAndUser("Tech", bob)).isFalse();
        assertThat(watchlistRepository.existsByName("Tech")).isTrue();
    }

    @Test
    void findByUserReturnsOnlyThatUsersWatchlists() {
        watchlist("Tech", alice);
        watchlist("Banks", alice);
        watchlist("Pharma", bob);

        assertThat(watchlistRepository.findByUser(alice)).extracting(Watchlist::getName).containsExactlyInAnyOrder("Tech", "Banks");
    }

    @Test
    void findByIdAndUserMailIdDoesNotReturnSomeoneElsesWatchlist() {
        Watchlist tech = watchlist("Tech", alice);

        assertThat(watchlistRepository.findByIdAndUser_UserMailId(tech.getId(), "alice@example.com")).isPresent();
        assertThat(watchlistRepository.findByIdAndUser_UserMailId(tech.getId(), "bob@example.com")).isEmpty();
    }

    @Test
    void watchlistStockExistsAndDeleteByInstrumentKeyWorkTogether() {
        Watchlist tech = watchlist("Tech", alice);
        watchlistStockRepository.save(WatchlistStock.builder().watchList(tech).stock(tcs)
                .priceAddedAt(new BigDecimal("3500.50")).addedAt(LocalDateTime.now()).build());

        assertThat(watchlistStockRepository.existsByWatchListAndStock(tech, tcs)).isTrue();
        assertThat(watchlistStockRepository.existsByWatchListAndStock_UpstoxInstrumentKey(tech, "NSE_EQ|TCS")).isTrue();

        watchlistStockRepository.deleteByWatchListAndStock_UpstoxInstrumentKey(tech, "NSE_EQ|TCS");
        em.flush();

        assertThat(watchlistStockRepository.existsByWatchListAndStock_UpstoxInstrumentKey(tech, "NSE_EQ|TCS")).isFalse();
    }

    @Test
    void deletingAWatchlistCascadesToItsStocks() {
        Watchlist tech = watchlist("Tech", alice);
        tech.getWatchlistStockList().add(WatchlistStock.builder().watchList(tech).stock(tcs)
                .priceAddedAt(BigDecimal.TEN).addedAt(LocalDateTime.now()).build());
        watchlistRepository.saveAndFlush(tech);
        assertThat(watchlistStockRepository.count()).isEqualTo(1);

        watchlistRepository.delete(tech);
        em.flush();

        assertThat(watchlistStockRepository.count()).isZero();
        assertThat(stockRepository.count()).isEqualTo(1);
    }
}
