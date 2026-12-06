import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
	appendAuditRecord,
	listFiles,
	loadJsonFile,
	readBinaryFile,
	readTextFile,
	resolveRepoPath,
	resolveRepoRoot,
	saveJsonFile,
	writeAtomic,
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

describe('writeAtomic', () => {
	it('writes content via temp-then-rename', () => {
		const p = join(dir, 'page.html');
		const r = writeAtomic(p, '<html>ok</html>\n');
		expect(isOk(r)).toBe(true);
		expect(readFileSync(p, 'utf8')).toBe('<html>ok</html>\n');
		// no temp file left behind
		expect(readDirNames().some((n) => n.endsWith('.tmp'))).toBe(false);
	});

	it('overwrites a pre-existing target on success', () => {
		const p = join(dir, 'page.html');
		writeFileSync(p, 'old');
		const r = writeAtomic(p, 'new');
		expect(isOk(r)).toBe(true);
		expect(readFileSync(p, 'utf8')).toBe('new');
	});

	it('rename failure: pre-existing target untouched + temp removed', () => {
		// make rename fail by creating the target as a directory
		const blocker = join(dir, 'target-as-dir');
		mkdirSync(blocker);
		const r = writeAtomic(blocker, 'x');
		expect(isErr(r)).toBe(true);
		if (isErr(r)) expect(r.error.code).toBe('missing-file');
		// target directory untouched, no temp file remains in the directory
		expect(existsSync(blocker)).toBe(true);
		expect(readDirNames().some((n) => n.endsWith('.tmp'))).toBe(false);
	});

	it('write failure (unwritable parent): error, temp removed, no raw throw', () => {
		const p = join(dir, 'missing-parent', 'page.html');
		const r = writeAtomic(p, 'x');
		expect(isErr(r)).toBe(true);
		if (isErr(r)) expect(r.error.code).toBe('missing-file');
		// no temp file left behind anywhere
		expect(readDirNames().every((n) => !n.endsWith('.tmp'))).toBe(true);
	});

	it('does not create the absent destination directory (caller creates it)', () => {
		const sub = join(dir, 'does-not-exist');
		const r = writeAtomic(join(sub, 'p.html'), 'x');
		expect(isErr(r)).toBe(true);
		// directory was not created by the helper
		expect(existsSync(sub)).toBe(false);
	});
});

function readDirNames(): string[] {
	const files: string[] = [];
	const walk = (p: string) => {
		for (const entry of readdirSync(p, { withFileTypes: true })) {
			const abs = join(p, entry.name);
			if (entry.isDirectory()) walk(abs);
			else files.push(entry.name);
		}
	};
	walk(dir);
	return files;
}

describe('readBinaryFile', () => {
	it('reads bytes; missing file → missing-file', () => {
		const p = join(dir, 'img.png');
		writeFileSync(p, Buffer.from([0x89, 0x50, 0x4e, 0x47]));
		const r = readBinaryFile(p);
		expect(isOk(r)).toBe(true);
		if (isOk(r)) expect(r.value.length).toBe(4);
		const r2 = readBinaryFile(join(dir, 'nope.png'));
		expect(isErr(r2)).toBe(true);
		if (isErr(r2)) expect(r2.error.code).toBe('missing-file');
	});

	it.skipIf(process.platform === 'win32')('unreadable file → unreadable-file (never a missing-file mislabel)', async () => {
		const { chmodSync } = await import('node:fs');
		const p = join(dir, 'locked.png');
		writeFileSync(p, Buffer.from([0x89, 0x50, 0x4e, 0x47]));
		chmodSync(p, 0o000);
		try {
			const r = readBinaryFile(p);
			// Some environments ignore chmod (root/CI) — verify the honest branch instead of asserting a failure that never happens.
			if (isOk(r)) return;
			expect(isErr(r)).toBe(true);
			if (isErr(r)) expect(r.error.code).toBe('unreadable-file');
		} finally {
			chmodSync(p, 0o644);
		}
	});
});
