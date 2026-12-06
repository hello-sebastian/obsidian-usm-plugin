/**
 * Unit tests for the context-menu module (T020, US4, research R-07).
 *
 * Covers:
 * - the per-type action list: Edit for every type, Add release for
 *   releases only, then Rename, Duplicate (T024) and Delete in spec
 *   order; unwired handlers never render;
 * - the onClick closures invoke the handler with the original target;
 * - `showObjectContextMenu` adds the items BEFORE showing and calls
 *   `load()` before `showAtMouseEvent` (the Defect-2a lesson from
 *   `showViewSwitchMenu` — an unloaded menu displays nothing).
 */
// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { Menu, type MenuItem } from 'obsidian';
import {
	buildObjectMenu,
	showObjectContextMenu,
	type ContextMenuAction,
	type ContextMenuTarget,
} from '../../src/ui/context-menu';

afterEach(() => {
	vi.restoreAllMocks();
});

const storyTarget: ContextMenuTarget = {
	kind: 'story',
	path: 'S1.md',
	title: 'Create first board',
};
const releaseTarget: ContextMenuTarget = {
	kind: 'release',
	path: 'v1.0.md',
	title: 'v1.0',
};

describe('buildObjectMenu (T020)', () => {
	it('returns no actions when the view supplies no handlers', () => {
		expect(buildObjectMenu('story', storyTarget, {})).toEqual([]);
	});

	it('renders Edit for every object type', () => {
		const edit = vi.fn();
		for (const kind of ['story', 'release', 'activity', 'task', 'epic'] as const) {
			const target = { ...storyTarget, kind };
			const actions = buildObjectMenu(kind, target, { edit });
			expect(actions.map((a) => a.id)).toEqual(['edit']);
			actions[0]?.onClick();
			expect(edit).toHaveBeenCalledWith(target);
		}
	});

	it('renders Add release for releases only, after Edit', () => {
		const edit = vi.fn();
		const addRelease = vi.fn();
		const handlers = { edit, addRelease };

		const releaseActions = buildObjectMenu('release', releaseTarget, handlers);
		expect(releaseActions.map((a) => a.id)).toEqual(['edit', 'add-release']);
		releaseActions[1]?.onClick();
		expect(addRelease).toHaveBeenCalledWith(releaseTarget);

		for (const kind of ['story', 'activity', 'task', 'epic'] as const) {
			const actions = buildObjectMenu(kind, storyTarget, handlers);
			expect(actions.map((a) => a.id)).toEqual(['edit']);
		}
	});

	it('appends Rename last when the view supplies it (T021)', () => {
		const edit = vi.fn();
		const addRelease = vi.fn();
		const rename = vi.fn();
		const handlers = { edit, addRelease, rename };

		const releaseActions = buildObjectMenu('release', releaseTarget, handlers);
		expect(releaseActions.map((a) => a.id)).toEqual([
			'edit',
			'add-release',
			'rename',
		]);
		releaseActions[2]?.onClick();
		expect(rename).toHaveBeenCalledWith(releaseTarget);

		const epicActions = buildObjectMenu('epic', storyTarget, handlers);
		expect(epicActions.map((a) => a.id)).toEqual(['edit', 'rename']);
	});

	it('renders Duplicate between Rename and Delete when the view supplies it (T024)', () => {
		const edit = vi.fn();
		const addRelease = vi.fn();
		const rename = vi.fn();
		const duplicate = vi.fn();
		const del = vi.fn();
		const handlers = { edit, addRelease, rename, duplicate, delete: del };

		const releaseActions = buildObjectMenu('release', releaseTarget, handlers);
		expect(releaseActions.map((a) => a.id)).toEqual([
			'edit',
			'add-release',
			'rename',
			'duplicate',
			'delete',
		]);
		releaseActions[3]?.onClick();
		expect(duplicate).toHaveBeenCalledWith(releaseTarget);

		for (const kind of ['story', 'activity', 'task', 'epic'] as const) {
			const target = { ...storyTarget, kind };
			const actions = buildObjectMenu(kind, target, handlers);
			expect(actions.map((a) => a.id)).toEqual([
				'edit',
				'rename',
				'duplicate',
				'delete',
			]);
		}
	});

	it('appends Delete last for every object type when the view supplies it (T022)', () => {
		const edit = vi.fn();
		const addRelease = vi.fn();
		const rename = vi.fn();
		const del = vi.fn();
		const handlers = { edit, addRelease, rename, delete: del };

		for (const kind of ['story', 'release', 'activity', 'task', 'epic'] as const) {
			const target = { ...storyTarget, kind };
			const actions = buildObjectMenu(kind, target, handlers);
			expect(actions.map((a) => a.id)).toEqual(
				kind === 'release'
					? ['edit', 'add-release', 'rename', 'delete']
					: ['edit', 'rename', 'delete'],
			);
			actions[actions.length - 1]?.onClick();
			expect(del).toHaveBeenLastCalledWith(target);
		}
	});

	it('labels come from the en dictionary, never hardcoded', async () => {
		// Mock `en` so `t()` returns marker values: hardcoded labels would
		// not carry them and the assertion below would fail.
		vi.doMock('../../src/ui/en', () => ({
			t: (key: string) => `T:${key}`,
		}));
		vi.resetModules();
		const { buildObjectMenu: buildMocked } = await import(
			'../../src/ui/context-menu'
		);
		const actions = buildMocked('release', releaseTarget, {
			edit: vi.fn(),
			addRelease: vi.fn(),
		});
		expect(actions.map((a) => a.label)).toEqual([
			'T:menu.edit',
			'T:menu.add-release',
		]);
		vi.doUnmock('../../src/ui/en');
		vi.resetModules();
	});
});

/** Recorded surface of one menu item passed to an `addItem` callback. */
interface RecordedItem {
	title: string;
	icon: string | undefined;
	click: (() => void) | undefined;
}

function recordItem(
	cb: (item: MenuItem) => unknown,
): RecordedItem {
	const rec: RecordedItem = { title: '', icon: undefined, click: undefined };
	const item = {
		setTitle: (value: string) => {
			rec.title = String(value);
			return item;
		},
		setIcon: (value: string) => {
			rec.icon = String(value);
			return item;
		},
		onClick: (fn: () => void) => {
			rec.click = fn;
			return item;
		},
	} as unknown as MenuItem;
	cb(item);
	return rec;
}

describe('showObjectContextMenu (T020)', () => {
	it('adds every item, loads the menu, then shows it at the event', () => {
		const evt = new MouseEvent('contextmenu', { bubbles: true });
		const onClick = vi.fn();
		const actions: ContextMenuAction[] = [
			{ id: 'edit', label: 'Edit', icon: 'pencil', onClick },
			{ id: 'rename', label: 'Rename', onClick: vi.fn() },
		];

		const recorded: RecordedItem[] = [];
		const addItemSpy = vi
			.spyOn(Menu.prototype, 'addItem')
			.mockImplementation(function (this: Menu, cb) {
				recorded.push(recordItem(cb));
				return this;
			});
		const loadSpy = vi.spyOn(Menu.prototype, 'load');
		const showSpy = vi.spyOn(Menu.prototype, 'showAtMouseEvent');

		showObjectContextMenu(evt, actions);

		expect(addItemSpy).toHaveBeenCalledTimes(2);
		expect(recorded[0]).toMatchObject({ title: 'Edit', icon: 'pencil' });
		expect(recorded[1]).toMatchObject({ title: 'Rename', icon: undefined });
		recorded[0]?.click?.();
		expect(onClick).toHaveBeenCalledTimes(1);

		// Items must be added BEFORE the menu is shown, and load() must run
		// before showAtMouseEvent — otherwise nothing is displayed.
		expect(loadSpy.mock.invocationCallOrder[0]!).toBeLessThan(
			showSpy.mock.invocationCallOrder[0]!,
		);
	});
});
