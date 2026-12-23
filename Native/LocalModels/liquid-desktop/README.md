# Liquid-only desktop worksheet model

This macOS SwiftPM app runs LiquidAI/LFM3-1.7B-MLX-4bit
(`91f34088d6946482cbcae11b85d4657093618c34`) with the pinned worksheet
LoRA from step 256. The adapter stays unmerged. The validated local request,
adapter, tokenizer, decoder, and result validator are unchanged from the
candidate runtime. The Mac custom worksheet interpreter cannot fall back
to Qwen, Apple, or a network model. If Liquid is absent, invalid, or fails,
the submitted spoken turn cannot change the saved worksheet. Explicit local
worksheet commands and the existing Apple speech/typed-command mode are
unchanged; that mode is deterministic and does not run a language model.
The web and iOS app and all speech recognizers keep their existing paths.

## Owner-local provisioning and build

This pinned closure requires Apple silicon and macOS 27 or later. It does
not depend on a user's virtualenv, Homebrew Python, or a research folder at
runtime. First obtain the separately authorized, exact model and step-256
adapter via the owner-private channel; Git contains only code and hashes.
Use an exact standalone CPython 3.12.12 prefix and the installed,
verified evaluation versions of MLX and related packages. From repo root:

```sh
mkdir -p "$PWD/work/liquid-stage"
python3 Native/scripts/prepare-liquid-desktop.py \
  --python-prefix "$STANDALONE_PYTHON_ROOT" \
  --site-packages "$PINNED_SITE_PACKAGES" \
  --base "$PINNED_LIQUID_BASE" \
  --adapter "$PINNED_STEP_256_ADAPTER" \
  --output "$PWD/work/liquid-stage/LiquidDesktop"
MATHWAVE_LIQUID_DESKTOP_STAGE="$PWD/work/liquid-stage/LiquidDesktop" \
  MATHWAVE_MAC_SPEECH_MODELS="$PWD/Native/Models" \
  MATHWAVE_MAC_OUTPUT_APP="$PWD/Native/dist/Mathwave Liquid.app" \
  bash Native/scripts/build-macos.sh
```

Use the real existing speech asset and manifest (not Git LFS pointer files).
The build copies only the speech weights, not the older language GGUF.
The stage verifies asset hashes, uses a relocatable embedded runtime, and
checks that non-system runtime imports stay inside it. The app sends a
local pipe request to that bundled runtime with an explicit environment,
validates the exact loaded adapter identity, and keeps normal worksheet
validation and atomic saves. It never fetches a model at launch.

The script makes an isolated, ad-hoc-signed owner QA app and refuses to
overwrite an existing bundle. An ad-hoc signature is not Developer ID
signing or notarization. Do not distribute the private adapter or build.
Separately establish license, signing, portability and release approval
before any distribution. No install is performed by this script.

## Verification limits

The known development voice text “Replace 7 with 10” reached the exact
Liquid worker and native worksheet validator; the worker asked which
term to replace instead of applying this edit. Reopening kept the
existing equation. This proves the routing and safe persistence boundary,
not better write accuracy. The independent held native pilot did not
verify correct writes on its four Liquid edit requests or a paired
latency advantage. It was recorded synthetic audio, not a physical mic test.
