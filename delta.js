/* Shared, dependency-free comparison engine for the browser and Node.js. */
(function (root, build) {
  'use strict';
  if (typeof module === 'object' && module.exports) module.exports = build();
  else root.InventoryDelta = build();
})(globalThis, function () {
  'use strict';

  const limits = Object.freeze({
    bytes: 8 * 1024 * 1024, rows: 50000, columns: 128, cells: 600000,
    headingLength: 128, idLength: 256
  });
  const fold = name => name.trim().toLowerCase();
  const kinds = ['changed', 'added', 'removed', 'review', 'unchanged'];

  function decode(bytes) {
    if (bytes.byteLength > limits.bytes) throw new Error('File exceeds 8 MiB.');
    try {
      return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    } catch {
      throw new Error('Save the file as UTF-8 CSV, then try again.');
    }
  }

  function delimiterOf(text) {
    // Only count separators outside quotes in the first non-empty logical record.
    const counts = new Map([[',', 0], ['\t', 0], [';', 0]]);
    let quoted = false;
    let hasContent = false;
    for (const ch of text) {
      if (ch === '"') quoted = !quoted;
      if (!quoted && (ch === '\n' || ch === '\r')) {
        if (hasContent) break;
        continue;
      }
      if (!quoted && counts.has(ch)) counts.set(ch, counts.get(ch) + 1);
      hasContent = true;
    }
    return [...counts.keys()].sort((a, b) => counts.get(b) - counts.get(a))[0];
  }

  function parse(input, delimiter) {
    if (typeof input !== 'string') throw new TypeError('Expected delimited text.');
    if (input.length > limits.bytes || new TextEncoder().encode(input).length > limits.bytes) {
      throw new Error('File exceeds 8 MiB.');
    }
    if (input.includes('\0')) throw new Error('Unexpected NUL character. Save the file as UTF-8 CSV.');
    const text = input.replace(/^\uFEFF/, '');
    const sep = delimiter ?? delimiterOf(text);
    if (![',', ';', '\t'].includes(sep)) throw new Error('Expected comma, semicolon or tab delimiter.');
    const rows = [];
    let headers, fields = [], field = '', state = 'start';
    let line = 1, startLine = 1;

    function pushField() {
      if (fields.length >= limits.columns) throw new Error('More than 128 columns on line ' + startLine + '.');
      fields.push(field);
      field = '';
      state = 'start';
    }

    function pushRecord() {
      // A physically blank line is different from an empty quoted ID or a row of separators.
      if (!fields.length && state === 'start') return;
      pushField();
      if (!headers) {
        headers = fields.map(name => name.trim());
        const names = new Set();
        for (const header of headers) {
          if (!header) throw new Error('Empty column heading on line ' + startLine + '.');
          // Headings and IDs are repeated once per change in the exported CSV.
          if (header.length > limits.headingLength) throw new Error('Column heading exceeds 128 characters.');
          if (names.has(fold(header))) throw new Error('Duplicate column heading: ' + header + '.');
          names.add(fold(header));
        }
      } else {
        if (fields.length !== headers.length) {
          throw new Error('Line ' + startLine + ' has ' + fields.length + ' fields. Expected ' + headers.length + '.');
        }
        if (rows.length >= limits.rows || (rows.length + 1) * headers.length > limits.cells) {
          throw new Error('Limit per file: 50,000 records and 600,000 cells.');
        }
        rows.push({ line: startLine, values: fields });
      }
      fields = [];
    }

    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      const newline = ch === '\r' || ch === '\n';
      if (state === 'quoted') {
        if (ch === '"') {
          if (text[i + 1] === '"') { field += '"'; i++; }
          else state = 'closed';
        } else {
          if (newline) {
            if (ch === '\r' && text[i + 1] === '\n') i++;
            line++;
          }
          field += newline ? '\n' : ch;
        }
      } else if (ch === sep) {
        pushField();
      } else if (newline) {
        pushRecord();
        if (ch === '\r' && text[i + 1] === '\n') i++;
        startLine = ++line;
      } else if (state === 'closed') {
        if (ch !== ' ' && ch !== '\t') throw new Error('Unexpected text after closing quote on line ' + line + '.');
      } else if (ch === '"') {
        if (state !== 'start') throw new Error('Unexpected quote on line ' + line + '.');
        state = 'quoted';
      } else {
        state = 'plain';
        field += ch;
      }
    }
    if (state === 'quoted') throw new Error('Unclosed quote in record starting on line ' + startLine + '.');
    pushRecord();
    if (!headers) throw new Error('No header row found.');
    return { headers, rows, delimiter: sep };
  }

  function columns(before, after) {
    const a = new Set(before.headers.map(fold));
    const b = new Set(after.headers.map(fold));
    const common = before.headers.filter(h => b.has(fold(h)));
    return {
      common,
      beforeOnly: before.headers.filter(h => !b.has(fold(h))),
      afterOnly: after.headers.filter(h => !a.has(fold(h)))
    };
  }

  function suggestKey(headers) {
    const names = headers.map(name => fold(name).replace(/[\s_-]/g, ''));
    for (const id of ['assettag', 'serialnumber', 'serial', 'assetid', 'deviceid', 'id']) {
      const index = names.indexOf(id);
      if (index >= 0) return headers[index];
    }
    return headers.length === 1 ? headers[0] : null;
  }

  function compare(before, after, options = {}) {
    const { common, beforeOnly, afterOnly } = columns(before, after);
    if (!common.length) throw new Error('No shared columns. Give the ID column the same name in both files.');
    const requested = options.key ?? suggestKey(common);
    if (!requested) throw new Error('Choose a shared ID column to match records.');
    const key = common.find(h => fold(h) === fold(requested));
    if (!key) throw new Error('No shared ID column named ' + requested + '.');
    const skip = new Set((options.ignore ?? []).map(fold));
    if (skip.has(fold(key))) throw new Error('Cannot ignore the ID column.');
    for (const name of skip) {
      if (!common.some(h => fold(h) === name)) throw new Error('Cannot ignore unknown shared column: ' + name + '.');
    }
    const fields = common.filter(h => h !== key && !skip.has(fold(h)));
    const indexed = new Map();
    const entries = [];
    const counts = Object.fromEntries(kinds.map(k => [k, 0]));
    function add(kind, id, left, right, changes = [], reason = '') {
      entries.push({ kind, id, beforeLines: left.map(r => r.line), afterLines: right.map(r => r.line), changes, reason });
      counts[kind]++;
    }
    function group(table, side) {
      const headers = table.headers.map(fold);
      const keyIndex = headers.indexOf(fold(key));
      for (const record of table.rows) {
        const id = record.values[keyIndex].trim();
        if (id.length > limits.idLength) {
          throw new Error('ID exceeds 256 characters in ' + side + ' on line ' + record.line + '. Check the ID column.');
        }
        if (!id) {
          add('review', '', side === 'before' ? [record] : [], side === 'after' ? [record] : [], [], 'Missing ID');
          continue;
        }
        const match = options.ignoreCase ? fold(id) : id;
        if (!indexed.has(match)) indexed.set(match, { id, before: [], after: [] });
        indexed.get(match)[side].push(record);
      }
      return fields.map(name => headers.indexOf(fold(name)));
    }
    const leftIndexes = group(before, 'before');
    const rightIndexes = group(after, 'after');
    for (const { id, before: left, after: right } of indexed.values()) {
      // Quarantine both sides of a collision. Never invent a match or a removal.
      if (left.length > 1 || right.length > 1) {
        add('review', id, left, right, [], 'Duplicate ID');
        continue;
      }
      const changes = [];
      for (let i = 0; i < fields.length; i++) {
        const a = left[0]?.values[leftIndexes[i]] ?? null;
        const b = right[0]?.values[rightIndexes[i]] ?? null;
        if (a !== b) changes.push({ field: fields[i], before: a, after: b });
      }
      const kind = !left.length ? 'added' : !right.length ? 'removed' : changes.length ? 'changed' : 'unchanged';
      add(kind, id, left, right, changes);
    }
    entries.sort((a, b) => kinds.indexOf(a.kind) - kinds.indexOf(b.kind));
    return {
      key, ignoreCase: Boolean(options.ignoreCase), fields,
      ignored: common.filter(h => skip.has(fold(h))), beforeOnly, afterOnly,
      beforeRows: before.rows.length, afterRows: after.rows.length, counts, entries
    };
  }

  // Quoting handles CSV delimiters. The prefix separately guards formula-like cells.
  function csvCell(value) {
    let text = String(value ?? '');
    if (/^[\t\r\n]|^[\s\u0000-\u001f\u200b]*[=+\-@＝＋－＠]/u.test(text)) text = "'" + text;
    return '"' + text.replaceAll('"', '""') + '"';
  }

  function toCsv(entries) {
    const lines = [];
    const write = row => lines.push(row.map(csvCell).join(','));
    write(['Status', 'ID', 'Field', 'Before', 'After', 'Before lines', 'After lines', 'Note']);
    for (const item of entries) {
      const a = item.beforeLines.join(', '), b = item.afterLines.join(', ');
      const changes = item.changes.length ? item.changes : [{}];
      for (const change of changes) {
        write([item.kind, item.id, change.field, change.before, change.after, a, b, item.reason]);
      }
    }
    return lines.join('\r\n') + '\r\n';
  }

  return { limits, decode, parse, columns, suggestKey, compare, toCsv };
});
