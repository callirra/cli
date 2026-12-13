import { afterEach, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { CallirraClient } from '../src/client.js';
import { main, runCli } from '../src/cli.js';

const apiBase = 'https://api.example.test';
const client = new CallirraClient({ apiKey: 'sk-cal-fixture', apiBase });
const previousExitCode = process.exitCode;
afterEach(() => {
  mock.restoreAll();
  process.exitCode = previousExitCode;
});

async function command(...args: string[]) {
  const output: string[] = [];
  await runCli(['--json', ...args], { client, stdout: (line) => output.push(line) });
  assert.equal(output.length, 1);
  return JSON.parse(output[0]!);
}

function intercept(handler: (path: string, init: RequestInit) => Response) {
  mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    assert.ok(url.startsWith(apiBase + '/v1/'));
    assert.equal(new Headers(init.headers).get('authorization'), 'Bearer sk-cal-fixture');
    assert.equal(init.redirect, 'error');
    return handler(url.slice(apiBase.length), init);
  });
}

it('reads offline data with current operations and public links', async () => {
  intercept(() => assert.fail('Unexpected network request'));
  const { total, recipes } = await command('recipes', '--limit', '200');
  assert.equal(total, recipes.length);
  assert.ok(total > 100);
  for (const row of recipes) {
    assert.equal(row.config.model, 'seedance-2.5');
    assert.ok(['r2v', 't2v'].includes(row.operation));
    assert.equal(row.parameters.duration, Number(row.config.duration));
    assert.equal(new URL(row.deepLink).origin, 'https://callirra.com');
    assert.equal(new URL(row.deepLink).searchParams.get('model'), row.config.model);
  }
  const scene = await command('scenes', 'aurora-frozen-lake-night');
  const recipe = await command('recipe', scene.slug);
  assert.deepEqual(scene.parameters, recipe.parameters);
  assert.equal(scene.settings.credits, recipe.credits);
  const summary = await command('creative');
  const full = await command('creative', '--full');
  assert.equal(summary.styles, full.styles.length);
  assert.ok(summary.resources > 0);
});

it('filters the live catalog without removing conditional limits or tool media', async () => {
  const operation = {
    key: 'vsr',
    params: { fps: { values: ['30'] } },
    limits: { firstFrameOnly: false },
  };
  const tool = {
    id: 'video-super-resolution',
    category: 'tool',
    toolMedia: 'video',
    operations: [operation],
  };
  intercept((path, init) => {
    assert.equal(path, '/v1/models');
    assert.equal(init.body, undefined);
    return Response.json({
      object: 'list',
      data: [tool, { id: 'seedream-5-5', category: 'image' }],
    });
  });
  assert.deepEqual(
    await command('models', '--category', 'tool', '--model', tool.id, '--operation', 'vsr'),
    { object: 'list', data: [tool] },
  );
  assert.deepEqual((await command('models', '--operation', 'unavailable')).data, []);
});

it('keeps the body identical for quotes and submissions, including all media tools', async () => {
  const image = 'https://example.test/photo.png',
    video = 'https://example.test/clip.mp4';
  const cases = [
    {
      model: 'seedream-5-5',
      operation: 't2i',
      prompt: 'A red tram crossing a snowy square at dusk',
      parameters: { resolution: '1K', aspect_ratio: '16:9' },
    },
    {
      model: 'gpt-image-2-6-sunburst',
      operation: 'i2i',
      prompt: 'Blue hour',
      image_asset_ids: ['a', 'b'],
    },
    { model: 'image-remove-bg', operation: 'image-remove-bg', parameters: { image_urls: [image] } },
    { model: 'image-enhance', operation: 'image-enhance', parameters: { image_urls: [image] } },
    {
      model: 'image-upscale',
      operation: 'image-upscale',
      parameters: { image_urls: [image], upscaling_resize: 2 },
    },
    {
      model: 'video-remove-bg',
      operation: 'video-remove-bg',
      parameters: { input_video: [video] },
    },
    {
      model: 'video-remove-bg-replace',
      operation: 'video-remove-bg-replace',
      parameters: { input_video: [video], bg_color: '40,150,192' },
    },
    { model: 'video-enhance', operation: 'video-enhance', parameters: { input_video: [video] } },
    { model: 'video-unblur', operation: 'video-unblur', parameters: { input_video: [video] } },
    {
      model: 'video-super-resolution',
      operation: 'vsr',
      parameters: {
        input_video: [video],
        fps: '30',
        resolution: '1080p',
        bitrate_level: 'medium',
        frame_interpolation: 'none',
      },
    },
    {
      model: 'seedance-2.5',
      operation: 't2v',
      prompt: 'A blue tram rounds a coastal bend at sunrise',
      parameters: { duration: 5, resolution: '720p', aspect_ratio: '16:9' },
    },
    {
      model: 'minimax-h3',
      operation: 'v2v',
      prompt: 'Soft blue light',
      parameters: { input_video_urls: [video] },
    },
    {
      model: 'kling-3.0',
      operation: 't2v',
      prompt: 'A moving train',
      parameters: { gen_mode: '4K', duration: 5 },
    },
  ];
  const requests: Array<[string, unknown]> = [];
  intercept((path, init) => {
    assert.equal(init.method, 'POST');
    const input = JSON.parse(String(init.body));
    requests.push([path, input]);
    if (path.endsWith('/quote')) return Response.json({ credits: 1, operation: input.operation });
    if (path.startsWith('/v1/images')) {
      assert.ok(new Headers(init.headers).get('idempotency-key'));
      return Response.json({ data: [] }, { headers: { 'x-request-id': 'durable' } });
    }
    return Response.json({ job: { id: 'j', status: 'queued' } }, { status: 201 });
  });
  for (const input of cases) {
    const media =
      input.model.startsWith('image-') || input.operation.endsWith('2i') ? 'image' : 'video';
    const args = [media, '--body', JSON.stringify(input)];
    await command('quote', ...args);
    const result = await command('gen', ...args);
    if (media === 'image') assert.equal(result.request_id, 'durable');
    assert.deepEqual(requests.splice(0), [
      ['/v1/' + media + 's/quote', input],
      [media === 'image' ? '/v1/images/generations' : '/v1/videos', input],
    ]);
  }
});

it('handles JSON files, flag overrides and downloads from a signed URL without the API key', async (t) => {
  const dir = await mkdtemp(join(process.cwd(), 'cli-test-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const body = join(dir, 'image.json'),
    file = join(dir, 'poster.png');
  const image = {
    model: 'seedream-5-5',
    operation: 't2i',
    prompt: 'Sunlit coast',
    parameters: { resolution: '1K' },
  };
  await writeFile(body, '\uFEFF' + JSON.stringify(image));
  mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    if (url === 'https://files.example.test/result') {
      assert.equal(new Headers(init.headers).has('authorization'), false);
      return new Response(new Uint8Array([0, 255, 1]));
    }
    assert.equal(url, apiBase + '/v1/images/generations');
    assert.deepEqual(JSON.parse(String(init.body)), { ...image, parameters: { resolution: '2K' } });
    return Response.json({ data: [{ url: 'https://files.example.test/result' }] });
  });
  const result = await command(
    'gen',
    'image',
    '--body-file',
    body,
    '--resolution',
    '2K',
    '--out',
    file,
  );
  assert.equal(result.path, file);
  assert.deepEqual(await readFile(file), Buffer.from([0, 255, 1]));
});

it('uploads multipart media and refreshes signed references by storage ID', async () => {
  intercept((path, init) => {
    if (path.endsWith('/upload')) {
      const data = init.body as FormData;
      assert.equal(data.get('space'), 'studio');
      assert.equal(data.get('collection_id'), 'library');
      assert.equal((data.get('file') as File).name, 'scene-recipes.json');
      return Response.json({ id: 'storage', assetId: 'owned' });
    }
    assert.equal(path, '/v1/media/references/batch?ids=storage%2Cother');
    return Response.json({ urls: {} });
  });
  assert.equal(
    (
      await command(
        'upload',
        'src/data/scene-recipes.json',
        '--space',
        'studio',
        '--collection-id',
        'library',
      )
    ).assetId,
    'owned',
  );
  await command('references', 'refresh', 'storage', 'other');
});

it('rejects malformed bodies, duplicate references, invalid counts and missing workflow budgets before I/O', async () => {
  intercept(() => assert.fail('Unexpected network request'));
  await assert.rejects(command('gen', 'image', '--body', '{'), /valid JSON/);
  await assert.rejects(
    command('quote', 'image', '--model', 'seedream-5-5', '--parameters', '[]'),
    /JSON object/,
  );
  await assert.rejects(
    command(
      'gen',
      'image',
      '--model',
      'seedream-5-5',
      '--image-asset-ids',
      'a',
      '--reference',
      'b',
    ),
    /asset IDs/,
  );
  await assert.rejects(command('gen', 'image', '--model', 'seedream-5-5', '--n', '1.5'), /integer/);
  await assert.rejects(
    command('gen', 'video', '--model', 'seedance-2.5', '--duration', '0'),
    /duration/,
  );
  await assert.rejects(
    command(
      'workflows',
      'run',
      'project',
      '--request-id',
      'approved-1',
      '--body',
      JSON.stringify({ graphHash: '1'.repeat(64) }),
    ),
    /maximumCredits/,
  );
  await assert.rejects(command('request', 'GET', '/v1/../admin'), /developer API path/);
});

it('returns the existing video task and an attention status after an uncertain submission', async () => {
  const paths: string[] = [];
  intercept((path, init) => {
    paths.push(path);
    if (path === '/v1/videos') {
      assert.deepEqual(JSON.parse(String(init.body)).parameters, {
        duration: 5,
        resolution: '720p',
      });
      return Response.json({ job: { id: 'existing', status: 'queued' } });
    }
    return Response.json({ job: { id: 'existing', status: 'submission_unknown' } });
  });
  const result = await command(
    'gen',
    'video',
    'A tram',
    '--model',
    'seedance-2.5',
    '--parameters',
    '{"duration":8,"resolution":"720p"}',
    '--duration',
    '5',
    '--wait',
    '--out',
    'never-written.mp4',
  );
  assert.equal(result.job.id, 'existing');
  assert.equal(result.path, undefined);
  assert.equal(process.exitCode, 2);
  assert.deepEqual(paths, ['/v1/videos', '/v1/videos/existing']);
});

it('separates a polished draft with pending billing from a completed result', async () => {
  intercept((path) => {
    assert.equal(path, '/v1/polish/runs/draft');
    return Response.json({
      run: { id: 'draft', status: 'generated', billingStatus: 'receipt_pending' },
    });
  });
  const result = await command('runs', 'wait', 'draft');
  assert.equal(result.run.status, 'generated');
  assert.equal(process.exitCode, 2);
});

it('forwards confirmed workflow costs, waits by GET and preserves a partial result', async () => {
  const approved = { graphHash: 'a'.repeat(64), maximumCredits: 4, requestId: 'approved-1' };
  const methods: string[] = [];
  intercept((path, init) => {
    methods.push(init.method ?? 'GET');
    if (path.endsWith('/projects/p/runs')) {
      assert.deepEqual(JSON.parse(String(init.body)), approved);
      return Response.json({ run: { id: 'workflow', status: 'queued' } });
    }
    assert.equal(path, '/v1/constellation/runs/workflow');
    return Response.json({ run: { id: 'workflow', status: 'partial', credits: 2 } });
  });
  const result = await command(
    'workflows',
    'run',
    'p',
    '--body',
    JSON.stringify(approved),
    '--wait',
  );
  assert.equal(result.run.credits, 2);
  assert.equal(process.exitCode, 2);
  assert.deepEqual(methods, ['POST', 'GET']);
});

it('reports actionable errors with safe fields and retry timing', async () => {
  const errors: string[] = [];
  mock.method(console, 'error', (line: string) => errors.push(line));
  intercept(() =>
    Response.json(
      {
        error: {
          message: 'Busy sk-cal-fixture',
          param: 'model',
          code: 'rate_limit_exceeded',
          request_id: 'r',
        },
      },
      { status: 429, headers: { 'Retry-After': '3' } },
    ),
  );
  await main(['balance', '--api-base', apiBase, '--api-key', 'sk-cal-fixture']);
  assert.equal(process.exitCode, 1);
  assert.deepEqual(JSON.parse(errors[0]!).error, {
    message: 'Too many requests. Slow down and follow Retry-After when provided.',
    param: 'model',
    code: 'rate_limit_exceeded',
    status: 429,
    request_id: 'r',
    retry_after: '3',
  });
});

it('reports occupied generation slots without a retry timer or another paid POST', async () => {
  const errors: string[] = [];
  mock.method(console, 'error', (line: string) => errors.push(line));
  const methods: string[] = [];
  intercept((_path, init) => {
    methods.push(init.method!);
    return Response.json({
      error: {
        code: 'concurrency_limit', message: 'private text', param: 'concurrency',
        active: 2, limit: 2, request_id: 'r', extra: 'private',
      },
    }, { status: 429 });
  });
  await main(['gen', 'video', 'A tram', '--model', 'seedance-2.5', '--wait',
    '--api-base', apiBase, '--api-key', 'sk-cal-fixture']);
  assert.equal(process.exitCode, 1);
  assert.deepEqual(methods, ['POST']);
  assert.deepEqual(JSON.parse(errors[0]!).error, {
    status: 429, code: 'concurrency_limit', param: 'concurrency', active: 2, limit: 2, request_id: 'r',
    message: 'Generation concurrency limit reached (2/2). Wait for a job to finish before submitting again.',
  });
});

it('reports a temporary check failure after acceptance with the resume command', async () => {
  const errors: string[] = [];
  mock.method(console, 'error', (line: string) => errors.push(line));
  const methods: string[] = [];
  intercept((_path, init) => {
    methods.push(init.method ?? 'GET');
    if (init.method === 'POST') return Response.json({ job: { id: 'v1', status: 'queued' } });
    return Response.json({ error: { code: 'moderation_unavailable', message: 'private' } }, { status: 503 });
  });
  await main(['gen', 'video', 'A tram', '--model', 'seedance-2.5', '--wait',
    '--api-base', apiBase, '--api-key', 'sk-cal-fixture']);
  assert.equal(process.exitCode, 1);
  assert.deepEqual(methods, ['POST', 'GET']);
  const { error } = JSON.parse(errors[0]!);
  assert.equal(error.code, 'moderation_unavailable');
  assert.match(error.message, /content check.*callirra task v1/);
  assert.doesNotMatch(error.message, /private/);
});

it('routes every bundled operation to its declared media endpoint with its published parameter names', async () => {
  const catalog = await command('models', '--offline');
  assert.equal(catalog.offline, true);
  assert.ok(catalog.data.length > 0);
  const sent: unknown[] = [];
  intercept((path, init) => {
    const input = JSON.parse(String(init.body));
    sent.push([path, input]);
    if (path.endsWith('/quote')) return Response.json({ operation: input.operation, credits: 1 });
    if (path.endsWith('/videos')) return Response.json({ job: { id: 'test', status: 'queued' } });
    return Response.json({ data: [] });
  });
  for (const model of catalog.data) {
    const media = model.category === 'tool' ? model.toolMedia : model.category;
    assert.ok(['image', 'video'].includes(media));
    for (const op of model.operations) {
      const parameters: Record<string, unknown> = {};
      for (const [name, spec] of Object.entries(op.params) as Array<
        [string, { default?: unknown; type: string; required?: boolean; mediaKind?: string }]
      >) {
        if (spec.default !== undefined) parameters[name] = spec.default;
        if (spec.type === 'urls' && spec.required)
          parameters[name] = ['https://example.test/' + spec.mediaKind];
      }
      const input = {
        model: model.id,
        operation: op.key,
        parameters,
        ...(op.promptRequired ? { prompt: 'A coastal highway at sunrise' } : {}),
      };
      await command('quote', media, '--body', JSON.stringify(input));
      await command('gen', media, '--body', JSON.stringify(input));
      assert.deepEqual(sent.splice(0), [
        ['/v1/' + media + 's/quote', input],
        [media === 'image' ? '/v1/images/generations' : '/v1/videos', input],
      ]);
    }
  }
});

it('never sends an online request if offline mode is selected', async () => {
  intercept(() => assert.fail('Unexpected network request'));
  const tools = await command('models', '--offline', '--category', 'tool');
  assert.equal(tools.offline, true);
  assert.ok(tools.data.every((row: { category: string }) => row.category === 'tool'));
  await assert.rejects(
    command('gen', 'image', '--offline', '--model', 'seedream-5-5', 'A tram'),
    /requires the API/,
  );
  await assert.rejects(command('models', 'polish', '--offline'), /requires the API/);
});

it('polls a workflow plan without editing or running the project', async () => {
  const paths: string[] = [];
  intercept((path) => {
    paths.push(path);
    return Response.json({
      runId: 'plan1',
      status: path.endsWith('/plan') ? 'queued' : 'completed',
    });
  });
  const result = await command(
    'workflows',
    'plan',
    'project',
    '--body',
    JSON.stringify({ instruction: 'Use warm light', modelId: 'planner', requestId: 'planning-1' }),
    '--wait',
  );
  assert.equal(result.status, 'completed');
  assert.deepEqual(paths, [
    '/v1/constellation/projects/project/plan',
    '/v1/constellation/plans/plan1',
  ]);
});

it('composes distinct completed video jobs once and rejects invalid job counts locally', async () => {
  let requests = 0;
  intercept((path, init) => {
    requests++;
    assert.equal(path, '/v1/templates/storyboard/compose');
    assert.equal(init.method, 'POST');
    assert.deepEqual(JSON.parse(String(init.body)), { jobIds: ['one', 'two'] });
    return Response.json({
      ok: true,
      type: 'storyboard',
      url: 'https://files.example.test/joined.mp4',
    });
  });
  await assert.rejects(command('storyboard', 'compose', 'one'), /distinct/);
  await assert.rejects(command('storyboard', 'compose', 'one', 'one'), /distinct/);
  await assert.rejects(
    command('storyboard', 'compose', 'a', 'b', 'c', 'd', 'e', 'f', 'g'),
    /distinct/,
  );
  const result = await command('storyboard', 'compose', 'one', 'two');
  assert.equal(result.ok, true);
  assert.equal(requests, 1);
});
