import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, test } from "node:test";
import { fileURLToPath } from "node:url";

import {
    RULE_NAMES,
    checkCommitMessage,
    checkCommitMessageRules,
    checkDescription,
    commitTypeOf,
    emojiCount,
    isSkippedCommit,
    loadCommitMessageRules,
    parseCommitMessage,
    titleWithoutEmoji,
} from "../scripts/commit-message-checks.mjs";
import { ToolingError } from "../scripts/tooling.mjs";

const fixture = (name) => fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url));

const rules = loadCommitMessageRules(fixture("commit-rules/corpus.json"));
const rspriteRules = loadCommitMessageRules(fixture("commit-rules/rsprite.json"));
const repositoryRules = loadCommitMessageRules(fileURLToPath(new URL("../.github/commit-message-rules.json", import.meta.url)));
const corpus = JSON.parse(readFileSync(fixture("commit-message-corpus.json"), "utf8"));

const NEWLINE = String.fromCharCode(10);
const CARRIAGE_RETURN = String.fromCharCode(13);
const BUG = String.fromCodePoint(0x1f41b);
const E_ACUTE = String.fromCodePoint(0xe9);
const QUOTED_TEXT = /'([^']*)'/g;
const HYPHENS_AND_DASHES = /[-\u2010-\u2015]/u;

const ruleAndLine = (problem) => `${problem.rule} on line ${problem.line ?? "none"}`;

const detailsGitlintGives = (problem) => {
    const quoted = [...problem.message.matchAll(QUOTED_TEXT)].map((match) => match[1]);
    const numbers = problem.message.replace(QUOTED_TEXT, "").match(/[0-9]+/g) ?? [];
    const punctuation = /trailing punctuation \((.)\)/.exec(problem.message)?.[1];
    return [...quoted, ...numbers, ...(punctuation === undefined ? [] : [punctuation])];
};

const expectedResultOf = (sample) => sample.expected ?? sample.gitlint;

const problemsFor = (message, rulesToUse) => checkCommitMessage(message, rulesToUse).problems.map((problem) => problem.message);

describe("the corpus checked against gitlint 0.19.1", () => {
    test("the corpus has at least 60 samples, passing and failing", () => {
        assert.ok(corpus.length >= 60);
        assert.ok(corpus.some((sample) => expectedResultOf(sample).passes));
        assert.ok(corpus.some((sample) => !expectedResultOf(sample).passes));
    });

    test("every sample that departs from gitlint, or has no gitlint result, says why", () => {
        for (const sample of corpus) {
            assert.ok(sample.gitlint !== null || sample.expected !== undefined, sample.label);
            if (sample.expected !== undefined) {
                assert.match(sample.reason, /issue word rule|emoji rule/, sample.label);
            }
        }
    });

    test("only the issue word rule and the emoji rule have moved any sample away from gitlint", () => {
        const departures = corpus.filter((sample) => sample.gitlint !== null && sample.expected !== undefined);
        const issueWordDepartures = departures.filter((sample) => sample.reason.includes("issue word rule"));
        const emojiDepartures = departures.filter((sample) => sample.reason.includes("emoji rule"));
        assert.equal(issueWordDepartures.length + emojiDepartures.length, departures.length);
        assert.deepEqual(
            issueWordDepartures.map((sample) => sample.label),
            [
                "type test, scope readme",
                "issue word without a number",
                "issue word fixes",
                "issue number with no space before the hash",
                "issue word in the body only",
            ],
        );
        for (const sample of issueWordDepartures) {
            assert.deepEqual(
                sample.gitlint.problems.map((problem) => problem.rule),
                ["UC1"],
                sample.label,
            );
            assert.match(sample.gitlint.problems[0].message, /issue/, sample.label);
        }
        assert.deepEqual(
            emojiDepartures.map((sample) => sample.label),
            [
                "description of nine code points but fourteen UTF 16 units",
                "100 code points with an emoji at the end",
                "emoji at the end of the description",
                "keycap emoji starts with a digit",
                "emoji and nothing else",
            ],
        );
        for (const sample of emojiDepartures) {
            assert.equal(sample.expected.passes, false, `${sample.label} fails now`);
            assert.ok(sample.expected.problems.length >= sample.gitlint.problems.length, `${sample.label} has no fewer problems than gitlint gave`);
            assert.match(sample.expected.problems[0].message, /take the emojis? out\. Without (it|them) the title reads: '/, sample.label);
        }
    });

    for (const sample of corpus) {
        test(sample.label, () => {
            const expected = expectedResultOf(sample);
            const result = checkCommitMessage(sample.message, rules);
            assert.equal(result.problems.length === 0, expected.passes);
            assert.deepEqual(result.problems.map(ruleAndLine), expected.problems.map(ruleAndLine));
            result.problems.forEach((problem, index) => {
                const expectedProblem = expected.problems[index];
                const details =
                    sample.expected === undefined ? detailsGitlintGives(expectedProblem) : [expectedProblem.message];
                for (const detail of details) {
                    assert.ok(problem.message.includes(detail), `${problem.message} should mention ${detail}`);
                }
            });
        });
    }
});

describe("the issue word rule", () => {
    const issueProblemsFor = (message, rulesToUse = rules) =>
        checkCommitMessage(message, rulesToUse).problems.filter((problem) => problem.message.includes("issue word"));

    test("only the word issue in the title, in any case, needs a trailing number", () => {
        assert.equal(issueProblemsFor(`fix(repo): stop the issue with tags${NEWLINE}`).length, 1);
        assert.equal(issueProblemsFor(`fix(repo): stop the ISSUE with tags${NEWLINE}`).length, 1);
        assert.equal(issueProblemsFor(`fix(repo): stop the issue with tags #4${NEWLINE}`).length, 0);
        assert.equal(issueProblemsFor(`fix(repo): stop the issues with tags${NEWLINE}`).length, 0);
        assert.equal(issueProblemsFor(`fix(repo): resolves the race in tags${NEWLINE}`).length, 0);
    });

    test("the message keeps its wording and quotes the word issue", () => {
        assert.deepEqual(
            issueProblemsFor(`fix(repo): stop the Issue with tags${NEWLINE}`).map((problem) => problem.message),
            ["The message uses the issue word 'issue', so the title must end with the issue number as '#N', such as #12."],
        );
    });

    test("the body never counts while the rules file says so, and does when it is switched on", () => {
        const message = ["fix(repo): tighten the release tag checks", "", "This fixes the issue from the report."].join(NEWLINE);
        assert.equal(issueProblemsFor(message).length, 0);
        assert.equal(issueProblemsFor(message, { ...rules, issueWordsCountInBody: true }).length, 1);
    });
});

describe("how the problems read", () => {
    test("no message has a hyphen or dash outside the title or scope it quotes", () => {
        for (const sample of corpus) {
            for (const problem of checkCommitMessage(sample.message, rules).problems) {
                assert.doesNotMatch(problem.message.replace(QUOTED_TEXT, ""), HYPHENS_AND_DASHES, problem.message);
            }
        }
    });

    test("an emoji is named and the title is shown without it", () => {
        const [problem] = checkCommitMessage(`fix(repo): ${BUG} harden the release checks${NEWLINE}`, rules).problems;
        assert.equal(
            problem.message,
            "Titles no longer use emojis, so take the emoji out. Without it the title reads: 'fix(repo): harden the release checks'",
        );
    });
});

describe("reading a message the way gitlint does", () => {
    test("comment lines go and the scissors line ends the message", () => {
        const message = ["# a comment", "fix(repo): harden the checks", "", "Body text here.", "# ------------------------ >8 ------------------------", "diff"].join(NEWLINE);
        assert.deepEqual(parseCommitMessage(message, "#"), {
            title: "fix(repo): harden the checks",
            body: ["", "Body text here."],
        });
    });

    test("Windows line endings and a final newline leave no empty last line", () => {
        const message = ["fix(repo): harden the checks", "", "Body text here.", ""].join(CARRIAGE_RETURN + NEWLINE);
        assert.deepEqual(parseCommitMessage(message, "#").body, ["", "Body text here."]);
    });

    test("an empty message has an empty title and no body", () => {
        assert.deepEqual(parseCommitMessage("", "#"), { title: "", body: [] });
    });
});

describe("the corpus rules file", () => {
    test("it keeps the settings the corpus was recorded with, with neutral scope names", () => {
        assert.deepEqual(rules.types, ["feat", "fix", "chore", "docs", "refactor", "perf", "test", "ci", "build", "style", "init"]);
        assert.deepEqual(rules.scopes, [
            "status-badge-indicator",
            "garden-helper",
            "themebuilder",
            "form-field-checker",
            "batch-processing-helper",
            "budget-calculator",
            "panelkit",
            "frontend",
            "readme",
            "shared",
            "repo",
            "ci",
        ]);
        assert.deepEqual(rules.vagueWords, ["stuff", "wip", "misc", "things", "fix", "update", "changes", "tweak"]);
        assert.deepEqual(rules.issueWords, ["issue"]);
        assert.equal(rules.issueWordsCountInBody, false);
        assert.equal(rules.minimumDescriptionLength, 10);
        assert.equal(rules.scopeRestatementAllowance, 20);
        assert.equal(rules.titleMaximumLength, 100);
        assert.equal(rules.titleMinimumLength, 5);
        assert.equal(rules.bodyMinimumLength, 20);
        assert.deepEqual(rules.forbiddenTitleWords, ["WIP"]);
        assert.equal(rules.trailingPunctuation, "?:!.,;");
        assert.deepEqual(rules.skippedTitleStarts, ["Merge", "fixup!", "amend!", "squash!", "Revert"]);
        assert.equal(rules.commentCharacter, "#");
    });
});

describe("rsprite's rules: more issue words, counted in the body", () => {
    test("the rules file holds rsprite's types, scopes and issue words", () => {
        assert.deepEqual(rspriteRules.scopes, ["core", "catalogue", "finder", "tooling", "docs", "repo", "ci"]);
        assert.deepEqual(rspriteRules.issueWords, ["issue", "closes", "fixes", "resolves", "refs", "references", "relates"]);
        assert.equal(rspriteRules.issueWordsCountInBody, true);
    });

    const cases = [
        { title: "a plain feature passes", message: "feat(core): add a tag filter to Find", passes: true },
        { title: "the catalogue scope passes", message: "feat(catalogue): add the bank tabs to the sprite catalogue", passes: true },
        { title: "Dependabot's tooling prefix passes", message: "build(tooling): bump the development dependencies group with 2 updates", passes: true },
        { title: "Dependabot's ci prefix passes", message: "ci(ci): bump the github actions group with 3 updates", passes: true },
        { title: "a scope rsprite does not have fails", message: "feat(frontend): add a tag filter to Find", passes: false },
        { title: "an uppercase description fails", message: "chore(tooling): Bump the StyLua version", passes: false },
        { title: "a description that only restates the scope fails", message: "docs(docs): docs and more docs", passes: false },
        { title: "closes in the title needs a number", message: "fix(finder): closes the window on a reload", passes: false },
        { title: "closes in the title with a number passes", message: "fix(finder): closes the window on a reload #7", passes: true },
        { title: "fixes in the body needs a number in the title", message: "fix(core): stop the finder closing on a reload\n\nThis fixes the crash from the report.", passes: false },
        { title: "fixes in the body with a number in the title passes", message: "fix(core): stop the finder closing on a reload #9\n\nThis fixes the crash from the report.", passes: true },
        { title: "references in the body needs a number", message: "docs(docs): explain how the sprite lookup works\n\nThis references the old lookup notes.", passes: false },
        { title: "an emoji fails, as in every repository", message: `fix(core): ${BUG} stop the finder closing on a reload`, passes: false },
        { title: "an emoji at the end fails too", message: `fix(core): stop the finder closing on a reload ${BUG}`, passes: false },
        { title: "an emoji in the scope fails too", message: `fix(core ${BUG}): stop the finder closing on a reload`, passes: false },
        { title: "an accented letter now passes, since only emojis are refused", message: `docs(docs): explain the caf${E_ACUTE} example in the readme`, passes: true },
    ];

    for (const sample of cases) {
        test(sample.title, () => {
            const problems = problemsFor(`${sample.message}${NEWLINE}`, rspriteRules);
            assert.equal(problems.length === 0, sample.passes, problems.join(NEWLINE));
        });
    }

    test("the issue word problem names the word it found in the body", () => {
        assert.deepEqual(
            problemsFor(`fix(core): stop the finder closing on a reload${NEWLINE}${NEWLINE}This resolves the crash from the report.${NEWLINE}`, rspriteRules),
            ["The message uses the issue word 'resolves', so the title must end with the issue number as '#N', such as #12."],
        );
    });
});

describe("this repository's own rules file", () => {
    test("it has the usual types and this repository's scopes", () => {
        assert.deepEqual(repositoryRules.types, rules.types);
        assert.deepEqual(repositoryRules.scopes, ["ci", "actions", "workflows", "scripts", "tests", "docs", "repo"]);
    });

    test("titles for this repository read as they should", () => {
        assert.deepEqual(problemsFor(`feat(actions): add a small component for setting up Node${NEWLINE}`, repositoryRules), []);
        assert.equal(problemsFor(`feat(frontend): add a small component for setting up Node${NEWLINE}`, repositoryRules).length, 1);
    });
});

describe("loading a rules file", () => {
    const complete = JSON.parse(readFileSync(fixture("commit-rules/corpus.json"), "utf8"));
    const refusal = (value) => () => checkCommitMessageRules(value, "rules.json");

    test("every setting the checker reads is named, and the fixtures hold them all", () => {
        assert.deepEqual([...RULE_NAMES].sort(), Object.keys(complete).sort());
    });

    test("a missing file, broken JSON or a list instead of an object is refused", () => {
        assert.throws(() => loadCommitMessageRules("missing.json", () => { throw new Error("nope"); }), /There is no commit message rules file at missing\.json\./);
        assert.throws(() => loadCommitMessageRules("broken.json", () => "{"), /broken\.json is not valid JSON/);
        assert.throws(refusal([]), /must hold one JSON object/);
        assert.throws(refusal(null), ToolingError);
    });

    test("a missing setting, a wrong kind of value and an unknown setting are each named", () => {
        const { scopes, ...withoutScopes } = complete;
        assert.ok(scopes.length > 0);
        assert.throws(refusal(withoutScopes), /scopes is missing\./);
        assert.throws(refusal({ ...complete, titleMaximumLength: "100" }), /titleMaximumLength must be a whole number/);
        assert.throws(refusal({ ...complete, issueWordsCountInBody: "yes" }), /issueWordsCountInBody must be true or false/);
        assert.throws(refusal({ ...complete, commentCharacter: "##" }), /commentCharacter must be a single character/);
        assert.throws(refusal({ ...complete, vagueWords: ["stuff", ""] }), /vagueWords must be a list of words/);
        assert.throws(refusal({ ...complete, typos: true }), /typos is not a setting the checker knows/);
        assert.throws(refusal({ ...complete, types: [] }), /types must name at least one/);
    });

    test("every problem is listed at once, under the file's name", () => {
        assert.throws(refusal({ ...complete, titleMaximumLength: -1, typos: 1 }), (error) => {
            assert.ok(error instanceof ToolingError);
            assert.match(error.message, /^The commit message rules in rules\.json cannot be used:\n/);
            assert.match(error.message, /titleMaximumLength must be a whole number/);
            assert.match(error.message, /typos is not a setting/);
            return true;
        });
    });

    test("a complete rules file comes back unchanged", () => {
        assert.equal(checkCommitMessageRules(complete, "rules.json"), complete);
    });
});

describe("the helpers the PR title check uses", () => {
    test("a title with no emoji after the colon gives nothing to strip", () => {
        assert.equal(titleWithoutEmoji("fix(repo): harden the checks"), null);
        assert.equal(titleWithoutEmoji("no colon here"), null);
    });

    test("every emoji in the title is taken out, and the spaces around it tidied", () => {
        const suggestions = [
            [`${BUG} fix(repo): harden the checks`, "fix(repo): harden the checks"],
            [`fix${BUG}(repo): harden the checks`, "fix(repo): harden the checks"],
            [`fix(${BUG}repo): harden the checks`, "fix(repo): harden the checks"],
            [`fix(repo ${BUG}): harden the checks`, "fix(repo): harden the checks"],
            [`fix(repo):${BUG}harden the checks`, "fix(repo): harden the checks"],
            [`fix(repo):  ${BUG}  harden the checks`, "fix(repo): harden the checks"],
            [`fix(repo): harden ${BUG} ${BUG} the checks`, "fix(repo): harden the checks"],
            [`fix(repo): harden${BUG}the checks`, "fix(repo): harden the checks"],
            [`fix(repo): harden the checks ${BUG}.`, "fix(repo): harden the checks."],
            [`fix(repo): harden the checks #4 ${BUG}`, "fix(repo): harden the checks #4"],
        ];
        for (const [title, plain] of suggestions) {
            assert.equal(titleWithoutEmoji(title), plain, title);
        }
    });

    test("each emoji is counted once, however many code points it has", () => {
        const PERSON_AT_A_COMPUTER = String.fromCodePoint(0x1f469, 0x200d, 0x1f4bb);
        const FLAG = String.fromCodePoint(0x1f1ec, 0x1f1e7);
        const THUMB_WITH_SKIN_TONE = String.fromCodePoint(0x1f44d, 0x1f3fd);
        const KEYCAP_ONE = "1\ufe0f\u20e3";
        assert.equal(emojiCount(`a ${PERSON_AT_A_COMPUTER} b`), 1);
        assert.equal(emojiCount(`a ${FLAG} b ${THUMB_WITH_SKIN_TONE} c ${KEYCAP_ONE}`), 3);
        assert.equal(emojiCount(`fix(repo): ${E_ACUTE}lan, 90\u00b0 and \u2192`), 0);
    });

    test("one emoji and several are worded apart", () => {
        assert.match(problemsFor(`fix(repo): harden the checks ${BUG}${NEWLINE}`, rules)[0], /take the emoji out\. Without it/);
        assert.match(problemsFor(`fix(repo): ${BUG} harden the checks ${BUG}${NEWLINE}`, rules)[0], /take the emojis out\. Without them/);
    });

    test("the type still comes from a title with an emoji in it, for the label", () => {
        assert.equal(commitTypeOf(`feat(repo ${BUG}): add the party mode to the page`, rules), "feat");
    });

    test("the type comes from a passing title, and from none that is skipped or malformed", () => {
        assert.equal(commitTypeOf("ci(repo): run only the selftests a pull request touches", rules), "ci");
        assert.equal(commitTypeOf('Revert "ci(repo): run only the selftests"', rules), null);
        assert.equal(commitTypeOf("fixup! ci(repo): run only the selftests", rules), null);
        assert.equal(commitTypeOf("whatever this is", rules), null);
    });

    test("every skipped start is skipped, and only at the start", () => {
        for (const start of rules.skippedTitleStarts) {
            assert.equal(isSkippedCommit(`${start} something`, rules), true);
            assert.equal(isSkippedCommit(`fix(repo): ${start} something`, rules), false);
        }
    });

    test("the description checks come back in order", () => {
        assert.deepEqual(
            checkDescription("Fix it", rules).map((problem) => problem.kind),
            ["length", "vague", "lowercase"],
        );
        assert.deepEqual(checkDescription("harden the release checks", rules), []);
    });
});
