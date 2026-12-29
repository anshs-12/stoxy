package com.stoxyfinance.service.ai;

import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Answers;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.ai.document.Document;
import org.springframework.web.client.RestClient;

import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.anyMap;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class TavilyServiceImplTest {

    @Mock(answer = Answers.RETURNS_DEEP_STUBS)
    private RestClient tavilyRestClient;

    private TavilyServiceImpl tavilyService;

    @BeforeEach
    void setUp() {
        tavilyService = new TavilyServiceImpl(tavilyRestClient, new ObjectMapper());
    }

    private void stubResponse(String json) {
        when(tavilyRestClient.post().body(anyMap()).retrieve().body(String.class)).thenReturn(json);
    }

    @Test
    void keepsOnlyResultsScoringAtLeastHalfAndBuildsDocumentMetadata() {
        String url = "https://economictimes.indiatimes.com/infy-q3";
        stubResponse("""
                {"results":[
                  {"url":"%s","title":"Infosys Q3","content":"Infosys beats estimates","score":0.82},
                  {"url":"https://livemint.com/x","title":"Edge","content":"edge","score":0.5},
                  {"url":"https://livemint.com/y","title":"Noise","content":"noise","score":0.2}
                ]}
                """.formatted(url));

        List<Document> docs = tavilyService.getTavilySearchResults("Infosys", "Infosys news");

        assertThat(docs).hasSize(2);
        Document top = docs.get(0);
        assertThat(top.getText()).isEqualTo("Infosys beats estimates");
        assertThat(top.getId()).isEqualTo(UUID.nameUUIDFromBytes(url.getBytes(StandardCharsets.UTF_8)).toString());
        assertThat(top.getMetadata())
                .containsEntry("url", url)
                .containsEntry("title", "Infosys Q3")
                .containsEntry("ticker", "Infosys")
                .containsEntry("source", "economictimes.indiatimes.com")
                .containsEntry("score", 0.82)
                .containsKey("timestamp");
    }

    @Test
    void sameUrlAlwaysProducesSameDocumentId() {
        String body = """
                {"results":[{"url":"https://livemint.com/a","title":"t","content":"c","score":0.9}]}
                """;
        stubResponse(body);

        String first = tavilyService.getTavilySearchResults("X", "q").get(0).getId();
        String second = tavilyService.getTavilySearchResults("X", "q").get(0).getId();

        assertThat(first).isEqualTo(second);
    }

    @Test
    void nullResponseYieldsEmptyList() {
        stubResponse(null);

        assertThat(tavilyService.getTavilySearchResults("Infosys", "q")).isEmpty();
    }

    @Test
    void responseWithoutResultsArrayYieldsEmptyList() {
        stubResponse("{\"answer\":\"nothing\"}");

        assertThat(tavilyService.getTavilySearchResults("Infosys", "q")).isEmpty();
    }

    @Test
    void malformedJsonYieldsEmptyList() {
        stubResponse("not json");

        assertThat(tavilyService.getTavilySearchResults("Infosys", "q")).isEmpty();
    }

    @Test
    void httpFailureIsSwallowedAndYieldsNullRawData() {
        when(tavilyRestClient.post().body(anyMap()).retrieve().body(String.class))
                .thenThrow(new RuntimeException("timeout"));

        assertThat(tavilyService.getTavilySearchData("q")).isNull();
        assertThat(tavilyService.getTavilySearchResults("Infosys", "q")).isEmpty();
    }

    @Test
    @SuppressWarnings("unchecked")
    void requestBodyTargetsRecentFinanceNewsFromIndianSources() {
        Map<String, Object> body = tavilyService.getTavilyRequestBody("Infosys news");

        assertThat(body)
                .containsEntry("query", "Infosys news")
                .containsEntry("topic", "finance")
                .containsEntry("time_range", "week")
                .containsEntry("search_depth", "advanced")
                .containsEntry("max_results", 5);
        assertThat((List<String>) body.get("include_domains")).hasSize(15)
                .contains("moneycontrol.com", "sebi.gov.in", "rbi.org.in");
    }
}
