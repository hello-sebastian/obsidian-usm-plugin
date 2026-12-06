/**
 * Unit tests for the duplicate-title domain helper (T023, US7, FR-043,
 * data-model.md E-10).
 *
 * E-10: when the requested title already exists, a trailing number is
 * incremented keeping the existing spacing convention; otherwise ` 2` is
 * appended. The result is unique among all existing titles.
 */
import { describe, it, expect } from 'vitest';
import { computeDuplicateTitle } from '../../src/domain/duplicate';

describe('computeDuplicateTitle', () => {
	it('appends " 2" when nothing exists yet', () => {
		expect(computeDuplicateTitle('Onboarding', [])).toBe('Onboarding 2');
	});

	it('appends " 2" when the original title is absent from the list', () => {
		expect(computeDuplicateTitle('Board', ['Auth', 'Login'])).toBe('Board 2');
	});

	it('increments the trailing number, keeping the space convention', () => {
		expect(computeDuplicateTitle('Board', ['Board'])).toBe('Board 2');
		expect(computeDuplicateTitle('Board 2', ['Board 2'])).toBe('Board 3');
		expect(computeDuplicateTitle('Board 9', ['Board 9'])).toBe('Board 10');
	});

	it('keeps a no-space trailing-number convention (Board2 → Board3)', () => {
		expect(computeDuplicateTitle('Board2', ['Board2'])).toBe('Board3');
		expect(computeDuplicateTitle('Board2 3', ['Board2 3'])).toBe('Board2 4');
	});

	it('increments the trailing digits keeping the separator convention', () => {
		expect(computeDuplicateTitle('Board-2', ['Board-2'])).toBe('Board-3');
	});

	it('appends " 2" when the tail is not numeric', () => {
		expect(computeDuplicateTitle('Onboarding Beta', ['Onboarding Beta'])).toBe(
			'Onboarding Beta 2',
		);
	});

	it('increments until the candidate is unique (Onboarding + "Onboarding 2")', () => {
		expect(
			computeDuplicateTitle('Onboarding', ['Onboarding', 'Onboarding 2']),
		).toBe('Onboarding 3');
		expect(
			computeDuplicateTitle('Board', [
				'Board',
				'Board 2',
				'Board 3',
				'Board 4',
			]),
		).toBe('Board 5');
	});

	it('never mutates the caller array', () => {
		const existing = ['Board', 'Board 2'];
		computeDuplicateTitle('Board', existing);
		expect(existing).toEqual(['Board', 'Board 2']);
	});
});