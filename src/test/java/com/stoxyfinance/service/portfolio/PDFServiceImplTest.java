package com.stoxyfinance.service.portfolio;

import com.lowagie.text.pdf.PdfReader;
import com.lowagie.text.pdf.parser.PdfTextExtractor;
import com.stoxyfinance.payload.PortfolioPayload.TransactionResponseDTO;
import org.junit.jupiter.api.Test;

import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.time.LocalDateTime;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class PDFServiceImplTest {

    private final PDFServiceImpl pdfService = new PDFServiceImpl();

    private TransactionResponseDTO tx(String symbol, String type, int qty, String price, LocalDateTime at) {
        return TransactionResponseDTO.builder()
                .portfolioId(1L).stockSymbol(symbol).type(type).quantity(qty)
                .price(new BigDecimal(price)).transactionAt(at).build();
    }

    @Test
    void generatesNonEmptyPdfBytesWithPdfHeader() {
        byte[] pdf = pdfService.generateTransactionsPDF(List.of(
                tx("INFY", "BUY", 10, "1500.00", LocalDateTime.of(2026, 1, 5, 10, 0)),
                tx("INFY", "SELL", 4, "1600.00", LocalDateTime.of(2026, 2, 5, 10, 0))));

        assertThat(pdf).isNotEmpty();
        assertThat(new String(pdf, 0, 4, StandardCharsets.US_ASCII)).isEqualTo("%PDF");
    }

    @Test
    void pdfContainsSummaryPeriodAndNetPnL() throws Exception {
        byte[] pdf = pdfService.generateTransactionsPDF(List.of(
                tx("TCS", "BUY", 2, "100.00", LocalDateTime.of(2026, 3, 10, 10, 0)),
                tx("TCS", "SELL", 2, "150.00", LocalDateTime.of(2026, 1, 1, 10, 0))));

        String text = new PdfTextExtractor(new PdfReader(pdf)).getTextFromPage(1);

        assertThat(text).contains("Transaction Statement");
        assertThat(text).contains("Total Transactions: 2");
        assertThat(text).contains("01 Jan 2026 to 10 Mar 2026");
        assertThat(text).contains("Rs. 100.00");
        assertThat(text).contains("TCS");
    }

    @Test
    void emptyTransactionListCannotBeRendered() {
        assertThatThrownBy(() -> pdfService.generateTransactionsPDF(List.of()))
                .isInstanceOf(java.util.NoSuchElementException.class);
    }
}
