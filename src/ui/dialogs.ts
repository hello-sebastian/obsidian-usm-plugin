/**
 * Children-confirmation dialogs (T010).
 *
 * Two promise-based flows over Obsidian's native `Modal`:
 * - `confirmDelete` — Delete with contents / Delete but keep contents / Cancel
 *   (FR-038, research R-06);
 * - `confirmDuplicate` — Duplicate empty / Duplicate with contents / Cancel
 *   (FR-044, research R-06).
 *
 * The module is deliberately dumb: the caller owns the title/message copy
 * (sourced from `en.ts` — code never hardcodes user-facing strings) and the
 * actual mutation. Buttons render in spec order; Escape/dismiss resolves
 * 'cancel'. No other UI concerns (styling, focus trapping) are handled here.
 */
import { App, Modal } from 'obsidian';
import { t } from './en';

/** Delete outcome. */
export type DeleteChoice = 'with-contents' | 'keep-contents' | 'cancel';
/** Duplicate outcome. */
export type DuplicateChoice = 'empty' | 'with-contents' | 'cancel';

export interface ConfirmDialogOptions {
	/** Modal title (e.g. "Delete epic"). */
	title: string;
	/** Body message explaining what each option does. */
	message: string;
}

interface ConfirmButton {
	label: string;
	value: string;
}

class ConfirmModal extends Modal {
	private settled = false;
	private resolvePromise: ((value: string) => void) | null = null;

	constructor(
		app: App,
		private readonly options: ConfirmDialogOptions,
		private readonly buttons: ConfirmButton[],
		onResolve: (value: string) => void,
	) {
		super(app);
		this.resolvePromise = onResolve;
	}

	onOpen(): void {
		this.setTitle(this.options.title);
		const container = this.contentEl;
		container.classList.add('usm-confirm-dialog');

		const message = document.createElement('p');
		message.className = 'usm-confirm-dialog-message';
		message.textContent = this.options.message;
		container.appendChild(message);

		const row = document.createElement('div');
		row.className = 'usm-confirm-dialog-buttons';
		for (const button of this.buttons) {
			const el = document.createElement('button');
			el.type = 'button';
			el.className = 'usm-confirm-dialog-button';
			if (button.value === 'cancel') {
				el.classList.add('usm-confirm-dialog-button--cancel');
			}
			el.textContent = button.label;
			el.addEventListener('click', () => this.submit(button.value));
			row.appendChild(el);
		}
		container.appendChild(row);
	}

	onClose(): void {
		// Dismissal (Escape / backdrop) always cancels.
		this.submit('cancel');
	}

	private submit(value: string): void {
		if (this.settled) {
			return;
		}
		this.settled = true;
		this.resolvePromise?.(value);
		this.close();
	}
}

function runConfirm(
	app: App,
	options: ConfirmDialogOptions,
	buttons: ConfirmButton[],
): Promise<string> {
	const promise = new Promise<string>((resolve) => {
		const modal = new ConfirmModal(app, options, buttons, resolve);
		modal.open();
	});
	return promise;
}

/**
 * Ask how to delete an object that has children (FR-038). Resolves the
 * chosen outcome — Cancel is always available and is the only fallback.
 */
export function confirmDelete(
	app: App,
	options: ConfirmDialogOptions,
): Promise<DeleteChoice> {
	return runConfirm(app, options, [
		{ label: t('dialog.delete.with-contents'), value: 'with-contents' },
		{ label: t('dialog.delete.keep-contents'), value: 'keep-contents' },
		{ label: t('dialog.cancel'), value: 'cancel' },
	]) as Promise<DeleteChoice>;
}

/**
 * Ask how to duplicate an object that has children (FR-044). Resolves the
 * chosen outcome — Cancel is always available and is the only fallback.
 */
export function confirmDuplicate(
	app: App,
	options: ConfirmDialogOptions,
): Promise<DuplicateChoice> {
	return runConfirm(app, options, [
		{ label: t('dialog.duplicate.empty'), value: 'empty' },
		{ label: t('dialog.duplicate.with-contents'), value: 'with-contents' },
		{ label: t('dialog.cancel'), value: 'cancel' },
	]) as Promise<DuplicateChoice>;
}
