import { afterEach, describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import { CallirraClient } from '../src/client.js';
import { main, runCli } from '../src/cli.js';

afterEach(() => mock.restoreAll());
const client = new CallirraClient({ apiKey: 'sk-cal-fixture' });
function output() {
  const lines: string[] = [];
  return { lines, write: (line: string) => lines.push(line) };
}
describe('composable developer commands', () => {
  it('reads image jobs and forwards generation recovery keys through headers', async () => {
    const paths: string[] = [],
      out = output();
    mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
      paths.push(url);
      assert.equal(new Headers(init.headers).get('authorization'), 'Bearer sk-cal-fixture');
      if (url.endsWith('/generations')) {
        assert.equal(new Headers(init.headers).get('idempotency-key'), 'image_request_001');
        assert.deepEqual(JSON.parse(String(init.body)), {
          model: 'nano-banana-2-1',
          prompt: 'A book',
        });
      } else {
        assert.equal(init.method ?? 'GET', 'GET');
        assert.equal(init.body, undefined);
      }
      return Response.json({ jobs: [], total: 0 });
    });
    await runCli(
      [
        'images',
        'list',
        '--limit',
        '10',
        '--skip',
        '2',
        '--status',
        'running',
        '--model',
        'nano-banana-2-1',
        '--request-id',
        'owner/request?one&two',
      ],
      { client, stdout: out.write },
    );
    await runCli(['images', 'get', 'image/job'], { client, stdout: out.write });
    await runCli(
      ['gen', 'image', 'A book', '--model', 'nano-banana-2-1', '--request-id', 'image_request_001'],
      { client, stdout: out.write },
    );
    assert.deepEqual(paths, [
      'https://api.callirra.com/v1/images/jobs?take=10&skip=2&status=running&model=nano-banana-2-1&request_id=owner%2Frequest%3Fone%26two',
      'https://api.callirra.com/v1/images/jobs/image%2Fjob',
      'https://api.callirra.com/v1/images/generations',
    ]);
    assert.equal(out.lines.length, 3);
  });
  it('prints optional image replay recovery metadata without an automatic retry', async () => {
    const previousExitCode = process.exitCode;
    try {
      for (const recovery of [
        { job_id: 'image-job', status_url: '/v1/images/jobs/image-job' },
        {},
      ]) {
        let requests = 0;
        const out = output();
        mock.method(console, 'error', out.write);
        mock.method(globalThis, 'fetch', async () => {
          requests++;
          return Response.json(
            {
              error: {
                message: 'Already accepted sk-cal-fixture',
                code: 'image_request_exists',
                request_id: 'durable-owner-request',
                ...recovery,
              },
            },
            { status: 409 },
          );
        });
        await main([
          'gen',
          'image',
          'A book',
          '--model',
          'nano-banana-2-1',
          '--request-id',
          'image_request_001',
          '--api-key',
          'sk-cal-fixture',
        ]);
        assert.equal(process.exitCode, 1);
        assert.deepEqual(JSON.parse(out.lines[0]!).error, {
          message: 'This image request was already accepted. Check the existing job or your assets.',
          status: 409,
          code: 'image_request_exists',
          request_id: 'durable-owner-request',
          ...recovery,
        });
        assert.equal(requests, 1);
        mock.restoreAll();
      }
    } finally {
      process.exitCode = previousExitCode;
    }
  });
  it('quotes prompt-free video super-resolution with the published operation', async () => {
    const client = new CallirraClient({
      apiKey: 'sk-cal-test',
      apiBase: 'https://api.callirra.com',
    });
    mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
      assert.equal(url, 'https://api.callirra.com/v1/videos/quote');
      assert.deepEqual(JSON.parse(String(init.body)), {
        model: 'video-super-resolution',
        operation: 'vsr',
        input_videos: ['https://example.com/v.mp4'],
      });
      return Response.json({ credits: 0.57, operation: 'vsr' });
    });
    await runCli(
      [
        'quote',
        'video',
        '--model',
        'video-super-resolution',
        '--operation',
        'vsr',
        '--input-videos',
        'https://example.com/v.mp4',
      ],
      { client, stdout: () => {} },
    );
  });
  it('guards a free image quote through either CLI input and reports quota changes safely', async () => {
    let requests = 0;
    const settings = { model: 'nano-banana-3', prompt: 'Ferry' };
    mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
      requests++;
      assert.equal(url, 'https://api.callirra.com/v1/images/generations');
      assert.deepEqual(JSON.parse(String(init.body)), { ...settings, expected_free_image: true });
      return Response.json(
        { error: { code: 'daily_free_images_changed', message: 'private detail' } },
        { status: 409 },
      );
    });
    for (const args of [
      ['--body', JSON.stringify(settings), '--expected-free-image'],
      ['--body', JSON.stringify({ ...settings, expected_free_image: true })],
    ]) {
      await assert.rejects(
        runCli(['gen', 'image', ...args], { client }),
        /Refresh the quote before spending credits/,
      );
    }
    await assert.rejects(
      runCli(['gen', 'video', '--expected-free-image'], { client }),
      /gen image only/,
    );
    assert.equal(requests, 2);
  });
  it('overrides nested catalog settings in place for both quote and submission', async () => {
    const body = {model:'seedance-2.5', prompt:'Ferry', parameters:{duration:4,audio:false,resolution:'480p'}};
    mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
      assert.deepEqual(JSON.parse(String(init.body)), {...body, parameters:{duration:5,audio:true,resolution:'720p'}});
      return Response.json(url.endsWith('quote') ? {operation:'t2v', credits:54} : {job:{id:'ferry',status:'queued'}});
    });
    for (const command of ['quote','gen'])
      await runCli([command,'video','--body',JSON.stringify(body),'--duration','5','--resolution','720p','--generate-audio'],{client,stdout:()=>{}});
  });
  it('lets an explicit video duration flag override canonical duration in JSON input', async () => {
    mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
      assert.equal(JSON.parse(String(init.body)).duration_seconds, 5);
      return Response.json({ job: { id: 'override', status: 'queued' } });
    });
    await runCli(
      [
        'gen',
        'video',
        '--body',
        JSON.stringify({ model: 'minimax-h3', prompt: 'Scene', duration_seconds: 15 }),
        '--duration',
        '5',
      ],
      { client, stdout: () => {} },
    );
  });
  it('accepts prompt-free image background removal', async () => {
    mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
      assert.equal(url, 'https://api.callirra.com/v1/images/generations');
      assert.deepEqual(JSON.parse(String(init.body)), {
        model: 'image-remove-bg',
        operation: 'image-remove-bg',
        image_input: 'https://media.example/owned.png',
      });
      return Response.json({ data: [] });
    });
    await runCli(
      [
        'gen',
        'image',
        '--model',
        'image-remove-bg',
        '--operation',
        'image-remove-bg',
        '--image-input',
        'https://media.example/owned.png',
      ],
      { client, stdout: () => {} },
    );
  });
  it('validates asynchronous output and polling flags before spending credits', async () => {
    let requests = 0;
    mock.method(globalThis, 'fetch', async () => {
      requests++;
      return Response.json({});
    });
    await assert.rejects(
      runCli(['gen', 'video', 'Hello', '--model', 'seedance-2.5', '--out', 'video.mp4'], {
        client,
      }),
      /requires --wait/,
    );
    await assert.rejects(
      runCli(
        [
          'gen',
          'video',
          '--body',
          '{"prompt":"A train at sunset"}',
          '--request-id',
          'stable-id',
          '--wait',
          '--timeout',
          '0',
        ],
        { client },
      ),
      /timeout/,
    );
    assert.equal(requests, 0);
  });

  it('rejects retired commands without an API request', async () => {
    let requests = 0;
    mock.method(globalThis, 'fetch', async () => {
      requests++;
      return Response.json({});
    });
    for (const cmd of ['chat', 'sessions', 'audio', 'movies', 'stories', 'prompt', 'polish', 'runs'])
      await assert.rejects(runCli([cmd, 'list'], { client }));
    await assert.rejects(runCli(['models', 'polish'], { client }), /Usage: models/);
    assert.equal(requests, 0);
  });
  it('reports offline doctor configuration without a key or network request', async () => {
    const out = output();
    mock.method(globalThis, 'fetch', async () => {
      throw new Error('must not fetch');
    });
    await runCli(
      [
        'doctor',
        '--offline',
        '--json',
        '--api-base',
        'https://api.callirra.com',
        '--api-key',
        'invalid',
      ],
      { stdout: out.write },
    );
    const status = JSON.parse(out.lines[0]!);
    assert.equal(status.offline, true);
    assert.equal(status.api_base, 'https://api.callirra.com');
    assert.equal(status.auth_required, true);
    assert.equal(status.auth_available, false);
    assert.equal(out.lines[0]!.includes('sk-cal-'), false);
  });
  it('rejects unknown options and unbounded list sizes before network I/O', async () => {
    let requests = 0;
    mock.method(globalThis, 'fetch', async () => {
      requests++;
      return Response.json({});
    });
    await assert.rejects(
      runCli(['models', 'audio'], { client, stdout: () => {} }),
      /Usage: models/,
    );
    await assert.rejects(
      runCli(['assets', 'list', '--limit', '100000'], { client, stdout: () => {} }),
      /limit/,
    );
    await assert.rejects(
      runCli(['models', '--mdoel', 'bad'], { client, stdout: () => {} }),
      /Unknown option/,
    );
    assert.equal(requests, 0);
  });
});
