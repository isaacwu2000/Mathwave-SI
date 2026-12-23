# Offline Liquid worksheet runtime for macOS desktop

Scope: Apple Silicon macOS desktop only. This is the original
`LiquidAI/LFM3-1.7B-MLX-4bit` revision
`91f34088d6946482cbcae11b85d4657093618c34` with the selected Mathwave step-256
unmerged LoRA (rank 8, scale 16, no dropout). Keep the language runtime separate
from the existing speech runtime and shared worksheet validator. Do not alter
iOS, the Playground, speech recognition options, web, or cloud code. Do not
silently substitute Qwen, another base, or merge/requantize these weights.

## Stage from locally verified inputs

Run from an isolated checkout with the known standalone CPython 3.12.12 arm64
prefix, the tested **installed** dependency closure, pinned base and adapter,
and a fresh private staging parent. Do not point `--python-prefix` at a virtual
environment. The development venv's interpreter symlink and `pyvenv.cfg` refer
to the original user's filesystem and cannot be copied.

```sh
python3 -B Native/scripts/prepare-liquid-desktop.py \
  --python-prefix /private/inputs/standalone-cpython-3.12.12 \
  --site-packages /private/inputs/runtime/lib/python3.12/site-packages \
  --base /private/inputs/lfm3 \
  --adapter /private/inputs/step-256/adapter.safetensors \
  --output /private/staging/LiquidDesktop
```

To include the publisher license, add `--liquid-license` with the exact
revision's LFM Open License 1.0 file. This script never contacts the network,
resolves packages, installs packages, uses a shared cache, or starts inference.
It verifies the CPython executable, libpython and MLX binary/library/metallib
pins, the selected base manifest and LoRA, and exact model dependency versions.
It copies the runtime using APFS copy-on-write when available, without linking
to the training tree. It keeps package licenses in dist-info and excludes the
virtualenv startup shim and absolute-source build metadata. Disk floor
before staging: 12 GiB. Allow enough extra space before building or creating a
disk image; cloning is not guaranteed across volumes.

The isolated layout is:

```text
LiquidDesktop/
    Base/                          # strictly whitelisted model/tokenizer files
    Runtime/bin/python3.12
    Runtime/lib/                   # libpython, stdlib, exact installed dependencies
    adapter.safetensors
    identity.json
    worksheet_worker.py
    Licenses/
    staging-receipt.json
```

The exact tested MLX `core.so`, `libmlx.dylib` and `libjaccl.dylib` all declare
Mach-O minimum macOS **27.0**. The original Mac app's macOS 13 floor therefore
does not apply to this runtime. Do not advertise Intel or older macOS support.
Keeping the Python and MLX package layout intact preserves loader-relative
paths to the compiled extension and MLX's static Metal shader library. The
staging tool audits nested dynamic references, relative links, and a relocated
`-I -B` stdlib-only interpreter check using a fresh HOME. This proves
interpreter relocation; it does not prove model loading.

## Bundle, sign, then verify on a disposable worksheet

- Ship a clean staging destination per build. Resolve the runtime and the
  script from the bundle using URLs, never shell/PATH startup. Invoke the
  embedded executable with `-I -B`. Do not inherit user Python paths or caches.
  The protocol is local pipes only, with bounded startup and request deadlines.
  Missing/tampered worker, identity, library, or weights should fail closed
  without changing saved worksheet work.
- Keep Qwen weights out of this macOS owner build. Preserve the independent
  speech assets. A clean package receipt should enumerate actual resources and
  nested code, not simply say "Liquid" in Settings.
- Work with an existing signing identity and distribution process if explicitly
  authorized. Sign inside-out: embedded Python runtime binaries, libraries and
  extensions, then helper/app bundles, outer app last. The pre-sign inventory
  digest is a staging receipt, not a post-sign byte hash of Mach-O files.
  Independently run strict verification of all nested code on the final app.
  Ad hoc signing on the owner Mac is not Developer ID, notarization or a
  Gatekeeper test. For distribution, use Apple's standard nested code locations
  and verify notarization/Gatekeeper rather than relying on relative-path or
  entitlement assumptions.
- Verify before touching user data: a relocated app in a fresh location, a
  disposable OS account or explicit QA storage URL and isolated preferences,
  not merely another bundle ID. The incumbent app has a fixed saved-store
  directory independent of bundle identity. First prove the mounted runtime
  starts and adapter tensors are resident with the expected identity. Then use
  the real app UI/normal voice route on a disposable worksheet to check a
  Liquid-routed read and edit, correct saved SQLite state and reopen, no-write
  and failed-runtime safety, cold/warm process behavior, and no Qwen invocation.
  Preserve the existing app, developer permissions, and original user store
  until release and replacement are separately cleared.

Longer-term, upstream MLX Swift-LM has native LFM3 support, but that route also
needs exact compatible tokenizer/template, LoRA-layout and decoding parity.
It is not interchangeable with the tested Python MLX runtime.
