/**
 * `sync/domain/tokens.ts` — pure token-contract check over `styles.css` text.
 *
 * - Reject any hardcoded color literal (hex / rgb / rgba / hsl / hsla / oklch /
 *   oklab / lab / lch / hwb / color()) that is not a `var(--…)` reference
 *   (SC-004 / E-16), with file + line + detail.
 * - Validate every `var(--…)` reference against the L2 contract (the 55
 *   `obsidian` CSS vars, figma-agent-manual.md §7.1); unknown component-style
 *   var → `unknown-token-var`.
 * - Exempt structural geometry (`--usm-*`, `--usm-grid-cols`, `--usm-col`,
 *   `--usm-row`, `--usm-header-h`, …), custom props defined in the same
 *   stylesheet, and a small Obsidian-core allowlist (R-6 scope nuance).
 * - L3→L2 alias validation is session-side (Figma metadata), never here.
 */

export type TokenViolationKind = 'hardcoded-color' | 'unknown-token-var';

export interface TokenViolation {
	readonly file: string;
	readonly line: number;
	readonly kind: TokenViolationKind;
	readonly detail: string;
}

/** The 55 L2 `obsidian` tokens as CSS custom-property names. */
export const L2_TOKENS: readonly string[] = [
	// text/ (8)
	'--text-normal', '--text-muted', '--text-faint', '--text-accent', '--text-error', '--text-success', '--text-warning', '--text-on-accent',
	// background/ (4)
	'--background-primary', '--background-primary-alt', '--background-secondary', '--background-secondary-alt',
	// background-modifier/ (10)
	'--background-modifier-border', '--background-modifier-border-hover', '--background-modifier-hover', '--background-modifier-active-hover', '--background-modifier-error', '--background-modifier-success', '--background-modifier-warning', '--background-modifier-box-shadow', '--background-modifier-cover', '--background-modifier-form-field',
	// interactive/ (4)
	'--interactive-accent', '--interactive-accent-hover', '--interactive-hover', '--interactive-normal',
	// accent/ (3)
	'--accent-tint-75', '--accent-tint-100', '--accent-tint-300',
	// font-ui/ (4) + font/ (7)
	'--font-ui-small', '--font-ui-smaller', '--font-ui-medium', '--font-ui-large',
	'--font-small', '--font-smaller', '--font-smallest', '--font-normal', '--font-medium', '--font-semibold', '--font-bold',
	// radius/ (4)
	'--radius-s', '--radius-m', '--radius-l', '--radius-xl',
	// size/ (11)
	'--size-2-1', '--size-2-2', '--size-2-3',
	'--size-4-1', '--size-4-2', '--size-4-3', '--size-4-4', '--size-4-5', '--size-4-6', '--size-4-8', '--size-4-9',
];

const L2_SET = new Set(L2_TOKENS);

/** Obsidian-core vars provided by the app, not in L2 but not "unknown". */
const OBSIDIAN_CORE_EXTRAS = new Set(['--font-monospace', '--link-color']);

const HEX_RE = /#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{4}|[0-9a-fA-F]{3})\b/g;
const COLOR_FN_RE = /\b(?:rgba?|hsla?|hwb|oklch|oklab|lab|lch|color)\s*\(/gi;
const VAR_RE = /var\(\s*(--[a-zA-Z0-9-_]+)/g;
const DECL_RE = /(?:^|[;{}])\s*([-a-zA-Z0-9]+)\s*:\s*([^;{}]*)/g;
const DEF_RE = /(?:^|[;{}\s])(--[a-zA-Z0-9-_]+)\s*:/g;

function stripComments(css: string): string {
	// replace comment chars with spaces, preserving newlines for line numbers
	return css.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '));
}

function lineOf(text: string, index: number): number {
	let line = 1;
	for (let i = 0; i < index && i < text.length; i++) if (text[i] === '\n') line++;
	return line;
}

function isExemptVar(name: string, definedInCss: ReadonlySet<string>): boolean {
	return L2_SET.has(name) || name.startsWith('--usm-') || definedInCss.has(name) || OBSIDIAN_CORE_EXTRAS.has(name);
}

export function checkStylesCss(css: string, opts: { file?: string } = {}): TokenViolation[] {
	const file = opts.file ?? 'styles.css';
	const stripped = stripComments(css);
	const violations: TokenViolation[] = [];

	const definedInCss = new Set<string>();
	for (const m of stripped.matchAll(DEF_RE)) {
		if (m[1]) definedInCss.add(m[1]);
	}

	DECL_RE.lastIndex = 0;
	for (const decl of stripped.matchAll(DECL_RE)) {
		const value = decl[2] ?? '';
		const baseIndex = (decl.index ?? 0) + decl[0].length - value.length;

		// hardcoded color literals inside a declaration value
		for (const m of value.matchAll(HEX_RE)) {
			violations.push({ file, line: lineOf(stripped, baseIndex + (m.index ?? 0)), kind: 'hardcoded-color', detail: `'${m[0]}' is not a token reference` });
		}
		for (const m of value.matchAll(COLOR_FN_RE)) {
			const lit = m[0].trim();
			violations.push({ file, line: lineOf(stripped, baseIndex + (m.index ?? 0)), kind: 'hardcoded-color', detail: `'${lit}…' color literal is not a token reference` });
		}
	}

	// every var(--…) reference validated against L2 + exemptions
	VAR_RE.lastIndex = 0;
	for (const m of stripped.matchAll(VAR_RE)) {
		const name = m[1];
		if (!name) continue;
		if (!isExemptVar(name, definedInCss)) {
			violations.push({ file, line: lineOf(stripped, m.index ?? 0), kind: 'unknown-token-var', detail: `'${name}' is not in the L2 contract` });
		}
	}

	return violations;
}
