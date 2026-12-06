import { describe, expect, it } from 'vitest';
import {
	err,
	isErr,
	isOk,
	ok,
	syncError,
	type Result,
	type SyncError,
} from '../../../sync/domain/errors.ts';

describe('SyncError', () => {
	it('carries a machine-readable code + detail, never a bare string', () => {
		const e = syncError('invalid-manifest', 'version must be "1"');
		expect(e.code).toBe('invalid-manifest');
		expect(e.detail).toBe('version must be "1"');
		expect(typeof e).toBe('object');
	});

	it('supports every error kind used by later modules', () => {
		const kinds = [
			'invalid-manifest',
			'invalid-state',
			'missing-metadata',
			'invalid-intent',
			'refused-safety',
			'missing-file',
			'malformed-json',
			'missing-input',
		] as const;
		for (const code of kinds) {
			const e: SyncError = syncError(code, 'x');
			expect(e.code).toBe(code);
			expect(typeof e.detail).toBe('string');
		}
	});

	it('never leaks a stack trace in detail', () => {
		const e = syncError('malformed-json', 'unexpected token');
		expect(e.detail).not.toMatch(/\n\s*at\s/);
	});
});

describe('Result', () => {
	it('ok wraps a value, err wraps an error', () => {
		const good: Result<number> = ok(1);
		const bad: Result<number> = err(syncError('invalid-manifest', 'nope'));
		expect(isOk(good)).toBe(true);
		expect(isErr(bad)).toBe(true);
		expect(isOk(bad)).toBe(false);
		expect(isErr(good)).toBe(false);
	});

	it('does not throw for expected inputs', () => {
		expect(() => err(syncError('missing-file', 'nope'))).not.toThrow();
	});
});
