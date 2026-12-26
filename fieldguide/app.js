/* Field guide to the saved reconstruction summaries.
   Reads window.ROWS from data.js. All text reaches the page through DOM text nodes. */
(function () {
  'use strict';

  const SVG_NS = 'http://www.w3.org/2000/svg';
  const CSV_PATH = 'reports/study-v1/reconstruction.csv';
  const METHOD_KEYS = ['median', 'spatial', 'ridge'];
  const PATTERN_KEYS = ['random', 'band'];
  const SEEDS = [101, 107, 113];
  const EXPECTED_ROWS = 504;

  const METHODS = {
    median: { label: 'Training median', note: 'One value for every hidden cell, taken from the training patients.' },
    spatial: { label: 'Spatial interpolation', note: 'A distance-weighted average of 30 nearby cells with measured CD8.' },
    ridge: { label: 'Marker ridge regression', note: 'A fitted estimate from twelve other proteins in the same cell.' }
  };
  const PATTERNS = { random: 'Random', band: 'Contiguous band' };
  const METRICS = {
    rmse_log1p: { label: 'Intensity error (RMSE)', unit: 'log units', factor: 1, digits: 3 },
    mae_log1p: { label: 'Intensity error (MAE)', unit: 'log units', factor: 1, digits: 3 },
    access_absolute_error: { label: 'Proximity shift', unit: 'percentage points', factor: 100, digits: 2 }
  };

  // The two cases as identified in docs/INVESTIGATION.md, in the order given there.
  const CASES = {
    A: { tag: 'First retained case', region: 'reg070_A', patient: 35, pattern: 'band', seed: 101, from: 71.4, to: 92.3, hidden: 533 },
    B: { tag: 'Second retained case', region: 'reg070_B', patient: 35, pattern: 'band', seed: 113, from: 46.7, to: 28.6, hidden: 228 }
  };

  // Averages as printed in docs/INVESTIGATION.md: RMSE, then proximity error in points.
  const PUBLISHED = {
    random: { median: [2.318, 2.293], spatial: [2.393, 2.221], ridge: [1.957, 2.341] },
    band: { median: [2.335, 4.659], spatial: [2.212, 4.675], ridge: [1.976, 4.274] }
  };

  const TEXT_FIELDS = ['region', 'method', 'pattern', 'model_sha256', 'target'];
  const NUMBER_FIELDS = ['patient', 'seed', 'hidden_cells', 'rmse_log1p', 'mae_log1p', 'marker_high_threshold_log1p'];
  const NULLABLE_FIELDS = ['true_marker_high_access', 'reconstructed_marker_high_access', 'access_absolute_error', 'interval90_coverage'];
  const FIELD_ORDER = [
    'region', 'patient', 'method', 'pattern', 'seed', 'hidden_cells', 'rmse_log1p', 'mae_log1p',
    'marker_high_threshold_log1p', 'true_marker_high_access', 'reconstructed_marker_high_access',
    'access_absolute_error', 'interval90_coverage', 'model_sha256', 'target'
  ];

  /* ---------- DOM helpers ---------- */

  const $ = (id) => document.getElementById(id);

  function fill(node, attrs, kids) {
    Object.entries(attrs || {}).forEach(([key, value]) => {
      if (value === null || value === undefined || value === false) return;
      if (key === 'onclick') node.addEventListener('click', value);
      else node.setAttribute(key, value === true ? '' : String(value));
    });
    kids.flat(Infinity).forEach((kid) => {
      if (kid === null || kid === undefined || kid === false) return;
      node.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
    });
    return node;
  }
  const h = (tag, attrs, ...kids) => fill(document.createElement(tag), attrs, kids);
  const s = (tag, attrs, ...kids) => fill(document.createElementNS(SVG_NS, tag), attrs, kids);
  const hiddenText = (text) => h('span', { class: 'vh' }, text);

  function store(key, value) {
    try {
      if (value === undefined) return localStorage.getItem(key);
      if (value === null) localStorage.removeItem(key);
      else localStorage.setItem(key, value);
    } catch (e) { /* Preferences last for this visit when storage is unavailable. */ }
    return null;
  }

  /* ---------- Theme (available even when the data is missing) ---------- */

  const themeSelect = $('theme');
  themeSelect.value = document.documentElement.getAttribute('data-theme') || 'auto';
  themeSelect.addEventListener('change', () => {
    const value = themeSelect.value;
    if (value === 'auto') document.documentElement.removeAttribute('data-theme');
    else document.documentElement.setAttribute('data-theme', value);
    store('fieldguide-theme', value === 'auto' ? null : value);
  });

  /* ---------- Data checks before drawing ---------- */

  function showStatus(title, paragraphs, problems) {
    $('status').replaceChildren(
      h('h2', null, title),
      ...paragraphs.map((text) => h('p', null, text)),
      ...(problems && problems.length ? [h('ul', null, problems.map((text) => h('li', null, text)))] : []),
      h('p', null, 'The source remains available as ', h('a', { href: '../' + CSV_PATH }, CSV_PATH), '.')
    );
    $('status').hidden = false;
  }

  function findProblems(rows) {
    const problems = [];
    const seen = new Set();
    rows.forEach((row, index) => {
      const where = 'Record ' + (index + 1);
      if (row === null || typeof row !== 'object' || Array.isArray(row)) {
        problems.push(where + ' is not an object.');
        return;
      }
      TEXT_FIELDS.forEach((field) => {
        if (typeof row[field] !== 'string' || row[field] === '') problems.push(where + ': ' + field + ' should be text.');
      });
      NUMBER_FIELDS.forEach((field) => {
        if (!Number.isFinite(row[field])) problems.push(where + ': ' + field + ' should be a number.');
      });
      NULLABLE_FIELDS.forEach((field) => {
        if (row[field] !== null && !Number.isFinite(row[field])) problems.push(where + ': ' + field + ' should be a number or null.');
      });
      ['true_marker_high_access', 'reconstructed_marker_high_access'].forEach((field) => {
        if (Number.isFinite(row[field]) && (row[field] < 0 || row[field] > 1)) problems.push(where + ': ' + field + ' should lie between 0 and 1.');
      });
      if (typeof row.method === 'string' && !METHOD_KEYS.includes(row.method)) problems.push(where + ': unknown method “' + row.method + '”.');
      if (typeof row.pattern === 'string' && !PATTERN_KEYS.includes(row.pattern)) problems.push(where + ': unknown pattern “' + row.pattern + '”.');
      const key = [row.region, row.pattern, row.seed, row.method].join('|');
      if (seen.has(key)) problems.push(where + ' repeats ' + key.split('|').join(', ') + '.');
      seen.add(key);
    });
    if (problems.length) return problems;
    const groups = new Map();
    const owners = new Map();
    const blanks = new Set(['reg019_B|random|101', 'reg019_B|random|107']);
    const byPerson = new Map();
    rows.forEach((row) => {
      const key = [row.region, row.pattern, row.seed].join('|');
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(row);
      if (owners.has(row.region) && owners.get(row.region) !== row.patient) {
        problems.push('Reporting person changes within ' + row.region + '.');
      }
      owners.set(row.region, row.patient);
      if (!byPerson.has(row.patient)) byPerson.set(row.patient, new Set());
      byPerson.get(row.patient).add(row.region);
      if (!SEEDS.includes(row.seed)) problems.push(key + ': unrecognized seed.');
    });
    if (rows.length !== EXPECTED_ROWS || owners.size !== 28 || byPerson.size !== 7 ||
        ![5, 10, 15, 20, 25, 30, 35].every((id) => byPerson.get(id)?.size === 4)) {
      problems.push('The reporting grid is incomplete.');
    }
    groups.forEach((group, key) => {
      const original = group[0].true_marker_high_access;
      if (group.length !== 3 || original === null ||
          group.some((r) => r.true_marker_high_access !== original || r.hidden_cells !== group[0].hidden_cells)) {
        problems.push(key + ': methods must share a target and hidden count.');
      }
      for (const row of group) {
        const undefinedPair = blanks.has(key);
        if ((row.reconstructed_marker_high_access === null) !== undefinedPair ||
            (row.access_absolute_error === null) !== undefinedPair) {
          problems.push(key + ': unexpected missing fraction or shift.');
        } else if (!undefinedPair &&
            Math.abs(Math.abs(row.reconstructed_marker_high_access - original) - row.access_absolute_error) >= 1e-10) {
          problems.push(key + ': the saved error disagrees with the two fractions.');
        }
      }
    });
    return problems;
  }

  const rows = window.ROWS;
  if (rows === undefined) {
    showStatus('The local data file was not found', [
      'This page expects data.js beside index.html. That file should assign window.ROWS an array holding the CSV records.',
      'Add the file, then reload the page.'
    ]);
    return;
  }
  if (!Array.isArray(rows)) {
    showStatus('The local data has an unexpected shape', ['window.ROWS should be an array with one object for each CSV record.']);
    return;
  }
  if (rows.length === 0) {
    showStatus('The data file contains no records', ['data.js loaded correctly and its array is empty. Rebuild it from the source CSV, then reload the page.']);
    return;
  }
  const problems = findProblems(rows);
  if (problems.length) {
    const shown = problems.slice(0, 8);
    if (problems.length > shown.length) shown.push((problems.length - shown.length) + ' more problems follow the same checks.');
    showStatus('Some records need attention', ['Charts stay closed until every record passes these checks, so a partial file cannot be mistaken for the full study.'], shown);
    return;
  }

  /* ---------- Data access and averages ---------- */

  const keyOf = (region, pattern, seed, method) => [region, pattern, seed, method].join('|');
  const byKey = new Map(rows.map((row) => [keyOf(row.region, row.pattern, row.seed, row.method), row]));
  const lineOf = new Map(rows.map((row, index) => [row, index + 2]));
  const find = (region, pattern, seed, method) => byKey.get(keyOf(region, pattern, seed, method)) || null;
  const trio = (region, pattern, seed) => METHOD_KEYS.map((method) => find(region, pattern, seed, method));

  const regionPatient = new Map(rows.map((row) => [row.region, row.patient]));
  const regions = [...regionPatient.keys()].sort();
  const patients = [...new Set(rows.map((row) => row.patient))].sort((a, b) => a - b);
  const seeds = [...new Set(rows.map((row) => row.seed))].sort((a, b) => a - b);
  const person = (id) => 'P' + id;

  const present = (values) => values.filter((value) => value !== null && value !== undefined);
  function mean(values) {
    const kept = present(values);
    return kept.length ? kept.reduce((sum, value) => sum + value, 0) / kept.length : null;
  }

  // Seeds within a region, regions within a person, then people with equal weight.
  function personMean(metric, method, pattern, patient) {
    return mean(regions.filter((region) => regionPatient.get(region) === patient).map((region) =>
      mean(seeds.map((seed) => {
        const row = find(region, pattern, seed, method);
        return row ? row[metric] : null;
      }))
    ));
  }
  function summarise(metric, method, pattern, omit) {
    const people = patients.filter((id) => id !== omit).map((id) => ({ patient: id, value: personMean(metric, method, pattern, id) }));
    return { people, mean: mean(people.map((entry) => entry.value)) };
  }
  // The published table gives every available case within a person equal weight.
  function publishedOrder(metric, method, pattern) {
    return mean(patients.map((id) => mean(rows
      .filter((row) => row.patient === id && row.method === method && row.pattern === pattern)
      .map((row) => row[metric]))));
  }

  const same = (values) => {
    const kept = present(values);
    return kept.length === values.length && kept.every((value) => Math.abs(value - kept[0]) < 1e-12);
  };

  // Line numbers rely on data.js keeping CSV order, so confirm the file's known sequence.
  const orderConfirmed = rows.length === EXPECTED_ROWS && rows.every((row, i) =>
    row.method === METHOD_KEYS[i % 3] &&
    row.seed === SEEDS[Math.floor(i / 3) % 3] &&
    row.pattern === PATTERN_KEYS[Math.floor(i / 9) % 2] &&
    row.region === regions[Math.floor(i / 18)]);
  const lineText = (row) => (orderConfirmed ? String(lineOf.get(row)) : 'Unconfirmed');

  /* ---------- Formatting ---------- */

  const NONE = 'No value';
  const pct = (value) => (value === null ? NONE : (value * 100).toFixed(1) + '%');
  const signed = (value, digits) => {
    const text = Math.abs(value).toFixed(digits);
    return (Number(text) === 0 ? '' : value < 0 ? '−' : '+') + text;
  };
  const shiftOf = (row) => (row.true_marker_high_access === null || row.reconstructed_marker_high_access === null
    ? null : (row.reconstructed_marker_high_access - row.true_marker_high_access) * 100);
  const pointText = (value) => (value === null ? NONE : signed(value, 1) + ' pts');
  function metricText(metric, value, digits) {
    if (value === null) return NONE;
    const spec = METRICS[metric];
    return (value * spec.factor).toFixed(digits === undefined ? spec.digits : digits);
  }
  const plural = (count, one, many) => count + ' ' + (count === 1 ? one : many);
  function listText(items) {
    if (items.length < 2) return items.join('');
    return items.slice(0, -1).join(', ') + ' and ' + items[items.length - 1];
  }

  /* ---------- Chart parts ---------- */

  function scaleFor(maxValue) {
    const steps = [0.1, 0.2, 0.25, 0.5, 1, 2, 2.5, 5, 10, 20, 25, 50];
    const step = steps.find((candidate) => maxValue / candidate <= 5) || 100;
    const max = Math.max(step, Math.ceil(maxValue / step - 1e-9) * step);
    const ticks = [];
    for (let i = 0; i * step <= max + 1e-9; i += 1) ticks.push(i * step);
    const digits = Number.isInteger(step) ? 0 : (step === 0.25 ? 2 : 1);
    return { max, ticks, format: (value) => value.toFixed(digits) };
  }
  const SHARE = { max: 1, ticks: [0, 0.25, 0.5, 0.75, 1], format: (value) => Math.round(value * 100) + '%' };
  const at = (scale, value) => (value / scale.max) * 100 + '%';

  function track(scale, height, draw) {
    const svg = s('svg', { class: 'track', width: '100%', height, 'aria-hidden': 'true', focusable: 'false' });
    scale.ticks.forEach((tick) => svg.append(s('line', { class: 'grid', x1: at(scale, tick), x2: at(scale, tick), y1: 0, y2: height })));
    draw(svg, height / 2);
    return svg;
  }
  function axis(scale, className) {
    return h('div', { class: className || 'axis', 'aria-hidden': 'true' },
      s('svg', { class: 'scale', width: '100%', height: 24, focusable: 'false' },
        scale.ticks.map((tick) => s('text', { x: at(scale, tick), y: 16, 'text-anchor': 'middle' }, scale.format(tick)))));
  }
  function pairMarks(svg, scale, y, open, solid) {
    if (open !== null && solid !== null) svg.append(s('line', { class: 'link', x1: at(scale, open), x2: at(scale, solid), y1: y, y2: y }));
    if (open !== null) svg.append(s('circle', { class: 'ring', cx: at(scale, open), cy: y, r: 6.5 }));
    if (solid !== null) svg.append(s('circle', { class: 'dot', cx: at(scale, solid), cy: y, r: 5 }));
  }
  function plotRow(options) {
    return h('li', { class: 'plot-row' + (options.total ? ' total' : '') },
      h('div', { class: 'plot-label' },
        options.rank ? h('span', { class: 'rank' }, hiddenText('Rank '), options.rank, hiddenText(', ')) : null,
        options.label, options.note ? h('small', null, options.note) : null),
      h('div', { class: 'plot-value' }, options.value),
      h('div', { class: 'plot-track' }, options.svg));
  }
  function legend(items) {
    const symbol = {
      ring: () => s('circle', { class: 'ring', cx: 9, cy: 9, r: 6 }),
      dot: () => s('circle', { class: 'dot', cx: 9, cy: 9, r: 5.5 }),
      tick: () => s('line', { class: 'person', x1: 9, x2: 9, y1: 2, y2: 16 })
    };
    return h('ul', { class: 'legend' }, items.map(([kind, text]) =>
      h('li', null, s('svg', { width: 18, height: 18, 'aria-hidden': 'true', focusable: 'false' }, symbol[kind]()), text)));
  }
  function figure(title, subtitle, ...content) {
    return h('figure', { class: 'figure' }, h('figcaption', null, h('h3', null, title), subtitle ? h('p', null, subtitle) : null), content);
  }
  function table(caption, heads, body, options) {
    const settings = options || {};
    return h('div', { class: 'table-wrap' + (settings.wide ? ' wide' : ''), tabindex: 0, role: 'region', 'aria-label': caption },
      h('table', null,
        h('caption', { class: settings.hideCaption ? 'vh' : null }, caption),
        h('thead', null, h('tr', null, heads.map((head, i) => h('th', { scope: 'col', class: i ? settings.cell || 'n' : null }, head)))),
        h('tbody', null, body.map((line) => h('tr', { class: line.total ? 'total' : null },
          line.cells.map((cell, i) => h(i ? 'td' : 'th', { scope: i ? null : 'row', class: i ? settings.cell || 'n' : null }, cell)))))));
  }
  // Remembers whether a table was open, so changing a control leaves it as the reader set it.
  const folds = new Map();
  function fold(id, label, startsOpen, content) {
    const node = h('details', { open: folds.has(id) ? folds.get(id) : startsOpen }, h('summary', null, label), content);
    node.addEventListener('toggle', () => { if (node.isConnected) folds.set(id, node.open); });
    return node;
  }
  function empty(title, text, action) {
    return h('div', { class: 'empty' }, h('h3', null, title), h('p', null, text),
      action ? h('button', { type: 'button', class: 'button quiet', onclick: action.run }, action.label) : null);
  }

  /* ---------- State and controls ---------- */

  const defaults = () => ({ pattern: 'band', seed: 113, method: 'ridge', person: 'all', min: 0, sort: 'shift' });
  const state = {
    caseId: 'B',
    rows: defaults(),
    region: 'reg070_B',
    exact: false,
    methods: { metric: 'rmse_log1p', pattern: 'band', order: 'listed' },
    masks: { metric: 'access_absolute_error', method: 'ridge' },
    sensitivity: { region: regions.includes('reg070_B') ? 'reg070_B' : regions[0], method: 'ridge', metric: 'access_absolute_error' }
  };
  const syncs = [];
  const syncControls = () => syncs.forEach((sync) => sync());

  function choice(host, group, key, legendText, options, render) {
    const inputs = [];
    const set = h('div', { class: 'choice-set' }, options.map(([value, text]) => {
      const input = h('input', { type: 'radio', name: host + '-' + key, value });
      input.addEventListener('change', () => { if (input.checked) { group[key] = value; render(); } });
      inputs.push([value, input]);
      return h('label', null, input, h('span', null, text));
    }));
    syncs.push(() => inputs.forEach(([value, input]) => { input.checked = group[key] === value; }));
    $(host).append(h('fieldset', { class: 'choice' }, h('legend', null, legendText), set));
  }
  function picker(host, group, key, labelText, options, render) {
    const select = h('select', null, options.map(([, text], i) => h('option', { value: i }, text)));
    select.addEventListener('change', () => { group[key] = options[Number(select.value)][0]; render(); });
    syncs.push(() => { select.value = String(options.findIndex(([value]) => value === group[key])); });
    $(host).append(h('label', { class: 'field' }, labelText, select));
  }

  const methodOptions = METHOD_KEYS.map((key) => [key, METHODS[key].label]);
  const patternOptions = PATTERN_KEYS.map((key) => [key, PATTERNS[key]]);
  const metricOptions = Object.keys(METRICS).map((key) => [key, METRICS[key].label]);

  /* ---------- Case ---------- */

  function renderCase() {
    const item = CASES[state.caseId];
    const group = trio(item.region, item.pattern, item.seed);
    const output = $('case-output');
    if (group.some((row) => row === null)) {
      output.replaceChildren(empty('This case is missing from the data', 'The three rows for ' + item.region + ', band mask, seed ' + item.seed + ' were not found in data.js.'));
      return;
    }
    const agree = same(group.map((row) => row.reconstructed_marker_high_access));
    const lead = group[2];
    const lowest = group.reduce((best, row) => (row.rmse_log1p < best.rmse_log1p ? row : best));
    const errorScale = scaleFor(Math.max(...group.map((row) => row.rmse_log1p)));

    output.replaceChildren(
      h('div', { class: 'case-reading' },
        h('dl', { class: 'numerals' },
          h('div', null, h('dt', null, 'Reported proximity'), h('dd', null, pct(lead.true_marker_high_access))),
          h('div', { class: 'after' }, h('dt', null, agree ? 'Reconstructed, all three methods' : 'Reconstructed, ridge regression'), h('dd', null, pct(lead.reconstructed_marker_high_access)))),
        h('div', { class: 'case-copy' },
          h('p', { class: 'meta' }, person(lead.patient) + ' / ' + lead.region + ' · band mask · seed ' + lead.seed),
          h('p', null, 'The mask hides ' + lead.hidden_cells + ' cells. ' + (agree
            ? 'Each method moves the reading by the same ' + metricText('access_absolute_error', lead.access_absolute_error, 1) + ' percentage points.'
            : 'The methods give different reconstructed readings.')),
          h('p', null, METHODS[lowest.method].label + ' has the lowest RMSE here, at ' + lowest.rmse_log1p.toFixed(3) + ' log units.' + (agree ? ' Its proximity reading lands exactly where the other two do.' : '')))),
      h('div', { class: 'case-panels' },
        figure('Intensity error varies by method', 'RMSE for hidden cells, log units',
          h('ul', { class: 'plot' }, group.map((row) => plotRow({
            label: METHODS[row.method].label,
            value: row.rmse_log1p.toFixed(3),
            svg: track(errorScale, 42, (svg, y) => svg.append(s('circle', { class: 'dot', cx: at(errorScale, row.rmse_log1p), cy: y, r: 6 })))
          }))), axis(errorScale)),
        figure(agree ? 'The proximity reading moves together' : 'The proximity readings', 'Share of marker-high cells near tumor',
          h('ul', { class: 'plot' }, group.map((row) => plotRow({
            label: METHODS[row.method].label,
            value: [hiddenText('Reported '), pct(row.true_marker_high_access), ' → ', hiddenText('reconstructed '), pct(row.reconstructed_marker_high_access)],
            svg: track(SHARE, 42, (svg, y) => pairMarks(svg, SHARE, y, row.true_marker_high_access, row.reconstructed_marker_high_access))
          }))), axis(SHARE), legend([['ring', 'Reported'], ['dot', 'Reconstructed']]))),
      h('button', {
        type: 'button', class: 'button quiet',
        onclick: () => { openCaseRows(item); goTo('rows', 'rows-title'); }
      }, 'Find this case among all regions'));
  }

  function openCaseRows(item) {
    state.rows = Object.assign(state.rows, defaults(), { pattern: item.pattern, seed: item.seed });
    state.region = item.region;
    syncControls();
    renderRows();
  }

  /* ---------- Rows and inspector ---------- */

  const selectedRow = () => (state.region === null ? null : find(state.region, state.rows.pattern, state.rows.seed, state.rows.method));

  function visibleRows() {
    const filter = state.rows;
    const list = regions
      .filter((region) => filter.person === 'all' || regionPatient.get(region) === filter.person)
      .map((region) => find(region, filter.pattern, filter.seed, filter.method))
      .filter((row) => row !== null)
      .filter((row) => filter.min === 0 || (shiftOf(row) !== null && Math.abs(shiftOf(row)) >= filter.min - 1e-9));
    if (filter.sort === 'shift') {
      const size = (row) => (shiftOf(row) === null ? -1 : Math.abs(shiftOf(row)));
      list.sort((a, b) => size(b) - size(a) || a.region.localeCompare(b.region));
    }
    return list;
  }

  function renderRows() {
    const list = visibleRows();
    if (!list.some((row) => row.region === state.region)) state.region = list.length ? list[0].region : null;
    $('rows-count').textContent = plural(list.length, 'region', 'regions') + ' shown · ' + METHODS[state.rows.method].label;

    if (!list.length) {
      $('rows-output').replaceChildren(empty('No regions meet these filters',
        'No row has a shift that large for this mask, seed and patient choice.',
        { label: 'Reset the filters', run: () => {
          Object.assign(state.rows, defaults());
          state.region = 'reg070_B';
          syncControls();
          renderRows();
          $('rows-title').focus({ preventScroll: true });
        } }));
    } else {
      $('rows-output').replaceChildren(
        h('fieldset', { class: 'pairs' }, h('legend', { class: 'vh' }, 'Choose a region to inspect'),
          list.map((row) => {
            const input = h('input', { type: 'radio', name: 'region-row', value: row.region });
            input.checked = row.region === state.region;
            input.addEventListener('change', () => { if (input.checked) { state.region = row.region; renderSelection(); } });
            return h('label', { class: 'pair' }, input,
              h('span', { class: 'pair-id' }, row.region, h('small', null, person(row.patient))),
              h('span', { class: 'pair-values' }, hiddenText(', reported '), pct(row.true_marker_high_access), ' → ', hiddenText('reconstructed '), row.reconstructed_marker_high_access === null ? 'blank' : pct(row.reconstructed_marker_high_access)),
              h('span', { class: 'pair-shift' }, hiddenText(', shift '), row.reconstructed_marker_high_access === null ? '' : pointText(shiftOf(row))),
              h('span', { class: 'pair-track' }, track(SHARE, 34, (svg, y) => pairMarks(svg, SHARE, y, row.true_marker_high_access, row.reconstructed_marker_high_access))));
          })),
        axis(SHARE, 'axis pairs-axis'));
      if (list.some((row) => row.reconstructed_marker_high_access === null)) {
        $('rows-output').append(h('p', { class: 'figure-note muted' }, 'A row marked “blank” has no reconstructed proximity in the CSV because no non-tumor cell was marker-high after filling. It is left out of shift averages.'));
      }
    }
    renderSelection();
  }

  function renderSelection() {
    renderInspector();
    renderTrace();
  }

  function renderInspector() {
    const output = $('inspector-output');
    const { pattern, seed } = state.rows;
    if (state.region === null) {
      $('pick-line').replaceChildren();
      output.replaceChildren(h('p', { class: 'lede' }, 'Select a region to see its three paired rows.'));
      return;
    }
    const group = trio(state.region, pattern, seed);
    const available = group.filter((row) => row !== null);
    $('pick-line').replaceChildren('Selected: ' + state.region + '. ', h('a', { href: '#inspector' }, 'See its three paired rows'));

    const exact = state.exact;
    const number = (value, digits) => (value === null ? 'Blank' : exact ? String(value) : value.toFixed(digits));
    const share = (value) => (value === null ? 'Blank' : exact ? String(value) : pct(value));
    const line = (label, read) => ({ cells: [label].concat(group.map((row) => (row ? read(row) : 'Missing'))) });
    const toggle = h('input', { type: 'checkbox' });
    toggle.checked = exact;
    toggle.addEventListener('change', () => {
      state.exact = toggle.checked;
      renderInspector();
      $('inspector-output').querySelector('input[type="checkbox"]').focus({ preventScroll: true });
    });

    const reconstructed = group.map((row) => (row ? row.reconstructed_marker_high_access : null));
    let note = 'The reconstructed proximity depends on the method in this case.';
    if (reconstructed.some((value) => value === null)) note = 'At least one reconstructed proximity is blank in the source file.';
    else if (same(reconstructed)) note = 'All three rows give the same reconstructed proximity, while their intensity errors differ.';

    output.replaceChildren(
      h('p', { class: 'lede' }, person(regionPatient.get(state.region)) + ' / ' + state.region + ', ' + PATTERNS[pattern].toLowerCase() + ' mask, seed ' + seed + '. The same cells are hidden in ' + (available.length === 3 ? 'all three rows.' : 'each available row.')),
      table('Three methods for ' + state.region, ['Field', 'Median', 'Spatial', 'Ridge'], [
        line('CSV line', lineText),
        line('Hidden cells', (row) => String(row.hidden_cells)),
        line('RMSE', (row) => number(row.rmse_log1p, 3)),
        line('MAE', (row) => number(row.mae_log1p, 3)),
        line('Reported proximity', (row) => share(row.true_marker_high_access)),
        line('Reconstructed', (row) => share(row.reconstructed_marker_high_access)),
        line('Shift, absolute', (row) => (row.access_absolute_error === null ? 'Blank' : exact ? String(row.access_absolute_error) : metricText('access_absolute_error', row.access_absolute_error, 1) + ' pts')),
        line('Interval coverage', (row) => (row.interval90_coverage === null ? '–' : share(row.interval90_coverage)))
      ], { hideCaption: true }),
      h('p', { class: 'figure-note' }, note),
      h('p', { class: 'figure-note muted' }, 'Errors are in log units. Interval coverage was saved for ridge regression only.'),
      h('label', { class: 'check' }, toggle, 'Show full source precision'));
  }

  /* ---------- Methods ---------- */

  function rankMethods(metric, pattern) {
    const scored = METHOD_KEYS.map((method) => ({ method, value: summarise(metric, method, pattern).mean })).filter((entry) => entry.value !== null);
    scored.forEach((entry) => { entry.rank = 1 + scored.filter((other) => other.value < entry.value - 1e-12).length; });
    return scored.sort((a, b) => a.rank - b.rank);
  }

  function metricScale(metric) {
    const values = [];
    METHOD_KEYS.forEach((method) => PATTERN_KEYS.forEach((pattern) => summarise(metric, method, pattern).people.forEach((entry) => {
      if (entry.value !== null) values.push(entry.value * METRICS[metric].factor);
    })));
    return scaleFor(values.length ? Math.max(...values) : 1);
  }

  // Match by region, mask and seed before testing both strict inequalities.
  function disagreementTable(pattern) {
    const comparisons = ['median', 'spatial'].map((key) => {
      let defined = 0;
      let lower = 0;
      let opposite = 0;
      const error = (row) => Math.abs(row.reconstructed_marker_high_access - row.true_marker_high_access);
      for (const region of regions) {
        for (const seed of seeds) {
          const ridge = find(region, pattern, seed, 'ridge');
          const other = find(region, pattern, seed, key);
          if (ridge.reconstructed_marker_high_access === null ||
              other.reconstructed_marker_high_access === null) continue;
          defined += 1;
          if (ridge.rmse_log1p >= other.rmse_log1p) continue;
          lower += 1;
          if (error(ridge) > error(other)) opposite += 1;
        }
      }
      return { key, defined, lower, opposite };
    });
    const defined = comparisons[0].defined;
    const coverage = defined === regions.length * seeds.length
      ? 'All ' + defined + ' pairs have both measurements.'
      : 'Two pairs lack reconstructed proximity for all three methods (reg019_B, seeds 101 and 107). Their intensity errors still count toward the RMSE means.';
    return h('section', { id: 'paired-counts', 'aria-live': 'polite' },
      h('h3', null, 'When lower intensity error comes with a larger proximity shift'),
      table(PATTERNS[pattern] + ' mask · matched region and seed',
        ['Ridge compared with', 'Lower RMSE', 'Lower RMSE and larger shift'],
        comparisons.map((item) => ({ cells: [
          METHODS[item.key].label, item.lower + ' of ' + item.defined, item.opposite + ' of ' + item.defined
        ] }))),
      h('p', { class: 'figure-note' }, coverage + ' Both columns use all eligible pairs. Equal RMSE cannot qualify. Equal shifts cannot count as disagreement. The same seven people contribute repeated observations.'));
  }

  function renderMethods() {
    const { metric, pattern, order } = state.methods;
    const spec = METRICS[metric];
    const ranked = order === 'ranked';
    const ranks = rankMethods(metric, pattern);
    const keys = ranked ? ranks.map((entry) => entry.method) : METHOD_KEYS;
    const scale = metricScale(metric);
    const summaries = new Map(METHOD_KEYS.map((method) => [method, summarise(metric, method, pattern)]));

    let compared = 0;
    let agreeing = 0;
    regions.forEach((region) => PATTERN_KEYS.forEach((mask) => seeds.forEach((seed) => {
      const values = trio(region, mask, seed).map((row) => (row ? row.reconstructed_marker_high_access : null));
      if (values.some((value) => value === null)) return;
      compared += 1;
      if (same(values)) agreeing += 1;
    })));

    const content = [
      figure(spec.label + ', ' + PATTERNS[pattern].toLowerCase() + ' mask', 'Mean across people with equal weight, in ' + spec.unit + '. Lower means closer to the measured values.',
        h(ranked ? 'ol' : 'ul', { class: 'plot' }, keys.map((method) => {
          const summary = summaries.get(method);
          return plotRow({
            rank: ranked ? ranks.find((entry) => entry.method === method).rank : null,
            label: METHODS[method].label,
            note: METHODS[method].note,
            value: metricText(metric, summary.mean),
            svg: track(scale, 74, (svg, y) => {
              summary.people.forEach((entry) => {
                if (entry.value === null) return;
                const x = at(scale, entry.value * spec.factor);
                svg.append(s('line', { class: 'person', x1: x, x2: x, y1: y - 11, y2: y + 11 }));
              });
              if (summary.mean !== null) svg.append(s('circle', { class: 'dot', cx: at(scale, summary.mean * spec.factor), cy: y, r: 7 }));
            })
          });
        })), axis(scale), legend([['dot', 'Equal-person mean'], ['tick', 'One patient’s mean']]))
    ];

    if (ranked) {
      const columns = [];
      Object.keys(METRICS).forEach((key) => PATTERN_KEYS.forEach((mask) => columns.push([key, mask])));
      content.push(fold('ranks', 'Ranks across every measure and mask', true,
        table('Rank by measure and mask, where 1 is the lowest error', ['Measure and mask', 'Median', 'Spatial', 'Ridge'],
          columns.map(([key, mask]) => {
            const result = rankMethods(key, mask);
            return { cells: [METRICS[key].label + ', ' + PATTERNS[mask].toLowerCase()].concat(METHOD_KEYS.map((method) => {
              const entry = result.find((item) => item.method === method);
              return entry ? String(entry.rank) : '–';
            })) };
          }))));
    }
    content.push(
      disagreementTable(pattern),
      h('p', { class: 'figure-note' }, 'All three methods give the same reconstructed proximity in ' + agreeing + ' of the ' + compared + ' region, mask and seed combinations with complete values.'),
      fold('patients', 'Table of patient means', false,
        table(spec.label + ' by patient, ' + PATTERNS[pattern].toLowerCase() + ' mask, ' + spec.unit, ['Patient', 'Median', 'Spatial', 'Ridge'],
          patients.map((id, i) => ({ cells: [person(id)].concat(METHOD_KEYS.map((method) => metricText(metric, summaries.get(method).people[i].value))) }))
            .concat({ total: true, cells: ['Mean'].concat(METHOD_KEYS.map((method) => metricText(metric, summaries.get(method).mean))) }))));
    $('methods-output').replaceChildren(...content);
  }

  /* ---------- Masks ---------- */

  function maskKey() {
    const scattered = new Set([2, 7, 11, 14, 18, 20, 25, 27, 31, 33, 38, 40, 44, 46, 49, 52, 55, 59]);
    const drawing = (isHidden) => s('svg', { viewBox: '0 0 120 74', width: 120, height: 74, 'aria-hidden': 'true', focusable: 'false' },
      Array.from({ length: 60 }, (_, i) => {
        const column = i % 10;
        const line = Math.floor(i / 10);
        return s('circle', { class: isHidden(i, column) ? 'key-hidden' : 'key-seen', cx: 6 + column * 12, cy: 7 + line * 12, r: 3.4 });
      }));
    $('masks-key').replaceChildren(
      h('div', { class: 'mask-key' },
        h('figure', null, drawing((i) => scattered.has(i)), h('figcaption', null, 'Random mask')),
        h('figure', null, drawing((i, column) => column >= 4 && column <= 6), h('figcaption', null, 'Contiguous band'))),
      h('p', { class: 'mask-note' }, 'Schematic key. Dots are symbols on a regular grid. Open dots stand for hidden values.'));
  }

  function renderMasks() {
    const { metric, method } = state.masks;
    const spec = METRICS[metric];
    const scale = metricScale(metric);
    const random = summarise(metric, method, 'random');
    const band = summarise(metric, method, 'band');
    const both = (a, b) => [hiddenText('Random '), metricText(metric, a), ' → ', hiddenText('band '), metricText(metric, b)];
    const marks = (a, b) => track(scale, 44, (svg, y) => pairMarks(svg, scale, y, a === null ? null : a * spec.factor, b === null ? null : b * spec.factor));
    const difference = (a, b) => (a === null || b === null ? NONE : signed((b - a) * spec.factor, spec.digits));
    const comparable = patients.map((id, i) => [random.people[i].value, band.people[i].value]).filter(([a, b]) => a !== null && b !== null);
    const higher = comparable.filter(([a, b]) => b > a).length;

    $('masks-output').replaceChildren(
      figure(spec.label + ' by patient', METHODS[method].label + ', in ' + spec.unit + '. Each patient value averages seeds, then regions.',
        h('ul', { class: 'plot' },
          patients.map((id, i) => plotRow({ label: person(id), value: both(random.people[i].value, band.people[i].value), svg: marks(random.people[i].value, band.people[i].value) })),
          plotRow({ total: true, label: 'Equal-person mean', value: both(random.mean, band.mean), svg: marks(random.mean, band.mean) })),
        axis(scale), legend([['ring', 'Random mask'], ['dot', 'Contiguous band']])),
      h('p', { class: 'figure-note' }, 'The band mask gives the larger value in ' + higher + ' of ' + comparable.length + ' patients for this method and measure.'),
      fold('masks', 'Table of mask comparisons', false,
        table(spec.label + ' for ' + METHODS[method].label.toLowerCase() + ', ' + spec.unit, ['Patient', 'Random', 'Band', 'Band minus random'],
          patients.map((id, i) => ({ cells: [person(id), metricText(metric, random.people[i].value), metricText(metric, band.people[i].value), difference(random.people[i].value, band.people[i].value)] }))
            .concat({ total: true, cells: ['Mean', metricText(metric, random.mean), metricText(metric, band.mean), difference(random.mean, band.mean)] }))));
  }

  /* ---------- Sensitivity ---------- */

  function renderSensitivity() {
    const { region, method, metric } = state.sensitivity;
    const spec = METRICS[metric];
    const runs = [];
    PATTERN_KEYS.forEach((pattern) => seeds.forEach((seed) => {
      const row = find(region, pattern, seed, method);
      if (row) runs.push(row);
    }));
    const landed = present(runs.map((row) => row.reconstructed_marker_high_access));
    const reported = runs.length ? runs[0].true_marker_high_access : null;

    const placement = figure('Where the mask landed', region + ', ' + METHODS[method].label.toLowerCase(),
      runs.length
        ? [h('ul', { class: 'plot' }, runs.map((row) => plotRow({
          label: (row.pattern === 'band' ? 'Band' : 'Random') + ', seed ' + row.seed,
          value: [hiddenText('Reported '), pct(row.true_marker_high_access), ' → ', hiddenText('reconstructed '), row.reconstructed_marker_high_access === null ? 'blank' : pct(row.reconstructed_marker_high_access)],
          svg: track(SHARE, 44, (svg, y) => pairMarks(svg, SHARE, y, row.true_marker_high_access, row.reconstructed_marker_high_access))
        }))), axis(SHARE), legend([['ring', 'Reported'], ['dot', 'Reconstructed']])]
        : empty('No runs for this choice', 'The data has no saved rows for this region and method.'),
      landed.length ? h('p', { class: 'figure-note' }, 'Reconstructed proximity runs from ' + pct(Math.min(...landed)) + ' to ' + pct(Math.max(...landed)) + ' across ' + plural(landed.length, 'saved mask', 'saved masks') + '. The reported value is ' + pct(reported) + '.') : null);

    const full = { random: summarise(metric, method, 'random').mean, band: summarise(metric, method, 'band').mean };
    const without = patients.length > 1 ? patients.map((id) => ({
      id,
      random: summarise(metric, method, 'random', id).mean,
      band: summarise(metric, method, 'band', id).mean
    })) : [];
    const all = present([full.random, full.band].concat(...without.map((entry) => [entry.random, entry.band]))).map((value) => value * spec.factor);
    const scale = scaleFor(all.length ? Math.max(...all) : 1);
    const marks = (entry) => track(scale, 44, (svg, y) => {
      [full.random, full.band].forEach((value) => {
        if (value !== null) svg.append(s('line', { class: 'reference', x1: at(scale, value * spec.factor), x2: at(scale, value * spec.factor), y1: 0, y2: 44 }));
      });
      if (entry.random !== null) svg.append(s('circle', { class: 'ring', cx: at(scale, entry.random * spec.factor), cy: y, r: 6.5 }));
      if (entry.band !== null) svg.append(s('circle', { class: 'dot', cx: at(scale, entry.band * spec.factor), cy: y, r: 5 }));
    });
    const values = (entry) => [hiddenText('Random '), metricText(metric, entry.random), ' / ', hiddenText('band '), metricText(metric, entry.band)];
    const usable = without.filter((entry) => entry.band !== null && full.band !== null);
    const largest = usable.length ? usable.reduce((best, entry) => (Math.abs(entry.band - full.band) > Math.abs(best.band - full.band) ? entry : best)) : null;

    const people = figure('Which patients contribute', spec.label + ' after leaving out one patient, in ' + spec.unit,
      h('ul', { class: 'plot' },
        plotRow({ total: true, label: 'All ' + patients.length + ' patients', value: values(full), svg: marks(full) }),
        without.map((entry) => plotRow({ label: 'Without ' + person(entry.id), value: values(entry), svg: marks(entry) }))),
      axis(scale), legend([['ring', 'Random mask'], ['dot', 'Contiguous band']]),
      largest ? h('p', { class: 'figure-note' }, 'Leaving out ' + person(largest.id) + ' changes the band mean most, from ' + metricText(metric, full.band) + ' to ' + metricText(metric, largest.band) + '. Dashed lines mark the means with everyone included.') : null);

    $('sensitivity-output').replaceChildren(placement, people);
  }

  /* ---------- Sources ---------- */

  function renderTrace() {
    const row = selectedRow();
    if (!row) {
      $('trace-output').replaceChildren(empty('No row selected', 'Choose a region in the rows section to trace its values.'));
      return;
    }
    const reference = CSV_PATH + (orderConfirmed ? ', line ' + lineOf.get(row) : ', ' + [row.region, row.method, row.pattern, 'seed ' + row.seed].join(', '));
    const shown = {
      patient: person(row.patient),
      method: METHODS[row.method].label,
      pattern: PATTERNS[row.pattern] + ' mask',
      rmse_log1p: row.rmse_log1p.toFixed(3) + ' log units',
      mae_log1p: row.mae_log1p.toFixed(3) + ' log units',
      marker_high_threshold_log1p: row.marker_high_threshold_log1p.toFixed(3) + ' log units',
      true_marker_high_access: 'Reported, ' + pct(row.true_marker_high_access),
      reconstructed_marker_high_access: 'Reconstructed, ' + pct(row.reconstructed_marker_high_access),
      access_absolute_error: row.access_absolute_error === null ? NONE : metricText('access_absolute_error', row.access_absolute_error, 1) + ' points',
      interval90_coverage: row.interval90_coverage === null ? NONE : pct(row.interval90_coverage)
    };
    const message = h('span', { role: 'status' });
    const copy = h('button', { type: 'button', class: 'text-button', onclick: () => {
      const done = () => { message.textContent = 'Copied'; };
      const failed = () => { message.textContent = 'Copy is unavailable here. Select the reference text instead.'; };
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(reference).then(done, failed);
      else failed();
    } }, 'Copy reference');
    $('trace-output').replaceChildren(
      h('h3', null, 'Selected row: ' + row.region + ', ' + METHODS[row.method].label.toLowerCase()),
      h('div', { class: 'trace-head' }, h('p', null, reference), h('div', { class: 'trace-copy' }, message, copy)),
      table('Source fields for the selected row', ['CSV field', 'Source value', 'Shown on this page'],
        FIELD_ORDER.map((field) => ({ cells: [h('code', null, field), row[field] === null ? 'Blank' : String(row[field]), shown[field] || 'As stored'] })),
        { hideCaption: true, cell: 'wrap', wide: true }));
  }

  function renderChecks() {
    const complete = regions.every((region) => PATTERN_KEYS.every((pattern) => SEEDS.every((seed) => trio(region, pattern, seed).every(Boolean))));
    const blanks = rows.filter((row) => row.access_absolute_error === null);
    const blankRegions = [...new Set(blanks.map((row) => row.region))];
    const mismatched = rows.filter((row) => {
      const shift = shiftOf(row);
      if (shift === null || row.access_absolute_error === null) return (shift === null) !== (row.access_absolute_error === null);
      return Math.abs(Math.abs(shift) / 100 - row.access_absolute_error) > 1e-9;
    });
    const models = new Set(rows.map((row) => row.model_sha256));
    const casesMatch = Object.values(CASES).every((item) => trio(item.region, item.pattern, item.seed).every((row) => row &&
      row.patient === item.patient && row.hidden_cells === item.hidden &&
      row.true_marker_high_access !== null && row.reconstructed_marker_high_access !== null &&
      (row.true_marker_high_access * 100).toFixed(1) === item.from.toFixed(1) &&
      (row.reconstructed_marker_high_access * 100).toFixed(1) === item.to.toFixed(1)));

    const comparisons = [];
    PATTERN_KEYS.forEach((pattern) => METHOD_KEYS.forEach((method) => {
      comparisons.push({
        pattern, method, printed: PUBLISHED[pattern][method],
        rmse: publishedOrder('rmse_log1p', method, pattern),
        shift: publishedOrder('access_absolute_error', method, pattern),
        pageRmse: summarise('rmse_log1p', method, pattern).mean,
        pageShift: summarise('access_absolute_error', method, pattern).mean
      });
    }));
    const near = (value, printed) => value !== null && Math.abs(value - printed) <= 0.000501;
    const published = comparisons.every((item) => near(item.rmse, item.printed[0]) && near(item.shift === null ? null : item.shift * 100, item.printed[1]));

    const checks = [
      [rows.length === EXPECTED_ROWS, 'Record count', rows.length + ' records loaded; the study saved ' + EXPECTED_ROWS + '.'],
      [complete, 'Complete design', regions.length + ' regions from ' + patients.length + ' patients, each with two masks, three seeds and three methods.'],
      [orderConfirmed, 'Source order', orderConfirmed ? 'Records follow the CSV sequence, so line numbers can be shown.' : 'Records differ from the CSV sequence. Line numbers are withheld.'],
      [mismatched.length === 0, 'Shift arithmetic', mismatched.length === 0 ? 'Each saved shift equals the absolute difference between its two proximity values.' : plural(mismatched.length, 'record differs', 'records differ') + ' from its two proximity values.'],
      [models.size === 1, 'Model record', models.size === 1 ? 'Every record carries the same model SHA-256.' : models.size + ' model identifiers appear in the data.'],
      [casesMatch, 'Retained cases', 'Compared with the figures written for reg070_A, seed 101, and reg070_B, seed 113.'],
      [published, 'Published averages', 'Recomputed with the study’s averaging order and compared with its six-row table.']
    ];
    $('checks-output').replaceChildren(
      h('h3', null, 'Checks on the loaded data'),
      h('ul', { class: 'checks' }, checks.map(([ok, label, detail]) => h('li', null,
        h('span', { class: 'result' + (ok ? '' : ' differs') }, ok ? 'Matches' : 'Differs'), h('span', null, label), h('span', { class: 'detail' }, detail)))),
      h('p', { class: 'figure-note muted' }, blanks.length
        ? plural(blanks.length, 'record has', 'records have') + ' a blank proximity shift, all kept as blanks. Region: ' + listText(blankRegions) + '.'
        : 'Every record has a proximity shift.'));

    const differs = comparisons.some((item) => item.shift !== null && Math.abs(item.shift - item.pageShift) > 5e-7);
    let explanation = 'Both averaging orders give the same means for the loaded data.';
    if (differs && blankRegions.length === 1 && blankRegions[0] === 'reg019_B') {
      explanation = 'This page averages seeds, then regions, then patients. The published table averages all available cases within each patient. The two differ for proximity shift under the random mask, where reg019_B has a value for one seed of three. That region carries a quarter of P10’s mean here and a tenth in the published table.';
    } else if (differs) {
      explanation = 'This page averages seeds, then regions, then patients. The published table averages all available cases within each patient. Blank values make the two orders differ.';
    }
    $('averages-output').replaceChildren(
      h('h3', null, 'Two averaging orders, side by side'),
      h('p', { class: 'averages-copy' }, explanation),
      table('Equal-person means. RMSE in log units; proximity shift in percentage points.',
        ['Mask and method', 'RMSE, published', 'RMSE, this page', 'Shift, published', 'Shift, this page'],
        comparisons.map((item) => ({ cells: [
          PATTERNS[item.pattern] + ', ' + METHODS[item.method].label.toLowerCase(),
          item.printed[0].toFixed(3), metricText('rmse_log1p', item.pageRmse, 3),
          item.printed[1].toFixed(3), metricText('access_absolute_error', item.pageShift, 3)
        ] }))));
  }

  /* ---------- Guided reading ---------- */

  const calm = window.matchMedia('(prefers-reduced-motion: reduce)');
  function goTo(id, focusId) {
    $(id).scrollIntoView({ behavior: calm.matches ? 'auto' : 'smooth', block: 'start' });
    if (focusId) $(focusId).focus({ preventScroll: true });
  }

  const STEPS = [
    { target: 'case', title: 'Start with one region', text: 'reg070_B is the second case retained in the investigation. Read the two large figures, then compare the panels: intensity error on one side, proximity on the other.',
      apply: () => { state.caseId = 'B'; } },
    { target: 'rows', title: 'Find it among the regions', text: 'The list now shows the band mask at seed 113 with ridge regression, largest shift first. The open ring is the reported value. The filled dot is the reconstruction.',
      apply: () => { Object.assign(state.rows, defaults()); state.region = 'reg070_B'; } },
    { target: 'inspector', title: 'Compare its three paired rows', text: 'Each column is one CSV row. All three share the same hidden cells, so read across to see what the choice of method changes.',
      apply: () => { Object.assign(state.rows, defaults()); state.region = 'reg070_B'; } },
    { target: 'methods', title: 'See what a rank covers', text: 'Methods are ranked here by RMSE under the band mask. Change the measure to proximity shift and check whether the order holds. The rank table shows every combination.',
      apply: () => { Object.assign(state.methods, { metric: 'rmse_log1p', pattern: 'band', order: 'ranked' }); } },
    { target: 'masks', title: 'Compare the two masks', text: 'Each line follows one patient from the random mask to the band. Look at the individual patients before the mean in the final row.',
      apply: () => { Object.assign(state.masks, { metric: 'access_absolute_error', method: 'ridge' }); } },
    { target: 'sensitivity', title: 'Move the mask, change the group', text: 'The first chart shows six masks for reg070_B. The second recalculates the average with each patient left out in turn.',
      apply: () => { Object.assign(state.sensitivity, { region: 'reg070_B', method: 'ridge', metric: 'access_absolute_error' }); } },
    { target: 'sources', title: 'Trace the value to its line', text: 'The row you selected is listed with its original field names and full stored values. The checks below it compare the loaded data with the written study.',
      apply: () => { if (!selectedRow()) { Object.assign(state.rows, defaults()); state.region = 'reg070_B'; } } }
  ];
  let step = -1;
  let guideOpener = null;

  function clearTarget() {
    document.querySelectorAll('.is-guided').forEach((node) => node.classList.remove('is-guided'));
  }
  function showStep(index) {
    step = index;
    const current = STEPS[index];
    current.apply();
    syncControls();
    renderAll();
    clearTarget();
    $(current.target).classList.add('is-guided');
    $('dock-step').textContent = 'Step ' + (index + 1) + ' of ' + STEPS.length;
    $('dock-title').textContent = current.title;
    $('dock-text').textContent = current.text;
    $('dock-back').disabled = index === 0;
    $('dock-next').textContent = index === STEPS.length - 1 ? 'Finish' : 'Next';
    $('dock').hidden = false;
    document.body.classList.add('guiding');
    goTo(current.target, 'dock-title');
  }
  function openGuide(event) {
    guideOpener = event.currentTarget.id === 'invite-start' ? $('guide-open') : event.currentTarget;
    store('fieldguide-guide', 'seen');
    $('invite').hidden = true;
    showStep(0);
  }
  function closeGuide() {
    if (step < 0) return;
    step = -1;
    $('dock').hidden = true;
    document.body.classList.remove('guiding');
    clearTarget();
    if (guideOpener) guideOpener.focus({ preventScroll: true });
  }

  $('guide-open').addEventListener('click', openGuide);
  $('invite-start').addEventListener('click', openGuide);
  $('invite-dismiss').addEventListener('click', () => {
    store('fieldguide-guide', 'seen');
    $('invite').hidden = true;
    $('main').focus({ preventScroll: true });
  });
  $('dock-close').addEventListener('click', closeGuide);
  $('dock-back').addEventListener('click', () => { if (step > 0) showStep(step - 1); });
  $('dock-next').addEventListener('click', () => { if (step === STEPS.length - 1) closeGuide(); else showStep(step + 1); });
  document.addEventListener('keydown', (event) => { if (event.key === 'Escape' && step >= 0) closeGuide(); });

  /* ---------- Printing ---------- */

  let openedForPrint = [];
  window.addEventListener('beforeprint', () => {
    openedForPrint = [...document.querySelectorAll('details:not([open])')];
    openedForPrint.forEach((node) => { node.open = true; });
  });
  window.addEventListener('afterprint', () => {
    openedForPrint.forEach((node) => { node.open = false; });
    openedForPrint = [];
  });

  /* ---------- Start ---------- */

  function renderAll() {
    renderCase();
    renderRows();
    renderMethods();
    renderMasks();
    renderSensitivity();
  }

  choice('case-controls', state, 'caseId', 'Retained case', Object.entries(CASES).map(([id, item]) => [id, item.region + ' · ' + item.tag.replace(' retained case', '')]), renderCase);

  choice('rows-controls', state.rows, 'pattern', 'Mask', patternOptions, renderRows);
  choice('rows-controls', state.rows, 'seed', 'Seed', seeds.map((seed) => [seed, String(seed)]), renderRows);
  picker('rows-controls', state.rows, 'method', 'Method', methodOptions, renderRows);
  picker('rows-controls', state.rows, 'person', 'Patient', [['all', 'All patients']].concat(patients.map((id) => [id, person(id)])), renderRows);
  picker('rows-controls', state.rows, 'min', 'Smallest shift', [[0, 'Any'], [5, '5 points'], [10, '10 points'], [15, '15 points'], [20, '20 points']], renderRows);
  picker('rows-controls', state.rows, 'sort', 'Order', [['shift', 'Largest shift'], ['region', 'Region name']], renderRows);
  $('rows-legend').append(legend([['ring', 'Reported'], ['dot', 'Reconstructed']]));

  choice('methods-controls', state.methods, 'order', 'Order', [['listed', 'Fixed order'], ['ranked', 'Ranked']], renderMethods);
  choice('methods-controls', state.methods, 'pattern', 'Mask', patternOptions, renderMethods);
  picker('methods-controls', state.methods, 'metric', 'Measure', metricOptions, renderMethods);

  picker('masks-controls', state.masks, 'metric', 'Measure', metricOptions, renderMasks);
  picker('masks-controls', state.masks, 'method', 'Method', methodOptions, renderMasks);

  picker('sensitivity-controls', state.sensitivity, 'region', 'Region, first chart', regions.map((region) => [region, region + ' · ' + person(regionPatient.get(region))]), renderSensitivity);
  picker('sensitivity-controls', state.sensitivity, 'method', 'Method, both charts', methodOptions, renderSensitivity);
  picker('sensitivity-controls', state.sensitivity, 'metric', 'Measure, second chart', metricOptions, renderSensitivity);

  const thresholds = [...new Set(rows.map((row) => row.marker_high_threshold_log1p))];
  if (thresholds.length === 1) {
    $('define-marker').textContent = 'A cell whose processed CD8 intensity reaches ' + thresholds[0].toFixed(3) + ' log units, the 90th percentile among training cells. The term describes signal strength. Cell identity and diagnosis require separate evidence.';
  }
  $('hero-meta').textContent = 'Retrospective statistical analysis · ' + plural(rows.length, 'saved summary', 'saved summaries') + ' · ' + regions.length + ' regions · ' + patients.length + ' de-identified patients';

  $('content').hidden = false;
  $('section-nav').hidden = false;
  $('guide-open').hidden = false;
  $('invite').hidden = store('fieldguide-guide') === 'seen';
  maskKey();
  syncControls();
  renderAll();
  renderChecks();

  // The content was hidden while loading, so honour a section link once it exists.
  if (location.hash.length > 1) {
    const target = $(decodeURIComponent(location.hash.slice(1)));
    if (target) target.scrollIntoView({ block: 'start' });
  }
}());
