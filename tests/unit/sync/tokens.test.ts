import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { checkStylesCss, L2_TOKENS } from '../../../sync/domain/tokens.ts';

const FIXTURES = join(process.cwd(), 'tests/helpers/sync');

describe('L2 contract', () => {
	it('has exactly the 52 obsidian CSS vars (figma-agent-manual.md §7.1) — accent-tint is Figma-only, not CSS', () => {
		expect(L2_TOKENS).toHaveLength(52);
		expect(L2_TOKENS).toContain('--text-normal');
		expect(L2_TOKENS).toContain('--background-primary');
		expect(L2_TOKENS).toContain('--background-modifier-box-shadow');
		expect(L2_TOKENS).toContain('--interactive-accent');
		expect(L2_TOKENS).toContain('--radius-m');
		expect(L2_TOKENS).toContain('--size-4-2');
		expect(L2_TOKENS).toContain('--font-semibold');
		expect(L2_TOKENS).not.toContain('--accent-tint-75');
		expect(L2_TOKENS).not.toContain('--accent-tint-100');
		expect(L2_TOKENS).not.toContain('--accent-tint-300');
	});

	it('rejects Figma-only accent-tint tokens with unknown-token-var (manual §4.4: use color-mix over --interactive-accent)', () => {
		for (const t of ['--accent-tint-75', '--accent-tint-100', '--accent-tint-300']) {
			const v = checkStylesCss(`.x { color: var(${t}); }`, { file: 's.css' });
			expect(v.some((x) => x.kind === 'unknown-token-var' && x.detail.includes(t)), t).toBe(true);
		}
	});
});

describe('checkStylesCss', () => {
	it('rejects any hardcoded hex literal with file+line+detail (SC-004 / E-16)', () => {
		const css = readFileSync(join(FIXTURES, 'styles-hex.css'), 'utf8');
		const v = checkStylesCss(css, { file: 'styles.css' });
		expect(v.some((x) => x.kind === 'hardcoded-color' && x.line > 0 && x.detail.includes('#ff0000'))).toBe(true);
	});

	it('rejects rgb/rgba/hsl/oklch literals, not just hex', () => {
		for (const lit of ['rgb(1,2,3)', 'rgba(0,0,0,0.1)', 'hsl(0,0%,0%)', 'oklch(0.5 0.1 20)', '#abc', '#aabbccdd']) {
			const v = checkStylesCss(`.x { color: ${lit}; }`, { file: 's.css' });
			expect(v.some((x) => x.kind === 'hardcoded-color'), lit).toBe(true);
		}
	});

	it('does not flag color keywords inside var(--…) or comments', () => {
		const css = `/* #ff0000 in comment */ .x { color: var(--text-normal); }`;
		expect(checkStylesCss(css, { file: 's.css' })).toEqual([]);
	});

	it('passing case: var-only + structural geometry', () => {
		const css = readFileSync(join(FIXTURES, 'styles-tokens.css'), 'utf8');
		expect(checkStylesCss(css, { file: 'styles.css' })).toEqual([]);
	});

	it('unknown component-style var → unknown-token-var', () => {
		const v = checkStylesCss('.x { color: var(--nonexistent-var); }', { file: 's.css' });
		expect(v.some((x) => x.kind === 'unknown-token-var' && x.detail.includes('--nonexistent-var'))).toBe(true);
	});

	it('structural geometry vars (--usm-*) exempt (R-6 scope nuance)', () => {
		const css = `.x { grid-column: var(--usm-col); height: var(--usm-header-h); width: var(--usm-col-w); }`;
		expect(checkStylesCss(css, { file: 's.css' })).toEqual([]);
	});

	it('custom properties defined in the same stylesheet resolve', () => {
		const css = `.x { --usm-grid-cols: 4; grid-template-columns: repeat(var(--usm-grid-cols), 1fr); }`;
		expect(checkStylesCss(css, { file: 's.css' })).toEqual([]);
	});

	it('accepts every L2 token', () => {
		const css = L2_TOKENS.map((t) => `.x { --k: var(${t}); }`).join('\n');
		expect(checkStylesCss(css, { file: 's.css' })).toEqual([]);
	});

	it('real repo styles.css is clean (SC-004 baseline: 0 hardcoded colors)', () => {
		const css = readFileSync(join(process.cwd(), 'styles.css'), 'utf8');
		expect(checkStylesCss(css, { file: 'styles.css' })).toEqual([]);
	});
});
