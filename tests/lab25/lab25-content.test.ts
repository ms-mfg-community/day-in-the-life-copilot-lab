import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';

const LAB = readFileSync(join(process.cwd(), 'labs/lab25.md'), 'utf8').replace(/\r\n/g, '\n');

// U5's acceptance criteria that are claims in prose, not behaviour in code.
const MUST_SAY: Record<string, RegExp> = {
  'data goes to your collector': /data goes to your collector\. GitHub doesn't receive or store it/i,
  'no execute_hook span': /no `execute_hook` span/,
  'cost is a multiplier, not currency': /`github\.copilot\.cost`.*\*\*multiplier\*\*, not currency/,
  'root-only AIC': /root `invoke_agent` span only/i,
  'capture is a governance decision with a named approver': /governance decision[\s\S]{0,200}named privacy or security approver/,
  'lockCaptureContent': /lockCaptureContent/,
  'Q1 recorded as untested': /Open question Q1 \(untested\)/,
  'stage events labelled you build this': /\*you build this\*/i,
  'rejects from approvals of record, not run state': /Rejects come from the approval of record, not run state/,
  'Analytics plan mandated': /Use the Analytics plan/,
  'Basic/Auxiliary restrictions': /`join`, `search`, `find`[\s\S]{0,60}`externaldata`/,
  '64 KB silent truncation': /64 KB[\s\S]{0,40}silently truncated/,
  'no schema drift handling': /No schema drift handling/,
  'streamDeclarations key': /`streamDeclarations` key/,
  'role on the DCR': /Monitoring Metrics Publisher goes on the \*\*DCR\*\*/,
  'HTTP Data Collector end of support': /HTTP Data Collector API[\s\S]{0,80}2026-09-14/,
  'not an ingestion shutdown': /wasn't an ingestion shutdown/,
  'TLS 1.2 since 2026-03-01': /since 2026-03-01 it rejects clients that can't\s+negotiate TLS 1\.2/,
  'legacy metrics sunset': /legacy metrics APIs sunset 2026-04-02/,
  'audit log _document_id': /`_document_id`/,
  'Usage Records gated': /EMU or GHEC with data residency/,
  'Actions has no OTel': /Emit OTel/,
  'legacy alert API retired': /legacy alert API retired 2025-10-01/,
  'Grafana preview': /Grafana dashboards are preview/,
  'KQL first, agent second': /KQL first, agent second/,
  'Azure MCP Log Analytics tool': /Log Analytics: Query workspace logs/,
  'NL to KQL unverified': /unverified/,
  'recommendation closes only when re-measured': /closes only when that re-measurement/,
  'activity is not outcome': /Activity isn't outcome/,
  'restamp': /--restamp/,
  'restamped Workbook baseline setup': /each panel[\s\S]{0,180}let changeAt = datetime\(2026-09-15\)[\s\S]{0,180}CLI prints/,
  'check both windows before interpretation': /both `baseline`\s+and `after`[\s\S]{0,100}nonzero/,
  'retention below 31 days saves nothing': /retention under 31 days saves no money/i,
  'table deletion does not stop retention charges': /deleting a table does not stop its retention charges/i,
  'legacy VS Code capture switch': /VS Code's local harness honours only[\s\S]{0,100}`captureContent`/,
  'missing key degrades to unjoined session telemetry': /Without a per-session key[\s\S]{0,100}unjoined session telemetry/,
};

describe('lab25 content: U5 claims the lab must make', () => {
  it.each(Object.entries(MUST_SAY))('%s', (_label, re) => {
    expect(LAB).toMatch(re);
  });

  it('chains to Labs 19, 20, 21, 24 and 26', () => {
    for (const n of [19, 20, 21, 24, 26]) expect(LAB).toContain(`](lab${n}.md)`);
  });

  it('dates its verified claims', () => {
    expect((LAB.match(/[Vv]erified 2026-\d{2}-\d{2}/g) ?? []).length).toBeGreaterThanOrEqual(4);
  });

  it('keeps the arc frontmatter and registry reference', () => {
    expect(LAB).toMatch(/^---\ntitle: "Telemetry, Log Analytics & the Improvement Loop"\nlab_number: 25\n/);
    expect(LAB).toContain('registry: docs/_meta/registry.yaml');
    expect(LAB).not.toMatch(/🚧 \*\*Stub/);
  });
});

describe('lab25 content: the span tree and the observed trace', () => {
  // The prose between the ASCII tree and the waterfall picture, on one line so that a wrap in the Markdown cannot break a match.
  const prose = (): string =>
    LAB.slice(LAB.indexOf('The tree above is'), LAB.indexOf('![OpenTelemetry GenAI span hierarchy')).replace(/\s+/g, ' ').trim();

  it('says the ASCII tree is the documented logical hierarchy', () => {
    expect(prose()).toMatch(/^The tree above is the documented logical hierarchy\./);
  });

  it('says that an observed trace nests the subagent invoke_agent span under the execute_tool task span that launched it', () => {
    expect(prose()).toMatch(/one observed trace as a waterfall/);
    expect(prose()).toMatch(/a subagent's `invoke_agent` span sits under the `execute_tool task` span that launched it/);
  });

  it('says hook activity is span events on the root, without repeating that hooks are not spans', () => {
    expect(prose()).toMatch(/`github\.copilot\.hook\.start` and `\.end` span \*events\* on the root\./);
    expect(prose()).not.toContain('never as a span of its own');
  });

  it('says Lab 06 walks the reader through recording a trace of their own', () => {
    expect(prose()).toContain('[Lab 06](lab06.md) §6.4.1 walks you through recording a trace of your own.');
    expect(prose()).not.toContain('records a trace of your own');
  });
});

describe('lab25 content: readers see AI credits (AIC), never AIU', () => {
  // Copilot CLI reports usage in AI credits: 1 AIC = 1e9 nano-AIU. `nano-AIU` is the raw unit the spans record, so it stays,
  // and so do the code identifiers (NanoAiu, TaskAiu, RootOnlyAiu, NANO_PER_AIU, cost_p95_aiu_per_task): the word boundary
  // lets them through.
  const ROOT = process.cwd();
  const stale = (text: string): string[] =>
    text.split('\n').flatMap((line, index) => (/\bAIU\b/.test(line.replace(/nano[- ]AIU/g, '')) ? [`${index + 1}: ${line.trim()}`] : []));
  const FILES = [
    'labs/lab25.md',
    'labs/fixtures/lab25/lab25.mjs',
    'labs/fixtures/lab25/generate-fixture.mjs',
    'labs/fixtures/lab25/lib/queries.mjs',
    'labs/fixtures/lab25/lib/report.mjs',
    'labs/fixtures/lab25/bicep/main.bicep',
    ...readdirSync(join(ROOT, 'labs/fixtures/lab25/kql')).map((name) => `labs/fixtures/lab25/kql/${name}`),
    'lab-studio/client/src/labs/lab25.tsx',
    'docs/epics/EPIC-001-54-lab25-spec.md',
    'docs/epics/EPIC-001-54-stories.md',
  ];
  const cli = (...args: string[]) =>
    spawnSync(process.execPath, ['labs/fixtures/lab25/lab25.mjs', ...args], { cwd: ROOT, encoding: 'utf8' });

  it('shows no reader the unit AIU in the lab, its fixtures, its Lab Studio page or its epic documents', () => {
    const offenders = FILES.flatMap((file) =>
      stale(readFileSync(join(ROOT, file), 'utf8').replace(/\r\n/g, '\n')).map((line) => `${file}:${line}`),
    );

    expect(offenders).toEqual([]);
  });

  it('prints AIC from the offline CLI, while the column and metric names stay as the KQL mirror has them', () => {
    const inspected = cli('inspect', 'labs/fixtures/lab25/data/copilot-otel.jsonl');
    const report = cli('report');

    expect(inspected.status, inspected.stderr).toBe(0);
    expect(inspected.stdout).toMatch(/Root-only AIC: [\d.]+ {3}Summing every span: [\d.]+ {2}<- the double count/);
    expect(inspected.stdout).toContain('NanoAiu');
    expect(report.status, report.stderr).toBe(0);
    expect(report.stdout).toContain('## Cost trap — root-only vs summing every span (AIC, not currency)');
    expect(report.stdout).toContain('RootOnlyAiu');
    expect(report.stdout).toContain('cost_p95_aiu_per_task');
    for (const run of [inspected, report]) expect(stale(run.stdout)).toEqual([]);
  });

  it('labels provenance session costs AIC without changing the root-only per-stage totals', () => {
    const run = cli('provenance', '001-enrollment-cap', '--json');

    expect(run.status, run.stderr).toBe(0);
    const sessions = JSON.parse(run.stdout).filter((row: any) => row.Kind === 'sessions');
    expect(sessions.map((row: any) => row.Detail)).toEqual([
      '1 session(s), 1.91 AIC', '1 session(s), 1.269 AIC',
      '1 session(s), 4.248 AIC', '1 session(s), 4.412 AIC',
      '1 session(s), 5.815 AIC', '1 session(s), 3.885 AIC',
      '2 session(s), 3.595 AIC', '1 session(s), 2.789 AIC',
    ]);
  });

  it('is live: it flags a reader-facing AIU and spares nano-AIU and the code names', () => {
    expect(stale('Root-only AIU: 3.3')).toHaveLength(1);
    expect(stale('AI Credits (AIC) in nano units: 1 AIC = 1e9 nano-AIU; NanoAiu, TaskAiu, NANO_PER_AIU, cost_p95_aiu_per_task')).toEqual([]);
  });
});
