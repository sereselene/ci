import { readFileSync } from "node:fs";

import { ToolingError } from "./tooling.mjs";

const RULE_SHAPES = Object.freeze({
    types: "list",
    scopes: "list",
    vagueWords: "list",
    minimumDescriptionLength: "count",
    scopeRestatementAllowance: "count",
    issueWords: "list",
    issueWordsCountInBody: "switch",
    titleMaximumLength: "count",
    titleMinimumLength: "count",
    bodyMinimumLength: "count",
    forbiddenTitleWords: "list",
    trailingPunctuation: "text",
    skippedTitleStarts: "list",
    commentCharacter: "character",
});

export const RULE_NAMES = Object.freeze(Object.keys(RULE_SHAPES));

const SHAPE_WORDING = Object.freeze({
    list: "a list of words, none of them empty",
    count: "a whole number, zero or more",
    switch: "true or false",
    text: "a string",
    character: "a single character",
});

const fitsShape = (value, shape) => {
    if (shape === "list") {
        return Array.isArray(value) && value.every((item) => typeof item === "string" && item !== "");
    }
    if (shape === "count") {
        return Number.isInteger(value) && value >= 0;
    }
    if (shape === "switch") {
        return typeof value === "boolean";
    }
    if (shape === "character") {
        return typeof value === "string" && [...value].length === 1;
    }
    return typeof value === "string";
};

export const checkCommitMessageRules = (rules, path) => {
    if (rules === null || typeof rules !== "object" || Array.isArray(rules)) {
        throw new ToolingError(`${path} must hold one JSON object of commit message rules.`);
    }
    const problems = [];
    for (const [name, shape] of Object.entries(RULE_SHAPES)) {
        if (!Object.hasOwn(rules, name)) {
            problems.push(`${name} is missing.`);
        } else if (!fitsShape(rules[name], shape)) {
            problems.push(`${name} must be ${SHAPE_WORDING[shape]}.`);
        }
    }
    for (const name of Object.keys(rules)) {
        if (!Object.hasOwn(RULE_SHAPES, name)) {
            problems.push(`${name} is not a setting the checker knows.`);
        }
    }
    for (const name of ["types", "scopes"]) {
        if (Array.isArray(rules[name]) && rules[name].length === 0) {
            problems.push(`${name} must name at least one.`);
        }
    }
    if (problems.length > 0) {
        throw new ToolingError([`The commit message rules in ${path} cannot be used:`, ...problems.map((problem) => `  ${problem}`)].join("\n"));
    }
    return rules;
};

export const loadCommitMessageRules = (path, readFile = (file) => readFileSync(file, "utf8")) => {
    let text;
    try {
        text = readFile(path);
    } catch {
        throw new ToolingError(`There is no commit message rules file at ${path}.`);
    }
    let rules;
    try {
        rules = JSON.parse(text);
    } catch (error) {
        throw new ToolingError(`${path} is not valid JSON: ${error.message}`);
    }
    return checkCommitMessageRules(rules, path);
};

const LINE_BREAK = /\r\n|[\n\r\v\f\x1c\x1d\x1e\x85\u2028\u2029]/u;
const WHITESPACE_CLASS = "[\\t\\n\\v\\f\\r\\x1c-\\x1f \\x85\\xa0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000]";
const LEADING_WHITESPACE = new RegExp(`^${WHITESPACE_CLASS}+`, "u");
const TRAILING_WHITESPACE = new RegExp(`${WHITESPACE_CLASS}+$`, "u");
const ENDS_WITH_WHITESPACE = new RegExp(`${WHITESPACE_CLASS}$`, "u");
const STARTS_WITH_WHITESPACE = new RegExp(`^${WHITESPACE_CLASS}`, "u");
const WORD_CHARACTER = "[\\p{L}\\p{N}_]";
const FIRST_WORD = /^[a-z0-9']+/;
const KEYCAP = "[0-9#*]\\ufe0f?\\u20e3";
const EMOJI_START = `(?:${KEYCAP}|\\p{Regional_Indicator}{1,2}|\\p{Extended_Pictographic}|\\p{Emoji_Modifier})`;
const EMOJI_CONTINUATION =
    "(?:[\\ufe0e\\ufe0f\\u20e3\\u{e0020}-\\u{e007f}]|\\p{Emoji_Modifier}|\\u200d" +
    `(?:${KEYCAP}|\\p{Regional_Indicator}|\\p{Extended_Pictographic}|\\p{Emoji_Modifier}))`;
const EMOJI = `${EMOJI_START}${EMOJI_CONTINUATION}*`;
const STRAY_EMOJI_PART = "[\\ufe0e\\ufe0f\\u20e3\\u{e0020}-\\u{e007f}]|(?<![\\p{L}\\p{M}])\\u200d";
const EMOJI_PART = `(?:${EMOJI}|${STRAY_EMOJI_PART})`;
const EMOJI_COUNT_PATTERN = new RegExp(EMOJI_PART, "gu");
const EMOJI_RUN_PATTERN = new RegExp(`( *)${EMOJI_PART}(?: *${EMOJI_PART})*( *)`, "gu");
const WORD_CHARACTER_PATTERN = /[\p{L}\p{M}\p{N}_]/u;
const NO_SPACE_BEFORE = new Set([")", "(", ":", ",", ".", ";", "!", "?"]);
const TAB = "\t";

export const stripLeadingWhitespace = (text) => text.replace(LEADING_WHITESPACE, "");

export const stripWhitespace = (text) => stripLeadingWhitespace(text).replace(TRAILING_WHITESPACE, "");

const characterCount = (text) => [...text].length;

const escapeForPattern = (text) => text.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");

const wholeWordPattern = (word, flags = "u") =>
    new RegExp(`(?<!${WORD_CHARACTER})${escapeForPattern(word)}(?!${WORD_CHARACTER})`, flags);

export const scissorsLine = (commentCharacter) => `${commentCharacter} ------------------------ >8 ------------------------`;

export const splitMessageLines = (text) => {
    if (text === "") {
        return [];
    }
    const lines = text.split(LINE_BREAK);
    if (lines.at(-1) === "") {
        lines.pop();
    }
    return lines;
};

export const linesBeforeScissors = (lines, commentCharacter) => {
    const scissorsIndex = lines.indexOf(scissorsLine(commentCharacter));
    return scissorsIndex === -1 ? lines : lines.slice(0, scissorsIndex);
};

export const parseCommitMessage = (text, commentCharacter) => {
    const lines = linesBeforeScissors(splitMessageLines(text), commentCharacter).filter(
        (line) => !line.startsWith(commentCharacter),
    );
    return { title: lines[0] ?? "", body: lines.slice(1) };
};

export const isSkippedCommit = (title, rules) => rules.skippedTitleStarts.some((start) => title.startsWith(start));

export const emojiCount = (title) => title.match(EMOJI_COUNT_PATTERN)?.length ?? 0;

const spaceInPlaceOfEmoji = (match, spaceBefore, spaceAfter, offset, title) => {
    const before = title[offset - 1];
    const after = title[offset + match.length];
    if (before === undefined || after === undefined || before === "(" || NO_SPACE_BEFORE.has(after)) {
        return "";
    }
    const hadSpace = spaceBefore !== "" || spaceAfter !== "";
    const betweenWords = WORD_CHARACTER_PATTERN.test(before) && WORD_CHARACTER_PATTERN.test(after);
    return hadSpace || betweenWords || before === ":" ? " " : "";
};

export const titleWithoutEmoji = (title) => {
    if (emojiCount(title) === 0) {
        return null;
    }
    return title.replace(EMOJI_RUN_PATTERN, spaceInPlaceOfEmoji);
};

const emojiProblem = (title, plainTitle) =>
    emojiCount(title) === 1
        ? `Titles no longer use emojis, so take the emoji out. Without it the title reads: '${plainTitle}'`
        : `Titles no longer use emojis, so take the emojis out. Without them the title reads: '${plainTitle}'`;

const titlePatternFor = (rules) =>
    new RegExp(
        `^(?<type>${rules.types.map(escapeForPattern).join("|")})` +
            `\\((?<scope>${rules.scopes.map(escapeForPattern).join("|")})\\): ` +
            `(?<description>.+?)(?: #(?<issue>\\p{Nd}+))?$`,
        "u",
    );

export const parseTitle = (title, rules) => titlePatternFor(rules).exec(title)?.groups ?? null;

const descriptionLengthProblem = (description, rules) => {
    const length = characterCount(description);
    if (length >= rules.minimumDescriptionLength) {
        return null;
    }
    return {
        kind: "length",
        length,
        message: `The description must be at least ${rules.minimumDescriptionLength} characters long, and this one is ${length}.`,
    };
};

const vagueWordProblem = (description, rules) => {
    const firstWord = FIRST_WORD.exec(description.toLowerCase())?.[0] ?? "";
    if (!rules.vagueWords.includes(firstWord)) {
        return null;
    }
    return {
        kind: "vague",
        word: firstWord,
        message: `The description must not start with the vague word '${firstWord}'.`,
    };
};

const lowercaseStartProblem = (description) => {
    const [firstCharacter = ""] = description;
    if (firstCharacter === "" || firstCharacter === firstCharacter.toLowerCase()) {
        return null;
    }
    return { kind: "lowercase", message: "The description must start with a lowercase letter." };
};

export const checkDescription = (description, rules) =>
    [descriptionLengthProblem, vagueWordProblem, lowercaseStartProblem]
        .map((check) => check(description, rules))
        .filter((problem) => problem !== null);

const restatesScope = (description, scope, rules) => {
    const lowercaseDescription = description.toLowerCase();
    const lowercaseScope = scope.toLowerCase();
    return (
        wholeWordPattern(lowercaseScope).test(lowercaseDescription) &&
        characterCount(lowercaseDescription) < characterCount(lowercaseScope) + rules.scopeRestatementAllowance
    );
};

const firstIssueWordIn = (text, rules) =>
    rules.issueWords.find((word) => wholeWordPattern(word.toLowerCase()).test(text)) ?? null;

const issueWordSearchText = (title, body, rules) =>
    (rules.issueWordsCountInBody ? `${title}\n${body.join("\n")}` : title).toLowerCase();

const titleRuleProblems = (originalTitle, body, rules) => {
    const problems = [];
    let title = originalTitle;

    const plainTitle = titleWithoutEmoji(title);
    if (plainTitle !== null) {
        problems.push(emojiProblem(title, plainTitle));
        title = plainTitle;
    }

    const parts = parseTitle(title, rules);
    if (parts === null) {
        problems.push(
            "The title must read 'type(scope): description [#N]', with an allowed type and an allowed scope. " +
                `It reads: '${title}'`,
        );
        return problems;
    }

    const { scope, description, issue } = parts;
    for (const problem of checkDescription(description, rules)) {
        problems.push(problem.message);
    }

    if (restatesScope(description, scope, rules)) {
        problems.push(`The description only restates the scope '${scope}' without adding detail.`);
    }

    const issueWord = firstIssueWordIn(issueWordSearchText(title, body, rules), rules);
    if (issueWord !== null && issue === undefined) {
        problems.push(
            `The message uses the issue word '${issueWord}', so the title must end with the issue number as '#N', such as #12.`,
        );
    }

    return problems;
};

const titleLineProblems = (title, rules) => {
    const problems = [];
    const length = characterCount(title);
    if (length > rules.titleMaximumLength) {
        problems.push({
            rule: "T1",
            message: `The title is ${length} characters long, and the most allowed is ${rules.titleMaximumLength}.`,
        });
    }
    if (ENDS_WITH_WHITESPACE.test(title)) {
        problems.push({ rule: "T2", message: "The title ends with whitespace." });
    }
    const trailingMark = [...rules.trailingPunctuation].find((mark) => title.endsWith(mark));
    if (trailingMark !== undefined) {
        problems.push({ rule: "T3", message: `The title ends with punctuation (${trailingMark}).` });
    }
    if (title.includes(TAB)) {
        problems.push({ rule: "T4", message: "The title contains a tab." });
    }
    for (const word of rules.forbiddenTitleWords) {
        if (wholeWordPattern(word.toLowerCase(), "iu").test(title.toLowerCase())) {
            problems.push({ rule: "T5", message: `The title contains the word '${word}', in any case.` });
        }
    }
    if (STARTS_WITH_WHITESPACE.test(title)) {
        problems.push({ rule: "T6", message: "The title starts with whitespace." });
    }
    if (length < rules.titleMinimumLength) {
        problems.push({
            rule: "T8",
            message: `The title is ${length} characters long, and the least allowed is ${rules.titleMinimumLength}.`,
        });
    }
    return problems.map((problem) => ({ ...problem, line: 1 }));
};

const bodyLineProblems = (body) =>
    body.flatMap((line, index) => {
        const lineNumber = index + 2;
        const problems = [];
        if (ENDS_WITH_WHITESPACE.test(line)) {
            problems.push({ rule: "B2", line: lineNumber, message: `Line ${lineNumber} ends with whitespace.` });
        }
        if (line.includes(TAB)) {
            problems.push({ rule: "B3", line: lineNumber, message: `Line ${lineNumber} contains a tab.` });
        }
        return problems;
    });

const bodyProblems = (body, rules) => {
    const problems = [];
    if (body.length >= 1 && body[0] !== "") {
        problems.push({
            rule: "B4",
            line: 2,
            message: "The second line must be empty, to separate the title from the body.",
        });
    }
    const bodyLength = characterCount(body.join(""));
    if (bodyLength > 0 && bodyLength < rules.bodyMinimumLength) {
        problems.push({
            rule: "B5",
            line: 3,
            message: `The body is ${bodyLength} characters long, and must be at least ${rules.bodyMinimumLength} when there is one.`,
        });
    }
    return problems;
};

const sortLikeGitlint = (problems) =>
    problems.toSorted((first, second) => {
        const firstLine = first.line ?? -1;
        const secondLine = second.line ?? -1;
        if (firstLine !== secondLine) {
            return firstLine - secondLine;
        }
        if (first.rule === second.rule) {
            return 0;
        }
        return first.rule < second.rule ? -1 : 1;
    });

export const checkCommitMessage = (text, rules) => {
    const { title, body } = parseCommitMessage(text, rules.commentCharacter);
    if (isSkippedCommit(title, rules)) {
        return { title, skipped: true, problems: [] };
    }
    const problems = [
        ...titleLineProblems(title, rules),
        ...bodyLineProblems(body),
        ...bodyProblems(body, rules),
        ...titleRuleProblems(title, body, rules).map((message) => ({ rule: "UC1", line: null, message })),
    ];
    return { title, skipped: false, problems: sortLikeGitlint(problems) };
};

export const commitTypeOf = (title, rules) => {
    if (isSkippedCommit(title, rules)) {
        return null;
    }
    return parseTitle(titleWithoutEmoji(title) ?? title, rules)?.type ?? null;
};
