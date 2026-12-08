import lab21 from "./lab21-managed-settings-lockdown.svg";
import lab21Still from "./lab21-managed-settings-lockdown-still.svg";
import lab22 from "./lab22-speckit-org-catalog.svg";
import lab22Still from "./lab22-speckit-org-catalog-still.svg";
import lab23 from "./lab23-sdlc-gates-rework.svg";
import lab23Still from "./lab23-sdlc-gates-rework-still.svg";
import lab24 from "./lab24-funnel-task-dispatch.svg";
import lab24Still from "./lab24-funnel-task-dispatch-still.svg";
import lab26 from "./lab26-copilot-app-canvases.svg";
import lab26Still from "./lab26-copilot-app-canvases-still.svg";

/**
 * The animated execution captures the real Track 5 labs embed, copied from docs/images/labs/ byte for byte (LF endings).
 * lab-studio/server/tests/kit-assets.test.ts in the upstream lab repository (ms-mfg-community/day-in-the-life-copilot-lab) fails
 * when a copy drifts from its original, when a title below stops being the SVG's own <title>, or when a description below stops
 * being the SVG's own <desc> with its leading "Animated " removed and the next word capitalised: the Figure shows the capture
 * still, so what it says about the picture does not call it animated. Each is 1600x920, honours prefers-reduced-motion and
 * contains no script.
 *
 * Each also has a still copy, <name>-still.svg: the same file plus one line that switches every animation off. The motion is a
 * few running dashes and faint pulses, under 1% of the picture, so the Figure shows only the still copy; the animated `src` stays
 * paired with it as data. The same test fails when a still copy is anything but its original plus that line.
 *
 * Every value is data, imported at build time. Nothing here fetches at run time.
 */

export interface FigureAsset {
  /** Where the bundled animated image is served from. The Figure does not show it (see Figure.tsx). */
  src: string;
  /** Where the still copy of the same image is served from: what the figure shows, inline and enlarged. */
  stillSrc: string;
  /** The SVG's own <title>: the image's alt text and the Enlarge dialog's name. */
  title: string;
  /**
   * The SVG's own <desc> without its leading "Animated " and with the next word capitalised: the "Text description" under the
   * figure. The figure is only ever shown still, so a description that opened by calling it animated would say what the learner
   * cannot see.
   */
  description: string;
}

export const TRACK5_FIGURES = {
  lab21: {
    src: lab21,
    stillSrc: lab21Still,
    title:
      "Lab 21 live execution capture: Enterprise AI Controls, managed-settings.json marketplace lockdown, and role bundle dry-run",
    description:
      "Three-stage execution diagram captured from ms-mfg-community/.github-private and the local enterprise-harness-bundle dry-run. Stage 1 shows the Enterprise and Org Admin boundary in AI Controls and .github-private: copilot/managed-settings.json, copilot/team-mappings.json, and copilot/teams/pilot.json. Stage 2 shows marketplace and telemetry enforcement: extraKnownMarketplaces registers contoso-plugins, enabledPlugins activates enterprise-harness@contoso-plugins, strictKnownMarketplaces permits only the three listed GitHub repositories while rejecting unapproved sources, and telemetry locks captureContent to false. Stage 3 shows the local Tech Lead verification: node enterprise-harness-bundle/scripts/install.mjs reporting enterprise-harness@0.1.0 ok=true, the QA reviewer MCP boundary qa-boundary/write_verdict, and the Spec Kit safe default SPECKIT_COPILOT_ALLOW_ALL_TOOLS=0 while OS Admin validation of permissions.disableBypassPermissionsMode is tracked under github/copilot-cli#4528.",
  },
  lab22: {
    src: lab22,
    stillSrc: lab22Still,
    title:
      "Lab 22 live execution capture: Spec Kit 4-layer template resolution stack, org preset catalog governance, and bundle validation",
    description:
      "Three-panel diagram captured from live Specify CLI executions in contoso-sdd-demo. Panel 1 shows the four-layer resolution stack (Layer 1 project overrides, Layer 2 installed presets by priority, Layer 3 installed extensions, Layer 4 Spec Kit core) and the live output of specify preset resolve plan-template composing contoso-sdd wrap above core with the required {CORE_TEMPLATE} placeholder. Panel 2 shows .specify/preset-catalogs.yml replacing the built-in catalog stack: contoso-approved permits installation while community is discovery-only, refusing direct specify preset add and directing developers to specify preset add --from after review. Panel 3 shows specify bundle validate --path ../labs/fixtures/lab22/contoso-sdd-bundle --offline verifying the version-pinned bundle manifest for contoso-sdd, contoso-review, and contoso-sdlc.",
  },
  lab23: {
    src: lab23,
    stillSrc: lab23Still,
    title:
      "Lab 23 live execution capture: Custom SDLC extension stages, workflow overlay attribution, gate pause state.json, and resume loop",
    description:
      "Three-zone diagram captured from Specify CLI v1.0.12 in contoso-sdlc-demo. Zone 1 shows the contoso-review extension providing speckit.contoso-review.epic and speckit.contoso-review.qa-review, and specify workflow resolve speckit composing the 10-step overlaid workflow (epic, review-epic, specify, review-spec, plan, review-plan, tasks, implement, qa-review, review-qa). Zone 2 shows specify workflow run pausing at a gate with on_reject: retry and persisting atomic run state under .specify/workflows/runs/7996baf9/ (state.json, inputs.json, log.jsonl, workflow.yml). Zone 3 shows the rework and resume loop: rejecting review-qa parks the run in status paused, the developer fixes the artifact out of band and runs a fresh QA review, and specify workflow resume 7996baf9 re-prompts the gate to approve.",
  },
  lab24: {
    src: lab24,
    stillSrc: lab24Still,
    title:
      "Lab 24 live execution capture: Stage event routing funnel, executable task-prompt validation and dispatch, and approvals of record",
    description:
      "Three-column execution diagram captured from Lab 24 scripts and Specify CLI v1.0.12. Column 1 shows a committed stage event in stage-events/001-enrollment-cap.jsonl with correlation_key 001-enrollment-cap/rework/T016/3f9a2c1e routed deterministically by route.mjs to dana-dev on Copilot CLI with project_status Rework, and guarded by route.mjs --check before gh-aw safe-outputs (staged: true in workshop mode). Column 2 shows validate-tasks.mjs verifying the 4 yaml task-prompt blocks in specs/001-enrollment-cap/tasks.md, rejecting malformed tasks in 002-invalid/tasks.md, and dispatching rework task T016 (supersedes: T014) to agent task-executor on tier standard. Column 3 shows approvals.mjs --count verifying PR reviews and comments against roles.json gate owners, rejecting 2 forged markers, and reporting counts approve: 4, reject: 1, rework_rounds: 1 of 2.",
  },
  lab26: {
    src: lab26,
    stillSrc: lab26Still,
    title:
      "Lab 26 live execution capture: Copilot App canvases (sdlc-board, code-map, release-composer), capability-token boundary, and audit dispatch",
    description:
      "Diagram captured from live execution of project:enterprise-sdlc-workbench (PID 16896) and its three local canvas servers. The left column shows the extension host trust boundary: read-only HTML iframe with escapeHtml() protection, per-instance window.CAPABILITY_TOKEN required for mutating actions (dispatch, save_draft, publish), and explicit Fixture vs. Live mode badges. The right columns show the three live canvases: sdlc-board visualizing EPIC-001 issues (#47, #53, #55, #59, #66), dependency readiness, filter_by_label and filter_by_state, and idempotent dispatch updating marker enterprise-sdlc-workbench:dispatch:v1:00001e519dbfc5b1; code-map parsing dotnet/ContosoUniversity.sln (5 projects) and running bounded check_prerequisites probes (dotnet, docker, gh, gh auth); and release-composer separating compose and save_draft (docs/releases/) from publish.",
  },
} as const satisfies Record<string, FigureAsset>;

export type Track5FigureKey = keyof typeof TRACK5_FIGURES;
