/**
 * Inline editor (T007, data-model.md E-08).
 *
 * A debounced inline title editor: while active it replaces the target's
 * content with an `<input>`, suppresses board-level keyboard shortcuts,
 * and smooth-scrolls into view when outside the viewport (FR-032–FR-034,
 * FR-035). States are ephemeral — nothing is persisted, and a cancelled
 * edit restores the target to its pre-edit content.
 *
 * - Enter commits the trimmed value and calls `onCommit` (FR-033); the
 *   module never writes by itself.
 * - Escape cancels: `onCancel` is called and nothing is persisted.
 * - Outside-click commits (FR-035): a document-level capture listener
 *   commits on the outside press; `click` is a separate synthesized
 *   event, so a one-shot capture listener swallows the click completing
 *   that press — the exiting press triggers no board interaction
 *   (click-to-open / double-click rename), mirroring the drag engine's
 *   trailing-click suppression.
 * - Shortcuts while the editor is active are suppressed by stopping the
 *   input's keydown propagation, so Space-panning, Backspace/Delete and
 *   other board-level shortcuts never fire mid-edit (FR-032).
 * - While active, the body carries `usm-inline-editing`: the board CSS
 *   turns every element except the input inert, so no :hover affordance
 *   suggests interactivity the edit suppresses (FR-035) — the same
 *   body-hook mechanism the pan/drag gestures use (FR-070).
 *
 * The trigger-side debounce (distinguishing a single click from a
 * double-click so rename does not fire alongside the card's
 * click-to-open) lives in {@link createDoubleClickGate}; the module owns
 * both halves so callers only wire the callbacks.
 */

/** Kind of object being renamed (E-08). */
export type InlineEditKind = 'story' | 'release' | 'activity' | 'task' | 'epic';

export interface InlineEditOptions {
	/** Element whose content is temporarily replaced by the editor. */
	target: HTMLElement;
	/** Path of the note being renamed (E-08). */
	targetPath: string;
	/** Which object kind is being renamed (E-08). */
	kind: InlineEditKind;
	/** The initial text of the input (the current title). */
	initialValue: string;
	/** Accessible label for the input (from `en.ts`, never hardcoded). */
	label: string;
	/** Called with the trimmed value on commit (Enter or outside-click). */
	onCommit: (value: string) => void;
	/** Called on cancel (Escape) — never with a write. */
	onCancel?: () => void;
}

export interface InlineEditSession {
	/** The input element (present while active). */
	readonly el: HTMLInputElement;
	/** Path of the note being renamed (E-08). */
	readonly targetPath: string;
	/** Which object kind is being renamed (E-08). */
	readonly kind: InlineEditKind;
	/** Current input text. */
	value(): string;
	/** True while the session is active (not yet committed/cancelled). */
	isActive(): boolean;
	/** Commit now (as if Enter were pressed). */
	commit(): void;
	/** Cancel now (as if Escape were pressed). */
	cancel(): void;
	/** Tear down without committing or signalling (e.g. view re-render). */
	destroy(): void;
}

/**
 * Start the inline edit on `target`. The session's listeners are removed
 * on the first terminal event and on {@link InlineEditSession.destroy}.
 */
export function startInlineEdit(options: InlineEditOptions): InlineEditSession {
	const originalNodes = Array.from(options.target.childNodes);
	const input = document.createElement('input');
	input.type = 'text';
	input.className = 'usm-inline-edit';
	input.setAttribute('aria-label', options.label);
	input.value = options.initialValue;

	let active = true;
	const teardown = (): void => {
		options.target.removeEventListener('keydown', onKeydown);
		document.removeEventListener('pointerdown', onPointerDown, true);
		document.body.classList.remove('usm-inline-editing');
		if (input.parentNode !== null) {
			input.parentNode.removeChild(input);
		}
	};
	const restore = (): void => {
		const target = options.target;
		target.empty();
		for (const node of originalNodes) {
			target.appendChild(node);
		}
	};
	const terminal = (): void => {
		active = false;
		teardown();
		restore();
	};

	const onKeydown = (evt: KeyboardEvent): void => {
		// Suppress board-level shortcuts while editing (FR-032): no
		// propagation to the board container or document.
		evt.stopPropagation();
		if (evt.key === 'Enter') {
			evt.preventDefault();
			commit();
		} else if (evt.key === 'Escape') {
			evt.preventDefault();
			cancel();
		}
	};

	const onPointerDown = (evt: PointerEvent): void => {
		if (!active) {
			return;
		}
		// Outside-click commits (FR-035). In the capture phase on the
		// document, so the press never reaches the board's own handlers.
		if (evt.target instanceof Node && !input.contains(evt.target)) {
			evt.stopPropagation();
			evt.preventDefault();
			commit();
			// `click` is a separate synthesized event — cancelling the
			// pointerdown does not prevent it. Swallow the click completing
			// the exiting press so the board cannot react to it (opening the
			// clicked card, renaming it, …). One-shot, mirroring the drag
			// engine's trailing-click suppression.
			const suppressClick = (clickEvt: MouseEvent): void => {
				clickEvt.stopPropagation();
				clickEvt.preventDefault();
				document.removeEventListener('click', suppressClick, true);
			};
			document.addEventListener('click', suppressClick, true);
			setTimeout(() => document.removeEventListener('click', suppressClick, true), 300);
		}
	};

	const commit = (): void => {
		if (!active) {
			return;
		}
		const value = input.value.trim();
		terminal();
		options.onCommit(value);
	};

	const cancel = (): void => {
		if (!active) {
			return;
		}
		terminal();
		options.onCancel?.();
	};

	const destroy = (): void => {
		if (!active) {
			return;
		}
		terminal();
	};

	// Replace the target's content with the input.
	options.target.empty();
	options.target.appendChild(input);
	options.target.addEventListener('keydown', onKeydown);
	document.addEventListener('pointerdown', onPointerDown, true);
	// Body-class hook for the hover-inert CSS (FR-035): removed in
	// teardown(), the single chokepoint every terminal path passes
	// through — no stale suppression on any end path.
	document.body.classList.add('usm-inline-editing');

	// Smooth-scroll the field into view when it starts outside the
	// viewport (FR-034). Not instant: `behavior: 'smooth'`.
	const rect = input.getBoundingClientRect();
	const outOfViewport =
		rect.top < 0 ||
		rect.bottom > window.innerHeight ||
		rect.left < 0 ||
		rect.right > window.innerWidth;
	if (outOfViewport) {
		input.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'nearest' });
	}

	input.focus();

	return {
		el: input,
		targetPath: options.targetPath,
		kind: options.kind,
		value: () => input.value.trim(),
		isActive: () => active,
		commit,
		cancel,
		destroy,
	};
}

/**
 * Debounced double-click gate (FR-030): a click that is part of a
 * double-click must never fire the single-click action (e.g. open the
 * note). Returns a click handler to attach to the object.
 *
 * The single-click action is deferred by `delay` ms; a second click
 * within the window cancels it and fires the double-click action instead.
 */
export interface DoubleClickGate {
	/** The click handler to attach. */
	onClick: (evt: MouseEvent) => void;
	/** Cancel any pending single-click action (e.g. on unmount). */
	destroy: () => void;
}

export function createDoubleClickGate(options: {
	delay?: number;
	onSingle: (evt: MouseEvent) => void;
	onDouble: (evt: MouseEvent) => void;
}): DoubleClickGate {
	const delay = options.delay ?? 250;
	let singleTimer: ReturnType<typeof setTimeout> | null = null;

	const destroy = (): void => {
		if (singleTimer !== null) {
			clearTimeout(singleTimer);
			singleTimer = null;
		}
	};

	const onClick = (evt: MouseEvent): void => {
		if (singleTimer !== null) {
			// Second click within the window — the single-click action is
			// cancelled and the double-click action fires instead.
			clearTimeout(singleTimer);
			singleTimer = null;
			options.onDouble(evt);
			return;
		}
		singleTimer = setTimeout(() => {
			singleTimer = null;
			options.onSingle(evt);
		}, delay);
	};

	return { onClick, destroy };
}
