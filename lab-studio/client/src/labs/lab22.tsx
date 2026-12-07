import { Cmd, FileCard, Note, Quiz, Snippet } from "./content";
import { BenchDrawer, Drawer, Figure, SimFrame, TRACK5_FIGURES } from "./kit";
import { Catalog } from "./sims/lab22/Catalog";
import { Composition } from "./sims/lab22/Composition";
import { GreenExit } from "./sims/lab22/GreenExit";
import { CATALOGS_YML_LINES, CATALOG_JSON_TEXT } from "./sims/lab22/fixture-catalog";
import type { Lab } from "./types";

// quiz-authoring: balanced

const PRESET_YML = `preset:
  id: contoso-sdd
  name: "Contoso Enterprise SDD Preset"
  version: "1.0.0"

provides:
  templates:
    - type: template
      name: spec-template
      file: templates/spec-template.md
      strategy: replace
    - type: template
      name: plan-template
      file: templates/plan-template.md
      strategy: wrap
    - type: template
      name: tasks-template
      file: templates/tasks-governance.md
      strategy: append
`;

const PLAN_WRAP_TEMPLATE = `# Contoso Architecture & Security Gate (Wrapper)

> Required before implementation: threat-model sign-off and rollback plan.

{CORE_TEMPLATE}

## Contoso Sign-Off Checklist
- [ ] Threat model reviewed
- [ ] Rollback procedure documented
`;

export const lab22: Lab = {
  id: "lab22",
  number: "22",
  title: "Centralized Spec Kit Templates & the Org Catalog",
  tagline:
    "The four-layer resolution stack, replace/wrap/append strategies, bundle.yml, and discovery-vs-install catalogs.",
  steps: [
    {
      key: "lab22/preset",
      title: "Resolve, break and repair a preset",
      kind: "sim",
      verifyId: "lab22/preset",
      simCompletes: true,
      body: (
        <>
          <Note>
            <strong>Privilege and admin boundary.</strong> Authoring a preset,
            resolving it, and validating a bundle offline need no admin rights.
            Here they run in a browser simulation, and again on the optional
            bench, where the command output is simulated and tagged SIM. The
            catalog is the part that needs an admin in production: a GitHub
            organization admin or platform owner publishes the central{" "}
            <code>contoso/spec-kit-catalog</code> repository, hosts the signed
            release archives behind{" "}
            <code>specify preset add --from &lt;url&gt;</code>, and sets the
            org-wide <code>SPECKIT_PRESET_CATALOG_URL</code> policy on managed
            runners and developer workstations.
          </Note>
          <Figure
            figure={TRACK5_FIGURES.lab22}
            caption="The lab's capture: the four-layer resolution stack, catalog governance, and bundle validation. This step uses the first."
          />
          <SimFrame
            title="Composition explorer"
            completesStep="lab22/preset"
            intro="Switch layers to see which one wins, then break the plan wrapper and repair it."
          >
            <Composition />
          </SimFrame>
          <Drawer title="Reference: the four layers and the four strategies">
            <p>
              Forking Spec Kit to customize templates turns every upstream
              release into a merge conflict. Instead, Spec Kit resolves each
              template <strong>independently</strong> through a four-layer stack
              (highest precedence first):
            </p>
            <Snippet title="template resolution order (lower priority number wins)">{`1. .specify/templates/overrides/   (project-local overrides)
2. .specify/presets/<id>/          (installed presets — default priority 10, lower wins)
3. .specify/extensions/<id>/       (installed extensions)
4. .specify/templates/             (Spec Kit core)`}</Snippet>
            <p>
              A preset can <code>replace</code>, <code>prepend</code>,{" "}
              <code>append</code>, or <code>wrap</code> core templates without
              forking core. A <code>wrap</code> template must include the
              literal <code>{"{CORE_TEMPLATE}"}</code> placeholder (scripts use{" "}
              <code>$CORE_SCRIPT</code>). A preset is a default, not
              enforcement: layer 1 outranks it, so a check in CI should read{" "}
              <code>top layer from:</code> for each template the preset ships.
            </p>
            <p>
              In the wrapper drill, the source file is{" "}
              <code>labs/fixtures/lab22/contoso-sdd/templates/plan-template.md</code>{" "}
              and the installed copy is{" "}
              <code>.specify/presets/contoso-sdd/templates/plan-template.md</code>.
              Reinstalling a local <code>--dev</code> preset means{" "}
              <code>specify preset remove contoso-sdd</code> then{" "}
              <code>specify preset add --dev …</code> — there is no{" "}
              <code>--force</code>.
            </p>
          </Drawer>
          <BenchDrawer>
            <p>
              The same checks on the signed-in bench, where every command prints
              SIM-tagged output. Author the Contoso preset manifest and its
              wrapped plan template with the two cards, then run the commands:
              they list the preset, resolve the plan template, list the
              catalogs, and validate the bundle offline, which prints two
              notices before the valid line. To break the wrap, delete{" "}
              <code>{"{CORE_TEMPLATE}"}</code> from the saved plan template and
              run them again: the chain stays, and the warnings print with it.
              Insert the card again to restore it.
            </p>
            <p>
              Verify, below the step, is a two-file check: both files are saved,
              the manifest declares <code>wrap</code> and <code>append</code>,
              and the wrapper still holds <code>{"{CORE_TEMPLATE}"}</code>. It
              resolves nothing and never reads the composed output, so read the
              resolve warnings yourself.
            </p>
            <FileCard
              path=".specify/presets/contoso-sdd/preset.yml"
              content={PRESET_YML}
              label=".specify/presets/contoso-sdd/preset.yml"
            />
            <FileCard
              path=".specify/presets/contoso-sdd/templates/plan-template.md"
              content={PLAN_WRAP_TEMPLATE}
              label=".specify/presets/contoso-sdd/templates/plan-template.md"
            />
            <Cmd
              label="Resolve the template stack and inspect catalog governance"
              lines={[
                "specify preset list",
                "specify preset resolve plan-template",
                "specify preset catalog list",
                "specify bundle validate --path ../labs/fixtures/lab22/contoso-sdd-bundle --offline",
              ]}
            />
          </BenchDrawer>
        </>
      ),
    },
    {
      key: "lab22/catalog",
      title: "Catch the green exit and govern discovery",
      kind: "sim",
      quiz: true,
      body: (
        <>
          <SimFrame title="Green exit, nothing installed">
            <GreenExit />
          </SimFrame>
          <SimFrame title="Search, lose, restore, refuse">
            <Catalog />
          </SimFrame>
          <Quiz
            stepKey="lab22/catalog"
            question="Predict: under org-only config, what does specify preset add community-governance print?"
            options={[
              "Not found: community was replaced",
              "Refused: community is discovery-only",
              "Installed: contoso-approved allows installs",
            ]}
            correct={0}
            explain="File replaces the built-ins: community is gone, not found."
          />
          <Drawer title="Reference: traps, files">
            <p>
              Four operational traps in Spec Kit cost platform teams hours if they
              are not taught explicitly:
            </p>
            <ul>
              <li>
                <strong>Surface layout split:</strong> default{" "}
                <code>specify init --integration copilot</code> writes{" "}
                <code>.github/skills/speckit-*/SKILL.md</code> (hyphenated slash
                commands in VS Code, and skills-mode prompts when Spec Kit
                dispatches CLI steps, leaving <code>.github/agents/</code> empty).
                Pass <code>--integration-options=&quot;--commands&quot;</code> to
                write <code>.github/agents/speckit.&lt;cmd&gt;.agent.md</code>{" "}
                custom agents for Copilot CLI&apos;s <code>/agent</code> picker
                and <code>--agent</code> flag.
              </li>
              <li>
                <strong>
                  <code>--preset</code> does not take a URL:
                </strong>{" "}
                passing a URL prints a warning and <strong>exits 0</strong>,
                leaving the project unconfigured. Install archives after init,
                from inside the project init created, with{" "}
                <code>specify preset add --from &lt;url&gt;</code>.
              </li>
              <li>
                <strong>Catalog config replaces defaults:</strong> creating{" "}
                <code>.specify/preset-catalogs.yml</code> replaces the built-in{" "}
                <code>default</code> + <code>community</code> stack entirely —
                re-declare <code>community</code> with{" "}
                <code>install_allowed: false</code> so discovery still works while
                unreviewed installs are refused.
              </li>
              <li>
                <strong>
                  <code>specify preset resolve</code> takes a template name:
                </strong>{" "}
                pass <code>spec-template</code> or <code>plan-template</code>, not
                the preset ID <code>contoso-sdd</code>.
              </li>
            </ul>
            <p>
              Spec Kit looks for catalogs in this order and uses the first that
              exists: <code>SPECKIT_PRESET_CATALOG_URL</code>, the project&apos;s{" "}
              <code>.specify/preset-catalogs.yml</code>,{" "}
              <code>~/.specify/preset-catalogs.yml</code>, then the built-in{" "}
              <code>default</code> + <code>community</code> stack.
            </p>
            <p>What the simulations label, leave out or word differently:</p>
            <ul>
              <li>
                The Contoso URLs are illustrative and nothing here fetches them,
                so <code>contoso-approved</code> lists nothing. In your org its{" "}
                <code>catalog.json</code> would list <code>contoso-sdd</code>,
                tagged <code>governance</code>.
              </li>
              <li>
                <code>community-governance</code> is the lab figure&apos;s example
                ID, not an entry in the real community catalog, which lists many
                governance presets under other IDs. In your terminal, use an ID
                from your own search results.
              </li>
              <li>
                The refusal is Spec Kit 1.0.12&apos;s own words, which the bench
                prints too. The figure words it a little differently. The review
                note under it is the lab&apos;s, from §22.6 and its figure, not
                Spec Kit&apos;s.
              </li>
              <li>
                Both outputs are abridged: init also prints a progress checklist
                between the warning and <code>Project ready.</code>, and an empty{" "}
                <code>preset list</code> ends with the hint{" "}
                <code>
                  Install a preset with: specify preset add &lt;pack-name&gt;
                </code>
                .
              </li>
              <li>
                The YAML excerpt leaves out each entry&apos;s{" "}
                <code>description</code> line; the whole file is below.
              </li>
            </ul>
            <Snippet title="labs/fixtures/lab22/preset-catalogs.yml">
              {CATALOGS_YML_LINES.join("\n")}
            </Snippet>
            <Snippet title="labs/fixtures/lab22/catalog.json">
              {CATALOG_JSON_TEXT}
            </Snippet>
            <Note>
              <code>bundle.yml</code> pins a preset, extension, and workflow
              version together so a repository never runs this quarter&apos;s
              templates against last quarter&apos;s workflow.
            </Note>
          </Drawer>
        </>
      ),
    },
  ],
};
