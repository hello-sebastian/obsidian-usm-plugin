/**
 * Unit tests for the inline editor (T007, E-08).
 *
 * Covers the inline editor lifecycle:
 * - Enter commits the trimmed value (FR-033); the target content is restored.
 * - Escape cancels — nothing is persisted, the target is restored (FR-033).
 * - Outside-click commits (FR-035) and consumes the press: neither the
 *   pointerdown nor the click completing it reaches the board.
 * - Board-level shortcuts are suppressed while active (FR-032).
 * - Smooth-scroll into view when the field starts outside the viewport
 *   (FR-034).
 * - The body class `usm-inline-editing` marks the session so the board
 *   reads inert while editing (FR-035: hover affordances off).
 * - The double-click gate defers the single-click action and cancels it
 *   when a second click lands (FR-030).
 */
// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import {
	startInlineEdit,
	createDoubleClickGate,
} from '../../src/ui/inline-edit';
import { patchHTMLElement } from '../helpers/dom-patch';

patchHTMLElement();

afterEach(() => {
	vi.restoreAllMocks();
	vi.useRealTimers();
	// The session lifecycle adds a body class; reset it so a mid-test
	// failure cannot leak it into other tests (panning.test.ts pattern).
	document.body.classList.remove('usm-inline-editing');
});

/** Build a target with a recognizable child node (its pre-edit content). */
function makeTarget(): HTMLElement {
	const target = document.createElement('div');
	const child = document.createElement('span');
	child.textContent = 'Original title';
	target.appendChild(child);
	document.body.appendChild(target);
	return target;
}

function keydown(target: HTMLElement, key: string): KeyboardEvent {
	const evt = new KeyboardEvent('keydown', {
		key,
		bubbles: true,
		cancelable: true,
	});
	target.dispatchEvent(evt);
	return evt;
}

describe('startInlineEdit (T007)', () => {
	it('commits the trimmed value on Enter and restores the original content', () => {
		const target = makeTarget();
		const onCommit = vi.fn();
		const session = startInlineEdit({
			target,
			targetPath: 'Story.md',
			kind: 'story',
			initialValue: 'Old title',
			label: 'Rename story',
			onCommit,
		});

		expect(session.isActive()).toBe(true);
		expect(session.el.parentElement).toBe(target);
		expect(target.contains(session.el)).toBe(true);

		session.el.value = '  New title  ';
		const enter = keydown(session.el, 'Enter');

		expect(onCommit).toHaveBeenCalledTimes(1);
		expect(onCommit).toHaveBeenCalledWith('New title');
		// The session consumes the key (FR-032): no board-level reaction
		// to Enter inside the field.
		expect(enter.defaultPrevented).toBe(true);
		expect(session.isActive()).toBe(false);
		// The target is restored to its original content.
		expect(target.contains(session.el)).toBe(false);
		expect(target.textContent).toBe('Original title');
		document.body.removeChild(target);
	});

	it('cancels on Escape without committing and restores the original content', () => {
		const target = makeTarget();
		const onCommit = vi.fn();
		const onCancel = vi.fn();
		const session = startInlineEdit({
			target,
			targetPath: 'Story.md',
			kind: 'story',
			initialValue: 'Old title',
			label: 'Rename story',
			onCommit,
			onCancel,
		});

		session.el.value = 'Discarded';
		keydown(session.el, 'Escape');

		expect(onCommit).not.toHaveBeenCalled();
		expect(onCancel).toHaveBeenCalledTimes(1);
		expect(session.isActive()).toBe(false);
		expect(target.textContent).toBe('Original title');
		document.body.removeChild(target);
	});

	it('commits on outside-click (FR-035) and consumes the press so the board never reacts', () => {
		const target = makeTarget();
		const boardPointerDown = vi.fn();
		const boardClick = vi.fn();
		document.body.addEventListener('pointerdown', boardPointerDown);
		document.body.addEventListener('click', boardClick);

		const onCommit = vi.fn();
		const session = startInlineEdit({
			target,
			targetPath: 'Story.md',
			kind: 'story',
			initialValue: 'Old title',
			label: 'Rename story',
			onCommit,
		});
		session.el.value = 'Outside title';

		const outside = document.createElement('button');
		document.body.appendChild(outside);
		outside.dispatchEvent(new Event('pointerdown', { bubbles: true, cancelable: true }));
		// The click completing the press is a separate synthesized event —
		// it must be consumed too, or the board reacts to the exiting press.
		const clickEvt = new MouseEvent('click', { bubbles: true, cancelable: true });
		outside.dispatchEvent(clickEvt);

		expect(onCommit).toHaveBeenCalledTimes(1);
		expect(onCommit).toHaveBeenCalledWith('Outside title');
		expect(boardPointerDown).not.toHaveBeenCalled();
		expect(boardClick).not.toHaveBeenCalled();
		expect(clickEvt.defaultPrevented).toBe(true);

		document.body.removeChild(outside);
		document.body.removeChild(target);
		document.body.removeEventListener('pointerdown', boardPointerDown);
		document.body.removeEventListener('click', boardClick);
	});

	it('does not suppress clicks inside the input (caret placement stays usable)', () => {
		const target = makeTarget();
		const boardClick = vi.fn();
		document.body.addEventListener('click', boardClick);

		const session = startInlineEdit({
			target,
			targetPath: 'Story.md',
			kind: 'story',
			initialValue: 'Old title',
			label: 'Rename story',
			onCommit: vi.fn(),
		});

		const clickEvt = new MouseEvent('click', { bubbles: true, cancelable: true });
		session.el.dispatchEvent(clickEvt);

		// Inside presses are normal editing gestures: they pass through
		// (the card-level `.usm-inline-edit` guard filters them) and the
		// session stays active.
		expect(session.isActive()).toBe(true);
		expect(boardClick).toHaveBeenCalledTimes(1);
		expect(clickEvt.defaultPrevented).toBe(false);

		document.body.removeEventListener('click', boardClick);
		session.destroy();
		document.body.removeChild(target);
	});

	it('suppresses board-level shortcuts while the editor is active (FR-032)', () => {
		const target = makeTarget();
		const boardListener = vi.fn();
		document.body.addEventListener('keydown', boardListener);

		const session = startInlineEdit({
			target,
			targetPath: 'Story.md',
			kind: 'story',
			initialValue: 'Old title',
			label: 'Rename story',
			onCommit: vi.fn(),
		});

		// Space (panning) and Delete (deletion) must never reach the board.
		keydown(session.el, ' ');
		keydown(session.el, 'Delete');
		keydown(session.el, 'Backspace');

		expect(boardListener).not.toHaveBeenCalled();

		document.body.removeEventListener('keydown', boardListener);
		session.destroy();
		document.body.removeChild(target);
	});

	it('smooth-scrolls into view when the field starts outside the viewport (FR-034)', () => {
		const rect = { top: -500, bottom: -480, left: 0, right: 100, width: 100, height: 20, x: 0, y: -500, toJSON: () => ({}) } as DOMRect;
		vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(rect);
		const scrollIntoView = vi.fn();
		(window.HTMLElement.prototype as unknown as Record<string, unknown>).scrollIntoView = scrollIntoView;
		const target = makeTarget();

		startInlineEdit({
			target,
			targetPath: 'Story.md',
			kind: 'story',
			initialValue: 'Old title',
			label: 'Rename story',
			onCommit: vi.fn(),
		});

		expect(scrollIntoView).toHaveBeenCalledTimes(1);
		expect(scrollIntoView).toHaveBeenCalledWith(
			expect.objectContaining({ behavior: 'smooth' }),
		);
		document.body.removeChild(target);
	});

	it('does not scroll when the field is already inside the viewport', () => {
		const scrollIntoView = vi.fn();
		(window.HTMLElement.prototype as unknown as Record<string, unknown>).scrollIntoView = scrollIntoView;
		const target = makeTarget();

		startInlineEdit({
			target,
			targetPath: 'Story.md',
			kind: 'story',
			initialValue: 'Old title',
			label: 'Rename story',
			onCommit: vi.fn(),
		});

		expect(scrollIntoView).not.toHaveBeenCalled();
		document.body.removeChild(target);
	});

	it('exposes the current value and kind (E-08)', () => {
		const target = makeTarget();
		const onCommit = vi.fn();
		const session = startInlineEdit({
			target,
			targetPath: 'Epic.md',
			kind: 'epic',
			initialValue: 'Old epic',
			label: 'Rename epic',
			onCommit,
		});

		expect(session.targetPath).toBe('Epic.md');
		expect(session.kind).toBe('epic');
		session.el.value = 'Changed value';
		expect(session.value()).toBe('Changed value');

		session.cancel();
		document.body.removeChild(target);
	});

	it('destroy() tears down without committing or cancelling (e.g. view re-render)', () => {
		const target = makeTarget();
		const onCommit = vi.fn();
		const onCancel = vi.fn();
		const session = startInlineEdit({
			target,
			targetPath: 'Story.md',
			kind: 'story',
			initialValue: 'Old title',
			label: 'Rename story',
			onCommit,
			onCancel,
		});

		session.destroy();

		expect(onCommit).not.toHaveBeenCalled();
		expect(onCancel).not.toHaveBeenCalled();
		expect(session.isActive()).toBe(false);
		expect(target.textContent).toBe('Original title');
		document.body.removeChild(target);
	});

	it('marks the board inert while editing: body class present on start, removed on commit (FR-035)', () => {
		const target = makeTarget();
		const session = startInlineEdit({
			target,
			targetPath: 'Story.md',
			kind: 'story',
			initialValue: 'Old title',
			label: 'Rename story',
			onCommit: vi.fn(),
		});

		// Presence first: the class must appear at session start (the
		// hover-inert CSS keys off it), so the removal assertions below
		// are genuinely red on a module that never adds it.
		expect(document.body.classList.contains('usm-inline-editing')).toBe(true);

		session.commit();

		expect(document.body.classList.contains('usm-inline-editing')).toBe(false);
		document.body.removeChild(target);
	});

	it('removes the body class when Escape cancels (FR-035)', () => {
		const target = makeTarget();
		const session = startInlineEdit({
			target,
			targetPath: 'Story.md',
			kind: 'story',
			initialValue: 'Old title',
			label: 'Rename story',
			onCommit: vi.fn(),
			onCancel: vi.fn(),
		});

		expect(document.body.classList.contains('usm-inline-editing')).toBe(true);

		session.el.dispatchEvent(
			new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
		);

		expect(document.body.classList.contains('usm-inline-editing')).toBe(false);
		document.body.removeChild(target);
	});

	it('removes the body class on destroy() without committing (FR-035)', () => {
		const target = makeTarget();
		const onCommit = vi.fn();
		const session = startInlineEdit({
			target,
			targetPath: 'Story.md',
			kind: 'story',
			initialValue: 'Old title',
			label: 'Rename story',
			onCommit,
		});

		expect(document.body.classList.contains('usm-inline-editing')).toBe(true);

		session.destroy();

		expect(document.body.classList.contains('usm-inline-editing')).toBe(false);
		expect(onCommit).not.toHaveBeenCalled();
		document.body.removeChild(target);
	});
});

describe('createDoubleClickGate (FR-030)', () => {
	it('defers the single-click action and fires it after the delay', () => {
		vi.useFakeTimers();
		const onSingle = vi.fn();
		const onDouble = vi.fn();
		const gate = createDoubleClickGate({ delay: 200, onSingle, onDouble });

		gate.onClick(new MouseEvent('click'));
		expect(onSingle).not.toHaveBeenCalled();

		vi.advanceTimersByTime(250);
		expect(onSingle).toHaveBeenCalledTimes(1);
		expect(onDouble).not.toHaveBeenCalled();
		gate.destroy();
	});

	it('cancels the pending single-click action when a second click lands in time', () => {
		vi.useFakeTimers();
		const onSingle = vi.fn();
		const onDouble = vi.fn();
		const gate = createDoubleClickGate({ delay: 200, onSingle, onDouble });

		gate.onClick(new MouseEvent('click'));
		vi.advanceTimersByTime(100);
		gate.onClick(new MouseEvent('click'));

		expect(onSingle).not.toHaveBeenCalled();
		expect(onDouble).toHaveBeenCalledTimes(1);
		gate.destroy();
	});

	it('destroy() cancels a pending single-click action', () => {
		vi.useFakeTimers();
		const onSingle = vi.fn();
		const gate = createDoubleClickGate({ delay: 200, onSingle, onDouble: vi.fn() });

		gate.onClick(new MouseEvent('click'));
		gate.destroy();

		vi.advanceTimersByTime(250);
		expect(onSingle).not.toHaveBeenCalled();
	});
});
