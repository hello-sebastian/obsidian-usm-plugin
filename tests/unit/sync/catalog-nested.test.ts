/**
 * Unit tests for the nested-elements inventory + per-variant parameter panels
 * (fix A/B) — honest rendering, never fabricated values.
 */
import { describe, expect, it } from 'vitest';
import {
	renderNestedElements,
	renderVariantSwitcher,
	type CatalogMetadataComponent,
} from '../../../sync/domain/catalog.ts';

function meta(overrides: Partial<CatalogMetadataComponent> = {}): CatalogMetadataComponent {
	return {
		nodeId: '7:16',
		name: 'Story',
		kind: 'COMPONENT',
		...overrides,
	};
}

describe('nested elements inventory', () => {
	it('null metadata → honest "no session-side metadata" marker, never fabricated', () => {
		const html = renderNestedElements(null);
		expect(html).toContain('no session-side metadata');
		expect(html).not.toContain('nested-elements"');
	});

	it('empty nestedElements → honest "none captured" marker', () => {
		const html = renderNestedElements(meta({ nestedElements: [] }));
		expect(html).toContain('none captured');
	});

	it('renders name/kind/depth/props for captured elements, padding as CSS shorthand', () => {
		const html = renderNestedElements(meta({
			defaultVariant: 'Default',
			nestedElements: [
				{ name: 'Label', kind: 'TEXT', nodeId: '7:20', depth: 1, width: 41, height: 16, padding: [7, 12, 7, 12], fontFamily: 'Inter', fontStyle: 'Regular', fontSize: 13 },
			],
		}));
		expect(html).toContain('Label');
		expect(html).toContain('TEXT');
		expect(html).toContain('depth 1');
		expect(html).toContain('41×16');
		expect(html).toContain('padding 7px 12px');
		expect(html).toContain('Inter Regular 13px');
		expect(html).toContain('default variant: Default');
	});

	it('nested instances record the stop note and never descend — honest marker, no props invented', () => {
		const html = renderNestedElements(meta({
			nestedElements: [
				{ name: 'Chips', kind: 'INSTANCE', nodeId: '7:15', depth: 1, note: 'nested component instance — exploration stopped' },
			],
		}));
		expect(html).toContain('Chips');
		expect(html).toContain('INSTANCE');
		expect(html).toContain('nested component instance — exploration stopped');
		expect(html).toContain('nested-stop');
		expect(html).not.toContain('×');
	});

	it('escapes HTML in names/kinds/notes', () => {
		const html = renderNestedElements(meta({
			nestedElements: [
				{ name: '<script>', kind: 'INSTANCE', depth: 1, note: '<b>stopped</b>' },
			],
		}));
		expect(html).not.toContain('<script>');
		expect(html).toContain('&lt;script&gt;');
	});
});

describe('per-variant parameter panels', () => {
	it('null metadata → empty output (never fabricated panels)', () => {
		expect(renderVariantSwitcher(null, 'story')).toBe('');
	});

	it('single components → empty output (no variants recorded)', () => {
		expect(renderVariantSwitcher(meta(), 'story')).toBe('');
	});

	it('single components with a capture note → note only', () => {
		const html = renderVariantSwitcher(meta({ note: 'icon set has duplicate pair 25:2036/25:2040' }), 'icon-frame');
		expect(html).toContain('capture note');
		expect(html).toContain('duplicate pair');
		expect(html).not.toContain('variant-panel');
	});

	it('component set → one open panel per variant, default open, per-variant params rendered', () => {
		const html = renderVariantSwitcher(meta({
			nodeId: '204:462',
			defaultVariant: 'State=Default, Variant=Ghost',
			note: 'Button is dialogs-based',
			variants: [
				{ name: 'State=Default, Variant=Ghost', nodeId: '204:432', default: true, parameters: [{ name: 'width', value: '90px' }, { name: 'height', value: '30px' }] },
				{ name: 'State=Hover, Variant=Ghost', nodeId: '204:447', default: false, parameters: [{ name: 'width', value: '90px' }, { name: 'background-color', value: 'rgba(0,0,0,0.067)' }] },
			],
		}), 'button');
		expect(html).toContain('variant-switcher');
		expect(html).toContain('data-component-id="button"');
		expect(html.match(/<details/g)?.length).toBe(2);
		expect(html).toContain('State=Default, Variant=Ghost');
		expect(html).toContain('State=Hover, Variant=Ghost');
		expect(html).toContain('<details class="variant-panel" data-variant-index="0" open>');
		expect(html).toContain('<details class="variant-panel" data-variant-index="1">');
		expect(html).toContain('rgba(0,0,0,0.067)');
		expect(html).toContain('default</span>');
		expect(html).toContain('capture note');
		expect(html).toContain('dialogs-based');
	});

	it('default index falls back to the first variant when none is flagged default', () => {
		const html = renderVariantSwitcher(meta({
			variants: [
				{ name: 'A', nodeId: '1:2', parameters: [{ name: 'width', value: '10px' }] },
				{ name: 'B', nodeId: '1:3', parameters: [{ name: 'width', value: '20px' }] },
			],
		}), 'x');
		expect(html).toContain('data-variant-index="0" open');
	});

	it('escapes HTML in variant names and notes', () => {
		const html = renderVariantSwitcher(meta({
			variants: [
				{ name: '<img src=x>', default: true, parameters: [{ name: 'width', value: '10px' }] },
			],
		}), 'x');
		expect(html).not.toContain('<img src=x>');
		expect(html).toContain('&lt;img src=x&gt;');
	});
});
