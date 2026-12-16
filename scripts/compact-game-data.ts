import ts from 'typescript';

// Keep the authored tables readable. Repeated rows with identical property
// order can share one constructor in the browser bundle. Never rewrite code,
// accessors, shorthand, spreads, computed keys or prototype setters.
export function compactGameData(source: string, filename: string): string | undefined {
  const prefix = '__iaDataRow';
  if (source.includes(prefix)) return;
  const file = ts.createSourceFile(filename, source, ts.ScriptTarget.Latest, true);
  const groups = new Map<string, ts.ObjectLiteralExpression[]>();
  function collect(node: ts.Node) {
    if (ts.isFunctionLike(node) || ts.isClassLike(node)) return;
    if (ts.isObjectLiteralExpression(node) && node.properties.length >= 2 &&
        node.properties.every(p => ts.isPropertyAssignment(p) && ts.isIdentifier(p.name)
          && p.name.text !== '__proto__' && !ts.isFunctionLike(p.initializer) && !ts.isClassLike(p.initializer))) {
      const key = node.properties.map(p => p.name!.getText(file)).join(',');
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key)!.push(node);
    }
    ts.forEachChild(node, collect);
  }
  collect(file);

  const replacements = new Map<ts.Node, string>();
  const helpers: string[] = [];
  groups.forEach((rows, key) => {
    if (rows.length < 4 || key.length * rows.length < 300) return;
    const name = prefix + helpers.length;
    const fields = key.split(',');
    const params = fields.map((_, i) => 'v' + i);
    const props = fields.map((field, i) => field + ':' + params[i]);
    helpers.push(`function ${name}(${params.join(',')}){return {${props.join(',')}}}`);
    rows.forEach(row => replacements.set(row, name));
  });
  if (!helpers.length) return;
  const result = ts.transform(file, [context => {
    const visit: ts.Visitor = node => {
      const name = replacements.get(node);
      const next = ts.visitEachChild(node, visit, context);
      if (!name || !ts.isObjectLiteralExpression(next)) return next;
      const args = next.properties.map(p => (p as ts.PropertyAssignment).initializer);
      return ts.factory.createCallExpression(ts.factory.createIdentifier(name), undefined, args);
    };
    return root => ts.visitEachChild(root, visit, context);
  }]);
  try {
    return ts.createPrinter().printFile(result.transformed[0]) + '\n' + helpers.join('\n');
  } finally {
    result.dispose();
  }
}
