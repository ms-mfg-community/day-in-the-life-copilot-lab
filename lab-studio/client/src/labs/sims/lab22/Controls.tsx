import { useId } from "react";
import { PRESET, TEMPLATE_NAMES } from "./fixture.js";
import { LAYER_LABELS, type Action, type LayerName, type Scene, type TasksStrategy } from "./scene.js";

/** The explorer's controls: which template, which layers are present for it, and how the governance fragment composes. */

const LAYER_ORDER: readonly LayerName[] = ["preset", "extension", "override"];
const STRATEGIES: readonly { readonly id: TasksStrategy; readonly label: string }[] = [
  { id: "append", label: "Append" },
  { id: "prepend", label: "Prepend" },
];

/** A button that is either on or off. The state is aria-pressed, a filled dot and a darker fill: never colour alone. */
function Choice({
  pressed,
  onPress,
  children,
}: {
  pressed: boolean;
  onPress: () => void;
  children: string;
}): JSX.Element {
  return (
    <button type="button" className="comp-choice" aria-pressed={pressed} onClick={onPress}>
      {children}
    </button>
  );
}

export function Controls({ scene, onAct }: { scene: Scene; onAct: (action: Action) => void }): JSX.Element {
  const present = scene.layers[scene.template];
  const ids = useId();
  const templateId = `${ids}-template`;
  const layersId = `${ids}-layers`;
  const strategyId = `${ids}-strategy`;
  return (
    <div className="comp-controls">
      <div className="comp-set">
        <span className="comp-label" id={templateId}>
          Template
        </span>
        <div className="comp-group" role="group" aria-labelledby={templateId}>
          {TEMPLATE_NAMES.map((name) => (
            <Choice
              key={name}
              pressed={scene.template === name}
              onPress={() => onAct({ type: "select", template: name })}
            >
              {name}
            </Choice>
          ))}
        </div>
      </div>
      <div className="comp-set">
        <span className="comp-label" id={layersId}>
          Layers present for {scene.template}
        </span>
        <div className="comp-group" role="group" aria-labelledby={layersId}>
          {LAYER_ORDER.map((layer) => (
            <Choice key={layer} pressed={present[layer]} onPress={() => onAct({ type: "toggle", layer })}>
              {LAYER_LABELS[layer]}
            </Choice>
          ))}
        </div>
        <span className="comp-hint">
          Preset priority defaults to {PRESET.priority}. A lower number wins; a tie goes to the first id alphabetically.
        </span>
      </div>
      {scene.template === "tasks-template" ? (
        <div className="comp-set">
          <span className="comp-label" id={strategyId}>
            Governance fragment
          </span>
          <div className="comp-group" role="group" aria-labelledby={strategyId}>
            {STRATEGIES.map(({ id, label }) => (
              <Choice
                key={id}
                pressed={scene.tasksStrategy === id}
                onPress={() => onAct({ type: "strategy", strategy: id })}
              >
                {label}
              </Choice>
            ))}
          </div>
          <span className="comp-hint">
            The preset ships it as append. Prepend, the lab's fourth strategy, moves the same fragment before the base.
          </span>
        </div>
      ) : null}
    </div>
  );
}
