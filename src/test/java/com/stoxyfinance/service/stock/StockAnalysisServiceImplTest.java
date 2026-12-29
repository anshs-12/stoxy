package com.stoxyfinance.service.stock;

import com.stoxyfinance.payload.StockPayload.StockSearchDTO;
import com.stoxyfinance.tool.StockAnalysisTools;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Answers;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.ai.chat.client.ChatClient;

import java.util.function.Consumer;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class StockAnalysisServiceImplTest {

    @Mock private ChatClient chatClient;
    @Mock private ChatClient.ChatClientRequestSpec requestSpec;
    @Mock private StockAnalysisTools stockAnalysisTools;

    @Test
    @SuppressWarnings("unchecked")
    void sendsStockParamsWithStockToolsAndReturnsModelContent() {
        when(chatClient.prompt()).thenReturn(requestSpec);
        when(requestSpec.user(any(Consumer.class))).thenReturn(requestSpec);
        ChatClient.ChatClientRequestSpec withTools = mock(ChatClient.ChatClientRequestSpec.class, Answers.RETURNS_DEEP_STUBS);
        when(requestSpec.tools(stockAnalysisTools)).thenReturn(withTools);
        when(withTools.call().content()).thenReturn("Bullish");

        StockAnalysisServiceImpl service = new StockAnalysisServiceImpl(chatClient, stockAnalysisTools);
        String result = service.getStockAnalysis(StockSearchDTO.builder()
                .instrumentKey("NSE_EQ|INFY").stockName("Infosys").build());

        assertThat(result).isEqualTo("Bullish");
        ArgumentCaptor<Consumer<ChatClient.PromptUserSpec>> captor = ArgumentCaptor.forClass(Consumer.class);
        verify(requestSpec).user(captor.capture());
        ChatClient.PromptUserSpec userSpec = mock(ChatClient.PromptUserSpec.class, Answers.RETURNS_SELF);
        captor.getValue().accept(userSpec);
        verify(userSpec).text(anyString());
        verify(userSpec).param("instrumentKey", "NSE_EQ|INFY");
        verify(userSpec).param("stockName", "Infosys");
    }
}
