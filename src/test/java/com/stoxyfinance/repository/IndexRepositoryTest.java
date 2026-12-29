package com.stoxyfinance.repository;

import com.stoxyfinance.model.MarketIndex;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.jdbc.AutoConfigureTestDatabase;
import org.springframework.boot.test.autoconfigure.orm.jpa.DataJpaTest;
import org.springframework.test.context.ActiveProfiles;

import java.util.stream.IntStream;

import static org.assertj.core.api.Assertions.assertThat;

@DataJpaTest
@ActiveProfiles("test")
@AutoConfigureTestDatabase(replace = AutoConfigureTestDatabase.Replace.NONE)
class IndexRepositoryTest {

    @Autowired
    private IndexRepository indexRepository;

    private MarketIndex index(String name, String symbol, int priority, String exchange) {
        return MarketIndex.builder().indexName(name).indexSymbol(symbol).indexPriority(priority)
                .segment("INDEX").exchange(exchange).upstoxInstrumentKey(exchange + "_INDEX|" + name).build();
    }

    @Test
    void searchIndicesMatchesNameSymbolAndExchangeIgnoringCase() {
        indexRepository.save(index("Nifty 50", "NIFTY", 1, "NSE"));
        indexRepository.save(index("Nifty Bank", "BANKNIFTY", 2, "NSE"));
        indexRepository.save(index("Sensex", "SENSEX", 3, "BSE"));

        assertThat(indexRepository.searchIndices("NIFTY")).hasSize(2);
        assertThat(indexRepository.searchIndices("bank")).extracting(MarketIndex::getIndexSymbol).containsExactly("BANKNIFTY");
        assertThat(indexRepository.searchIndices("bse")).extracting(MarketIndex::getIndexSymbol).containsExactly("SENSEX");
    }

    @Test
    void findTop15ByPriorityReturnsOnlyFifteenSortedAscending() {
        IntStream.rangeClosed(1, 20).map(i -> 21 - i)
                .forEach(p -> indexRepository.save(index("Index " + p, "SYM" + p, p, "NSE")));

        var top = indexRepository.findTop15ByOrderByIndexPriorityAsc();

        assertThat(top).hasSize(15);
        assertThat(top).extracting(MarketIndex::getIndexPriority).isSorted().startsWith(1).endsWith(15);
    }

    @Test
    void findByUpstoxInstrumentKeyFindsTheIndex() {
        indexRepository.save(index("Nifty 50", "NIFTY", 1, "NSE"));

        assertThat(indexRepository.findByUpstoxInstrumentKey("NSE_INDEX|Nifty 50")).isPresent();
        assertThat(indexRepository.findByUpstoxInstrumentKey("NSE_INDEX|Nope")).isEmpty();
    }
}
