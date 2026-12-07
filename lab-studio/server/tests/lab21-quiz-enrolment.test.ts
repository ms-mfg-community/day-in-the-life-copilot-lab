import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { describe, expect, it } from "vitest";

/**
 * Lab 21 opts into the quiz-authoring lint (quiz-authoring.test.ts) with the comment `// quiz-authoring: balanced` on a line of its
 * own, as the common rules for every Track 5 lab require, and that comment has to stay.
 *
 * Known conflict, owned by the foundation and not fixed here: quiz-authoring.test.ts still reads lab21.tsx as a lab that has NOT
 * opted in, in two of its enrolment cases ("Lab 21 under a comment that mentions it" and "Lab 21 under a block comment containing the
 * marker"), so those two fail while this marker is present. The fix is in that file: read lab10.tsx there, which never opts in. It is
 * not to take the marker out of lab21.tsx, and this test is what stops that.
 */

const here = dirname(fileURLToPath(import.meta.url));
const MARKER = "// quiz-authoring: balanced";

/** The module-level `//` comments that are an active line comment on a line of their own: not in a block comment, a string or JSX text. */
function topLevelLineComments(source: string): string[] {
  const file = ts.createSourceFile("lab.tsx", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  return file.statements.flatMap((statement) =>
    (ts.getLeadingCommentRanges(source, statement.pos) ?? [])
      .filter((range) => range.kind === ts.SyntaxKind.SingleLineCommentTrivia)
      .map((range) => source.slice(range.pos, range.end).trim()),
  );
}

const optsIn = (source: string): boolean => topLevelLineComments(source).includes(MARKER);

describe("lab 21 stays enrolled in the quiz-authoring lint", () => {
  it("lab21.opts.inWithTheMarkerOnALineOfItsOwn", () => {
    const source = readFileSync(resolve(here, "../../client/src/labs/lab21.tsx"), "utf8").replace(/\r\n/g, "\n");

    expect(topLevelLineComments(source).filter((comment) => comment === MARKER)).toHaveLength(1);
  });

  it("checker.isLive.itSeesTheMarkerAloneAndNotAMentionOfItOrOneInsideABlockCommentOrAfterCode", () => {
    expect(optsIn(`import a from "a";\n\n${MARKER}\n\nexport const x = 1;\n`)).toBe(true);
    expect(optsIn(`// Do not add ${MARKER} yet.\nexport const x = 1;\n`)).toBe(false);
    expect(optsIn(`/* Leave it off:\n${MARKER}\n*/\nexport const x = 1;\n`)).toBe(false);
    expect(optsIn(`export const a = 1; ${MARKER}\nexport const b = 2;\n`)).toBe(false);
    expect(optsIn(`export const s = \`\n${MARKER}\n\`;\nexport const b = 2;\n`)).toBe(false);
  });
});
