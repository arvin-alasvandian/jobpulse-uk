import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from '../config/env.validation.js';
import type {
  ReedJobDetails,
  ReedSearchParams,
  ReedSearchResponse,
} from './reed.types.js';

const BASE_URL = 'https://www.reed.co.uk/api/1.0';
const TIMEOUT_MS = 10_000;
const MAX_RETRIES = 3;
const FIRST_RETRY_DELAY_MS = 1_000;

/** A temporary problem, so the same request may work if sent again. */
class RetryableError extends Error {}

@Injectable()
export class ReedClient {
  constructor(private readonly config: ConfigService<Env, true>) {}

  searchJobs(params: ReedSearchParams): Promise<ReedSearchResponse> {
    const query = new URLSearchParams();
    for (const [name, value] of Object.entries(params)) {
      if (value !== undefined) {
        query.set(name, String(value));
      }
    }

    return this.get<ReedSearchResponse>(`/search?${query}`);
  }

  getJobDetails(jobId: number): Promise<ReedJobDetails> {
    return this.get<ReedJobDetails>(`/jobs/${jobId}`);
  }

  private async get<T>(path: string): Promise<T> {
    const headers = { Authorization: this.getAuthHeader() };

    for (let retries = 0; ; retries++) {
      try {
        return await this.send<T>(path, headers);
      } catch (error) {
        if (!(error instanceof RetryableError) || retries === MAX_RETRIES) {
          throw error;
        }
      }

      // Waits 1s, 2s, then 4s.
      await sleep(FIRST_RETRY_DELAY_MS * 2 ** retries);
    }
  }

  private async send<T>(
    path: string,
    headers: Record<string, string>,
  ): Promise<T> {
    let response: Response;
    let body: string;
    try {
      response = await fetch(`${BASE_URL}${path}`, {
        headers,
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      body = await response.text();
    } catch (error) {
      const timedOut = error instanceof Error && error.name === 'TimeoutError';
      throw new RetryableError(
        timedOut ? 'Reed took too long to respond' : 'Could not reach Reed',
        { cause: error },
      );
    }

    if (response.ok) {
      return JSON.parse(body) as T;
    }

    if (response.status === 401) {
      throw new Error('Reed rejected the API key');
    }

    const message = `Reed request failed with status ${response.status}`;
    if (response.status === 429 || response.status >= 500) {
      throw new RetryableError(message);
    }
    throw new Error(message);
  }

  private getAuthHeader(): string {
    const apiKey = this.config.get('REED_API_KEY', { infer: true });
    if (!apiKey) {
      throw new Error('REED_API_KEY is missing. Add it to your .env file.');
    }

    // Reed uses the API key as the username, with an empty password.
    return `Basic ${Buffer.from(`${apiKey}:`).toString('base64')}`;
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
