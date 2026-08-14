# dsh-plugin-describe-image

English | [中文](README.zh.md)

A [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) plugin: the model-facing `describe_image` tool, which gives a **text-only model** (DeepSeek V4 and friends) image understanding.

The tool loads one image — a local file path or an http(s) URL — and asks a vision-language model at an **OpenAI-compatible endpoint** (Qwen-VL, GLM-4V, GPT-4o, a local Ollama endpoint…) to describe it. Only the returned **text** crosses into the conversation; the image itself never enters the session log.

- Plugin package: [`packages/vision/tool-describe-image/`](packages/vision/tool-describe-image/README.md) (`@deepseek-ai/dsh-tool-describe-image`)
- Tool: `describe_image(image, prompt?)`
- Package docs (config, security model, Model Experience, limitations): [package README](packages/vision/tool-describe-image/README.md)
- Installing into a harness checkout: [INTEGRATION.md](INTEGRATION.md)

## Quick start (in a DeepSeek Harness checkout)

```yaml
# cordis.yml
- id: describe-image
  name: '@deepseek-ai/dsh-tool-describe-image'
  config:
    baseURL: https://dashscope.aliyuncs.com/compatible-mode/v1
    model: qwen-vl-max
    apiKey: !!js process.env.VISION_API_KEY
```

The API key resolves per call, first match wins: inline `apiKey` → the harness credential seam (`$DSH_HOME/.credentials.yaml` / `.env`, reference name `apiKeyEnv`, default `VISION_API_KEY`) → the launch environment.

## Repository layout

```
packages/vision/
├── README.md                  # vision capability family
└── tool-describe-image/       # the plugin package (source + tests + docs)
```

This repository holds the plugin subtree **as it lives inside** `deepseek-harness`: package dependencies stay `workspace:^`, and building, type-checking, and testing happen inside a harness checkout (see [INTEGRATION.md](INTEGRATION.md)). The harness tree is the build environment, not this repo.

## License

[MIT](LICENSE)
