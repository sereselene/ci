import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { actionPaths, readText, remoteUses, workflowPaths } from "./repository-files.mjs";

const NODE24_PINS = Object.freeze({
    "actions/cache": { version: "v6.1.0", sha: "55cc8345863c7cc4c66a329aec7e433d2d1c52a9" },
    "actions/checkout": { version: "v7.0.1", sha: "3d3c42e5aac5ba805825da76410c181273ba90b1" },
    "actions/download-artifact": { version: "v8.0.2", sha: "9000827ccba6bdab643e8b6fd33ac0654aef8333" },
    "actions/github-script": { version: "v9.0.0", sha: "3a2844b7e9c422d3c10d287c895573f7108da1b3" },
    "actions/setup-node": { version: "v7.2.0", sha: "8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce" },
    "actions/upload-artifact": { version: "v7.0.2", sha: "cf430e030ddbb5b0abf93d22962f4752f3646cd9" },
});

const PINNED_REFERENCE = /^(?<action>[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+)(?:\/[A-Za-z0-9_./-]+)?@(?<sha>[0-9a-f]{40})$/;

const references = [...workflowPaths(), ...actionPaths()].flatMap((path) =>
    remoteUses(readText(path)).map(({ line, reference }) => ({ where: `${path}:${line}`, reference })),
);

describe("the actions every workflow and component uses", () => {
    test("the scan finds the workflows and the components", () => {
        assert.ok(references.some(({ where }) => where.startsWith(".github/workflows/release.yml:")));
        assert.ok(references.some(({ where }) => where.startsWith("actions/setup-node/action.yml:")));
    });

    test("every remote action is pinned to a full 40 character commit SHA, with nothing after it", () => {
        assert.deepEqual(
            references.filter(({ reference }) => !PINNED_REFERENCE.test(reference)).map(({ where, reference }) => `${where} ${reference}`),
            [],
        );
    });

    test("every pin is the commit of its action's node24 release, so a bump updates this table too", () => {
        const problems = references.flatMap(({ where, reference }) => {
            const { action, sha } = PINNED_REFERENCE.exec(reference)?.groups ?? {};
            if (action === undefined) {
                return [];
            }
            const pin = NODE24_PINS[action];
            if (pin === undefined) {
                return [`${where} uses ${action}, which is not in the table of node24 pins`];
            }
            return sha === pin.sha ? [] : [`${where} pins ${action} to ${sha}, and its ${pin.version} commit is ${pin.sha}`];
        });
        assert.deepEqual(problems, []);
    });

    test("every action in the table is still used somewhere", () => {
        const used = new Set(references.map(({ reference }) => PINNED_REFERENCE.exec(reference)?.groups.action));
        assert.deepEqual(Object.keys(NODE24_PINS).filter((action) => !used.has(action)), []);
    });

    test("every version in the table is on the node24 major", () => {
        const NODE24_MAJORS = {
            "actions/cache": "v6",
            "actions/checkout": "v7",
            "actions/download-artifact": "v8",
            "actions/github-script": "v9",
            "actions/setup-node": "v7",
            "actions/upload-artifact": "v7",
        };
        for (const [action, { version }] of Object.entries(NODE24_PINS)) {
            assert.ok(version.startsWith(`${NODE24_MAJORS[action]}.`), `${action} ${version}`);
        }
    });
});
