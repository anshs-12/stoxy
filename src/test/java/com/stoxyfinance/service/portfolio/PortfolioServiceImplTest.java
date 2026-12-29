package com.stoxyfinance.service.portfolio;

import com.stoxyfinance.config.AuthUtils;
import com.stoxyfinance.exceptions.InsufficientQuantityException;
import com.stoxyfinance.exceptions.ResourceNotFoundException;
import com.stoxyfinance.exceptions.UpstoxFeedException;
import com.stoxyfinance.mapper.PortfolioTransactionMapper;
import com.stoxyfinance.model.Company;
import com.stoxyfinance.model.Portfolio;
import com.stoxyfinance.model.PortfolioStock;
import com.stoxyfinance.model.PortfolioTransaction;
import com.stoxyfinance.model.Stock;
import com.stoxyfinance.model.TransactionType;
import com.stoxyfinance.model.User;
import com.stoxyfinance.payload.MarketStatusResponse;
import com.stoxyfinance.payload.PortfolioPayload.BuyStockRequestDTO;
import com.stoxyfinance.payload.PortfolioPayload.BuyStockResponseDTO;
import com.stoxyfinance.payload.PortfolioPayload.PortfolioResponseDTO;
import com.stoxyfinance.payload.PortfolioPayload.SellStockRequestDTO;
import com.stoxyfinance.payload.PortfolioPayload.SellStockResponseDTO;
import com.stoxyfinance.payload.PortfolioPayload.TransactionResponseDTO;
import com.stoxyfinance.payload.StockPayload.StockSearchDTO;
import com.stoxyfinance.payload.WebsocketPayload.LtpcDataDTO;
import com.stoxyfinance.repository.PortfolioRepository;
import com.stoxyfinance.repository.PortfolioStockRepository;
import com.stoxyfinance.repository.PortfolioTransactionRepository;
import com.stoxyfinance.repository.StockRepository;
import com.stoxyfinance.service.MarketStatusService;
import com.stoxyfinance.service.stock.StockDBService;
import com.stoxyfinance.service.ticker.TickerService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.util.List;
import java.util.Map;
import java.util.Optional;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class PortfolioServiceImplTest {

    private static final String EMAIL = "trader@example.com";
    private static final String KEY = "NSE_EQ|INE009A01021";

    @Mock private StockRepository stockRepository;
    @Mock private PortfolioRepository portfolioRepository;
    @Mock private PortfolioStockRepository portfolioStockRepository;
    @Mock private PortfolioTransactionRepository portfolioTransactionRepository;
    @Mock private StockDBService stockDBService;
    @Mock private PDFService pdfService;
    @Mock private TickerService tickerService;
    @Mock private MarketStatusService marketStatusService;
    @Mock private PortfolioTransactionMapper transactionMapper;
    @Mock private AuthUtils authUtils;

    @InjectMocks
    private PortfolioServiceImpl portfolioService;

    private User user;
    private Portfolio portfolio;
    private Stock stock;

    @BeforeEach
    void setUp() {
        user = User.builder().userId(1L).userMailId(EMAIL).build();
        portfolio = Portfolio.builder().id(7L).user(user).build();
        stock = Stock.builder().stockSymbol("INFY").stockName("Infosys").upstoxInstrumentKey(KEY)
                .company(Company.builder().sector("IT").build()).build();
    }

    private void marketIsOpen(boolean open) {
        when(marketStatusService.isMarketOpen()).thenReturn(MarketStatusResponse.builder().isOpen(open).build());
    }

    private void livePrice(String price) {
        when(tickerService.getLiveLtpcData(List.of(KEY))).thenReturn(Map.of(KEY,
                LtpcDataDTO.builder().instrumentKey(KEY).lastTradedPrice(new BigDecimal(price)).build()));
    }

    private BuyStockRequestDTO buyRequest(int qty, String price) {
        return new BuyStockRequestDTO("INFY", qty, new BigDecimal(price), KEY, "INE009A01021");
    }

    private SellStockRequestDTO sellRequest(int qty, String price) {
        return new SellStockRequestDTO("INFY", qty, KEY, new BigDecimal(price));
    }

    @Test
    void buyIsRejectedWhenMarketIsClosed() {
        marketIsOpen(false);

        assertThatThrownBy(() -> portfolioService.buyStock(EMAIL, buyRequest(1, "100")))
                .isInstanceOf(IllegalStateException.class);
        verifyNoInteractions(portfolioRepository, tickerService);
    }

    @Test
    void firstBuyCreatesPortfolioPositionAndBuyTransactionAtLivePrice() {
        marketIsOpen(true);
        when(authUtils.getloggedInUser(EMAIL)).thenReturn(user);
        when(portfolioRepository.findByUser(user)).thenReturn(Optional.empty());
        when(portfolioRepository.save(any(Portfolio.class))).thenReturn(portfolio);
        when(stockRepository.findByUpstoxInstrumentKey(KEY)).thenReturn(Optional.of(stock));
        when(portfolioStockRepository.findByPortfolioAndStock_upstoxInstrumentKey(portfolio, KEY)).thenReturn(Optional.empty());
        livePrice("100.50");

        BuyStockResponseDTO response = portfolioService.buyStock(EMAIL, buyRequest(5, "100"));

        assertThat(response.getBuyPrice()).isEqualByComparingTo("100.50");
        assertThat(response.getQuantityBought()).isEqualTo(5);
        ArgumentCaptor<PortfolioStock> position = ArgumentCaptor.forClass(PortfolioStock.class);
        verify(portfolioStockRepository).save(position.capture());
        assertThat(position.getValue().getTotalQuantity()).isEqualTo(5);
        assertThat(position.getValue().getAvgBuyPrice()).isEqualByComparingTo("100.50");
        ArgumentCaptor<PortfolioTransaction> tx = ArgumentCaptor.forClass(PortfolioTransaction.class);
        verify(portfolioTransactionRepository).save(tx.capture());
        assertThat(tx.getValue().getType()).isEqualTo(TransactionType.BUY);
        assertThat(tx.getValue().getPortfolio()).isEqualTo(portfolio);
    }

    @Test
    void buyingMoreOfAnExistingPositionRecalculatesWeightedAveragePrice() {
        marketIsOpen(true);
        when(authUtils.getloggedInUser(EMAIL)).thenReturn(user);
        when(portfolioRepository.findByUser(user)).thenReturn(Optional.of(portfolio));
        when(stockRepository.findByUpstoxInstrumentKey(KEY)).thenReturn(Optional.of(stock));
        PortfolioStock existing = PortfolioStock.builder().totalQuantity(10).avgBuyPrice(new BigDecimal("100"))
                .portfolio(portfolio).stock(stock).build();
        when(portfolioStockRepository.findByPortfolioAndStock_upstoxInstrumentKey(portfolio, KEY)).thenReturn(Optional.of(existing));
        livePrice("130");

        portfolioService.buyStock(EMAIL, buyRequest(5, "130"));

        assertThat(existing.getTotalQuantity()).isEqualTo(15);
        assertThat(existing.getAvgBuyPrice()).isEqualByComparingTo("110.00");
        verify(portfolioStockRepository).save(existing);
        verify(portfolioRepository, never()).save(any());
    }

    @Test
    void buyOfUnknownStockPersistsItThroughStockDbService() {
        marketIsOpen(true);
        when(authUtils.getloggedInUser(EMAIL)).thenReturn(user);
        when(portfolioRepository.findByUser(user)).thenReturn(Optional.of(portfolio));
        when(stockRepository.findByUpstoxInstrumentKey(KEY)).thenReturn(Optional.empty());
        when(stockDBService.saveAllStockExchanges(any(StockSearchDTO.class))).thenReturn(stock);
        when(portfolioStockRepository.findByPortfolioAndStock_upstoxInstrumentKey(portfolio, KEY)).thenReturn(Optional.empty());
        livePrice("100");

        portfolioService.buyStock(EMAIL, buyRequest(1, "100"));

        ArgumentCaptor<StockSearchDTO> captor = ArgumentCaptor.forClass(StockSearchDTO.class);
        verify(stockDBService).saveAllStockExchanges(captor.capture());
        assertThat(captor.getValue().getInstrumentKey()).isEqualTo(KEY);
        assertThat(captor.getValue().getIsin()).isEqualTo("INE009A01021");
    }

    @Test
    void buyIsRejectedWhenLivePriceSlipsMoreThanOnePercent() {
        marketIsOpen(true);
        when(authUtils.getloggedInUser(EMAIL)).thenReturn(user);
        when(portfolioRepository.findByUser(user)).thenReturn(Optional.of(portfolio));
        when(stockRepository.findByUpstoxInstrumentKey(KEY)).thenReturn(Optional.of(stock));
        livePrice("102");

        assertThatThrownBy(() -> portfolioService.buyStock(EMAIL, buyRequest(1, "100")))
                .isInstanceOf(UpstoxFeedException.class)
                .hasMessageContaining("slippage");
        verify(portfolioTransactionRepository, never()).save(any());
    }

    @Test
    void buyIsRejectedWhenLivePriceIsUnavailable() {
        marketIsOpen(true);
        when(authUtils.getloggedInUser(EMAIL)).thenReturn(user);
        when(portfolioRepository.findByUser(user)).thenReturn(Optional.of(portfolio));
        when(stockRepository.findByUpstoxInstrumentKey(KEY)).thenReturn(Optional.of(stock));
        when(tickerService.getLiveLtpcData(List.of(KEY))).thenReturn(Map.of());

        assertThatThrownBy(() -> portfolioService.buyStock(EMAIL, buyRequest(1, "100")))
                .isInstanceOf(UpstoxFeedException.class)
                .hasMessageContaining("unavailable");
    }

    @Test
    void sellingMoreThanHeldThrowsInsufficientQuantity() {
        marketIsOpen(true);
        when(authUtils.getloggedInUser(EMAIL)).thenReturn(user);
        when(portfolioRepository.findByUser(user)).thenReturn(Optional.of(portfolio));
        when(portfolioStockRepository.findByPortfolioAndStock_upstoxInstrumentKey(portfolio, KEY)).thenReturn(Optional.of(
                PortfolioStock.builder().totalQuantity(3).avgBuyPrice(BigDecimal.TEN).stock(stock).build()));

        assertThatThrownBy(() -> portfolioService.sellStock(EMAIL, sellRequest(4, "10")))
                .isInstanceOf(InsufficientQuantityException.class)
                .hasMessageContaining("(4)").hasMessageContaining("(3)");
        verify(portfolioStockRepository, never()).save(any());
    }

    @Test
    void partialSellReducesQuantityAndReportsRealizedPnL() {
        marketIsOpen(true);
        when(authUtils.getloggedInUser(EMAIL)).thenReturn(user);
        when(portfolioRepository.findByUser(user)).thenReturn(Optional.of(portfolio));
        PortfolioStock position = PortfolioStock.builder().totalQuantity(10).avgBuyPrice(new BigDecimal("100")).stock(stock).build();
        when(portfolioStockRepository.findByPortfolioAndStock_upstoxInstrumentKey(portfolio, KEY)).thenReturn(Optional.of(position));
        livePrice("120");

        SellStockResponseDTO response = portfolioService.sellStock(EMAIL, sellRequest(4, "120"));

        assertThat(position.getTotalQuantity()).isEqualTo(6);
        assertThat(response.getRealizedProfitLoss()).isEqualByComparingTo("80");
        assertThat(response.getSellPrice()).isEqualByComparingTo("120");
        verify(portfolioStockRepository).save(position);
        ArgumentCaptor<PortfolioTransaction> tx = ArgumentCaptor.forClass(PortfolioTransaction.class);
        verify(portfolioTransactionRepository).save(tx.capture());
        assertThat(tx.getValue().getType()).isEqualTo(TransactionType.SELL);
        assertThat(tx.getValue().getQuantity()).isEqualTo(4);
    }

    @Test
    void sellingEntirePositionDeletesIt() {
        marketIsOpen(true);
        when(authUtils.getloggedInUser(EMAIL)).thenReturn(user);
        when(portfolioRepository.findByUser(user)).thenReturn(Optional.of(portfolio));
        PortfolioStock position = PortfolioStock.builder().totalQuantity(5).avgBuyPrice(new BigDecimal("100")).stock(stock).build();
        when(portfolioStockRepository.findByPortfolioAndStock_upstoxInstrumentKey(portfolio, KEY)).thenReturn(Optional.of(position));
        livePrice("90");

        SellStockResponseDTO response = portfolioService.sellStock(EMAIL, sellRequest(5, "90"));

        verify(portfolioStockRepository).delete(position);
        verify(portfolioStockRepository, never()).save(any());
        assertThat(response.getRealizedProfitLoss()).isEqualByComparingTo("-50");
    }

    @Test
    void sellWithoutPortfolioThrowsResourceNotFound() {
        marketIsOpen(true);
        when(authUtils.getloggedInUser(EMAIL)).thenReturn(user);
        when(portfolioRepository.findByUser(user)).thenReturn(Optional.empty());

        assertThatThrownBy(() -> portfolioService.sellStock(EMAIL, sellRequest(1, "10")))
                .isInstanceOf(ResourceNotFoundException.class);
    }

    @Test
    void sellOfStockNotHeldThrowsResourceNotFound() {
        marketIsOpen(true);
        when(authUtils.getloggedInUser(EMAIL)).thenReturn(user);
        when(portfolioRepository.findByUser(user)).thenReturn(Optional.of(portfolio));
        when(portfolioStockRepository.findByPortfolioAndStock_upstoxInstrumentKey(portfolio, KEY)).thenReturn(Optional.empty());

        assertThatThrownBy(() -> portfolioService.sellStock(EMAIL, sellRequest(1, "10")))
                .isInstanceOf(ResourceNotFoundException.class)
                .hasMessageContaining("INFY");
    }

    @Test
    void getPortfolioReturnsEmptyDemoPortfolioWhenUserHasNone() {
        when(authUtils.getloggedInUser(EMAIL)).thenReturn(user);
        when(portfolioRepository.findByUser(user)).thenReturn(Optional.empty());

        PortfolioResponseDTO response = portfolioService.getPortfolio(EMAIL);

        assertThat(response.getPortfolioId()).isNull();
        assertThat(response.getStocks()).isEmpty();
        verifyNoInteractions(tickerService);
    }

    @Test
    void getPortfolioComputesPnLTotalsAndSectorBreakdown() {
        when(authUtils.getloggedInUser(EMAIL)).thenReturn(user);
        when(portfolioRepository.findByUser(user)).thenReturn(Optional.of(portfolio));
        Stock bank = Stock.builder().stockSymbol("HDFCBANK").upstoxInstrumentKey("NSE_EQ|HDFC")
                .company(Company.builder().sector("Banking").build()).build();
        when(portfolioStockRepository.findByPortfolio(portfolio)).thenReturn(List.of(
                PortfolioStock.builder().stock(stock).totalQuantity(10).avgBuyPrice(new BigDecimal("100")).build(),
                PortfolioStock.builder().stock(bank).totalQuantity(10).avgBuyPrice(new BigDecimal("300")).build()));
        when(tickerService.getLiveLtpcData(List.of(KEY, "NSE_EQ|HDFC"))).thenReturn(Map.of(
                KEY, LtpcDataDTO.builder().lastTradedPrice(new BigDecimal("110")).closePrice(new BigDecimal("105")).build(),
                "NSE_EQ|HDFC", LtpcDataDTO.builder().lastTradedPrice(new BigDecimal("290")).closePrice(new BigDecimal("300")).build()));

        PortfolioResponseDTO response = portfolioService.getPortfolio(EMAIL);

        assertThat(response.getPortfolioId()).isEqualTo(7L);
        assertThat(response.getTotalInvestedValue()).isEqualByComparingTo("4000");
        assertThat(response.getTotalCurrentValue()).isEqualByComparingTo("4000");
        assertThat(response.getTotalUnrealizedPnL()).isEqualByComparingTo("0");
        assertThat(response.getTotalDayPnL()).isEqualByComparingTo("-50");
        assertThat(response.getSectorBreakdown().get("IT")).isEqualByComparingTo("25");
        assertThat(response.getSectorBreakdown().get("Banking")).isEqualByComparingTo("75");
        assertThat(response.getStocks()).hasSize(2);
    }

    @Test
    void getPortfolioSkipsStocksWithoutLiveData() {
        when(authUtils.getloggedInUser(EMAIL)).thenReturn(user);
        when(portfolioRepository.findByUser(user)).thenReturn(Optional.of(portfolio));
        when(portfolioStockRepository.findByPortfolio(portfolio)).thenReturn(List.of(
                PortfolioStock.builder().stock(stock).totalQuantity(10).avgBuyPrice(new BigDecimal("100")).build()));
        when(tickerService.getLiveLtpcData(List.of(KEY))).thenReturn(Map.of());

        PortfolioResponseDTO response = portfolioService.getPortfolio(EMAIL);

        assertThat(response.getStocks()).isEmpty();
        assertThat(response.getTotalInvestedValue()).isEqualByComparingTo("0");
        assertThat(response.getTotalUnrealizedPnLPercent()).isEqualByComparingTo("0");
    }

    @Test
    void transactionHistoryIsMappedFromNewestFirstQuery() {
        when(authUtils.getloggedInUser(EMAIL)).thenReturn(user);
        when(portfolioRepository.findByUser(user)).thenReturn(Optional.of(portfolio));
        List<PortfolioTransaction> txs = List.of(PortfolioTransaction.builder().id(1L).build());
        when(portfolioTransactionRepository.findByPortfolioOrderByTransactionAtDesc(portfolio)).thenReturn(txs);
        List<TransactionResponseDTO> mapped = List.of(TransactionResponseDTO.builder().stockSymbol("INFY").build());
        when(transactionMapper.toResponseDTOList(txs)).thenReturn(mapped);

        assertThat(portfolioService.getTransactionHistory(EMAIL)).isSameAs(mapped);
    }

    @Test
    void emptyTransactionHistoryThrowsResourceNotFound() {
        when(authUtils.getloggedInUser(EMAIL)).thenReturn(user);
        when(portfolioRepository.findByUser(user)).thenReturn(Optional.of(portfolio));
        when(portfolioTransactionRepository.findByPortfolioOrderByTransactionAtDesc(portfolio)).thenReturn(List.of());

        assertThatThrownBy(() -> portfolioService.getTransactionHistory(EMAIL))
                .isInstanceOf(ResourceNotFoundException.class);
    }

    @Test
    void transactionsByStockThrowsWhenStockWasNeverTraded() {
        when(authUtils.getloggedInUser(EMAIL)).thenReturn(user);
        when(portfolioRepository.findByUser(user)).thenReturn(Optional.of(portfolio));
        when(portfolioTransactionRepository.findByPortfolioAndStockSymbol(portfolio, "INFY")).thenReturn(List.of());

        assertThatThrownBy(() -> portfolioService.getTransactionsByStock(EMAIL, "INFY"))
                .isInstanceOf(ResourceNotFoundException.class);
    }

    @Test
    void transactionHistoryPdfPassesMappedTransactionsToPdfService() {
        when(authUtils.getloggedInUser(EMAIL)).thenReturn(user);
        when(portfolioRepository.findByUser(user)).thenReturn(Optional.of(portfolio));
        List<PortfolioTransaction> txs = List.of(PortfolioTransaction.builder().id(1L).build());
        when(portfolioTransactionRepository.findByPortfolioOrderByTransactionAtDesc(portfolio)).thenReturn(txs);
        List<TransactionResponseDTO> mapped = List.of(TransactionResponseDTO.builder()
                .stockSymbol("INFY").transactionAt(LocalDateTime.now()).build());
        when(transactionMapper.toResponseDTOList(txs)).thenReturn(mapped);
        when(pdfService.generateTransactionsPDF(mapped)).thenReturn(new byte[]{1, 2, 3});

        assertThat(portfolioService.getTransactionHistoryPDF(EMAIL)).containsExactly(1, 2, 3);
    }
}
