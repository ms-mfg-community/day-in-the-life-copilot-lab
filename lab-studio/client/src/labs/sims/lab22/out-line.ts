/**
 * What a simulated command prints, line by line, so the pure logic of the catalog and the init drill can hand the component
 * words with a tone and nothing else. The tone says how the line reads, and the component adds a glyph for every tone but
 * "cmd" and "dim", so a tone is never carried by colour alone.
 */

export type Tone = "cmd" | "ok" | "warn" | "error" | "dim";

export interface OutLine {
  readonly tone: Tone;
  readonly text: string;
}

export const line = (tone: Tone, text: string): OutLine => ({ tone, text });

/** The exit code a command ends with. Spec Kit exits 1 for a refusal and 0 for a warning, which is the point of Lab 22. */
export type ExitCode = 0 | 1;
