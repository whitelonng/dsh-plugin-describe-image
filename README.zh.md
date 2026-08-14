# dsh-plugin-describe-image

[English](README.md) | 中文

一个 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) 插件：面向模型的 `describe_image` 工具，为**纯文本模型**（DeepSeek V4 等）提供识图能力。

工具加载一张图片——本地文件路径或 http(s) URL——并请求 **OpenAI 兼容端点**上的视觉语言模型（Qwen-VL、GLM-4V、GPT-4o、本地 Ollama 端点……）描述它。只有返回的**文本**跨入对话，图片本身从不进入会话日志。

- 插件包：[`packages/vision/tool-describe-image/`](packages/vision/tool-describe-image/README.md)（`@deepseek-ai/dsh-tool-describe-image`）
- 工具：`describe_image(image, prompt?)`
- 包文档（配置、安全模型、Model Experience、限制）：[包 README](packages/vision/tool-describe-image/README.md)
- 安装进 harness 检出：[INTEGRATION.md](INTEGRATION.md)

## 快速上手（在 DeepSeek Harness 检出中）

```yaml
# cordis.yml
- id: describe-image
  name: '@deepseek-ai/dsh-tool-describe-image'
  config:
    baseURL: https://dashscope.aliyuncs.com/compatible-mode/v1
    model: qwen-vl-max
    apiKey: !!js process.env.VISION_API_KEY
```

API key 每次调用解析一次，先匹配者胜：内联 `apiKey` → harness 凭据缝（`$DSH_HOME/.credentials.yaml` / `.env`，引用名为 `apiKeyEnv`，默认 `VISION_API_KEY`）→ 启动环境。

## 仓库布局

```
packages/vision/
├── README.md                  # vision 能力家族
└── tool-describe-image/       # 插件包（源码 + 测试 + 文档）
```

本仓库保存插件子树**在 `deepseek-harness` 内的原样**：包依赖保持 `workspace:^`，构建、类型检查与测试都在 harness 检出中完成（见 [INTEGRATION.md](INTEGRATION.md)）。harness 树才是构建环境，而不是本仓库。

## License

[MIT](LICENSE)
