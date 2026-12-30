import { readFileSync } from 'node:fs';
import type { ReedSearchResponse } from '../reed/reed.types.js';
import { mapReedSearchResult, parseUkDate } from './reed-job.mapper.js';

const fixtureUrl = new URL(
  '../../test/fixtures/reed/search.json',
  import.meta.url,
);
const { results } = JSON.parse(
  readFileSync(fixtureUrl, 'utf8'),
) as ReedSearchResponse;

describe('parseUkDate', () => {
  it.each([
    ['11/12/2026', '2026-12-11T00:00:00.000Z'],
    ['01/07/2026', '2026-07-01T00:00:00.000Z'],
    ['29/02/2028', '2028-02-29T00:00:00.000Z'],
  ])('reads %s as day/month/year at UTC midnight', (text, expected) => {
    expect(parseUkDate(text).toISOString()).toBe(expected);
  });

  it.each(['2026-12-11', '31/02/2026', '29/02/2026', '01/13/2026', ''])(
    'throws a clear error for "%s"',
    (text) => {
      expect(() => parseUkDate(text)).toThrow(`Invalid UK date "${text}"`);
    },
  );
});

describe('mapReedSearchResult', () => {
  it('maps every field', () => {
    expect(mapReedSearchResult(results[0])).toEqual({
      source: 'reed',
      externalId: '90000001',
      title: 'Graduate Node.js Developer',
      company: 'Bramblegate Software',
      location: 'London',
      salaryMin: 32000,
      salaryMax: 38000,
      currency: 'GBP',
      description: results[0].jobDescription,
      url: 'https://www.reed.co.uk/jobs/graduate-nodejs-developer/90000001',
      postedAt: new Date('2026-12-11T00:00:00.000Z'),
      expiresAt: new Date('2027-01-22T00:00:00.000Z'),
      applications: 14,
    });
  });

  it('uses null for a missing salary and currency', () => {
    expect(mapReedSearchResult(results[2])).toMatchObject({
      externalId: '90000003',
      salaryMin: null,
      salaryMax: null,
      currency: null,
    });
  });

  it('rounds salaries to whole numbers', () => {
    expect(
      mapReedSearchResult({
        ...results[0],
        minimumSalary: 12.4,
        maximumSalary: 15.5,
      }),
    ).toMatchObject({ salaryMin: 12, salaryMax: 16 });
  });

  it('uses null for an empty company and expiry date', () => {
    expect(
      mapReedSearchResult({
        ...results[0],
        employerName: '',
        expirationDate: '',
      }),
    ).toMatchObject({ company: null, expiresAt: null });
  });

  it('throws when the posted date is invalid', () => {
    expect(() =>
      mapReedSearchResult({ ...results[0], date: '31/02/2026' }),
    ).toThrow('Invalid UK date "31/02/2026"');
  });
});
