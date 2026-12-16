import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, extname, join, relative, resolve, sep } from 'node:path';
import ts from 'typescript';
import { build } from 'esbuild';

const root = resolve(process.cwd());
const sourceRoot = join(root, 'src');
const scriptsRoot = join(root, 'scripts');
const docsRoot = join(root, 'docs');
const slash = (value: string) => value.replaceAll('\\', '/');

function walk(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => (
    entry.isDirectory() ? walk(join(directory, entry.name)) : [join(directory, entry.name)]
  ));
}

const moduleFiles = [...walk(sourceRoot), ...walk(scriptsRoot)]
  .filter((file) => ['.ts', '.tsx'].includes(extname(file)));
const sourceFiles = moduleFiles.filter((file) => file.startsWith(`${sourceRoot}${sep}`));
const moduleSet = new Set(moduleFiles.map((file) => resolve(file)));
const inbound = new Map(sourceFiles.map((file) => [resolve(file), [] as string[]]));

function resolveRelativeImport(from: string, specifier: string): string | null {
  if (!specifier.startsWith('.')) return null;
  const base = resolve(dirname(from), specifier.split('?')[0]);
  const candidates = [
    base,
    `${base}.ts`,
    `${base}.tsx`,
    join(base, 'index.ts'),
    join(base, 'index.tsx'),
  ];
  return candidates.find((candidate) => moduleSet.has(candidate)) ?? null;
}

const broadSubscriptions: string[] = [];
for (const file of moduleFiles) {
  const source = readFileSync(file, 'utf8');
  if (file.endsWith('.tsx') && source.includes('useGameStore')) {
    const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest);
    function visit(node: ts.Node) {
      if (ts.isCallExpression(node) && ts.isIdentifier(node.expression)
          && node.expression.text === 'useGameStore' && !node.arguments.length) {
        broadSubscriptions.push(slash(relative(root, file)));
      }
      ts.forEachChild(node, visit);
    }
    visit(tree);
  }
  const imports = ts.preProcessFile(source, true, true).importedFiles;
  for (const imported of imports) {
    const target = resolveRelativeImport(file, imported.fileName);
    if (target && inbound.has(target)) inbound.get(target)?.push(slash(relative(root, file)));
  }
}

const entrypoints = new Set([
  'src/main.tsx',
  'src/data/__validate__.ts',
  'src/vite-env.d.ts',
]);
const orphaned = [...inbound]
  .filter(([file, importers]) => {
    const projectPath = slash(relative(root, file));
    return importers.length === 0
      && !projectPath.includes('/__tests__/')
      && !entrypoints.has(projectPath);
  })
  .map(([file]) => slash(relative(root, file)));

// Inspect the runtime graphs separately. Test imports and erased types must not
// make a rule appear reachable from either production entry point.
async function runtimeInputs(entryPoints: string[]) {
  const { metafile } = await build({
    entryPoints, bundle: true, write: false, metafile: true, outdir: 'dist',
    packages: 'external', platform: 'neutral', format: 'esm', loader: { '.css': 'empty' },
    external: ['*?url', '*?worker&url'],
  });
  return metafile.inputs;
}

const [client, gateway, simulation] = await Promise.all([
  runtimeInputs(['src/main.tsx', 'src/gameplay/saveInspector.worker.ts', 'src/gameplay/saveRecovery.ts']),
  runtimeInputs(['scripts/shared-world-engine-entry.ts']),
  runtimeInputs(['scripts/simulate-stability.ts']),
]);
const runtime = { ...client, ...gateway };
const reverseDependencies = Object.entries(runtime)
  .filter(([file]) => file.startsWith('src/engine/'))
  .flatMap(([file, input]) => input.imports
    .filter(dep => !/^src\/(engine|data|types|utils)\//.test(dep.path))
    .map(dep => `${file} → ${dep.path}`));

// Keep the explicit legacy surface visible. New test-only rules need review.
const testOnly = new Set([
  'src/engine/turnIsolation.ts', 'src/gameplay/logicGuard.ts',
  'src/gameplay/contextualGuidance.ts', 'src/shared-world/controlLease.ts',
]);
const unexpected = sourceFiles.map(file => slash(relative(root, file))).filter(file =>
  !runtime[file] && !file.includes('/__tests__/') && !entrypoints.has(file)
  && !simulation[file] && !testOnly.has(file)
  && !file.endsWith('/types.ts') && !file.endsWith('.d.ts'));
const staleExceptions = [...testOnly].filter(file => runtime[file] || !existsSync(join(root, file)));

const expectedDocDirectories = ['audits', 'maintenance', 'planning', 'reference', 'releases'];
const missingDocDirectories = expectedDocDirectories.filter((name) => !existsSync(join(docsRoot, name)));
const looseDocs = readdirSync(docsRoot, { withFileTypes: true })
  .filter((entry) => entry.isFile() && entry.name !== 'README.md')
  .map((entry) => `docs/${entry.name}`);

const markdownFiles = [
  join(root, 'README.md'),
  join(root, 'CHANGELOG.md'),
  ...walk(docsRoot).filter((file) => extname(file) === '.md'),
];
const brokenLinks: string[] = [];
for (const file of markdownFiles) {
  const body = readFileSync(file, 'utf8');
  for (const match of body.matchAll(/\[[^\]]*]\(([^)]+)\)/g)) {
    const rawTarget = match[1].split('#')[0].trim();
    if (!rawTarget || /^(?:https?:|mailto:|#)/.test(rawTarget)) continue;
    const target = resolve(dirname(file), decodeURI(rawTarget));
    if (!existsSync(target)) brokenLinks.push(`${slash(relative(root, file))} → ${match[1]}`);
  }
}

const failures = [
  ...(broadSubscriptions.length ? [`请用选择器订阅游戏状态：${broadSubscriptions.join(', ')}`] : []),
  ...(reverseDependencies.length ? [`引擎存在反向运行时依赖：${reverseDependencies.join(', ')}`] : []),
  ...(unexpected.length ? [`正式入口未引用的模块：${unexpected.join(', ')}`] : []),
  ...(staleExceptions.length ? [`应清理测试例外：${staleExceptions.join(', ')}`] : []),
  ...(orphaned.length ? [`未被入口、脚本、测试或其他源码引用的模块：${orphaned.join(', ')}`] : []),
  ...(missingDocDirectories.length ? [`缺少文档分区：${missingDocDirectories.join(', ')}`] : []),
  ...(looseDocs.length ? [`docs 根目录存在未分类文件：${looseDocs.join(', ')}`] : []),
  ...(brokenLinks.length ? [`失效的本地文档链接：${brokenLinks.join('; ')}`] : []),
];

if (failures.length) throw new Error(`项目结构检查失败：\n- ${failures.join('\n- ')}`);

console.log(
  `✅ 项目结构检查通过（${sourceFiles.length} 个源码模块 / ${markdownFiles.length} 份 Markdown / `
  + `客户端 ${Object.keys(client).length} / 共享引擎 ${Object.keys(gateway).length} / 仅测试 ${testOnly.size}）`,
);
