import { mkdirSync, writeFileSync } from "node:fs";

const output = new URL("./output/", import.meta.url);
mkdirSync(output, { recursive: true });
writeFileSync(new URL("numbers.txt", output), ["one", "two", "three", ""].join("\n"), "utf8");
