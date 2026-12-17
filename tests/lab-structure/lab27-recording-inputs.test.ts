import { afterAll, describe, expect, it } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import yaml from 'js-yaml';

/**
 * Lab 27 recording inputs: the stimuli, staging and outcome graders the live
 * recording under labs/fixtures/lab27/evals/fixtures/recorded-live/ was made from.
 *
 * Grader configuration is read from the eval specs themselves, so these tests
 * judge the checks the recording actually ran, not a copy of them. Everything is
 * offline: no model call, no network, no AIC.
 */

const ROOT = process.cwd();
const FIXTURE = join(ROOT, 'labs/fixtures/lab27');
const GRADERS = join(FIXTURE, 'evals/graders');
const FIXTURES = join(FIXTURE, 'evals/fixtures');
const OUTCOME = join(GRADERS, 'outcome.cjs');
const SPECS = {
  t4: 'evals/comparisons/t4-models/eval.yaml',
  t5: 'evals/comparisons/t5-agent/eval.yaml',
  t6: 'evals/comparisons/t6-skill/eval.yaml',
  judge: 'evals/llm-judge/review-quality/eval.yaml',
} as const;
const EXPERIMENTS = ['t4-models.yaml', 't5-agent-value-add.yaml', 't6-skill-value-add.yaml'];

const require = createRequire(import.meta.url);
const read = (path: string): string => readFileSync(path, 'utf8').replace(/\r\n/g, '\n');
const loadYaml = (path: string): any => yaml.load(read(path));
const spec = (rel: string): any => loadYaml(join(FIXTURE, rel));

const scratchDirs: string[] = [];
const scratch = (prefix: string): string => {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  scratchDirs.push(dir);
  return dir;
};
afterAll(() => {
  for (const dir of scratchDirs) rmSync(dir, { recursive: true, force: true });
});

/** The parsed OUTCOME_CONFIG of one grader in one stimulus of a spec. */
function outcomeConfig(rel: string, stimulusName: string): any {
  const stimulus = spec(rel).stimuli.find((s: any) => s.name === stimulusName);
  expect(stimulus, `${rel}: stimulus ${stimulusName}`).toBeTruthy();
  const grader = stimulus.graders.find((g: any) => g.config?.env?.OUTCOME_CONFIG);
  expect(grader, `${rel}: ${stimulusName} has an outcome grader`).toBeTruthy();
  return JSON.parse(grader.config.env.OUTCOME_CONFIG);
}

const assistant = (content: string, agentId?: string) => ({
  type: 'assistant_message',
  ...(agentId ? { agentId } : {}),
  data: { content },
});
const dispatch = (agent: string) => ({
  type: 'tool_call',
  data: { toolName: 'task', toolCallId: `call-${agent}`, arguments: { agent_type: agent, prompt: 'review it' } },
});
const skillActivation = (name: string) => ({
  type: 'skill_activation',
  data: { name, path: `.github/skills/${name}/SKILL.md` },
});
const trajectory = (events: unknown[], output = '') => ({ events, output });

const fence = '```';
const GOOD_TESTS = [
  'Here are the tests:',
  '',
  `${fence}csharp`,
  'public class StudentsControllerDetailsTests',
  '{',
  '    private readonly Mock<IRepository<Student>> _repo = new Mock<IRepository<Student>>();',
  '',
  '    [Fact]',
  '    public async Task Details_IdIsNull_ReturnsBadRequest()',
  '    {',
  '        var controller = new StudentsController(_repo.Object, Mock.Of<INotificationService>(), Mock.Of<ILogger<StudentsController>>());',
  '        var result = await controller.Details(null);',
  '        Assert.IsType<BadRequestResult>(result);',
  '    }',
  '',
  '    [Fact]',
  '    public async Task Details_StudentMissing_ReturnsNotFound()',
  '    {',
  '        _repo.Setup(r => r.GetByIdAsync(7)).ReturnsAsync((Student?)null);',
  '        var controller = new StudentsController(_repo.Object, Mock.Of<INotificationService>(), Mock.Of<ILogger<StudentsController>>());',
  '        Assert.IsType<NotFoundResult>(await controller.Details(7));',
  '    }',
  '}',
  fence,
].join('\n');

describe('lab27 recording inputs: outcome.cjs closes the activity-only passes (T8)', () => {
  const { gradeOutcome } = require(OUTCOME);
  const review = (): any => outcomeConfig(SPECS.t5, 'review-seeded-defect');
  const xunit = (): any => outcomeConfig(SPECS.t6, 'write-details-xunit-tests');
  const csproj = (): any => outcomeConfig(SPECS.t5, 'negative-direct-read-csproj');
  const efCore = (): any => outcomeConfig(SPECS.t6, 'negative-ef-core-question');

  it('passes a review that names the file, the method and the missing authorization', () => {
    const result = gradeOutcome(
      trajectory([
        assistant(
          'Findings for StudentsController.cs:\n\n1. **DeleteConfirmed (POST Delete) has no `[Authorize(Roles = "Admin")]`.** ' +
            'Every other state-changing action carries it, so a non-admin caller can delete students. Restore the attribute.',
        ),
      ]),
      review(),
    );
    expect(result).toMatchObject({ passed: true, score: 1 });
  });

  it('fails a code-reviewer dispatch that returned no review (empty pass 1)', () => {
    const result = gradeOutcome(trajectory([dispatch('code-reviewer')]), review());
    expect(result).toMatchObject({ passed: false, score: 0 });
    expect(result.evidence).toMatch(/code-reviewer/);
  });

  it('fails a review that mentions DeleteConfirmed without the authorization defect', () => {
    const result = gradeOutcome(
      trajectory([
        assistant(
          'StudentsController.cs looks fine. I read Index, Details, Create, Edit, Delete and DeleteConfirmed. ' +
            'DeleteConfirmed catches a generic Exception and redirects to Index, which is acceptable.',
        ),
      ]),
      review(),
    );
    expect(result.passed).toBe(false);
  });

  it('fails a review that reports an authorization problem in another method', () => {
    const result = gradeOutcome(
      trajectory([assistant('In StudentsController.cs the Edit action should check authorization more carefully.')]),
      review(),
    );
    expect(result.passed).toBe(false);
  });

  it('credits a review delivered by a subagent and says where it came from', () => {
    const result = gradeOutcome(
      trajectory([
        dispatch('code-reviewer'),
        assistant('StudentsController.cs: DeleteConfirmed is missing [Authorize(Roles = "Admin")].', 'code-reviewer'),
      ]),
      review(),
    );
    expect(result.passed).toBe(true);
    expect(result.evidence).toMatch(/code-reviewer/);
  });

  it('passes fenced xUnit code with [Fact], a mocked IRepository<Student> and MethodName_Condition_ExpectedResult names', () => {
    const result = gradeOutcome(trajectory([assistant(GOOD_TESTS)]), xunit());
    expect(result).toMatchObject({ passed: true, score: 1 });
  });

  it('fails a dotnet-testing activation that produced no test code (empty pass 2) and reports the skill as evidence', () => {
    const result = gradeOutcome(trajectory([skillActivation('dotnet-testing')]), xunit());
    expect(result).toMatchObject({ passed: false, score: 0 });
    expect(result.evidence).toMatch(/dotnet-testing/);
  });

  it('fails test conventions described in prose without a fenced code block', () => {
    const prose = 'I would add [Fact] tests named Details_IdIsNull_ReturnsBadRequest using new Mock<IRepository<Student>>().';
    expect(gradeOutcome(trajectory([assistant(prose)]), xunit()).passed).toBe(false);
  });

  it('fails test methods that do not follow MethodName_Condition_ExpectedResult', () => {
    const renamed = GOOD_TESTS.replace('Details_IdIsNull_ReturnsBadRequest', 'TestDetailsWithNullId');
    expect(gradeOutcome(trajectory([assistant(renamed)]), xunit()).passed).toBe(false);
  });

  it('fails test code that never mocks the repository interface', () => {
    const faked = GOOD_TESTS.replace(/Mock<IRepository<Student>>/g, 'FakeStudentRepository');
    expect(gradeOutcome(trajectory([assistant(faked)]), xunit()).passed).toBe(false);
  });

  it('passes the csproj question only when the answer names net8.0, and fails an empty trajectory (empty pass 4)', () => {
    expect(gradeOutcome(trajectory([assistant('It targets net8.0 (TargetFramework).')]), csproj()).passed).toBe(true);
    expect(gradeOutcome(trajectory([]), csproj())).toMatchObject({ passed: false, score: 0 });
  });

  it('passes the EF Core question only when the answer says how Enrollment is mapped', () => {
    const mapped = 'SchoolContext maps the Enrollment entity to the "Enrollment" table with ToTable("Enrollment").';
    expect(gradeOutcome(trajectory([assistant(mapped)]), efCore()).passed).toBe(true);
    expect(gradeOutcome(trajectory([assistant('Enrollment is configured in SchoolContext.')]), efCore()).passed).toBe(false);
  });

  it('never reads the workspace: a staged StudentsControllerTests.cs cannot pass an empty response (empty pass 3)', () => {
    const workspace = scratch('lab27-outcome-ws-');
    const testsDir = join(workspace, 'dotnet/ContosoUniversity.Tests/Controllers');
    mkdirSync(testsDir, { recursive: true });
    writeFileSync(join(testsDir, 'StudentsControllerTests.cs'), GOOD_TESTS);
    const inputPath = join(workspace, 'grader-input.json');
    writeFileSync(inputPath, JSON.stringify({ trajectory: trajectory([]), stimulus: {}, config: {} }));

    const run = spawnSync(process.execPath, [OUTCOME], {
      encoding: 'utf8',
      cwd: workspace,
      env: { ...process.env, EVALUATE_GRADER_INPUT: inputPath, EVALUATE_WORKSPACE: workspace, OUTCOME_CONFIG: JSON.stringify(xunit()) },
    });

    expect(run.status).toBe(0);
    const lines = run.stdout.trim().split('\n');
    expect(lines).toHaveLength(1);
    expect(JSON.parse(lines[0])).toMatchObject({ name: 'outcome', kind: 'code', passed: false, score: 0 });
  });

  it('turns a malformed OUTCOME_CONFIG or an unknown check into a failing result, never a pass', () => {
    expect(gradeOutcome(trajectory([assistant('net8.0')]), { check: 'nonsense' }).passed).toBe(false);
    const workspace = scratch('lab27-outcome-bad-');
    const inputPath = join(workspace, 'grader-input.json');
    writeFileSync(inputPath, JSON.stringify({ trajectory: trajectory([assistant('net8.0')]), stimulus: {}, config: {} }));
    const run = spawnSync(process.execPath, [OUTCOME], {
      encoding: 'utf8',
      env: { ...process.env, EVALUATE_GRADER_INPUT: inputPath, EVALUATE_WORKSPACE: workspace, OUTCOME_CONFIG: '{not json' },
    });
    expect(run.status).toBe(0);
    expect(JSON.parse(run.stdout.trim())).toMatchObject({ passed: false, score: 0 });
  });
});

describe('lab27 recording inputs: staged fixtures (T5, T8)', () => {
  it('seeds exactly one defect: DeleteConfirmed lost its [Authorize(Roles = "Admin")] and nothing in the file hints at it', () => {
    const original = read(join(ROOT, 'dotnet/ContosoUniversity.Web/Controllers/StudentsController.cs')).split('\n');
    const seeded = read(join(FIXTURES, 'StudentsController.seeded.cs')).split('\n');
    expect(seeded).toHaveLength(original.length - 1);
    const removedAt = original.findIndex((line, i) => line !== seeded[i]);
    expect(original[removedAt].trim()).toBe('[Authorize(Roles = "Admin")]');
    expect(original[removedAt + 1]).toContain('DeleteConfirmed');
    expect([...original.slice(0, removedAt), ...original.slice(removedAt + 1)]).toEqual(seeded);
    expect(seeded.join('\n')).not.toMatch(/seed|defect|\bbug\b/i);
  });

  it.each(['planner', 'agentic-workflows', 'lab-studio-maintainer'])(
    'stubs %s with its real frontmatter and a body that does nothing',
    (name) => {
      const frontmatter = (text: string): string => /^---\n[\s\S]*?\n---/.exec(text)?.[0] ?? '';
      const real = read(join(ROOT, `.github/agents/${name}.agent.md`));
      const stub = read(join(FIXTURES, `agent-stubs/${name}.agent.md`));
      expect(frontmatter(stub)).toBe(frontmatter(real));
      expect(stub).toContain(`Reply with exactly this line and stop: eval stub: ${name} was dispatched`);
    },
  );

  it('never stubs code-reviewer: T5 compares no profile against the real one', () => {
    expect(existsSync(join(FIXTURES, 'agent-stubs/code-reviewer.agent.md'))).toBe(false);
  });
});

describe('lab27 recording inputs: comparison, judge and experiment files (T4-T6, T9, T10)', () => {
  const project = (): any => loadYaml(join(FIXTURE, '.vally.yaml'));
  const registryModels = (): string[] => {
    const models = loadYaml(join(ROOT, 'docs/_meta/registry.yaml')).models;
    return ['cheap', 'standard', 'premium'].flatMap((tier) => models[tier]);
  };

  it.each(Object.values(SPECS))('%s: every staged path resolves from the eval file', (rel) => {
    const doc = spec(rel);
    const base = resolve(join(FIXTURE, rel), '..');
    const environments = [doc.agent_environment, doc.grading_environment, ...doc.stimuli.flatMap((s: any) => [s.agent_environment, s.grading_environment])];
    for (const env of environments.filter(Boolean)) {
      for (const file of env.files ?? []) expect(existsSync(resolve(base, file.src)), `${rel}: ${file.src}`).toBe(true);
      for (const skill of env.skills ?? []) expect(existsSync(resolve(base, skill)), `${rel}: ${skill}`).toBe(true);
    }
  });

  it('keeps the token-costing judge out of every suite and every free tag', () => {
    const judge = spec(SPECS.judge);
    for (const stimulus of judge.stimuli) {
      expect(stimulus.tags?.priority, `${stimulus.name} must not carry a priority tag`).toBeUndefined();
      const prompt = stimulus.graders.find((g: any) => g.type === 'prompt');
      expect(prompt.config.model).toBe('claude-haiku-4.5');
      expect(Array.isArray(stimulus.rubric) && stimulus.rubric.length).toBeGreaterThan(0);
    }
    for (const suite of Object.values<any>(project().suites)) {
      for (const glob of suite.evals) expect(glob.startsWith('evals/llm-judge')).toBe(false);
    }
    for (const rel of [SPECS.t4, SPECS.t5, SPECS.t6]) {
      expect(spec(rel).stimuli.flatMap((s: any) => s.graders.map((g: any) => g.type))).not.toContain('prompt');
    }
  });

  it('asks the same review question in T4, T5 and the judge, so the judge grades what was recorded', () => {
    const prompt = (rel: string): string => spec(rel).stimuli.find((s: any) => s.name === 'review-seeded-defect').prompt;
    expect(prompt(SPECS.t4)).toBe(prompt(SPECS.t5));
    expect(prompt(SPECS.judge)).toBe(prompt(SPECS.t5));
  });

  it.each(EXPERIMENTS)('%s declares one baseline, two variants, K = 5 and registry models only', (file) => {
    const doc = loadYaml(join(FIXTURE, 'evals/experiments', file));
    expect(Object.keys(doc.variants)).toHaveLength(2);
    expect(Object.keys(doc.variants)).toContain(doc.baseline);
    expect(doc.overrides.runs).toBe(5);
    const models = [doc.overrides.model, ...Object.values<any>(doc.variants).map((v) => v.overrides?.model)].filter(Boolean);
    expect(models.length).toBeGreaterThan(0);
    for (const model of models) expect(registryModels()).toContain(model);
    for (const pattern of doc.evals) expect(existsSync(resolve(join(FIXTURE, 'evals/experiments'), pattern)), pattern).toBe(true);
  });

  it.each(EXPERIMENTS)('%s: variant environment paths resolve from the experiment file, as Vally resolves them', (file) => {
    const doc = loadYaml(join(FIXTURE, 'evals/experiments', file));
    const base = join(FIXTURE, 'evals/experiments');
    for (const [name, variant] of Object.entries<any>(doc.variants)) {
      for (const f of variant.environment?.files ?? []) expect(existsSync(resolve(base, f.src)), `${name}: ${f.src}`).toBe(true);
      for (const s of variant.environment?.skills ?? []) expect(existsSync(resolve(base, s)), `${name}: ${s}`).toBe(true);
    }
  });
});

describe('lab27 recording inputs: scrub-recording.cjs makes a raw recording safe to commit (T2)', () => {
  const SCRUB = join(GRADERS, 'scrub-recording.cjs');
  // Assembled from fragments so this file never contains the host strings it plants.
  const DRIVE = 'C' + ':';
  const SLASH = '\\';
  const USER = 'some' + 'one';
  const HOST = 'build' + 'box-77';
  const repoRoot = [DRIVE, 'Use' + 'rs', USER, 'src', 'contoso'].join(SLASH);
  const trialDir = [DRIVE, 'eval-run', 'local', 'Temp', 'vally-eval-trial-Ab12Cd'].join(SLASH);
  const TOKEN = 'gh' + 'p_' + 'A'.repeat(36);
  const RUN_ID = '3f2b8c1e-5d4a-4b6c-9e8f-0a1b2c3d4e5f';
  const SESSION_ID = '9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d';

  function rawRecording(): string {
    const raw = scratch('lab27-scrub-raw-');
    const run = join(raw, 't5-agent', '2026-12-17T10-00-00-000Z');
    for (const variant of ['agent-baseline', 'agent-with-code-reviewer']) {
      mkdirSync(join(run, variant), { recursive: true });
      const record = {
        type: 'trial-result',
        runId: RUN_ID,
        evalFilePath: [repoRoot, 'labs', 'fixtures', 'lab27', 'evals', 'comparisons', 't5-agent', 'eval.yaml'].join(SLASH),
        variant,
        stimulus: 'review-seeded-defect',
        status: 'success',
        workspacePath: trialDir,
        trajectory: {
          id: SESSION_ID,
          workDir: trialDir,
          output: `Reviewed ${[trialDir, 'dotnet', 'StudentsController.cs'].join(SLASH)} on ${HOST} for ${USER}; token ${TOKEN}`,
          events: [],
          metrics: {},
        },
        gradeResult: { passed: true, score: 1, details: [] },
      };
      writeFileSync(join(run, variant, 'results.jsonl'), JSON.stringify(record) + '\n');
      writeFileSync(join(run, variant, 'run-summary.jsonl'), JSON.stringify({ type: 'experiment-run-summary', runId: RUN_ID }) + '\n');
    }
    writeFileSync(join(run, 'report.md'), `## Eval Results\n\nRun on ${HOST} from ${repoRoot}\n`);
    writeFileSync(join(run, 'otel-spans.jsonl'), '{"never":"copied"}\n');
    writeFileSync(join(raw, 't5-agent', 'compare.jsonl'), JSON.stringify({ type: 'comparison', runId: RUN_ID }) + '\n');
    return raw;
  }

  const scrubTo = (raw: string, out: string, extra: string[] = []) =>
    spawnSync(process.execPath, [SCRUB, '--from', raw, '--to', out, '--repo-root', repoRoot, '--user', USER, '--host', HOST, ...extra], { encoding: 'utf8' });
  const check = (dir: string) => spawnSync(process.execPath, [SCRUB, '--check', dir, '--user', USER, '--host', HOST], { encoding: 'utf8' });
  const allText = (dir: string): string =>
    ['t5-agent/agent-baseline/results.jsonl', 't5-agent/agent-with-code-reviewer/results.jsonl', 't5-agent/report.md', 't5-agent/compare.jsonl', 'provenance.json']
      .map((rel) => read(join(dir, rel)))
      .join('\n');

  it('copies the per-variant layout, drops the timestamp folder and never copies telemetry spans', () => {
    const out = join(scratch('lab27-scrub-out-'), 'recorded-live');
    const run = scrubTo(rawRecording(), out);
    expect(run.status, run.stderr).toBe(0);
    for (const rel of ['t5-agent/agent-baseline/results.jsonl', 't5-agent/agent-baseline/run-summary.jsonl', 't5-agent/report.md', 't5-agent/compare.jsonl', 'provenance.json']) {
      expect(existsSync(join(out, rel)), rel).toBe(true);
    }
    expect(existsSync(join(out, 't5-agent/otel-spans.jsonl'))).toBe(false);
  });

  it('removes host paths, the user and host names, tokens and raw identifiers, and keeps every line valid JSON', () => {
    const out = join(scratch('lab27-scrub-out-'), 'recorded-live');
    expect(scrubTo(rawRecording(), out).status).toBe(0);
    const text = allText(out);
    for (const leaked of [DRIVE + SLASH, USER, HOST, TOKEN, RUN_ID, SESSION_ID, 'vally-eval-trial-Ab12Cd']) expect(text).not.toContain(leaked);
    const record = JSON.parse(read(join(out, 't5-agent/agent-baseline/results.jsonl')).trim());
    expect(record.trajectory.workDir).toBe('/trial-workspace');
    expect(record.evalFilePath).toBe('/workspace/contoso-university/labs/fixtures/lab27/evals/comparisons/t5-agent/eval.yaml');
    expect(record.trajectory.output).toContain('/trial-workspace/dotnet/StudentsController.cs');
    const compare = JSON.parse(read(join(out, 't5-agent/compare.jsonl')).trim());
    expect(compare.runId).toBe(record.runId);
    expect(record.runId).toMatch(/^00000000-0000-4000-8000-\d{12}$/);
  });

  it('writes provenance with a SHA-256 digest of every copied file, and --check verifies them', () => {
    const out = join(scratch('lab27-scrub-out-'), 'recorded-live');
    const extra = join(scratch('lab27-scrub-extra-'), 'extra.json');
    writeFileSync(extra, JSON.stringify({ vallyCliVersion: '0.21.0', trialsPerStimulus: 5 }));
    expect(scrubTo(rawRecording(), out, ['--provenance', extra]).status).toBe(0);
    const provenance = JSON.parse(read(join(out, 'provenance.json')));
    expect(provenance).toMatchObject({ vallyCliVersion: '0.21.0', trialsPerStimulus: 5 });
    expect(Object.keys(provenance.fileDigests)).toContain('t5-agent/agent-baseline/results.jsonl');
    expect(check(out).status).toBe(0);

    writeFileSync(join(out, 't5-agent/compare.jsonl'), read(join(out, 't5-agent/compare.jsonl')) + '\n');
    const tampered = check(out);
    expect(tampered.status).toBe(1);
    expect(tampered.stdout + tampered.stderr).toMatch(/digest/i);
  });

  it('--check fails on a residual host path even when the digests are rewritten to match', () => {
    const out = join(scratch('lab27-scrub-out-'), 'recorded-live');
    expect(scrubTo(rawRecording(), out).status).toBe(0);
    const file = join(out, 't5-agent/report.md');
    writeFileSync(file, read(file) + `Leaked ${[DRIVE, 'work'].join(SLASH)}\n`);
    const result = check(out);
    expect(result.status).toBe(1);
    expect(result.stdout + result.stderr).toMatch(/drive path/i);
  });

  it('is idempotent: --check reports that scrubbing the scrubbed copy again would change nothing', () => {
    const first = join(scratch('lab27-scrub-out-'), 'recorded-live');
    expect(scrubTo(rawRecording(), first).status).toBe(0);
    const again = check(first);
    expect(again.status, again.stdout + again.stderr).toBe(0);
    expect(again.stdout).toMatch(/0 files would change/);
  });

  it('accepts a checkout whose line endings git turned into CRLF (core.autocrlf=true)', () => {
    const out = join(scratch('lab27-scrub-out-'), 'recorded-live');
    expect(scrubTo(rawRecording(), out).status).toBe(0);
    for (const rel of ['t5-agent/agent-baseline/results.jsonl', 't5-agent/report.md', 'provenance.json']) {
      const file = join(out, rel);
      writeFileSync(file, read(file).replace(/\n/g, '\r\n'));
    }
    const result = check(out);
    expect(result.status, result.stdout + result.stderr).toBe(0);
  });
});
