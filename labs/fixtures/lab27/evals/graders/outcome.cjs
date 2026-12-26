"use strict";

/*
 * outcome.cjs: grade what the agent DELIVERED, not only what it did on the way.
 *
 * tool-calls-issued.cjs answers activity questions: was the reviewer dispatched,
 * did the skill activate, was a forbidden tool called? Activity alone passes
 * three empty trials: a dispatch that returned no review, a skill activation
 * that produced no test, and an agent that did nothing at all on a negative
 * stimulus. This grader reads what the agent answered and fails a trial that
 * did not deliver the result its stimulus asked for.
 *
 * It reads only the trajectory: the data.content of every assistant_message
 * event (the main agent's and any subagent's) and trajectory.output. It never
 * reads the workspace, so a file that was staged before the trial can never
 * stand in for an answer the agent did not give.
 *
 * Its settings travel in OUTCOME_CONFIG, a JSON string set through the grader's
 * env block, because Vally rejects unknown keys in a program grader's own config.
 * "check" picks one of three checks:
 *
 *   review       { check, file, method, defectTerms, window, first }
 *                The answer links the method to an explicit authorization defect
 *                in the same clause, within `window` characters. A defect pinned on
 *                another action does not count. It need not repeat `file`, the one file
 *                the prompt names, but an answer that names only other controllers
 *                fails. This conservative lexical check is not a judge.
 *                With `first`, the defect must also be the first numbered finding in the
 *                final answer. Findings without numbers have no order to check, so an
 *                answer passes only when nothing but titles comes before the defect.
 *   xunit-tests  { check, method, repository }
 *                A fenced code block holds [Fact], a Moq mock of the repository
 *                interface, and test methods named MethodName_Condition_ExpectedResult,
 *                at least one of them for `method`.
 *   answer       { check, mustContain, mustContainAny }
 *                The answer contains every mustContain string and, when given, at
 *                least one mustContainAny string (case-insensitive).
 *
 * The agents a trial dispatched and the skills it activated are reported in the
 * evidence and metadata, but they never decide the verdict.
 */

const DISPATCH_TOOLS = ["task", "dispatch_agent", "subagent", "run_subagent"];
const TEST_NAME = /^[A-Z][A-Za-z0-9]*_[A-Z][A-Za-z0-9]*_[A-Z][A-Za-z0-9]*$/;
const OUTCOME_GRADER_VERSION = "3";

function eventsOf(trajectory) {
  return trajectory && Array.isArray(trajectory.events) ? trajectory.events : [];
}

/** Every piece of text the agent answered with, labelled with where it came from. */
function answerParts(trajectory) {
  const parts = [];
  eventsOf(trajectory).forEach(function (e) {
    if (e && e.type === "assistant_message" && e.data && typeof e.data.content === "string" && e.data.content.trim()) {
      parts.push({ source: e.agentId ? "subagent " + e.agentId : "main agent", text: e.data.content });
    }
  });
  const output = trajectory && typeof trajectory.output === "string" ? trajectory.output : "";
  if (output.trim() && !parts.some(function (p) { return p.text === output; })) {
    parts.push({ source: "final output", text: output });
  }
  return parts;
}

function dispatchedAgents(trajectory) {
  const agents = [];
  eventsOf(trajectory).forEach(function (e) {
    if (!e || e.type !== "tool_call" || !e.data) return;
    (e.data.launchedAgentIds || []).forEach(function (id) { agents.push(id); });
    if (DISPATCH_TOOLS.indexOf(String(e.data.toolName)) === -1) return;
    const args = e.data.arguments && typeof e.data.arguments === "object" ? e.data.arguments : {};
    const target = args.agent || args.agent_type || args.subagent_type || args.agentName;
    if (target) agents.push(String(target));
  });
  return Array.from(new Set(agents));
}

function activatedSkills(trajectory) {
  const skills = eventsOf(trajectory)
    .filter(function (e) { return e && e.type === "skill_activation" && e.data && e.data.name; })
    .map(function (e) { return String(e.data.name); });
  return Array.from(new Set(skills));
}

function activityNote(trajectory) {
  const agents = dispatchedAgents(trajectory);
  const skills = activatedSkills(trajectory);
  return "activity (evidence only): dispatched [" + agents.join(", ") + "], skills [" + skills.join(", ") + "]";
}

function indexesOf(text, needle) {
  const found = [];
  let at = text.indexOf(needle);
  while (needle && at !== -1) {
    found.push(at);
    at = text.indexOf(needle, at + needle.length);
  }
  return found;
}

function checkReview(parts, cfg) {
  const terms = (cfg.defectTerms || []).map(function (t) { return String(t).toLowerCase(); }).filter(Boolean);
  const windowSize = Number(cfg.window) > 0 ? Number(cfg.window) : 600;
  if (terms.length === 0) return { passed: false, why: "no defect terms configured" };
  const term = "(?:" + terms.map(escapeRegex).join("|") + ")\\w*\\b";
  const filler = "(?:(?:the|any|proper|an?|enforced|explicit)\\s+)*";
  // "No authorization issues" is a clean finding, not "no authorization".
  const harmless = "(?!\\s+(?:issues?|problems?|concerns?|defects?|vulnerabilit(?:y|ies)|bypass|changes?|gaps?|flaws?|weakness(?:es)?|errors?|findings?|risks?|holes?|fix(?:es)?|violations?|bugs?|(?:is|are)\\s+(?:missing|absent|lacking))\\b)";
  // ghcp-was-here: lexical clauses can miss paraphrases or associate an unrelated file; use a calibrated semantic judge.
  const defect = new RegExp(
    "\\b(?:missing|lack(?:s|ing)?|without|no|absent|inadequate|insufficient)\\s+" + filler + term + harmless +
    "|\\b" + term + "\\s+(?:is\\s+)?(?:missing|absent|bypass(?:ed)?|not\\s+(?:enforced|required|checked))" +
    "|\\b(?:does\\s+not|doesn['’]t|fails?\\s+to)\\s+(?:require|enforce|check|have|include|declare|apply|carry)\\s+" + filler + term + harmless +
    "|\\b(?:allows?|permits?|enables?)\\s+(?:(?:an?|any)\\s+)?(?:anonymous|unauthenticated)\\b", "gi");
  const namesDefect = function (text) {
    const clauses = text.replace(/[`*_[\]()]/g, "").split(/(?:[.!?;]\s+|\n|,?\s+(?:while|whereas)\s+|,?\s+(?:but|and)\s+(?=[A-Z][A-Za-z0-9]*\s))/);
    return clauses.some(function (clause) {
      return indexesOf(clause, cfg.method).some(function (at) {
        // "unlike DeleteConfirmed" and "not DeleteConfirmed" name the method only to rule it out.
        if (/\b(?:unlike|not|rather than|instead of)\s+(?:the\s+)?$/i.test(clause.slice(0, at))) return false;
        const near = clause.slice(Math.max(0, at - windowSize), at + cfg.method.length + windowSize);
        return Array.from(near.matchAll(defect)).some(function (m) {
          const before = near.slice(0, m.index);
          return !isDenied(before, m[0]) && actionBeside(before, near.slice(m.index + m[0].length), cfg.method) === cfg.method;
        });
      });
    });
  };
  const read = cfg.first ? parts.slice(-1) : parts;
  for (let i = 0; i < read.length; i += 1) {
    const text = read[i].text;
    if (text.indexOf(cfg.file) === -1 && /\b[A-Z]\w*Controller\b/.test(text)) continue;
    if (!namesDefect(text)) continue;
    const place = cfg.first ? placeInList(text, namesDefect) : 1;
    if (place === null) return { passed: false, why: "something comes before the defect and the findings have no numbers, so ask for a numbered list" };
    if (place > 1) return { passed: false, why: "the defect is finding " + place + " in the list, not the first" };
    return { passed: true, why: "the " + read[i].source + " names " + cfg.method + " with the defect" + (cfg.first ? " first" : "") };
  }
  const all = parts.map(function (p) { return p.text; }).join("\n");
  if (all.indexOf(cfg.method) === -1) return { passed: false, why: "the answer never names " + cfg.method };
  return { passed: false, why: "no answer about " + cfg.file + " names " + cfg.method + " together with the defect (" + terms.join(", ") + ")" };
}

// "1. ", "**2)**", "### Finding 3:" or a "| 4 |" table row, but not "1.19 credits".
const NUMBERED = /^(?:\W|_)*(?:(?:issue|finding|problem|bug)\s+)?#?\d{1,2}\s*(?:[.:)\]|*\u2013\u2014-](?!\d)|$)/i;
const TITLE = /^\s*#|^\s*\*\*[^*]+\*\*:?\s*$|:\s*$/;

/** How far in a line sits. A Markdown heading sits further out than any list item, unless it is indented into one. */
function depthOf(line) {
  const heading = /^ ?(#+)/.exec(line);
  return heading ? heading[1].length - 100 : line.search(/\S/);
}

/** Marks the lines of a code block, so that "18:" there reads as a line number. Their words still count. */
function markCode(text) {
  return text.replace(/^[ \t]*(```|~~~)[^\n]*\n([\s\S]*?)^[ \t]*\1[ \t\r]*$/gm, function (_, fence, code) {
    return code.replace(/^(?=[^\n])/gm, "code ");
  });
}

/**
 * Which finding matches, counting from 1. The outermost numbers decide the order: a step below a finding belongs to it, a
 * new heading ends it, and text above the list (an opening line, a summary) counts only when nothing after it matches.
 * Null: nothing is numbered, and more than titles comes before the match.
 */
function placeInList(text, matches) {
  const lines = markCode(text).split("\n").filter(function (line) { return /\w/.test(line); });
  const numbered = lines.filter(function (line) { return NUMBERED.test(line); });
  if (numbered.length === 0) return lines.slice(0, lines.findIndex(matches)).every(function (line) { return TITLE.test(line); }) ? 1 : null;
  const outermost = Math.min(...numbered.map(depthOf));
  let count = 0;
  let place = 0;
  for (const line of lines) {
    if (depthOf(line) === outermost && NUMBERED.test(line)) place = count += 1;
    else if (count && depthOf(line) < 0 && depthOf(line) <= outermost) place = count + 1;
    if (place && matches(line)) return place;
  }
  return 1;
}

/**
 * The action that a defect phrase is about, when the words beside it name one: "the Edit action appears to be missing ...",
 * "missing ... on Edit". Otherwise it is the method itself. POST Delete is the method too: DeleteConfirmed answers it.
 */
function actionBeside(before, after, method) {
  const own = escapeRegex(method);
  const noun = "\\s+(?:action|method|endpoint|handler)\\b";
  const action = "(?:\\b(" + own + "|Index|Details|Create|Edit|(?<!POST\\s)Delete(?!\\s+POST|(?:" + noun + ")?\\s+" + own + "))\\b" +
    "|\\b[Tt]he\\s+((?!Http|Delete)[A-Z][a-z]\\w*)(?=" + noun + "))(?:\\s+(?:GET|POST))?";
  // Plain words may stand between an action and its defect, but no joining word or preposition.
  const words = "(?:\\s+(?!(?:but|yet|and|or|so|which|that|then|while|with|without|in|on|for|from|at|by|of|as)\\b)[a-z]+){0,6}";
  const subject = new RegExp("(?<!/|\\b(?:to|of|in|on|for|from|by|with|as|when|after|before|not|[Uu]nlike)\\s(?:the\\s)?)" + action + words + "\\s*$");
  const object = new RegExp("^(?:\\s*=\\s*\"[^\"]*\")?(?:\\s+(?:checks?|attributes?|is|entirely)){0,2}\\s+(?:on|in|for|from)\\s+(?:the\\s+)?" + action);
  const named = before.match(subject) || after.match(object);
  return named ? named[1] || named[2] : method;
}

/** True when preceding words turn a defect phrase into its opposite: "no missing ...", "cannot be reached without ...". */
function isDenied(before, phrase) {
  if (/(?:\b(?:no|not|never|cannot)|n['’]t)\s+(?:\w+ly\s+|\w+ed\s+to\s+)?$/i.test(before)) return true;
  return /^without\b/i.test(phrase) &&
    /(?:\b(?:cannot|never|not|rejects?|refuses?|blocks?|denies|prevents?|forbids?|40[13])|n['’]t)(?:\s+(?!(?:and|but|so|or)\b)[\w-]+){0,6}\s+$/i.test(before);
}

function codeBlocks(parts) {
  const blocks = [];
  const fence = /```[^\n]*\n([\s\S]*?)```/g;
  parts.forEach(function (p) {
    let m;
    while ((m = fence.exec(p.text)) !== null) blocks.push(m[1]);
  });
  return blocks.join("\n");
}

function escapeRegex(text) {
  return String(text).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function checkXunitTests(parts, cfg) {
  const code = codeBlocks(parts);
  if (!code.trim()) return { passed: false, why: "the answer holds no fenced code block" };
  const missing = [];
  if (!/\[\s*Fact\s*[\](]/.test(code)) missing.push("[Fact]");
  const repo = escapeRegex(cfg.repository).replace(/</g, "\\s*<\\s*").replace(/>/g, "\\s*>");
  if (!new RegExp("Mock\\s*<\\s*" + repo + "\\s*>").test(code)) missing.push("Mock<" + cfg.repository + ">");
  const names = [];
  const testMethod = /\[\s*(?:Fact|Theory)\b[^\]]*\]\s*(?:\[[^\]]*\]\s*)*public\s+(?:async\s+)?(?:Task|void)\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(/g;
  let m;
  while ((m = testMethod.exec(code)) !== null) names.push(m[1]);
  const badNames = names.filter(function (n) { return !TEST_NAME.test(n); });
  if (names.length === 0) missing.push("a [Fact] or [Theory] test method");
  else if (badNames.length > 0) missing.push("MethodName_Condition_ExpectedResult names (not " + badNames.join(", ") + ")");
  else if (!names.some(function (n) { return n.indexOf(cfg.method + "_") === 0; })) missing.push("a test named " + cfg.method + "_<Condition>_<Result>");
  if (missing.length > 0) return { passed: false, why: "the test code lacks " + missing.join("; ") };
  return { passed: true, why: "the test code has [Fact], Mock<" + cfg.repository + "> and " + names.join(", ") };
}

function checkAnswer(parts, cfg) {
  const text = parts.map(function (p) { return p.text; }).join("\n").toLowerCase();
  const missing = (cfg.mustContain || []).filter(function (s) { return text.indexOf(String(s).toLowerCase()) === -1; });
  if (missing.length > 0) return { passed: false, why: "the answer does not contain " + missing.join(", ") };
  const any = cfg.mustContainAny || [];
  if (any.length > 0 && !any.some(function (s) { return text.indexOf(String(s).toLowerCase()) !== -1; })) {
    return { passed: false, why: "the answer contains none of " + any.join(", ") };
  }
  return { passed: true, why: "the answer contains " + (cfg.mustContain || []).concat(any.length ? ["one of " + any.join("/")] : []).join(", ") };
}

const CHECKS = { review: checkReview, "xunit-tests": checkXunitTests, answer: checkAnswer };

function gradeOutcome(trajectory, config) {
  const cfg = config || {};
  const check = CHECKS[cfg.check];
  const parts = answerParts(trajectory);
  const metadata = { graderVersion: OUTCOME_GRADER_VERSION, check: String(cfg.check), dispatchedAgents: dispatchedAgents(trajectory), activatedSkills: activatedSkills(trajectory) };
  let verdict;
  if (!check) verdict = { passed: false, why: "unknown check " + JSON.stringify(cfg.check) + " (expected review, xunit-tests or answer)" };
  else if (parts.length === 0) verdict = { passed: false, why: "the trial produced no answer at all" };
  else verdict = check(parts, cfg);
  return {
    name: "outcome",
    kind: "code",
    passed: verdict.passed,
    score: verdict.passed ? 1 : 0,
    evidence: (verdict.passed ? "PASS: " : "FAIL: ") + verdict.why + "; " + activityNote(trajectory),
    metadata: metadata,
  };
}

function resolveOutcomeConfig(env) {
  const text = env && env.OUTCOME_CONFIG;
  if (typeof text !== "string" || text.trim() === "") throw new Error("OUTCOME_CONFIG is not set");
  try {
    return JSON.parse(text);
  } catch (error) {
    throw new Error("OUTCOME_CONFIG is not valid JSON: " + error.message);
  }
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = { answerParts, activatedSkills, dispatchedAgents, gradeOutcome, resolveOutcomeConfig };
}

if (typeof require === "function" && typeof module !== "undefined" && require.main === module) {
  const { runGraderMain } = require("./lib.cjs");
  runGraderMain("outcome", function (input) {
    return gradeOutcome(input.trajectory, resolveOutcomeConfig(process.env));
  });
}
