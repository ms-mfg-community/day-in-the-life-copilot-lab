/**
 * The eval file that step 2 uses, in three versions. They differ only in the cases they hold and in what the mock plays back:
 * the first two come from an agent that calls the reviewer every time, the third from one that leaves the second case alone.
 */

const playsReviewerCall = (stimulus: string): string => `    agent_environment:
      files:
        # The mock plays this back instead of running an agent. In it, the agent calls the reviewer.
        - src: "../../../evals/fixtures/mock-reviewer-dispatch.json"
          dest: ".mock-executor/${stimulus}.json"
`;

function withReviewerCall(stimulus: string): string {
  const name = /- name: (\S+)/.exec(stimulus)?.[1];
  if (!name || !stimulus.includes("\n    tags:\n")) throw new Error("A case needs a name, and tags below its prompt.");
  return stimulus.replace("\n    tags:\n", `\n${playsReviewerCall(name)}    tags:\n`);
}

export interface RoutingFiles {
  caseOneOnly: string;
  bothCases: string;
  betterAgent: string;
}

/** `spec` is the eval file with both cases and nothing for the mock to play back. */
export function routingFiles(spec: string): RoutingFiles {
  const [head, review, read] = spec.split(/^(?= {2}- name: )/m);
  if (!head || !review || !read) throw new Error("The eval file needs exactly the two routing cases.");
  const reviewed = head + withReviewerCall(review);
  return {
    caseOneOnly: `${reviewed.trimEnd()}\n`,
    bothCases: reviewed + withReviewerCall(read),
    betterAgent: reviewed + read,
  };
}
