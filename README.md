# Mathwave-SI

Mathwave is a voice-controlled mathematics workspace for equations, graphs, geometry, and PDF export. This separate review snapshot is prepared for the Presidential AI Challenge.

## Run the web app

Use Node.js 22.13+ and Bun 1.4.2 (pinned in `package.json`).

```sh
bun install --frozen-lockfile
cp Web/.env.example Web/.env
bun run dev
```

Open the localhost URL printed by the dev server. The example contains no working service credentials. Set `CLOUD_TEST_MODE=true` in the ignored local environment file for loopback-only development; live voice and persistent cloud work require separately provisioned OpenAI and Neon settings. Do not point a review checkout at production. The upstream web configuration calls the provider alias `gpt-live-1`; this snapshot does not independently establish which service version that alias resolves to.

Run `bun run verify` for the web checks. The private-artifact test lane is opt-in with `MATHWAVE_LOCAL_ARTIFACT_TESTS=true` after provisioning its local inputs. This checkout has no deployment binding to the upstream site. Historical research datasets, audio tracks from system voice synthesis, and evaluation captures are not redistributed. Evaluation scripts and fixture manifests are retained; any workflow that needs audio or a dataset requires locally provisioned, appropriately licensed input.

## Native apps

`Native/` includes separate macOS and iOS sources, Xcode project, Swift tests, model staging and packaging scripts. For macOS, see `Native/scripts/prepare-liquid-desktop.py --help`, then stage the pinned Liquid runtime and compatible speech model and supply the paths described by `Native/scripts/build-macos.sh`. For iOS, use `Native/Mathwave.xcodeproj` and provision the model files identified in `Native/Models/manifest.json` through their approved sources. Model bytes are not bundled. See the native license notices before distributing binaries or weights.

## Provenance and credit

Snapshot: Math-Audio `worksheet-fixes-review`, commit `9564c045a42fa004a9d6caa07f7be8f073ee9ba3`, based on `e79b362bb27b337f30dedece6191d3d9469fc418`. It excludes the later experimental 43-tool branch on main and uncommitted work. This repository has an independent release history. Mathwave project contributors include Isaac Wu and Santiago Cofiño. Original code license and third-party/model notices remain in place; those notices do not grant rights to excluded audio, data or model artifacts.
