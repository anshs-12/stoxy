package com.stoxyfinance.service.index;

import com.stoxyfinance.payload.IndexPayload.IndexSearchDTO;
import com.stoxyfinance.tool.IndexAnalysisTool;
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
class IndexAnalysisServiceImplTest {

    @Mock private ChatClient chatClient;
    @Mock private ChatClient.ChatClientRequestSpec requestSpec;
    @Mock private IndexAnalysisTool indexAnalysisTool;

    @Test
    @SuppressWarnings("unchecked")
    void sendsIndexParamsWithIndexToolAndReturnsModelContent() {
        when(chatClient.prompt()).thenReturn(requestSpec);
        when(requestSpec.user(any(Consumer.class))).thenReturn(requestSpec);
        ChatClient.ChatClientRequestSpec withTools = mock(ChatClient.ChatClientRequestSpec.class, Answers.RETURNS_DEEP_STUBS);
        when(requestSpec.tools(indexAnalysisTool)).thenReturn(withTools);
        when(withTools.call().content()).thenReturn("Range-bound");

        IndexAnalysisServiceImpl service = new IndexAnalysisServiceImpl(chatClient, indexAnalysisTool);
        String result = service.getIndexAnalysis(IndexSearchDTO.builder()
                .instrumentKey("NSE_INDEX|Nifty 50").indexName("Nifty 50").build());

        assertThat(result).isEqualTo("Range-bound");
        ArgumentCaptor<Consumer<ChatClient.PromptUserSpec>> captor = ArgumentCaptor.forClass(Consumer.class);
        verify(requestSpec).user(captor.capture());
        ChatClient.PromptUserSpec userSpec = mock(ChatClient.PromptUserSpec.class, Answers.RETURNS_SELF);
        captor.getValue().accept(userSpec);
        verify(userSpec).text(anyString());
        verify(userSpec).param("instrumentKey", "NSE_INDEX|Nifty 50");
        verify(userSpec).param("indexName", "Nifty 50");
    }
}
