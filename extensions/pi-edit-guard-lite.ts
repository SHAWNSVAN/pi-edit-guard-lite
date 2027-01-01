import { readFileSync, statSync } from "node:fs";
import { resolve } from "node:path";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

const MIN_SCORE = 0.5;
const SNIPPET_MAX = 80;
const NO_CHANGE_ERROR_PATTERN =
	/^No changes made to .+\. The (?:replacement produced identical content\. This might indicate an issue with special characters or the text not existing as expected\.|replacements produced identical content\.)$/s;

interface EditSpec {
	oldText?: unknown;
	newText?: unknown;
}

function isNoChangeError(content: unknown[]): boolean {
	return content.some(
		(part) =>
			typeof part === "object" &&
			part !== null &&
			(part as { type?: unknown }).type === "text" &&
			typeof (part as { text?: unknown }).text === "string" &&
			NO_CHANGE_ERROR_PATTERN.test((part as { text: string }).text),
	);
}

function levenshtein(a: string, b: string): number {
	if (a === b) return 0;
	if (a.length === 0) return b.length;
	if (b.length === 0) return a.length;
	let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
	for (let i = 1; i <= a.length; i++) {
		const curr = [i];
		for (let j = 1; j <= b.length; j++) {
			const cost = a.charCodeAt(i - 1) === b.charCodeAt(j - 1) ? 0 : 1;
			curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
		}
		prev = curr;
	}
	return prev[b.length];
}

function similarity(a: string, b: string): number {
	const max = Math.max(a.length, b.length);
	return max === 0 ? 1 : 1 - levenshtein(a, b) / max;
}

function firstNonEmptyLine(text: string): string | null {
	for (const line of text.split(/\r?\n/)) {
		if (line.trim() !== "") return line.trim();
	}
	return null;
}

function closestCandidate(lines: string[], needle: string): { line: number; snippet: string } | null {
	let best: { line: number; snippet: string; score: number } | null = null;
	for (let i = 0; i < lines.length; i++) {
		const trimmed = lines[i].trim();
		if (trimmed === "") continue;
		const score = similarity(needle, trimmed);
		if (!best || score > best.score) {
			best = { line: i + 1, snippet: trimmed.slice(0, SNIPPET_MAX), score };
		}
	}
	return best && best.score >= MIN_SCORE ? { line: best.line, snippet: best.snippet } : null;
}

function diagnose(resolvedPath: string, edits: EditSpec[]): string[] {
	let stats;
	try {
		stats = statSync(resolvedPath);
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code === "ENOENT") {
			return [`Missing file: ${resolvedPath} does not exist.`];
		}
		return [];
	}
	if (!stats.isFile()) return [];
	let content: string;
	try {
		content = readFileSync(resolvedPath, "utf8");
	} catch {
		return [];
	}
	const lines = content.split(/\r?\n/);
	const out: string[] = [];
	for (let i = 0; i < edits.length; i++) {
		const oldText = typeof edits[i]?.oldText === "string" ? edits[i].oldText : "";
		const newText = typeof edits[i]?.newText === "string" ? edits[i].newText : "";
		const oldPresent = oldText === "" || content.includes(oldText);
		const newPresent = newText === "" || content.includes(newText);
		if (!oldPresent && newPresent) {
			out.push(`edits[${i}]: already applied (the file contains the requested newText and not the oldText).`);
			continue;
		}
		const needle = firstNonEmptyLine(oldText);
		if (!needle) {
			out.push(`edits[${i}]: no match (oldText has no non-empty line to compare).`);
			continue;
		}
		const hit = closestCandidate(lines, needle);
		if (hit) {
			out.push(`edits[${i}]: closest candidate at line ${hit.line}: ${hit.snippet}`);
		} else {
			out.push(`edits[${i}]: no match for first oldText line: ${needle.slice(0, SNIPPET_MAX)}`);
		}
	}
	return out;
}

export default function piEditGuardLite(pi: ExtensionAPI): void {
	pi.on("tool_result", (event, ctx) => {
		if (event.toolName !== "edit" || !event.isError) return;
		if (isNoChangeError(event.content)) return;
		const input = event.input as { path?: unknown; edits?: unknown };
		if (typeof input?.path !== "string" || !Array.isArray(input.edits)) return;
		const resolvedPath = resolve(ctx?.cwd || process.cwd(), input.path);
		const lines = diagnose(resolvedPath, input.edits as EditSpec[]);
		if (lines.length === 0) return;
		const block = `\n\n[pi-edit-guard-lite]\n${lines.join("\n")}`;
		return {
			content: [...event.content, { type: "text" as const, text: block }],
			isError: true,
		};
	});
}
