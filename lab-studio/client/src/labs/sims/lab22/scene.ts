import {
  CORE_DIR,
  CORE_TEXT,
  CORE_TOKEN,
  EXTENSION,
  GOVERNANCE_TEXT,
  OVERRIDES_DIR,
  PLAN_WRAPPER,
  PRESET,
  PRESET_TEMPLATES,
  SPEC_TEXT,
  extensionText,
  overrideText,
  type TemplateName,
} from "./fixture.js";
import { orderOf, resolveLayers, type Layer, type Resolution } from "./resolve.js";

/**
 * What the composition explorer is showing, and the moves a learner can make. Pure: the component only renders a Scene and
 * hands each click to `reduce`.
 *
 * Two copies of the plan wrapper exist, as in the real lab. The source is the fixture a learner edits; `preset add --dev`
 * copies it into the project, and `preset resolve` reads that installed copy. So editing the source changes nothing until
 * the preset is reinstalled (there is no --force, so that is a remove and an add).
 */

export type LayerName = "preset" | "extension" | "override";
export type LayerSwitches = Readonly<Record<LayerName, boolean>>;
export type TasksStrategy = "append" | "prepend";

export interface Scene {
  readonly template: TemplateName;
  /** Which layers are present for each template. A layer switched on for one template stays off for the others. */
  readonly layers: Readonly<Record<TemplateName, LayerSwitches>>;
  /** How the preset's governance fragment composes onto tasks-template: as shipped (append), or the fourth strategy. */
  readonly tasksStrategy: TasksStrategy;
  /** The source wrapper, labs/fixtures/lab22/contoso-sdd/templates/plan-template.md, still has its {CORE_TEMPLATE}. */
  readonly sourceHasToken: boolean;
  /** The installed copy, .specify/presets/contoso-sdd/templates/plan-template.md, still has its {CORE_TEMPLATE}. */
  readonly installedHasToken: boolean;
  /**
   * The learner has been shown the broken wrap: plan-template resolved with the wrap's warnings and an empty preview. The break
   * is seen on screen, not made by a move. A wrapper nothing reads (the preset off, or a project override above it) can be
   * copied in broken and the result does not change, so that is not the break, seen.
   */
  readonly sawBrokenInstall: boolean;
  /**
   * The learner has also seen the repaired plan-template resolve cleanly after seeing the break: a restore+reinstall done while
   * Fixture preset is off or Project override is on never shows gate → base → sign-off, so completion waits until it is shown.
   */
  readonly sawRepairedInstall: boolean;
}

export type Action =
  | { readonly type: "select"; readonly template: TemplateName }
  | { readonly type: "toggle"; readonly layer: LayerName }
  | { readonly type: "strategy"; readonly strategy: TasksStrategy }
  | { readonly type: "edit-source" }
  | { readonly type: "restore-source" }
  | { readonly type: "reinstall" };

/** What a learner meets first: the fixture preset installed everywhere, no extension and no override. */
const PRESET_ONLY: LayerSwitches = { preset: true, extension: false, override: false };

export const initialScene: Scene = {
  template: "plan-template",
  layers: { "spec-template": PRESET_ONLY, "plan-template": PRESET_ONLY, "tasks-template": PRESET_ONLY },
  tasksStrategy: "append",
  sourceHasToken: true,
  installedHasToken: true,
  sawBrokenInstall: false,
  sawRepairedInstall: false,
};

export const LAYER_LABELS: Readonly<Record<LayerName, string>> = {
  preset: "Fixture preset",
  extension: "Illustrative extension",
  override: "Project override",
};

/** The three drill moves all happen on the plan wrapper, so they bring plan-template into view. */
const PLAN = "plan-template" as const;

function toggled(scene: Scene, layer: LayerName): Scene {
  const here = scene.layers[scene.template];
  return {
    ...scene,
    layers: { ...scene.layers, [scene.template]: { ...here, [layer]: !here[layer] } },
  };
}

function applyMove(scene: Scene, action: Action): Scene {
  switch (action.type) {
    case "select":
      return { ...scene, template: action.template };
    case "toggle":
      return toggled(scene, action.layer);
    case "strategy":
      return { ...scene, tasksStrategy: action.strategy };
    case "edit-source":
      return { ...scene, template: PLAN, sourceHasToken: false };
    case "restore-source":
      return { ...scene, template: PLAN, sourceHasToken: true };
    case "reinstall":
      return { ...scene, template: PLAN, installedHasToken: scene.sourceHasToken };
  }
}

/** True when the result panel currently shows plan-template cleanly composing the preset's wrap layer. */
const planReadsWrap = (resolution: Resolution): boolean =>
  resolution.template === PLAN &&
  resolution.warnings.length === 0 &&
  resolution.segments !== null &&
  resolution.chain.some((entry) => entry.role === "wrap");

/**
 * A move, and then what it leaves on screen. `sawBrokenInstall` and `sawRepairedInstall` follow the result panel, not the move:
 * the break is counted only when plan-template resolves with the wrap's warnings on screen, and the repair is counted only when
 * plan-template later resolves cleanly through the wrap layer on screen. Masking either with Project override or Fixture preset
 * off holds the step until the learner reveals the real outcome.
 */
export function reduce(scene: Scene, action: Action): Scene {
  const next = applyMove(scene, action);
  const resolution = resolveScene(next);
  const sawBrokenInstall = next.sawBrokenInstall || resolution.warnings.length > 0;
  const sawRepairedInstall =
    next.sawRepairedInstall || (sawBrokenInstall && next.installedHasToken && planReadsWrap(resolution));
  return sawBrokenInstall === next.sawBrokenInstall && sawRepairedInstall === next.sawRepairedInstall
    ? next
    : { ...next, sawBrokenInstall, sawRepairedInstall };
}

// ── the layers a scene puts in the stack ───────────────────────────────────────

const without = (text: string, token: string): string => text.split(token).join("");

function presetLayer(scene: Scene, template: TemplateName): Layer {
  const entry = PRESET_TEMPLATES[template];
  const common = {
    source: PRESET.source,
    file: `${PRESET.installedDir}/${entry.file}`,
    illustrative: false,
    schematic: false,
  } as const;
  switch (template) {
    case "spec-template":
      return { ...common, strategy: entry.strategy, text: SPEC_TEXT, names: { whole: "replacement" } };
    case "plan-template":
      return {
        ...common,
        strategy: entry.strategy,
        text: scene.installedHasToken ? PLAN_WRAPPER : without(PLAN_WRAPPER, CORE_TOKEN),
        names: { whole: "wrapper", before: "gate", after: "sign-off" },
      };
    case "tasks-template":
      return { ...common, strategy: scene.tasksStrategy, text: GOVERNANCE_TEXT, names: { whole: "governance" } };
  }
}

const overrideLayer = (template: TemplateName): Layer => ({
  source: "project override",
  file: `${OVERRIDES_DIR}/${template}.md`,
  strategy: "replace",
  text: overrideText(template),
  names: { whole: "override" },
  illustrative: true,
  schematic: true,
});

const extensionLayer = (template: TemplateName): Layer => ({
  source: EXTENSION.source,
  file: `${EXTENSION.dir}/templates/${template}.md`,
  strategy: "replace",
  text: extensionText(template),
  names: { whole: "extension" },
  illustrative: true,
  schematic: true,
});

const coreLayer = (template: TemplateName): Layer => ({
  source: "core",
  file: `${CORE_DIR}/${template}.md`,
  strategy: "replace",
  text: CORE_TEXT[template],
  names: { whole: "base" },
  illustrative: false,
  schematic: true,
});

/** The stack for one template, highest priority first: project override, installed presets, installed extensions, core. */
export function layersFor(scene: Scene, template: TemplateName = scene.template): readonly Layer[] {
  const on = scene.layers[template];
  return [
    ...(on.override ? [overrideLayer(template)] : []),
    ...(on.preset ? [presetLayer(scene, template)] : []),
    ...(on.extension ? [extensionLayer(template)] : []),
    coreLayer(template),
  ];
}

/** What `specify preset resolve` would show for the template in view. */
export const resolveScene = (scene: Scene): Resolution => resolveLayers(scene.template, layersFor(scene));

// ── the drill: break, reinstall, restore, reinstall ───────────────────────────

/** The drill is done once the learner has seen the broken wrap and has since seen a repaired wrap compose cleanly. */
export const cycleComplete = (scene: Scene): boolean =>
  scene.sawBrokenInstall && scene.installedHasToken && scene.sawRepairedInstall;

export const DRILL_STEPS = [
  "Edit the source wrapper",
  "Reinstall",
  "Inspect the result, then restore the token",
  "Reinstall",
] as const;

export const SHOW_BREAK_STEP = "Show the break on plan-template";
export const SHOW_REPAIR_STEP = "Show the repaired plan";
export const BROKEN_RESULT_SUMMARY = "Same chain. Two warnings. No composed output.";

/**
 * The installed wrapper has lost its token and nothing on screen shows it, because plan-template does not read it: the fixture
 * preset is off for plan-template, or a project override sits above it. It does not depend on which template is in view, as
 * the drill is always on screen.
 */
export const breakHidden = (scene: Scene): boolean =>
  !scene.installedHasToken && resolveLayers(PLAN, layersFor(scene, PLAN)).warnings.length === 0;

/** The installed wrapper is broken and plan-template is actively reading it, so the two warnings and empty preview apply. */
export const breakShown = (scene: Scene): boolean => !scene.installedHasToken && !breakHidden(scene);

/** The learner saw the break and reinstalled a good wrapper, but a layer switch is still hiding the repaired plan. */
export const repairHidden = (scene: Scene): boolean =>
  scene.sawBrokenInstall && scene.installedHasToken && !scene.sawRepairedInstall;

/** True while an unseen broken install is masked by layer switches, so the next action must reveal it before restoring. */
const needsUnmask = (scene: Scene): boolean => breakHidden(scene) && !scene.sawBrokenInstall;

/**
 * How far along the drill the files are: 0 when both copies are good and no break has been seen, 1 once the source is edited,
 * 2 once a reinstall has copied the edit in (or while an unseen break is masked by layer switches), 3 once the source is
 * restored after the break is visible (or while a repaired wrapper is masked by layer switches), 4 once the repaired plan has
 * been shown on screen. It is the next step to do, so it equals DRILL_STEPS.length when there is none.
 */
export function drillStage(scene: Scene): 0 | 1 | 2 | 3 | 4 {
  if (!scene.installedHasToken) {
    if (needsUnmask(scene)) return 2;
    return scene.sourceHasToken ? 3 : 2;
  }
  if (!scene.sourceHasToken) return 1;
  if (repairHidden(scene)) return 3;
  return scene.sawRepairedInstall ? 4 : 0;
}

/** The four checklist labels for the current scene, adapting step 3 or 4 when a layer switch hides the break or repair. */
export function drillLabels(scene: Scene): readonly [string, string, string, string] {
  if (needsUnmask(scene)) return [DRILL_STEPS[0], DRILL_STEPS[1], SHOW_BREAK_STEP, DRILL_STEPS[3]];
  if (repairHidden(scene)) return [DRILL_STEPS[0], DRILL_STEPS[1], DRILL_STEPS[2], SHOW_REPAIR_STEP];
  return DRILL_STEPS;
}

/** Why a broken or repaired wrapper changed nothing, and what to switch, for the drill panel and for a screen reader. */
export const HIDDEN_BREAK_NOTE =
  `Plan-template is not reading the broken wrapper. Turn ${LAYER_LABELS.preset} on and ${LAYER_LABELS.override} off.`;
export const HIDDEN_REPAIR_NOTE =
  `Wrapper repaired, but plan-template is not reading it. Turn ${LAYER_LABELS.preset} on and ${LAYER_LABELS.override} off.`;

// ── what a screen reader is told ───────────────────────────────────────────────

function outcome(resolution: Resolution): string {
  const head = `${resolution.template}: top layer from ${resolution.topSource}.`;
  if (resolution.segments === null) {
    return `${head} The chain still lists ${resolution.chain.length} layers, but the wrapper cannot compose: ${resolution.warnings.length} warnings, and the composed preview is empty.`;
  }
  const order = orderOf(resolution.segments);
  if (order) return `${head} Composed order: ${order}.`;
  return resolution.chain[0]?.role === "replace"
    ? `${head} It replaces every layer below it.`
    : `${head} Only core contributes.`;
}

function actionNote(prev: Scene, next: Scene, action: Action): string {
  switch (action.type) {
    case "select":
      return "";
    case "toggle":
      return `${LAYER_LABELS[action.layer]} ${next.layers[next.template][action.layer] ? "on" : "off"} for ${next.template}.`;
    case "strategy":
      return `The governance fragment is now ${action.strategy === "append" ? "appended after" : "prepended before"} the base.`;
    case "edit-source":
      return `Source wrapper edited: ${CORE_TOKEN} removed. The installed copy is unchanged.`;
    case "restore-source":
      return `Source wrapper restored.${next.installedHasToken ? "" : " The installed copy is still broken until you reinstall."}`;
    case "reinstall":
      return "Reinstalled: the installed copy now matches the source.";
  }
}

/**
 * The sentence announced after a move: what was done, whether the drill just finished, what the template now resolves to, and,
 * the moment a broken or repaired wrapper becomes one nothing reads, why the result hides it.
 */
export function announcement(prev: Scene, next: Scene, action: Action): string {
  const finished = cycleComplete(next) && !cycleComplete(prev) ? "Drill finished." : "";
  const hidden = breakHidden(next) && !breakHidden(prev)
    ? HIDDEN_BREAK_NOTE
    : repairHidden(next) && !repairHidden(prev)
      ? HIDDEN_REPAIR_NOTE
      : "";
  return [actionNote(prev, next, action), finished, outcome(resolveScene(next)), hidden].filter(Boolean).join(" ");
}
