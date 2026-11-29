import assert from "node:assert/strict";
import { test } from "node:test";
import { stripVTControlCharacters } from "node:util";
import { ActivityRowComponent } from "../src/activity/components.ts";
import { noteRun, resetRuns, runPlace, seedRuns } from "../src/activity/runs.ts";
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

test("visible prose between two actions keeps them apart", () => {
	seedRuns([
		{ type: "message", message: { role: "assistant", content: [{ type: "toolCall", id: "a" }] } },
		{ type: "message", message: { role: "assistant", content: [{ type: "text", text: "La tabla cambia." }, { type: "toolCall", id: "b" }] } },
		{ type: "message", message: { role: "assistant", content: [{ type: "toolCall", id: "c" }] } },
	]);
	for (const id of ["a", "b", "c"]) noteRun({ id, signature: "codemode", failed: false, expanded: false });
	assert.equal(runPlace("a").count, 1, "the action before the prose stands alone");
	assert.equal(runPlace("b").lead, true, "the action after the prose leads its own line");
	assert.equal(runPlace("b").count, 2, "it collapses only with the action that follows it");
	assert.equal(runPlace("c").lead, false);
});
