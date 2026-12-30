import { Injectable, Logger } from '@nestjs/common';
import type { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { ReedClient } from '../reed/reed.client.js';
import type { ReedSearchResult } from '../reed/reed.types.js';
import { mapReedSearchResult, REED_SOURCE } from './reed-job.mapper.js';
import {
  MAX_PAGES_PER_TERM,
  REED_SEARCH_TERMS,
  RESULTS_PER_PAGE,
} from './search-terms.js';

/** Saving in batches keeps each query below PostgreSQL's parameter limit. */
const SAVE_BATCH_SIZE = 500;

export interface FetchSummary {
  fetchRunId: string;
  jobsFound: number;
  jobsNew: number;
}

@Injectable()
export class IngestionService {
  private readonly logger = new Logger(IngestionService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly reed: ReedClient,
  ) {}

  async runReedFetch(): Promise<FetchSummary> {
    const { id: fetchRunId } = await this.prisma.fetchRun.create({
      data: { source: REED_SOURCE, status: 'running' },
    });

    try {
      const results = await this.fetchUniqueResults();
      const jobs = this.mapResults(results);
      const jobsFound = results.length;
      const jobsNew = await this.saveJobs(jobs);

      await this.prisma.fetchRun.update({
        where: { id: fetchRunId },
        data: {
          status: 'success',
          finishedAt: new Date(),
          jobsFound,
          jobsNew,
        },
      });
      this.logger.log(
        `Reed fetch finished: ${jobsFound} found, ${jobsNew} new, ${jobsFound - jobs.length} skipped`,
      );

      return { fetchRunId, jobsFound, jobsNew };
    } catch (error) {
      await this.markFailed(fetchRunId, error);
      throw error;
    }
  }

  private async fetchUniqueResults(): Promise<ReedSearchResult[]> {
    // The same job can appear under several terms, so key by jobId.
    const unique = new Map<number, ReedSearchResult>();
    for (const term of REED_SEARCH_TERMS) {
      for (const result of await this.fetchTerm(term)) {
        unique.set(result.jobId, result);
      }
    }
    return [...unique.values()];
  }

  private async fetchTerm(keywords: string): Promise<ReedSearchResult[]> {
    const found: ReedSearchResult[] = [];

    for (let page = 0; page < MAX_PAGES_PER_TERM; page++) {
      const { results, totalResults } = await this.reed.searchJobs({
        keywords,
        resultsToTake: RESULTS_PER_PAGE,
        resultsToSkip: page * RESULTS_PER_PAGE,
      });
      found.push(...results);

      // An empty page is also shorter than a full one.
      if (results.length < RESULTS_PER_PAGE || found.length >= totalResults) {
        break;
      }
    }

    return found;
  }

  private mapResults(results: ReedSearchResult[]): Prisma.JobCreateManyInput[] {
    const jobs: Prisma.JobCreateManyInput[] = [];
    for (const result of results) {
      try {
        jobs.push(mapReedSearchResult(result));
      } catch (error) {
        this.logger.warn(
          `Skipped Reed job ${result.jobId}: ${getErrorMessage(error)}`,
        );
      }
    }
    return jobs;
  }

  /** Inserts new jobs, updates existing ones, and returns how many were new. */
  private async saveJobs(jobs: Prisma.JobCreateManyInput[]): Promise<number> {
    let jobsNew = 0;
    for (let start = 0; start < jobs.length; start += SAVE_BATCH_SIZE) {
      jobsNew += await this.saveBatch(
        jobs.slice(start, start + SAVE_BATCH_SIZE),
      );
    }
    return jobsNew;
  }

  private async saveBatch(jobs: Prisma.JobCreateManyInput[]): Promise<number> {
    const existing = await this.prisma.job.findMany({
      where: {
        source: REED_SOURCE,
        externalId: { in: jobs.map((job) => job.externalId) },
      },
      select: { externalId: true },
    });
    const existingIds = new Set(existing.map((job) => job.externalId));

    const { count } = await this.prisma.job.createMany({
      data: jobs.filter((job) => !existingIds.has(job.externalId)),
      skipDuplicates: true,
    });

    for (const job of jobs.filter((job) => existingIds.has(job.externalId))) {
      // Search results only have a shortened description, so keep the saved one.
      const { source, externalId, description: _description, ...fresh } = job;
      await this.prisma.job.update({
        where: { source_externalId: { source, externalId } },
        data: fresh,
      });
    }

    return count;
  }

  private async markFailed(fetchRunId: string, error: unknown): Promise<void> {
    try {
      await this.prisma.fetchRun.update({
        where: { id: fetchRunId },
        data: {
          status: 'failed',
          finishedAt: new Date(),
          error: getErrorMessage(error),
        },
      });
    } catch (updateError) {
      // Only log this, so the caller still gets the original error.
      this.logger.error('Could not mark the fetch run as failed', updateError);
    }
  }
}

function getErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
