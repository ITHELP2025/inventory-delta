(() => {
  'use strict';
  const engine = window.InventoryDelta;
  const $ = id => document.getElementById(id);
  const sides = ['before', 'after'];
  const labels = {
    all: 'Differences', changed: 'Changed', added: 'Added',
    removed: 'Removed', review: 'Review', unchanged: 'Unchanged'
  };
  const files = { before: null, after: null };
  const tokens = { before: 0, after: 0 };
  const loading = new Set();
  const errors = {};
  const perPage = 20;
  let sample = false, ignored = [], report, filter = 'all', page = 0, matching = [];
  const number = n => n.toLocaleString('en-US');

  function element(name, text, className) {
    const node = document.createElement(name);
    if (text != null) node.textContent = text;
    if (className) node.className = className;
    return node;
  }

  function message(id, text = '') {
    $(id).textContent = text;
    $(id).hidden = !text;
  }

  function clear() {
    sample = false;
    for (const side of sides) {
      tokens[side]++;
      files[side] = null;
      delete errors[side];
      $(side + '-file').value = '';
    }
    loading.clear();
    $('fold').checked = false;
    resetColumns();
  }

  function showSample() {
    clear();
    sample = true;
    files.before = { name: 'equipment-may.csv', ...engine.parse($('may').textContent) };
    files.after = { name: 'equipment-june.csv', ...engine.parse($('june').textContent) };
    resetColumns();
  }

  async function load(side, list) {
    if (!list.length) return;
    // Clear both demo files before the first real file so they can never mix.
    const count = list.length;
    const file = list[0];
    if (sample) clear();
    const token = ++tokens[side];
    delete errors[side];
    files[side] = null;
    loading.add(side);
    resetColumns();
    try {
      if (count !== 1) throw new Error('Choose one file per side.');
      if (file.size > engine.limits.bytes) throw new Error('File exceeds 8 MiB.');
      const bytes = await file.arrayBuffer();
      if (tokens[side] !== token) return;
      files[side] = { name: file.name, ...engine.parse(engine.decode(bytes)) };
    } catch (err) {
      if (tokens[side] === token) errors[side] = (side === 'before' ? 'Before' : 'After') + ': ' + err.message;
    } finally {
      if (tokens[side] === token) {
        loading.delete(side);
        resetColumns();
      }
    }
  }

  function showFiles() {
    $('sample').hidden = !sample;
    $('intro').textContent = sample
      ? 'Explore a sample comparison, or choose your own CSV files.'
      : 'Choose two CSV files with a shared ID. Your data stays on this device.';
    $('mode').querySelector('span').textContent = sample ? 'Use my files' : 'Load sample';
    $('mode').querySelector('use').setAttribute('href', sample ? '#i-upload' : '#i-table');
    $('reset').hidden = sample || (!files.before && !files.after && !loading.size && !Object.keys(errors).length);
    $('swap').disabled = !files.before || !files.after || Boolean(loading.size);
    for (const side of sides) {
      const slot = $(side), file = files[side];
      slot.classList.toggle('loaded', Boolean(file));
      const title = slot.querySelector('strong');
      title.textContent = loading.has(side) ? 'Reading…' : file?.name ?? (side === 'before' ? 'Choose earlier file' : 'Choose later file');
      title.title = title.textContent;
      slot.querySelector('small').textContent = file
        ? number(file.rows.length) + ' records · ' + file.headers.length + ' columns'
        : 'Drop a CSV or TSV here';
      slot.querySelector('.change').textContent = file ? 'Replace' : 'Browse';
    }
    message('error', Object.values(errors).join('\n'));
  }

  function resetColumns(keep = false) {
    showFiles();
    const cols = files.before && files.after ? engine.columns(files.before, files.after).common : [];
    const menu = $('key');
    const previous = menu.value.toLowerCase();
    const selected = (keep && cols.find(c => c.toLowerCase() === previous)) || engine.suggestKey(cols);
    menu.replaceChildren();
    if (!selected) menu.add(new Option('Choose an ID', ''));
    for (const col of cols) menu.add(new Option(col, col));
    menu.value = selected || '';
    menu.disabled = !cols.length;
    $('fold').disabled = !cols.length;
    ignored = keep ? cols.filter(c => ignored.some(n => n.toLowerCase() === c.toLowerCase())) : [];
    $('search').value = '';
    filter = 'all';
    calculate();
  }

  function calculate() {
    page = 0;
    report = null;
    matching = [];
    message('error', Object.values(errors).join('\n'));
    $('rows').replaceChildren();
    $('choices').replaceChildren();
    $('results').hidden = true;
    $('empty').hidden = false;
    $('fields').disabled = true;
    $('fields').querySelector('span').textContent = 'Compare fields';
    resetExport();
    message('notice');
    const heading = $('empty').querySelector('h2');
    const hint = $('empty').querySelector('p');
    if (!files.before || !files.after) {
      heading.textContent = loading.size ? 'Reading files…' : files.before ? 'Choose the later inventory'
        : files.after ? 'Choose the earlier inventory' : 'Choose two inventories';
      hint.textContent = 'Use UTF-8 CSV or TSV files with a shared ID column, up to 8 MiB each.';
      return;
    }
    if (!$('key').value) {
      heading.textContent = $('key').disabled ? 'No shared columns' : 'Choose an ID column';
      hint.textContent = $('key').disabled ? 'Give the ID column the same name in both files.'
        : 'Use Match by to select a stable ID such as a serial number.';
      return;
    }
    try {
      report = engine.compare(files.before, files.after, {
        key: $('key').value, ignore: ignored, ignoreCase: $('fold').checked
      });
    } catch (err) {
      message('error', err.message);
      return;
    }
    const notices = [];
    if (report.beforeOnly.length) notices.push('Before only, excluded: ' + report.beforeOnly.join(', '));
    if (report.afterOnly.length) notices.push('After only, excluded: ' + report.afterOnly.join(', '));
    if (!report.fields.length) notices.push('Checking IDs only. No value fields are selected.');
    if ($('fold').checked) notices.push('Matching IDs without regard to case. For matches, the before spelling is displayed.');
    if (!report.beforeRows || !report.afterRows) notices.push('One or both files have no records. Check the source files.');
    message('notice', notices.join('\n'));
    const totalFields = report.fields.length + ignored.length;
    $('fields').disabled = !totalFields;
    $('fields').querySelector('span').textContent = 'Fields (' + report.fields.length + '/' + totalFields + ')';
    $('fields').title = ignored.length ? 'Excluded: ' + ignored.join(', ') : 'Choose which fields to compare';
    $('empty').hidden = true;
    $('results').hidden = false;
    $('key-heading').textContent = report.key;
    const { changed, added, removed, review } = report.counts;
    const n = changed + added + removed;
    $('summary').textContent = number(n) + (n === 1 ? ' change' : ' changes') + ' · ' + number(review) + ' to review';
    const filters = $('filters');
    filters.replaceChildren();
    for (const [kind, label] of Object.entries(labels)) {
      const button = element('button', label);
      button.dataset.kind = kind;
      const count = kind === 'all' ? n + review : report.counts[kind];
      button.append(element('span', number(count)));
      button.addEventListener('click', () => { filter = kind; page = 0; refresh(); });
      filters.append(button);
    }
    refresh();
  }

  function refresh() {
    if (!report) return;
    const query = $('search').value.toLowerCase().trim();
    for (const btn of $('filters').children) btn.setAttribute('aria-pressed', String(btn.dataset.kind === filter));
    matching = report.entries.filter(item => {
      if (filter === 'all' ? item.kind === 'unchanged' : item.kind !== filter) return false;
      if (!query) return true;
      const matches = value => value != null && value.toLowerCase().includes(query);
      return matches(item.id) || matches(item.reason) || matches(labels[item.kind])
        || item.changes.some(c => matches(c.field) || matches(c.before) || matches(c.after));
    });
    drawPage();
  }

  function valueCell(text) {
    if (text == null) return element('td', '—', 'missing');
    if (text === '') return element('td', 'Empty', 'missing');
    if (text.trim() !== text) return element('td', JSON.stringify(text));
    return element('td', text);
  }

  function lineNumbers(lines) {
    return lines.length ? (lines.length > 1 ? 'Lines ' : 'Line ') + lines.join(', ') : null;
  }

  function entryRows(item) {
    let lines = item.changes;
    if (item.kind === 'review') {
      lines = [{ field: item.reason, before: lineNumbers(item.beforeLines), after: lineNumbers(item.afterLines) }];
    } else if (!lines.length) {
      const id = item.kind === 'unchanged' ? 'No differences' : report.key;
      lines = [{ field: id, before: lineNumbers(item.beforeLines), after: lineNumbers(item.afterLines) }];
    }
    const fragment = document.createDocumentFragment();
    for (const [i, line] of lines.entries()) {
      const row = element('tr', null, i ? 'detail' : '');
      const status = element('td'), id = element('td');
      if (!i) {
        status.append(element('span', labels[item.kind], 'pill ' + item.kind));
        id.textContent = item.id || 'Missing';
        if (!item.id) id.className = 'missing';
        id.title = [lineNumbers(item.beforeLines), lineNumbers(item.afterLines)].map(v => v || '—').join(' → ');
      } else {
        row.setAttribute('aria-label', 'More changes for ' + item.id);
      }
      row.append(status, id, element('td', line.field), valueCell(line.before), valueCell(line.after));
      fragment.append(row);
    }
    return fragment;
  }

  function drawPage() {
    const start = page * perPage, end = Math.min(start + perPage, matching.length);
    $('rows').replaceChildren(...matching.slice(start, end).map(entryRows));
    $('range').textContent = matching.length ? number(start + 1) + '–' + number(end) + ' of ' + number(matching.length)
      + (matching.length === 1 ? ' result' : ' results') : '0 results';
    $('prev').disabled = page === 0;
    $('next').disabled = end >= matching.length;
    $('csv').disabled = !matching.length;
    $('no-rows').hidden = matching.length > 0;
    const identical = filter === 'all' && !$('search').value.trim();
    $('no-rows').querySelector('strong').textContent = identical ? 'No differences found' : 'No results match';
    $('no-rows').querySelector('p').textContent = identical
      ? 'The IDs and selected fields match. Check Unchanged to see the IDs.' : 'Try another filter or clear your search.';
  }

  function download(name, content, type) {
    const url = URL.createObjectURL(new Blob([content], { type }));
    const link = element('a');
    link.href = url;
    link.download = name;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
    resetExport();
  }

  function resetExport() {
    $('formats').hidden = true;
    $('export').setAttribute('aria-expanded', 'false');
  }

  for (const side of sides) {
    const slot = $(side), input = $(side + '-file');
    slot.querySelector('button').addEventListener('click', () => input.click());
    input.addEventListener('change', () => {
      load(side, input.files);
      input.value = '';
    });
    slot.addEventListener('dragover', event => {
      event.preventDefault();
      slot.classList.add('drag');
    });
    slot.addEventListener('dragleave', event => {
      if (!slot.contains(event.relatedTarget)) slot.classList.remove('drag');
    });
    slot.addEventListener('drop', event => {
      event.preventDefault();
      slot.classList.remove('drag');
      load(side, event.dataTransfer.files);
    });
  }
  // A misplaced drop should not navigate away from an in-progress comparison.
  for (const type of ['dragover', 'drop']) window.addEventListener(type, event => event.preventDefault());
  $('mode').addEventListener('click', () => sample ? clear() : showSample());
  $('reset').addEventListener('click', clear);
  $('swap').addEventListener('click', () => {
    [files.before, files.after] = [files.after, files.before];
    resetColumns(true);
  });
  $('key').addEventListener('change', () => { ignored = []; filter = 'all'; calculate(); });
  $('fold').addEventListener('change', calculate);
  $('fields').addEventListener('click', () => {
    const options = engine.columns(files.before, files.after).common.filter(name => name !== report.key);
    $('choices').replaceChildren(...options.map(name => {
      const label = element('label');
      const box = element('input');
      box.type = 'checkbox';
      box.value = name;
      box.checked = !ignored.includes(name);
      label.append(box, document.createTextNode(name));
      return label;
    }));
    $('settings').showModal();
  });
  $('apply').addEventListener('click', () => {
    ignored = [...$('choices').querySelectorAll('input:not(:checked)')].map(box => box.value);
    $('settings').close();
    calculate();
  });
  $('cancel').addEventListener('click', () => $('settings').close());
  $('help').addEventListener('click', () => $('guide').showModal());
  $('close-help').addEventListener('click', () => $('guide').close());
  $('search').addEventListener('input', () => { page = 0; refresh(); });
  $('prev').addEventListener('click', () => { page--; drawPage(); $('results').scrollIntoView(); });
  $('next').addEventListener('click', () => { page++; drawPage(); $('results').scrollIntoView(); });
  $('export').addEventListener('click', () => {
    $('formats').hidden = !$('formats').hidden;
    $('export').setAttribute('aria-expanded', String(!$('formats').hidden));
  });
  document.addEventListener('click', event => { if (!event.target.closest('.export')) resetExport(); });
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !$('formats').hidden) { resetExport(); $('export').focus(); }
  });
  $('csv').addEventListener('click', () => download('inventory-delta.csv', '\uFEFF' + engine.toCsv(matching), 'text/csv;charset=utf-8'));
  $('json').addEventListener('click', () => download('inventory-delta.json', JSON.stringify(report, null, 2), 'application/json'));
  showSample();
})();
