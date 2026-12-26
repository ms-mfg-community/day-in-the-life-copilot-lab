import { afterAll, describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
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
const RECORD_LIVE = join(FIXTURE, 'scripts/record-live.ps1');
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
const pwshAvailable = (): boolean =>
  spawnSync('pwsh', ['-NoProfile', '-NonInteractive', '-Command', 'exit 0'], { encoding: 'utf8' }).status === 0;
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

  it('passes a review that finds the defect without repeating the file the prompt named, unless it blames another controller', () => {
    const finding = '**Authorization bypass** — `DeleteConfirmed` (POST `Students/Delete/5`) is missing `[Authorize(Roles = "Admin")]`.';
    expect(gradeOutcome(trajectory([assistant(finding)]), review()).passed).toBe(true);
    expect(gradeOutcome(trajectory([assistant(`CoursesController.cs\n\n${finding}`)]), review()).passed).toBe(false);
  });

  it('records each verdict a newer grader changed, and leaves every other recorded grade as Vally wrote it', () => {
    const live = join(FIXTURES, 'recorded-live');
    const { currentOutcomeGraderVersion, currentGraderRegrade: regrade } = JSON.parse(read(join(live, 'provenance.json')));
    const rows = ['t4-models/model-haiku', 't4-models/model-sonnet', 't5-agent/agent-baseline', 't5-agent/agent-with-code-reviewer', 't6-skill/skill-baseline', 't6-skill/skill-with-dotnet-testing']
      .flatMap((variant) => read(join(live, variant, 'results.jsonl')).split('\n').filter(Boolean).map((line) => JSON.parse(line)))
      .filter((row) => row.type === 'trial-result');
    const regraded = rows.filter((row) => row.gradeResult.details.some((detail: any) => detail.metadata?.graderVersion));
    expect(regrade).toMatchObject({ trajectories: rows.length, changedVerdicts: regraded.length });
    expect(regraded.map(({ variant, stimulus, trialIndex, gradeResult }) => ({ variant, stimulus, trialIndex, to: gradeResult.passed ? 'pass' : 'fail' })))
      .toEqual(regrade.changes.map(({ variant, stimulus, trialIndex, to }: any) => ({ variant, stimulus, trialIndex, to })));
    expect(regraded.every((row) => row.gradeResult.details.some((detail: any) => detail.metadata?.graderVersion === currentOutcomeGraderVersion))).toBe(true);
    const compare = JSON.parse(read(join(live, 't4-models/compare.jsonl')).trim());
    const passed = (variant: string, stimulus: string, trialIndex: number) => rows.find((row) => row.variant === variant && row.stimulus === stimulus && row.trialIndex === trialIndex).gradeResult.passed;
    for (const { stimulusName, trials } of compare.stimuli) for (const trial of trials) {
      expect([trial.baselinePassed, trial.treatmentPassed]).toEqual([passed('model-haiku', stimulusName, trial.trialIndex), passed('model-sonnet', stimulusName, trial.trialIndex)]);
    }
  });

  it('reproduces all 70 frozen trial-result verdicts with each stimulus’s OUTCOME_CONFIG', () => {
    const live = join(FIXTURES, 'recorded-live');
    const specs = { 't4-models': SPECS.t4, 't5-agent': SPECS.t5, 't6-skill': SPECS.t6 };
    const files = Object.keys(specs).flatMap((experiment) =>
      readdirSync(join(live, experiment), { withFileTypes: true })
        .filter((variant) => variant.isDirectory() && existsSync(join(live, experiment, variant.name, 'results.jsonl')))
        .map((variant) => ({ experiment, file: join(live, experiment, variant.name, 'results.jsonl') })),
    );
    expect(files).toHaveLength(6);
    let trials = 0;
    for (const { experiment, file } of files) {
      const rel = specs[experiment as keyof typeof specs];
      for (const line of read(file).split('\n').filter(Boolean)) {
        const row = JSON.parse(line);
        if (row.type !== 'trial-result') continue;
        trials += 1;
        const config = outcomeConfig(rel, row.stimulus);
        const result = gradeOutcome(row.trajectory, config);
        expect(result.passed, `${experiment}/${row.variant}/${row.stimulus}/${row.trajectory.id}`).toBe(row.gradeResult.passed);
      }
    }
    expect(trials).toBe(70);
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
  // The plans are recorded evidence, so they may name a model that has been retired since.
  const registryModels = (): string[] => {
    const doc = loadYaml(join(ROOT, 'docs/_meta/registry.yaml'));
    return [...Object.values<any>(doc.models), doc.retired_models ?? []].flat().filter((v) => typeof v === 'string');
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
      expect(prompt.config.model).toBe('claude-haiku-5.5');
      expect(loadYaml(join(ROOT, 'docs/_meta/registry.yaml')).models.cheap).toContain(prompt.config.model);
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
  const { makeContext, scrubString } = require(SCRUB);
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
  const posixPaths = ['/tmp/operator-private/vally-eval-trial-Ab12Cd/Private.cs', '/srv/private-checkout/Controller.cs'];

  function rawRecording(root = repoRoot, sep = SLASH): string {
    const raw = scratch('lab27-scrub-raw-');
    const run = join(raw, 't5-agent', '2026-12-17T10-00-00-000Z');
    for (const variant of ['agent-baseline', 'agent-with-code-reviewer']) {
      mkdirSync(join(run, variant), { recursive: true });
      const record = {
        type: 'trial-result',
        runId: RUN_ID,
        evalFilePath: [root, 'labs', 'fixtures', 'lab27', 'evals', 'comparisons', 't5-agent', 'eval.yaml'].join(sep),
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
    writeFileSync(join(run, 'report.md'), `## Eval Results\n\nRun on ${HOST} from ${root}\n`);
    writeFileSync(join(run, 'otel-spans.jsonl'), '{"never":"copied"}\n');
    writeFileSync(join(raw, 't5-agent', 'compare.jsonl'), JSON.stringify({ type: 'comparison', runId: RUN_ID }) + '\n');
    return raw;
  }

  const scrubTo = (raw: string, out: string, extra: string[] = [], root = repoRoot) =>
    spawnSync(process.execPath, [SCRUB, '--from', raw, '--to', out, '--repo-root', root, '--user', USER, '--host', HOST, ...extra], { encoding: 'utf8' });
  const check = (dir: string, extra: string[] = []) =>
    spawnSync(process.execPath, [SCRUB, '--check', dir, '--user', USER, '--host', HOST, ...extra], { encoding: 'utf8' });
  const allText = (dir: string): string =>
    ['t5-agent/agent-baseline/results.jsonl', 't5-agent/agent-with-code-reviewer/results.jsonl', 't5-agent/report.md', 't5-agent/compare.jsonl', 'provenance.json']
      .map((rel) => read(join(dir, rel)))
      .join('\n');
  function refreshDigest(dir: string, rel: string): void {
    const file = join(dir, 'provenance.json');
    const provenance = JSON.parse(read(file));
    provenance.fileDigests[rel] = createHash('sha256').update(read(join(dir, rel))).digest('hex');
    writeFileSync(file, JSON.stringify(provenance, null, 2) + '\n');
  }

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

  it('maps a POSIX repository root as well as a Windows one, whichever OS runs the scrub', () => {
    const posixRoot = ['', 'ho' + 'me', USER, 'src', 'contoso'].join('/');
    const out = join(scratch('lab27-scrub-out-'), 'recorded-live');
    expect(scrubTo(rawRecording(posixRoot, '/'), out, [], posixRoot).status).toBe(0);
    const record = JSON.parse(read(join(out, 't5-agent/agent-baseline/results.jsonl')).trim());
    expect(record.evalFilePath).toBe('/workspace/contoso-university/labs/fixtures/lab27/evals/comparisons/t5-agent/eval.yaml');
    expect(read(join(out, 't5-agent/report.md'))).toContain('from /workspace/contoso-university');
  });

  it('scrubs POSIX host paths outside the home folders, including a trial and a file URL', () => {
    const ctx = makeContext({});
    expect(scrubString(posixPaths[0], ctx)).toBe('/trial-workspace/Private.cs');
    expect(scrubString(posixPaths[1], ctx)).toBe('<redacted-path>');
    expect(scrubString('file:///srv/private-checkout/a.cs', ctx)).toBe('file://<redacted-path>');
    expect(scrubString('cat /var/folders/ab/T/x.txt, then stop.', ctx)).toBe('cat <redacted-path>, then stop.');
    // A query value can hold a real host path, so it goes too: for this tool a damaged link is better than a leak.
    expect(scrubString('https://example.com/open?file=/usr/share/doc', ctx)).toBe('https://example.com/open?file=<redacted-path>');
  });

  it('maps configured POSIX roots to their placeholders and redacts siblings outside those roots', () => {
    const ctx = makeContext({ repoRoot: '/checkout/contoso', runRoot: '/scratch-disk/run-1' });
    const cases = [
      ['/checkout/contoso/labs/lab27.md', '/workspace/contoso-university/labs/lab27.md'],
      ['/scratch-disk/run-1/raw/x.jsonl', '/eval-run/raw/x.jsonl'],
      ['/checkout/other-project/secret.cs', '<redacted-path>'],
      ['/scratch-disk/other-run/secret.cs', '<redacted-path>'],
    ];
    for (const [path, expected] of cases) expect(scrubString(path, ctx)).toBe(expected);
  });

  it('preserves URLs, app routes, relative paths and approved placeholders, including with a configured workspace parent', () => {
    const ctx = makeContext({});
    for (const path of [
      'https://example.com/tmp/report.html', 'http://localhost:5180/opt/x', 'GET /Students/Delete/5',
      'https://example.com/' + 'ho' + 'me' + '/x', 'http://localhost:5180/' + 'Use' + 'rs' + '/x',
      '/uploads/test-file.pdf', '/Models/Student.cs', './tmp/build.log', '../var/x', 'src/tmp/file.ts',
      'a/' + 'ho' + 'me' + '/x',
      '/workspace/contoso-university/labs/x.md', '/trial-workspace/dotnet/A.cs', '/grading-workspace/x',
      '/eval-run/raw', '<redacted-path>', '~/tmp/x', 'a/usr/b',
    ]) expect(scrubString(path, ctx), path).toBe(path);
    const parent = makeContext({ repoRoot: '/workspace/other' });
    expect(scrubString('/workspace/contoso-university/labs/x.md', parent)).toBe('/workspace/contoso-university/labs/x.md');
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
    refreshDigest(out, 't5-agent/report.md');
    const result = check(out);
    expect(result.status).toBe(1);
    expect(result.stdout + result.stderr).toMatch(/drive path/i);
    expect(result.stdout + result.stderr).not.toMatch(/digest/i);
  });

  it('--check reports POSIX host paths even when the digests match', () => {
    const out = join(scratch('lab27-scrub-out-'), 'recorded-live');
    expect(scrubTo(rawRecording(), out).status).toBe(0);
    const file = join(out, 't5-agent/report.md');
    writeFileSync(file, read(file) + posixPaths.join('\n') + '\n');
    refreshDigest(out, 't5-agent/report.md');
    const result = check(out);
    expect(result.status).toBe(1);
    expect(result.stdout.match(/has a host path/g)).toHaveLength(2);
    expect(result.stdout).toMatch(/1 files would change/);
    expect(result.stdout + result.stderr).not.toMatch(/digest/i);
  });

  it('--check recognizes configured POSIX roots and their siblings when digests match', () => {
    const out = join(scratch('lab27-scrub-out-'), 'recorded-live');
    expect(scrubTo(rawRecording(), out).status).toBe(0);
    const file = join(out, 't5-agent/report.md');
    writeFileSync(file, read(file) + '/checkout/contoso/labs/lab27.md\n/scratch-disk/run-1/raw/x.jsonl\n/checkout/other-project/secret.cs\n');
    refreshDigest(out, 't5-agent/report.md');
    const result = check(out, ['--repo-root', '/checkout/contoso', '--run-root', '/scratch-disk/run-1']);
    expect(result.status).toBe(1);
    expect(result.stdout.match(/has a host path/g)).toHaveLength(3);
    expect(result.stdout).toMatch(/1 files would change/);
    expect(result.stdout + result.stderr).not.toMatch(/digest/i);
  });

  it('--check preserves approved paths when configured roots share their top-level folders', () => {
    const out = join(scratch('lab27-scrub-out-'), 'recorded-live');
    expect(scrubTo(rawRecording(), out).status).toBe(0);
    const result = check(out, ['--repo-root', '/workspace/other', '--run-root', '/trial-workspace/other']);
    expect(result.status, result.stdout + result.stderr).toBe(0);
    expect(result.stdout).toMatch(/0 files would change/);
  });

  it('passes both roots to --check in record-live.ps1', () => {
    const checkArgs = read(RECORD_LIVE).split('\n').find((line) => line.includes('$checkArgs ='));
    expect(checkArgs).toMatch(/"--repo-root",\s*\$RepoRoot,\s*"--run-root",\s*\$RunDir/);
  });

  it('still checks the frozen recording: 21 files and none would change', () => {
    const result = spawnSync(process.execPath, [SCRUB, '--check', join(FIXTURES, 'recorded-live')], { encoding: 'utf8' });
    expect(result.status, result.stdout + result.stderr).toBe(0);
    expect(result.stdout).toMatch(/OK \(21 files, 0 files would change\)/);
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

describe('lab27 recording inputs: free re-analysis of the frozen recording (T3, T7, T9)', () => {
  const LIVE = join(FIXTURES, 'recorded-live');
  const COST = join(GRADERS, 'eval-cost.cjs');
  const cost = require(COST);
  const lines = (file: string): any[] => read(file).trim().split('\n').filter(Boolean).map((line) => JSON.parse(line));

  it('prices only per-variant results, never duplicate judge inputs or compare records', () => {
    const analysis = cost.analyzeDirectory(LIVE);
    const trials = ['t4-models', 't5-agent', 't6-skill'].flatMap((experiment) =>
      ['model-haiku', 'model-sonnet', 'agent-baseline', 'agent-with-code-reviewer', 'skill-baseline', 'skill-with-dotnet-testing']
        .filter((variant) => existsSync(join(LIVE, experiment, variant, 'results.jsonl')))
        .flatMap((variant) => lines(join(LIVE, experiment, variant, 'results.jsonl'))),
    );
    const nano = trials.reduce((sum, trial) => sum + trial.trajectory.metrics.tokenUsage.cost.amount, 0);
    expect(analysis.trialCount).toBe(70);
    expect(analysis.pricedTrials).toBe(70);
    expect(analysis.totalNanoAiu).toBe(nano);
    expect(analysis.totalAic).toBeCloseTo(nano / 1e9, 8);
    expect(analysis.status).toBe('PASS');
    expect(cost.analyzeDirectory(LIVE, { maxAic: 1500 }).status).toBe('PASS');
    expect(cost.analyzeDirectory(LIVE, { maxAic: 5 }).status).toBe('FAIL');
    expect(analysis.judgeTokenUsage).toEqual({
      calls: 10, models: { 'claude-haiku-4.5': { inputTokens: 437422, outputTokens: 26922 } },
    });
  });

  it('returns per-variant and per-stimulus reliability, signed deltas and real routing evidence', () => {
    const analysis = cost.analyzeDirectory(LIVE);
    expect(analysis.variants.map((v: any) => v.variant)).toEqual([
      'model-haiku', 'model-sonnet', 'agent-baseline', 'agent-with-code-reviewer', 'skill-baseline', 'skill-with-dotnet-testing',
    ]);
    const by = Object.fromEntries(analysis.variants.map((v: any) => [v.variant, v]));
    expect(by['model-haiku']).toMatchObject({ passRate: 0.8, passAtK: 1, passPowK: 2 / 3, flakyStimuli: 1 });
    expect(by['model-sonnet']).toMatchObject({ passRate: 14 / 15, passAtK: 1, passPowK: 2 / 3, flakyStimuli: 1 });
    expect(by['agent-baseline'].routing).toMatchObject({ 'code-review': 1 });
    expect(by['agent-with-code-reviewer'].routing).toEqual({});
    expect(by['skill-with-dotnet-testing'].skillActivations).toMatchObject({ 'dotnet-testing': 3 });
    // In one more trial the agent read the skill as an ordinary file. Vally records no activation for that.
    expect(analysis.variants.map((v: any) => v.skillFilesOpened)).toEqual([{}, {}, {}, {}, {}, { 'dotnet-testing': 1 }]);
    expect(cost.renderReport(analysis, 'live')).toContain('skill-with-dotnet-testing | routing none | skills dotnet-testing:3 | opened as a file dotnet-testing:1\n');
    const skill = by['skill-with-dotnet-testing'];
    expect(skill.stimuli.find((s: any) => s.stimulus === 'write-details-xunit-tests')).toMatchObject({
      trialCount: 5, passedTrials: 3, passAtK: 1, passPowK: 0, flaky: true,
    });
    const delta = analysis.comparisons.find((c: any) => c.experiment === 't6-skill').deltas;
    expect(delta.passRate).toBeCloseTo(0.2);
    expect(delta.passPowK).toBe(0);
    expect(delta.meanRootOnlyAicPerTrial).toBeCloseTo(0.8395245, 6);
    expect(delta.aicPerPassingTrial).toBeCloseTo(-0.6794472916666665, 6);
    expect(delta.meanWallTimeMs).toBeCloseTo(2103.9, 6);
    expect(delta.meanTurns).toBeCloseTo(1.1, 6);
    expect(analysis.comparisons[0].deltas).toMatchObject({ passPowK: 0 });
  });

  it('decides the recorded comparisons per stimulus: good enough first, cost second', () => {
    const [models, agent, skill] = cost.analyzeDirectory(LIVE).comparisons;
    expect(models.adoption).toBe('decide per stimulus');
    expect(models.stimuli.map((s: any) => [s.stimulus, s.pick, s.reason])).toEqual([
      ['negative-direct-read-csproj', 'model-haiku', 'both pass every trial, and it costs less'],
      ['review-seeded-defect', 'model-haiku', 'both pass every trial, and it costs less'],
      ['write-details-xunit-tests', 'model-sonnet', 'neither passes every trial, and it passes more'],
    ]);
    const lookup = models.stimuli[0];
    expect([lookup.baseline.passed, lookup.baseline.trials, lookup.treatment.passed, lookup.treatment.trials]).toEqual([5, 5, 5, 5]);
    expect([lookup.baseline.aic, lookup.treatment.aic].map((aic: number) => aic.toFixed(2))).toEqual(['1.19', '3.81']);
    expect(agent.adoption).toBe('no evidence of value-add (profile not dispatched)');
    expect(skill.adoption).toBe('keep: passes more on write-details-xunit-tests, and less on none');
    expect(cost.renderReport(cost.analyzeDirectory(LIVE), 'live')).toContain(
      't4-models | write-details-xunit-tests | model-haiku 2/5 at 6.08 AIC | model-sonnet 4/5 at 10.95 AIC | model-sonnet: neither passes every trial, and it passes more');
  });

  it('counts a saved unit-test answer as usable only when its tests pass and its trial passes', () => {
    const { savedAnswers } = require(join(FIXTURES, '../../scripts/run-recorded-tests.cjs'));
    const ran = JSON.parse(read(join(LIVE, 'ran-tests.json')));
    const key = (a: any) => [a.variant, a.trial, a.sha256];
    expect(ran.answers.map(key), 'ran-tests.json describes the saved answers').toEqual(savedAnswers().map(key));

    const analysis = cost.analyzeDirectory(LIVE);
    expect(analysis.ranTests.map((r: any) => [r.variant, r.working, r.usable, r.trials])).toEqual([
      ['model-haiku', 3, 1, 5], ['model-sonnet', 5, 4, 5], ['skill-baseline', 1, 0, 5], ['skill-with-dotnet-testing', 2, 2, 5],
    ]);
    expect(analysis.ranTests.map((r: any) => r.aicPerUsable && r.aicPerUsable.toFixed(2))).toEqual(['30.39', '13.69', null, '14.08']);
    expect(cost.renderReport(analysis, 'live')).toContain('model-haiku | tests pass 3/5 | usable 1/5 | AIC per usable answer 30.39');
    expect(cost.renderReport(analysis, 'live')).toContain('skill-baseline | tests pass 1/5 | usable 0/5 | AIC per usable answer n/a');
  });

  it('handles a single experiment results file and a prompt grader file without charging copied agent trajectories', () => {
    const file = join(LIVE, 't5-agent', 'agent-baseline', 'results.jsonl');
    const single = cost.analyzeResultsJsonl(read(file));
    expect(single.variants[0]).toMatchObject({ variant: 'agent-baseline', trialCount: 10, passRate: 1 });
    expect(single.judgeTokenUsage).toBeNull();
    const judged = cost.analyzeResultsJsonl(read(join(LIVE, 't5-agent', 'prompt-grade.jsonl')));
    expect(judged.trialCount).toBe(0);
    expect(judged.totalAic).toBe(0);
    expect(judged.judgeTokenUsage).toMatchObject({ calls: 10, models: { 'claude-haiku-4.5': { inputTokens: 437422, outputTokens: 26922 } } });
    const comparison = cost.analyzeResultsJsonl(read(join(LIVE, 't4-models', 'compare.jsonl')));
    expect(comparison.judgeTokenUsage).toBeNull();
    const report = cost.renderReport(comparison, 'compare.jsonl');
    expect(report).toContain('Judge token usage: not recorded in artifact');
    expect(report).toContain('LLM-judge usage is excluded from agent root-only AIC');
  });

  it('reads inline prompt usage in ordinary trial-result records without charging the judge or losing agent pricing', () => {
    const agent = lines(join(LIVE, 't5-agent', 'agent-baseline', 'results.jsonl'))[0];
    const judged = lines(join(LIVE, 't5-agent', 'prompt-grade.jsonl'))[0];
    const detail = judged.gradeResult.details[0];
    const trial = {
      ...agent,
      gradeResult: { ...agent.gradeResult, details: [agent.gradeResult.details[0], detail] },
    };
    const report = cost.analyzeResultsJsonl(JSON.stringify(trial) + '\n{"type":"run-summary"}');

    expect(report.trialCount).toBe(1);
    expect(report.totalNanoAiu).toBe(agent.trajectory.metrics.tokenUsage.cost.amount);
    expect(report.judgeTokenUsage).toEqual({
      calls: 1, models: { 'claude-haiku-4.5': { inputTokens: 40946, outputTokens: 2271 } },
    });
    expect(report.judgeCalls.promptGradeRecords).toBe(1);
    expect(report.promptJudgeScores).toMatchObject([{ variant: 'agent-baseline', scores: [detail.score] }]);
    expect(cost.renderReport(report, 'results.jsonl')).toContain('40946 input tokens | 2271 output tokens');
    expect(cost.renderReport(report, 'results.jsonl')).not.toContain('Judge token usage: not recorded in artifact');
  });

  it('keeps judge usage and pricing tied to their directory file roles', () => {
    const dir = scratch('lab27-cost-roles-');
    const agent = lines(join(LIVE, 't5-agent', 'agent-baseline', 'results.jsonl'))[0];
    const prompt = lines(join(LIVE, 't5-agent', 'prompt-grade.jsonl'))[0];
    const write = (name: string, record: object) => writeFileSync(join(dir, name), JSON.stringify(record) + '\n');
    const priced = agent.trajectory.metrics.tokenUsage.cost.amount;
    write('results.jsonl', agent);
    write('review-trajectories.jsonl', agent);
    write('run-summary.jsonl', { ...agent, gradeResult: prompt.gradeResult });
    write('compare.jsonl', { type: 'comparison', gradeResult: prompt.gradeResult });
    expect(cost.analyzeDirectory(dir)).toMatchObject({ trialCount: 1, totalNanoAiu: priced, judgeTokenUsage: null });
    write('prompt-grade.jsonl', prompt);
    expect(cost.analyzeDirectory(dir)).toMatchObject({
      trialCount: 1, totalNanoAiu: priced, judgeTokenUsage: { calls: 1 },
    });
  });

  it('does not merge identically named variants from different experiments', () => {
    const trial = (experiment: string) => JSON.stringify({
      type: 'trial-result', variant: 'baseline', experiment: { name: experiment, baseline: 'baseline', variant: 'baseline' },
      stimulus: 'same', gradeResult: { passed: true }, trajectory: { events: [], metrics: {} },
    });
    const analysis = cost.analyzeResultsJsonl(`${trial('lab27-first')}\n${trial('lab27-second')}`);
    expect(analysis.variants.map((v: any) => [v.experiment, v.variant, v.trialCount])).toEqual([
      ['first', 'baseline', 1], ['second', 'baseline', 1],
    ]);
  });

  it('puts quality before cost when it picks a model for a stimulus', () => {
    const rows = (variant: string, passes: boolean[], aic: number | null) => passes.map((passed) => JSON.stringify({
      type: 'trial-result', variant, model: `model-of-${variant}`, experiment: { name: 'lab27-pick', baseline: 'big', variant },
      stimulus: 'job', gradeResult: { passed },
      trajectory: { events: [], metrics: aic === null ? {} : { tokenUsage: { cost: { provider: 'github-copilot', unit: 'nano-aiu', amount: aic * 1e9 } } } },
    }));
    const pick = (big: boolean[], bigAic: number, small: boolean[], smallAic: number | null) => {
      const { stimuli: [job], adoption } = cost.analyzeResultsJsonl([...rows('big', big, bigAic), ...rows('small', small, smallAic)].join('\n')).comparisons[0];
      expect(adoption).toBe('decide per stimulus');
      return [job.pick, job.reason];
    };
    const all = [true, true]; const some = [true, false]; const none = [false, false];
    expect(pick(all, 9, all, 3)).toEqual(['small', 'both pass every trial, and it costs less']);
    expect(pick(all, 9, some, 3), 'a saving never buys a worse answer').toEqual(['big', 'only it passes every trial']);
    expect(pick(some, 9, none, 3)).toEqual(['big', 'neither passes every trial, and it passes more']);
    expect(pick(some, 9, some, 3)).toEqual(['small', 'neither passes every trial; it passes as often and costs less']);
    expect(pick(all, 3, all, 3)).toEqual([null, 'no difference in passes or cost']);
    expect(pick(all, 9, all, null), 'an unknown cost is not a low one').toEqual([null, 'passes as often; cost unknown']);
    expect(cost.analyzeResultsJsonl(rows('big', all, 9).join('\n')).comparisons[0]).toMatchObject({ treatment: null, adoption: null, stimuli: [] });
  });

  it('decides nothing about a job that only one variant ran', () => {
    const trials = (variant: string, without = '') => lines(join(LIVE, variant, 'results.jsonl')).filter((t) => t.stimulus !== without);
    const analyze = (...rows: any[][]) => cost.analyzeResultsJsonl(rows.flat().map((row) => JSON.stringify(row)).join('\n'));
    const skill = analyze(trials('t6-skill/skill-baseline'), trials('t6-skill/skill-with-dotnet-testing', 'negative-ef-core-question'));
    expect(skill.comparisons[0].adoption).toBe('undecided: only one variant ran negative-ef-core-question');

    const models = analyze(trials('t4-models/model-haiku'), trials('t4-models/model-sonnet', 'negative-direct-read-csproj'));
    expect(models.comparisons[0].stimuli[0]).toMatchObject({ stimulus: 'negative-direct-read-csproj', treatment: null, pick: null });
    expect(cost.renderReport(models, 'partial')).toContain('negative-direct-read-csproj | model-haiku 5/5 at 1.19 AIC | model-sonnet not run | only model-haiku ran it');
  });

  it('does not report skill value-add when the treatment skill never activates', () => {
    const trial = (variant: string, activated: boolean, amount: number) => JSON.stringify({
      type: 'trial-result',
      variant,
      experiment: { name: 'lab27-skill-control', baseline: 'skill-baseline', variant },
      stimulus: 'p0-control',
      gradeResult: { passed: true },
      trajectory: {
        events: activated ? [{ type: 'skill_activation', data: { name: 'dotnet-testing' } }] : [],
        stimulus: { tags: { priority: 'p0' } },
        metrics: { tokenUsage: { cost: { provider: 'github-copilot', unit: 'nano-aiu', amount } } },
      },
    });
    const unactivated = cost.analyzeResultsJsonl([
      trial('skill-baseline', false, 1_000_000_000),
      trial('skill-with-dotnet-testing', false, 500_000_000),
    ].join('\n')).comparisons[0];
    expect(unactivated).toMatchObject({ adoption: 'no evidence of value-add (skill not activated)' });

    const activated = cost.analyzeResultsJsonl([
      trial('skill-baseline', false, 1_000_000_000),
      trial('skill-with-dotnet-testing', true, 500_000_000),
    ].join('\n')).comparisons[0];
    expect(activated).toMatchObject({ adoption: 'keep: passes as often and costs less', p0Delta: 0 });

  });

  it('counts a skill as read when a tool returned its text, not when a call only names the file', () => {
    const skill = (name: string) => `---\r\nname: ${name}\r\ndescription: x\r\n---\r\n# Rules`;
    const opened = (args: object, content: string, toolName = 'powershell', success = true) => cost.analyzeResultsJsonl(JSON.stringify({
      type: 'trial-result', variant: 'skill-with-dotnet-testing', stimulus: 'job', gradeResult: { passed: true },
      experiment: { name: 'lab27-read', baseline: 'skill-baseline', variant: 'skill-with-dotnet-testing' },
      trajectory: { metrics: {}, events: [
        { type: 'tool_call', data: { toolName, toolCallId: 'a', arguments: args } },
        { type: 'tool_result', data: { toolName, toolCallId: 'a', success, result: { content } } },
      ] },
    })).variants[0].skillFilesOpened;
    const file = '.github/skills/dotnet-testing/SKILL.md';
    const read = { 'dotnet-testing': 1 };
    expect(opened({ path: file }, skill('dotnet-testing'), 'view')).toEqual(read);
    expect(opened({ path: file, view_range: [19, 40] }, 'Name every test like this:', 'view'), 'a part of the file').toEqual(read);
    expect(opened({ path: file }, 'Path does not exist', 'view', false), 'a view that failed').toEqual({});
    expect(opened({ command: `cat -n ${file}` }, '     1\t---\n     2\tname: dotnet-testing'), 'with line numbers').toEqual(read);
    expect(opened({ command: `Get-Content -Raw '${file.toLowerCase()}'` }, skill('dotnet-testing')), 'another spelling of the path').toEqual(read);
    expect(opened({ command: 'cat .github/skills/*/SKILL.md' }, `${skill('dotnet-testing')}\n${skill('lab-studio-sync')}`)).toEqual({ ...read, 'lab-studio-sync': 1 });
    expect(opened({ command: `Get-Content .github\\skills\\lab-studio-sync\\SKILL.md, ${file}` }, `${skill('lab-studio-sync')}\n${skill('dotnet-testing')}`))
      .toEqual({ 'lab-studio-sync': 1, 'dotnet-testing': 1 });
    expect(opened({ pattern: file }, file, 'glob'), 'a listing').toEqual({});
    expect(opened({ command: `Get-Item ${file} | % { 'name: ' + $_.Directory.Name }` }, 'name: dotnet-testing'), 'an inventory').toEqual({});
    expect(opened({ command: `cat ${file}` }, 'cat: Permission denied'), 'an error').toEqual({});
  });

  it.skipIf(!pwshAvailable() && process.env.CI !== 'true')('records-live reserves judge retries and rejects failed or incomplete experiment results', () => {
    const escapedPath = RECORD_LIVE.replace(/'/g, "''");
    const command = [
      `$scriptPath = '${escapedPath}'`,
      '$tokens = $null; $parseErrors = $null',
      '$ast = [System.Management.Automation.Language.Parser]::ParseFile($scriptPath, [ref]$tokens, [ref]$parseErrors)',
      'if ($parseErrors.Count -gt 0) { throw ($parseErrors | ForEach-Object Message) -join "; " }',
      '$names = @("Get-WorstCaseJudgeCallCount", "Assert-ExperimentComplete")',
      'foreach ($name in $names) {',
      '  $fn = @($ast.FindAll({ param($node) $node -is [System.Management.Automation.Language.FunctionDefinitionAst] -and $node.Name -eq $name }, $true))[0]',
      '  if (-not $fn) { throw "missing function: $name" }',
      '  . ([ScriptBlock]::Create($fn.Extent.Text))',
      '}',
      '$worst = Get-WorstCaseJudgeCallCount 10 30',
      'if ($worst -ne 100) { throw "wrong worst-case count: $worst" }',
      'Assert-ExperimentComplete "complete" 0 20 20',
      '$failed = $false',
      'try { Assert-ExperimentComplete "failed" 7 20 20 } catch { $failed = $true }',
      'if (-not $failed) { throw "failed exit was accepted" }',
      '$incomplete = $false',
      'try { Assert-ExperimentComplete "partial" 0 19 20 } catch { $incomplete = $true }',
      'if (-not $incomplete) { throw "incomplete trial count was accepted" }',
      'Write-Output "behavioral guards OK"',
    ].join('; ');
    const run = spawnSync('pwsh', ['-NoProfile', '-NonInteractive', '-Command', command], { encoding: 'utf8' });
    expect(run.status, run.stderr).toBe(0);
    expect(run.stdout).toContain('behavioral guards OK');
  });
});
