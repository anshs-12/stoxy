package com.stoxyfinance.service.stock;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.stoxyfinance.exceptions.UpstoxFeedException;
import com.stoxyfinance.model.Company;
import com.stoxyfinance.model.Stock;
import com.stoxyfinance.model.StockFinancials;
import com.stoxyfinance.payload.StockPayload.StockSearchDTO;
import com.stoxyfinance.repository.CompanyRepository;
import com.stoxyfinance.repository.StockFinancialsRepository;
import com.stoxyfinance.repository.StockRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Answers;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.web.client.RestClient;

import java.util.Optional;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class StockDBServiceTest {

    private static final String SEARCH = """
            {"status":"success","data":[
              {"isin":"INE009A01021","trading_symbol":"INFY","short_name":"Infosys","name":"INFOSYS LTD","exchange":"NSE","instrument_key":"NSE_EQ|INE009A01021"},
              {"isin":"INE009A01021","trading_symbol":"INFY","short_name":"Infosys","name":"INFOSYS LTD","exchange":"BSE","instrument_key":"BSE_EQ|INE009A01021"}
            ]}
            """;
    private static final String PROFILE = """
            {"status":"success","data":{"company_profile":"IT services","sector":"IT","sector_market_cap_inr":{"formatted":"10L Cr"}}}
            """;
    private static final String RATIOS = """
            {"data":[
              {"name":"P/E","company_value":"24.5","sector_value":"30"},
              {"name":"ROE","company_value":"31.2%","sector_value":"18%"}
            ]}
            """;

    @Mock private StockRepository stockRepository;
    @Mock private CompanyRepository companyRepository;
    @Mock private StockFinancialsRepository stockFinancialsRepository;
    @Mock(answer = Answers.RETURNS_DEEP_STUBS) private RestClient restClient;

    private StockDBService stockDBService;

    private final StockSearchDTO request = StockSearchDTO.builder().stockSymbol("INFY").companyName("Infosys Ltd")
            .instrumentKey("NSE_EQ|INE009A01021").isin("INE009A01021").build();

    @BeforeEach
    void setUp() {
        stockDBService = new StockDBService(stockRepository, companyRepository, stockFinancialsRepository,
                restClient, new ObjectMapper());
    }

    private void stubUpstox(String search, String profile, String ratios) {
        when(restClient.get().uri(eq("/v2/instruments/search?query={isIn}"), any(Object[].class)).retrieve().body(String.class)).thenReturn(search);
        when(restClient.get().uri(eq("v2/fundamentals/{ISIN}/profile"), any(Object[].class)).retrieve().body(String.class)).thenReturn(profile);
        when(restClient.get().uri(eq("v2/fundamentals/{isin}/key-ratios"), any(Object[].class)).retrieve().body(String.class)).thenReturn(ratios);
        when(companyRepository.save(any(Company.class))).thenAnswer(inv -> inv.getArgument(0));
        when(stockFinancialsRepository.save(any(StockFinancials.class))).thenAnswer(inv -> inv.getArgument(0));
    }

    @Test
    void savesEveryExchangeListingAndReturnsTheRequestedOne() {
        stubUpstox(SEARCH, PROFILE, RATIOS);
        when(stockRepository.findByUpstoxInstrumentKey(any())).thenReturn(Optional.empty());

        Stock result = stockDBService.saveAllStockExchanges(request);

        assertThat(result.getUpstoxInstrumentKey()).isEqualTo("NSE_EQ|INE009A01021");
        assertThat(result.getSegment()).isEqualTo("EQ");
        assertThat(result.getCompany().getSector()).isEqualTo("IT");
        assertThat(result.getCompany().getCompanyName()).isEqualTo("Infosys Ltd");
        assertThat(result.getStockFinancials().getPe()).isEqualTo(24.5);
        assertThat(result.getStockFinancials().getRoe()).isEqualTo(31.2);
        assertThat(result.getStockFinancials().getSectorRoe()).isEqualTo(18.0);
        ArgumentCaptor<Stock> saved = ArgumentCaptor.forClass(Stock.class);
        verify(stockRepository, times(2)).save(saved.capture());
        assertThat(saved.getAllValues()).extracting(Stock::getExchange).containsExactly("NSE", "BSE");
    }

    @Test
    void skipsListingsAlreadyInDatabase() {
        stubUpstox(SEARCH, PROFILE, RATIOS);
        when(stockRepository.findByUpstoxInstrumentKey("NSE_EQ|INE009A01021")).thenReturn(Optional.empty());
        when(stockRepository.findByUpstoxInstrumentKey("BSE_EQ|INE009A01021")).thenReturn(Optional.of(new Stock()));

        stockDBService.saveAllStockExchanges(request);

        verify(stockRepository, times(1)).save(any(Stock.class));
    }

    @Test
    void throwsWhenRequestedInstrumentIsNotInSearchResults() {
        stubUpstox("{\"status\":\"success\",\"data\":[]}", PROFILE, RATIOS);

        assertThatThrownBy(() -> stockDBService.saveAllStockExchanges(request))
                .isInstanceOf(UpstoxFeedException.class)
                .hasMessageContaining("INFY");
    }
}
