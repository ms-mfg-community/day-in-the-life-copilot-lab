import {
  BROKEN_COPY_ADD,
  COMMAND_NAMES,
  EPIC_NAME_LINE,
  EXTENSION_ADD,
  EXTENSION_ID,
  EXTENSION_LIST,
  MANIFEST_EXCERPT,
  NODE_FACTS,
  OVERLAY_INSTALLED_AT,
  SHORT_EPIC_NAME,
} from "./fixture-declare.js";
import { FIXTURE_OVERLAY, type Operation } from "./fixture-overlay.js";
import { OVERLAY_SOURCE, STEPS, WORKFLOW_ID } from "./fixture.js";
import { BASE_STEP_IDS, checkAdd, checkResolve, resolveOrder, type StageResult } from "./overlay.js";

/**
 * Lab 23's declare-then-place map as a pure state machine (spec B1). The learner declares the stages first: they try
 * `specify extension add --dev` with the manifest's real command name or with the shortened `speckit.contoso.epic`, and the
 * shortened one is refused at install with the lab's namespace error. Only once the extension is added can they add the overlay,
 * and only once the overlay is added can they resolve it. Resolving turns the map from the six base steps into the ten the lab
 * lists, each labelled base, overlay or gate, and ends the step. The component renders what these functions decide.
 *
 * Every transition either returns the state it was given (the action does not apply right now) or a new state: nothing here
 * mutates its input. `seq` counts the accepted actions, so a view can tell that one just happened.
 */

export type EpicName = "fixture" | "shortened";

/** What one press of Try specify extension add --dev printed. */
export interface Attempt {
  readonly ok: boolean;
  /** The commands typed (beginning "$ ") and what they printed. */
  readonly output: readonly string[];
  /** One sentence under the output, from the lab, about why it printed that. */
  readonly note: string | null;
}

export interface DeclareState {
  /** Which command name the manifest's epic line carries. */
  readonly epicName: EpicName;
  /** The extension has been added at least once. A later refused copy does not undo that. */
  readonly installed: boolean;
  readonly attempt: Attempt | null;
  /** What `specify workflow overlay add` printed, once the overlay was added. */
  readonly add: StageResult | null;
  /** What `specify workflow resolve speckit` printed, once the overlay was resolved. */
  readonly resolve: StageResult | null;
  readonly seq: number;
  readonly lastAction: string;
  /** What the last action did, in words. The view announces it. */
  readonly notice: string;
}

export type DeclareAction =
  | { type: "shorten" }
  | { type: "restore" }
  | { type: "try-extension" }
  | { type: "add-overlay" }
  | { type: "resolve" };

export function initialState(): DeclareState {
  return {
    epicName: "fixture",
    installed: false,
    attempt: null,
    add: null,
    resolve: null,
    seq: 0,
    lastAction: "",
    notice: "",
  };
}

// ── what the learner can do now ────────────────────────────────────────────────

export const canShorten = (state: DeclareState): boolean => state.epicName === "fixture";
export const canRestore = (state: DeclareState): boolean => state.epicName === "shortened";
/** Declare, then place: the overlay is added once the extension is. */
export const canAddOverlay = (state: DeclareState): boolean => state.installed && state.add === null;
export const canResolve = (state: DeclareState): boolean => state.add?.ok === true && state.resolve === null;
export const isResolved = (state: DeclareState): boolean => state.resolve?.ok === true;

/** What the place card says to do next. The order is declare, add, resolve. */
export function placeHint(state: DeclareState): string {
  if (isResolved(state)) return "Resolved: the map above now lists all ten steps.";
  if (canResolve(state)) return "Next: Resolve.";
  if (canAddOverlay(state)) return "Next: Add overlay.";
  return "Declare first: Add overlay opens once the extension is added.";
}

// ── the manifest the learner is trying to add ──────────────────────────────────

/** The command names the manifest declares now: the shortened name stands in for the first. */
const commandNames = (state: DeclareState): string[] =>
  COMMAND_NAMES.map((name, index) => (index === 0 && state.epicName === "shortened" ? SHORT_EPIC_NAME : name));

/** The namespace rule (labs/lab23.md section 23.2): a command is `speckit.<extension id>.<name>`. Only the first breach is reported. */
function namespaceProblem(names: readonly string[]): string | null {
  const wrong = names.find((name) => name.split(".")[1] !== EXTENSION_ID);
  return wrong === undefined ? null : `Command '${wrong}' must use extension namespace '${EXTENSION_ID}'`;
}

export interface ManifestRow {
  readonly text: string;
  /** True for the line the learner changed, so the view can say so in words. */
  readonly edited: boolean;
}

/** The manifest's trimmed excerpt as the learner would see it now. */
export function manifestRows(state: DeclareState): ManifestRow[] {
  const [epicName] = commandNames(state);
  return MANIFEST_EXCERPT.map((row) => {
    const edited = row.line === EPIC_NAME_LINE && state.epicName === "shortened";
    return { text: edited ? `    - name: ${epicName ?? SHORT_EPIC_NAME}` : row.text, edited };
  });
}

// ── transitions ────────────────────────────────────────────────────────────────

const FAILS_AT_INSTALL = "It fails at install, not when the YAML is parsed: a manifest that loads fine can still be rejected.";
const ALREADY_INSTALLED = `Extension '${EXTENSION_ID}' is already installed`;
const NEEDS_FORCE = `The copy needs --force because ${EXTENSION_ID} is already installed. Without it you would only see “${ALREADY_INSTALLED}”, a different failure.`;
const LANDS_AT = `Lands at ${OVERLAY_INSTALLED_AT}: under ${WORKFLOW_ID}, the workflow it extends, not under its own id.`;

function commit(
  state: DeclareState,
  patch: Partial<DeclareState>,
  lastAction: string,
  notice: string,
): DeclareState {
  return { ...state, ...patch, seq: state.seq + 1, lastAction, notice };
}

function tryExtension(state: DeclareState): DeclareState {
  const label = "Try specify extension add --dev";
  const names = commandNames(state);
  const problem = namespaceProblem(names);
  if (problem !== null) {
    const command = state.installed ? `${BROKEN_COPY_ADD} --force` : BROKEN_COPY_ADD;
    const attempt: Attempt = {
      ok: false,
      output: [`$ ${command}`, `Validation Error: ${problem}`],
      note: state.installed ? NEEDS_FORCE : FAILS_AT_INSTALL,
    };
    return commit(state, { attempt }, label, `Install refused: ${problem}. It fails at install, not at parse.`);
  }
  if (state.installed) {
    const attempt: Attempt = { ok: false, output: [`$ ${EXTENSION_ADD}`, ALREADY_INSTALLED], note: null };
    return commit(state, { attempt }, label, `${ALREADY_INSTALLED}.`);
  }
  const attempt: Attempt = {
    ok: true,
    output: [
      `$ ${EXTENSION_ADD}`,
      `Added ${EXTENSION_ID} (simulated: nothing was installed).`,
      `$ ${EXTENSION_LIST}`,
      `${EXTENSION_ID} · Commands: ${names.length}`,
    ],
    note: null,
  };
  return commit(
    state,
    { installed: true, attempt },
    label,
    `Added ${EXTENSION_ID} (simulated). The extension list shows Commands: ${names.length}.`,
  );
}

function addOverlay(state: DeclareState): DeclareState {
  if (!canAddOverlay(state)) return state;
  const checked = checkAdd(FIXTURE_OVERLAY);
  return commit(
    state,
    { add: { ...checked, output: [...checked.output.slice(0, 1), LANDS_AT] } },
    "Add overlay",
    `Added the overlay (simulated): its manifest shape is valid. It lands under ${WORKFLOW_ID}, the workflow it extends.`,
  );
}

function resolveOverlay(state: DeclareState): DeclareState {
  if (!canResolve(state)) return state;
  const placed = FIXTURE_OVERLAY.edits.length;
  const total = resolveOrder(FIXTURE_OVERLAY).length;
  const checked = checkResolve(FIXTURE_OVERLAY);
  return commit(
    state,
    // The map lists the steps, so the result keeps its one-line summary.
    { resolve: { ...checked, output: checked.output.slice(0, 1) } },
    "Resolve",
    `Resolved ${WORKFLOW_ID}: ${total} steps, ${placed} from ${OVERLAY_SOURCE}. The map now shows the four inserted steps, marked overlay.`,
  );
}

export function reduce(state: DeclareState, action: DeclareAction): DeclareState {
  switch (action.type) {
    case "shorten":
      return canShorten(state)
        ? commit(
            state,
            { epicName: "shortened" },
            "Shorten the epic name",
            `Shortened the epic command to ${SHORT_EPIC_NAME}. Its middle segment is no longer ${EXTENSION_ID}.`,
          )
        : state;
    case "restore":
      return canRestore(state)
        ? commit(state, { epicName: "fixture" }, "Restore the epic name", `Restored ${COMMAND_NAMES[0] ?? ""}.`)
        : state;
    case "try-extension":
      return tryExtension(state);
    case "add-overlay":
      return addOverlay(state);
    case "resolve":
      return resolveOverlay(state);
  }
}

// ── the map ────────────────────────────────────────────────────────────────────

export interface MapNode {
  readonly id: string;
  readonly layer: "base" | "overlay";
  readonly kind: "command" | "gate";
  /** The labels the map shows in text: base or overlay, and gate for a gate. */
  readonly tag: string;
  /** What `resolve` attributes the step to: base, or the overlay's source. */
  readonly attribution: string;
  /** The overlay edit that placed it (counted from 0, as Spec Kit counts) and where it anchors. Null for a base step. */
  readonly placedBy: { readonly edit: number; readonly operation: Operation; readonly anchor: string } | null;
  readonly excerpt: readonly string[];
  readonly why: string;
}

function nodeFor(id: string): MapNode {
  const step = STEPS.find((candidate) => candidate.id === id);
  const facts = NODE_FACTS[id];
  if (!step || !facts) throw new RangeError(`the map has no step ${id}`);
  const edit = FIXTURE_OVERLAY.edits.findIndex((candidate) => candidate.stepId === id);
  const placed = FIXTURE_OVERLAY.edits[edit];
  return {
    id,
    layer: step.layer,
    kind: step.kind,
    tag: step.kind === "gate" ? `${step.layer} · gate` : step.layer,
    attribution: step.layer === "base" ? "base" : OVERLAY_SOURCE,
    placedBy: placed ? { edit, operation: placed.operation, anchor: placed.anchor } : null,
    excerpt: facts.excerpt,
    why: facts.why,
  };
}

/** The six base steps until the overlay is resolved, then the ten of the overlaid workflow, in the order `resolve` lists them. */
export function mapNodes(state: DeclareState): MapNode[] {
  return (isResolved(state) ? resolveOrder(FIXTURE_OVERLAY) : [...BASE_STEP_IDS]).map(nodeFor);
}

export const mapTitle = (state: DeclareState): string =>
  isResolved(state)
    ? `Overlaid workflow: ${resolveOrder(FIXTURE_OVERLAY).length} steps`
    : `Base workflow: ${BASE_STEP_IDS.length} steps`;

/** Where a step anchors, in the overlay's own words, or that it is a base step the overlay anchors on. */
export const describeAnchor = (node: MapNode): string =>
  node.placedBy
    ? `${node.placedBy.operation}: ${node.placedBy.anchor} (edit ${node.placedBy.edit})`
    : "none: a step of the base workflow";

/** What the live region says when a step is selected: its role, where it comes from, where it anchors and why. */
export const describeNode = (node: MapNode): string =>
  `${node.id}, ${node.tag}. Attribution: ${node.attribution}. Anchor: ${describeAnchor(node)}. ${node.why}`;
