import assert from "node:assert/strict";
import { test } from "node:test";
import { stripVTControlCharacters } from "node:util";
import { ActivityRowComponent } from "../src/activity/components.ts";
import { resetRuns } from "../src/activity/runs.ts";
import { presentThinking, resetRepeatedThinking, simplifyRepeatedThinking } from "../src/transcript.ts";
import type { ActivityRecord } from "../src/activity/types.ts";

const theme = { fg: (_color: string, text: string) => text, bold: (text: string) => text };

function record(id: string, name: string, target: string): ActivityRecord {
	return {
		id,
		name,
		args: {},
		target,
		category: "inspect",
		status: "success",
		startedAt: 0,
		durationMs: 10,
	};
}

test("the same file read twice is one row", () => {
	resetRuns();
	const first = new ActivityRowComponent(() => record("r1", "read", "src/a.ts"), theme as never, () => "minimal");
	const second = new ActivityRowComponent(() => record("r2", "read", "src/a.ts"), theme as never, () => "minimal");
	const other = new ActivityRowComponent(() => record("r3", "read", "src/b.ts"), theme as never, () => "minimal");
	first.render(80);
	second.render(80);
	other.render(80);
	const lines = [first, second, other]
		.map((row) => stripVTControlCharacters(row.render(80).join("")).trim())
		.filter(Boolean);
	assert.equal(lines.length, 2);
	assert.match(lines[0], /2×/);
	assert.match(lines[1], /src\/b\.ts/);
});

test("Thinking... is written once until the person speaks", () => {
	resetRepeatedThinking();
	const first = simplifyRepeatedThinking(["", "Thinking...", ""]);
	const again = simplifyRepeatedThinking(["", "Thinking...", ""]);
	const prose = simplifyRepeatedThinking(["", "Thinking...", "", "La tabla no se reescribe."]);
	assert.match(first.join("\n"), /Thinking/);
	assert.equal(again.length, 0);
	assert.equal(prose.some((line) => line.includes("Thinking")), false);
	assert.equal(prose.some((line) => line.includes("tabla")), true);
	resetRepeatedThinking();
	const next = simplifyRepeatedThinking(["Thinking..."]);
	assert.match(next.join("\n"), /Thinking/);
});

test("hidden thinking sits on the message time", () => {
	const theme = { fg: (color: string, text: string) => "[" + color + "]" + text };
	const once = presentThinking(["", "Thinking...", "", "La tabla no se reescribe."], theme, 1, "[toolTitle]p. [dim]15:22");
	const again = presentThinking(["", "Thinking..."], theme, 1, undefined);
	const joined = once.join("\n");
	assert.equal(joined.includes("Thinking"), false);
	assert.equal(joined.includes("\n\n"), false);
	assert.match(joined, /p\./);
	assert.match(joined, /thinking/);
	assert.match(joined, /tabla/);
	assert.equal(again.join("\n").trim(), "[dim]· [muted]thinking");
});
