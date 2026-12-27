# Changelog

## 0.5.3

- Free accounts can use all active image and video models with up to 18 credits on signup day and 15 daily thereafter. Credits reset at 00:00 UTC without rollover.
- Use `callirra models --model ID --operation KEY` to check version-specific prompt limits, ordered image references and the number of outputs per job.
- Model availability errors now direct users to the live catalog.

## 0.5.2

- Discover 26 image models, 39 video models and 8 media tools across 183 operations, including Kling 4.5 Preview, PixVerse V7 and MAGI-2.
- Inspect updated MiniMax H3 and Lumen 2.3 Fast settings. Use the live quote for each job.
- Use `gen image --expected-free-image` to require a daily image task. The JSON equivalent is `expected_free_image: true`. If the quota changes, the API returns `409 daily_free_images_changed` without spending paid credits.
- Remove retired prompt polishing commands. Workflow run commands remain under `workflows`.

## 0.5.1

- Report generation concurrency, request rate limits and temporary check failures separately. Include available counts in stderr and keep paid submissions single-attempt.

## 0.5.0

- Discover account-specific models and operations, or inspect the bundled public catalog offline.
- Quote images, video and media tools using the same settings as generation. Upload owned references and refresh signed URLs.
- Recover image jobs with stable caller keys. Resume video, prompt polish, project and planning tasks by ID.
- Join completed clips with `storyboard compose` and optionally save the result.
- Preserve API error details, distinguish pending and partial results, and enforce workflow credit limits before submission.
- Refresh the offline recipes, scenes and design references.
