/**
 * Model-facing image understanding for text-only models. Each call loads one image — a local file
 * path or an http(s) URL — and asks a vision-language model at an OpenAI-compatible endpoint to
 * describe it; only the returned text crosses into the conversation, so the image never enters the
 * session log. The API key resolves per call (inline config value, then the credential seam, then
 * the launch environment), and the HTTP client refuses redirects so a bearer credential can never
 * be forwarded off the configured endpoint.
 * @module @deepseek-ai/dsh-tool-describe-image
 */
import type { Context } from '@deepseek-ai/cordis';
import z from '@deepseek-ai/schemastery';
import type { CredentialRef } from '@deepseek-ai/dsh-credentials';
import type { GenericCallView } from '@deepseek-ai/dsh-tools';
export declare const name = "describe-image";
export declare const inject: string[];
/** Environment-variable name the API key resolves through when no inline key is configured. */
export declare const DEFAULT_API_KEY_ENV = "VISION_API_KEY";
/** Upper bound on image bytes (local files and downloaded URLs alike). */
export declare const DEFAULT_MAX_BYTES: number;
/** Per-call output-token cap sent to the vision model. */
export declare const DEFAULT_MAX_OUTPUT_TOKENS = 1024;
/** Per-call vision request timeout in milliseconds. */
export declare const DEFAULT_TIMEOUT_MS = 60000;
/** Instruction sent when the model does not pass its own prompt. */
export declare const DEFAULT_PROMPT = "Describe this image concisely and factually: list what is visible, transcribe legible text verbatim, and note layout and notable details.";
/**
 * Deployment configuration for the describe-image tool. The interface keeps every field optional so
 * programmatic construction is re-judged by {@link resolveConfig}; the schema requires `baseURL` and
 * `model` for composition entries.
 */
export interface Config {
    /** Root of the OpenAI-compatible endpoint, e.g. `https://api.openai.com/v1`; trailing slashes are stripped. */
    baseURL?: string;
    /** Vision model id for the configured endpoint. */
    model?: string;
    /** Inline API key; prefer `apiKeyEnv` with the credential seam. Feed from the environment via `!!js process.env.VISION_API_KEY`. */
    apiKey?: string;
    /** Credential reference (environment-variable name) for the API key; defaults to `VISION_API_KEY`. */
    apiKeyEnv?: string;
    /** Instruction used when a call omits its `prompt`; defaults to a concise factual description. */
    defaultPrompt?: string;
    /** Image byte bound; defaults to {@link DEFAULT_MAX_BYTES}. */
    maxBytes?: number;
    /** Output-token cap sent to the vision model; defaults to {@link DEFAULT_MAX_OUTPUT_TOKENS}. */
    maxOutputTokens?: number;
    /** Per-call request timeout; defaults to {@link DEFAULT_TIMEOUT_MS}. */
    timeoutMs?: number;
}
/** Schemastery configuration for the describe-image tool; doubles as the `describe-image` settings-section schema. */
export declare const Config: z<Config>;
/** Settings namespace carrying the endpoint, model, and key reference the Plugins card edits. */
export declare const DESCRIBE_IMAGE_SETTINGS_NAMESPACE: import("@deepseek-ai/dsh-settings").SettingsNamespace;
/** One resolved, validated configuration snapshot; defaults and beyond-schema constraints applied. */
export interface ResolvedConfig {
    baseURL: string;
    model: string;
    apiKey: string | undefined;
    apiKeyEnv: CredentialRef | undefined;
    defaultPrompt: string;
    maxBytes: number;
    maxOutputTokens: number;
    timeoutMs: number;
}
/** Image media types the magic-byte gate accepts. */
export type ImageMimeType = 'image/png' | 'image/jpeg' | 'image/gif' | 'image/webp';
/** One loaded image: its bytes and the sniffed media type. */
export interface LoadedImage {
    bytes: Buffer;
    mimeType: ImageMimeType;
}
/**
 * Resolve raw config into validated connection facts. Programmatic construction may bypass
 * Schemastery normalization, so every default and bound is re-judged here; the composition entry
 * calls this at load so misconfiguration fails loud.
 * @param config - raw plugin config.
 * @returns validated facts.
 */
export declare function resolveConfig(config: Config): ResolvedConfig;
/**
 * Resolve the API key for one call: an explicit inline key wins; otherwise the credential seam (which owns
 * environment and managed-store layers) resolves the reference; without the seam the launch environment is
 * the whole credential plane.
 * @param ctx - registrant context.
 * @param spec - validated configuration.
 * @returns the resolved key.
 */
export declare function resolveApiKey(ctx: Context, spec: ResolvedConfig): Promise<string>;
/**
 * Detect the image media type from magic bytes.
 * @param bytes - the leading bytes of the input.
 * @returns the accepted media type, or `undefined` for unknown or truncated inputs.
 */
export declare function sniffMimeType(bytes: Buffer): ImageMimeType | undefined;
/**
 * Read a response body up to a byte cap, rejecting the whole response beyond it.
 * @param response - the response to drain.
 * @param cap - the byte bound.
 * @returns the accumulated body bytes.
 */
export declare function readBoundedBody(response: Response, cap: number): Promise<Buffer>;
/**
 * Read a response body as text, truncated to a character cap (error excerpts only).
 * @param response - the response to drain.
 * @param cap - the character cap.
 * @returns the decoded text, never longer than `cap` characters.
 */
export declare function readBoundedText(response: Response, cap: number): Promise<string>;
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
export declare function loadImage(ctx: Context, input: string, signal: AbortSignal, maxBytes: number): Promise<LoadedImage>;
/**
 * Validate a model-supplied attachment reference and read its verified bytes.
 * @param ctx - registrant context carrying the optional attachment service.
 * @param raw - the raw JSON the model copied from an `[image attachment …]` note.
 * @param signal - caller cancellation.
 * @returns the verified stored bytes.
 */
export declare function readAttachment(ctx: Context, raw: string, signal: AbortSignal): Promise<Buffer>;
/** The describe_image call's validated arguments. */
export interface DescribeImageArgs {
    image: string;
    prompt?: string;
}
/**
 * Pure call view: a generic read card, with a file location for local paths.
 * @param args - the validated call arguments.
 * @returns the pending-state card for one describe_image call.
 */
export declare function describeImageCallView(args: DescribeImageArgs): GenericCallView;
/**
 * Register the `describe_image` tool on `ctx.tools`. The image never enters the conversation: the
 * tool returns only the vision model's text answer. The `describe-image` settings section layers
 * over the composition entry and is re-resolved per call, so the Plugins card's changes reach the
 * very next invocation; the composition entry is still validated at load and fails loud.
 * @param ctx - registrant context carrying the tool registry.
 * @param config - deployment configuration, validated at load.
 */
export declare function apply(ctx: Context, config: Config): void;
//# sourceMappingURL=index.d.ts.map