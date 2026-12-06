import obsidianmd from 'eslint-plugin-obsidianmd';
import globals from 'globals';
import { globalIgnores, defineConfig } from 'eslint/config';

export default defineConfig(
	globalIgnores([
		'node_modules',
		'dist',
		// E2E tooling (002-e2e-test-env) is plain Node .mjs (Node 22+ built-ins
		// only) and the test vault holds an installed copy of the plugin —
		// neither is part of the TypeScript project, so the TS parser service
		// cannot resolve them. Ignore both trees.
		'e2e',
		'test-vault',
		'esbuild.config.mjs',
		'version-bump.mjs',
		'package_scripts/build.mjs',
		'package_scripts/deploy.mjs',
		'package_scripts/report.mjs',
		'versions.json',
		'main.js',
		'package.json',
		'package-lock.json',
		'tsconfig.json',
	]),
	{
		languageOptions: {
			globals: {
				...globals.browser,
			},
			parserOptions: {
				projectService: {
					allowDefaultProject: ['eslint.config.mts', 'manifest.json'],
				},
				tsconfigRootDir: import.meta.dirname,
				extraFileExtensions: ['.json'],
			},
		},
	},
	...obsidianmd.configs.recommended,
	{
		// Test helpers legitimately mirror Obsidian's real DOM API (e.g.
		// HTMLElement.hide()/show(), which set style.display) so that
		// integration tests can exercise code paths that depend on them.
		// The no-static-styles-assignment rule is a production-code concern
		// (Constitution Principle VII) and does not apply to test doubles.
		files: ['tests/**/*.ts'],
		rules: {
			'obsidianmd/no-static-styles-assignment': 'off',
			// Tests exercise duck-typed mocks (vi.fn() stubs, JSON-typed
			// CLI output) whose shape is not declared ahead of time; the
			// type-boundary rules flag that pattern as errors, so they are
			// off here. Production code keeps them on.
			'@typescript-eslint/no-unsafe-member-access': 'off',
			'@typescript-eslint/no-unsafe-assignment': 'off',
			'@typescript-eslint/no-unsafe-call': 'off',
			'@typescript-eslint/no-unsafe-argument': 'off',
			'@typescript-eslint/no-unnecessary-type-assertion': 'off',
			'@typescript-eslint/unbound-method': 'off',
		},
	},
	{
		// catalog-runner.ts is the deliberately untyped jsdom harness: it
		// installs a fake window/document on globalThis and drives
		// untrusted fixture code through it. No declared type can describe
		// that honestly, so the type-boundary rules stay off for this file
		// only. It is Node-side tooling — the plugin never imports it.
		files: ['sync/scripts/catalog-runner.ts'],
		rules: {
			'@typescript-eslint/no-unsafe-member-access': 'off',
			'@typescript-eslint/no-unsafe-assignment': 'off',
			'@typescript-eslint/no-unsafe-call': 'off',
			'@typescript-eslint/no-unsafe-argument': 'off',
		},
	},
);
