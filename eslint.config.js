import { defineConfig } from 'eslint/config';
import tseslint from 'typescript-eslint';

export default defineConfig(
  { ignores: ['dist', '.astro', '.cache', 'node_modules', 'public', 'art', 'test-results', 'playwright-report'] },
  ...tseslint.configs.recommended,
  {
    files: ['src/kitchen/**/*.ts'],
    rules: { '@typescript-eslint/no-explicit-any': 'error' },
  },
  {
    // the simulation must run without a browser or graphics
    files: [
      'src/kitchen/{cut,fish,ingredients,knife,physics,thump}/**/*.ts',
      'src/kitchen/{sim,clock,random,math,models,config}.ts',
    ],
    rules: {
      'no-restricted-imports': ['error', { paths: ['three'], patterns: ['**/view/*', '**/shell/*'] }],
      'no-restricted-globals': ['error', 'document', 'window'],
    },
  },
  {
    files: ['src/kitchen/**/*.ts'],
    ignores: ['src/kitchen/physics/world.ts'],
    rules: { 'no-restricted-imports': ['error', { paths: ['@dimforge/rapier3d-compat'] }] },
  },
  { files: ['src/shell/**/*.ts'], rules: { 'no-restricted-imports': ['error', { patterns: ['**/kitchen/*/**'] }] } },
);
