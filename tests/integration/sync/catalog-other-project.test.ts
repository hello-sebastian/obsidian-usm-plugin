/**
 * T002 (F1) — the catalog mechanism is not coupled to USM.
 *
 * Structural: the runner (`sync/scripts/catalog-runner.ts`) must not import
 * project code (`src/`) — only the adapter registry, which owns the
 * per-project knowledge. The second project swaps `fixture-adapters.ts`
 * (and the recorded fixtures) and reuses every other piece unchanged.
 *
 * Behavioral: the runner drives an arbitrary fixture kind through the real
 * render path (jsdom → adapter → extract → sanitize → PreviewResult) via an
 * injected adapter registry — proving the mechanism takes no USM knowledge.
 */
import { readFileSync } from 'node:fs';
import { describe, it, expect } from 'vitest';

import { renderPreview, type RunnerTarget } from '../../../sync/scripts/catalog-runner.ts';
import type { FixtureAdapter } from '../../../sync/scripts/fixture-adapters.ts';

const RUNNER = readFileSync(new URL('../../../sync/scripts/catalog-runner.ts', import.meta.url), 'utf8');
const ADAPTERS = readFileSync(new URL('../../../sync/scripts/fixture-adapters.ts', import.meta.url), 'utf8');

describe('T002 — mechanism decoupled from the source project (RC6)', () => {
	it('the runner imports no project code (src/) — only the adapter registry', () => {
		expect(RUNNER).not.toMatch(/from ['"].*src\//);
		expect(RUNNER).not.toMatch(/createStoryCard|BoardRenderer/);
	});

	it('the adapter registry owns every project import', () => {
		expect(ADAPTERS).toContain('src/ui/story-card');
		expect(ADAPTERS).toContain('src/ui/board-renderer');
	});

	it('drives an arbitrary fixture kind through the real render path', () => {
		const adapters: Record<string, FixtureAdapter> = {
			'fake-widget': {
				render(container, fixture) {
					const el = container.ownerDocument.createElement('div');
					el.className = 'fake-widget';
					el.setAttribute('data-adapter-kind', 'fake-widget');
					el.setAttribute('data-fixture', String(fixture.value));
					const inner = container.ownerDocument.createElement('span');
					inner.className = 'fake-widget-inner';
					inner.textContent = String(fixture.value);
					el.appendChild(inner);
					container.appendChild(el);
				},
			},
		};
		const target: RunnerTarget = {
			module: 'src/ui/widget.ts',
			export: 'createWidget',
			fixture: { kind: 'fake-widget', value: 'Synthetic Fixture' },
			extractor: '.fake-widget',
			variantSelectors: {},
			fallbackReason: 'widget failed',
		};
		const result = renderPreview(target, { adapters });
		expect(result.state).toBe('rendered');
		expect(result.markup).toContain('fake-widget');
		expect(result.markup).toContain('data-adapter-kind="fake-widget"');
		expect(result.markup).toContain('data-fixture="Synthetic Fixture"');
		expect(result.markup).toContain('fake-widget-inner');
		expect(result.nondeterministic).toBe(false);
	});

	it('an unregistered fixture kind is contained as preview-error, never a crash', () => {
		const target: RunnerTarget = {
			module: 'src/ui/widget.ts',
			export: 'createWidget',
			fixture: { kind: 'nonexistent-kind' },
			extractor: '.fake-widget',
			variantSelectors: {},
			fallbackReason: 'widget failed',
		};
		const result = renderPreview(target, { adapters: {} });
		expect(result.state).toBe('preview-error');
		expect(result.reason).toContain('unsupported fixture kind');
	});

	it('sanitizes the synthetic markup (scripts/handlers never survive)', () => {
		const adapters: Record<string, FixtureAdapter> = {
			'fake-evil': {
				render(container) {
					container.innerHTML =
						'<div class="fake-evil"><script>alert(1)</script>' +
						'<span onclick="alert(2)"><a href="javascript:alert(3)">link</a></span></div>';
				},
			},
		};
		const target: RunnerTarget = {
			module: 'src/ui/widget.ts',
			export: 'createWidget',
			fixture: { kind: 'fake-evil' },
			extractor: '.fake-evil',
			variantSelectors: {},
			fallbackReason: 'widget failed',
		};
		const result = renderPreview(target, { adapters });
		expect(result.state).toBe('rendered');
		expect(result.markup).not.toMatch(/<script/i);
		expect(result.markup).not.toMatch(/onclick/i);
		expect(result.markup).not.toMatch(/javascript:/i);
	});
});
