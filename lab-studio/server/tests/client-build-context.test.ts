import { readFileSync } from "node:fs";
import { dirname, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { describe, expect, it } from "vitest";

/**
 * The Dockerfile copies lab-studio/ alone into its build context and runs `tsc --noEmit && vite build` in client/. Every file that
 * client/tsconfig.json compiles therefore has to find what it imports inside lab-studio/, or the image does not build. A spec that
 * shares the repository's browser harness (tests/workshop/helpers/) type-checks in the monorepo and breaks the image, which is why
 * the client's tsconfig leaves specs out.
 */
const here = dirname(fileURLToPath(import.meta.url));
const studio = resolve(here, "../..");

/** The files `tsc -p client` compiles: the tsconfig's `include` less its `exclude`, as TypeScript itself reads them. */
function compiledByClientBuild(): string[] {
  const parsed = ts.getParsedCommandLineOfConfigFile(resolve(studio, "client/tsconfig.json"), {}, {
    ...ts.sys,
    onUnRecoverableConfigFileDiagnostic: (diagnostic) => {
      throw new Error(ts.flattenDiagnosticMessageText(diagnostic.messageText, "\n"));
    },
  });
  return parsed?.fileNames ?? [];
}

/** The relative module specifiers a source text imports, re-exports or loads. A package name is not relative and is never one. */
function relativeSpecifiers(text: string): string[] {
  return [...text.matchAll(/\b(?:from|import)\s*\(?\s*["'](\.{1,2}\/[^"']*)["']/g)].map((match) => match[1] as string);
}

/** Whether `specifier`, imported by `file`, names something outside `root`. */
function escapes(file: string, specifier: string, root: string): boolean {
  return relative(root, resolve(dirname(file), specifier)).startsWith("..");
}

describe("the Lab Studio client builds from lab-studio/ alone, as the Dockerfile builds it", () => {
  it("defaults the Docker deployment to hosted mode", () => {
    // Arrange
    const dockerfile = readFileSync(resolve(studio, "Dockerfile"), "utf8");

    // Act
    const explicitHostedMode = dockerfile.includes("ENV LAB_STUDIO_MODE=hosted");

    // Assert
    expect(explicitHostedMode).toBe(true);
  });

  it("compiles the client's sources, so the check below is not about nothing", () => {
    // Arrange / Act
    const files = compiledByClientBuild().map((file) => relative(studio, file).replace(/\\/g, "/"));

    // Assert
    expect(files).toContain("client/src/labs/interactive-diagram.tsx");
    expect(files.length).toBeGreaterThan(20);
  });

  it("imports nothing from outside lab-studio/ in any file the client build compiles", () => {
    // Arrange
    const files = compiledByClientBuild();

    // Act
    const outside = files.flatMap((file) =>
      relativeSpecifiers(readFileSync(file, "utf8"))
        .filter((specifier) => escapes(file, specifier, studio))
        .map((specifier) => `${relative(studio, file)} imports ${specifier}`),
    );

    // Assert
    expect(outside).toEqual([]);
  });

  it("is live: an import that climbs out of lab-studio/ is found, and one that stays inside is not", () => {
    // Arrange
    const file = resolve(studio, "client/src/app/interactive-diagram.spec.ts");

    // Act / Assert
    expect(escapes(file, "../../../../tests/workshop/helpers/diagram-app-browser", studio)).toBe(true);
    expect(escapes(file, "../labs/diagram-logic", studio)).toBe(false);
  });

  it("reads import, export-from, side-effect and dynamic import specifiers, and skips package names", () => {
    // Arrange
    const text = [
      'import { a } from "./a";',
      'export * from "../b";',
      'import "./side-effect";',
      'const c = await import("../../c.js");',
      'import react from "react";',
      'import type { D } from "@scope/d";',
    ].join("\n");

    // Act
    const specifiers = relativeSpecifiers(text);

    // Assert
    expect(specifiers).toEqual(["./a", "../b", "./side-effect", "../../c.js"]);
  });
});
