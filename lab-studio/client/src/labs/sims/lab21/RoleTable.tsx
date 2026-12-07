import { Fragment } from "react";
import { AGENT_LOAD_MODE, ROLES } from "./fixture-roles";

/**
 * The reference table of the bundle's three role agents: how each loads and the tools its `tools:` list allows. It is drawn from the same
 * projection of the real agent files as the load-lifecycle walk and the QA rehearsal, so the three always agree, and the QA reviewer is
 * the one row without `edit`.
 */

function ToolList({ tools }: { tools: readonly string[] }): JSX.Element {
  return (
    <>
      {tools.map((tool, at) => (
        <Fragment key={tool}>
          {at > 0 ? ", " : null}
          <code>{tool}</code>
        </Fragment>
      ))}
      {tools.includes("edit") ? null : (
        <>
          {" "}
          (no <code>edit</code>)
        </>
      )}
    </>
  );
}

export function RoleTable(): JSX.Element {
  return (
    <table>
      <thead>
        <tr>
          <th>Role agent</th>
          <th>Load mode</th>
          <th>Allowed tools</th>
        </tr>
      </thead>
      <tbody>
        {ROLES.map((role) => (
          <tr key={role.name}>
            <td>
              <code>{role.name}</code>
            </td>
            <td>{AGENT_LOAD_MODE}</td>
            <td>
              <ToolList tools={role.tools} />
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
