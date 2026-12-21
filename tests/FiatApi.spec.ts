/**
 * @jest-environment node
 */

/* global jest, beforeEach, afterEach, describe, it, xit, expect */

import * as dotenv from 'dotenv';
import {
    BridgeableFiatCurrency,
    CryptoCurrency,
    FiatCurrency,
    RateType,
    Provider,
    ProviderFiatCurrency,
    getExchangeRates,
    getHistoricExchangeRates,
    getHistoricExchangeRatesByRange,
    setCoinGeckoApiUrl,
    setCoinGeckoApiExtraHeader,
} from '../src/fiat-api/FiatApi';

dotenv.config();

const referenceHistoricRatesCryptoCompare = new Map([
    [new Date('2024-10-01T00:00:00.000Z').getTime(), { usd: 63_332.7776140374, crc: 32_909_989.0116007 }],
    [new Date('2024-10-01T01:00:00.000Z').getTime(), { usd: 63_516.7161678004, crc: 33_005_570.099486 }],
    [new Date('2024-10-01T02:00:00.000Z').getTime(), { usd: 63_441.8695515777, crc: 32_966_677.1058382 }],

    [new Date('2025-01-01T00:00:00.000Z').getTime(), { usd: 93_441.6983892194, crc: 47_576_081.440686 }],
    [new Date('2025-01-02T00:00:00.000Z').getTime(), { usd: 94_451.9403687362, crc: 48_090_448.7469403 }],
    [new Date('2025-01-03T00:00:00.000Z').getTime(), { usd: 96_919.3484077694, crc: 49_410_413.8563481 }],
]);

const referenceHistoricRatesCryptoCompareLegacy = new Map([
    [new Date('2024-10-01T00:00:00.000Z').getTime(), { usd: 63_314.81, crc: 32_915_470.2747 }],
    [new Date('2024-10-01T01:00:00.000Z').getTime(), { usd: 63_503.7, crc: 33_013_668.518999998 }],
    [new Date('2024-10-01T02:00:00.000Z').getTime(), { usd: 63_427.01, crc: 32_973_799.6887 }],

    [new Date('2025-01-01T00:00:00.000Z').getTime(), { usd: 93_391.98, crc: 47_601_892.206 }],
    [new Date('2025-01-02T00:00:00.000Z').getTime(), { usd: 94_392.51, crc: 48_111_862.346999995 }],
    [new Date('2025-01-03T00:00:00.000Z').getTime(), { usd: 96_900.96, crc: 49_390_419.312 }],
]);

// Timestamps chosen in a way, that two CoinGecko request chunks get created (a single chunk spans 90 days max).
// Note: CoinGecko's public api only allows fetching historic rates for the last 365 days. Therefore, this test vector
// needs to be updated on a regular basis. Hourly data is limited to the last 90 days on the public api, and daily data
// is used for older timestamps, which is why only the entries at midnight UTC are tested for the public api.
const referenceHistoricRatesCoinGecko = new Map([
    [new Date('2026-06-01T00:00:00.000Z').getTime(), { usd: 73_598.6681238158, crc: 33_588_224.17166582 }],
    [new Date('2026-06-01T01:00:00.000Z').getTime(), { usd: 73_812.80827225297, crc: 33_685_951.311208084 }],
    [new Date('2026-06-01T02:00:00.000Z').getTime(), { usd: 73_232.80961018057, crc: 33_421_257.32179811 }],

    [new Date('2026-09-01T00:00:00.000Z').getTime(), { usd: 78_552.77932895812, crc: 35_325_184.864232466 }],
    [new Date('2026-09-02T00:00:00.000Z').getTime(), { usd: 77_416.44110979848, crc: 34_814_173.56707638 }],
    [new Date('2026-09-03T00:00:00.000Z').getTime(), { usd: 77_297.13347191992, crc: 34_679_358.93217687 }],
]);

// Clear any remaining RateLimitScheduler timeouts after each test.
let timeoutSpy: jest.SpyInstance;
beforeEach(() => {
    timeoutSpy = jest.spyOn(globalThis, 'setTimeout');
});
afterEach(() => {
    for (const { value: timeout } of timeoutSpy.mock.results) {
        clearInterval(timeout);
    }
    timeoutSpy.mockRestore();
});

async function testExchangeRates<
    C extends CryptoCurrency,
    V extends ProviderFiatCurrency<P, RateType.CURRENT> | BridgeableFiatCurrency | CryptoCurrency,
    P extends Provider,
>(
    cryptoCurrencies: C[],
    vsCurrencies: V[],
    provider: P,
) {
    const rates = await getExchangeRates(cryptoCurrencies, vsCurrencies, provider);
    for (const cryptoCurrency of cryptoCurrencies) {
        for (const vsCurrency of vsCurrencies) {
            expect(rates[cryptoCurrency][vsCurrency]).toBeGreaterThan(0);
        }
    }
}

async function testHistoricExchangeRates(
    vsCurrency: FiatCurrency.USD | FiatCurrency.CRC, // only those that we defined reference exchange rates for
    provider: Provider,
    onlyMidnightRates = false,
) {
    const ONE_DAY = 24 * 60 * 60 * 1000;
    const referenceProviderRates = new Map([...{
        [Provider.CryptoCompare]: referenceHistoricRatesCryptoCompare,
        [Provider.CryptoCompareLegacy]: referenceHistoricRatesCryptoCompareLegacy,
        [Provider.CoinGecko]: referenceHistoricRatesCoinGecko,
    }[provider]].filter(([timestamp]) => !onlyMidnightRates || timestamp % ONE_DAY === 0));
    const rates = await getHistoricExchangeRates.apply(null, [
        CryptoCurrency.BTC,
        vsCurrency,
        [...referenceProviderRates.keys()],
        provider,
        ...(provider === Provider.CoinGecko ? [{ disableMinutelyData: true }] as const : [] as const),
    ]);
    const referenceRates = new Map([...referenceProviderRates.entries()]
        .map(([timestamp, { [vsCurrency]: rate }]) => [timestamp, rate]));
    expect(rates).toEqual(referenceRates);

    if (provider === Provider.CryptoCompare || provider === Provider.CryptoCompareLegacy) {
        // Test requesting data at lower time resolution.
        const lowerTimeResolutionRates = await getHistoricExchangeRates(
            CryptoCurrency.BTC,
            vsCurrency,
            [...referenceProviderRates.keys()],
            provider,
            { interval: 'days', aggregate: 2 },
        );
        for (const [timestamp, referenceRate] of referenceRates.entries()) {
            // Expect the results at lower time resolution to still be somewhat close to more precise data.
            const lowerTimeResolutionRate = lowerTimeResolutionRates.get(timestamp) || Number.NaN;
            expect(Math.abs(lowerTimeResolutionRate - referenceRate) / referenceRate < 0.1);
        }
    }
}

type CoinGeckoCustomApiInfo = { url: string, authHeaderName?: string, authToken?: string };
function describeProviderTests(provider: Provider): void;
function describeProviderTests(provider: Provider.CoinGecko, coinGeckoCustomApiInfo?: CoinGeckoCustomApiInfo): void;
function describeProviderTests(provider: Provider, coinGeckoCustomApiInfo?: CoinGeckoCustomApiInfo) {
    if (coinGeckoCustomApiInfo) {
        const { url, authHeaderName, authToken } = coinGeckoCustomApiInfo;
        beforeAll(() => {
            setCoinGeckoApiUrl(url);
            if (authHeaderName && authToken) {
                setCoinGeckoApiExtraHeader(authHeaderName, authToken);
            }
        });
        afterAll(() => {
            setCoinGeckoApiUrl(); // reset
            if (authHeaderName) {
                setCoinGeckoApiExtraHeader(authHeaderName, false); // remove
            }
        });
    }

    // In CI, reduce CoinGecko tests on the public, non-proxied API to only run as little requests as allowed without
    // running into the rate limit (~5/min), to avoid long running CI actions. Locally, allow such tests and increase
    // the timeout accordingly. In CI, still allow a few retries for the public CoinGecko API, as CI runners might share
    // their IP, and thus CoinGecko's rate limit, with other users.
    const isCI = !!process.env.CI;
    const isPublicCoinGecko = provider === Provider.CoinGecko && !coinGeckoCustomApiInfo;
    const itUnlessPublicCoinGeckoCI = !isPublicCoinGecko || !isCI ? it : xit;
    const timeout = !isPublicCoinGecko ? 15_000 : isCI ? 60_000 : 300_000;

    // Tests for current rates
    itUnlessPublicCoinGeckoCI(
        'can fetch current USD rate for BTC',
        async () => testExchangeRates([CryptoCurrency.BTC], [FiatCurrency.USD], provider),
        timeout,
    );
    itUnlessPublicCoinGeckoCI(
        'can fetch current BCCR-bridged CRC rate for BTC',
        async () => testExchangeRates([CryptoCurrency.BTC], [FiatCurrency.CRC], provider),
        timeout,
    );
    itUnlessPublicCoinGeckoCI(
        'can fetch current CPL-bridged GMD and XOF rates for BTC',
        async () => testExchangeRates([CryptoCurrency.BTC], [FiatCurrency.GMD, FiatCurrency.XOF], provider),
        timeout,
    );
    it(
        'can fetch all current exchange rates at once',
        async () => testExchangeRates(Object.values(CryptoCurrency), Object.values(FiatCurrency), provider),
        timeout,
    );

    // Tests for historic rates
    it(
        'can fetch historic USD rates for BTC',
        async () => testHistoricExchangeRates(FiatCurrency.USD, provider, isPublicCoinGecko),
        timeout,
    );
    itUnlessPublicCoinGeckoCI(
        'can fetch historic BCCR-bridged CRC rates for BTC',
        async () => testHistoricExchangeRates(FiatCurrency.CRC, provider, isPublicCoinGecko),
        timeout,
    );
}

describe('FiatApi', () => {
    // CryptoCompare (now CoinDesk Data) requires an API key for all endpoints since late 2026, and responds with
    // "API key required" otherwise. Skip its tests until API key support is added or the providers get removed.
    describe.skip('CryptoCompare Provider', () => {
        describeProviderTests(Provider.CryptoCompare);

        it('can be combined with CryptoCompareLegacy to get older rates than supported by CryptoCompare', async () => {
            const CRYPTOCOMPARE_NIM_HISTORY_START = 1571356800 * 1000;
            const ONE_HOUR = 60 * 60 * 1000;
            const testRanges = [
                // Overlapping CRYPTOCOMPARE_NIM_HISTORY_START
                [CRYPTOCOMPARE_NIM_HISTORY_START - 2 * ONE_HOUR, CRYPTOCOMPARE_NIM_HISTORY_START + 2 * ONE_HOUR],
                // Before CRYPTOCOMPARE_NIM_HISTORY_START
                [CRYPTOCOMPARE_NIM_HISTORY_START - 5 * ONE_HOUR, CRYPTOCOMPARE_NIM_HISTORY_START - ONE_HOUR],
            ];
            await Promise.all(testRanges.map(async ([from, to]) => {
                const rates = await getHistoricExchangeRatesByRange(
                    CryptoCurrency.NIM,
                    FiatCurrency.USD,
                    from,
                    to,
                    Provider.CryptoCompare,
                );
                expect(rates.length).toBe(5);
                expect(rates[0][0]).toBe(from);
                expect(rates[4][0]).toBe(to);
            }));
        }, 10_000);
    });

    describe.skip('CryptoCompare Legacy Provider', () => describeProviderTests(Provider.CryptoCompareLegacy));
    describe('CoinGecko Provider', () => describeProviderTests(Provider.CoinGecko));

    describe('CoinGecko hourly data limit', () => {
        const ONE_HOUR = 60 * 60 * 1000;
        const ONE_DAY = 24 * ONE_HOUR;
        const TODAY = Math.floor(Date.now() / ONE_DAY) * ONE_DAY; // midnight UTC

        // Prices vary by hour of the day, such that results based on hourly and daily (midnight UTC) data differ.
        const getHourlyPrice = (time: number) => 1000 + (time % ONE_DAY) / ONE_HOUR;
        const DAILY_PRICE = getHourlyPrice(TODAY);

        // Simulates CoinGecko's market_chart/range endpoint, including automatic granularity and rejection of requests
        // for hourly data older than the plan's limit.
        let fetchSpy: jest.SpyInstance;
        function mockCoinGecko(planHourlyDataLimit: number) {
            fetchSpy = jest.spyOn(globalThis, 'fetch').mockImplementation(async (info) => {
                const { searchParams } = new URL(info.toString());
                const from = Number(searchParams.get('from')) * 1000;
                const to = Number(searchParams.get('to')) * 1000;
                const isDaily = searchParams.get('interval') === 'daily' || to - from > 90 * ONE_DAY;
                if (!isDaily && from < Date.now() - planHourlyDataLimit) {
                    return new Response('{}', { status: 401, statusText: 'Unauthorized' });
                }
                const step = isDaily ? ONE_DAY : ONE_HOUR;
                const prices: Array<[number, number]> = [];
                for (let time = Math.ceil(from / step) * step; time <= to; time += step) {
                    prices.push([time, getHourlyPrice(time)]);
                }
                return new Response(JSON.stringify({ prices }));
            });
        }

        afterEach(() => {
            fetchSpy.mockRestore();
            setCoinGeckoApiUrl(); // reset
        });

        const getRates = (timestamps: number[]) => getHistoricExchangeRates(
            CryptoCurrency.BTC,
            FiatCurrency.USD,
            timestamps,
            Provider.CoinGecko,
            { disableMinutelyData: true },
        );

        it('uses daily data only for timestamps older than the limit', async () => {
            mockCoinGecko(730 * ONE_DAY);
            setCoinGeckoApiUrl('https://proxy.test/api/v3');
            const recent = TODAY - 10 * ONE_DAY + 12 * ONE_HOUR;
            const old = TODAY - 800 * ONE_DAY + 12 * ONE_HOUR;
            const veryOld = TODAY - 2000 * ONE_DAY + 12 * ONE_HOUR;
            expect(await getRates([recent, old, veryOld])).toEqual(new Map([
                [veryOld, DAILY_PRICE],
                [old, DAILY_PRICE],
                [recent, getHourlyPrice(recent)],
            ]));
        });

        it('does not exceed the limit for close timestamps around it', async () => {
            mockCoinGecko(730 * ONE_DAY);
            setCoinGeckoApiUrl('https://proxy.test/api/v3');
            const timestamps: number[] = [];
            for (let time = Date.now() - 735 * ONE_DAY; time < Date.now() - 725 * ONE_DAY; time += ONE_HOUR) {
                timestamps.push(time);
            }
            const rates = await getRates(timestamps);
            expect([...rates.keys()]).toEqual(timestamps);
        });

        it('returns daily data for short ranges starting before the limit', async () => {
            mockCoinGecko(730 * ONE_DAY);
            setCoinGeckoApiUrl('https://proxy.test/api/v3');
            const from = TODAY - 800 * ONE_DAY;
            expect(await getHistoricExchangeRatesByRange(
                CryptoCurrency.BTC,
                FiatCurrency.USD,
                from,
                from + 2 * ONE_DAY,
                Provider.CoinGecko,
            )).toEqual([0, 1, 2].map((day) => [from + day * ONE_DAY, DAILY_PRICE]));
        });

        it('assumes a limit of 90 days for the public API', async () => {
            mockCoinGecko(90 * ONE_DAY);
            const recent = TODAY - 80 * ONE_DAY + 12 * ONE_HOUR;
            const old = TODAY - 100 * ONE_DAY + 12 * ONE_HOUR;
            expect(await getRates([recent, old])).toEqual(new Map([
                [old, DAILY_PRICE],
                [recent, getHourlyPrice(recent)],
            ]));
        });

        it('can be configured with a custom limit', async () => {
            mockCoinGecko(Number.POSITIVE_INFINITY);
            setCoinGeckoApiUrl('https://proxy.test/api/v3', undefined, Number.POSITIVE_INFINITY);
            const old = TODAY - 2000 * ONE_DAY + 12 * ONE_HOUR;
            expect(await getRates([old])).toEqual(new Map([[old, getHourlyPrice(old)]]));
        });
    });

    // Optionally, test against a custom CoinGecko API endpoint, e.g. a proxy, for example
    // https://coingecko-proxy.je-cf9.workers.dev/api/v3. Optionally, an authorization header can be set for it.
    const {
        COINGECKO_API_URL: coinGeckoCustomApiUrl,
        COINGECKO_PROXY_AUTHORIZATION_HEADER: coinGeckoCustomApiAuthHeaderName,
        CI_AUTHORIZATION_TOKEN: coinGeckoCustomApiAuthToken,
    } = process.env || {};
    if (coinGeckoCustomApiUrl) {
        describe('CoinGecko Provider via custom API URL', () => describeProviderTests(Provider.CoinGecko, {
            url: coinGeckoCustomApiUrl,
            authHeaderName: coinGeckoCustomApiAuthHeaderName,
            authToken: coinGeckoCustomApiAuthToken,
        }));
    } else {
        // eslint-disable-next-line no-console
        console.warn('Tests for FiatApi CoinGecko Provider via custom API URL were skipped.');
    }
});
