# Inventory Delta

Compare two equipment exports by asset tag or serial number. Find devices that moved, changed status, appeared or disappeared. Resolve duplicate IDs using the original line numbers.

The browser tool works offline. It includes a fictional inventory so you can try the comparison without sharing a file. The command-line tool uses the same matching rules.

## Try it

1. [Download the project ZIP](https://github.com/ITHELP2025/inventory-delta/archive/refs/heads/main.zip) and extract it.
2. Open **index.html** in a modern browser. Keep the extracted files together. No installation or internet connection is required.
3. Choose **Review**. The scanner `SC-5013` appears once in May and twice in June. Inventory Delta lists the affected lines and leaves the match for you to resolve.
4. Choose **Use my files** to clear both samples. Drop an earlier and a later export into **Before** and **After**.
5. Check **Match by**. Pick an ID that stays with the equipment. Use **Fields** to exclude columns like “Last seen”.

The [May](examples/equipment-may.csv) and [June](examples/equipment-june.csv) samples contain 12 and 14 records. The result is 3 changed IDs, 2 added, 1 removed, 1 group for review and 7 unchanged.

| Status | Asset tag | Field or issue | Before | After |
| --- | --- | --- | --- | --- |
| Changed | LT-1042 | Location | North office | West office |
| Changed | TB-3031 | Status | Available | In use |
| Added | LT-1105 | Equipment | — | Laptop |
| Removed | PR-4008 | Equipment | Label printer | — |
| Review | SC-5013 | Duplicate ID | Line 13 | Lines 12, 13 |

An addition or removal describes a difference between exports. Check the source system before concluding that a physical device is missing.

## Matching rules

- Use UTF-8 CSV or TSV with one header row. Comma, tab and semicolon delimiters are detected from the header. Quote fields containing delimiters, double quotes or newlines. Write an embedded double quote as `""`.
- Header names are trimmed and matched without regard to case. Column order can differ. The app reports columns that only exist on one side and leaves them out of the comparison.
- The tool suggests a familiar ID header or the only shared column. Check the selection before acting on a report. Rename the two key headers to match if needed.
- IDs are strings. Surrounding whitespace is trimmed. `001` and `1` remain distinct. **Ignore ID case** groups `A17` and `a17` together and uses the first spelling seen.
- Other fields are compared as strings, including spaces. Newlines are normalized to LF. A changed ID appears as a removal and an addition.
- A duplicate ID **on either side** puts the entire group into Review. Each empty ID is a separate review item. Physically blank lines are skipped. Reported line numbers start at 1 and refer to the first physical line of each record.
- Limits per file are 8 MiB, 50,000 records, 128 columns and 600,000 data cells. Headings and IDs are limited to 128 and 256 UTF-16 code units respectively. Convert Excel workbooks to UTF-8 CSV before use.

## Reports and privacy

**Filtered CSV** includes all matching results across pages. Each changed field gets one row. Additions and removals include all selected fields. Review items include the affected source lines. Search matches displayed IDs, status labels, reasons, field names and compared values. **Full JSON** contains the entire comparison, including unchanged IDs, regardless of the active filter. Neither export contains a full copy of the source data.

The app does not upload files or save them to browser storage. **Clear files** clears the active comparison. Downloaded reports remain on your device and may include sensitive inventory details. Keep them out of public issues and commits.

CSV cells that look like spreadsheet formulas are prefixed with an apostrophe. Import columns as text in your spreadsheet to preserve leading zeros and avoid automatic type conversion. Prefer JSON for programs that need the original compared strings.

## Command line

Use Node.js 20 or newer. There are no package dependencies. From the extracted folder, run

```sh
node cli.cjs examples/equipment-may.csv examples/equipment-june.csv --key "Asset tag"
```

```text
Before: 12 | After: 14 | Key: "Asset tag"
changed: 3 | added: 2 | removed: 1 | review: 1 | unchanged: 7
```

Export differences for a handoff, or use a status code for a scheduled check.

```sh
node cli.cjs examples/equipment-may.csv examples/equipment-june.csv --format csv > changes.csv
node cli.cjs examples/equipment-may.csv examples/equipment-june.csv --ignore Location --check
```

| Option | Effect |
| --- | --- |
| `--key NAME` | Choose a shared ID header. Required when the tool cannot suggest one. |
| `--ignore NAME` | Skip a shared field. Repeat to skip several fields. |
| `--ignore-case` | Compare IDs without regard to case. |
| `--format text` | Print a summary. This is the default. |
| `--format csv` | Output differences and review items only. |
| `--format json` | Output the full report. |
| `--check` | Exit 1 when a difference or review item exists. Otherwise a successful comparison exits 0. |

Errors exit 2. Warnings and errors go to standard error. When redirecting reports, use a **new** destination path. Shell redirection can overwrite existing files.

## Development

```sh
node --test
node scripts/standalone.cjs
```

The build produces `dist/inventory-delta.html`, a single portable page with its scripts, styles and samples included. Run it again after editing the browser code. The source page and command-line tool share [delta.js](delta.js).

See [Contributing](CONTRIBUTING.md) for the test checklist and how to report an issue with synthetic data. Released under the [MIT license](LICENSE).
