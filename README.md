# @callirra/cli

Use **Callirra** from a terminal to quote and generate images and video, manage private assets and run Constellation workflows. The CLI writes JSON for scripts and can save binary outputs directly to disk.

[Callirra](https://callirra.com/) · [CLI guide](https://callirra.com/cli) · [Developer API](https://callirra.com/docs/developer-api) · [API keys](https://callirra.com/settings/apikeys) · [Credit calculator](https://callirra.com/credit-costs)

## Install from source

Use Node.js 22 or newer, npm and Git. These instructions build the source in this repository.

```sh
git clone https://github.com/callirra/cli.git
cd cli
npm ci
npm link
callirra --version
callirra models --offline --category tool
```

`npm ci` builds the executable. To work without a global link, replace `callirra` with `node dist/index.js` from the checkout. After a source update, run `npm ci` again.

Browse the [model and operation index](references/models.md) or read the [machine-readable parameter schemas](references/models.json). The offline catalog includes 26 image models, 39 video models and 8 media tools. The authenticated catalog determines what you can use today.

## Connect your account

Create a key in [API Keys](https://callirra.com/settings/apikeys). Set `CALLIRRA_API_KEY` in your shell or secret manager. In Bash, this reads the key without echoing it or adding it to your command history.

```bash
read -rs -p 'Callirra API key ' CALLIRRA_API_KEY
export CALLIRRA_API_KEY
callirra doctor
callirra capabilities
callirra balance
callirra models --model seedream-5-5 --operation t2i
```

`doctor --offline` checks local configuration. Authentication uses `--api-key`, then `CALLIRRA_API_KEY`, then the plain-text file `~/.config/callirra/api_key` created by `setup-api-key <key>`. Prefer the environment on shared machines. The default server is `https://api.callirra.com`. Only set `--api-base` or `CALLIRRA_API_BASE` to a server you trust with the key.

## Quote first, then generate

Select a model's `id` and one of its `operations[].key` values. Check `promptRequired`, `minPrompt`, `maxPrompt`, `params`, `inputBounds` and `limits`. Use the model's `primary` operation when appropriate. For tools, `toolMedia` selects the image or video endpoint.

Save this UTF-8 JSON object as `image.json`.

```json
{
  "model": "seedream-5-5",
  "operation": "t2i",
  "prompt": "A red tram crossing a snowy square at dusk",
  "parameters": { "resolution": "1K", "aspect_ratio": "16:9" }
}
```

```sh
callirra quote image --body-file image.json
```

Review the total `credits`. Quotes create no jobs. Generation uses a daily image task when eligible. Otherwise it spends credits. Give each new image request a unique caller key.

### Keep an image request within the daily allowance

If the quote returns `uses_daily_free_image: true`, this command requires a free task. Omit `--expected-free-image` only if you approve spending the quoted credits.

```sh
callirra gen image --body-file image.json --expected-free-image --request-id tram-poster-001 --out poster.png
```

The flag sets `"expected_free_image": true` at the top level. A quote does not reserve a task. If another job uses the last free slot, the API returns `409 daily_free_images_changed`. Request a new quote and review the cost before proceeding.

### Compare five-second text shots

**January 2027.** The bundled catalog describes 186 operations. Check `callirra models` and request a quote before spending credits. The examples below use 16:9, the default sound setting and no references.

Free accounts get up to 18 credits in the signup week, then 15 per week. Unused free credits expire on Monday at 00:00 UTC. A [five-second silent PixVerse V6 video at 720p and a 1K Nano Banana 3 cover](https://callirra.com/tutorials/free-ai-video-and-images) use 8 + 1 credits. Subscribers have a separate daily image allowance.

An active subscription or a previous successful payment unlocks Seedance 2.5, Seedance 2.5 Flash, MAGI-2, PixVerse V7, Kling 4.5 Preview and Vidu Q4 Preview. New images and videos carry a Callirra watermark unless the subscription is active at submission. This applies to API downloads too.

| Model | API ID | Available duration | Requested size | Example credits |
| --- | --- | --- | --- | ---: |
| [Seedance 2.5](https://callirra.com/seedance2.5) | `seedance-2.5` | 4–30 s | 720p | 54 |
| [Kling 4.5 Preview](https://callirra.com/kling-4-5-preview) | `kling-4.5-preview` | 3–45 s | 480p / 1080p | 13 / 50 |
| [PixVerse V7](https://callirra.com/pixverse-v7) | `pixverse-v7` | 3–60 s | 480p / 720p / 1080p / 2K | 7 / 14 / 28 / 53 |
| [MAGI-2](https://callirra.com/magi-2) | `magi-2` | 4–30 s | 1080p | 20 |
| [Vidu Q4 Preview](https://callirra.com/vidu-q4) | `vidu-q4` | 5, 10 or 15 s | 720p / 1080p / 2K | 23 / 26 / 41 |

These are offline estimates. Callirra rounds the total once per job, including any applicable charges for references. Check the [current rate card](https://callirra.com/credit-costs) and request a fresh quote for the exact settings before spending credits.

Use the following Seedance request as `video.json`.

```json
{
  "model": "seedance-2.5",
  "operation": "t2v",
  "prompt": "A blue tram rounds a coastal bend at sunrise",
  "parameters": { "duration": 5, "resolution": "720p", "aspect_ratio": "16:9" }
}
```

```sh
callirra models --model seedance-2.5 --operation t2v
callirra quote video --body-file video.json
# Run only after reviewing the quote.
callirra gen video --body-file video.json --wait --out tram.mp4
```

Without `--wait`, video creation returns a `job.id`. Use `task <id>` to inspect it, `task <id> --wait` to resume polling, `cancel <id>` to request cancellation or `download <id> --out tram.mp4` to save a completed video. `videos --limit 20` lists recent jobs. Image generation is synchronous and `--out` saves the first result.

To combine completed clips, run `callirra storyboard compose JOB_A JOB_B --out joined.mp4`. Supply 2–6 distinct video job IDs from your own account. The server determines the final order. Check the resulting video before sharing.

### Options and references

For Midjourney, inspect `callirra models --model midjourney --operation t2i`. Versions 8.1 and 8.2 allow 1,024 characters. Read all four images in `data` from a single task. GPT Image 2.6 Flare and Sunburst use `i2i` for 1–16 images. Pass them in order in one `parameters.image_urls` array or one top-level `image_asset_ids` array.

Use `--body-file` for the full API request or `--body` for an inline JSON object. You can also use a positional prompt, `--model`, `--operation` and `--parameters`.

```sh
callirra quote image "A linen-bound notebook" --model gpt-image-2-6 --operation t2i
callirra quote video "A misty valley" --model seedance-2.5 --operation t2v --parameters '{"duration":5,"resolution":"720p"}'
callirra upload ./frame.png --content-type image/png --space tools
```

Use one source for each setting and refresh the quote after any change. Pass media as arrays of URLs from your own uploads or assets. `upload` returns the library `assetId` and storage `id`. Signed URLs expire. Keep them private and use `references refresh <id> [id ...]` for up to 50 storage IDs.

| Task | Choices |
| --- | --- |
| Image generation or edits | Select `t2i`, `i2i`, `r2i` or another listed operation. Use `parameters.image_urls` or top-level `image_asset_ids` for ordered references. Direct flags include `--resolution`, `--aspect-ratio`, `--quality`, `--output-format png\|jpeg\|webp`, `--image-input`, `--reference` and `--image-asset-ids`. |
| Video | Use the operation's media fields, including `image_urls`, `input_video`, `input_video_urls` and `input_audio_urls` when listed. Direct flags include `--duration`, `--resolution`, `--aspect-ratio`, `--frame-image`, `--input-images`, `--input-videos`, `--audio-input` and `--generate-audio`. Check `limits.durationByResolution`. |
| Media tools | Omit the prompt. Use the tool ID as its operation, except for `video-super-resolution`, which uses `vsr`. Quote the actual input file so its measured duration can be included. |

For example, upload an owned image, replace the example URL with its signed URL and quote this file with `quote image --body-file upscale.json`. Then use `gen image --body-file upscale.json --out large.png` if you approve the quote.

```json
{
  "model": "image-upscale",
  "operation": "image-upscale",
  "parameters": { "image_urls": ["https://example.com/owned.png"], "upscaling_resize": 2 }
}
```

## Recover an interrupted request

The CLI sends each submission once. A timeout can leave the job running. Check the existing task, assets and usage before authorizing another generation.

* For an image, pass `--request-id` with 1–128 visible ASCII characters without spaces. When omitted, the CLI creates a fresh key. Keep your caller key and the exact original settings.
* Replaying an accepted request with the same settings and key returns HTTP 409 `image_request_exists` with a durable `request_id`. If the response includes `job_id`, run `callirra images get <job_id>`. You can also use `callirra images list --request-id <durable_request_id>`. The listing filter takes the ID from the API. A changed body with the same key produces `image_idempotency_conflict`.
* A request may have no job row. Inspect `assets list` and `usage` before starting a new job. For video, check `videos` and `task <id>`.

## Assets, collections and Constellation

```sh
callirra collections create --name "Product launch"
callirra assets list --limit 20
callirra assets list --collection-id COLLECTION_ID --media-type image
callirra assets update ASSET_ID --body '{"favorite":true}'
callirra assets download ASSET_ID --out result.png
```

Replace uppercase IDs with values from your own account. `assets` also supports `get`, `create`, `organize`, `delete` and `delete-batch`. Collections support `list`, `create`, `update` and `delete`. Removing a collection keeps its files.

New Constellation operations require an active Starter or higher subscription. Start with `workflows catalog` for the supported graph nodes, ports, templates and settings. Use owned asset IDs. Create `project.json` with `name` and `graph`. To quote a saved project, put that same `graph` in `graph.json`.

```sh
callirra workflows catalog
callirra workflows create --body-file project.json --request-id project-001
callirra workflows quote --body-file graph.json
```

Review the graph and budget. Save the returned `graphHash` and your approved `maximumCredits` in `run.json`. The optional `targetNodeId` selects a partial target.

```sh
callirra workflows run PROJECT_ID --body-file run.json --request-id workflow-001 --wait
callirra workflows status RUN_ID
```

Use `workflows list|get|update|delete` for projects, `runs|status|wait|cancel` for execution, `plan|plan-status` for editable AI proposals, and `tool` for individual media transforms. Updates require the current revision. Review a plan before saving or running it.

## Output and credit units

Commands write a single JSON value to stdout, except help and version. `--json` selects compact output. Keep responses private because they may contain prompts and signed URLs.

* Quotes, workflow amounts, image `credits_consumed` and job `creditsConsumed` use credits directly.
* `callirra balance` includes any spendable rollover credits in `available`. On Max, Max-L, Max-XL and Max-XXL, unused monthly credits roll over for one additional billing month. Callirra spends the plan credits that expire soonest first. If your subscription ends, you can still use those credits until their original expiry.
* An active subscription includes daily image tasks. Check `daily_free_images.remaining` in the balance or image quote. A free quote has `uses_daily_free_image: true` and `credits: 0`. Confirm the current quote before each submission.
* Divide balance `credits` and `available`, usage `cost_credits` and video `credits_reserved` by 100. A reservation can differ from the final charge.
* `--timeout` bounds waits in seconds (default 900, maximum 3600). `--interval` sets polling seconds (default 2). A wait preserves the final job or run in stdout. Exit 1 signals failure, cancellation or expiry. Exit 2 signals a state requiring attention, such as pending payment, a partial workflow or an uncertain submission.
* Request errors are JSON on stderr with exit 1. Check `error.code`, `param`, `request_id` and `retry_after` when present. For additional documented routes, use `request GET /v1/path` or an explicit HTTP method with `--body-file`.

For `429 concurrency_limit`, wait for current jobs to finish before submitting again. `active` and `limit` may show the number of occupied slots and your account limit. If a batch's `required` count exceeds that limit, reduce the number of shots. A retry time may be absent. For `429 rate_limit_exceeded`, slow down requests and honor `retry_after` when supplied.

`moderation_unavailable` means the content check could not finish. `billing_sync_unavailable` means your credit balance could not be verified. Check existing tasks before trying again later. The CLI never automatically repeats a paid submission.

## Offline resources and development

```sh
callirra recipes --category cinematic --limit 3
callirra recipe aurora-frozen-lake-night
callirra scenes
callirra creative --full
npm run typecheck
npm test
```

Recipes and scenes are snapshots of the [Seedance prompt library](https://callirra.com/seedance-prompt-library). Their credit estimates can change. Attach your own references as required and check the live quote. `creative` contains writing and design references. Use `models` for current account availability. Tests use fixtures and mocked HTTP and require no account.

[MIT license](LICENSE) · [GitHub](https://github.com/callirra/cli) · [MCP setup](https://callirra.com/mcp) · [Agent Skill](https://callirra.com/skill)
