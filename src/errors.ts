import catalog from './public-errors.json' with { type: 'json' };

// The CLI, MCP server and Python skill use the same public vocabulary. Never
// display a response's free-form message, including on an unrecognized error.
const messages = new Map(Object.entries(catalog.messages));
for (const prefix of ['constellation.', 'stories.']) {
  for (const [code, message] of Object.entries(catalog.project)) messages.set(prefix + code, message);
}
const reasons = new Map(Object.entries(catalog.reasons));
const taskCodes = new Set([...messages.keys(), ...reasons.keys(), ...Object.keys(catalog.project), ...catalog.taskCodes]);

function publicMessage(code?: string, reason?: string): string {
  if ((code === 'upstream_error' || code === 'content_policy') && reason && reason !== 'unknown')
    return reasons.get(reason) ?? catalog.messages.internal_error;
  return messages.get(code ?? '') ?? catalog.messages.internal_error;
}

export function publicId(value: unknown, key: string): string | undefined {
  if (typeof value !== 'string' || !/^[a-z0-9._:-]{1,128}$/i.test(value) || value === '.' || value === '..')
    return undefined;
  if ((key && value.includes(key)) || /sk-cal-|(?:^|[^a-z0-9])sk-|bearer|secret|provider|upstream|supplier|\.(?:com|org|net|io|dev|internal|invalid)$/i.test(value))
    return undefined;
  return value;
}

function count(value: unknown, min: number): number | undefined {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= min ? value : undefined;
}

function retryHeader(value: string | null): string | undefined {
  if (!value) return undefined;
  if (/^[0-9]{1,16}$/.test(value) && Number.isSafeInteger(Number(value))) return value;
  // Preserve canonical HTTP dates while rejecting arbitrary header text.
  if (value.length === 29 && new Date(value).toUTCString() === value) return value;
  return undefined;
}

function concurrencyMessage(active?: number, limit?: number, required?: number): string {
  if (active === undefined || limit === undefined) return catalog.messages.concurrency_limit;
  if (required !== undefined) {
    const next = required > limit ? 'Reduce the number of shots.' : 'Wait for enough jobs to finish.';
    return `This request needs ${required} slots. ${active} of ${limit} are in use. ${next}`;
  }
  return `Generation concurrency limit reached (${active}/${limit}). Wait for a job to finish before submitting again.`;
}

function member(value: unknown, options: string[]): string | undefined {
  return typeof value === 'string' && options.includes(value) ? value : undefined;
}

export class CallirraError extends Error {
  override readonly name = 'CallirraError';
  constructor(
    message: string,
    readonly status: number,
    readonly code?: string,
    readonly requestId?: string,
    readonly jobId?: string,
    readonly statusUrl?: string,
    readonly param?: string,
    readonly failureReason?: string,
    readonly failureSubject?: string,
    readonly retryAfter?: string,
    readonly active?: number,
    readonly limit?: number,
    readonly required?: number,
    readonly type?: string,
  ) {
    super(message);
  }

  static async fromResponse(response: Response, apiKey: string): Promise<CallirraError> {
    const body = await response.json().catch(() => null) as { error?: Record<string, unknown> } | null;
    const error = body?.error ?? {};
    const { status, headers } = response;
    const code = typeof error.code === 'string' && messages.has(error.code) ? error.code : undefined;
    const param = member(error.param, catalog.fields);
    const concurrency = status === 429 && (code === 'concurrency_limit' ||
      (code === 'rate_limit_exceeded' && param === 'concurrency'));
    const active = concurrency ? count(error.active, 0) : undefined;
    const limit = concurrency ? count(error.limit, 1) : undefined;
    const required = concurrency ? count(error.required, 2) : undefined;
    const reason = typeof error.failure_reason === 'string' && reasons.has(error.failure_reason)
      ? error.failure_reason : undefined;
    const jobId = publicId(error.job_id, apiKey);
    const statusUrl = jobId ? '/v1/images/jobs/' + encodeURIComponent(jobId) : undefined;
    const type = status === 429 ? 'rate_limit_error' : status >= 500 ? 'server_error' : 'invalid_request_error';
    return new CallirraError(
      concurrency ? concurrencyMessage(active, limit, required) : publicMessage(code, reason),
      status, code, publicId(error.request_id, apiKey) ?? publicId(headers.get('x-request-id'), apiKey),
      jobId, error.status_url === statusUrl ? statusUrl : undefined, param,
      reason, member(error.failure_subject, catalog.subjects),
      retryHeader(headers.get('retry-after')),
      active, limit, required,
      error.type === type ? type : undefined,
    );
  }

  /** Optional public metadata in the same format for CLI and MCP consumers. */
  details() {
    return {
      status: this.status, type: this.type, code: this.code, param: this.param,
      request_id: this.requestId, job_id: this.jobId, status_url: this.statusUrl,
      failure_reason: this.failureReason, failure_subject: this.failureSubject,
      retry_after: this.retryAfter, active: this.active, limit: this.limit, required: this.required,
    };
  }
}

/** A successful lookup may include a historical failure. Keep task state and
 * outputs intact while replacing any legacy diagnostics with public fields. */
function cleanTask(task: unknown): void {
  if (!task || typeof task !== 'object') return;
  const row = task as Record<string, unknown>;
  for (const [code, message, reason, subject] of [
    ['error_code', 'error_message', 'failure_reason', 'failure_subject'],
    ['errorCode', 'errorMessage', 'failureReason', 'failureSubject'],
  ] as const) {
    if (row[code] != null && (typeof row[code] !== 'string' || !taskCodes.has(row[code])))
      row[code] = 'internal_error';
    if (row[reason] != null && (typeof row[reason] !== 'string' || !reasons.has(row[reason])))
      row[reason] = null;
    if (row[subject] != null) row[subject] = member(row[subject], catalog.subjects) ?? null;
    if (row[message] != null) row[message] = publicMessage(row[code] as string, row[reason] as string);
  }
  if (Array.isArray(row.steps)) row.steps.forEach(cleanTask);
}

export function cleanTaskErrors(payload: unknown, path: string): void {
  if (!payload || typeof payload !== 'object') return;
  const result = payload as Record<string, unknown>;
  cleanTask(result.job);
  cleanTask(result.run);
  for (const list of [result.jobs, result.runs, path.split('?')[0] === '/v1/videos' && result.data]) {
    if (Array.isArray(list)) list.forEach(cleanTask);
  }
}
