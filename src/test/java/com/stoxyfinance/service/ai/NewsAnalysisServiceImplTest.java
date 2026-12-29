package com.stoxyfinance.service.ai;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.ai.document.Document;
import org.springframework.ai.vectorstore.SearchRequest;
import org.springframework.ai.vectorstore.VectorStore;

import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyList;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class NewsAnalysisServiceImplTest {

    @Mock private VectorStore vectorStore;
    @Mock private TavilyService tavilyService;

    @InjectMocks
    private NewsAnalysisServiceImpl newsAnalysisService;

    private static List<Document> docs(String... texts) {
        return java.util.Arrays.stream(texts).map(Document::new).toList();
    }

    @Test
    void enoughVectorStoreHitsSkipTavilyAndAreJoinedWithSeparators() {
        when(vectorStore.similaritySearch(any(SearchRequest.class))).thenReturn(docs("a", "b", "c"));

        String news = newsAnalysisService.getStockNews("Infosys");

        assertThat(news).isEqualTo("a\n\n---\n\nb\n\n---\n\nc\n\n---\n\n");
        verifyNoInteractions(tavilyService);
    }

    @Test
    void vectorSearchUsesStockQueryTopEightAndTickerFilter() {
        when(vectorStore.similaritySearch(any(SearchRequest.class))).thenReturn(docs("a", "b", "c"));

        newsAnalysisService.getStockNews("Infosys");

        ArgumentCaptor<SearchRequest> captor = ArgumentCaptor.forClass(SearchRequest.class);
        verify(vectorStore).similaritySearch(captor.capture());
        SearchRequest request = captor.getValue();
        assertThat(request.getQuery()).isEqualTo("Infosys stock news");
        assertThat(request.getTopK()).isEqualTo(8);
        assertThat(request.getFilterExpression()).isNotNull();
        assertThat(request.getFilterExpression().toString()).contains("ticker").contains("Infosys");
    }

    @Test
    void fewVectorStoreHitsTriggerTavilyIngestionAndASecondSearch() {
        List<Document> fresh = docs("t1", "t2");
        when(vectorStore.similaritySearch(any(SearchRequest.class)))
                .thenReturn(docs("old"))
                .thenReturn(docs("old", "t1", "t2"));
        when(tavilyService.getTavilySearchResults("Infosys", "Infosys company news announcement today")).thenReturn(fresh);

        String news = newsAnalysisService.getStockNews("Infosys");

        verify(vectorStore).add(fresh);
        verify(vectorStore, times(2)).similaritySearch(any(SearchRequest.class));
        assertThat(news).contains("old").contains("t1").contains("t2");
    }

    @Test
    void emptyTavilyResultIsNotWrittenToVectorStore() {
        when(vectorStore.similaritySearch(any(SearchRequest.class))).thenReturn(docs("only"));
        when(tavilyService.getTavilySearchResults(anyString(), anyString())).thenReturn(List.of());

        assertThat(newsAnalysisService.getStockNews("Infosys")).startsWith("only");
        verify(vectorStore, never()).add(anyList());
    }

    @Test
    void returnsNoNewsMessageWhenNeitherSourceHasAnything() {
        when(vectorStore.similaritySearch(any(SearchRequest.class))).thenReturn(List.of());
        when(tavilyService.getTavilySearchResults(anyString(), anyString())).thenReturn(List.of());

        assertThat(newsAnalysisService.getStockNews("Infosys")).isEqualTo("No recent news available for Infosys.");
    }

    @Test
    void vectorStoreAddFailureFallsBackToFirstSearchResults() {
        when(vectorStore.similaritySearch(any(SearchRequest.class))).thenReturn(docs("old"));
        when(tavilyService.getTavilySearchResults(anyString(), anyString())).thenReturn(docs("t1"));
        doThrow(new RuntimeException("qdrant down")).when(vectorStore).add(anyList());

        String news = newsAnalysisService.getStockNews("Infosys");

        assertThat(news).isEqualTo("old\n\n---\n\n");
        verify(vectorStore, times(1)).similaritySearch(any(SearchRequest.class));
    }

    @Test
    void vectorSearchFailureIsTreatedAsNoHits() {
        when(vectorStore.similaritySearch(any(SearchRequest.class))).thenThrow(new RuntimeException("qdrant down"));
        when(tavilyService.getTavilySearchResults(anyString(), anyString())).thenReturn(List.of());

        assertThat(newsAnalysisService.getStockNews("Infosys")).isEqualTo("No recent news available for Infosys.");
    }

    @Test
    void indexNewsUsesMarketQueries() {
        when(vectorStore.similaritySearch(any(SearchRequest.class))).thenReturn(List.of());
        when(tavilyService.getTavilySearchResults("NIFTY", "NIFTY market index latest news")).thenReturn(List.of());

        assertThat(newsAnalysisService.getMarketIndexNews("NIFTY")).isEqualTo("No recent news available for NIFTY.");
        ArgumentCaptor<SearchRequest> captor = ArgumentCaptor.forClass(SearchRequest.class);
        verify(vectorStore).similaritySearch(captor.capture());
        assertThat(captor.getValue().getQuery()).isEqualTo("NIFTY market news");
    }
}
