# Evaluation tools

This review checkout keeps evaluation code, small authored test cases, and synthetic voice fixture manifests. It does not distribute raw audio, research datasets, browser captures, evaluation logs, or model weights.

Run the public-safe automated checks with `bun run verify` at the root. To exercise the actual browser workspace with mocked cloud responses, first run the isolated local web server and then run:

```sh
bun Evals/scripts/check-reopen-saved-problem.ts http://localhost:3000
bun Evals/scripts/check-pdf-export.ts http://localhost:3000
```

The checks run headlessly and accept a local browser executable via `CHROMIUM_EXECUTABLE`. This is UI and export coverage, not a live microphone, payment, data-retention, or provider benchmark. Private recordings and research suites are opt-in via `MATHWAVE_LOCAL_ARTIFACT_TESTS=true` after provisioning the original local test artifacts with appropriate permissions.
