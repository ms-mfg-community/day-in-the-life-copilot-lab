import { useId, type ReactNode, type Ref } from "react";
import { TEMPLATE_NAMES } from "./fixture.js";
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

/** A labelled group of choices, with an optional line of help under it. */
function ChoiceSet({
  label,
  hint,
  setRef,
  comp,
  children,
}: {
  label: string;
  hint?: string;
  setRef?: Ref<HTMLDivElement>;
  comp?: string;
  children: ReactNode;
}): JSX.Element {
  const labelId = useId();
  return (
    <div className="comp-set" ref={setRef} tabIndex={setRef ? -1 : undefined} data-comp={comp}>
      <span className="comp-label" id={labelId}>
        {label}
      </span>
      <div className="comp-group" role="group" aria-labelledby={labelId}>
        {children}
      </div>
      {hint ? <span className="comp-hint">{hint}</span> : null}
    </div>
  );
}

/**
 * What stands under the layer switches: the rule that every template is resolved on its own from the preset's defaults, and the one
 * comparison that shows it. The tie-break between presets (default priority 10, lower wins, ties by id) is not here: it is in the
 * step's reference drawer, after the rule has been seen.
 */
const LAYERS_HINT = `A preset supplies defaults; each template resolves independently. Turn ${LAYER_LABELS.override} on for plan-template, check spec-template is unchanged, then turn it off before the drill.`;
const STRATEGY_HINT = "Shipped as append; Prepend moves the same fragment before the base.";

export function Controls({
  scene,
  onAct,
  layersRef,
}: {
  scene: Scene;
  onAct: (action: Action) => void;
  layersRef?: Ref<HTMLDivElement>;
}): JSX.Element {
  const present = scene.layers[scene.template];
  return (
    <div className="comp-controls">
      <ChoiceSet label="Template">
        {TEMPLATE_NAMES.map((name) => (
          <Choice
            key={name}
            pressed={scene.template === name}
            onPress={() => onAct({ type: "select", template: name })}
          >
            {name}
          </Choice>
        ))}
      </ChoiceSet>
      <ChoiceSet label={`Layers present for ${scene.template}`} hint={LAYERS_HINT} setRef={layersRef} comp="layers">
        {LAYER_ORDER.map((layer) => (
          <Choice key={layer} pressed={present[layer]} onPress={() => onAct({ type: "toggle", layer })}>
            {LAYER_LABELS[layer]}
          </Choice>
        ))}
      </ChoiceSet>
      {scene.template === "tasks-template" ? (
        <ChoiceSet label="Governance fragment" hint={STRATEGY_HINT}>
          {STRATEGIES.map(({ id, label }) => (
            <Choice
              key={id}
              pressed={scene.tasksStrategy === id}
              onPress={() => onAct({ type: "strategy", strategy: id })}
            >
              {label}
            </Choice>
          ))}
        </ChoiceSet>
      ) : null}
    </div>
  );
}
