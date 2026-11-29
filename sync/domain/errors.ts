/**
 * Typed error / validation results for the sync layer.
 *
 * Expected input problems are returned, never thrown. A `SyncError` always
 * carries a machine-readable `code` + human-readable `detail`, never a bare
 * string, never a leaked stack trace.
 */

/** Canonical error kinds. `string` is allowed for forward-compatible kinds. */
export type SyncErrorKind =
	| 'invalid-manifest'
	| 'invalid-state'
	| 'missing-metadata'
	| 'invalid-intent'
	| 'refused-safety'
	| 'missing-file'
	| 'malformed-json'
	| 'missing-input'
	| 'duplicate-node-id'
	| 'missing-code-path'
	| 'unknown-variant-axis'
	| 'unknown-token-var'
	| 'hardcoded-color'
	| 'internal';

export interface SyncError {
	readonly code: SyncErrorKind | string;
	readonly detail: string;
}

/** Discriminated union result; expected failures are values, not exceptions. */
export type Result<T> =
	| { readonly ok: true; readonly value: T }
	| { readonly ok: false; readonly error: SyncError };

export function syncError(code: SyncError['code'], detail: string): SyncError {
	return { code, detail };
}

export function ok<T>(value: T): Result<T> {
	return { ok: true, value };
}

export function err<T>(error: SyncError): Result<T> {
	return { ok: false, error };
}

export function isOk<T>(result: Result<T>): result is { readonly ok: true; readonly value: T } {
	return result.ok;
}

export function isErr<T>(result: Result<T>): result is { readonly ok: false; readonly error: SyncError } {
	return !result.ok;
}
