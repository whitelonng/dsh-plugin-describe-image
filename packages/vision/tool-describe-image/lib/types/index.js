/**
 * Model-facing image understanding for text-only models. Each call loads one image — a local file
 * path or an http(s) URL — and asks a vision-language model at an OpenAI-compatible endpoint to
 * describe it; only the returned text crosses into the conversation, so the image never enters the
 * session log. The API key resolves per call (inline config value, then the credential seam, then
 * the launch environment), and the HTTP client refuses redirects so a bearer credential can never
 * be forwarded off the configured endpoint.
 * @module @deepseek-ai/dsh-tool-describe-image
 */
import { readFile, stat } from 'node:fs/promises';
import z from '@deepseek-ai/schemastery';
import { credentialRef } from '@deepseek-ai/dsh-credentials';
import { launchEnvironmentOf } from '@deepseek-ai/dsh-launch-environment';
import { installSettingsSection, settingsNamespace } from '@deepseek-ai/dsh-settings';
import { defineTool } from '@deepseek-ai/dsh-tools';
export const name = 'describe-image';
export const inject = ['tools'];
/** Environment-variable name the API key resolves through when no inline key is configured. */
export const DEFAULT_API_KEY_ENV = 'VISION_API_KEY';
/** Upper bound on image bytes (local files and downloaded URLs alike). */
export const DEFAULT_MAX_BYTES = 10 * 1024 * 1024;
/** Per-call output-token cap sent to the vision model. */
export const DEFAULT_MAX_OUTPUT_TOKENS = 1024;
/** Per-call vision request timeout in milliseconds. */
export const DEFAULT_TIMEOUT_MS = 60_000;
/** Instruction sent when the model does not pass its own prompt. */
export const DEFAULT_PROMPT = 'Describe this image concisely and factually: list what is visible, transcribe legible text verbatim, and note layout and notable details.';
/** Schemastery configuration for the describe-image tool; doubles as the `describe-image` settings-section schema. */
export const Config = z.object({
    baseURL: z.string(),
    model: z.string(),
    apiKey: z.string().role('secret'),
    apiKeyEnv: z.string().role('credential-ref').default(DEFAULT_API_KEY_ENV),
    defaultPrompt: z.string().default(DEFAULT_PROMPT),
    maxBytes: z.number().step(1).min(1).default(DEFAULT_MAX_BYTES),
    maxOutputTokens: z.number().step(1).min(1).default(DEFAULT_MAX_OUTPUT_TOKENS),
    timeoutMs: z.number().min(1).default(DEFAULT_TIMEOUT_MS),
});
/** Settings namespace carrying the endpoint, model, and key reference the Plugins card edits. */
export const DESCRIBE_IMAGE_SETTINGS_NAMESPACE = settingsNamespace('describe-image');
/**
 * Resolve raw config into validated connection facts. Programmatic construction may bypass
 * Schemastery normalization, so every default and bound is re-judged here; the composition entry
 * calls this at load so misconfiguration fails loud.
 * @param config - raw plugin config.
 * @returns validated facts.
 */
export function resolveConfig(config) {
    const baseURL = (config.baseURL ?? '').trim().replace(/\/+$/, '');
    if (!/^https?:\/\//.test(baseURL)) {
        throw new Error('describe-image: baseURL must be an absolute http(s) URL');
    }
    const model = (config.model ?? '').trim();
    if (model.length === 0)
        throw new Error('describe-image: model must be a non-empty model id');
    const apiKey = config.apiKey;
    if (apiKey !== undefined && apiKey.length === 0) {
        throw new Error('describe-image: apiKey must be non-empty when set');
    }
    let apiKeyEnv;
    const rawEnv = config.apiKeyEnv ?? DEFAULT_API_KEY_ENV;
    if (rawEnv.length > 0) {
        try {
            apiKeyEnv = credentialRef(rawEnv);
        }
        catch {
            throw new Error(`describe-image: apiKeyEnv ${JSON.stringify(rawEnv)} is not a valid environment-variable name`);
        }
    }
    const maxBytes = config.maxBytes ?? DEFAULT_MAX_BYTES;
    const maxOutputTokens = config.maxOutputTokens ?? DEFAULT_MAX_OUTPUT_TOKENS;
    const timeoutMs = config.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    for (const [field, value] of [['maxBytes', maxBytes], ['maxOutputTokens', maxOutputTokens], ['timeoutMs', timeoutMs]]) {
        if (!Number.isSafeInteger(value) || value <= 0) {
            throw new Error(`describe-image: ${field} must be a positive safe integer`);
        }
    }
    return { baseURL, model, apiKey, apiKeyEnv, defaultPrompt: config.defaultPrompt ?? DEFAULT_PROMPT, maxBytes, maxOutputTokens, timeoutMs };
}
/**
 * Resolve the API key for one call: an explicit inline key wins; otherwise the credential seam (which owns
 * environment and managed-store layers) resolves the reference; without the seam the launch environment is
 * the whole credential plane.
 * @param ctx - registrant context.
 * @param spec - validated configuration.
 * @returns the resolved key.
 */
export async function resolveApiKey(ctx, spec) {
    if (spec.apiKey !== undefined)
        return spec.apiKey;
    if (spec.apiKeyEnv !== undefined) {
        const credentials = ctx.get('credentials');
        if (credentials !== undefined) {
            const hit = await credentials.resolve(spec.apiKeyEnv);
            if (hit !== undefined)
                return hit.value;
        }
        else {
            const ambient = launchEnvironmentOf(ctx).get(spec.apiKeyEnv);
            if (ambient !== undefined && ambient.value.length > 0)
                return ambient.value;
        }
    }
    throw new Error(`describe-image: no API key; set apiKey, store ${spec.apiKeyEnv ?? DEFAULT_API_KEY_ENV} through the credentials service,`
        + ' or export it in the launching environment');
}
/**
 * Detect the image media type from magic bytes.
 * @param bytes - the leading bytes of the input.
 * @returns the accepted media type, or `undefined` for unknown or truncated inputs.
 */
export function sniffMimeType(bytes) {
    if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47)
        return 'image/png';
    if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff)
        return 'image/jpeg';
    if (bytes.length >= 6 && bytes.subarray(0, 6).toString('ascii') === 'GIF87a')
        return 'image/gif';
    if (bytes.length >= 6 && bytes.subarray(0, 6).toString('ascii') === 'GIF89a')
        return 'image/gif';
    if (bytes.length >= 12 && bytes.subarray(0, 4).toString('ascii') === 'RIFF' && bytes.subarray(8, 12).toString('ascii') === 'WEBP')
        return 'image/webp';
    return undefined;
}
/**
 * Read a response body up to a byte cap, rejecting the whole response beyond it.
 * @param response - the response to drain.
 * @param cap - the byte bound.
 * @returns the accumulated body bytes.
 */
export async function readBoundedBody(response, cap) {
    if (response.body === null)
        return Buffer.alloc(0);
    const reader = response.body.getReader();
    const chunks = [];
    let total = 0;
    try {
        for (;;) {
            const { done, value } = await reader.read();
            if (done)
                break;
            const chunk = Buffer.from(value);
            total += chunk.length;
            if (total > cap)
                throw new Error(`describe-image: response exceeds the ${cap}-byte bound`);
            chunks.push(chunk);
        }
    }
    finally {
        reader.releaseLock();
    }
    return Buffer.concat(chunks);
}
/**
 * Read a response body as text, truncated to a character cap (error excerpts only).
 * @param response - the response to drain.
 * @param cap - the character cap.
 * @returns the decoded text, never longer than `cap` characters.
 */
export async function readBoundedText(response, cap) {
    if (response.body === null)
        return '';
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let text = '';
    try {
        for (;;) {
            const { done, value } = await reader.read();
            if (done)
                break;
            text += decoder.decode(value, { stream: true });
            if (text.length > cap)
                return text.slice(0, cap);
        }
        text += decoder.decode();
    }
    finally {
        reader.releaseLock();
    }
    return text.length > cap ? text.slice(0, cap) : text;
}
/**
 * Load one image from a local absolute path, an http(s) URL, or a durable attachment reference
 * (the JSON an `[image attachment …]` note carries), enforcing the byte bound before any bytes
 * reach the vision model. Non-http(s) URL schemes are rejected.
 * @param ctx - registrant context; supplies the optional attachment service.
 * @param input - the model-supplied image reference.
 * @param signal - caller cancellation.
 * @param maxBytes - image byte bound.
 * @returns the loaded bytes and sniffed media type.
 */
export async function loadImage(ctx, input, signal, maxBytes) {
    const trimmed = input.trim();
    if (trimmed.length === 0)
        throw new Error('describe-image: image must be a non-empty path, URL, or attachment reference');
    if (/^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed) && !/^https?:\/\//i.test(trimmed)) {
        throw new Error('describe-image: only http(s) URLs, local file paths, and attachment references are supported');
    }
    if (trimmed.startsWith('{')) {
        const bytes = await readAttachment(ctx, trimmed, signal);
        if (bytes.length > maxBytes) {
            throw new Error(`describe-image: image is ${bytes.length} bytes, above the ${maxBytes}-byte bound`);
        }
        return toImage(bytes, trimmed.slice(0, 96));
    }
    if (/^https?:\/\//i.test(trimmed)) {
        const response = await fetch(trimmed, { signal, redirect: 'error' });
        if (!response.ok) {
            throw new Error(`describe-image: image fetch returned HTTP ${response.status}`);
        }
        const declared = Number(response.headers.get('content-length'));
        if (Number.isSafeInteger(declared) && declared > maxBytes) {
            throw new Error(`describe-image: image is ${declared} bytes, above the ${maxBytes}-byte bound`);
        }
        const bytes = await readBoundedBody(response, maxBytes);
        return toImage(bytes, trimmed);
    }
    const info = await stat(trimmed, { bigint: false });
    if (!info.isFile())
        throw new Error(`describe-image: image path is not a file: ${trimmed}`);
    if (info.size > maxBytes) {
        throw new Error(`describe-image: image is ${info.size} bytes, above the ${maxBytes}-byte bound`);
    }
    const bytes = await readFile(trimmed, { signal });
    return toImage(bytes, trimmed);
}
/** Media types the attachment reference may declare. */
const ATTACHMENT_MEDIA_TYPES = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp']);
/**
 * Validate a model-supplied attachment reference and read its verified bytes.
 * @param ctx - registrant context carrying the optional attachment service.
 * @param raw - the raw JSON the model copied from an `[image attachment …]` note.
 * @param signal - caller cancellation.
 * @returns the verified stored bytes.
 */
export async function readAttachment(ctx, raw, signal) {
    const attachments = ctx.get('attachments');
    if (attachments === undefined) {
        throw new Error('describe-image: no attachment service is mounted; pass a file path or URL instead');
    }
    let parsed;
    try {
        parsed = JSON.parse(raw);
    }
    catch {
        throw new Error('describe-image: image is not a valid attachment reference; copy the exact JSON from the [image attachment …] note');
    }
    const candidate = parsed;
    const { attachmentId, mediaType, bytes, width, height, name } = candidate;
    if (typeof attachmentId !== 'string' || attachmentId.length === 0
        || typeof mediaType !== 'string' || !ATTACHMENT_MEDIA_TYPES.has(mediaType)
        || !Number.isSafeInteger(bytes) || bytes <= 0
        || !Number.isSafeInteger(width) || width <= 0
        || !Number.isSafeInteger(height) || height <= 0
        || (name !== undefined && typeof name !== 'string')) {
        throw new Error('describe-image: image is not a valid attachment reference; copy the exact JSON from the [image attachment …] note');
    }
    try {
        const stored = await attachments.readImage({
            attachmentId: attachmentId,
            mediaType: mediaType,
            bytes: bytes,
            width: width,
            height: height,
            ...name === undefined ? {} : { name },
        }, signal);
        return Buffer.from(stored.data);
    }
    catch (error) {
        if (error?.code === 'ATTACHMENT_NOT_FOUND') {
            throw new Error(`describe-image: attachment ${JSON.stringify(attachmentId)} is no longer available`);
        }
        throw error;
    }
}
/** Sniff the media type and reject empty or unsupported inputs. */
function toImage(bytes, source) {
    if (bytes.length === 0)
        throw new Error(`describe-image: image is empty: ${source}`);
    const mimeType = sniffMimeType(bytes);
    if (mimeType === undefined) {
        throw new Error(`describe-image: unsupported image type (expected PNG, JPEG, GIF, or WebP): ${source}`);
    }
    return { bytes, mimeType };
}
/** Extract the single text answer from an OpenAI-compatible chat-completions payload. */
function extractContent(payload) {
    const root = payload;
    if (typeof root !== 'object' || root === null || !Array.isArray(root.choices) || root.choices.length === 0) {
        throw new Error('describe-image: vision endpoint returned an unexpected response shape');
    }
    const content = root.choices[0]?.message?.content;
    if (typeof content !== 'string' || content.trim().length === 0) {
        throw new Error('describe-image: vision endpoint returned no text content');
    }
    return content;
}
/** Call the configured vision endpoint and return its text answer. */
async function callVision(spec, apiKey, prompt, image, signal) {
    const dataUrl = `data:${image.mimeType};base64,${image.bytes.toString('base64')}`;
    const body = JSON.stringify({
        model: spec.model,
        max_tokens: spec.maxOutputTokens,
        messages: [{
                role: 'user',
                content: [
                    { type: 'text', text: prompt },
                    { type: 'image_url', image_url: { url: dataUrl } },
                ],
            }],
    });
    const response = await fetch(`${spec.baseURL}/chat/completions`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${apiKey}` },
        body,
        redirect: 'error',
        signal: AbortSignal.any([signal, AbortSignal.timeout(spec.timeoutMs)]),
    });
    if (!response.ok) {
        const excerpt = await readBoundedText(response, 200);
        throw new Error(`describe-image: vision endpoint returned HTTP ${response.status}: ${excerpt}`);
    }
    const payloadBytes = await readBoundedBody(response, spec.maxOutputTokens * 8 + 64 * 1024);
    let payload;
    try {
        payload = JSON.parse(payloadBytes.toString('utf8'));
    }
    catch {
        throw new Error('describe-image: vision endpoint returned invalid JSON');
    }
    return extractContent(payload);
}
const DESCRIPTION_HEAD = 'Inspect one image — a local absolute path or an http(s) URL — and return a text description, '
    + 'transcription, or the answer to a specific question about it. Use when the user references an '
    + 'image file or URL, or when a task needs OCR, chart or diagram reading, screenshot analysis, or '
    + 'photo understanding. ';
/**
 * Pure call view: a generic read card, with a file location for local paths.
 * @param args - the validated call arguments.
 * @returns the pending-state card for one describe_image call.
 */
export function describeImageCallView(args) {
    return {
        card: 'generic',
        title: 'Describe image',
        kind: 'read',
        rawInput: args,
        .../^https?:\/\//i.test(args.image) ? {} : { locations: [{ path: args.image }] },
    };
}
/**
 * Register the `describe_image` tool on `ctx.tools`. The image never enters the conversation: the
 * tool returns only the vision model's text answer. The `describe-image` settings section layers
 * over the composition entry and is re-resolved per call, so the Plugins card's changes reach the
 * very next invocation; the composition entry is still validated at load and fails loud.
 * @param ctx - registrant context carrying the tool registry.
 * @param config - deployment configuration, validated at load.
 */
export function apply(ctx, config) {
    resolveConfig(config);
    let current = () => config;
    installSettingsSection(ctx, DESCRIBE_IMAGE_SETTINGS_NAMESPACE, Config, config, {
        setSource: (source) => {
            current = source;
        },
        onChange: () => { },
        validate: (value) => {
            resolveConfig(value);
        },
    });
    const spec = () => resolveConfig(current());
    ctx.tools.register(defineTool({
        name: 'describe_image',
        description: DESCRIPTION_HEAD
            + 'The image may be a local path, an http(s) URL, or the JSON of an `[image attachment …]` note '
            + 'from the conversation (copy it verbatim). The image must be one of PNG, JPEG, GIF, or WebP. '
            + 'The image itself is not shown to you — only the returned text is.',
        parameters: {
            image: {
                type: 'string',
                required: true,
                description: 'Absolute path to a local image file, an http(s) URL of the image, or the exact JSON from an [image attachment …] note.',
            },
            prompt: {
                type: 'string',
                description: 'Optional specific question or instruction about the image; defaults to a concise factual description.',
            },
        },
        output: {
            schema: {
                type: 'object',
                additionalProperties: false,
                properties: {
                    text: { type: 'string', required: true },
                    model: { type: 'string', required: true },
                    image: { type: 'string', required: true },
                    mimeType: { type: 'string', required: true, enum: ['image/png', 'image/jpeg', 'image/gif', 'image/webp'] },
                    bytes: { type: 'integer', required: true },
                },
            },
            render: (_args, value) => [{ type: 'text', text: value.text }],
        },
        async execute(args, exec) {
            const active = spec();
            const apiKey = await resolveApiKey(ctx, active);
            const image = await loadImage(ctx, args.image, exec.signal, active.maxBytes);
            const text = await callVision(active, apiKey, args.prompt ?? active.defaultPrompt, image, exec.signal);
            return { text, model: active.model, image: args.image, mimeType: image.mimeType, bytes: image.bytes.length };
        },
        presentCall: describeImageCallView,
    }));
}
//# sourceMappingURL=index.js.map