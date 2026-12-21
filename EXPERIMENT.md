# Pi Edit Guard Lite Experiment

## Confirmation that pi-edit-guard was loaded

- `.pi/settings.json` loaded `/Users/svan/1developspace/pi-extensions/.tmp/pi-edit-guard-runtime/node_modules/pi-edit-guard/dist/index.js`, which exists and registers an overridden `edit` tool and an `undo` tool.
- The active session tool list included `undo` (not a built-in Pi tool) and the `edit` tool description matched pi-edit-guard's override (`edits` is always an array, with anchor/replaceAll guidance).
- The active session JSONL (`$PI_SESSION_FILE`) contained both `"name":"edit"` and `"name":"undo"` tool entries.

## Edit tool call outcomes

All calls used a single-element `edits` array; no multi-edit call was made.

1. `edit` on new `package.json` (empty `oldText`, non-existent path): **failed** with `Path ".../package.json" does not exist relative to ... Use ls or find to locate it before retrying.` No file was created and nothing was partially applied.
2. After creating an empty placeholder file, retried `edit` on `package.json` with empty `oldText`: **success**, 1 block inserted, 1 applied / 0 failed / 0 skipped.
3. `edit` on `extensions/pi-edit-guard-lite.ts` (empty `oldText` on empty placeholder): **success**, 1 block inserted.
4. `edit` on `tests/pi-edit-guard-lite.test.mjs` (empty `oldText` on empty placeholder): **success**, 1 block inserted.
5. `edit` on `EXPERIMENT.md` (this file, empty `oldText` on empty placeholder): **success**, 1 block inserted.

No failed edit was partially applied. The only retry (call 2) was after the missing-path failure in call 1. Empty placeholder files were created with `touch` because the `edit` tool refuses non-existent paths; all file content was written with `edit`.

## Undo store and undo tool

- `~/.pi/agent/pi-better-toolcalls-undo-store.jsonl` was created by pi-edit-guard (one entry per successful edit; 4 entries after the calls above).
- No `undo` tool call was needed.

## Stormbreaker / automatic continuation

- No stormbreaker trigger and no automatic continuation occurred. There was one failed edit followed by a manual retry, below the 3-failure threshold.

## Tests and commit

- `npm test` (`node --experimental-strip-types --test tests/*.test.mjs`): **passed**, 4 tests, 4 pass, 0 fail.
- Implementation commit: `93233e8` (`93233e8a63e37e1a735672b13f4a79c34ac72ca2`).

## Unexpected behavior / risks

- pi-edit-guard's overridden `edit` refuses to create a non-existent file, so new files required `touch` placeholders before content edits.
- pi-edit-guard created its undo store without prompting as part of normal successful edits.
