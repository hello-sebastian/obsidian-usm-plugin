/**
 * `lib/cli.ts` — shared CLI helpers for `sync/scripts/*.ts`.
 * stdout carries the JSON report; logs go to stderr.
 */

/** Write a JSON report to stdout. */
export function emitJson(obj: unknown): void {
	process.stdout.write(`${JSON.stringify(obj)}\n`);
}

/**
 * Parse `--flag value` pairs from argv. Unknown flags and `--help`/`-h` are
 * handled here (`help: true`); everything else is ignored, preserving each
 * script's lenient behavior.
 */
export function parseCliArgs(argv: string[], stringFlags: readonly string[]): { values: Record<string, string | undefined>; help: boolean } {
	const values: Record<string, string | undefined> = {};
	let help = false;
	for (let i = 0; i < argv.length; i++) {
		const a = argv[i];
		if (a === undefined) continue;
		if (a === '--help' || a === '-h') help = true;
		else if (stringFlags.includes(a)) values[a.slice(2)] = argv[++i];
	}
	return { values, help };
}
