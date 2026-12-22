import {stocksApi} from './api';

export type Exchange = 'NSE' | 'BSE';

export interface StockPayload {
    stockName?: string;
    stockSymbol: string;
    companyName?: string;
    exchange?: string;
    instrumentKey?: string;
    isin?: string;
}

/** The exchange a stock page opens on: BSE only when the link said so. */
export const initialExchangeFor = (preloadedState?: any): Exchange =>
    preloadedState?.exchange === 'BSE' ? 'BSE' : 'NSE';

/**
 * Builds the /stocks/details request body for a stock page. Shared by the page
 * hook and hover-prefetch so both hit the same request-cache entries.
 * Returns null when a symbol search finds nothing.
 */
export async function resolveStockPayload(
    symbol: string,
    preloadedState: any,
    exchange: Exchange
): Promise<StockPayload | null> {
    let payload: StockPayload;

    if (preloadedState?.isin) {
        payload = {
            stockName: preloadedState.stockName,
            stockSymbol: preloadedState.stockSymbol,
            companyName: preloadedState.companyName,
            exchange: preloadedState.exchange,
            instrumentKey: preloadedState.instrumentKey,
            isin: preloadedState.isin,
        };
    } else {
        const searchRes = await stocksApi.search(symbol, 0, 1);
        const found = searchRes.data.content?.[0];
        if (!found) return null;
        payload = {
            stockName: found.stockName,
            stockSymbol: found.stockSymbol,
            companyName: found.companyName,
            exchange: found.exchange,
            instrumentKey: found.instrumentKey,
            isin: found.isin,
        };
    }

    // Force the active exchange's instrument key (NSE_EQ|ISIN / BSE_EQ|ISIN)
    if (payload.instrumentKey && payload.isin) {
        const exchangeKey = `${exchange}_EQ|${payload.isin}`;
        if (exchangeKey !== payload.instrumentKey) {
            payload = {...payload, exchange, instrumentKey: exchangeKey};
        }
    }
    return payload;
}
