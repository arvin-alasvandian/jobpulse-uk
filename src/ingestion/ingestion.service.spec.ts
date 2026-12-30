import { Logger } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { MockInstance } from 'vitest';
import { PrismaService } from '../prisma/prisma.service.js';
import { ReedClient } from '../reed/reed.client.js';
import type { ReedSearchResult } from '../reed/reed.types.js';
import { IngestionService } from './ingestion.service.js';
import {
  MAX_PAGES_PER_TERM,
  REED_SEARCH_TERMS,
  RESULTS_PER_PAGE,
} from './search-terms.js';

const [firstTerm, secondTerm] = REED_SEARCH_TERMS;

function makeJob(jobId: number, date = '11/12/2026'): ReedSearchResult {
  return {
    jobId,
    employerName: 'Bramblegate Software',
    jobTitle: `Developer ${jobId}`,
    locationName: 'London',
    expirationDate: '22/01/2027',
    date,
    jobDescription: 'Short description...',
    applications: 1,
    jobUrl: `https://www.reed.co.uk/jobs/developer/${jobId}`,
  };
}

function makePage(firstId: number, length = RESULTS_PER_PAGE) {
  return Array.from({ length }, (_, index) => makeJob(firstId + index));
}

describe('IngestionService', () => {
  const searchJobs = vi.fn<ReedClient['searchJobs']>();
  const prisma = {
    fetchRun: { create: vi.fn(), update: vi.fn() },
    job: {
      findMany: vi.fn(),
      createMany: vi.fn<(args: { data: unknown[] }) => unknown>(),
      update: vi.fn(),
    },
  };
  let service: IngestionService;
  let logWarning: MockInstance;

  /** Gives each term its own pages. Anything not listed is an empty page. */
  function setPages(
    pages: Record<string, ReedSearchResult[][]>,
    totalResults = 10_000,
  ) {
    searchJobs.mockImplementation(({ keywords = '', resultsToSkip = 0 }) =>
      Promise.resolve({
        results: pages[keywords]?.[resultsToSkip / RESULTS_PER_PAGE] ?? [],
        totalResults,
      }),
    );
  }

  function getSkips(term: string) {
    return searchJobs.mock.calls
      .filter(([params]) => params.keywords === term)
      .map(([params]) => params.resultsToSkip);
  }

  beforeEach(async () => {
    vi.resetAllMocks();
    vi.spyOn(Logger.prototype, 'log').mockReturnValue(undefined);
    logWarning = vi.spyOn(Logger.prototype, 'warn').mockReturnValue(undefined);
    vi.spyOn(Logger.prototype, 'error').mockReturnValue(undefined);
    prisma.fetchRun.create.mockResolvedValue({ id: 'run-1' });
    prisma.job.findMany.mockResolvedValue([]);
    prisma.job.createMany.mockImplementation(({ data }) =>
      Promise.resolve({ count: data.length }),
    );

    const module = await Test.createTestingModule({
      providers: [
        IngestionService,
        { provide: PrismaService, useValue: prisma },
        { provide: ReedClient, useValue: { searchJobs } },
      ],
    }).compile();

    service = module.get(IngestionService);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('records a running fetch, then a successful one', async () => {
    setPages({ [firstTerm]: [[makeJob(1), makeJob(2)]] });

    await expect(service.runReedFetch()).resolves.toEqual({
      fetchRunId: 'run-1',
      jobsFound: 2,
      jobsNew: 2,
    });

    expect(prisma.fetchRun.create).toHaveBeenCalledWith({
      data: { source: 'reed', status: 'running' },
    });
    expect(prisma.fetchRun.update).toHaveBeenCalledExactlyOnceWith({
      where: { id: 'run-1' },
      data: {
        status: 'success',
        finishedAt: expect.any(Date),
        jobsFound: 2,
        jobsNew: 2,
      },
    });
  });

  it('stops paging on a short page', async () => {
    setPages({ [firstTerm]: [makePage(1), makePage(101, 5)] });

    await service.runReedFetch();

    expect(getSkips(firstTerm)).toEqual([0, 100]);
    expect(getSkips(secondTerm)).toEqual([0]);
  });

  it('stops paging when totalResults is reached', async () => {
    setPages({ [firstTerm]: [makePage(1), makePage(101)] }, 200);

    await service.runReedFetch();

    expect(getSkips(firstTerm)).toEqual([0, 100]);
  });

  it('never requests more than MAX_PAGES_PER_TERM pages', async () => {
    const pages = Array.from({ length: MAX_PAGES_PER_TERM + 2 }, (_, page) =>
      makePage(page * RESULTS_PER_PAGE + 1),
    );
    setPages({ [firstTerm]: pages });

    const { jobsFound, jobsNew } = await service.runReedFetch();

    expect(getSkips(firstTerm)).toHaveLength(MAX_PAGES_PER_TERM);
    expect(jobsFound).toBe(MAX_PAGES_PER_TERM * RESULTS_PER_PAGE);
    expect(jobsNew).toBe(jobsFound);
  });

  it('adds up new jobs across several save batches', async () => {
    setPages({
      [firstTerm]: [1, 101, 201, 301, 401].map((id) => makePage(id)),
      [secondTerm]: [makePage(501, 20)],
    });

    await expect(service.runReedFetch()).resolves.toMatchObject({
      jobsFound: 520,
      jobsNew: 520,
    });
    expect(
      prisma.job.createMany.mock.calls.map(([{ data }]) => data.length),
    ).toEqual([500, 20]);
  });

  it('saves a job found under two terms once', async () => {
    setPages({
      [firstTerm]: [[makeJob(1), makeJob(2)]],
      [secondTerm]: [[makeJob(2), makeJob(3)]],
    });

    await expect(service.runReedFetch()).resolves.toMatchObject({
      jobsFound: 3,
      jobsNew: 3,
    });
    expect(prisma.job.createMany).toHaveBeenCalledExactlyOnceWith({
      data: ['1', '2', '3'].map((externalId) =>
        expect.objectContaining({ externalId }),
      ),
      skipDuplicates: true,
    });
  });

  it('updates an existing job without touching its description', async () => {
    setPages({ [firstTerm]: [[makeJob(1), makeJob(2)]] });
    prisma.job.findMany.mockResolvedValue([{ externalId: '1' }]);

    await expect(service.runReedFetch()).resolves.toMatchObject({
      jobsFound: 2,
      jobsNew: 1,
    });

    expect(prisma.job.update).toHaveBeenCalledExactlyOnceWith({
      where: { source_externalId: { source: 'reed', externalId: '1' } },
      data: expect.objectContaining({ title: 'Developer 1', applications: 1 }),
    });
    expect(prisma.job.update.mock.calls[0][0].data).not.toHaveProperty(
      'description',
    );
  });

  it('skips a job that cannot be mapped and saves the rest', async () => {
    setPages({ [firstTerm]: [[makeJob(1, '31/02/2026'), makeJob(2)]] });

    await expect(service.runReedFetch()).resolves.toMatchObject({
      jobsFound: 2,
      jobsNew: 1,
    });

    expect(prisma.job.createMany).toHaveBeenCalledExactlyOnceWith({
      data: [expect.objectContaining({ externalId: '2' })],
      skipDuplicates: true,
    });
    expect(logWarning).toHaveBeenCalledWith(
      expect.stringContaining('Skipped Reed job 1'),
    );
  });

  it('marks the run as failed and rethrows when Reed fails', async () => {
    const error = new Error('Reed rejected the API key');
    searchJobs.mockRejectedValue(error);

    await expect(service.runReedFetch()).rejects.toBe(error);

    expect(prisma.fetchRun.update).toHaveBeenCalledExactlyOnceWith({
      where: { id: 'run-1' },
      data: {
        status: 'failed',
        finishedAt: expect.any(Date),
        error: 'Reed rejected the API key',
      },
    });
    expect(prisma.job.createMany).not.toHaveBeenCalled();
  });

  it('keeps the original error when the run cannot be marked as failed', async () => {
    const error = new Error('Reed rejected the API key');
    searchJobs.mockRejectedValue(error);
    prisma.fetchRun.update.mockRejectedValue(new Error('database is down'));

    await expect(service.runReedFetch()).rejects.toBe(error);
  });
});
