//#region lib/types/invariant.js
/** Package-owned invariant companion for `@deepseek-ai/dsh-tool-describe-image`. @module @deepseek-ai/dsh-tool-describe-image/invariant */
const PACKAGE_NAME = "@deepseek-ai/dsh-tool-describe-image";
/** Cordis companion plugin name. */
const name = "describe-image-invariant";
/** Service required before the companion can reserve package ownership. */
const inject = ["invariants"];
/**
* No runtime invariant: the tool writes no durable session events — the image never enters the
* conversation, and the per-call text answer reaches the log only through the ordinary
* tool-result path, which the tools registry already validates.
*/
const install = () => {};
/**
* Register this package's invariant companion.
* @param ctx - Cordis context carrying the invariant service.
* @returns the installed registration's disposer after setup succeeds.
*/
const apply = (ctx) => Promise.resolve(ctx.invariants.register(PACKAGE_NAME, install));
//#endregion
export { apply, inject, name };
