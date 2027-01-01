# pi-edit-guard-lite

English | [简体中文](README.zh-CN.md)

A diagnostic-only Pi extension that adds context to failed `edit` tool results.
It keeps Pi's native `edit` tool, never changes files, and never retries.

## Features

- **Diagnostic-only.** Listens to `tool_result` for failed `edit` calls and
  appends a `[pi-edit-guard-lite]` block. It does not replace `edit`, write
  files, retry edits, or keep undo history.
- **Original error preserved.** The original error content stays first and
  `isError` remains `true`.
- **Already-applied detection.** When a file contains the requested `newText`
  and no longer contains `oldText`, the diagnostic reports the edit as already
  applied.
- **Closest candidate.** For each remaining edit, it compares the first
  non-empty line of `oldText` with the file's non-empty lines and reports the
  closest candidate and line number when similarity is at least 0.5; otherwise
  it reports no match.
- **Missing-file diagnostics.** When the resolved target does not exist, it
  reports the missing path.
- **Regular files only.** Directories, FIFOs, and unreadable paths are skipped
  without changing the native error.
- **No side effects.** No configuration, network requests, child processes, or
  persistent state. Successful `edit` results are returned unchanged.

## Install

Install from npm:

```bash
pi install npm:@shawn-svan/pi-edit-guard-lite
```

Or install from GitHub:

```bash
pi install git:github.com/SHAWNSVAN/pi-edit-guard-lite
```

Or install from a local checkout:

```bash
pi install .
```

Use one source only. Reload or restart existing sessions with `/reload` after
installing.

## Requirements

- Pi coding agent with `@earendil-works/pi-coding-agent >=0.87.1`.
- Node.js with `--experimental-strip-types` support for the test command. The
  extension has no external runtime dependencies beyond Pi.

## Usage

No configuration or commands are required. When an `edit` call fails, Pi's
original error is followed by a diagnostic block:

```text
[pi-edit-guard-lite]
edits[0]: already applied (the file contains the requested newText and not the oldText).
```

For a non-matching edit it reports the closest candidate, or a no-match line
when nothing is close enough:

```text
[pi-edit-guard-lite]
edits[0]: closest candidate at line 12: const value = 42;
```

When the file exists, each edit in a multi-edit call is diagnosed
independently. Successful edits are untouched.

## Upstream and fork changes

This extension is standalone and has no upstream repository. Its behavior is
maintained directly in this repository. The failure-diagnostic idea references
[`pi-edit-guard`](https://github.com/k0valik/pi-edit-guard) (MIT); unlike that
project, this extension does not override Pi's `edit` tool or store undo
history.

## Development

Run the test suite:

```bash
npm test
```

The tests use temporary directories and do not modify the real Pi
configuration.

## License

MIT.
