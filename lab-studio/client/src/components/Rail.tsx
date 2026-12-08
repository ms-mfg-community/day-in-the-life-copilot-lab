import { api } from "../api";
import { refreshTree } from "../controller";
import { TRACKS, formatLabRange, labIndexById, labs } from "../labs";
import { useStudio } from "../store";

// A failed reset keeps the learner's progress unless the studio refused it for want of a workspace: 401 to a visitor who is
// signed out, 409 to one who has not started one. Session metadata that has not arrived does not say that, and nor does a
// reset that got no answer (a timeout, a dropped connection) or any other error.
// ghcp-was-here: `api` throws plain errors that drop the status, so the refusal is read from a fresh request to the studio, and
// 3 s is a guess at how long a studio that is answering takes to give it. Once `api` keeps the status, read it from the reset
// and drop this.
const NO_WORKSPACE_STATUSES: readonly number[] = [401, 409];
const NO_WORKSPACE_CHECK_MS = 3_000;

async function refusedForWantOfWorkspace(error: Error): Promise<boolean> {
  // `fetch` rejects with a TypeError when nothing came back.
  if (error instanceof TypeError) return false;
  try {
    const response = await fetch("/api/session/meta", {
      signal: AbortSignal.timeout(NO_WORKSPACE_CHECK_MS),
    });
    return NO_WORKSPACE_STATUSES.includes(response.status);
  } catch {
    return false;
  }
}

export function Rail(): JSX.Element {
  const location = useStudio((s) => s.location);
  const progress = useStudio((s) => s.progress);
  const navigate = useStudio((s) => s.navigate);
  const resetProgress = useStudio((s) => s.resetProgress);
  const sessionMeta = useStudio((s) => s.sessionMeta);

  return (
    <aside className="rail" aria-label="Lab navigation">
      <button
        className="rail-brand"
        onClick={() => navigate({ labIdx: -1, stepIdx: 0 })}
      >
        <div className="mark">Everything GitHub Copilot</div>
        <div className="name">Lab Studio</div>
      </button>
      <nav>
        {TRACKS.map((track) => {
          const trackLabs = track.labIds.flatMap((labId) => {
            const lab = labs[labIndexById(labId)];
            return lab ? [lab] : [];
          });
          const trackSteps = trackLabs.flatMap((lab) => lab.steps);
          const trackDone = trackSteps.filter((s) => progress[s.key]).length;
          return (
            <div
              className="rail-track"
              key={track.id}
              role="group"
              aria-labelledby={`rail-${track.id}`}
            >
              <div className="rail-track-header" id={`rail-${track.id}`}>
                <div className="rail-track-eyebrow">
                  <span>Track {track.number}</span>
                  <span className="rail-track-progress">
                    {trackDone}/{trackSteps.length}
                  </span>
                </div>
                <div className="rail-track-title">{track.title}</div>
                <div className="rail-track-labs">
                  Labs {formatLabRange(track.labIds)}
                </div>
              </div>
              {trackLabs.map((lab) => {
                const labIdx = labIndexById(lab.id);
                const allDone = lab.steps.every((s) => progress[s.key]);
                const doneCount = lab.steps.filter(
                  (s) => progress[s.key],
                ).length;
                const isActive = location.labIdx === labIdx;
                return (
                  <div
                    className="rail-lab"
                    key={lab.id}
                    style={{ marginTop: isActive ? 10 : 2 }}
                  >
                    <button
                      className={`rail-lab-head${allDone ? " done" : ""}`}
                      onClick={() => navigate({ labIdx, stepIdx: 0 })}
                    >
                      <span className="num">{allDone ? "✓" : lab.number}</span>
                      <span>{lab.title}</span>
                      {!isActive && doneCount > 0 && !allDone ? (
                        <span style={{ marginLeft: "auto", opacity: 0.6 }}>
                          {doneCount}/{lab.steps.length}
                        </span>
                      ) : null}
                    </button>
                    {isActive ? (
                      <ul className="rail-steps">
                        {lab.steps.map((step, stepIdx) => (
                          <li key={step.key}>
                            <button
                              className={`rail-step${location.stepIdx === stepIdx ? " active" : ""}`}
                              onClick={() => navigate({ labIdx, stepIdx })}
                            >
                              <span
                                className={`punch${progress[step.key] ? " done" : ""}`}
                              />
                              <span>{step.title}</span>
                            </button>
                          </li>
                        ))}
                      </ul>
                    ) : null}
                  </div>
                );
              })}
            </div>
          );
        })}
      </nav>
      <div className="rail-foot">
        <button
          onClick={() => {
            if (
              !window.confirm(
                "Reset the workspace to its starting state and clear all progress?",
              )
            )
              return;
            // A signed-out visitor to the hosted studio, or one who has not started a workspace, has no bench session and no
            // workspace files: the reset request is refused, and this browser's progress is cleared all the same. Otherwise a
            // workspace may exist, and one that fails to reset keeps the progress and says why.
            void api
              .resetSandbox()
              .then(
                () => true,
                async (error: Error) => {
                  if (!sessionMeta && (await refusedForWantOfWorkspace(error)))
                    return true;
                  window.alert(`The workspace could not be reset: ${error.message}`);
                  return false;
                },
              )
              .then((reset) => {
                if (!reset) return;
                resetProgress();
                void refreshTree();
                window.location.reload();
              });
          }}
        >
          reset workspace
        </button>
      </div>
    </aside>
  );
}
