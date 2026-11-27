/**
 * Unit tests for the children-confirmation dialogs (T010).
 *
 * Covers the FR-038/FR-044 contract: both flows render the spec-order
 * buttons (Delete → with-contents / keep-contents / Cancel; Duplicate →
 * empty / with-contents / Cancel), the promise resolves the clicked value,
 * and the modal is removed from the DOM after a choice.
 */
// @vitest-environment jsdom
import { describe, it, expect, afterEach } from 'vitest';
import type { App } from 'obsidian';
import { confirmDelete, confirmDuplicate } from '../../src/ui/dialogs';

const app = {} as App;

afterEach(() => {
	// The stub Modal mounts into document.body; sweep between tests.
	document.body.innerHTML = '';
});

function buttons(): HTMLButtonElement[] {
	return Array.from(
		document.body.querySelectorAll('.usm-confirm-dialog-button'),
	) as HTMLButtonElement[];
}

function clickButton(index: number): void {
	buttons()[index]!.click();
}

describe('confirmDelete (T010)', () => {
	it('renders title, message and spec-order buttons', async () => {
		const promise = confirmDelete(app, { title: 'Delete epic', message: 'Delete it?' });

		expect(document.body.querySelector('h2')?.textContent).toBe('Delete epic');
		expect(document.body.querySelector('.usm-confirm-dialog-message')?.textContent).toBe('Delete it?');
		expect(buttons().map((b) => b.textContent)).toEqual([
			'Delete with contents',
			'Delete but keep contents',
			'Cancel',
		]);

		clickButton(2); // Cancel — settle the promise
		const value = await promise;
		expect(value).toBe('cancel');
	});

	it('resolves with-contents on the "Delete with contents" button', async () => {
		const promise = confirmDelete(app, { title: 'Delete epic', message: 'Body' });

		clickButton(0);
		expect(await promise).toBe('with-contents');
	});

	it('resolves keep-contents on the "Delete but keep contents" button', async () => {
		const promise = confirmDelete(app, { title: 'Delete epic', message: 'Body' });

		clickButton(1);
		expect(await promise).toBe('keep-contents');
	});

	it('removes the modal from the DOM after a choice', async () => {
		const promise = confirmDelete(app, { title: 'Delete epic', message: 'Body' });

		clickButton(2);
		await promise;
		expect(document.body.querySelector('.usm-confirm-dialog')).toBeNull();
	});
});

describe('confirmDuplicate (T010)', () => {
	it('renders the spec-order buttons', async () => {
		const promise = confirmDuplicate(app, { title: 'Duplicate epic', message: 'Body' });

		expect(document.body.querySelector('h2')?.textContent).toBe('Duplicate epic');
		expect(buttons().map((b) => b.textContent)).toEqual([
			'Duplicate empty',
			'Duplicate with contents',
			'Cancel',
		]);

		clickButton(2);
		expect(await promise).toBe('cancel');
	});

	it('resolves empty on "Duplicate empty"', async () => {
		const promise = confirmDuplicate(app, { title: 'Duplicate epic', message: 'Body' });

		clickButton(0);
		expect(await promise).toBe('empty');
	});

	it('resolves with-contents on "Duplicate with contents"', async () => {
		const promise = confirmDuplicate(app, { title: 'Duplicate epic', message: 'Body' });

		clickButton(1);
		expect(await promise).toBe('with-contents');
	});
});
