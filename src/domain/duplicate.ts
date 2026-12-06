/**
 * Duplicate-title computation (T023, US7, FR-043, data-model.md E-10).
 *
 * Pure domain function — zero Obsidian imports, unit-testable.
 */

/**
 * Compute a unique title for a duplicate of `originalTitle` (E-10).
 *
 * When the title ends in a number the trailing digits are incremented,
 * keeping the existing spacing/separator convention (`Board 2` → `Board 3`,
 * `Board2` → `Board3`, `Board-2` → `Board-3`); otherwise ` 2` is appended
 * (`Board` → `Board 2`, `Onboarding Beta` → `Onboarding Beta 2`). The
 * candidate is incremented further until it is unique among
 * `existingTitles`. The input array is never mutated.
 */
export function computeDuplicateTitle(
	originalTitle: string,
	existingTitles: readonly string[],
): string {
	const taken = new Set(existingTitles);
	const tail = /((?: ?\d+)|\d+)$/.exec(originalTitle);
	let candidate: string;
	if (tail === null) {
		candidate = `${originalTitle} 2`;
	} else {
		const [, digits = ''] = tail;
		const stem = originalTitle.slice(0, originalTitle.length - digits.length);
		const next = String(
			Number.parseInt(digits.replace(/ /g, ''), 10) + 1,
		);
		candidate = digits.startsWith(' ')
			? `${stem} ${next}`
			: `${stem}${next}`;
	}
	while (taken.has(candidate)) {
		const trailing = /(\d+)$/.exec(candidate);
		if (trailing === null) {
			candidate = `${candidate} 2`;
			continue;
		}
		const [, digits = ''] = trailing;
		const stem = candidate.slice(0, candidate.length - digits.length);
		candidate = `${stem}${Number.parseInt(digits, 10) + 1}`;
	}
	return candidate;
}