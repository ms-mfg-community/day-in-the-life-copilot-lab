import { Fragment } from "react";
import { Drawer } from "../../kit";
import { Choice, ChoiceSet } from "./Controls.js";
import { attemptsText, evidenceFor, type Evidence, type ProvenanceResult, type TimelineRecord } from "./console-state.js";
import { clockOf, dayOf, shortKey } from "./provenance.js";
import "./timeline.css";

/**
 * The provenance preset's rows: one feature's union timeline in time order, a key to highlight, the what-if that hides the span key,
 * and under the timeline the evidence for the key in view. It renders a result that console-state.ts computed and decides nothing.
 * Records are listed under the day they fall on, so a row carries only the time of day. The note that the canonical query is a
 * union, not a join, heads the drawer of earlier records, where it costs the step no words until a learner opens them.
 */

const fileName = (path: string): string => path.split("/").pop() ?? path;

const kindLabel = ({ row }: TimelineRecord): string => (row.Kind === "sessions" && !row.Joined ? "unjoined session telemetry" : row.Kind);

/** What a SHA on a row is checked against: for a decision, a stage record that carries it; for a stage record, today's file. */
function shaTags({ row, revision }: TimelineRecord): { text: string; ok: boolean | null }[] {
  const recorded =
    row.Kind !== "approval" || !row.ArtifactSha
      ? []
      : [
          row.Verified === "decision on a recorded stage artifact"
            ? { text: "recorded artifact", ok: true }
            : { text: "no matching stage artifact", ok: false },
        ];
  return [...recorded, ...(revision === "" ? [] : [{ text: revision, ok: null }])];
}

function Row({ record, selected }: { record: TimelineRecord; selected: boolean }): JSX.Element {
  const { row } = record;
  return (
    <li
      className="qc-row"
      data-kind={row.Kind}
      data-joined={row.Joined}
      data-key={row.CorrelationKey}
      data-selected={selected}
      aria-current={selected ? "true" : undefined}
    >
      <time className="qc-when" dateTime={row.Time}>
        {clockOf(row.Time)}
      </time>{" "}
      <div className="qc-body">
        <span className="qc-kind">{kindLabel(record)}</span>{" "}
        {row.Joined ? <span className="qc-key">{shortKey(row.CorrelationKey)}</span> : null}{" "}
        <span className="qc-detail">{row.Detail}</span>{" "}
        {row.Who || row.ArtifactSha ? (
          <span className="qc-meta">
            {row.Who ? <span className="qc-who">{row.Who}</span> : null}{" "}
            {row.Artifact ? <span className="qc-file">{fileName(row.Artifact)}</span> : null}{" "}
            {row.ArtifactSha ? <code className="qc-sha">{row.ArtifactSha}</code> : null}
            {shaTags(record).map((tag) => (
              <Fragment key={tag.text}>
                {" "}
                <span className="qc-tag" data-ok={tag.ok === null ? undefined : tag.ok}>
                  {tag.text}
                </span>
              </Fragment>
            ))}
          </span>
        ) : null}
      </div>
    </li>
  );
}

/** The records in order, in one list for each day they fall on. */
function Timeline({ records, selected }: { records: readonly TimelineRecord[]; selected: string | null }): JSX.Element {
  const days = records.reduce<{ day: string; records: TimelineRecord[] }[]>((groups, record) => {
    const day = dayOf(record.row.Time);
    const last = groups[groups.length - 1];
    return last?.day === day ? [...groups.slice(0, -1), { day, records: [...last.records, record] }] : [...groups, { day, records: [record] }];
  }, []);
  return (
    <div className="qc-days" data-qc="timeline">
      {days.map(({ day, records: ofDay }) => (
        <div key={day} className="qc-day" data-day={day}>
          <p className="qc-day-label">{day}</p>
          <ol className="qc-timeline" aria-label={`Provenance records on ${day}, UTC, in time order`}>
            {ofDay.map((record, index) => (
              <Row key={index} record={record} selected={selected !== null && record.row.CorrelationKey === selected} />
            ))}
          </ol>
        </div>
      ))}
    </div>
  );
}

function EvidencePanel({ evidence }: { evidence: Evidence }): JSX.Element {
  return (
    <section className="qc-evidence" data-qc="evidence" aria-label="Evidence for the highlighted key">
      <p data-qc="evidence-key">
        Key <strong className="qc-key-full">{evidence.key}</strong>
      </p>
      {evidence.earlier.map(({ sha, file }) => (
        <p key={sha} data-qc="evidence-revision">
          <code>{sha}</code> is an earlier revision: {file} changed since.
        </p>
      ))}
      {evidence.logs.map((log) => (
        <p key={log.gate} data-qc="evidence-log">
          Run log {log.attempts[0] ? dayOf(log.attempts[0].Completed) : ""}, {log.gate}: {attemptsText(log.attempts)}.{" "}
          {log.paused ? (
            <>
              <code>paused</code> is logged for a reject and a plain pause: it proves no verdict.
            </>
          ) : null}
        </p>
      ))}
    </section>
  );
}

export function ProvenanceView({
  result,
  selected,
  onKey,
  onHide,
}: {
  result: ProvenanceResult;
  selected: string | null;
  onKey: (key: string) => void;
  onHide: () => void;
}): JSX.Element {
  const earlier = result.records.slice(0, result.earlier);
  const story = result.records.slice(result.earlier);
  const evidence = selected === null ? null : evidenceFor(result, selected);
  return (
    <div className="qc-view" data-qc-view="provenance" data-key-hidden={result.spanKeyHidden}>
      <h3 className="qc-h">provenance, {result.feature} (UTC)</h3>
      <ChoiceSet label="Highlight a key">
        {result.keys.map((key) => (
          <Choice key={key} pressed={selected === key} onPress={() => onKey(key)} accessibleName={key}>
            {shortKey(key)}
          </Choice>
        ))}
      </ChoiceSet>
      <div className="qc-toggle">
        <Choice pressed={result.spanKeyHidden} onPress={onHide}>
          Hide the span key
        </Choice>
      </div>
      {result.spanKeyHidden ? (
        <p className="qc-why" data-qc="hidden-note">
          No span key: sessions join nothing.
        </p>
      ) : null}
      {earlier.length > 0 ? (
        <Drawer title={`Earlier records (${earlier.length})`}>
          <p className="qc-why" data-qc="union-note">
            The canonical query is a union grouped by CorrelationKey, not a four-way join.
          </p>
          <Timeline records={earlier} selected={selected} />
        </Drawer>
      ) : null}
      <Timeline records={story} selected={selected} />
      {evidence ? <EvidencePanel evidence={evidence} /> : null}
    </div>
  );
}
