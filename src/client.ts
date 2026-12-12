import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type {
  Asset,
  AssetChange,
  AssetCollection,
  AssetCreate,
  AssetQuery,
  PolishAllowance,
  PolishQuote,
  PolishRun,
  CapabilityCatalog,
  VideoRequest,
  GenerationQuote,
  ImageRequest,
  ImageResponse,
  ImageJob,
  ImageJobQuery,
  VideoJob,
  MediaReference,
  ModelView,
  PageQuery,
  PolishDraft,
  PolishRequest,
  WaitOptions,
  WorkflowGraph,
  WorkflowCatalog,
  WorkflowQuote,
  WorkflowPlan,
  WorkflowPlanRequest,
  WorkflowProject,
  WorkflowRun,
  WorkflowRunRequest,
} from './types.js';
export * from './types.js';

export const DEFAULT_API_BASE = 'https://api.callirra.com';
export const KEY_PREFIX = 'sk-cal-';
const STORYBOARD_PATH = '/v1/templates/storyboard/compose';

// JSON-based callers also use the SDK. Reject unknown controls before a paid
// request so generation cannot silently diverge from its quote.
const imageFields = new Set<string>([
  'model', 'prompt', 'operation', 'parameters', 'image_asset_ids', 'scene', 'studio', 'n',
  'size', 'resolution', 'quality', 'aspect_ratio', 'image_input', 'reference_images',
  'google_search', 'output_format',
] satisfies (keyof ImageRequest)[]);
const videoFields = new Set<string>([
  'model', 'prompt', 'operation', 'parameters', 'mode', 'resolution', 'duration', 'duration_seconds',
  'aspect_ratio', 'generate_audio', 'frame_images', 'input_references', 'input_images', 'input_videos',
  'audio_input', 'seed', 'seedance_mode', 'kling_mode', 'camera_fixed', 'kling_orientation',
  'background_source', 'output_format', 'return_last_frame', 'audio_setting',
] satisfies (keyof VideoRequest)[]);
function checkMediaFields(input: ImageRequest | VideoRequest, fields: Set<string>) {
  const invalid = Object.keys(input).find(field => !fields.has(field));
  if (invalid) throw new Error(`Unsupported generation field: ${invalid}.`);
  if (fields === imageFields && input.output_format !== undefined &&
      !['png', 'jpeg', 'webp'].includes(input.output_format)) {
    throw new Error('Choose png, jpeg or webp for image output.');
  }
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
  ) {
    super(message);
  }
}

export function redactSecrets(value: string): string {
  return value.replace(/sk-cal-[A-Za-z0-9_-]+/g, '[REDACTED]');
}

function query(values: object, maximum = 100): string {
  const entries = Object.entries(values).filter(([, value]) => value !== undefined);
  for (const [name, value] of entries) {
    if (
      (name === 'take' || name === 'limit') &&
      (!Number.isInteger(value) || Number(value) < 1 || Number(value) > maximum)
    )
      throw new Error(`${name} must be an integer between 1 and ${maximum}.`);
    if ((name === 'cursor' || name === 'skip') && (!/^\d+$/.test(String(value)) || Number(value) > 2_147_483_647))
      throw new Error(`${name} must be a nonnegative bounded offset.`);
  }
  const encoded = new URLSearchParams(
    entries.map(([key, value]): [string, string] => [key, String(value)]),
  );
  return encoded.size ? `?${encoded}` : '';
}

function waitSettings(options: WaitOptions) {
  const timeoutMs = options.timeoutMs ?? 900_000,
    intervalMs = options.intervalMs ?? 2_000;
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0 || timeoutMs > 3_600_000)
    throw new Error('timeoutMs must be greater than zero and at most 3600000.');
  if (!Number.isFinite(intervalMs) || intervalMs <= 0 || intervalMs > 60_000)
    throw new Error('intervalMs must be greater than zero and at most 60000.');
  const deadline = AbortSignal.timeout(timeoutMs);
  return {
    intervalMs,
    signal: options.signal ? AbortSignal.any([options.signal, deadline]) : deadline,
  };
}

async function pause(ms: number, signal: AbortSignal): Promise<void> {
  signal.throwIfAborted();
  await new Promise<void>((resolve, reject) => {
    const abort = () => {
      clearTimeout(timer);
      reject(signal.reason);
    };
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', abort);
      resolve();
    }, ms);
    signal.addEventListener('abort', abort, { once: true });
  });
}

export class CallirraClient {
  readonly apiKey: string;
  readonly apiBase: string;

  readonly timeoutMs: number;
  private readonly storyboardTimeoutMs: number;

  constructor(options: {
    apiKey: string;
    apiBase?: string | undefined;
    timeoutMs?: number | undefined;
  }) {
    this.apiKey = options.apiKey;
    this.apiBase = (options.apiBase ?? DEFAULT_API_BASE).replace(/\/+$/, '');
    const base = new URL(this.apiBase);
    if (
      !['http:', 'https:'].includes(base.protocol) ||
      base.username ||
      base.password ||
      base.search ||
      base.hash
    )
      throw new Error('apiBase must be an HTTP(S) URL without credentials, query, or fragment.');
    this.timeoutMs = options.timeoutMs ?? 120_000;
    // Composition can take up to ten minutes. An explicit client deadline always wins.
    this.storyboardTimeoutMs = options.timeoutMs ?? 660_000;
    if (!Number.isFinite(this.timeoutMs) || this.timeoutMs <= 0 || this.timeoutMs > 3_600_000)
      throw new Error('timeoutMs must be greater than zero and at most 3600000.');
  }

  /** Raw JSON escape hatch. Requests are sent once; paid submissions are never automatically retried. */
  async requestJson<T = unknown>(pathname: string, init: RequestInit = {}): Promise<T> {
    if (
      !pathname.startsWith('/') ||
      pathname.startsWith('//') ||
      pathname.includes('\\') ||
      new URL(`${this.apiBase}${pathname}`).origin !== new URL(this.apiBase).origin
    )
      throw new Error('API path must be a relative path starting with one slash.');
    const timeout = AbortSignal.timeout(pathname === STORYBOARD_PATH ? this.storyboardTimeoutMs : this.timeoutMs);
    const signal = init.signal ? AbortSignal.any([init.signal, timeout]) : timeout;
    const res = await fetch(`${this.apiBase}${pathname}`, {
      ...init,
      redirect: 'error',
      signal,
      headers: (() => {
        const headers = new Headers(init.headers);
        if (init.body != null && !(init.body instanceof FormData)) headers.set('content-type', 'application/json');
        headers.set('authorization', `Bearer ${this.apiKey}`);
        return headers;
      })(),
    });
    const text = await res.text();
    let json: unknown = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      if (res.ok) throw new CallirraError('Expected a JSON response from Callirra.', res.status, 'invalid_response');
    }
    const clean = (value: unknown) => typeof value === 'string'
      ? redactSecrets(this.apiKey ? value.split(this.apiKey).join('[REDACTED]') : value)
      : undefined;
    const requestId = clean(res.headers.get('x-request-id'));
    if (!res.ok) {
      const error = (json as { error?: Record<string, unknown> } | null)?.error;
      throw new CallirraError(
        clean(error?.message) || `Request failed (${res.status})`,
        res.status, clean(error?.code), clean(error?.request_id) ?? requestId,
        clean(error?.job_id), clean(error?.status_url), clean(error?.param),
        clean(error?.failure_reason), clean(error?.failure_subject), clean(res.headers.get('retry-after')),
      );
    }
    if (requestId && pathname === '/v1/images/generations' && json && typeof json === 'object' && !('request_id' in json))
      Object.assign(json, { request_id: requestId });
    return json as T;
  }

  private request<T>(pathname: string, init: RequestInit = {}): Promise<T> {
    return this.requestJson<T>(pathname, init);
  }

  private post<T>(pathname: string, input: unknown): Promise<T> {
    return this.request(pathname, { method: 'POST', body: JSON.stringify(input) });
  }

  listModels(): Promise<{ data: ModelView[] }> {
    return this.request('/v1/models');
  }

  getBalance(): Promise<{ credits: string; available: string }> {
    return this.request('/v1/balance');
  }

  getUsage(limit = 20): Promise<{
    data: Array<{
      request_id: string | null;
      model: string;
      category: string;
      input_tokens: number;
      output_tokens: number;
      units: number;
      cost_credits: string;
      status: number;
      created_at: string;
    }>;
  }> {
    return this.request(`/v1/usage${query({ limit })}`);
  }

  generateImage(input: ImageRequest, options: { idempotencyKey?: string | undefined } = {}): Promise<ImageResponse> {
    checkMediaFields(input, imageFields);
    const key = options.idempotencyKey;
    if (key !== undefined && !/^[!-~]{1,128}$/.test(key)) throw new Error('Image idempotencyKey must contain 1–128 visible ASCII characters without spaces.');
    return this.request('/v1/images/generations', { method: 'POST', body: JSON.stringify(input), ...(key === undefined ? {} : { headers: { 'idempotency-key': key } }) });
  }

  /** Recover a synchronous image request after a timeout; this never submits generation. */
  listImageJobs(options: ImageJobQuery = {}): Promise<{ jobs: ImageJob[]; total: number }> {
    return this.request(`/v1/images/jobs${query(options)}`);
  }

  /** Uses the database job id returned by listImageJobs, not its requestId. */
  getImageJob(id: string): Promise<{ job: ImageJob }> {
    return this.request(`/v1/images/jobs/${encodeURIComponent(id)}`);
  }

  quoteImage(input: ImageRequest): Promise<GenerationQuote> {
    checkMediaFields(input, imageFields);
    return this.post('/v1/images/quote', input);
  }

  quoteVideo(input: VideoRequest): Promise<GenerationQuote> {
    checkMediaFields(input, videoFields);
    return this.post<GenerationQuote>('/v1/videos/quote', input)
      .then(({ operation, credits }) => ({ operation, credits }));
  }

  createVideo(input: VideoRequest): Promise<{ job: VideoJob }> {
    checkMediaFields(input, videoFields);
    return this.post('/v1/videos', input);
  }

  listVideos(limit = 20): Promise<{ object: string; data: VideoJob[] }> {
    return this.request<{ object: string; data: VideoJob[] }>(`/v1/videos${query({ limit })}`)
      .then(result => ({ ...result, data: result.data.slice(0, limit) }));
  }

  getTask(id: string): Promise<{ job: VideoJob }> {
    return this.request(`/v1/videos/${encodeURIComponent(id)}`);
  }

  cancelTask(id: string): Promise<{ job: { id: string; status: string } }> {
    return this.request(`/v1/videos/${encodeURIComponent(id)}/cancel`, { method: 'POST', body: '{}' });
  }

  composeStoryboard(jobIds: string[]): Promise<{ ok: true; type: 'storyboard'; url: string }> {
    if (jobIds.length < 2 || jobIds.length > 6 || new Set(jobIds).size !== jobIds.length ||
        jobIds.some(id => typeof id !== 'string' || !id.trim()))
      throw new Error('Choose 2–6 distinct completed video job IDs.');
    return this.post(STORYBOARD_PATH, { jobIds });
  }

  uploadReference(input: {
    data: string;
    content_type?: string | undefined;
    filename?: string | undefined;
    space?: 'tools' | 'studio' | 'image-studio' | undefined;
  }): Promise<MediaReference> {
    return this.request('/v1/media/references', {
      method: 'POST',
      body: JSON.stringify({
        data: input.data,
        space: input.space,
        ...(input.content_type ? { content_type: input.content_type } : {}),
        ...(input.filename ? { filename: input.filename } : {}),
      }),
    });
  }

  /** Upload a file via multipart. Specify an image model to apply its reference limits. */
  async uploadReferenceFile(input: {
    data: Buffer;
    filename: string;
    contentType?: string | undefined;
    collectionId?: string | undefined;
    space?: 'tools' | 'studio' | 'image-studio' | undefined;
    model?: string | undefined;
  }): Promise<MediaReference> {
    const form = new FormData();
    form.append(
      'file',
      new Blob([new Uint8Array(input.data)], {
        type: input.contentType ?? 'application/octet-stream',
      }),
      input.filename,
    );
    if (input.space) form.append('space', input.space);
    if (input.collectionId) form.append('collection_id', input.collectionId);
    if (input.model) form.append('model', input.model);
    return this.request('/v1/media/references/upload', { method: 'POST', body: form });
  }

  refreshReferenceUrls(ids: string[]): Promise<{ urls: Record<string, string> }> {
    if (!ids.length || ids.length > 50 || ids.some(id => !/^[a-zA-Z0-9_-]+$/.test(id)))
      throw new Error('Provide 1–50 reference storage IDs.');
    return this.request(`/v1/media/references/batch${query({ ids: ids.join(',') })}`);
  }

  getCreativeKnowledge(): Promise<{
    version: string;
    categories: Array<{ id: string; title: string; emoji: string }>;
    resources: Array<{
      id: string;
      name: string;
      description: string;
      url: string;
      tags: string[];
    }>;
    styles: Array<{ name: string; description: string }>;
    craft: Record<string, string[]>;
  }> {
    return this.request('/api/v1/creative');
  }

  getCapabilities(): Promise<CapabilityCatalog> {
    return this.request('/v1/capabilities');
  }
  getPolishCatalog(): Promise<{ models: { id: string; name: string; available: boolean; credits: number }[]; defaultModelId: string }> {
    return this.request('/v1/polish/catalog');
  }
  getPolishRun(id: string): Promise<{ run: PolishRun }> {
    return this.request(`/v1/polish/runs/${encodeURIComponent(id)}`);
  }
  cancelPolishRun(id: string): Promise<{ run: PolishRun }> {
    return this.post(`/v1/polish/runs/${encodeURIComponent(id)}/cancel`, {});
  }
  getPolishAllowance(): Promise<{ quota: PolishAllowance }> {
    return this.request('/v1/polish/allowance');
  }
  quotePolish(input: PolishDraft): Promise<PolishQuote> {
    return this.post('/v1/polish/price', input);
  }
  polishPrompt(input: PolishRequest): Promise<{ run: PolishRun }> {
    return this.post('/v1/polish', input);
  }
  getPendingPolishBilling(): Promise<{ runs: PolishRun[] }> {
    return this.request('/v1/polish/pending-billing');
  }

  listAssets(
    options: AssetQuery = {},
  ): Promise<{ assets: Asset[]; total: number; next_cursor: string | null }> {
    return this.request(`/v1/assets${query(options, 200)}`);
  }
  getAsset(id: string): Promise<{ asset: Asset }> {
    return this.request(`/v1/assets/${encodeURIComponent(id)}`);
  }
  createAsset(input: AssetCreate): Promise<{ asset: Asset }> {
    return this.post('/v1/assets', input);
  }
  updateAsset(id: string, input: AssetChange): Promise<{ asset: Asset }> {
    return this.request(`/v1/assets/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(input),
    });
  }
  organizeAssets(input: {
    ids: string[];
    favorite?: boolean | undefined;
    collection_id?: string | null | undefined;
  }): Promise<{ updated: number }> {
    return this.post('/v1/assets/organize', input);
  }
  deleteAsset(id: string): Promise<{ ok: boolean }> {
    return this.request(`/v1/assets/${encodeURIComponent(id)}`, { method: 'DELETE' });
  }
  deleteAssets(ids: string[]): Promise<{ ok: boolean; deleted: number }> {
    return this.post('/v1/assets/delete', { ids });
  }
  listCollections(): Promise<{ collections: AssetCollection[] }> {
    return this.request('/v1/asset-collections');
  }
  createCollection(name: string): Promise<{ collection: AssetCollection }> {
    return this.post('/v1/asset-collections', { name });
  }
  updateCollection(id: string, name: string): Promise<{ collection: AssetCollection }> {
    return this.request(`/v1/asset-collections/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify({ name }),
    });
  }
  deleteCollection(id: string): Promise<{ ok: boolean }> {
    return this.request(`/v1/asset-collections/${encodeURIComponent(id)}`, { method: 'DELETE' });
  }

  getWorkflowCatalog(): Promise<WorkflowCatalog> {
    return this.request('/v1/constellation/catalog');
  }
  listWorkflowProjects(
    options: PageQuery = {},
  ): Promise<{ projects: WorkflowProject[]; total: number; next_cursor: string | null }> {
    return this.request(`/v1/constellation/projects${query(options)}`);
  }
  createWorkflowProject(input: {
    name: string;
    graph: WorkflowGraph;
    requestId?: string | undefined;
  }): Promise<{ project: WorkflowProject }> {
    return this.post('/v1/constellation/projects', input);
  }
  getWorkflowProject(id: string): Promise<{ project: WorkflowProject }> {
    return this.request(`/v1/constellation/projects/${encodeURIComponent(id)}`);
  }
  updateWorkflowProject(
    id: string,
    input: { name: string; graph: WorkflowGraph; revision: number },
  ): Promise<{ project: WorkflowProject }> {
    return this.request(`/v1/constellation/projects/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(input),
    });
  }
  deleteWorkflowProject(id: string): Promise<{ ok: boolean }> {
    return this.request(`/v1/constellation/projects/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  }
  quoteWorkflow(graph: WorkflowGraph): Promise<WorkflowQuote> {
    return this.post('/v1/constellation/quote', { graph });
  }
  createWorkflowRun(id: string, input: WorkflowRunRequest): Promise<{ run: WorkflowRun }> {
    return this.post(`/v1/constellation/projects/${encodeURIComponent(id)}/runs`, input);
  }
  listWorkflowRuns(
    id: string,
    options: PageQuery = {},
  ): Promise<{ runs: WorkflowRun[]; total: number; next_cursor: string | null }> {
    return this.request(
      `/v1/constellation/projects/${encodeURIComponent(id)}/runs${query(options)}`,
    );
  }
  getWorkflowRun(id: string): Promise<{ run: WorkflowRun }> {
    return this.request(`/v1/constellation/runs/${encodeURIComponent(id)}`);
  }
  cancelWorkflowRun(id: string): Promise<{ run: WorkflowRun }> {
    return this.post(`/v1/constellation/runs/${encodeURIComponent(id)}/cancel`, {});
  }
  createWorkflowPlan(id: string, input: WorkflowPlanRequest): Promise<WorkflowPlan> {
    return this.post(`/v1/constellation/projects/${encodeURIComponent(id)}/plan`, input);
  }
  getWorkflowPlan(id: string): Promise<WorkflowPlan> {
    return this.request(`/v1/constellation/plans/${encodeURIComponent(id)}`);
  }
  runWorkflowTool(input: {
    requestId: string;
    kind: string;
    config: Record<string, string | number | boolean>;
    inputs: Record<string, string>;
  }): Promise<{ run: WorkflowRun }> {
    return this.post('/v1/constellation/tools', input);
  }

  async waitForTask(id: string, intervalMs = 5000, timeoutMs = 900_000): Promise<VideoJob> {
    const options = waitSettings({ intervalMs, timeoutMs });
    for (;;) {
      const { job } = await this.request<{ job: VideoJob }>(
        `/v1/videos/${encodeURIComponent(id)}`,
        { signal: options.signal },
      );
      if (['completed', 'failed', 'cancelled', 'expired', 'submission_unknown'].includes(job.status)) return job;
      await pause(options.intervalMs, options.signal);
    }
  }

  async waitForPolishRun(id: string, settings: WaitOptions = {}): Promise<PolishRun> {
    const options = waitSettings(settings);
    for (;;) {
      const { run } = await this.request<{ run: PolishRun }>(
        `/v1/polish/runs/${encodeURIComponent(id)}`,
        { signal: options.signal },
      );
      if (
        ['completed', 'failed', 'cancelled', 'expired'].includes(run.status) ||
        run.status === 'generated' || ['awaiting_payment', 'receipt_pending'].includes(run.billingStatus)
      )
        return run;
      await pause(options.intervalMs, options.signal);
    }
  }

  async waitForWorkflowRun(id: string, settings: WaitOptions = {}): Promise<WorkflowRun> {
    const options = waitSettings(settings);
    for (;;) {
      const { run } = await this.request<{ run: WorkflowRun }>(
        `/v1/constellation/runs/${encodeURIComponent(id)}`,
        { signal: options.signal },
      );
      if (
        ['completed', 'failed', 'cancelled', 'expired', 'partial', 'blocked'].includes(run.status)
      )
        return run;
      await pause(options.intervalMs, options.signal);
    }
  }

  /** Follow durable run snapshots. Closing/aborting the reader never resubmits a job. */
  async *polishRunEvents(
    id: string,
    options: { signal?: AbortSignal | undefined } = {},
  ): AsyncGenerator<PolishRun> {
    const deadline = AbortSignal.timeout(this.timeoutMs);
    const signal = options.signal ? AbortSignal.any([options.signal, deadline]) : deadline;
    const response = await fetch(
      `${this.apiBase}/v1/polish/runs/${encodeURIComponent(id)}/events`,
      { headers: { authorization: `Bearer ${this.apiKey}`, accept: 'text/event-stream' }, signal },
    );
    if (!response.ok)
      throw new CallirraError(`Run events failed (${response.status}).`, response.status);
    if (!response.body) throw new Error('Run events response has no body.');
    const reader = response.body.getReader(),
      decoder = new TextDecoder();
    let pending = '';
    try {
      for (;;) {
        const { done, value } = await reader.read();
        pending = (pending + decoder.decode(value, { stream: !done })).replace(/\r\n/g, '\n');
        let end: number;
        while ((end = pending.indexOf('\n\n')) >= 0) {
          const event = pending.slice(0, end);
          pending = pending.slice(end + 2);
          const data = event
            .split('\n')
            .filter((line) => line.startsWith('data:'))
            .map((line) => line.slice(5).trimStart())
            .join('\n');
          if (!data || data === '[DONE]') continue;
          const snapshot = JSON.parse(data) as { run?: PolishRun };
          if (snapshot.run) yield snapshot.run;
        }
        if (done) break;
      }
    } finally {
      await reader.cancel().catch(() => {});
      reader.releaseLock();
    }
  }

  async downloadVideo(id: string, outPath: string): Promise<void> {
    const res = await fetch(`${this.apiBase}/v1/videos/${encodeURIComponent(id)}/content`, {
      headers: { authorization: `Bearer ${this.apiKey}` },
      signal: AbortSignal.timeout(this.timeoutMs),
    });
    if (!res.ok) {
      throw new Error(`Failed to download video (${res.status})`);
    }
    const buffer = Buffer.from(await res.arrayBuffer());
    await mkdir(path.dirname(outPath), { recursive: true });
    await writeFile(outPath, buffer);
  }

  async saveBase64Image(data: string, outPath: string): Promise<void> {
    const buffer = Buffer.from(data, 'base64');
    await mkdir(path.dirname(outPath), { recursive: true });
    await writeFile(outPath, buffer);
  }

  /** Download a remote image (signed URL) to a local path. */
  async downloadImage(url: string, outPath: string): Promise<void> {
    const res = await fetch(url, { signal: AbortSignal.timeout(this.timeoutMs) });
    if (!res.ok) {
      throw new Error(`Failed to download image (${res.status})`);
    }
    const buffer = Buffer.from(await res.arrayBuffer());
    await mkdir(path.dirname(outPath), { recursive: true });
    await writeFile(outPath, buffer);
  }
}
