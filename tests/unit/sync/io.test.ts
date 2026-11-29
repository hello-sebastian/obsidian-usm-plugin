import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
	appendAuditRecord,
	listFiles,
	loadJsonFile,
	readTextFile,
	resolveRepoPath,
	resolveRepoRoot,
	saveJsonFile,
} from '../../../sync/lib/io.ts';
import { isErr, isOk } from '../../../sync/domain/errors.ts';

let dir: string;

beforeEach(() => {
	dir = mkdtempSync(join(tmpdir(), 'sync-io-'));
});

afterEach(() => {
	rmSync(dir, { recursive: true, force: true });
});

describe('loadJsonFile', () => {
	it('loads valid JSON', () => {
		const p = join(dir, 'a.json');
		writeFileSync(p, '{"a":1}');
		const r = loadJsonFile(p);
		expect(isOk(r)).toBe(true);
		if (isOk(r)) expect(r.value).toEqual({ a: 1 });
	});

	it('maps a missing file to missing-file, never a raw throw', () => {
		const r = loadJsonFile(join(dir, 'nope.json'));
		expect(isErr(r)).toBe(true);
		if (isErr(r)) expect(r.error.code).toBe('missing-file');
	});

	it('maps malformed JSON to malformed-json, never a raw throw', () => {
		const p = join(dir, 'bad.json');
		writeFileSync(p, '{not json');
		const r = loadJsonFile(p);
		expect(isErr(r)).toBe(true);
		if (isErr(r)) expect(r.error.code).toBe('malformed-json');
	});
});

describe('readTextFile', () => {
	it('returns text; missing file → missing-file', () => {
		const p = join(dir, 's.css');
		writeFileSync(p, 'a{}');
		expect(isOk(readTextFile(p))).toBe(true);
		const r = readTextFile(join(dir, 'nope.css'));
		expect(isErr(r)).toBe(true);
		if (isErr(r)) expect(r.error.code).toBe('missing-file');
	});
});

describe('saveJsonFile', () => {
	it('overwrites state semantics and creates parent dirs', () => {
		const p = join(dir, 'nested', 's.json');
		const r1 = saveJsonFile(p, { v: 1 });
		expect(isOk(r1)).toBe(true);
		const r2 = saveJsonFile(p, { v: 2 });
		expect(isOk(r2)).toBe(true);
		expect(JSON.parse(readFileSync(p, 'utf8'))).toEqual({ v: 2 });
	});
});

describe('appendAuditRecord', () => {
	it('creates a fresh empty-but-valid audit file when missing (E-14)', () => {
		const p = join(dir, 'sync-audit.json');
		const r = appendAuditRecord(p, { runId: 'r1' });
		expect(isOk(r)).toBe(true);
		const data = JSON.parse(readFileSync(p, 'utf8'));
		expect(data.version).toBe('1');
		expect(data.runs).toEqual([{ runId: 'r1' }]);
	});

	it('appends without overwriting history', () => {
		const p = join(dir, 'sync-audit.json');
		appendAuditRecord(p, { runId: 'r1' });
		appendAuditRecord(p, { runId: 'r2' });
		const data = JSON.parse(readFileSync(p, 'utf8'));
		expect(data.runs).toEqual([{ runId: 'r1' }, { runId: 'r2' }]);
	});

	it('refuses to append when the audit file is corrupt, leaves it untouched (E-21)', () => {
		const p = join(dir, 'sync-audit.json');
		writeFileSync(p, '{"version":"1","runs":[{trunc');
		const before = readFileSync(p, 'utf8');
		const r = appendAuditRecord(p, { runId: 'x' });
		expect(isErr(r)).toBe(true);
		expect(readFileSync(p, 'utf8')).toBe(before);
	});

	it('treats an empty file as fresh, not corrupt', () => {
		const p = join(dir, 'sync-audit.json');
		writeFileSync(p, '');
		const r = appendAuditRecord(p, { runId: 'x' });
		expect(isOk(r)).toBe(true);
		expect(JSON.parse(readFileSync(p, 'utf8')).runs).toEqual([{ runId: 'x' }]);
	});
});

describe('repo-root path resolution', () => {
	it('resolveRepoRoot returns cwd when no explicit root', () => {
		expect(resolveRepoRoot(undefined, dir)).toBe(dir);
	});

	it('resolveRepoPath resolves repo-relative paths', () => {
		expect(resolveRepoPath(dir, 'a/b.json')).toBe(join(dir, 'a/b.json'));
	});

	it('listFiles lists repo-relative files, skipping .git/node_modules', () => {
		writeFileSync(join(dir, 'top.txt'), '');
		const sub = join(dir, 'src');
		const nm = join(dir, 'node_modules', 'x');
		mkdirSync(sub, { recursive: true });
		mkdirSync(nm, { recursive: true });
		writeFileSync(join(sub, 'a.ts'), '');
		writeFileSync(join(nm, 'b.ts'), '');
		const tv = join(dir, 'test-vault', 'notes');
		mkdirSync(tv, { recursive: true });
		writeFileSync(join(tv, 'n.md'), '');
		const files = listFiles(dir);
		expect(files).toContain('top.txt');
		expect(files).toContain('src/a.ts');
		expect(files.some((f) => f.includes('node_modules'))).toBe(false);
		expect(files.some((f) => f.includes('test-vault'))).toBe(false);
	});
});
