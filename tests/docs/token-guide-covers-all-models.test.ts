import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import yaml from 'js-yaml';

const ROOT = process.cwd();
const GUIDE = join(ROOT, 'docs/token-and-model-guide.md');
const REGISTRY = join(ROOT, 'docs/_meta/registry.yaml');
const RETIRED_MODEL_IDS = [
  'claude-haiku-4.5',
  'gpt-5-mini',
  'gpt-5.4',
  'claude-opus-5',
  'gpt-5.4-mini',
  'grok-4.6',
];

/**
 * The guide must document every model the registry actually offers.
 *
 * This list is DERIVED from `docs/_meta/registry.yaml` rather than
 * hardcoded. A hardcoded copy used to pin ids the registry had
 * deliberately dropped (`claude-sonnet-4.6`, `claude-opus-4.7`,
 * `gpt-5.2`), which forced the guide to keep advertising models the
 * installed CLI no longer serves — the repo asserted both "unservable"
 * and "must be documented as a pick" at the same time, and the gate
 * stayed green through the contradiction. The registry is the single
 * source of truth for model ids (see tests/lab-structure/lab10-contract.test.ts);
 * this test now follows it.
 */
function registryModels(): string[] {
  const doc = yaml.load(readFileSync(REGISTRY, 'utf8')) as {
    models?: Record<string, unknown>;
  };
  const out = new Set<string>();
  for (const value of Object.values(doc.models ?? {})) {
    if (typeof value === 'string') out.add(value);
    else if (Array.isArray(value)) for (const v of value) if (typeof v === 'string') out.add(v);
  }
  return [...out].sort();
}

const REQUIRED_SECTIONS = [
  /^##\s+Model selection/m,
  /^##\s+Batching/m,
  /^##\s+Context hygiene/m,
  /^##\s+Prompt shape/m,
  /^##\s+Measuring/m,
];

describe('docs/token-and-model-guide.md', () => {
  it('exists', () => {
    expect(existsSync(GUIDE), `expected ${GUIDE} to exist`).toBe(true);
  });

  it('puts only selectable model ids in the module 3 and 6 workshop recommendations', () => {
    const selectable = new Set(registryModels());
    for (const path of [
      'workshop/slides/30-module-3.md',
      'workshop/slides/60-module-6.md',
      'workshop/speaker-scripts/module-06-a2a-tmux.md',
    ]) {
      const text = readFileSync(join(ROOT, path), 'utf8');
      const ids = [...text.matchAll(/`((?:claude|gpt|gemini|grok)-[\w.-]+)`/g)].map((match) => match[1]);
      expect(ids, `${path} should have at least one example`).not.toHaveLength(0);
      expect(ids.filter((id) => !selectable.has(id)), `${path} recommends an unavailable tier choice`).toEqual([]);
    }
  });

  it('mentions every model the registry offers', () => {
    const body = readFileSync(GUIDE, 'utf8');
    const missing = registryModels().filter((id) => !body.includes(id));
    expect(
      missing,
      `guide is missing models the registry lists: ${missing.join(', ')}`,
    ).toEqual([]);
  });

  it('keeps retired ids quarantined under a "Retired" heading', () => {
    // Ids the registry dropped may still be NAMED (so a learner can
    // recognise an old pin) but must not be presented as a live tier
    // choice. Guard the boundary: everything after the Retired heading
    // is allowed to name them; the tier lists above it are not.
    const body = readFileSync(GUIDE, 'utf8');
    const retiredHeading = body.search(/^###\s+Retired/m);
    expect(retiredHeading, 'guide needs a "### Retired" subsection').toBeGreaterThan(-1);

    const known = new Set(registryModels());
    const tierLists = body.slice(0, retiredHeading);
    const named = new Set(
      (tierLists.match(/\b(?:claude|gpt|gemini|grok)-[a-z0-9.]+(?:-[a-z0-9.]+)*\b/gi) ?? []).map(
        (m) => m.toLowerCase(),
      ),
    );
    const leaked = [...named].filter((m) => !known.has(m));
    expect(
      leaked,
      `guide presents retired/unknown model id(s) as a live pick: ${leaked.join(', ')}. ` +
        `Move them under "### Retired — do not pin" or add them to the registry.`,
    ).toEqual([]);
  });

  it('keeps retired compatibility ids out of selectable tiers and live guide choices', () => {
    const doc = yaml.load(readFileSync(REGISTRY, 'utf8')) as {
      models?: Record<string, unknown>;
      retired_models?: string[];
    };
    const selectable = Object.entries(doc.models ?? {})
      .filter(([tier, value]) => tier !== 'default' && Array.isArray(value))
      .flatMap(([, value]) => value as string[]);
    const guide = readFileSync(GUIDE, 'utf8');
    const retiredHeading = guide.search(/^###\s+Retired/m);
    expect(retiredHeading, 'guide needs a "### Retired" subsection').toBeGreaterThan(-1);
    const selectableGuide = guide.slice(0, retiredHeading);
    const selectableGuideIds = (
      selectableGuide.match(/\b(?:claude|gpt|gemini|grok)-[a-z0-9.]+(?:-[a-z0-9.]+)*\b/gi) ?? []
    ).map((id) => id.toLowerCase());

    expect(doc.retired_models).toEqual(expect.arrayContaining(RETIRED_MODEL_IDS));
    expect(new Set(doc.retired_models).size).toBe(doc.retired_models?.length);
    expect(selectable.filter((id) => (doc.retired_models ?? []).includes(id))).toEqual([]);
    expect(RETIRED_MODEL_IDS.filter((id) => !guide.includes(id))).toEqual([]);
    expect(RETIRED_MODEL_IDS.filter((id) => selectableGuideIds.includes(id))).toEqual([]);
  });

  it('has the five required sections', () => {
    const body = readFileSync(GUIDE, 'utf8');
    for (const re of REQUIRED_SECTIONS) {
      expect(body, `missing section matching ${re}`).toMatch(re);
    }
  });

  it('cross-references /clear, view_range, and strategic-compact', () => {
    const body = readFileSync(GUIDE, 'utf8');
    expect(body).toMatch(/\/clear/);
    expect(body).toMatch(/view_range/);
    expect(body).toMatch(/strategic-compact/);
  });
});
