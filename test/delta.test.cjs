'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { parse, compare, decode, columns, suggestKey, toCsv, limits } = require('../delta.js');
const diff = (a, b, opts) => compare(parse(a), parse(b), opts);

test('UTF-8 BOM, blank lines, quoted delimiters, escaped quotes and mixed line endings', () => {
  const table = parse('\uFEFF\r\nID;"Name, display";Notes\r\n002;"Room ""B""";"a\r\nb\rc"\n\n003;;');
  assert.deepEqual(table.headers, ['ID', 'Name, display', 'Notes']);
  assert.equal(table.delimiter, ';');
  assert.deepEqual(table.rows, [
    { line: 3, values: ['002', 'Room "B"', 'a\nb\nc'] },
    { line: 7, values: ['003', '', ''] }
  ]);
});

test('tab separator and explicit delimiter override', () => {
  assert.equal(parse('ID\tNote\n1\t"x,y"').delimiter, '\t');
  assert.deepEqual(parse('ID;Tag\n1;2', ',').headers, ['ID;Tag']);
  assert.throws(() => parse('a', '|'), /delimiter/);
});

test('reject broken CSV instead of silently dropping data', () => {
  for (const [text, reason] of [
    ['', /No header/], ['\n\r\n', /No header/], ['id,ID ', /Duplicate/],
    ['ID,', /Empty column/], ['ID,A\n1', /Line 2/], ['ID\n"a\nb', /Unclosed/],
    ['ID\n"x"x', /closing quote/], ['ID\nab"', /Unexpected quote/], ['ID\0', /UTF-8/],
    ['ID,field\n1,"a\nb"\n2,x,y', /Line 4/]
  ]) assert.throws(() => parse(text), reason);
  assert.throws(() => decode(Uint8Array.of(255)), /UTF-8/);
  assert.equal(decode(new TextEncoder().encode('café')), 'café');
});

test('file, record, cell and column limits', () => {
  assert.throws(() => parse('a'.repeat(limits.bytes + 1)), /MiB/);
  assert.throws(() => parse('Ω'.repeat(limits.bytes / 2 + 1)), /MiB/);
  assert.throws(() => decode(new Uint8Array(limits.bytes + 1)), /MiB/);
  assert.throws(() => parse(Array.from({length: 129}, (_, i) => i).join(',')), /128 columns/);
  assert.throws(() => parse('ID\n' + '1\n'.repeat(50001)), /50,000/);
  assert.throws(() => parse('a,b,c,d,e,f,g,h,i,j,k,l,m\n' + (','.repeat(12) + '\n').repeat(46154)), /600,000/);
});

test('limit repeated labels but allow long notes and switching to a shorter key', () => {
  assert.throws(() => parse('id,' + 'h'.repeat(129)), /heading exceeds/);
  const table = parse('ID,Note\n1,' + 'a'.repeat(257));
  assert.throws(() => compare(table, table, {key:'Note'}), /before on line 2/);
  assert.equal(compare(table,table).counts.unchanged, 1);
});

test('header alignment ignores case, edges and column order and reports exclusive fields', () => {
  const before = parse(' id ,Site,Old\n1,Depot,A');
  const after = parse('SITE,ID,New\nDepot,1,B');
  assert.deepEqual(columns(before, after), {common: ['id', 'Site'], beforeOnly: ['Old'], afterOnly: ['New']});
  const r = compare(before, after);
  assert.equal(r.counts.unchanged, 1);
  assert.deepEqual(r.fields, ['Site']);
});

test('ID choice uses clear names only and validates unknown keys and ignored fields', () => {
  assert.equal(suggestKey(['Serial Number','asset-tag','ID']), 'asset-tag');
  assert.equal(suggestKey(['Device_ID','Location']), 'Device_ID');
  assert.equal(suggestKey(['Location', 'Name']), null);
  assert.throws(() => diff('Name,Place', 'Name,Place'), /Choose/);
  assert.throws(() => diff('id', 'other'), /No shared/);
  assert.throws(() => diff('id', 'id', {key:'nope'}), /No shared ID/);
  assert.throws(() => diff('id', 'ID', {ignore:['Id']}), /Cannot ignore/);
  assert.throws(() => diff('id', 'ID', {ignore:['Gone']}), /unknown/);
});

test('identifiers retain leading zeros, trim surrounding whitespace and are case-sensitive by default', () => {
  const a = 'ID,Note\n 001 ,x\n1,x\nAA,same';
  const b = 'ID,Note\n001,x\n1,y\naa,same';
  const r = diff(a, b);
  assert.deepEqual(r.counts, { changed:1, added:1, removed:1, review:0, unchanged:1 });
  assert.equal(r.entries[0].id, '1');
  assert.deepEqual(r.entries[0].changes, [{ field:'Note', before:'x', after:'y' }]);
  assert.equal(diff(a, b, {ignoreCase:true}).counts.unchanged, 2);
});

test('duplicate groups isolate all records on both sides, including case collisions', () => {
  const r = diff('id,A\nA,b\na,c\nB,a', 'id,A\na,b\nB,z\nB,y\nB,x', { ignoreCase:true });
  assert.equal(r.entries.length, 2);
  assert.equal(r.counts.review, 2);
  assert.deepEqual(r.entries.map(e => [e.beforeLines, e.afterLines]), [[[2,3],[2]],[[4],[3,4,5]]]);
  assert.ok(r.entries.every(e => e.reason === 'Duplicate ID' && !e.changes.length));
});

test('empty IDs do not match one another and physical blank lines are skipped', () => {
  const r = diff('ID\n""\n\n  \n', 'ID\n""\n');
  assert.deepEqual(r.entries.map(e => [e.beforeLines, e.afterLines]), [[[2],[]], [[4],[]], [[],[2]]]);
  assert.equal(r.counts.review, 3);
  assert.ok(r.entries.every(e => e.reason === 'Missing ID'));
});

test('ID-only comparison works with header-only input and special property names', () => {
  const r = diff('ID', 'id\n__proto__\nconstructor\ntoString');
  assert.equal(r.counts.added, 3);
  assert.equal(parse(toCsv(r.entries)).rows.length, 3);
  assert.equal(diff('ID\n__proto__','ID\n__proto__').counts.unchanged, 1);
  assert.equal(diff('ID', 'ID').entries.length, 0);
});

test('field exclusions apply to both differences and additions, preserve string whitespace', () => {
  const a = 'ID,Checked,Value\n1,private1,x\n2,private2,y';
  const b = 'ID,Checked,Value\n1,private3,x \n3,private4,z';
  const r = diff(a,b,{ignore:['checked']});
  assert.deepEqual(r.ignored, ['Checked']);
  assert.deepEqual(r.entries.map(e => e.changes[0]), [
    {field:'Value',before:'x',after:'x '}, {field:'Value',before:null,after:'z'}, {field:'Value',before:'y',after:null}
  ]);
  assert.ok(!JSON.stringify(r).includes('private'));
  assert.equal(diff(a,b,{ignore:['Checked','Value']}).counts.unchanged, 1);
});

test('CSV quoting handles quotes and multiline fields without changing the JSON data', () => {
  const r = diff('ID,Value\n"X,Y","one\nline"', 'ID,Value\n"X,Y","two ""quotes"""');
  const encoded = toCsv(r.entries);
  assert.deepEqual(parse(encoded).rows[0].values.slice(0,5), ['changed','X,Y','Value','one\nline','two "quotes"']);
  assert.ok(encoded.endsWith('\r\n'));
  assert.equal(parse(toCsv([])).rows.length, 0);
});

test('formula-like CSV cells receive an apostrophe on every exported text column', () => {
  const risks = ['=1','+1','-1','@name','  =test','\ttext','\ntext','＝sum','＋22','－3','＠q','\u200b=2'];
  const r = diff('ID,=formula', 'ID,=formula\n' + risks.map((risk,i) => '"@' + i + '","' + risk + '"').join('\n'));
  const output = parse(toCsv(r.entries));
  for (const [i, row] of output.rows.entries()) {
    assert.deepEqual(row.values.slice(1,5), ["'@" + i, "'=formula", '', "'" + risks[i]]);
    assert.equal(r.entries[i].changes[0].after, risks[i]);
  }
});

test('randomized comparisons conserve every source line and are symmetric when swapped', () => {
  let seed = 1042;
  const rand = n => (seed = (seed * 48271) % 2147483647) % n;
  const data = () => parse('ID,Field\n' + Array.from({length: rand(48)}, () =>
    (rand(10) ? rand(28) : '') + ',' + rand(3)).join('\n'));
  for (let i = 0; i < 150; i++) {
    const a = data(), b = data();
    const fwd = compare(a,b), rev = compare(b,a);
    for (const kind of ['review','changed','unchanged']) assert.equal(fwd.counts[kind],rev.counts[kind]);
    assert.equal(fwd.counts.added,rev.counts.removed);
    assert.equal(fwd.counts.removed,rev.counts.added);
    for (const [source, key] of [[a,'beforeLines'],[b,'afterLines']]) {
      assert.deepEqual(fwd.entries.flatMap(e=>e[key]).sort((x,y)=>x-y),source.rows.map(r=>r.line));
    }
  }
});
