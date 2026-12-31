# Model and operation index

Check `GET /v1/models` for the models and operations enabled on your account. This offline index includes all supported configurations across accounts. Your live catalog and quote take priority.

[Parameter schemas](models.json) · [Developer API](https://callirra.com/docs/developer-api) · [Credit calculator](https://callirra.com/credit-costs)

Use the model ID as `model`, an operation key as `operation` and its options under `parameters`. For a tool, use the indicated image or video endpoint. Upload your own references before quoting. Submit the same JSON after checking the quote.

Use `params.version.maxPromptByValue` for the selected version when present. Midjourney 8.1 and 8.2 accept 1,024 characters. A single Midjourney request returns four images. Use `i2i` for one to sixteen ordered references on both GPT Image 2.6 variants.

## Images (26)

| Model | ID | Operations | Endpoint |
| --- | --- | --- | --- |
| Nano Banana 2.1 | `nano-banana-2-1` | `t2i`, `i2i` | image |
| GPT Image 2 | `gpt-image-2` | `t2i`, `i2i` | image |
| GPT Image 2.5 Flare | `gpt-image-2-5-flare` | `t2i`, `i2i` | image |
| Nano Banana 2 | `nano-banana-2` | `t2i`, `i2i` | image |
| GPT Image 2.5 Sunburst | `gpt-image-2-5-sunburst` | `t2i`, `i2i` | image |
| Nano Banana Pro | `nano-banana-pro` | `t2i`, `i2i` | image |
| Nano Banana | `nano-banana` | `t2i`, `m2i` | image |
| Nano Banana 2 Lite | `nano-banana-2-lite` | `t2i`, `i2i` | image |
| Midjourney | `midjourney` | `t2i`, `i2i` | image |
| Seedream 4.5 | `seedream-4-5` | `t2i`, `i2i`, `r2i`, `fusion` | image |
| Seedream 4.7 | `seedream-4-7` | `t2i`, `i2i`, `r2i` | image |
| Seedream 5.0 Flash | `seedream-5-flash` | `t2i`, `i2i`, `r2i` | image |
| Seedream 5.0 Lite | `seedream-5-lite` | `t2i`, `i2i` | image |
| Seedream 5.5 | `seedream-5-5` | `t2i`, `i2i`, `r2i` | image |
| GPT Image 2.6 Flare | `gpt-image-2-6` | `t2i`, `i2i` | image |
| GPT Image 2.6 Sunburst | `gpt-image-2-6-sunburst` | `t2i`, `i2i` | image |
| MiniMax H3 Image | `minimax-h3-image` | `t2i`, `i2i` | image |
| FLUX.1 Kontext [pro] | `flux-1-kontext-pro` | `t2i`, `i2i` | image |
| FLUX.2 [pro] | `flux-2-pro` | `t2i`, `i2i` | image |
| Fluxon | `fluxon-image` | `i2i` | image |
| Fluxon 2.0 | `fluxon-image-2.0` | `t2i`, `i2i` | image |
| Kling Image 4.0 | `kling-image-4.0` | `t2i`, `i2i` | image |
| Nano Banana 3 | `nano-banana-3` | `t2i`, `i2i` | image |
| Qwen | `qwen-image` | `t2i`, `i2i` | image |
| Seedream 4.0 | `seedream-4.0` | `t2i`, `i2i` | image |
| Seedream 5.0 Pro | `seedream-5-pro` | `t2i`, `i2i` | image |

## Video (39)

| Model | ID | Operations | Endpoint |
| --- | --- | --- | --- |
| Seedance 2.5 | `seedance-2.5` | `t2v`, `r2v`, `f2v`, `ve2v`, `e2v`, `v2v` | video |
| Vidu Q2 | `vidu-q2` | `t2v`, `r2v` | video |
| Wan 3.0 Prime | `wan-3.0-prime` | `t2v`, `f2v`, `r2v`, `v2v`, `e2v`, `ve2v` | video |
| Vidu Q2 Turbo | `vidu-q2-turbo` | `i2v`, `f2v`, `e2v` | video |
| Wan 3.0 | `wan-3.0` | `t2v`, `f2v`, `r2v`, `v2v`, `e2v`, `ve2v` | video |
| Seedance 2.0 Mini | `seedance-2-mini` | `t2v`, `r2v`, `f2v`, `v2v` | video |
| Vidu Q2 Pro | `vidu-q2-pro` | `i2v`, `f2v`, `e2v`, `v2v` | video |
| Seedance 2.0 | `seedance-2` | `t2v`, `r2v`, `f2v`, `v2v` | video |
| Kling 4.0 | `kling-4.0` | `t2v`, `i2v`, `f2v`, `r2v`, `v2v` | video |
| Kling 3.0 | `kling-3.0` | `t2v`, `i2v`, `mc2v`, `f2v` | video |
| Kling 3.0 Omni | `kling-o3` | `t2v`, `r2v`, `f2v`, `v2v` | video |
| MiniMax H3 | `minimax-h3` | `t2v`, `r2v`, `f2v`, `v2v` | video |
| Seedance 2.5 Flash | `seedance-2.5-flash` | `t2v`, `r2v`, `f2v`, `ve2v`, `e2v`, `v2v` | video |
| MiniMax H3 Max | `minimax-h3-max` | `t2v`, `f2v` | video |
| MiniMax H3 Fast | `minimax-h3-fast` | `t2v`, `r2v`, `f2v`, `v2v` | video |
| Seedance 2.0 Fast | `seedance-2-fast` | `t2v`, `r2v`, `f2v`, `v2v` | video |
| MiniMax H3 Max Turbo | `minimax-h3-max-turbo` | `f2v` | video |
| Fluxon | `fluxon` | `r2v` | video |
| Fluxon 2.0 | `fluxon-2.0` | `t2v`, `r2v`, `f2v` | video |
| Fluxon 3.0 | `fluxon-3.0` | `t2v`, `r2v`, `i2v` | video |
| HappyHorse 1.1 | `happyhorse-1.1` | `t2v`, `r2v` | video |
| HappyWan | `happywan` | `t2v`, `r2v`, `f2v`, `v2v` | video |
| HappyWan Prime | `happywan-prime` | `t2v`, `r2v`, `f2v`, `v2v` | video |
| Kling 2.5 Turbo | `kling-2.5-pro` | `t2v`, `i2v` | video |
| Kling 2.6 | `kling-2.6` | `t2v`, `i2v` | video |
| Kling 3.0 Turbo | `kling-3.0-turbo` | `t2v`, `i2v` | video |
| Kling O1 | `kling-o1` | `t2v`, `r2v`, `f2v` | video |
| Lumen | `lumen` | `t2v`, `i2v` | video |
| Lumen 2.3 | `lumen-2.3` | `t2v`, `i2v` | video |
| Lumen 2.3 Fast | `lumen-2.3-fast` | `i2v` | video |
| PixVerse V4.5 | `pixverse-v4.5` | `t2v`, `f2v` | video |
| PixVerse V5.5 | `pixverse-v5.5` | `t2v`, `f2v` | video |
| PixVerse V6 | `pixverse-v6` | `t2v`, `f2v` | video |
| Vidu Q4 Preview | `vidu-q4` | `t2v`, `r2v`, `i2v` | video |
| Wan 2.5 | `wan-2.5` | `t2v`, `i2v` | video |
| Wan 2.6 | `wan-2.6` | `t2v`, `i2v` | video |
| Kling 4.5 Preview | `kling-4.5-preview` | `t2v`, `f2v` | video |
| PixVerse V7 | `pixverse-v7` | `t2v`, `r2v`, `i2v` | video |
| MAGI-2 | `magi-2` | `t2v`, `r2v`, `f2v`, `v2v` | video |

## Media tools (8)

| Model | ID | Operations | Endpoint |
| --- | --- | --- | --- |
| Video Super Resolution | `video-super-resolution` | `vsr` | video |
| Remove image background | `image-remove-bg` | `image-remove-bg` | image |
| Image enhancement | `image-enhance` | `image-enhance` | image |
| Image upscale | `image-upscale` | `image-upscale` | image |
| Remove video background | `video-remove-bg` | `video-remove-bg` | video |
| Replace video background | `video-remove-bg-replace` | `video-remove-bg-replace` | video |
| Video enhancement | `video-enhance` | `video-enhance` | video |
| Video deblur | `video-unblur` | `video-unblur` | video |
