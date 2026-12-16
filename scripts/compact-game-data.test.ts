import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { expect, it } from 'vitest';
import { compactGameData } from './compact-game-data';

function tables(source: string) {
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const scope = { exports: {} };
  runInNewContext(outputText, scope);
  return JSON.stringify(scope.exports);
}

it('preserves data and field order in every compacted game table', () => {
  const directory = resolve('src/data');
  const transformed = [];
  for (const file of readdirSync(directory)) {
    if (!file.endsWith('.ts') || file === '__validate__.ts') continue;
    const input = readFileSync(resolve(directory, file), 'utf8');
    const output = compactGameData(input, file);
    if (!output) continue;
    expect(tables(output), file).toBe(tables(input));
    transformed.push(file);
  }
  expect(transformed).toContain('provinces.ts');
  expect(transformed).toContain('world-templates.ts');
});

it('leaves dynamic objects and prototype setters alone', () => {
  const source = `export const rows = [${' { __proto__: null, one: 1, two: 2 }, { ...value, one: 1, two: 2 },'.repeat(20)}]`;
  expect(compactGameData(source, 'rows.ts')).toBeUndefined();
});
