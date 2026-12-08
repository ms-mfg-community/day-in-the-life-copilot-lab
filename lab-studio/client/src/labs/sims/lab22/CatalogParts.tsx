import { useId, type ReactNode } from "react";
import {
  CLI_DETAIL_TITLE,
  CONFIG_NAMES,
  ELIDED,
  YAML_TITLES,
  activeCatalogs,
  catalogLine,
  precedence,
  projectYaml,
  sourceLine,
  sourceOf,
  splitRows,
  stripCondition,
  type CommandName,
  type CommandOutput,
  type ConfigName,
} from "./catalog-stack.js";
import { COMMAND_LABELS, CONFIG_LABELS, type CatalogScene } from "./catalog-scene.js";
import type { ExitCode, OutLine } from "./out-line.js";
import "./catalog.css";

/**
 * The pieces the catalog simulation and the green-exit drill are drawn from. Each one renders what it is given and decides
 * nothing: the config's active catalogs, search results and refusals are all worked out in catalog.ts.
 */

/** A run of command output. The tone is a data attribute; the stylesheet adds a glyph for it, so it is never colour alone. */
export function OutRows({ rows }: { rows: readonly OutLine[] }): JSX.Element {
  return (
    <>
      {rows.map((row, i) => (
        <div key={`${i}-${row.text}`} className="cat-row" data-tone={row.tone}>
          {row.text}
        </div>
      ))}
    </>
  );
}

/**
 * A closed disclosure for the raw lines a learner reads after the evidence that stays on screen. It is a native <details>, so the
 * keyboard (Enter and Space), the triangle and find-in-page work with no script. Its summary holds the title alone, so what a
 * learner sees before opening is that title; what is inside is the same lines, whole, in the same order.
 */
export function Disclosure({ title, children }: { title: string; children: ReactNode }): JSX.Element {
  return (
    <details className="cat-disc">
      <summary>{title}</summary>
      {children}
    </details>
  );
}

/** The exit code a command ended with, as a word and a number, with a tick or a cross in front of it from the stylesheet. */
export function ExitChip({ code }: { code: ExitCode }): JSX.Element {
  return (
    <span className="cat-exit" data-cat="exit" data-exit={code}>
      exit {code}
    </span>
  );
}

/**
 * The four places Spec Kit looks for catalogs, in the order it looks, and which one is in force. Once a project file is in force
 * the condition for a file to count sits under the strip, and the strip is described by it.
 */
export function Strip({ config }: { config: ConfigName }): JSX.Element {
  const labelId = useId();
  const conditionId = useId();
  const condition = stripCondition(config);
  return (
    <div className="cat-set">
      <span className="cat-label" id={labelId}>
        First existing wins
      </span>
      <ol className="cat-strip" aria-labelledby={labelId} aria-describedby={condition ? conditionId : undefined} data-cat="strip">
        {precedence(config).map((layer) => (
          <li key={layer.id} data-layer={layer.id} data-state={layer.state} title={layer.name}>
            <span className="cat-layer">{layer.label}</span>
            <span className="cat-tag">{layer.tag}</span>
          </li>
        ))}
      </ol>
      {condition ? (
        <span className="cat-qual" id={conditionId} data-cat="strip-condition">
          {condition}
        </span>
      ) : null}
    </div>
  );
}

/** Which project config is in force. They are choices, not moves: each one is the state the project's file is in. */
export function ConfigChoices({ config, onPick }: { config: ConfigName; onPick: (config: ConfigName) => void }): JSX.Element {
  return (
    <div className="cat-group" role="group" aria-label="Project config">
      {CONFIG_NAMES.map((name) => (
        <button key={name} type="button" className="cat-choice" aria-pressed={config === name} onClick={() => onPick(name)}>
          {CONFIG_LABELS[name]}
        </button>
      ))}
    </div>
  );
}

/**
 * The source in force and what it says: the project's file as the fixture has it, with the community entry marked as the part a
 * learner adds, or, with no file, the two built-in catalogs in a dashed box that is not a file. The file sits in a closed
 * disclosure whose title names it, so the active source stays in view and the whole listing is one click away.
 */
export function SourcePanel({ config }: { config: ConfigName }): JSX.Element {
  const yaml = projectYaml(config);
  const title = config === "builtin" ? null : YAML_TITLES[config];
  return (
    <section className="cat-source" aria-label="Active catalog source" data-cat="source" data-source={sourceOf(config)}>
      <div className="cat-active" data-cat="source-line">
        {sourceLine(config)}
      </div>
      {yaml && title ? (
        <Disclosure title={title}>
          <div className="cat-yaml" role="group" aria-label="preset-catalogs.yml" data-cat="yaml">
            {yaml.map((row, i) => (
              <code
                key={`${i}-${row.text}`}
                className="cat-yline"
                data-entry={row.entry}
                data-elided={row.text === ELIDED ? "true" : undefined}
              >
                {row.text}
              </code>
            ))}
          </div>
        </Disclosure>
      ) : (
        <ul className="cat-builtins" data-cat="builtins">
          {activeCatalogs(config).map((catalog) => (
            <li key={catalog.name}>{catalogLine(catalog)}</li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function CommandButtons({ onRun }: { onRun: (command: CommandName) => void }): JSX.Element {
  return (
    <div className="cat-group" role="group" aria-label="Commands">
      {(Object.keys(COMMAND_LABELS) as CommandName[]).map((command) => (
        <button key={command} type="button" className="cat-btn" onClick={() => onRun(command)}>
          {COMMAND_LABELS[command]}
        </button>
      ))}
    </div>
  );
}

/**
 * What the last command prints under the config in force. A found search is shown as sample rows, not as a made-up transcript.
 * A refusal's second raw line sits in a closed disclosure, between the first line and the exit code, so the exit code and the
 * review note keep their places. Before any command the panel holds the first move and, from the built-ins, the moves after it.
 */
export function OutputPanel({
  output,
  rerun,
  idle,
  plan = null,
}: {
  output: CommandOutput | null;
  rerun: string | null;
  idle: string;
  plan?: string | null;
}): JSX.Element {
  const { shown, detail } = output ? splitRows(output) : { shown: [], detail: [] };
  return (
    <section
      className="cat-out"
      aria-label="Output of the last command"
      data-cat="output"
      data-outcome={output?.outcome ?? "idle"}
      data-exit={output?.exit}
    >
      {output ? (
        <>
          {rerun ? (
            <div className="cat-rerun" data-cat="rerun">
              {rerun}
            </div>
          ) : null}
          <div className="cat-row" data-tone="cmd">{`$ ${output.command}`}</div>
          {output.hits.map((hit) => (
            <div key={hit.id} className="cat-hit" data-cat="hit" data-id={hit.id}>
              <strong>{hit.id}</strong>
              <span className="cat-chip">{hit.catalog} catalog</span>
              <span className="cat-chip">{hit.installAllowed ? "install allowed" : "discovery only"}</span>
            </div>
          ))}
          <OutRows rows={shown} />
          {detail.length > 0 ? (
            <Disclosure title={CLI_DETAIL_TITLE}>
              <OutRows rows={detail} />
            </Disclosure>
          ) : null}
          <ExitChip code={output.exit} />
          {output.note ? (
            <div className="cat-note" data-cat="note">
              {output.note}
            </div>
          ) : null}
        </>
      ) : (
        <>
          <div className="cat-row" data-tone="dim">
            {idle}
          </div>
          {plan ? (
            <div className="cat-plan" data-cat="plan">
              {plan}
            </div>
          ) : null}
        </>
      )}
    </section>
  );
}

/** The separate sample project's installed presets. After an install attempt it says they are unchanged, which is what a refusal leaves. */
export function InstalledLine({ scene }: { scene: CatalogScene }): JSX.Element {
  return (
    <div className="cat-installed" data-cat="installed" data-ids={scene.installed.join(",")}>
      Separate sample project: <strong>{scene.installed.join(", ")}</strong> already present
      {scene.ran === "install" ? <span className="cat-unchanged"> (unchanged)</span> : null}
    </div>
  );
}
