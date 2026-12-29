package com.stoxyfinance.mapper;

import com.stoxyfinance.model.MarketIndex;
import com.stoxyfinance.model.Portfolio;
import com.stoxyfinance.model.PortfolioTransaction;
import com.stoxyfinance.model.TransactionType;
import com.stoxyfinance.payload.IndexPayload.IndexMetadataDTO;
import com.stoxyfinance.payload.IndexPayload.IndexSearchDTO;
import com.stoxyfinance.payload.PortfolioPayload.TransactionResponseDTO;
import org.junit.jupiter.api.Test;
import org.mapstruct.factory.Mappers;

import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;

class IndexAndPortfolioMapperTest {

    private final IndexSearchMapper indexSearchMapper = Mappers.getMapper(IndexSearchMapper.class);
    private final IndexMetadataMapper indexMetadataMapper = Mappers.getMapper(IndexMetadataMapper.class);
    private final PortfolioTransactionMapper transactionMapper = Mappers.getMapper(PortfolioTransactionMapper.class);

    private final MarketIndex nifty = MarketIndex.builder().serialId(1L).indexName("Nifty 50").indexSymbol("NIFTY")
            .exchange("NSE").segment("INDEX").upstoxInstrumentKey("NSE_INDEX|Nifty 50").indexPriority(1)
            .numberOfConstituents(50).launchDate("1996-04-22").baseDate("1995-11-03").methodology("Free float")
            .description("Top 50").isActive(true).build();

    @Test
    void indexSearchMapperRenamesUpstoxInstrumentKeyToInstrumentKey() {
        IndexSearchDTO dto = indexSearchMapper.toIndexSearchDTO(nifty);

        assertThat(dto).isEqualTo(new IndexSearchDTO("Nifty 50", "NIFTY", "NSE", "INDEX", "NSE_INDEX|Nifty 50"));
    }

    @Test
    void indexSearchMapperMapsListsAndNulls() {
        assertThat(indexSearchMapper.toIndexSearchDTO(List.of(nifty))).extracting(IndexSearchDTO::getInstrumentKey).containsExactly("NSE_INDEX|Nifty 50");
        assertThat(indexSearchMapper.toIndexSearchDTO((MarketIndex) null)).isNull();
    }

    @Test
    void indexMetadataMapperCopiesAllMetadataFields() {
        IndexMetadataDTO dto = indexMetadataMapper.toIndexMetadataDTO(nifty);

        assertThat(dto).isEqualTo(new IndexMetadataDTO(1, 50, "1996-04-22", "1995-11-03", "Free float", "Top 50", true));
    }

    @Test
    void transactionMapperFlattensPortfolioIdAndWritesTypeAsString() {
        LocalDateTime at = LocalDateTime.of(2026, 1, 2, 10, 15);
        PortfolioTransaction tx = PortfolioTransaction.builder().portfolio(Portfolio.builder().id(7L).build())
                .stockSymbol("TCS").quantity(3).price(new BigDecimal("3500.25")).type(TransactionType.SELL).transactionAt(at).build();

        TransactionResponseDTO dto = transactionMapper.toResponseDTO(tx);

        assertThat(dto).isEqualTo(new TransactionResponseDTO(7L, "TCS", 3, new BigDecimal("3500.25"), "SELL", at));
    }

    @Test
    void transactionMapperHandlesMissingPortfolioAndEmptyList() {
        TransactionResponseDTO dto = transactionMapper.toResponseDTO(PortfolioTransaction.builder().stockSymbol("TCS").build());

        assertThat(dto.getPortfolioId()).isNull();
        assertThat(dto.getType()).isNull();
        assertThat(transactionMapper.toResponseDTOList(List.of())).isEmpty();
    }
}
