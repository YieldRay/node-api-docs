/**
 * Normalizes @types/node into per-module .d.ts files under types/node/.
 *
 * Port of denoland/docs reference_gen/node-types.ts, minus the Deno
 * compatibility annotation step.
 */
import { Node, Project, SourceFile, ts } from "ts-morph";
import { basename, fromFileUrl, join } from "@std/path";
import EXCLUDE_MAP from "../data/exclude-map.json" with { type: "json" };

const root = new URL("../", import.meta.url);
const typesDir = join(fromFileUrl(root), "types", "node");
const globRoot = join(fromFileUrl(root), "node_modules").replaceAll("\\", "/");

await Deno.mkdir(typesDir, { recursive: true });

const cleanProject = new Project();
const files = cleanProject.addSourceFilesAtPaths(
  `${globRoot}/@types/node/**/*.d.ts`,
);

const modules: Record<string, string> = {};

function rewriteModuleName(name: string): string {
  return name.slice(1, -1).replaceAll("/", "--").replaceAll(":", "__");
}

for (const file of files) {
  const fileName = file.getBaseName();
  for (
    const importOrExportDecl of file.getDescendants().filter((descendant) =>
      descendant.getKind() === ts.SyntaxKind.ImportDeclaration ||
      descendant.getKind() === ts.SyntaxKind.ExportDeclaration
    )
  ) {
    const specifier = importOrExportDecl.getModuleSpecifier();
    if (specifier) {
      importOrExportDecl.setModuleSpecifier(
        `./${rewriteModuleName(specifier.getText())}.d.ts`,
      );
    }
  }

  const ambientModules = file.getDescendantsOfKind(
    ts.SyntaxKind.ModuleDeclaration,
  )
    .filter((node) => node.hasModuleKeyword());

  for (const ambientModule of ambientModules) {
    for (
      const exportable of ambientModule.getDescendants().filter((descendant) =>
        Node.isExportable(descendant)
      )
    ) {
      if (
        !exportable.wasForgotten() &&
        exportable.getKind() !== ts.SyntaxKind.ImportEqualsDeclaration &&
        !(exportable.getKind() === ts.SyntaxKind.ModuleDeclaration &&
          exportable.getName() === "global")
      ) {
        if (exportable.getName?.() === "BuiltInModule") {
          exportable.remove();
        } else {
          exportable.setIsExported(
            !EXCLUDE_MAP[fileName]?.includes(exportable.getName?.()),
          );
        }
      }
    }

    for (
      const namespace of ambientModule.getBody()!.getStatements().filter(
        (statement) => statement.getKind() === ts.SyntaxKind.ModuleDeclaration,
      )
    ) {
      if (!namespace.hasNamespaceKeyword()) continue;

      const statements = namespace.getBody().getStatements();

      let removed = 0;

      for (const statement of statements) {
        if (
          statement.getKind() === ts.SyntaxKind.FunctionDeclaration &&
          statement.getName() === "__promisify__"
        ) {
          statement.remove();
          removed++;
        }
      }

      if (removed === statements.length) namespace.remove();
    }

    for (
      const global of ambientModule.getBody()!.getStatements().filter(
        (statement) =>
          statement.getKind() === ts.SyntaxKind.ModuleDeclaration &&
          statement.getName() === "global",
      )
    ) {
      const exportAssignment = global.getNextSiblingIfKind(
        ts.SyntaxKind.ExportAssignment,
      );
      if (exportAssignment) exportAssignment.remove();

      for (
        const namespace of global.getStatements().filter(
          (statement) =>
            statement.getKind() === ts.SyntaxKind.ModuleDeclaration &&
            statement.hasNamespaceKeyword() && statement.getName() === "NodeJS",
        )
      ) {
        namespace.replaceWithText(namespace.getBodyText());
      }

      global.replaceWithText(global.getBodyText());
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

    const moduleName = rewriteModuleName(ambientModule.getName());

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
  const isPureStarReexport =
    (children.length === 1 || children.length === 2) &&
    children[0].getKind() === ts.SyntaxKind.ExportDeclaration &&
    children[0].getFirstChildByKind(ts.SyntaxKind.AsteriskToken) &&
    (children.length === 1 ||
      (children[1].getKind() === ts.SyntaxKind.ExportDeclaration &&
        children[1].getFirstChildByKind(ts.SyntaxKind.NamedExports)));

  if (isPureStarReexport) {
    const importedModule = children[0].getModuleSpecifier().getLiteralValue()
      .slice(2, -5);
    modules[moduleName] = modules[importedModule];
    delete modules[importedModule];
    rewrittenModules[importedModule] = moduleName;
  } else if (requireReexport.test(file.getText())) {
    const importedModule = file.getText().match(requireReexport)![1];
    const jsdoc = file.getFirstDescendantByKind(ts.SyntaxKind.JSDoc);

    if (importedModule.startsWith("node:")) {
      const reversePrefixModuleName = "node__" + moduleName;
      const reverseTrimmedImportedModule = importedModule.slice(5);

      if (jsdoc) {
        modules[reversePrefixModuleName] = jsdoc.getText() +
          modules[reversePrefixModuleName];
      }

      delete modules[reverseTrimmedImportedModule];
      rewrittenModules[reversePrefixModuleName] = reversePrefixModuleName;
    } else {
      if (jsdoc) {
        modules[importedModule] = jsdoc.getText() + modules[importedModule];
      }

      modules[moduleName] = modules[importedModule];
      delete modules[importedModule];
      rewrittenModules[importedModule] = moduleName;
    }
  }
}

const importRewriteProject = new Project();
for (const [module, content] of Object.entries(modules)) {
  importRewriteProject.createSourceFile(`${module}.d.ts`, content);
}

for (const file of importRewriteProject.getSourceFiles()) {
  const moduleName = shortName(file);

  for (
    const importOrExportDecl of file.getDescendants().filter((descendant) =>
      descendant.getKind() === ts.SyntaxKind.ImportDeclaration ||
      descendant.getKind() === ts.SyntaxKind.ExportDeclaration
    )
  ) {
    const specifier = importOrExportDecl.getModuleSpecifier();
    if (!specifier) continue;

    const name = specifier.getLiteralValue().slice(2, -5);
    if (name in rewrittenModules) {
      importOrExportDecl.setModuleSpecifier(
        `./${rewrittenModules[name]}.d.ts`,
      );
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

    const meaningful = classDecl
      .getMembers()
      .filter((member) => !member.hasModifier(ts.SyntaxKind.PrivateKeyword));
    if (meaningful.length > 0) continue;

    const classDocs = classDecl.getJsDocs();
    const docsText = classDocs.length > 0 ? classDocs[0].getText() : "";
    if (iface.getJsDocs().length > 0 && docsText) continue;

    classDecl.remove();
    if (!docsText) continue;

    const target = file.getInterfaces().find((i) => i.getName() === name);
    target?.replaceWithText(`${docsText}\n${target.getText()}`);
  }

  modules[moduleName] = file.getFullText();
}

function shortName(file: SourceFile) {
  return basename(file.getFilePath()).slice(0, -".d.ts".length);
}

for (const name of Deno.readDirSync(typesDir)) {
  if (name.isFile) Deno.removeSync(join(typesDir, name.name));
}

// Referenced by `assert`, but has no standalone meaning.
delete modules["assert--strict"];
delete modules["node__assert--strict"];

const unprefixed = Object.keys(modules).filter((name) =>
  !name.startsWith("node__")
);
if (unprefixed.length > 0) {
  console.warn(
    `Skipped ${unprefixed.length} module(s) without a 'node:' prefix: ${
      unprefixed.slice(0, 10).join(", ")
    }`,
  );
}

await Promise.all(
  Object.entries(modules).map(([name, content]) =>
    Deno.writeTextFile(join(typesDir, `${name}.d.ts`), content)
  ),
);

console.log(`Wrote ${Object.keys(modules).length} modules to ${typesDir}`);
