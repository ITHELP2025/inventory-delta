#!/usr/bin/env node
'use strict';
const fs = require('node:fs');
const { parseArgs } = require('node:util');
const { parse, decode, limits, compare, toCsv } = require('./delta.js');

const usage = [
  'Usage: node cli.cjs BEFORE.csv AFTER.csv [options]',
  '  --key NAME          Shared ID column, e.g. "Asset tag"',
  '  --ignore NAME       Skip a shared field (repeatable)',
  '  --ignore-case       Treat case differences in IDs as equal',
  '  --format FORMAT     text (counts), csv (differences), json (full report)',
  '  --check             Exit 1 if there are differences or IDs to review',
  '  --help              Show this help'
].join('\n');

function load(path) {
  try {
    const info = fs.statSync(path);
    if (!info.isFile()) throw new Error('Expected a regular file.');
    if (info.size > limits.bytes) throw new Error('File exceeds 8 MiB.');
    return parse(decode(fs.readFileSync(path)));
  } catch (err) {
    throw new Error(path + ': ' + err.message);
  }
}

function run() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      key: { type: 'string' }, ignore: { type: 'string', multiple: true },
      'ignore-case': { type: 'boolean' }, check: { type: 'boolean' },
      format: { type: 'string', default: 'text' }, help: { type: 'boolean', short: 'h' }
    }
  });
  if (values.help) return console.log(usage);
  if (positionals.length !== 2) throw new Error(usage);
  if (!['text', 'csv', 'json'].includes(values.format)) throw new Error('Format must be text, csv or json.');
  const report = compare(load(positionals[0]), load(positionals[1]), {
    key: values.key, ignore: values.ignore, ignoreCase: values['ignore-case']
  });
  const differences = report.entries.filter(item => item.kind !== 'unchanged');
  if (report.beforeOnly.length || report.afterOnly.length) {
    console.error('Only shared columns were compared. Before only: ' + JSON.stringify(report.beforeOnly)
      + '. After only: ' + JSON.stringify(report.afterOnly) + '.');
  }
  if (!report.fields.length) console.error('No value columns selected. Checking IDs only.');
  switch (values.format) {
    case 'csv':
      process.stdout.write(toCsv(differences));
      break;
    case 'json':
      console.log(JSON.stringify(report, null, 2));
      break;
    default:
      console.log('Before: ' + report.beforeRows + ' | After: ' + report.afterRows + ' | Key: ' + JSON.stringify(report.key));
      console.log(Object.entries(report.counts).map(([name, n]) => name + ': ' + n).join(' | '));
  }
  if (values.check && differences.length) process.exitCode = 1;
}

try { run(); }
catch (err) {
  console.error('inventory-delta: ' + err.message.replace(/[\u001b\u009b]/g, ''));
  process.exitCode = 2;
}
