'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { spawnSync } = require('node:child_process');
const build = require('../scripts/standalone.cjs');
const { parse, compare } = require('../delta.js');
const root = path.join(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8').replace(/\r\n?/g, '\n');
const may = 'examples/equipment-may.csv';
const june = 'examples/equipment-june.csv';
const expected = { changed:3, added:2, removed:1, review:1, unchanged:7 };
const run = (...args) => spawnSync(process.execPath, ['cli.cjs', ...args], { cwd: root, encoding: 'utf8' });

test('the sample embedded in the offline page matches both CSV files and the documented result', () => {
  const page = build();
  for (const [name, file] of [['may',may], ['june',june]]) {
    const tag = '<script id="' + name + '" type="text/plain">';
    assert.equal(page.split(tag)[1].split('</script>')[0].trim(), read(file).trim());
  }
  const report = compare(parse(read(may)), parse(read(june)));
  assert.deepEqual(report.counts, expected);
  const issue = report.entries.find(e => e.kind === 'review');
  assert.equal(issue.id, 'SC-5013');
  assert.deepEqual(issue.afterLines, [12,13]);
});

test('the standalone build is reproducible and pins its executable scripts and style', () => {
  const page = build();
  assert.equal(page, build());
  assert.match(page, /connect-src 'none'/);
  assert.doesNotMatch(page, /<script[^>]+src=|href="https?:|<link rel="stylesheet"/);
  const inline = [...page.matchAll(/<(script|style)>([\s\S]*?)<\/\1>/g)];
  assert.equal(inline.length, 3);
  for (const [,tag,source] of inline) {
    const hash = "'sha256-" + createHash('sha256').update(source).digest('base64') + "'";
    assert.ok(page.split(tag + '-src ')[1].split(';')[0].includes(hash));
  }
});

test('CLI: text summary, help and default success status', () => {
  const r = run(may, june);
  assert.equal(r.status, 0);
  assert.equal(r.stderr, '');
  assert.match(r.stdout, /changed: 3 \| added: 2 \| removed: 1 \| review: 1 \| unchanged: 7/);
  assert.match(run('--help').stdout, /Usage:/);
});

test('CLI: JSON reports, named keys and repeated ignored columns', () => {
  const result = run(may, june, '--key','asset tag','--format','json','--ignore','Location','--ignore','Status');
  assert.equal(result.status, 0);
  const report = JSON.parse(result.stdout);
  assert.deepEqual(report.fields, ['Equipment','Team']);
  assert.equal(report.counts.changed, 0);
  assert.ok(!result.stdout.includes('West office'));
});

test('CLI: CSV omits unchanged rows, --check separates differences from errors', () => {
  const result = run(may, june, '--format','csv','--check');
  assert.equal(result.status, 1);
  const rows = parse(result.stdout).rows;
  assert.equal(rows.length, 17);
  assert.equal(rows.filter(r=>r.values[0]==='unchanged').length, 0);
  assert.equal(run(may,may,'--check').status, 0);
  assert.equal(run(june,june,'--check').status, 1);
});

test('CLI: unknown options, absent files and invalid IDs return 2 without mixing errors into stdout', () => {
  for (const args of [[may, june, '--wat'], [may,june,'--format','xml'], [may,'missing-file.csv'], [may,june,'--key','n/a']]) {
    const r = run(...args);
    assert.equal(r.status, 2);
    assert.equal(r.stdout, '');
    assert.match(r.stderr, /inventory-delta:/);
  }
});
