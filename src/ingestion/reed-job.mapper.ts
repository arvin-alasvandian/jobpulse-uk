import type { Prisma } from '../generated/prisma/client.js';
import type { ReedSearchResult } from '../reed/reed.types.js';

export const REED_SOURCE = 'reed';

/** Turns "dd/mm/yyyy" into a Date at midnight UTC. */
export function parseUkDate(text: string): Date {
  const match = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(text);
  if (match) {
    const [day, month, year] = match.slice(1).map(Number);
    const date = new Date(Date.UTC(year, month - 1, day));

    // Date turns 31/02 into 03/03, so check that nothing moved.
    if (
      date.getUTCFullYear() === year &&
      date.getUTCMonth() === month - 1 &&
      date.getUTCDate() === day
    ) {
      return date;
    }
  }

  throw new Error(`Invalid UK date "${text}", expected dd/mm/yyyy`);
}

export function mapReedSearchResult(
  result: ReedSearchResult,
): Prisma.JobCreateManyInput {
  return {
    source: REED_SOURCE,
    externalId: String(result.jobId),
    title: result.jobTitle,
    company: result.employerName || null,
    location: result.locationName || null,
    salaryMin: roundOrNull(result.minimumSalary),
    salaryMax: roundOrNull(result.maximumSalary),
    currency: result.currency || null,
    description: result.jobDescription,
    url: result.jobUrl,
    postedAt: parseUkDate(result.date),
    expiresAt: result.expirationDate
      ? parseUkDate(result.expirationDate)
      : null,
    applications: result.applications,
  };
}

function roundOrNull(value: number | null | undefined): number | null {
  return value == null ? null : Math.round(value);
}
