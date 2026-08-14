# INTEGRATION.md

How to install `@deepseek-ai/dsh-tool-describe-image` into a [deepseek-harness](https://github.com/deepseek-ai/deepseek-harness) checkout. The plugin is a workspace package: it builds, type-checks, and tests inside the harness tree.

When sending images to a **text-only** model: the harness serializes each image into a copyable
`[image attachment {json}]` note; the model passes that JSON verbatim as `describe_image`'s
`image` argument and the tool resolves it through the attachment service. This repo mirrors the subtree `packages/vision/` — after installing, the two should stay identical.

## 1. Copy the subtree into the harness

```sh
# from the harness root
mkdir -p packages/vision
cp -R <this-repo>/packages/vision/* packages/vision/
pnpm install   # link the new workspace package
```

To keep future updates flowing, `git subtree` (from inside the harness):

```sh
git remote add dsh-describe-image https://github.com/whitelonng/dsh-plugin-describe-image.git
git subtree add --prefix packages/vision dsh-describe-image main --squash
# later updates:
git subtree pull --prefix packages/vision dsh-describe-image main --squash
```

## 2. Register the package in the harness configs

- `tsconfig.host.json` — add `{ "path": "./packages/vision/tool-describe-image" }` to `references`.
- `tsconfig.base.json` — add `"./packages/vision/*/src"` to the `@deepseek-ai/dsh-*` wildcard candidates.
- `packages/README.md` (+ `packages/README.zh.md`) — add the `vision/` group row (copy from `packages/vision/README.md`).
- `scripts/gen-tool-catalog.ts` — add a `TOOL_PACKAGES` entry for `@deepseek-ai/dsh-tool-describe-image` (copy the shipped entry) and run `pnpm run gen-tool-catalog` so the tool schema is catalogued.
- If the harness has a `README.i18n.yaml` pairing for `packages/README.md`, re-record it: `pnpm run verify-translation-pairing --write packages/README.md`.

## 3. Enable the tool

```yaml
# cordis.yml (or a preset)
- id: describe-image
  name: '@deepseek-ai/dsh-tool-describe-image'
  config:
    baseURL: https://dashscope.aliyuncs.com/compatible-mode/v1
    model: qwen-vl-max
    apiKey: !!js process.env.VISION_API_KEY
```

API key resolution per call, first match wins: inline `apiKey` → the harness credential seam (`$DSH_HOME/.credentials.yaml` or `.env`, reference name from `apiKeyEnv`, default `VISION_API_KEY`) → the launch environment.

## 4. Verify

```sh
pnpm exec vitest run packages/vision/tool-describe-image/tests   # 47 keyless tests
pnpm exec tsc -b packages/vision/tool-describe-image
```

All configuration fields and their defaults are documented in [packages/vision/tool-describe-image/README.md](packages/vision/tool-describe-image/README.md).

## Config reference

| Key | Default | Meaning |
|---|---|---|
| `baseURL` | — (required) | OpenAI-compatible endpoint root; trailing slashes stripped. |
| `model` | — (required) | Vision model id. |
| `apiKey` | — | Inline key; prefer `!!js process.env.VISION_API_KEY`. |
| `apiKeyEnv` | `VISION_API_KEY` | Credential reference name; empty string disables. |
| `defaultPrompt` | see source | Instruction when a call omits `prompt`. |
| `maxBytes` | `10485760` | Image byte bound (files and downloads). |
| `maxOutputTokens` | `1024` | `max_tokens` sent to the endpoint. |
| `timeoutMs` | `60000` | Per-call request timeout. |
