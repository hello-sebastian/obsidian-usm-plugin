/**
 * T012 — comparison engine (US3): R-7 normalization + verdict vocabulary.
 *
 * Pure: no fs, no network, no Figma. code-side input = CodeDeclaration[]
 * (from extractCodeStyles), Figma-side input = FigmaParameterInput[]
 * (from session metadata). Never reads the preview/screenshot output.
 */
import { describe, expect, it } from 'vitest';
import {
	attachComparison,
	compareParameters,
	componentVerdict,
	renderComparisonRegion,
	type CodeDeclaration,
	type FigmaParameterInput,
	type ParameterVerdict,
	type ParameterVerdictKind,
} from '../../../sync/domain/catalog.ts';

function fakeVerdict(name: string, verdict: ParameterVerdictKind, overrides: Partial<ParameterVerdict> = {}): ParameterVerdict {
	return {
		name,
		codeValue: null,
		codeToken: null,
		codeResolvedValue: null,
		codeSource: null,
		figmaValue: null,
		figmaToken: null,
		figmaResolvedValue: null,
		figmaProvenance: null,
		verdict,
		provenanceNote: null,
		...overrides,
	};
}

function fakeEntry(id: string) {
	return {
		id,
		name: id,
		status: 'unknown' as const,
		productStatus: 'unknown' as const,
		variantCoverage: 'none' as const,
		codeLocation: [],
		figmaNodeId: null,
		figmaReference: { source: 'missing-figma-node' as const, nodeId: null, devModeUrl: null },
		warnings: [],
		order: 0,
		preview: null,
		comparison: null,
		unparsed: null,
	};
}

function fakePage() {
	return {
		generatedAt: '2026-01-01T00:00:00.000Z',
		entries: [],
		warnings: [],
		header: {
			what: 'catalog',
			generatedAt: '2026-01-01T00:00:00.000Z',
			generatedFrom: { manifest: 'm', state: 's', metadata: null },
			vocabulary: [],
			notVerified: [],
		},
	};
}

function decl(property: string, value: string, selector = '.usm-card', line = 1): CodeDeclaration {
	return { property, value, selector, line, token: null, resolvedValue: null };
}

function figma(name: string, opts: Partial<FigmaParameterInput> = {}): FigmaParameterInput {
	return { name, value: opts.value ?? null, token: opts.token ?? null, resolvedValue: opts.resolvedValue ?? null, provenance: opts.provenance ?? null, mode: opts.mode ?? null };
}

type Opts = { metadataPassed?: boolean };

function verdictOf(decls: CodeDeclaration[], params: FigmaParameterInput[], opts: Opts = { metadataPassed: true }): ParameterVerdictKind {
	const out = compareParameters(decls, params, opts);
	if (out.length !== 1) throw new Error(`expected 1 row, got ${out.length}: ${out.map((r) => r.name).join(', ')}`);
	return out[0]!.verdict;
}

describe('compareParameters (T012) — verdicts', () => {
	it('raw values match with whitespace/case collapse', () => {
		expect(verdictOf([decl('font-size', '14px')], [figma('font-size', { value: '14px' })])).toBe('match');
		expect(verdictOf([decl('font-weight', 'BOLD')], [figma('font-weight', { value: 'bold' })])).toBe('match');
		expect(verdictOf([decl('font-family', 'Inter,  sans-serif')], [figma('font-family', { value: 'Inter, sans-serif' })])).toBe('match');
	});

	it('hex short↔long only when exactly convertible', () => {
		expect(verdictOf([decl('color', '#abc')], [figma('color', { value: '#aabbcc' })])).toBe('match');
		expect(verdictOf([decl('color', '#aabbcc')], [figma('color', { value: '#aac' })])).toBe('mismatch');
	});

	it('transparent ↔ rgba(0,0,0,0) match; currentColor literal, never equated', () => {
		expect(verdictOf([decl('color', 'transparent')], [figma('color', { value: 'rgba(0,0,0,0)' })])).toBe('match');
		expect(verdictOf([decl('color', 'currentColor')], [figma('color', { value: 'currentColor' })])).toBe('match');
		expect(verdictOf([decl('color', 'currentColor')], [figma('color', { value: '#000' })])).toBe('mismatch');
	});

	it('0 ↔ 0px only; 0% ≠ 0; negative zero and 0.0 never forced equal', () => {
		expect(verdictOf([decl('padding', '0')], [figma('padding', { value: '0px' })])).toBe('match');
		expect(verdictOf([decl('padding', '0%')], [figma('padding', { value: '0' })])).toBe('mismatch');
		expect(verdictOf([decl('opacity', '0.0')], [figma('opacity', { value: '0' })])).toBe('mismatch');
		expect(verdictOf([decl('opacity', '-0')], [figma('opacity', { value: '0' })])).toBe('mismatch');
		expect(verdictOf([decl('opacity', '0.5')], [figma('opacity', { value: '0.5' })])).toBe('match');
	});

	it('NaN/Infinity never match', () => {
		expect(verdictOf([decl('opacity', 'NaN')], [figma('opacity', { value: 'NaN' })])).toBe('mismatch');
		expect(verdictOf([decl('opacity', 'Infinity')], [figma('opacity', { value: 'Infinity' })])).toBe('mismatch');
	});

	it('0 ↔ 0px does not smuggle real numbers into match', () => {
		expect(verdictOf([decl('padding', '1px')], [figma('padding', { value: '1' })])).toBe('mismatch');
		expect(verdictOf([decl('padding', '1px 2px')], [figma('padding', { value: '2px 1px' })])).toBe('mismatch');
	});

	it('font fallback chains are sensitive — never reordered', () => {
		expect(verdictOf([decl('font-family', 'Inter, Arial')], [figma('font-family', { value: 'Arial, Inter' })])).toBe('mismatch');
		expect(verdictOf([decl('font-family', 'Inter, Arial')], [figma('font-family', { value: 'Inter, Arial' })])).toBe('match');
	});

	it('unparseable color → unknown, never match', () => {
		expect(verdictOf([decl('color', '#gggggg')], [figma('color', { value: '#gggggg' })])).toBe('unknown');
		expect(verdictOf([decl('font-size', '14px')], [figma('font-size', { value: '14' })])).toBe('mismatch');
	});

	it('default vs explicitly-set-equal → match + provenance note', () => {
		const out = compareParameters(
			[decl('font-weight', 'normal')],
			[figma('font-weight', { value: 'normal', mode: 'default' })],
			{ metadataPassed: true },
		);
		expect(out[0]?.verdict).toBe('match');
		expect(out[0]?.provenanceNote).toContain('default vs explicitly-set-equal');
	});

	it('inherited/unset keywords shown literally, never equated', () => {
		expect(verdictOf([decl('display', 'auto')], [figma('display', { value: 'auto' })])).toBe('match');
		expect(verdictOf([decl('display', 'auto')], [figma('display', { value: 'none' })])).toBe('mismatch');
		expect(verdictOf([decl('font-weight', 'normal')], [figma('font-weight', { value: '400' })])).toBe('mismatch');
	});

	it('shadows order-insensitive (layers), token ORDER inside a layer sensitive', () => {
		expect(verdictOf([decl('box-shadow', '0 2px 4px black, 0 8px 16px rgba(0,0,0,0.4)')], [figma('box-shadow', { value: '0 8px 16px rgba(0,0,0,0.4), 0 2px 4px black' })])).toBe('match');
		expect(verdictOf([decl('box-shadow', '0 2px 4px black')], [figma('box-shadow', { value: '0 4px 2px black' })])).toBe('mismatch');
	});

	it('token-bound vs raw reported separately', () => {
		// both sides token-bound, same token → match + token provenance
		const same = compareParameters(
			[{ ...decl('color', 'var(--text-normal)'), token: '--text-normal', resolvedValue: '#111' }],
			[figma('color', { value: 'var(--text-normal)', token: '--text-normal', resolvedValue: '#111' })],
			{ metadataPassed: true },
		);
		expect(same[0]?.verdict).toBe('match');
		expect(same[0]?.provenanceNote).toContain('--text-normal');

		// same resolved value, different tokens → mismatch, both tokens named
		const diff = compareParameters(
			[{ ...decl('color', 'var(--text-normal)'), token: '--text-normal', resolvedValue: '#111' }],
			[figma('color', { value: 'var(--surface-foreground)', token: '--surface-foreground', resolvedValue: '#111' })],
			{ metadataPassed: true },
		);
		expect(diff[0]?.verdict).toBe('mismatch');
		expect(diff[0]?.provenanceNote).toContain('--text-normal');
		expect(diff[0]?.provenanceNote).toContain('--surface-foreground');

		// code token-bound vs Figma raw — resolved value compared, note says so
		const mixed = compareParameters(
			[{ ...decl('color', 'var(--text-normal)'), token: '--text-normal', resolvedValue: '#111' }],
			[figma('color', { value: '#111' })],
			{ metadataPassed: true },
		);
		expect(mixed[0]?.verdict).toBe('match');
		expect(mixed[0]?.provenanceNote).toContain('token-bound code-side');
	});

	it('broken/missing token never match', () => {
		// token unresolved (resolvedValue null) — unknown, never match
		expect(verdictOf(
			[{ ...decl('color', 'var(--missing)'), token: '--missing', resolvedValue: null }],
			[figma('color', { value: '#111' })],
		)).toBe('unknown');
		// Figma side token unresolved — unknown, never match
		expect(verdictOf(
			[decl('color', '#111')],
			[figma('color', { value: 'var(--missing)', token: '--missing', resolvedValue: null })],
		)).toBe('unknown');
	});

	it('absence / empty / not-set are distinct — never coerced', () => {
		expect(verdictOf([decl('color', '#111')], [])).toBe('missing-in-figma');
		expect(verdictOf([], [figma('color', { value: '#111' })])).toBe('missing-in-code');
		expect(verdictOf([decl('color', '')], [figma('color', { value: '#111' })])).toBe('unknown');
		expect(verdictOf([decl('color', '')], [figma('color', { value: '' })])).toBe('unknown');
	});

	it('metadata absent → every code param unknown with reason "metadata not passed"', () => {
		const rows = compareParameters(
			[decl('color', '#111'), decl('font-size', '14px')],
			[],
			{ metadataPassed: false },
		);
		expect(rows).toHaveLength(2);
		for (const row of rows) {
			expect(row.verdict).toBe('unknown');
			expect(row.provenanceNote).toBe('metadata not passed');
		}
	});

	it('not-applicable (metadata mode) and not-comparable (figma-only) rows', () => {
		const out = compareParameters(
			[decl('color', '#111')],
			[figma('color', { value: '#111', mode: 'not-applicable' })],
			{ metadataPassed: true },
		);
		expect(out[0]?.verdict).toBe('not-applicable');
		expect(out[0]?.codeValue).toBe('#111');

		const out2 = compareParameters(
			[decl('auto-layout', 'auto-layout')],
			[figma('auto-layout', { value: 'auto-layout', mode: 'figma-only' })],
			{ metadataPassed: true },
		);
		expect(out2[0]?.verdict).toBe('not-comparable');
	});

	it('parameters sorted alphabetically by name', () => {
		const out = compareParameters(
			[decl('z-index', '1'), decl('color', '#111'), decl('font-size', '14px')],
			[],
			{ metadataPassed: false },
		);
		expect(out.map((r) => r.name)).toEqual(['color', 'font-size', 'z-index']);
	});
});

describe('compareParameters (T012) — component verdict', () => {
	it('conjunction: all required match → match', () => {
		const rows = compareParameters(
			[decl('color', '#111'), decl('font-size', '14px')],
			[figma('color', { value: '#111' }), figma('font-size', { value: '14px' })],
			{ metadataPassed: true },
		);
		expect(componentVerdict(rows)).toBe('match');
	});

	it('a mismatch → not match (mismatch)', () => {
		const rows = compareParameters(
			[decl('color', '#111'), decl('font-size', '14px')],
			[figma('color', { value: '#222' }), figma('font-size', { value: '14px' })],
			{ metadataPassed: true },
		);
		expect(componentVerdict(rows)).toBe('mismatch');
	});

	it('unknown when nothing verifiable', () => {
		const rows = compareParameters(
			[decl('color', '#111')],
			[],
			{ metadataPassed: false },
		);
		expect(componentVerdict(rows)).toBe('unknown');
	});

	it('unknown when required rows are only missing-in-*', () => {
		const rows = compareParameters(
			[decl('color', '#111')],
			[],
			{ metadataPassed: true },
		);
		expect(componentVerdict(rows)).toBe('unknown');
	});

	it('not-applicable rows are excluded from the conjunction', () => {
		const rows = compareParameters(
			[decl('color', '#111'), decl('display', 'auto')],
			[figma('color', { value: '#111' }), figma('display', { value: 'auto', mode: 'not-applicable' })],
			{ metadataPassed: true },
		);
		expect(componentVerdict(rows)).toBe('match');
	});
});


describe('attachComparison (T013)', () => {
	it('attaches one comparison per entry by id; unmatched entries keep comparison null', () => {
		const page = {
			...fakePage(),
			entries: [
				{ ...fakeEntry('story'), preview: null, comparison: null },
				{ ...fakeEntry('chips'), preview: null, comparison: null },
			],
		};
		const comparisons = new Map([
			['story', { comparison: [fakeVerdict('color', 'match', { codeValue: '#111', figmaValue: '#111' })], unparsed: [] }],
		]);
		const out = attachComparison(page as never, comparisons as never);
		expect(out.entries[0]?.comparison).toHaveLength(1);
		expect(out.entries[0]?.unparsed).toEqual([]);
		expect(out.entries[1]?.comparison).toBeNull();
		expect(out.entries[1]?.unparsed).toBeNull();
	});

	it('attaches unparsed rules alongside comparison — never drops them', () => {
		const page = {
			...fakePage(),
			entries: [{ ...fakeEntry('story'), preview: null, comparison: null, unparsed: null }],
		};
		const comparisons = new Map([
			['story', { comparison: [fakeVerdict('color', 'match')], unparsed: [{ header: '@media (min-width: 480px)', line: 3 }] }],
		]);
		const out = attachComparison(page as never, comparisons as never);
		expect(out.entries[0]?.comparison).toHaveLength(1);
		expect(out.entries[0]?.unparsed).toEqual([{ header: '@media (min-width: 480px)', line: 3 }]);
	});
});

describe('renderComparisonRegion (T013)', () => {
	it('null → explicit not-wired placeholder', () => {
		const html = renderComparisonRegion(null);
		expect(html).toContain('not wired');
		expect(html).not.toContain('comparison-table');
	});

	it('renders per-entry table — both sides, verdict, provenance note, source', () => {
		const html = renderComparisonRegion([
			fakeVerdict('color', 'match', {
				codeValue: '#111', codeToken: '--text-normal', codeResolvedValue: '#111111',
				codeSource: '.usm-story-card (line 417)',
				figmaValue: '#111111', figmaToken: '--text-normal', figmaResolvedValue: '#111111',
				figmaProvenance: 'figma', provenanceNote: 'token-bound: --text-normal',
			}),
		]);
		expect(html).toContain('comparison-table');
		expect(html).toContain('<th>parameter</th>');
		expect(html).toContain('<th>code</th>');
		expect(html).toContain('<th>figma</th>');
		expect(html).toContain('<th>verdict</th>');
		expect(html).toContain('color');
		expect(html).toContain('#111111');
		expect(html).toContain('--text-normal');
		expect(html).toContain('.usm-story-card (line 417)');
		expect(html).toContain('token-bound: --text-normal');
		expect(html).toContain('data-verdict="match"');
	});

	it('unknown / missing-in-*/not-applicable rows never render as match', () => {
		const html = renderComparisonRegion([
			fakeVerdict('color', 'unknown', { codeValue: '#111', provenanceNote: 'metadata not passed' }),
			fakeVerdict('padding', 'missing-in-figma', { codeValue: '8px' }),
			fakeVerdict('display', 'not-applicable', { codeValue: 'flex', figmaValue: 'flex', figmaProvenance: 'default' }),
		]);
		expect(html).toContain('data-verdict="unknown"');
		expect(html).toContain('data-verdict="missing-in-figma"');
		expect(html).toContain('data-verdict="not-applicable"');
		expect(html).not.toContain('data-verdict="match"');
	});

	it('empty rows → explicit "no parameters to compare" marker, never an empty table', () => {
		const html = renderComparisonRegion([]);
		expect(html).toContain('no parameters to compare');
		expect(html).not.toContain('comparison-table');
	});

	it('unparsed rules render in a clearly marked list, never dropped', () => {
		const html = renderComparisonRegion(
			[fakeVerdict('color', 'match')],
			[{ header: '@media (min-width: 480px)', line: 12 }],
		);
		expect(html).toContain('unparsed rules');
		expect(html).toContain('@media (min-width: 480px)');
		expect(html).toContain('line 12');
	});

	it('unparsed rules render even when there are no parameter rows', () => {
		const html = renderComparisonRegion([], [{ header: '@media (min-width: 480px)', line: 7 }]);
		expect(html).toContain('no parameters to compare');
		expect(html).toContain('unparsed rules');
	});

	it('empty code/figma side shows missing-in-* explicitly, never a blank cell', () => {
		const html = renderComparisonRegion([
			fakeVerdict('color', 'missing-in-code', { figmaValue: '#111', figmaProvenance: 'figma' }),
		]);
		expect(html).toContain('missing-in-code');
	});
});

describe('T013 — engine honesty pins (round 2)', () => {
	it('cascade: last base declaration wins; pseudo-class rule never chosen', () => {
		const verdicts = compareParameters([
			{ property: 'display', value: 'flex', selector: '.a', line: 1, token: null, resolvedValue: null },
			{ property: 'display', value: 'grid', selector: '.a', line: 2, token: null, resolvedValue: null },
			{ property: 'display', value: 'none', selector: '.a:hover', line: 3, token: null, resolvedValue: null },
		], []);
		const v = verdicts.find((x) => x.name === 'display');
		expect(v?.codeValue).toBe('grid');
		expect(v?.codeSource).toContain('.a (line 2)');
	});

	it('same-token, both resolved values null → unknown + note naming both sides', () => {
		const verdicts = compareParameters([
			{ property: 'color', value: 'var(--x)', selector: '.a', line: 1, token: '--x', resolvedValue: null },
		], [{ name: 'color', value: 'var(--x)', token: '--x', resolvedValue: null }]);
		const v = verdicts.find((x) => x.name === 'color');
		expect(v?.verdict).toBe('unknown');
		expect(v?.provenanceNote).toContain('code and figma sides');
	});

	it('same-token mismatch → conflict note listing both resolved values', () => {
		const verdicts = compareParameters([
			{ property: 'color', value: 'var(--text-normal)', selector: '.a', line: 1, token: '--text-normal', resolvedValue: '#111111' },
		], [{ name: 'color', value: 'var(--text-normal)', token: '--text-normal', resolvedValue: '#222222' }]);
		const v = verdicts.find((x) => x.name === 'color');
		expect(v?.verdict).toBe('mismatch');
		expect(v?.provenanceNote).toContain('conflict — code resolves to #111111, Figma resolves to #222222');
	});

	it('mixed token-bound (figma) vs raw (code) mismatch → conflict note attributes the token side', () => {
		const verdicts = compareParameters([
			{ property: 'color', value: '#111111', selector: '.a', line: 1, token: null, resolvedValue: null },
		], [{ name: 'color', value: 'var(--text-normal)', token: '--text-normal', resolvedValue: '#222222', provenance: 'figma' }]);
		const v = verdicts.find((x) => x.name === 'color');
		expect(v?.verdict).toBe('mismatch');
		expect(v?.provenanceNote).toContain('conflict — figma side resolves to #222222, other side declares "#111111"');
	});
});
