export interface ReedSearchParams {
  keywords?: string;
  locationName?: string;
  /** Results per page, 100 at most. */
  resultsToTake?: number;
  resultsToSkip?: number;
}

interface ReedJobBase {
  jobId: number;
  employerName: string;
  jobTitle: string;
  locationName: string;
  /** Salary fields are empty when the employer hides the salary. */
  minimumSalary?: number | null;
  maximumSalary?: number | null;
  currency?: string | null;
  /** UK format: day/month/year, for example "11/12/2026". */
  expirationDate: string;
  jobUrl: string;
}

export interface ReedSearchResult extends ReedJobBase {
  /** UK format: day/month/year. */
  date: string;
  /** Cut short by Reed. Use the job details for the full text. */
  jobDescription: string;
  applications: number;
}

export interface ReedSearchResponse {
  results: ReedSearchResult[];
  totalResults: number;
}

export interface ReedJobDetails extends ReedJobBase {
  employerId: number;
  yearlyMinimumSalary?: number | null;
  yearlyMaximumSalary?: number | null;
  /** For example "per annum" or "per day". */
  salaryType?: string | null;
  /** The salary as text, for example "£32,000 - £38,000 per annum". */
  salary?: string | null;
  /** UK format: day/month/year. Called "date" in search results. */
  datePosted: string;
  externalUrl?: string | null;
  partTime: boolean;
  fullTime: boolean;
  /** For example "Permanent" or "Contract". */
  contractType?: string | null;
  /** The full description. It can contain HTML. */
  jobDescription: string;
  /** Called "applications" in search results. */
  applicationCount: number;
}
