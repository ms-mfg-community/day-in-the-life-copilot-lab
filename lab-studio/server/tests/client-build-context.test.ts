import { existsSync, readFileSync } from "node:fs";
import { basename, dirname, relative, resolve } from "node:path";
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
const repo = resolve(studio, "..");

const runnerAssets = [
  "lab-studio/package.json", "lab-studio/package-lock.json", "lab-studio/server/package.json", "lab-studio/client/package.json",
  "lab-studio/server/src/vally-runner.ts", "lab-studio/client/src/labs/lab27.tsx",
  "labs/fixtures/lab27/evals/graders/lib.cjs", "labs/fixtures/lab27/evals/graders/outcome.cjs",
  "labs/fixtures/lab27/evals/graders/tool-calls-issued.cjs", "labs/fixtures/lab27/evals/graders/self-check.cjs",
  "labs/fixtures/lab27/evals/graders/eval-cost.cjs", "labs/fixtures/lab27/evals/fixtures/recorded-live/provenance.json",
  ".github/agents/code-reviewer.agent.md", ".github/skills/dotnet-testing/SKILL.md", ".github/skills/coding-standards/SKILL.md",
  "docs/_meta/registry.yaml", "dotnet/ContosoUniversity.Web/Controllers/StudentsController.cs",
  "dotnet/ContosoUniversity.Tests/Controllers/StudentsControllerTests.cs", "dotnet/ContosoUniversity.Core/Models/Department.cs",
  "dotnet/ContosoUniversity.Core/Models/Student.cs", "dotnet/ContosoUniversity.Core/Interfaces/IRepository.cs",
  "dotnet/ContosoUniversity.Core/ContosoUniversity.Core.csproj", "dotnet/ContosoUniversity.Infrastructure/Data/SchoolContext.cs",
];

function patternMatches(pattern: string, path: string): boolean {
  const normalized = pattern.replace(/^\/|\/$/g, "");
  const expression = normalized.split("/").map((part) => part === "**" ? ".*" : part.split("*").map((piece) => piece.replace(/[.+?^${}()|[\]\\]/g, "\\$&")).join("[^/]*")).join("/");
  return new RegExp(`^${expression}(?:/.*)?$`).test(path.replace(/\/$/, ""));
}

function ignored(path: string, rules: string[]): boolean {
  let value = false;
  for (const rule of rules) {
    const line = rule.trim();
    if (!line || line.startsWith("#")) continue;
    const include = line.startsWith("!");
    if (patternMatches(include ? line.slice(1) : line, path)) value = !include;
  }
  return value;
}

function imageTarget(path: string, copies: string[]): string | undefined {
  for (const line of copies) {
    const tokens = line.trim().split(/\s+/);
    const destination = tokens.at(-1);
    if (!destination) continue;
    for (const source of tokens.slice(0, -1)) {
      if (source === ".") continue;
      const from = source.replace(/\/$/, "");
      const to = destination.replace(/\/$/, "");
      if (path === from) return to.endsWith(`/${basename(from)}`) ? to : `${to}/${basename(from)}`;
      if (path.startsWith(`${from}/`)) return `${to}/${path.slice(from.length + 1)}`;
    }
  }
  return undefined;
}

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

  it("copies every runner asset to its repository location from a root-context allow-list", () => {
    const dockerfile = readFileSync(resolve(studio, "Dockerfile"), "utf8");
    const ignorePath = resolve(studio, existsSync(resolve(studio, "Dockerfile.dockerignore")) ? "Dockerfile.dockerignore" : ".dockerignore");
    const ignore = readFileSync(ignorePath, "utf8").split(/\r?\n/);
    const copies = dockerfile.split(/\r?\n/).filter((line) => line.startsWith("COPY ")).map((line) => line.slice("COPY ".length));
    expect(dockerfile).toContain("docker build -f lab-studio/Dockerfile -t lab-studio .");
    expect(ignore[0]).toBe("**");
    for (const asset of runnerAssets) {
      expect(existsSync(resolve(repo, asset)), asset).toBe(true);
      expect(imageTarget(asset, copies), asset).toBe(`/app/${asset}`);
      expect(ignored(asset, ignore), asset).toBe(false);
    }
    for (const asset of [".worktrees/private/file", ".orchestrator/private/file", "lab-studio/node_modules/pkg/index.js", "lab-studio/client/dist/index.html", "lab-studio/.sandbox/workspace/file", "labs/fixtures/lab27/vally-results/run/results.jsonl", "dotnet/ContosoUniversity.Web/bin/file", "dotnet/ContosoUniversity.Web/obj/file", "private.log"]) {
      expect(ignored(asset, ignore), asset).toBe(true);
    }
    expect(existsSync(resolve(studio, ".dockerignore"))).toBe(false);
  });

  it("builds the client from lab-studio before copying fixture and repository assets", () => {
    const dockerfile = readFileSync(resolve(studio, "Dockerfile"), "utf8");
    const lines = dockerfile.split(/\r?\n/);
    const studioCopy = lines.findIndex((line) => /^COPY lab-studio\/\s+/.test(line));
    const build = lines.findIndex((line) => line.startsWith("RUN npm run build"));
    const fixture = lines.findIndex((line) => line.startsWith("COPY labs/fixtures/lab27/"));
    expect(studioCopy).toBeGreaterThan(-1);
    expect(build).toBeGreaterThan(studioCopy);
    expect(fixture).toBeGreaterThan(build);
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
