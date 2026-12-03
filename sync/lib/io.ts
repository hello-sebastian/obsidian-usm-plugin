/**
 * `lib/io.ts` — the ONLY filesystem boundary in the sync layer.
 *
 * Every read/write is wrapped; expected problems map to `errors.ts` types
 * (`missing-file`, `malformed-json`, ...), never a raw throw. No Figma /
 * network access here. Nothing in `sync/domain/` touches `fs`.
 */
import { mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, resolve, sep } from 'node:path';
import { err, ok, syncError, type Result } from '../domain/errors.ts';

/** Resolve the repo root: explicit root, else cwd (skill always runs from repo root). */
export function resolveRepoRoot(root: string | undefined, cwd: string = process.cwd()): string {
	return root !== undefined ? resolve(root) : resolve(cwd);
}

/** Resolve a repo-relative (or absolute) path against the repo root. */
export function resolveRepoPath(repoRoot: string, p: string): string {
	return isAbsolute(p) ? p : join(repoRoot, p);
}

/** Read a UTF-8 text file; missing/unreadable → `missing-file`. */
export function readTextFile(path: string): Result<string> {
	try {
		return ok(readFileSync(path, 'utf8'));
	} catch {
		return err(syncError('missing-file', `cannot read file: ${path}`));
	}
}

/** Load JSON; missing → `missing-file`, malformed → `malformed-json`. Never a raw throw. */
export function loadJsonFile(path: string): Result<unknown> {
	const text = readTextFile(path);
	if (!text.ok) return err(text.error);
	try {
		return ok(JSON.parse(text.value));
	} catch (e) {
		const msg = e instanceof Error ? e.message : 'invalid JSON';
		return err(syncError('malformed-json', `malformed JSON in ${path}: ${msg}`));
	}
}

/** Save JSON (overwrite semantics), creating parent directories. */
export function saveJsonFile(path: string, data: unknown): Result<void> {
	try {
		mkdirSync(dirname(path), { recursive: true });
		writeFileSync(path, `${JSON.stringify(data, null, 2)}\n`, 'utf8');
		return ok(undefined);
	} catch (e) {
		const msg = e instanceof Error ? e.message : 'write failed';
		return err(syncError('missing-file', `cannot write ${path}: ${msg}`));
	}
}

/**
 * Append-only audit (`sync-audit.json`, E-14/E-21): missing/empty → created
 * fresh, valid, empty-but-appendable; corrupt/truncated → refuse, file
 * untouched; never overwrite or merge history.
 */
export function appendAuditRecord(path: string, record: unknown): Result<void> {
	let runs: unknown[] = [];
	let raw = '';
	try {
		raw = readFileSync(path, 'utf8');
	} catch {
		raw = '';
	}
	if (raw.trim() !== '') {
		let parsed: unknown;
		try {
			parsed = JSON.parse(raw);
		} catch {
			return err(syncError('invalid-state', `audit file corrupt, refusing to append: ${path}`));
		}
		if (
			typeof parsed !== 'object' ||
			parsed === null ||
			!Array.isArray((parsed as { runs?: unknown }).runs)
		) {
			return err(syncError('invalid-state', `audit file malformed, refusing to append: ${path}`));
		}
		runs = [...(parsed as { runs: unknown[] }).runs];
	}
	runs.push(record);
	try {
		mkdirSync(dirname(path), { recursive: true });
		writeFileSync(path, `${JSON.stringify({ version: '1', runs }, null, 2)}\n`, 'utf8');
		return ok(undefined);
	} catch (e) {
		const msg = e instanceof Error ? e.message : 'write failed';
		return err(syncError('missing-file', `cannot append audit ${path}: ${msg}`));
	}
}

/**
 * Read a raw binary file. Missing/unreadable → `missing-file` Err with the real
 * detail — the caller (the catalog's screenshot stage) distinguishes an absent
 * file from an unreadable one, never fabricating a file state.
 */
export function readBinaryFile(path: string): Result<Buffer> {
	try {
		return ok(readFileSync(path));
	} catch (e) {
		const code = (e as { code?: string })?.code;
		const msg = e instanceof Error ? e.message : 'cannot read file';
		if (code === 'ENOENT') {
			return err(syncError('missing-file', `cannot read file: ${path} (${msg})`));
		}
		return err(syncError('unreadable-file', `cannot read file: ${path} (${msg})`));
	}
}

/**
 * Read raw text file byte-exact: null = missing (ENOENT), undefined = unreadable.
 * Used for atomic backup/rollback, where re-serialization (loadJsonFile/saveJsonFile)
 * would change the file's exact bytes.
 */
export function readRawFile(path: string): string | null | undefined {
	try {
		return readFileSync(path, 'utf8');
	} catch (e) {
		return (e as { code?: string })?.code === 'ENOENT' ? null : undefined;
	}
}


/**
 * Atomic write: temp-then-rename in the SAME directory (never a partial
 * page). Never creates the destination directory — the caller does.
 * Temp file is always removed on failure; a pre-existing target is never
 * truncated or overwritten on a failed write/rename.
 */
export function writeAtomic(path: string, content: string): Result<void> {
	const target = path;
	const temp = join(dirname(target), `.${basename(target)}.tmp`);
	try {
		writeFileSync(temp, content, 'utf8');
	} catch (e) {
		const msg = e instanceof Error ? e.message : 'write failed';
		try {
			rmSync(temp, { force: true });
		} catch {
			// best-effort temp cleanup
		}
		return err(syncError('missing-file', `cannot write ${target}: ${msg}`));
	}
	try {
		renameSync(temp, target);
		return ok(undefined);
	} catch (e) {
		const msg = e instanceof Error ? e.message : 'write failed';
		try {
			rmSync(temp, { force: true });
		} catch {
			// best-effort temp cleanup
		}
		return err(syncError('missing-file', `cannot write ${target}: ${msg}`));
	}
}

/** Write exact bytes; parent directories created; failure → structured error. */
export function writeRawFile(path: string, content: string): Result<void> {
	try {
		mkdirSync(dirname(path), { recursive: true });
		writeFileSync(path, content, 'utf8');
		return ok(undefined);
	} catch (e) {
		const msg = e instanceof Error ? e.message : 'write failed';
		return err(syncError('missing-file', `cannot write ${path}: ${msg}`));
	}
}

/** Remove a file; missing → ok. */
export function removeFile(path: string): Result<void> {
	try {
		rmSync(path, { force: true });
		return ok(undefined);
	} catch (e) {
		const msg = e instanceof Error ? e.message : 'remove failed';
		return err(syncError('missing-file', `cannot remove ${path}: ${msg}`));
	}
}

const SKIP_DIRS = new Set(['node_modules', '.git', '.codegraph', 'dist', '.cache', 'test-vault']);

/** List repo-relative files (POSIX separators), skipping VCS/dependency dirs. */
export function listFiles(repoRoot: string): string[] {
	const out: string[] = [];
	const walk = (absDir: string, rel: string): void => {
		let entries;
		try {
			entries = readdirSync(absDir, { withFileTypes: true });
		} catch {
			return;
		}
		for (const entry of entries) {
			const childRel = rel === '' ? entry.name : `${rel}/${entry.name}`;
			if (entry.isDirectory()) {
				if (SKIP_DIRS.has(entry.name)) continue;
				walk(join(absDir, entry.name), childRel);
			} else if (entry.isFile()) {
				out.push(childRel);
			} else {
				// symlinks etc.: include only if they point to a file
				try {
					if (statSync(join(absDir, entry.name)).isFile()) out.push(childRel);
				} catch {
					/* ignore */
				}
			}
		}
	};
	walk(repoRoot, '');
	return out.map((f) => f.split(sep).join('/'));
}
