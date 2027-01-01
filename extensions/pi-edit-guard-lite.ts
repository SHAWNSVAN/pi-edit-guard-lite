import { readFileSync, statSync } from "node:fs";
import { resolve } from "node:path";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

const MIN_SCORE = 0.5;
const SNIPPET_MAX = 80;
const MAX_FILE_BYTES = 4 * 1024 * 1024;
const MAX_LINES = 5000;
const MAX_COMPARE_CHARS = 200;
const NO_CHANGE_ERROR_PATTERN =
	/^No changes made to .+\. The (?:replacement produced identical content\. This might indicate an issue with special characters or the text not existing as expected\.|replacements produced identical content\.)$/s;

interface EditSpec {
	oldText?: unknown;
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

function boundedLevenshtein(a: string, b: string, maxDistance: number): number {
	if (a === b) return 0;
	if (Math.abs(a.length - b.length) > maxDistance) return maxDistance + 1;
	if (a.length === 0) return b.length;
	if (b.length === 0) return a.length;
	let prev = new Int32Array(b.length + 1);
	let curr = new Int32Array(b.length + 1);
	for (let j = 0; j <= b.length; j++) prev[j] = j;
	for (let i = 1; i <= a.length; i++) {
		curr[0] = i;
		let rowMin = i;
		const ai = a.charCodeAt(i - 1);
		for (let j = 1; j <= b.length; j++) {
			const cost = ai === b.charCodeAt(j - 1) ? 0 : 1;
			let value = prev[j] + 1;
			const insertion = curr[j - 1] + 1;
			if (insertion < value) value = insertion;
			const substitution = prev[j - 1] + cost;
			if (substitution < value) value = substitution;
			curr[j] = value;
			if (value < rowMin) rowMin = value;
		}
		if (rowMin > maxDistance) return maxDistance + 1;
		const swap = prev;
		prev = curr;
		curr = swap;
	}
	return prev[b.length];
}

function firstNonEmptyLine(text: string): string | null {
	for (const line of text.split(/\r?\n/)) {
		if (line.trim() !== "") return line.trim();
	}
	return null;
}

function clip(text: string): string {
	return text.length > MAX_COMPARE_CHARS ? text.slice(0, MAX_COMPARE_CHARS) : text;
}

function closestCandidate(lines: string[], needle: string): { line: number; snippet: string } | null {
	const needleCmp = clip(needle);
	let best: { line: number; snippet: string; score: number } | null = null;
	const limit = Math.min(lines.length, MAX_LINES);
	for (let i = 0; i < limit; i++) {
		const trimmed = lines[i].trim();
		if (trimmed === "") continue;
		const candidateCmp = clip(trimmed);
		const maxLen = Math.max(needleCmp.length, candidateCmp.length);
		if (maxLen === 0) continue;
		const maxDistance = Math.floor(maxLen / 2);
		const distance = boundedLevenshtein(needleCmp, candidateCmp, maxDistance);
		if (distance > maxDistance) continue;
		const score = 1 - distance / maxLen;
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
	if (!stats.isFile() || stats.size > MAX_FILE_BYTES) return [];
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
