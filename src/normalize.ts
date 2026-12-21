/**
 * Normalizes @types/node into per-module .d.ts files under types/node/.
 *
 * Port of denoland/docs reference_gen/node-types.ts, minus the Deno
 * compatibility annotation step.
 */
import { ModuleDeclaration, Node, Project, SourceFile, ts } from "ts-morph";
import { basename, fromFileUrl, join } from "@std/path";
import { encodeModuleName } from "./module-names.ts";

const root = new URL("../", import.meta.url);
const typesDir = join(fromFileUrl(root), "types", "node");
const globRoot = join(fromFileUrl(root), "node_modules").replaceAll("\\", "/");

await Deno.mkdir(typesDir, { recursive: true });

const cleanProject = new Project();
const files = cleanProject.addSourceFilesAtPaths(
  `${globRoot}/@types/node/**/*.d.ts`,
);

const modules: Record<string, string> = {};

const nodeModules = new Set<string>();
for (const file of files) {
  for (
    const ambientModule of file.getDescendantsOfKind(
      ts.SyntaxKind.ModuleDeclaration,
    )
  ) {
    if (!ambientModule.hasModuleKeyword()) continue;
    const name = ambientModule.getName().slice(1, -1);
    if (name.startsWith("node:")) nodeModules.add(name);
  }
}

function rewriteModuleSpecifier(specifier: string): string | undefined {
  if (specifier.startsWith(".") || specifier.startsWith("/")) return undefined;
  if (specifier === "undici-types") return "./undici-types/index.d.ts";
  const canonical = specifier.startsWith("node:")
    ? specifier
    : `node:${specifier}`;
  if (!nodeModules.has(canonical)) return undefined;
  return `./${encodeModuleName(canonical)}.d.ts`;
}

for (const file of files) {
  for (const decl of file.getDescendants()) {
    if (Node.isImportTypeNode(decl)) {
      const argumentText = decl.getArgument().getText();
      if (argumentText.startsWith('"') || argumentText.startsWith("'")) {
        const specifier = argumentText.slice(1, -1);
        const rewritten = rewriteModuleSpecifier(specifier);
        if (rewritten) decl.setArgument(JSON.stringify(rewritten));
      }
      continue;
    }

    if (Node.isImportEqualsDeclaration(decl)) {
      const reference = decl.getModuleReference();
      if (!Node.isExternalModuleReference(reference)) continue;
      const expression = reference.getExpression();
      if (!Node.isStringLiteral(expression)) continue;
      const rewritten = rewriteModuleSpecifier(expression.getLiteralValue());
      if (rewritten) decl.setExternalModuleReference(rewritten);
      continue;
    }

    if (
      !Node.isImportDeclaration(decl) && !Node.isExportDeclaration(decl)
    ) continue;

    const specifier = decl.getModuleSpecifier();
    if (!specifier) continue;

    const rewritten = rewriteModuleSpecifier(specifier.getLiteralValue());
    if (rewritten) decl.setModuleSpecifier(rewritten);
  }

  const ambientModules = file.getDescendantsOfKind(
    ts.SyntaxKind.ModuleDeclaration,
  )
    .filter((node) => node.hasModuleKeyword());

  for (const ambientModule of ambientModules) {
    const body = ambientModule.getBody();
    if (!body || !Node.isModuleBlock(body)) continue;

    for (const exportable of ambientModule.getDescendants()) {
      if (exportable.wasForgotten()) continue;
      if (!Node.isExportable(exportable)) continue;
      if (Node.isImportEqualsDeclaration(exportable)) continue;

      if (Node.isModuleDeclaration(exportable)) {
        const name = exportable.getName();
        if (name === "global") continue;
        if (name === "BuiltInModule") {
          exportable.remove();
          continue;
        }
      }

      exportable.setIsExported(true);
    }

    for (
      const namespace of body.getStatements().filter((
        statement,
      ): statement is ModuleDeclaration =>
        !statement.wasForgotten() &&
        Node.isModuleDeclaration(statement) &&
        statement.hasNamespaceKeyword()
      )
    ) {
      const namespaceBody = namespace.getBody();
      if (!namespaceBody || !Node.isModuleBlock(namespaceBody)) continue;

      const statements = namespaceBody.getStatements();
      let removed = 0;

      for (const statement of statements) {
        if (
          Node.isFunctionDeclaration(statement) &&
          statement.getName() === "__promisify__"
        ) {
          statement.remove();
          removed++;
        }
      }

      if (removed === statements.length) namespace.remove();
    }

    for (
      const global of body.getStatements().filter((
        statement,
      ): statement is ModuleDeclaration =>
        !statement.wasForgotten() &&
        Node.isModuleDeclaration(statement) &&
        statement.getName() === "global"
      )
    ) {
      const exportAssignment = global.getNextSiblingIfKind(
        ts.SyntaxKind.ExportAssignment,
      );
      if (exportAssignment) exportAssignment.remove();

      const globalBody = global.getBody();
      if (globalBody && Node.isModuleBlock(globalBody)) {
        for (
          const namespace of globalBody.getStatements().filter((
            statement,
          ): statement is ModuleDeclaration =>
            !statement.wasForgotten() &&
            Node.isModuleDeclaration(statement) &&
            statement.hasNamespaceKeyword() &&
            statement.getName() === "NodeJS"
          )
        ) {
          namespace.replaceWithText(namespace.getBodyText() ?? "");
        }
      }

      global.replaceWithText(global.getBodyText() ?? "");
    }

    for (
      const qualifiedName of ambientModule.getDescendantsOfKind(
        ts.SyntaxKind.QualifiedName,
      )
    ) {
      if (qualifiedName.getLeft().getText() === "NodeJS") {
        qualifiedName.replaceWithText(qualifiedName.getRight().getText());
      }
    }

    const moduleName = encodeModuleName(ambientModule.getName().slice(1, -1));

    modules[moduleName] ??= "";
    const jsdoc = ambientModule.getFirstChildIfKind(ts.SyntaxKind.JSDoc);

    if (jsdoc) {
      jsdoc.addTag({ tagName: "module" });
      modules[moduleName] = jsdoc.getText() + "\n\n" + modules[moduleName];
    }

    modules[moduleName] += ambientModule.getBodyText()!;
  }
}

for (const key of Object.keys(modules)) {
  if (key.endsWith("-posix") || key.endsWith("-win32")) delete modules[key];
}

const requireReexport =
  /^import .+? = require\("(.+?)"\);\s+export = .+?;\s*?$/;

const mergeProject = new Project();
for (const [module, content] of Object.entries(modules)) {
  mergeProject.createSourceFile(`${module}.d.ts`, content);
}

const rewrittenModules: Record<string, string> = {};
for (const file of mergeProject.getSourceFiles()) {
  const moduleName = shortName(file);
  const syntaxList = file.getChildSyntaxList();
  if (!syntaxList) continue;

  const children = syntaxList.getChildren();
  const first = children[0];
  const second = children[1];
  const isPureStarReexport = (children.length === 1 || children.length === 2) &&
    Node.isExportDeclaration(first) &&
    first.getFirstChildByKind(ts.SyntaxKind.AsteriskToken) !== undefined &&
    (children.length === 1 ||
      (Node.isExportDeclaration(second) &&
        second.getFirstChildByKind(ts.SyntaxKind.NamedExports) !== undefined));

  if (isPureStarReexport && Node.isExportDeclaration(first)) {
    const importedModule = first.getModuleSpecifier()?.getLiteralValue()
      .slice(2, -5);
    if (importedModule && modules[importedModule] !== undefined) {
      if (
        !moduleName.startsWith("node__") && importedModule.startsWith("node__")
      ) {
        delete modules[moduleName];
        rewrittenModules[moduleName] = importedModule;
      } else {
        modules[moduleName] = modules[importedModule];
        delete modules[importedModule];
        rewrittenModules[importedModule] = moduleName;
      }
    }
  } else if (requireReexport.test(file.getText())) {
    const importedModule = file.getText().match(requireReexport)![1];
    const jsdoc = file.getFirstDescendantByKind(ts.SyntaxKind.JSDoc);
    const canonical = importedModule.startsWith("./")
      ? importedModule.slice(2, -5)
      : importedModule;

    if (!moduleName.startsWith("node__") && canonical.startsWith("node__")) {
      delete modules[moduleName];
      rewrittenModules[moduleName] = canonical;
    } else if (importedModule.startsWith("node:")) {
      const reversePrefixModuleName = "node__" + moduleName;
      const reverseTrimmedImportedModule = importedModule.slice(5);

      if (jsdoc) {
        modules[reversePrefixModuleName] = jsdoc.getText() +
          (modules[reversePrefixModuleName] ?? "");
      }

      delete modules[reverseTrimmedImportedModule];
      rewrittenModules[reversePrefixModuleName] = reversePrefixModuleName;
    } else {
      if (jsdoc) {
        modules[importedModule] = jsdoc.getText() +
          (modules[importedModule] ?? "");
      }

      if (modules[importedModule] !== undefined) {
        modules[moduleName] = modules[importedModule];
        delete modules[importedModule];
        rewrittenModules[importedModule] = moduleName;
      }
    }
  }
}

const importRewriteProject = new Project();
for (const [module, content] of Object.entries(modules)) {
  importRewriteProject.createSourceFile(`${module}.d.ts`, content);
}

for (const file of importRewriteProject.getSourceFiles()) {
  const moduleName = shortName(file);

  for (const decl of file.getDescendants()) {
    if (
      !Node.isImportDeclaration(decl) && !Node.isExportDeclaration(decl)
    ) continue;

    const specifier = decl.getModuleSpecifier();
    if (!specifier) continue;

    const name = specifier.getLiteralValue().slice(2, -5);
    if (name in rewrittenModules) {
      decl.setModuleSpecifier(`./${rewrittenModules[name]}.d.ts`);
    }
  }

  // @types/node uses declaration merging (`class Stats` with the prose JSDoc +
  // `interface Stats extends StatsBase` with the shape). deno_doc documents one
  // declaration per name and picks the class, whose body is empty, so the
  // inherited members vanish. Keep the interface and move the class docs onto
  // it.
  for (const classDecl of file.getClasses()) {
    const name = classDecl.getName();
    if (!name) continue;
    const iface = file.getInterfaces().find((i) => i.getName() === name);
    if (!iface) continue;

    const meaningful = classDecl.getMembers().filter((member) =>
      !(Node.isModifierable(member) &&
        member.hasModifier(ts.SyntaxKind.PrivateKeyword))
    );
    if (meaningful.length > 0) continue;

    const classDocs = classDecl.getJsDocs();
    const docsText = classDocs.length > 0 ? classDocs[0].getText() : "";

    classDecl.remove();
    if (!docsText) continue;

    const target = file.getInterfaces().find((i) => i.getName() === name);
    if (!target || target.getJsDocs().length > 0) continue;

    target.replaceWithText(`${docsText}\n${target.getText()}`);
  }

  removeRedundantDefaults(file);

  modules[moduleName] = absolutizeNodeDocLinks(file.getFullText());
}

// `@types/node` JSDoc occasionally links to Node's API docs with relative
// URLs (for example `stream.html#class-streamreadable`), which are broken on
// any other site.
function absolutizeNodeDocLinks(text: string): string {
  return text.replaceAll(
    /href="([^"#:]+\.html)(#[^"]*)?"/g,
    (_match, path: string, hash = "") =>
      `href="https://nodejs.org/api/${path}${hash}"`,
  );
}

function getExportedNames(file: SourceFile): Set<string> {
  const names = new Set<string>();

  for (const statement of file.getStatements()) {
    if (Node.isExportDeclaration(statement)) {
      for (const specifier of statement.getNamedExports()) {
        if (specifier.getAliasNode()?.getText() === "default") continue;
        names.add(specifier.getAliasNode()?.getText() ?? specifier.getName());
      }
      continue;
    }

    if (!Node.isExportable(statement) || !statement.isExported()) continue;

    if (Node.isVariableStatement(statement)) {
      for (const declaration of statement.getDeclarations()) {
        names.add(declaration.getName());
      }
    } else if (Node.hasName(statement)) {
      names.add(statement.getName());
    }
  }

  return names;
}

// `@types/node` sometimes repeats the same export as both a named export and a
// default/`export =` export (for example `export const path` plus
// `export = path`). Keeping both makes deno_doc render duplicate `default`
// symbols and pages, so drop the alias when the named export is present.
function removeRedundantDefaults(file: SourceFile): void {
  const exported = getExportedNames(file);

  for (const exportDeclaration of file.getExportDeclarations()) {
    const specifiers = exportDeclaration.getNamedExports();
    const namedInDeclaration = new Set(
      specifiers
        .filter((specifier) =>
          specifier.getAliasNode()?.getText() !== "default"
        )
        .map((specifier) =>
          specifier.getAliasNode()?.getText() ?? specifier.getName()
        ),
    );

    for (const specifier of specifiers) {
      if (specifier.getAliasNode()?.getText() !== "default") continue;
      const localName = specifier.getName();
      if (namedInDeclaration.has(localName) || exported.has(localName)) {
        specifier.remove();
      }
    }
  }

  for (const assignment of file.getExportAssignments()) {
    const expression = assignment.getExpression();
    if (!Node.isIdentifier(expression)) continue;
    if (exported.has(expression.getText())) assignment.remove();
  }
}

function shortName(file: SourceFile) {
  return basename(file.getFilePath()).slice(0, -".d.ts".length);
}

for (const entry of Deno.readDirSync(typesDir)) {
  if (entry.isFile) Deno.removeSync(join(typesDir, entry.name));
  if (entry.isDirectory) {
    Deno.removeSync(join(typesDir, entry.name), { recursive: true });
  }
}

const unprefixed = Object.keys(modules).filter((name) =>
  !name.startsWith("node__")
);
if (unprefixed.length > 0) {
  console.warn(
    `Skipped ${unprefixed.length} module(s) without a 'node:' prefix: ${
      unprefixed.slice(0, 10).join(", ")
    }`,
  );
  for (const name of unprefixed) delete modules[name];
}

await Promise.all(
  Object.entries(modules).map(([name, content]) =>
    Deno.writeTextFile(join(typesDir, `${name}.d.ts`), content)
  ),
);

const undiciSourceDir = join(
  fromFileUrl(root),
  "node_modules",
  "undici-types",
);
const undiciTargetDir = join(typesDir, "undici-types");
await Deno.mkdir(undiciTargetDir, { recursive: true });

for await (const entry of Deno.readDir(undiciSourceDir)) {
  if (!entry.isFile || !entry.name.endsWith(".d.ts")) continue;

  let content = await Deno.readTextFile(join(undiciSourceDir, entry.name));
  content = content.replace(
    /^(\s*(?:import|export)\b[^\n]*?\bfrom\s+["'])([^"']+)(["'])/gm,
    (match, prefix: string, specifier: string, suffix: string) => {
      if (specifier.startsWith("./")) {
        const withExt = specifier.endsWith(".d.ts")
          ? specifier
          : `${specifier}.d.ts`;
        return `${prefix}${withExt}${suffix}`;
      }
      if (specifier.startsWith("node:") && nodeModules.has(specifier)) {
        return `${prefix}../${encodeModuleName(specifier)}.d.ts${suffix}`;
      }
      return match;
    },
  );
  await Deno.writeTextFile(join(undiciTargetDir, entry.name), content);
}

console.log(`Wrote ${Object.keys(modules).length} modules to ${typesDir}`);
