import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
    INTERNAL_REUSABLE_WORKFLOWS,
    actionPaths,
    allSteps,
    interfaceOf,
    isReusable,
    jobsOf,
    largeComponentPaths,
    readText,
    reusableWorkflowPaths,
    runBlocks,
    stepsOf,
    workflowPaths,
} from "./repository-files.mjs";

const workflows = workflowPaths().map((path) => ({ path, text: readText(path) }));
const actions = actionPaths().map((path) => ({ path, text: readText(path) }));
const everything = [...workflows, ...actions];

const LARGE_COMPONENTS = [
    ".github/workflows/generated-check.yml",
    ".github/workflows/lua-checks.yml",
    ".github/workflows/pr-title.yml",
    ".github/workflows/release.yml",
    ".github/workflows/tests.yml",
];

const SMALL_COMPONENTS = [
    "actions/comment-checks-summary/action.yml",
    "actions/label-pull-request/action.yml",
    "actions/setup-lua-tools/action.yml",
    "actions/setup-node/action.yml",
    "actions/test-zips/action.yml",
];

const CHECKOUT_PAIR = [
    [
        "        name: Check out the calling repository",
        "        uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1",
        "        with:",
        "          path: caller",
        "          persist-credentials: false",
    ].join("\n"),
    [
        "        name: Check out the components at the called commit",
        "        uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1",
        "        with:",
        "          repository: ${{ job.workflow_repository }}",
        "          ref: ${{ job.workflow_sha }}",
        "          path: ci",
        "          persist-credentials: false",
    ].join("\n"),
];

describe("what the repository holds", () => {
    test("the large components are the reusable workflows, and nothing else is reusable", () => {
        assert.deepEqual(largeComponentPaths(), LARGE_COMPONENTS);
    });

    test("the only other reusable workflows are the test and self test, which Release on merge calls", () => {
        assert.deepEqual(reusableWorkflowPaths(), [...LARGE_COMPONENTS, ...INTERNAL_REUSABLE_WORKFLOWS].sort());
        for (const path of INTERNAL_REUSABLE_WORKFLOWS) {
            assert.match(readText(path), /^on:\n {2}pull_request:\n {2}workflow_call:\n\n/m, path);
        }
    });

    test("the small components are the five composite actions", () => {
        assert.deepEqual(actionPaths(), SMALL_COMPONENTS);
        for (const { path, text } of actions) {
            assert.match(text, /^ {2}using: composite$/m, path);
        }
    });
});

describe("triggers, secrets and permissions", () => {
    test("nothing uses pull_request_target, workflow_run or secrets: inherit", () => {
        for (const { path, text } of everything) {
            assert.doesNotMatch(text, /pull_request_target|workflow_run|secrets:\s*inherit/, path);
        }
    });

    test("no workflow or component reads a secret", () => {
        for (const { path, text } of everything) {
            assert.doesNotMatch(text, /\bsecrets\b/, path);
        }
    });

    test("every reusable workflow grants nothing at the top, and every other workflow states its top permissions", () => {
        for (const { path, text } of workflows) {
            if (isReusable(text)) {
                assert.match(text, /^permissions: \{\}$/m, path);
            } else {
                assert.match(text, /^permissions:/m, path);
            }
        }
    });

    test("every job states its own permissions", () => {
        for (const { path, text } of workflows) {
            for (const job of jobsOf(text)) {
                assert.ok(job.lines.some((line) => /^ {4}permissions:/.test(line)), `${path} job ${job.id}`);
            }
        }
    });

    test("in the large components, only the label, comment and publish jobs can write, and each writes only what it needs", () => {
        const writers = workflows.flatMap(({ path, text }) =>
            LARGE_COMPONENTS.includes(path)
                ? jobsOf(text).flatMap((job) => job.lines.filter((line) => /: write$/.test(line)).map((line) => `${path} ${job.id} ${line.trim()}`))
                : [],
        );
        assert.deepEqual(writers.sort(), [
            ".github/workflows/lua-checks.yml comment pull-requests: write",
            ".github/workflows/pr-title.yml label pull-requests: write",
            ".github/workflows/release.yml publish contents: write",
        ]);
    });
});

describe("releasing on merge", () => {
    const path = ".github/workflows/release-on-merge.yml";
    const text = readText(path);
    const jobs = Object.fromEntries(jobsOf(text).map((job) => [job.id, job.lines.join("\n")]));

    test("it runs only for a push to main, one run at a time, never cancelling a running one", () => {
        assert.match(text, /^on:\n {2}push:\n {4}branches:\n {6}- main\n\n/m);
        assert.match(text, /^concurrency:\n {2}group: release-on-merge\n {2}cancel-in-progress: false\n\npermissions: \{\}$/m);
    });

    test("only the tag and release jobs write contents, and the self test keeps its pull request grant", () => {
        const writes = Object.entries(jobs).flatMap(([id, lines]) =>
            lines
                .split("\n")
                .filter((line) => /: write$/.test(line))
                .map((line) => `${id} ${line.trim()}`),
        );
        assert.deepEqual(writes, ["self-test pull-requests: write", "tag contents: write", "release contents: write"]);
    });

    test("no workflow but it and the release component can write contents", () => {
        const writers = workflows.filter(({ text: workflowText }) => /contents: write/.test(workflowText)).map(({ path: workflow }) => workflow);
        assert.deepEqual(writers, [path, ".github/workflows/release.yml"]);
    });

    test("the tag waits for the plan, the tests and the self test, and the release waits for the tag", () => {
        assert.match(jobs.tag, /\n {4}needs:\n {6}- plan\n {6}- test\n {6}- self-test\n {4}if: needs\.plan\.outputs\.release == 'true'\n/);
        assert.match(jobs.test, /\n {4}uses: \.\/\.github\/workflows\/test\.yml$/);
        assert.match(jobs["self-test"], /\n {4}uses: \.\/\.github\/workflows\/self-test\.yml$/);
        assert.match(jobs.release, /\n {4}needs:\n {6}- plan\n {6}- tag\n/);
        assert.match(jobs.release, /\n {4}uses: \.\/\.github\/workflows\/release\.yml\n/);
        assert.match(jobs.release, /\n {6}draft: false\n/);
    });

    test("the tag is made at the merge commit the tests ran on", () => {
        assert.match(jobs.tag, /COMMIT: \$\{\{ github\.sha \}\}/);
        assert.match(jobs.tag, /-f "sha=\$\{COMMIT\}"/);
    });

    test("the pull request check previews the same plan with a read only token", () => {
        const preview = jobsOf(readText(".github/workflows/pull-request.yml")).find((job) => job.id === "release-plan");
        assert.ok(preview !== undefined);
        const lines = preview.lines.join("\n");
        assert.match(lines, /\n {4}permissions:\n {6}contents: read\n\n/);
        assert.match(lines, /run: node scripts\/release-on-merge\.mjs --preview /);
    });
});

describe("checkouts", () => {
    test("every checkout keeps the token out of the checked out repository", () => {
        const checkouts = everything.flatMap(({ path, text }) => allSteps(text).filter((step) => step.includes("uses: actions/checkout@")).map((step) => ({ path, step })));
        assert.ok(checkouts.length >= 12);
        for (const { path, step } of checkouts) {
            assert.match(step, /\n\s+persist-credentials: false(\n|$)/, `${path}\n${step}`);
        }
    });

    test("every job in every large component starts with the same caller and ci checkout pair", () => {
        for (const path of LARGE_COMPONENTS) {
            const jobs = jobsOf(readText(path));
            assert.ok(jobs.length > 0, path);
            for (const job of jobs) {
                assert.deepEqual(stepsOf(job.lines).slice(0, 2), CHECKOUT_PAIR, `${path} job ${job.id}`);
            }
        }
    });

    test("large components reach small components only through the ci checkout", () => {
        for (const path of LARGE_COMPONENTS) {
            const localUses = [...readText(path).matchAll(/uses: (\.\/\S+)/g)].map((match) => match[1]);
            for (const reference of localUses) {
                assert.match(reference, /^\.\/ci\/actions\/[a-z-]+$/, `${path} uses ${reference}`);
            }
        }
    });
});

describe("how values reach the shell", () => {
    test("no run block holds an expression; values reach the shell through env", () => {
        for (const { path, text } of everything) {
            for (const block of runBlocks(text)) {
                assert.ok(!block.includes("${{"), `${path} has an expression in a run block:\n${block}`);
            }
        }
    });

    test("commands given as inputs run with bash -c from env, and nowhere else", () => {
        for (const path of LARGE_COMPONENTS) {
            const text = readText(path);
            const commandSteps = allSteps(text).filter((step) => /COMMAND: \$\{\{ inputs\./.test(step));
            for (const step of commandSteps) {
                assert.match(step, /bash -eo pipefail -c "\$COMMAND"/, `${path}\n${step}`);
            }
        }
        assert.ok(allSteps(readText(".github/workflows/release.yml")).filter((step) => step.includes("COMMAND:")).length === 3);
    });

    test("every run step in a small component names bash as its shell", () => {
        for (const { path, text } of actions) {
            for (const step of allSteps(text).filter((block) => /\n\s+run: /.test(block))) {
                assert.match(step, /\n\s+shell: bash\n/, `${path}\n${step}`);
            }
        }
    });
});

describe("actionlint's configuration", () => {
    test("it ignores only the two job context properties actionlint 1.7.12 does not know yet", () => {
        assert.equal(
            readText(".github/actionlint.yaml"),
            [
                "paths:",
                "  .github/workflows/**/*.yml:",
                "    ignore:",
                "      - 'property \"workflow_(repository|sha)\" is not defined in object type'",
                "",
            ].join("\n"),
        );
    });

    test("the workflow that runs actionlint pins its version and its published SHA256", () => {
        const text = readText(".github/workflows/test.yml");
        assert.match(text, /^ {2}ACTIONLINT_VERSION: "1\.7\.12"$/m);
        assert.match(text, /^ {2}ACTIONLINT_SHA256: 8aca8db96f1b94770f1b0d72b6dddcb1ebb8123cb3712530b08cc387b349a3d8$/m);
        assert.match(text, /sha256sum --check --strict/);
    });
});

describe("inputs", () => {
    test("every input a component declares is used, and every input it uses is declared", () => {
        for (const { path, text } of [...workflows.filter(({ text: workflow }) => isReusable(workflow)), ...actions]) {
            const declared = interfaceOf(path).inputs;
            const used = [...new Set([...text.matchAll(/\binputs\.([a-z][a-z0-9-]*)/g)].map((match) => match[1]))];
            assert.deepEqual([...used].sort(), [...declared].sort(), path);
        }
    });

    test("every output a large component declares comes from one of its jobs", () => {
        for (const path of LARGE_COMPONENTS) {
            const text = readText(path);
            for (const output of interfaceOf(path).outputs) {
                assert.match(text, new RegExp(`^ {6}${output}:\\n(?: {8}description: .*\\n)? {8}value: \\$\\{\\{ jobs\\.[a-z-]+\\.outputs\\.${output} \\}\\}$`, "m"), `${path} ${output}`);
            }
        }
    });
});
