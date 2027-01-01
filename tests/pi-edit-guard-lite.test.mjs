import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import plugin from "../extensions/pi-edit-guard-lite.ts";

function setup() {
	let handler;
	plugin({ on(name, fn) { if (name === "tool_result") handler = fn; } });
	return handler;
}

function editEvent(cwd, input, { isError = true, text = "original edit error" } = {}) {
	return {
		type: "tool_result",
		toolName: "edit",
		toolCallId: "call-1",
		input,
		content: [{ type: "text", text }],
		isError,
	};
}

test("does not report already applied when newText appears elsewhere", () => {
	const cwd = mkdtempSync(join(tmpdir(), "pi-edit-guard-lite-"));
	writeFileSync(join(cwd, "file.txt"), "alpha\nbeta\n");
	const handler = setup();
	const input = { path: "file.txt", edits: [{ oldText: "missing block zzz", newText: "beta" }] };
	const originalInput = structuredClone(input);
	const out = handler(editEvent(cwd, input), { cwd });

	assert.equal(out.isError, true);
	assert.equal(out.content.length, 2);
	assert.deepEqual(out.content[0], { type: "text", text: "original edit error" });
	assert.doesNotMatch(out.content[1].text, /already applied/i);
	assert.match(out.content[1].text, /edits\[0\]: no match/);
	assert.deepEqual(input, originalInput);
});

test("reports closest candidate per edit and no match when nothing is close", () => {
	const cwd = mkdtempSync(join(tmpdir(), "pi-edit-guard-lite-"));
	writeFileSync(join(cwd, "file.txt"), "first line\nconst value = 42;\nlast line\n");
	const handler = setup();
	const out = handler(editEvent(cwd, {
		path: "file.txt",
		edits: [
			{ oldText: "const value = 43;", newText: "const value = 44;" },
			{ oldText: "completely unrelated zzz", newText: "whatever" },
		],
	}), { cwd });

	const block = out.content[1].text;
	assert.match(block, /edits\[0\]: closest candidate at line 2: const value = 42;/);
	assert.match(block, /edits\[1\]: no match/);
});

test("reports missing file with resolved path", () => {
	const cwd = mkdtempSync(join(tmpdir(), "pi-edit-guard-lite-"));
	const handler = setup();
	const out = handler(editEvent(cwd, {
		path: "missing/nope.txt",
		edits: [{ oldText: "a", newText: "b" }],
	}), { cwd });

	const expected = resolve(cwd, "missing/nope.txt");
	assert.match(out.content[1].text, /Missing file/);
	assert.ok(out.content[1].text.includes(expected));
});

test("leaves native error unchanged for a directory path", () => {
	const cwd = mkdtempSync(join(tmpdir(), "pi-edit-guard-lite-"));
	mkdirSync(join(cwd, "dir"));
	const handler = setup();
	const event = editEvent(cwd, {
		path: "dir",
		edits: [{ oldText: "a", newText: "b" }],
	}, { text: "EISDIR: illegal operation on a directory" });

	const out = handler(event, { cwd });

	assert.equal(out, undefined);
	assert.deepEqual(event.content, [{ type: "text", text: "EISDIR: illegal operation on a directory" }]);
});

test("leaves native error unchanged for a FIFO without blocking", {
	skip: process.platform === "win32",
	timeout: 1000,
}, () => {
	const cwd = mkdtempSync(join(tmpdir(), "pi-edit-guard-lite-"));
	const fifo = join(cwd, "pipe");
	const made = spawnSync("mkfifo", [fifo]);
	assert.equal(made.status, 0);
	const handler = setup();
	const event = editEvent(cwd, {
		path: "pipe",
		edits: [{ oldText: "a", newText: "b" }],
	}, { text: "original edit error" });

	const out = handler(event, { cwd });

	assert.equal(out, undefined);
	assert.deepEqual(event.content, [{ type: "text", text: "original edit error" }]);
});

test("leaves native single-edit no-change error unchanged", () => {
	const cwd = mkdtempSync(join(tmpdir(), "pi-edit-guard-lite-"));
	writeFileSync(join(cwd, "file.txt"), "hello\n");
	const handler = setup();
	const text =
		"No changes made to file.txt. The replacement produced identical content. This might indicate an issue with special characters or the text not existing as expected.";
	const event = editEvent(cwd, {
		path: "file.txt",
		edits: [{ oldText: "hello", newText: "hello" }],
	}, { text });

	const out = handler(event, { cwd });

	assert.equal(out, undefined);
	assert.deepEqual(event.content, [{ type: "text", text }]);
});

test("leaves native multi-edit no-change error unchanged", () => {
	const cwd = mkdtempSync(join(tmpdir(), "pi-edit-guard-lite-"));
	writeFileSync(join(cwd, "file.txt"), "beta\ngamma\n");
	const handler = setup();
	const text = "No changes made to file.txt. The replacements produced identical content.";
	const event = editEvent(cwd, {
		path: "file.txt",
		edits: [
			{ oldText: "missing old", newText: "beta" },
			{ oldText: "missing old 2", newText: "gamma" },
		],
	}, { text });

	const out = handler(event, { cwd });

	assert.equal(out, undefined);
	assert.deepEqual(event.content, [{ type: "text", text }]);
});

test("keeps diagnostics for native match failure", () => {
	const cwd = mkdtempSync(join(tmpdir(), "pi-edit-guard-lite-"));
	writeFileSync(join(cwd, "file.txt"), "first line\nconst value = 42;\nlast line\n");
	const handler = setup();
	const text =
		"Could not find the exact text in file.txt. The old text must match exactly including all whitespace and newlines.";
	const out = handler(editEvent(cwd, {
		path: "file.txt",
		edits: [{ oldText: "const value = 43;", newText: "const value = 44;" }],
	}, { text }), { cwd });

	assert.equal(out.isError, true);
	assert.equal(out.content.length, 2);
	assert.deepEqual(out.content[0], { type: "text", text });
	assert.match(out.content[1].text, /edits\[0\]: closest candidate at line 2: const value = 42;/);
});

test("locates candidate in a large regular file within budget", () => {
	const cwd = mkdtempSync(join(tmpdir(), "pi-edit-guard-lite-"));
	const lines = Array.from({ length: 3999 }, (_, i) => `filler line ${i + 1}`);
	lines.push("const target = 42;");
	writeFileSync(join(cwd, "large.txt"), lines.join("\n") + "\n");
	const handler = setup();
	const out = handler(editEvent(cwd, {
		path: "large.txt",
		edits: [{ oldText: "const target = 43;", newText: "const target = 44;" }],
	}), { cwd });

	assert.match(out.content[1].text, /edits\[0\]: closest candidate at line 4000: const target = 42;/);
});

test("compares only the first 200 characters of long lines", () => {
	const cwd = mkdtempSync(join(tmpdir(), "pi-edit-guard-lite-"));
	const prefix = "a".repeat(200);
	writeFileSync(join(cwd, "long.txt"), `${prefix}OLD\n`);
	const handler = setup();
	const out = handler(editEvent(cwd, {
		path: "long.txt",
		edits: [{ oldText: `${prefix}NEW`, newText: "replacement" }],
	}), { cwd });

	assert.match(out.content[1].text, /edits\[0\]: closest candidate at line 1:/);
});

test("rejects clipped lines beyond the distance budget", () => {
	const cwd = mkdtempSync(join(tmpdir(), "pi-edit-guard-lite-"));
	writeFileSync(join(cwd, "distant.txt"), `${"a".repeat(200)}\n`);
	const handler = setup();
	const out = handler(editEvent(cwd, {
		path: "distant.txt",
		edits: [{ oldText: "b".repeat(200), newText: "replacement" }],
	}), { cwd });

	assert.match(out.content[1].text, /edits\[0\]: no match/);
});

test("scans only the first 5000 lines", () => {
	const cwd = mkdtempSync(join(tmpdir(), "pi-edit-guard-lite-"));
	const lines = Array.from({ length: 5002 }, () => "");
	lines[4999] = "let edge = 42;";
	lines[5000] = "completely unrelated zzy";
	writeFileSync(join(cwd, "edge.txt"), lines.join("\n") + "\n");
	const handler = setup();
	const out = handler(editEvent(cwd, {
		path: "edge.txt",
		edits: [
			{ oldText: "let edge = 43;", newText: "let edge = 44;" },
			{ oldText: "completely unrelated zzz", newText: "whatever" },
		],
	}), { cwd });

	const block = out.content[1].text;
	assert.match(block, /edits\[0\]: closest candidate at line 5000: let edge = 42;/);
	assert.match(block, /edits\[1\]: no match/);
});

test("skips files larger than 4 MiB and preserves native error", () => {
	const cwd = mkdtempSync(join(tmpdir(), "pi-edit-guard-lite-"));
	writeFileSync(join(cwd, "huge.txt"), Buffer.alloc(4 * 1024 * 1024 + 1, 97));
	const handler = setup();
	const event = editEvent(cwd, {
		path: "huge.txt",
		edits: [{ oldText: "a".repeat(10), newText: "b" }],
	}, { text: "original edit error" });

	const out = handler(event, { cwd });

	assert.equal(out, undefined);
	assert.deepEqual(event.content, [{ type: "text", text: "original edit error" }]);
});

test("leaves non-error edit results unchanged", () => {
	const cwd = mkdtempSync(join(tmpdir(), "pi-edit-guard-lite-"));
	writeFileSync(join(cwd, "file.txt"), "hello\n");
	const handler = setup();
	const out = handler(editEvent(cwd, {
		path: "file.txt",
		edits: [{ oldText: "hello", newText: "hello" }],
	}, { isError: false, text: "Successfully replaced 1 block(s) in file.txt." }), { cwd });

	assert.equal(out, undefined);
});
