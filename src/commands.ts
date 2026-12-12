/* eslint-disable no-console */
import { parseArgs } from 'node:util';
import { randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { basename, extname, resolve } from 'node:path';
import { CallirraClient, CallirraError, DEFAULT_API_BASE, redactSecrets } from './client.js';
import type {
  ImageRequest,
  ImageJobStatus,
  PolishDraft,
  PolishRequest,
  WorkflowGraph,
  WorkflowPlan,
  WorkflowPlanRequest,
  WorkflowRunRequest,
} from './client.js';
import { CliError, CONFIG_FILE, resolveApiKey, saveApiKey } from './config.js';

const HELP = `Callirra CLI — images, video, prompt polishing, assets and workflows
Usage: callirra [--json] <command> [options]

Discovery/account:
  doctor [--offline]                     Check configuration and API key access
  capabilities                           Discover API operations and restrictions
  models [--offline] [--category image|video|tool] [--model ID] [--operation KEY]
  models polish                          List prompt polishing models
  balance | whoami | usage [--limit 20]   Read balances and usage in hundredths of a credit
  setup-api-key <key>                    Store a key in ~/.config/callirra/api_key

Prompt polishing:
  runs get|wait|cancel|events <id> | runs pending
  polish allowance | polish quote --body-file draft.json
  polish create --body-file approved.json [--request-id ID] [--wait]

Media generation:
  quote image|video --body-file settings.json     Preview generation cost in credits
  gen image|video --body-file settings.json       Submit the identical settings
  gen image <prompt> --model <id> [--operation t2i] [--out image.png] [--request-id key]
  gen video <prompt> --model <id> [--duration 8] [--wait] [--out video.mp4]
  Use --parameters '<JSON object>' to pass operation parameters with --model.
  Image references: --image-input URL, --reference URL,... or --image-asset-ids ID,...
  Video references: --frame-image, --input-images, --input-videos, --audio-input
  and --input-reference accept comma-separated URLs. Use --generate-audio for sound.
  For tools, select the endpoint by toolMedia, use its operation and omit the prompt.
  images list [--limit 20] [--skip 0] [--status running] [--model id]
    [--request-id <durable-request-id>]
  images get <job-id>                    Read an existing image job
  videos [--limit 20] | task <id> [--wait] | cancel <id> | download <id> --out video.mp4
  storyboard compose <job-id> <job-id> [...] [--out joined.mp4]
    Combine 2–6 distinct completed video jobs from your account.
  upload <file> [--content-type image/png] [--collection-id <id>] [--model ID] [--space NAME]
  references refresh <id> [id ...]        Refresh signed URLs for up to 50 stored references

Asset library and collections:
  assets list [--limit 60] [--cursor 0] [--query text] [--collection-id id]
    [--media-type image|video|audio] [--favorite] [--sort newest|oldest]
  assets get|download|delete <id> [--out file]
  assets create|update|organize|delete-batch [id] --body-file input.json
  collections list|create|update|delete [id] [--name text]

Constellation workflows (paid plan required):
  workflows catalog|list|get|create|update|delete [id] [--body-file input.json]
  workflows quote --body-file graph.json
  workflows run <project-id> --body-file quoted-run.json [--wait]
  workflows runs <project-id> | workflows status|wait|cancel <run-id>
  workflows plan <project-id> --body-file plan.json [--wait] | workflows plan-status <id>
  workflows tool --body-file tool.json [--wait]

Offline library:
  recipes [--category x] [--scene x] [--limit 20] | recipe <slug> | scenes [slug]
  creative [--full]
  Refresh estimated prices with quote before generating.

Developer API:
  request <GET|HEAD|POST|PUT|PATCH|DELETE> </v1/path> [--body-file input.json]
  --body '<JSON object>' can replace --body-file. --json prints compact output.
  Waits use --timeout 900 (1–3600 seconds) and --interval 2 (up to 60 seconds).
  Exit 1 indicates a failure. Exit 2 indicates a wait that needs attention.
  Paid submissions are sent once. Use task IDs to recover interrupted requests.
  Image replay 409: use images get <job_id> or images list --request-id <request_id>.
  Set CALLIRRA_API_KEY and optionally CALLIRRA_API_BASE (default https://api.callirra.com).
  --api-key and --api-base override these settings for one command.
  https://callirra.com/docs/developer-api
`;

const strings = [
  'api-key',
  'api-base',
  'limit',
  'cursor',
  'skip',
  'status',
  'name',
  'model',
  'request-id',
  'body-file',
  'body',
  'parameters',
  'out',
  'timeout',
  'interval',
  'content-type',
  'collection-id',
  'query',
  'media-type',
  'kind',
  'source',
  'space',
  'since-days',
  'sort',
  'mode',
  'prompt',
  'duration',
  'size',
  'n',
  'reference',
  'image-input',
  'operation',
  'image-asset-ids',
  'resolution',
  'aspect-ratio',
  'frame-image',
  'input-reference',
  'input-images',
  'input-videos',
  'audio-input',
  'seed',
  'seedance-mode',
  'kling-mode',
  'kling-orientation',
  'background-source',
  'output-format',
  'audio-setting',
  'quality',
  'category',
  'scene',
];
const booleans = [
  'json',
  'offline',
  'wait',
  'favorite',
  'full',
  'generate-audio',
  'camera-fixed',
  'return-last-frame',
  'google-search',
];
const optionDefinitions = Object.fromEntries([
  ...strings.map((name) => [name, { type: 'string' as const }]),
  ...booleans.map((name) => [name, { type: 'boolean' as const }]),
]);
type Options = Record<string, string | boolean | string[] | undefined>;
const str = (options: Options, name: string) =>
  typeof options[name] === 'string' ? (options[name] as string) : undefined;
function required(options: Options, name: string): string {
  const value = str(options, name);
  if (!value) throw new CliError(`--${name} is required.`);
  return value;
}
function numeric(
  options: Options,
  name: string,
  fallback?: number,
  min = 0,
  max = Number.MAX_SAFE_INTEGER,
): number | undefined {
  const raw = str(options, name);
  if (raw === undefined) return fallback;
  const value = Number(raw);
  if (!raw.trim() || !Number.isFinite(value) || value < min || value > max)
    throw new CliError(`--${name} must be between ${min} and ${max}.`);
  return value;
}
function limit(options: Options, fallback = 20, maximum = 100): number {
  const value = numeric(options, 'limit', fallback, 1, maximum)!;
  if (!Number.isInteger(value)) throw new CliError('--limit must be an integer.');
  return value;
}
function identifier(value: string | undefined): string {
  if (!value?.trim()) throw new CliError('A resource ID is required.');
  return value;
}
const comma = (options: Options, name: string) =>
  str(options, name)
    ?.split(',')
    .map((item) => item.trim())
    .filter(Boolean);
const bool = (options: Options, name: string): boolean | undefined =>
  typeof options[name] === 'boolean' ? (options[name] as boolean) : undefined;
function waitOptions(options: Options) {
  return {
    timeoutMs: numeric(options, 'timeout', 900, 1, 3600)! * 1000,
    intervalMs: numeric(options, 'interval', 2, 0.001, 60)! * 1000,
  };
}
async function submitted<T>(id: string, resume: string, action: () => Promise<T>): Promise<T> {
  try {
    return await action();
  } catch (error) {
    const message = `Submitted ${id}. ${error instanceof Error ? error.message : String(error)}. Resume with callirra ${resume} ${id}.`;
    if (error instanceof CallirraError) {
      error.message = message;
      throw error;
    }
    throw new CliError(message);
  }
}
function waited<T extends { status: string; billingStatus?: string }>(task: T): T {
  if (['failed', 'cancelled', 'expired'].includes(task.status)) process.exitCode = 1;
  else if (
    task.status !== 'completed' ||
    ['awaiting_payment', 'receipt_pending'].includes(task.billingStatus ?? '')
  )
    process.exitCode = 2;
  return task;
}
async function waitForPlan(c: CallirraClient, id: string, options: Options) {
  const { intervalMs, timeoutMs } = waitOptions(options);
  const signal = AbortSignal.timeout(timeoutMs);
  for (;;) {
    const plan = await c.requestJson<WorkflowPlan>(
      `/v1/constellation/plans/${encodeURIComponent(id)}`,
      { signal },
    );
    if (!['queued', 'running', 'refunding'].includes(plan.status)) return waited(plan);
    await sleep(intervalMs, undefined, { signal });
  }
}
function parseObject(text: string, name: string): Record<string, unknown> {
  let result: unknown;
  try {
    result = JSON.parse(text.replace(/^\uFEFF/, ''));
  } catch {
    throw new CliError(`${name} must contain valid JSON.`);
  }
  if (!result || typeof result !== 'object' || Array.isArray(result))
    throw new CliError(`${name} must be a JSON object.`);
  return result as Record<string, unknown>;
}
async function body(options: Options): Promise<Record<string, unknown>> {
  const file = str(options, 'body-file'),
    inline = str(options, 'body');
  if (file !== undefined && inline !== undefined)
    throw new CliError('Use one of --body-file or --body.');
  if (file !== undefined) return parseObject(await readFile(resolve(file), 'utf8'), '--body-file');
  return inline !== undefined ? parseObject(inline, '--body') : {};
}
function mustField(input: Record<string, unknown>, field: string, flag = field): void {
  if (typeof input[field] !== 'string' || !input[field].trim())
    throw new CliError(`--${flag} (or body.${field}) is required.`);
}
function mime(file: string): string {
  return (
    (
      {
        '.png': 'image/png',
        '.jpg': 'image/jpeg',
        '.jpeg': 'image/jpeg',
        '.webp': 'image/webp',
        '.gif': 'image/gif',
        '.avif': 'image/avif',
        '.mp3': 'audio/mpeg',
        '.wav': 'audio/wav',
        '.m4a': 'audio/mp4',
        '.aac': 'audio/aac',
        '.ogg': 'audio/ogg',
        '.mp4': 'video/mp4',
        '.mov': 'video/quicktime',
        '.webm': 'video/webm',
        '.mkv': 'video/x-matroska',
      } as Record<string, string>
    )[extname(file).toLowerCase()] ?? 'application/octet-stream'
  );
}
async function upload(client: CallirraClient, file: string, options: Options) {
  const space = str(options, 'space');
  if (space !== undefined && space !== 'tools' && space !== 'studio' && space !== 'image-studio')
    throw new CliError('Choose --space tools, studio or image-studio.');
  return client.uploadReferenceFile({
    data: await readFile(resolve(file)),
    filename: basename(file),
    contentType: str(options, 'content-type') ?? mime(file),
    collectionId: str(options, 'collection-id'),
    space,
    model: str(options, 'model'),
  });
}
function data<T>(name: string): T {
  return JSON.parse(readFileSync(new URL(`./data/${name}`, import.meta.url), 'utf8')) as T;
}
async function version(): Promise<string> {
  return (
    JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8')) as {
      version: string;
    }
  ).version;
}

export async function runCli(
  argv: string[],
  dependencies: { client?: CallirraClient; stdout?: (value: string) => void } = {},
): Promise<void> {
  const stdout = dependencies.stdout ?? console.log;
  if (!argv.length || argv.includes('--help') || argv.includes('-h')) {
    stdout(HELP);
    return;
  }
  if (argv.includes('--version') || argv.includes('-v')) {
    stdout(await version());
    return;
  }
  const parsed = parseArgs({
    args: argv,
    options: optionDefinitions,
    allowPositionals: true,
    allowNegative: true,
    strict: true,
  });
  const options = parsed.values as Options,
    [command, action, third, ...remaining] = parsed.positionals;
  if (options.wait) waitOptions(options);
  if (str(options, 'out') && !options.wait && command === 'gen' && action === 'video') {
    throw new CliError('--out requires --wait for asynchronous generation.');
  }
  const emit = (result: unknown) =>
    stdout(JSON.stringify(result, null, options.json ? undefined : 2));
  let activeClient = dependencies.client;
  const client = async () =>
    (activeClient ??= new CallirraClient({
      apiKey: await resolveApiKey(str(options, 'api-key')),
      apiBase: str(options, 'api-base') ?? process.env.CALLIRRA_API_BASE,
    }));
  const page = (defaultLimit = 20, maximum = 100) => ({
    take: limit(options, defaultLimit, maximum),
    cursor: str(options, 'cursor'),
  });
  if (command === 'setup-api-key') {
    emit({ saved: true, path: await saveApiKey(identifier(action)) });
    return;
  }
  if (command === 'doctor') {
    const configured = await resolveApiKey(str(options, 'api-key')).then(
      () => true,
      () => false,
    );
    const authSource = str(options, 'api-key')
      ? 'flag'
      : process.env.CALLIRRA_API_KEY
        ? 'env'
        : configured
          ? 'config'
          : 'missing';
    const offline = options.offline === true;
    const apiBase = str(options, 'api-base') ?? process.env.CALLIRRA_API_BASE ?? DEFAULT_API_BASE;
    const url = URL.parse(apiBase);
    if (
      !url ||
      !['https:', 'http:'].includes(url.protocol) ||
      url.username ||
      url.password ||
      url.search ||
      url.hash
    )
      throw new CliError('Choose an HTTP(S) API base without credentials, query or fragment.');
    const status: Record<string, unknown> = {
      version: await version(),
      api_base: apiBase,
      auth_available: configured,
      auth_source: authSource,
      auth_required: true,
      offline,
      config_path: CONFIG_FILE,
    };
    if (!configured) status.next_step = 'Set CALLIRRA_API_KEY or run setup-api-key.';
    if (!offline && configured) {
      status.balance = await (await client()).getBalance();
      status.reachable = true;
    }
    emit(status);
    return;
  }
  if (command === 'recipes' || command === 'recipe') {
    const catalog = data<{
      recipes: Array<Record<string, unknown>>;
      byCategory: Record<string, number>;
    }>('prompt-recipes.json');
    if (command === 'recipe') {
      const recipe = catalog.recipes.find((row) => row.slug === action);
      if (!recipe) throw new CliError('Unknown recipe. Use recipes to list slugs.');
      emit(recipe);
      return;
    }
    const rows = catalog.recipes.filter(
      (row) =>
        (!options.category || row.category === options.category) &&
        (!options.scene || row.scene === options.scene),
    );
    emit({
      total: rows.length,
      categories: catalog.byCategory,
      recipes: rows.slice(0, limit(options, 20, 200)),
    });
    return;
  }
  if (command === 'scenes') {
    const catalog = data<{ scenes: Array<Record<string, unknown>>; slugs: string[] }>(
      'scene-recipes.json',
    );
    const found = action ? catalog.scenes.find((row) => row.slug === action) : catalog;
    if (!found) throw new CliError(`Unknown scene. Choose ${catalog.slugs.join(', ')}.`);
    emit(found);
    return;
  }
  if (command === 'creative') {
    const library = data<{
      version: string;
      categories: unknown[];
      resources: unknown[];
      styles: unknown[];
    }>('creative-knowledge.json');
    emit(
      options.full
        ? library
        : {
            version: library.version,
            categories: library.categories.length,
            resources: library.resources.length,
            styles: library.styles.length,
          },
    );
    return;
  }
  if (options.offline && (command !== 'models' || action))
    throw new CliError('This command requires the API. Remove --offline to continue.');
  if (command === 'models') {
    if (action && action !== 'polish') throw new CliError('Usage: models [polish].');
    if (action === 'polish') {
      if (options.model || options.operation || options.category)
        throw new CliError('Use models polish without media filters.');
      emit(await (await client()).getPolishCatalog());
      return;
    }
    const category = str(options, 'category'),
      model = str(options, 'model'),
      operation = str(options, 'operation');
    if (category && !['image', 'video', 'tool'].includes(category))
      throw new CliError('Choose --category image, video or tool.');
    const catalog: Awaited<ReturnType<CallirraClient['listModels']>> = options.offline
      ? JSON.parse(await readFile(new URL('../references/models.json', import.meta.url), 'utf8'))
      : await (await client()).listModels();
    const rows = catalog.data.filter(
      (row) => (!category || row.category === category) && (!model || row.id === model),
    );
    const matches = operation
      ? rows
          .map((row) => ({
            ...row,
            operations: row.operations?.filter((op) => op.key === operation),
          }))
          .filter((row) => row.operations?.length)
      : rows;
    emit({ ...catalog, data: matches });
    return;
  }
  const c = await client();
  if (command === 'capabilities') {
    emit(await c.getCapabilities());
    return;
  }
  if (command === 'balance' || command === 'whoami') {
    emit(await c.getBalance());
    return;
  }
  if (command === 'usage') {
    emit(await c.getUsage(limit(options)));
    return;
  }
  if (command === 'upload') {
    emit(await upload(c, identifier(action), options));
    return;
  }
  if (command === 'references' && action === 'refresh') {
    emit(await c.refreshReferenceUrls([identifier(third), ...remaining]));
    return;
  }
  if (command === 'storyboard') {
    if (action !== 'compose')
      throw new CliError('Usage: storyboard compose <job-id> <job-id> [...]');
    const result = await c.composeStoryboard([identifier(third), ...remaining]);
    const out = str(options, 'out');
    if (out) await c.downloadImage(result.url, resolve(out));
    emit({ ...result, ...(out ? { path: resolve(out) } : {}) });
    return;
  }
  if (command === 'videos' || command === 'list-videos') {
    emit(await c.listVideos(limit(options)));
    return;
  }
  if (command === 'task') {
    const id = identifier(action);
    const { intervalMs, timeoutMs } = waitOptions(options);
    emit(
      options.wait
        ? { job: waited(await c.waitForTask(id, intervalMs, timeoutMs)) }
        : await c.getTask(id),
    );
    return;
  }
  if (command === 'cancel') {
    emit(await c.cancelTask(identifier(action)));
    return;
  }
  if (command === 'download') {
    const out = resolve(required(options, 'out'));
    await c.downloadVideo(identifier(action), out);
    emit({ id: action, path: out });
    return;
  }
  if (command === 'runs') {
    if (action === 'pending') emit(await c.getPendingPolishBilling());
    else if (action === 'get') emit(await c.getPolishRun(identifier(third)));
    else if (action === 'wait')
      emit({ run: waited(await c.waitForPolishRun(identifier(third), waitOptions(options))) });
    else if (action === 'cancel') emit(await c.cancelPolishRun(identifier(third)));
    else if (action === 'events') {
      const snapshots = [];
      for await (const run of c.polishRunEvents(identifier(third), {
        signal: AbortSignal.timeout(waitOptions(options).timeoutMs),
      })) {
        snapshots.push(run);
        if (
          ['completed', 'failed', 'cancelled', 'expired', 'generated'].includes(run.status) ||
          ['awaiting_payment', 'receipt_pending'].includes(run.billingStatus)
        )
          break;
      }
      emit({ runs: snapshots });
    } else throw new CliError('Unknown runs action. Run --help.');
    return;
  }
  if (command === 'polish') {
    if (action === 'allowance') {
      emit(await c.getPolishAllowance());
      return;
    }
    const input = await body(options);
    if (action === 'quote') emit(await c.quotePolish(input as unknown as PolishDraft));
    else if (action === 'create') {
      input.requestId = str(options, 'request-id') ?? input.requestId;
      mustField(input, 'requestId', 'request-id');
      const { run } = await c.polishPrompt(input as unknown as PolishRequest);
      emit({
        run: options.wait
          ? waited(
              await submitted(run.id, 'runs get', () =>
                c.waitForPolishRun(run.id, waitOptions(options)),
              ),
            )
          : run,
      });
    } else throw new CliError('Unknown polish action. Run --help.');
    return;
  }
  if (command === 'images') {
    if (action === 'list' || !action)
      emit(
        await c.listImageJobs({
          take: limit(options),
          skip: numeric(options, 'skip', undefined, 0, 2147483647),
          status: str(options, 'status') as ImageJobStatus | undefined,
          model: str(options, 'model'),
          request_id: str(options, 'request-id'),
        }),
      );
    else if (action === 'get') emit(await c.getImageJob(identifier(third)));
    else throw new CliError('Usage: images list|get <job-id>.');
    return;
  }
  if (command === 'assets') {
    if (action === 'list' || !action)
      emit(
        await c.listAssets({
          ...page(60, 200),
          q: str(options, 'query'),
          collection_id: str(options, 'collection-id'),
          mediaType: str(options, 'media-type') as 'image' | 'video' | 'audio' | undefined,
          favorite: bool(options, 'favorite'),
          sort: str(options, 'sort') as 'newest' | 'oldest' | undefined,
          kind: str(options, 'kind'),
          source: str(options, 'source') as 'upload' | 'generated' | 'reference' | undefined,
          space: str(options, 'space'),
          since_days: numeric(options, 'since-days'),
        }),
      );
    else if (action === 'get') emit(await c.getAsset(identifier(third)));
    else if (action === 'create')
      emit(
        await c.createAsset(
          (await body(options)) as unknown as Parameters<CallirraClient['createAsset']>[0],
        ),
      );
    else if (action === 'update') emit(await c.updateAsset(identifier(third), await body(options)));
    else if (action === 'organize')
      emit(
        await c.organizeAssets(
          (await body(options)) as Parameters<CallirraClient['organizeAssets']>[0],
        ),
      );
    else if (action === 'delete') emit(await c.deleteAsset(identifier(third)));
    else if (action === 'delete-batch') {
      const input = await body(options);
      if (!Array.isArray(input.ids)) throw new CliError('body.ids must be an array.');
      emit(await c.deleteAssets(input.ids as string[]));
    } else if (action === 'download') {
      const { asset } = await c.getAsset(identifier(third)),
        out = resolve(required(options, 'out'));
      if (!asset.url) throw new CliError('Asset content is unavailable.');
      await c.downloadImage(asset.url, out);
      emit({ id: asset.id, path: out });
    } else throw new CliError('Unknown assets action. Run --help.');
    return;
  }
  if (command === 'collections') {
    if (action === 'list' || !action) emit(await c.listCollections());
    else if (action === 'create') emit(await c.createCollection(required(options, 'name')));
    else if (action === 'update')
      emit(await c.updateCollection(identifier(third), required(options, 'name')));
    else if (action === 'delete') emit(await c.deleteCollection(identifier(third)));
    else throw new CliError('Unknown collections action. Run --help.');
    return;
  }
  if (command === 'workflows') {
    if (action === 'catalog') emit(await c.getWorkflowCatalog());
    else if (action === 'list' || !action) emit(await c.listWorkflowProjects(page(30)));
    else if (action === 'get') emit(await c.getWorkflowProject(identifier(third)));
    else if (action === 'create') {
      const input = await body(options);
      if (str(options, 'request-id') !== undefined) input.requestId = str(options, 'request-id');
      emit(
        await c.createWorkflowProject(
          input as unknown as Parameters<CallirraClient['createWorkflowProject']>[0],
        ),
      );
    } else if (action === 'update')
      emit(
        await c.updateWorkflowProject(
          identifier(third),
          (await body(options)) as unknown as Parameters<
            CallirraClient['updateWorkflowProject']
          >[1],
        ),
      );
    else if (action === 'delete') emit(await c.deleteWorkflowProject(identifier(third)));
    else if (action === 'quote') {
      const input = await body(options);
      emit(await c.quoteWorkflow((input.graph ?? input) as WorkflowGraph));
    } else if (action === 'run' || action === 'tool') {
      const input = await body(options);
      input.requestId = str(options, 'request-id') ?? input.requestId;
      mustField(input, 'requestId', 'request-id');
      if (action === 'run') {
        if (typeof input.graphHash !== 'string' || !/^[a-f0-9]{64}$/.test(input.graphHash))
          throw new CliError('Use the graphHash from workflows quote.');
        if (
          typeof input.maximumCredits !== 'number' ||
          !Number.isFinite(input.maximumCredits) ||
          input.maximumCredits < 0 ||
          input.maximumCredits > 100000
        )
          throw new CliError('Include the approved maximumCredits between 0 and 100000.');
      }
      const { run } =
        action === 'run'
          ? await c.createWorkflowRun(identifier(third), input as unknown as WorkflowRunRequest)
          : await c.runWorkflowTool(
              input as unknown as Parameters<CallirraClient['runWorkflowTool']>[0],
            );
      emit({
        run: options.wait
          ? waited(
              await submitted(run.id, 'workflows status', () =>
                c.waitForWorkflowRun(run.id, waitOptions(options)),
              ),
            )
          : run,
      });
    } else if (action === 'runs') emit(await c.listWorkflowRuns(identifier(third), page(30)));
    else if (action === 'status') emit(await c.getWorkflowRun(identifier(third)));
    else if (action === 'wait')
      emit({ run: waited(await c.waitForWorkflowRun(identifier(third), waitOptions(options))) });
    else if (action === 'cancel') emit(await c.cancelWorkflowRun(identifier(third)));
    else if (action === 'plan') {
      const input = await body(options);
      input.requestId = str(options, 'request-id') ?? input.requestId;
      mustField(input, 'requestId', 'request-id');
      const plan = await c.createWorkflowPlan(
        identifier(third),
        input as unknown as WorkflowPlanRequest,
      );
      emit(
        options.wait
          ? await submitted(plan.runId, 'workflows plan-status', () =>
              waitForPlan(c, plan.runId, options),
            )
          : plan,
      );
    } else if (action === 'plan-status') emit(await c.getWorkflowPlan(identifier(third)));
    else throw new CliError('Unknown workflows action. Run --help.');
    return;
  }
  if (command === 'gen' || command === 'quote') {
    if (action !== 'image' && action !== 'video')
      throw new CliError(`Usage: ${command} image|video --body-file settings.json.`);
    if (command === 'quote' && (options.out || options.wait))
      throw new CliError('Use --out and --wait with gen, after reviewing the quote.');
    if (action === 'video' && options['request-id'] !== undefined)
      throw new CliError(
        'Video creation does not accept a caller request ID. Use videos and task to recover existing jobs.',
      );
    if (action === 'image' && options.wait)
      throw new CliError('Image generation is synchronous. Omit --wait.');
    const input = await body(options);
    input.model = str(options, 'model') ?? input.model;
    input.prompt =
      [third, ...remaining].filter(Boolean).join(' ') || str(options, 'prompt') || input.prompt;
    if (str(options, 'scene') !== undefined) input.scene = str(options, 'scene');
    mustField(input, 'model');
    if (options.parameters !== undefined) {
      if (input.parameters !== undefined)
        throw new CliError('Supply parameters in the body or via --parameters only once.');
      input.parameters = parseObject(required(options, 'parameters'), '--parameters');
    }
    if (
      input.parameters !== undefined &&
      (!input.parameters || typeof input.parameters !== 'object' || Array.isArray(input.parameters))
    )
      throw new CliError('parameters must be a JSON object.');
    const params = input.parameters as Record<string, unknown> | undefined;
    // Preserve the location of catalog settings when a flag overrides a JSON value.
    const setField = (field: string, value: unknown) => {
      const aliases: Record<string, string[]> = {
        duration_seconds: ['duration'], aspect_ratio: ['aspect_ratio', 'ratio'],
        resolution: ['resolution', 'gen_mode', 'size'], size: ['size', 'resolution'],
        generate_audio: ['audio', 'sound'], camera_fixed: ['camerafixed'],
        google_search: ['google_search', 'enable_search'], kling_mode: ['gen_mode'],
        kling_orientation: ['character_orientation'], audio_setting: ['keep_original_sound'],
        input_videos: ['input_video_urls', 'input_video'], audio_input: ['input_audio_urls'],
      };
      const key = params && (aliases[field] ?? [field]).find(k => Object.hasOwn(params, k));
      if (params && key) {
        delete input[field];
        if (key === 'sound' || key === 'keep_original_sound' || key === 'gen_mode') {
          delete params[key];
          input[field] = value;
        } else params[key] = value;
      } else input[field] = value;
    };
    const direct: Record<string, string> = {
      operation: 'operation',
      size: 'size',
      resolution: 'resolution',
      mode: 'mode',
      'aspect-ratio': 'aspect_ratio',
      'image-input': 'image_input',
      quality: 'quality',
      'seedance-mode': 'seedance_mode',
      'kling-mode': 'kling_mode',
      'kling-orientation': 'kling_orientation',
      'background-source': 'background_source',
      'output-format': 'output_format',
      'audio-setting': 'audio_setting',
    };
    for (const [flag, field] of Object.entries(direct))
      if (str(options, flag) !== undefined) setField(field, str(options, flag));
    for (const [flag, field] of Object.entries({
      'image-asset-ids': 'image_asset_ids',
      reference: 'reference_images',
      'frame-image': 'frame_images',
      'input-reference': 'input_references',
      'input-images': 'input_images',
      'input-videos': 'input_videos',
      'audio-input': 'audio_input',
    })) {
      const values = comma(options, flag);
      if (values && !values.length) throw new CliError(`--${flag} requires at least one value.`);
      if (values) setField(field, values);
    }
    for (const flag of ['generate-audio', 'camera-fixed', 'return-last-frame', 'google-search'])
      if (bool(options, flag) !== undefined) setField(flag.replaceAll('-', '_'), bool(options, flag));
    for (const flag of ['n', 'duration', 'seed']) {
      if (str(options, flag) === undefined) continue;
      const value = numeric(
        options,
        flag,
        undefined,
        flag === 'seed' ? Number.MIN_SAFE_INTEGER : 1,
        flag === 'n' ? 4 : flag === 'duration' ? 60 : Number.MAX_SAFE_INTEGER,
      );
      if (!Number.isInteger(value)) throw new CliError(`--${flag} must be an integer.`);
      if (flag === 'duration') delete input.duration;
      setField(flag === 'duration' ? 'duration_seconds' : flag, value);
    }
    if (
      action === 'image' &&
      input.image_asset_ids &&
      (params?.image_urls || input.image_input || input.reference_images)
    )
      throw new CliError('Use one ordered list of image URLs or image asset IDs.');
    if (action === 'image' && params?.image_urls && (input.image_input || input.reference_images))
      throw new CliError(
        'Supply image URLs once, either in parameters.image_urls or in the top-level fields.',
      );
    if (command === 'quote') {
      if (action === 'image') emit(await c.quoteImage(input as unknown as ImageRequest));
      else
        emit(await c.quoteVideo(input as unknown as Parameters<CallirraClient['quoteVideo']>[0]));
      return;
    }
    if (
      action === 'image' &&
      !['image-remove-bg', 'image-enhance', 'image-upscale'].includes(String(input.model))
    )
      mustField(input, 'prompt');
    const out = str(options, 'out');
    if (action === 'image') {
      const idempotencyKey = str(options, 'request-id') ?? randomUUID();
      const result = await c
        .generateImage(input as unknown as ImageRequest, { idempotencyKey })
        .catch((error: unknown) => {
          if (!(error instanceof CallirraError) && !options['request-id'])
            throw new CliError(
              `Image request key ${idempotencyKey}. ${error instanceof Error ? error.message : String(error)}. Check images list before submitting another request.`,
            );
          throw error;
        });
      const first = result.data?.[0];
      if (out) {
        try {
          if (first?.b64_json) await c.saveBase64Image(first.b64_json, resolve(out));
          else if (first?.url) await c.downloadImage(first.url, resolve(out));
          else throw new CliError('Image result has no downloadable output.');
        } catch (error) {
          throw new CliError(
            `Image generated. Download failed for request ${result.request_id ?? idempotencyKey}. Use callirra assets list to recover the file. ${error instanceof Error ? error.message : String(error)}`,
          );
        }
      }
      emit({
        ...result,
        ...(!options['request-id'] ? { idempotency_key: idempotencyKey } : {}),
        ...(out ? { path: resolve(out) } : {}),
      });
    } else {
      const { job } = await c.createVideo(
        input as unknown as Parameters<CallirraClient['createVideo']>[0],
      );
      const final = options.wait
        ? waited(
            await submitted(job.id, 'task', () =>
              c.waitForTask(
                job.id,
                waitOptions(options).intervalMs,
                waitOptions(options).timeoutMs,
              ),
            ),
          )
        : job;
      if (out && final.status === 'completed') {
        await submitted(job.id, 'task', () => c.downloadVideo(job.id, resolve(out)));
        emit({ job: final, path: resolve(out) });
      } else {
        emit({ job: final });
      }
    }
    return;
  }
  if (command === 'request') {
    const method = identifier(action).toUpperCase();
    if (!['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE'].includes(method))
      throw new CliError('Unsupported HTTP method.');
    const path = identifier(third);
    if (!path.startsWith('/v1/') || !new URL(path, DEFAULT_API_BASE).pathname.startsWith('/v1/'))
      throw new CliError('Use a relative developer API path starting with /v1/.');
    const input = await body(options);
    emit(
      await c.requestJson(path, {
        method,
        ...(!['GET', 'HEAD'].includes(method) ? { body: JSON.stringify(input) } : {}),
      }),
    );
    return;
  }
  throw new CliError(`Unknown command: ${command}. Run callirra --help.`);
}

export async function main(argv = process.argv.slice(2)): Promise<void> {
  try {
    await runCli(argv);
  } catch (error) {
    console.error(
      JSON.stringify({
        error: {
          message: redactSecrets(error instanceof Error ? error.message : String(error)),
          ...(error instanceof CallirraError
            ? {
                status: error.status,
                code: error.code,
                request_id: error.requestId,
                job_id: error.jobId,
                status_url: error.statusUrl,
                param: error.param,
                failure_reason: error.failureReason,
                failure_subject: error.failureSubject,
                retry_after: error.retryAfter,
              }
            : {}),
        },
      }),
    );
    process.exitCode = 1;
  }
}
