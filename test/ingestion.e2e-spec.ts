import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { AppModule } from '../src/app.module.js';
import { IngestionService } from '../src/ingestion/ingestion.service.js';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { ReedClient } from '../src/reed/reed.client.js';
import type { ReedSearchResponse } from '../src/reed/reed.types.js';

const searchFixture = JSON.parse(
  readFileSync(new URL('./fixtures/reed/search.json', import.meta.url), 'utf8'),
) as ReedSearchResponse;

// The database may hold real data, so only touch rows made by this test.
const fixtureJobs = {
  source: 'reed',
  externalId: { in: searchFixture.results.map(({ jobId }) => String(jobId)) },
};
// A unique message makes the failed run easy to find.
const failureMessage = `Fake Reed failure ${randomUUID()}`;

describe('Ingestion (e2e)', () => {
  const searchJobs = vi.fn<ReedClient['searchJobs']>();
  const fetchRunIds: string[] = [];
  let app: INestApplication;
  let prisma: PrismaService;
  let ingestion: IngestionService;

  async function deleteTestRows() {
    await prisma.job.deleteMany({ where: fixtureJobs });
    await prisma.fetchRun.deleteMany({
      where: { OR: [{ id: { in: fetchRunIds } }, { error: failureMessage }] },
    });
  }

  async function runFetch() {
    const summary = await ingestion.runReedFetch();
    fetchRunIds.push(summary.fetchRunId);
    return summary;
  }

  beforeAll(async () => {
    const module = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(ReedClient)
      .useValue({ searchJobs })
      .compile();

    app = module.createNestApplication();
    await app.init();
    prisma = app.get(PrismaService);
    ingestion = app.get(IngestionService);
  });

  beforeEach(async () => {
    searchJobs.mockReset().mockResolvedValue(searchFixture);
    await deleteTestRows();
  });

  afterAll(async () => {
    await deleteTestRows();
    await app.close();
  });

  it('saves new jobs, then updates them without adding duplicates', async () => {
    const firstRun = await runFetch();

    expect(firstRun).toMatchObject({ jobsFound: 3, jobsNew: 3 });
    expect(await prisma.job.count({ where: fixtureJobs })).toBe(3);

    // Change the saved rows to see what the second run overwrites.
    await prisma.job.updateMany({
      where: fixtureJobs,
      data: { title: 'Old title', description: 'Full description' },
    });
    const secondRun = await runFetch();

    expect(secondRun).toMatchObject({ jobsFound: 3, jobsNew: 0 });
    const jobs = await prisma.job.findMany({
      where: fixtureJobs,
      orderBy: { externalId: 'asc' },
    });
    expect(jobs.map((job) => job.title)).toEqual(
      searchFixture.results.map((result) => result.jobTitle),
    );
    expect(jobs.map((job) => job.description)).toEqual(
      Array(3).fill('Full description'),
    );

    const runs = await prisma.fetchRun.findMany({
      where: { id: { in: [firstRun.fetchRunId, secondRun.fetchRunId] } },
      orderBy: { startedAt: 'asc' },
    });
    expect(runs).toMatchObject([
      { status: 'success', jobsFound: 3, jobsNew: 3, error: null },
      { status: 'success', jobsFound: 3, jobsNew: 0, error: null },
    ]);
    expect(runs.every((run) => run.finishedAt !== null)).toBe(true);
  });

  it('saves the error when Reed fails', async () => {
    searchJobs.mockRejectedValue(new Error(failureMessage));

    await expect(ingestion.runReedFetch()).rejects.toThrow(failureMessage);

    const runs = await prisma.fetchRun.findMany({
      where: { error: failureMessage },
    });
    expect(runs).toMatchObject([{ source: 'reed', status: 'failed' }]);
    expect(runs[0].finishedAt).not.toBeNull();
    expect(await prisma.job.count({ where: fixtureJobs })).toBe(0);
  });
});
