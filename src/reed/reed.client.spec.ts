import { readFileSync } from 'node:fs';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { ReedClient } from './reed.client.js';
import type { ReedJobDetails, ReedSearchResponse } from './reed.types.js';

function readFixture<T>(name: string): T {
  const url = new URL(`../../test/fixtures/reed/${name}`, import.meta.url);
  return JSON.parse(readFileSync(url, 'utf8')) as T;
}

const searchFixture = readFixture<ReedSearchResponse>('search.json');
const detailsFixture = readFixture<ReedJobDetails>('job-details.json');

describe('ReedClient', () => {
  const fetchMock = vi.fn<typeof fetch>();
  const config = { get: vi.fn() };
  let client: ReedClient;

  beforeEach(async () => {
    vi.useFakeTimers();
    vi.stubGlobal('fetch', fetchMock);
    fetchMock.mockReset();
    config.get.mockReset().mockReturnValue('test-key');

    const module = await Test.createTestingModule({
      providers: [ReedClient, { provide: ConfigService, useValue: config }],
    }).compile();

    client = module.get(ReedClient);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('builds the search URL and query params', async () => {
    fetchMock.mockResolvedValue(Response.json(searchFixture));

    await client.searchJobs({
      keywords: 'node developer',
      locationName: 'London',
      resultsToTake: 50,
      resultsToSkip: 0,
    });

    const url = new URL(fetchMock.mock.calls[0][0] as string);
    expect(url.origin + url.pathname).toBe(
      'https://www.reed.co.uk/api/1.0/search',
    );
    expect(Object.fromEntries(url.searchParams)).toEqual({
      keywords: 'node developer',
      locationName: 'London',
      resultsToTake: '50',
      resultsToSkip: '0',
    });
  });

  it('leaves out search params that are not set', async () => {
    fetchMock.mockResolvedValue(Response.json(searchFixture));

    await client.searchJobs({ keywords: 'node', locationName: undefined });

    expect(fetchMock.mock.calls[0][0]).toBe(
      'https://www.reed.co.uk/api/1.0/search?keywords=node',
    );
  });

  it('sends the API key as the Basic auth username with no password', async () => {
    fetchMock.mockResolvedValue(Response.json(searchFixture));

    await client.searchJobs({ keywords: 'node' });

    const headers = new Headers(fetchMock.mock.calls[0][1]?.headers);
    const [scheme, credentials] = headers.get('Authorization')!.split(' ');
    expect(scheme).toBe('Basic');
    expect(Buffer.from(credentials, 'base64').toString()).toBe('test-key:');
  });

  it('returns the search results', async () => {
    fetchMock.mockResolvedValue(Response.json(searchFixture));

    await expect(client.searchJobs({ keywords: 'node' })).resolves.toEqual(
      searchFixture,
    );
  });

  it('returns the details of one job', async () => {
    fetchMock.mockResolvedValue(Response.json(detailsFixture));

    await expect(client.getJobDetails(90000001)).resolves.toEqual(
      detailsFixture,
    );
    expect(fetchMock.mock.calls[0][0]).toBe(
      'https://www.reed.co.uk/api/1.0/jobs/90000001',
    );
  });

  it.each([429, 500])('retries on %i then succeeds', async (status) => {
    fetchMock
      .mockResolvedValueOnce(new Response(null, { status }))
      .mockResolvedValueOnce(Response.json(searchFixture));

    const search = client.searchJobs({ keywords: 'node' });

    await vi.advanceTimersByTimeAsync(999);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);

    await expect(search).resolves.toEqual(searchFixture);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it.each([
    ['a timeout', new DOMException('Timed out', 'TimeoutError')],
    ['a network error', new TypeError('fetch failed')],
  ])('retries after %s then succeeds', async (_name, error) => {
    fetchMock
      .mockRejectedValueOnce(error)
      .mockResolvedValueOnce(Response.json(searchFixture));

    const search = client.searchJobs({ keywords: 'node' });

    await vi.advanceTimersByTimeAsync(999);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);

    await expect(search).resolves.toEqual(searchFixture);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('gives up with a clear error after 3 retries that time out', async () => {
    fetchMock.mockRejectedValue(new DOMException('Timed out', 'TimeoutError'));

    const failure = expect(
      client.searchJobs({ keywords: 'node' }),
    ).rejects.toThrow('Reed took too long to respond');
    await vi.advanceTimersByTimeAsync(7000);

    await failure;
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });

  it('gives up after 3 retries, waiting longer each time', async () => {
    fetchMock.mockImplementation(() =>
      Promise.resolve(new Response(null, { status: 503 })),
    );

    const failure = expect(
      client.searchJobs({ keywords: 'node' }),
    ).rejects.toThrow('Reed request failed with status 503');

    await vi.advanceTimersByTimeAsync(1000);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(2000);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    await vi.advanceTimersByTimeAsync(4000);
    expect(fetchMock).toHaveBeenCalledTimes(4);

    await failure;
  });

  it.each([403, 404])('does not retry on %i', async (status) => {
    fetchMock.mockResolvedValue(new Response(null, { status }));

    await expect(client.getJobDetails(1)).rejects.toThrow(
      `Reed request failed with status ${status}`,
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('throws a clear error on 401 without retrying', async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 401 }));

    await expect(client.searchJobs({ keywords: 'node' })).rejects.toThrow(
      'Reed rejected the API key',
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it.each([undefined, ''])(
    'throws without calling Reed when the key is %j',
    async (key) => {
      config.get.mockReturnValue(key);

      await expect(client.searchJobs({ keywords: 'node' })).rejects.toThrow(
        'REED_API_KEY is missing',
      );
      expect(fetchMock).not.toHaveBeenCalled();
    },
  );
});
