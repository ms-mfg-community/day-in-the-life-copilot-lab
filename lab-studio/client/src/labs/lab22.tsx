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
      title: "One source for every team's templates",
      kind: "sim",
      verifyId: "lab22/preset",
      simCompletes: true,
      body: (
        <>
          <p>
            Your platform team writes a good template for specs. The other
            teams copy it into their repositories. Six months later there
            are fourteen versions, and nobody knows which one is current.
          </p>
          <p>
            <strong>Spec Kit</strong> (Lab 18) solves that with layers.
            Its own templates are at the bottom, and you leave them alone.
            Your company&apos;s go on top, as a <strong>preset</strong>: a
            package of templates that a project installs. For each
            template, Spec Kit starts at the highest layer that has one.
          </p>
          <p>
            A layer can replace what&apos;s below it or add to it. This
            preset puts review instructions before Spec Kit&apos;s plan,
            and a sign-off after it. That&apos;s text in the template; the
            stops in the workflow come in Lab 23. The placeholder{" "}
            <code>{"{CORE_TEMPLATE}"}</code> marks the place where the
            original plan goes.
          </p>
          <h2>Try it</h2>
          <ol>
            <li>
              Select <strong>Project override</strong>. The project&apos;s
              own file now wins, but only for this template: under{" "}
              <strong>spec-template</strong>, the top layer is still the
              preset. Go back to <strong>plan-template</strong>, and turn
              the override off.
            </li>
            <li>
              Under <strong>Wrapper drill</strong>, select <strong>Edit
              source wrapper</strong>, which takes the placeholder out.
              Nothing changes yet, because the project uses its installed
              copy. Now select <strong>Reinstall</strong>, and look at the
              warnings and at the preview.
            </li>
            <li>
              Select <strong>Restore source wrapper</strong> and{" "}
              <strong>Reinstall</strong>. That completes the step.
            </li>
          </ol>
          <SimFrame title="Composition explorer" completesStep="lab22/preset">
            <Composition />
          </SimFrame>
          <h2>What you just saw</h2>
          <p>
            Without the placeholder, the list of layers looked the same as
            before, but the plan was empty. In a terminal, only the two
            warnings tell you that. So read the warnings, not the list.
          </p>
          <p>
            A fix in the preset works the same way: it reaches a project
            only when the project installs the preset again.
          </p>
          <Note>
            <strong>At work:</strong> a preset is a default, not a rule.
            Any project can override it, and nobody has to approve that.
            If a template has to stay as it is, let your pipeline check
            which layer it comes from.
          </Note>
          <Figure
            figure={TRACK5_FIGURES.lab22}
            caption="The whole lab in one picture: the layers, the catalogs, and a bundle that keeps the versions together. Select Enlarge to read it."
          />
          <Note>
            <strong>Privilege and admin boundary.</strong> Authoring a preset,
            resolving it, and validating a bundle offline need no admin rights.
            This browser simulation explores resolution and catalog behavior;
            authoring the files and the simulated bundle validation belong to
            the optional workspace practice, where the command output is simulated
            and tagged SIM. The catalog is the part that needs an admin in
            production: a GitHub organization admin or platform owner publishes
            the central{" "}
            <code>contoso/spec-kit-catalog</code> repository, hosts the signed
            release archives behind{" "}
            <code>specify preset add --from &lt;url&gt;</code>, and sets the
            org-wide <code>SPECKIT_PRESET_CATALOG_URL</code> policy on managed
            runners and developer workstations.
          </Note>
          <Drawer title="Why this matters">
            <ul>
              <li>
                <strong>What a preset is.</strong> A preset is a reusable set of
                template defaults. “Teams copy it into their repos.” The
                maintenance problem is drifting copies; shared customization
                belongs above core.
              </li>
              <li>
                <strong>Per-template precedence.</strong> “Every file resolves
                independently through four layers” and “A preset is a default,
                not enforcement.” A Plan override need not change Spec.
              </li>
              <li>
                <strong>Replace, wrap, append, prepend.</strong> Compare
                replace, wrap, append and prepend using the simulation&apos;s
                previews. <code>{"{CORE_TEMPLATE}"}</code> supplies the
                insertion point: “that&apos;s where the lower layer gets
                substituted”. A chain is not proof of output: “Read the
                warnings, not the chain.”
              </li>
              <li>
                <strong>Source versus installed copy.</strong> Editing the
                source wrapper alone leaves the installed result intact;
                reinstall to apply it. In the real lab, each source edit is
                followed by a remove → add <code>--dev</code> → resolve cycle,
                not an in-place update.
              </li>
              <li>
                <strong>Three different questions (optional practice).</strong>{" "}
                File Verify, resolve warnings, and offline manifest validation
                answer three different questions. Verify checks saved files,
                strategy strings, and the token; it does not resolve templates.
                Offline validation “skips reference resolution and checks the
                manifest&apos;s structure instead”. The simulated
                bundle success is not proof that the referenced components are
                available or installed.
              </li>
            </ul>
            <h3>Reference: the four layers and the four strategies</h3>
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
              Priority defaults to <code>10</code>; lower numbers win, and ties
              break alphabetically by preset id.
            </p>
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
              In your workspace, every command prints SIM-tagged output.
              Author the Contoso preset manifest and its wrapped plan template
              with the two cards, then run the commands. The first two check the
              preset you wrote: they list it and resolve its plan template. The
              last two are separate simulated checks: they list the catalogs and
              validate the bundle offline, which prints two notices before the
              valid line. To break the wrap, delete{" "}
              <code>{"{CORE_TEMPLATE}"}</code> from the saved plan template and
              run them again: the chain stays, and the warnings print with it.
              Insert the card again to restore it.
            </p>
            <p>
              The manifest also names two more templates,{" "}
              <code>templates/spec-template.md</code> and{" "}
              <code>templates/tasks-governance.md</code>. The two cards do not
              create them and these simulated commands do not look for them; a
              real <code>specify preset add --dev</code> copies both from{" "}
              <code>labs/fixtures/lab22/contoso-sdd/templates/</code>.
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
      title: "Check what was really installed",
      kind: "sim",
      quiz: true,
      body: (
        <>
          <p>
            A command can end well and still not do what you wanted. In a
            pipeline that&apos;s easy to miss, because nobody reads the
            output.
          </p>
          <p>
            Here, someone creates a project and gives Spec Kit the
            company&apos;s preset as a web address. Spec Kit doesn&apos;t
            accept one there. Select the three buttons in order, and
            compare what the command said with what was installed.
          </p>
          <SimFrame title="Green exit, nothing installed">
            <GreenExit />
          </SimFrame>
          <p>
            Spec Kit printed a warning, went on, and ended with exit code
            0. A pipeline would be green, and the project has none of the
            company&apos;s templates. So don&apos;t stop at the exit code:{" "}
            <code>specify preset list</code> tells you what&apos;s there.
            The third button only shows the right command; it doesn&apos;t
            run it.
          </p>
          <h2>Who decides what can be installed?</h2>
          <p>
            You can also install a preset by its ID. Spec Kit then looks
            in a <strong>catalog</strong>, a list of presets. A catalog
            can allow installing, or only searching. That way people can
            find what the community offers, but they can&apos;t install it
            by its ID. They&apos;re sent to a review first.
          </p>
          <p>
            The catalogs can be set in several places, for example in the
            project or in your own settings. Spec Kit takes the first
            place that lists any, and ignores the others. So as soon as
            your project lists one, the built-in catalogs are gone. Try
            it, in another sample project:
          </p>
          <ol>
            <li>
              Select <strong>Search governance</strong>. The built-in
              catalogs know a community preset on that topic.
            </li>
            <li>
              Select <strong>Apply org-only config</strong> and then{" "}
              <strong>Install by ID</strong>.
            </li>
            <li>
              Select <strong>Re-declare community</strong>. The simulation
              tries the same install again. Compare the two answers.
            </li>
          </ol>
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
            explain="Your project's file replaces the built-in catalogs, so the one that lists this preset is gone."
          />
          <h2>What you just saw</h2>
          <p>
            Neither install worked, for two different reasons. <strong>Not
            found:</strong> no catalog in use lists that ID, because your
            file replaced the community catalog.{" "}
            <strong>Discovery-only:</strong> the catalog lists it, but
            doesn&apos;t let you install it. The first can be a slip in
            your setup. The second is your rule at work.
          </p>
          <Note>
            <strong>At work:</strong> this sends people to a review, but
            it doesn&apos;t lock the door. Someone can still install an
            archive by its address, with <code>--from</code>.
          </Note>
          <Drawer title="Why this matters">
            <ul>
              <li>
                <strong>Two projects side by side.</strong> In{" "}
                <code>demo/</code>, init reports <code>exit 0</code> and{" "}
                <code>Project ready.</code> while the installed list is empty (
                <code>No presets installed.</code>); the catalog exercise runs
                in a separate sample project that already has a preset. A
                successful process is not proof the desired preset landed:
                “That is a warning, not an error.” and “Check{" "}
                <code>specify preset list</code> after init if you passed{" "}
                <code>--preset</code>.”
              </li>
              <li>
                <strong>Archive versus ID.</strong> An archive is installed
                after init: “To install from a URL, do it{" "}
                <strong>after</strong> init”. The corrected{" "}
                <code>cd demo</code> / <code>specify preset add --from …</code>{" "}
                command is shown, not run. An ID is installed through the active
                catalogs, so the same ID can behave differently under different
                catalogs.
              </li>
              <li>
                <strong>Pick one source, don&apos;t merge sources.</strong>{" "}
                Source order is <code>env → project → user → built-ins</code>.
                “It does not merge.”
                The first config source with a valid, nonempty catalog list
                supplies the stack; an existing file holding{" "}
                <code>catalogs: []</code> falls through to the next source.
                Community must be declared again if the project still wants it.
              </li>
              <li>
                <strong>Same ID, two outcomes: predict first.</strong> Same ID,
                different active catalogs: not found means no active source
                lists this ID; refused means the source listed it but denied
                installation. Before you answer the quiz, predict which outcome
                each catalog configuration gives.
              </li>
              <li>
                <strong>Review redirect versus URL firewall.</strong> The
                discovery-only setting (community{" "}
                <code>install_allowed: false</code>) “is a catalog-ID
                restriction and review redirect”, which is different from a URL
                firewall. “discover widely and install narrowly.” A missing ID
                and a discoverable-but-refused ID are different outcomes;
                neither is an archive approval.
              </li>
            </ul>
            <h3>Reference: traps, files</h3>
            <p>
              Four traps in Spec Kit:
            </p>
            <ul>
              <li>
                <strong>Surface layout split:</strong> default{" "}
                <code>specify init --integration copilot</code> writes{" "}
                <code>.github/skills/speckit-*/SKILL.md</code> (hyphenated slash
                commands in VS Code, and skills-mode prompts when Spec Kit
                dispatches CLI steps) and does not create{" "}
                <code>.github/agents/</code> on a fresh project. The{" "}
                <code>--commands</code> layout does: pass{" "}
                <code>--integration-options=&quot;--commands&quot;</code> to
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
                <strong>Catalog config replaces defaults:</strong> a project{" "}
                <code>.specify/preset-catalogs.yml</code> with a valid, nonempty{" "}
                <code>catalogs:</code> list replaces the built-in{" "}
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
              Spec Kit looks for catalogs in this order and uses the first
              source that supplies a valid, nonempty catalog list:{" "}
              <code>SPECKIT_PRESET_CATALOG_URL</code>, the project&apos;s{" "}
              <code>.specify/preset-catalogs.yml</code>,{" "}
              <code>~/.specify/preset-catalogs.yml</code>, then the built-in{" "}
              <code>default</code> + <code>community</code> stack. A file that
              exists but holds <code>catalogs: []</code> replaces nothing: the
              search falls through to your user config or the built-ins.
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
                The refusal is the pinned Spec Kit release&apos;s own words,
                which the terminal prints too. The figure words it a little
                differently. The review note under it is the lab&apos;s, from
                §22.6 and its figure, not Spec Kit&apos;s.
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
              <li>
                The strip&apos;s heading, <em>First existing wins</em>, holds for
                the two project files shown here because each holds a valid,
                nonempty <code>catalogs:</code> list; a file holding{" "}
                <code>catalogs: []</code> would fall through instead.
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
