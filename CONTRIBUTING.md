# Contributing to Inventory Delta

Use fictional data in examples, tests, issues and screenshots. A two-row example is often enough to explain a matching issue. Exclude customer records, real device identifiers and exported reports.

## Report a problem

[Open an issue](https://github.com/ITHELP2025/inventory-delta/issues/new) with the browser or Node.js version, the Match by column, any skipped fields, and the expected and observed results. For parsing issues, include the delimiter and the exact quoting or line breaks in a small synthetic example.

## Make a change

1. Keep the matching rules in `delta.js` so the CLI and browser agree.
2. Add a regression test under `test/`. For matching changes, account for every input record and ensure an ID collision can never create an accidental removal.
3. Run `node --test` and `node scripts/standalone.cjs` with Node.js 20 or newer. No dependency install is needed.
4. Open `index.html` and the built HTML. Check the sample, then import both CSVs from `examples/`. Confirm that swapping the two sides reverses additions and removals.
5. Try the Review filter, search for `SC-5013` and export a CSV. Verify one review item with Before line 13 and After lines 12 and 13. Check that the full JSON still includes unchanged IDs.
6. Keep the browser app offline. Render imported data as text, and avoid adding remote fonts, analytics, third-party scripts or persistent storage.

Submit a focused pull request describing the behavior change and tests. Leave generated builds and reports out of the commit.
