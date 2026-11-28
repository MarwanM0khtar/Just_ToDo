/* Daily Tracker — vanilla JS, no dependencies.
   Data lives in localStorage. Progress is stored per calendar day, so a new
   day automatically starts uncompleted while history and streaks are kept. */
(() => {
  'use strict';

  /* ================= Constants ================= */
  const STORE_KEY = 'dailytracker.v1';
  const THEME_KEY = 'dailytracker.theme';
  const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const TARGET_PRESETS = [1, 3, 33, 100, 1000];
  const RING_LEN = 213.63; // 2πr for r=34
  const SAMPLES = [
    { title: 'Morning adhkar', category: 'Awrad', recur: 'daily', target: 1 },
    { title: 'Istighfar', category: 'Awrad', recur: 'daily', target: 100 },
    { title: 'Study session', category: 'Study/Dev', recur: 'daily', target: 3, note: 'Focus blocks' },
  ];

  /* ================= Small helpers ================= */
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const uid = () => Math.random().toString(36).slice(2, 8) + Date.now().toString(36);
  const fmt = (n) => Number(n).toLocaleString();
  const plural = (n, w) => `${fmt(n)} ${w}${n === 1 ? '' : 's'}`;
  const pct = (x) => (x == null ? '–' : `${Math.round(x * 100)}%`);
  const icon = (n) => `<svg class="ic" aria-hidden="true"><use href="#i-${n}"/></svg>`;

  /* ================= Dates (local device time) ================= */
  const pad = (n) => String(n).padStart(2, '0');
  const toKey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const fromKey = (k) => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d); };
  const todayKey = () => toKey(new Date());
  const shiftKey = (k, n) => { const d = fromKey(k); d.setDate(d.getDate() + n); return toKey(d); };
  const longDate = (k) => fromKey(k).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' });
  const shortDate = (k) => fromKey(k).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
  const dayRange = (a, b) => { const out = []; for (let k = a; k <= b; k = shiftKey(k, 1)) out.push(k); return out; };

  /* ================= State & storage ================= */
  let state = load();
  let view = 'today';
  let filterCat = 'all';
  let statsRange = 30; // 7 | 30 | 0 (= all time)
  let timelineLimit = 14;
  let selectedBar = null;
  let editingId = null;
  let currentDay = todayKey();

  function normalize(s) {
    return {
      profile: s && s.profile ? s.profile : null,
      items: Array.isArray(s && s.items) ? s.items : [],
      log: s && s.log && typeof s.log === 'object' ? s.log : {},
    };
  }
  function load() {
    try { const raw = localStorage.getItem(STORE_KEY); if (raw) return normalize(JSON.parse(raw)); } catch (e) { /* ignore */ }
    return normalize({});
  }
  function save() {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(state)); }
    catch (e) { toast('Could not save — storage is full or blocked'); }
  }

  /* ================= Domain: scheduling & progress ================= */
  // Is this item due on the given day?
  function scheduledOn(item, dk) {
    if (dk < item.createdAt) return false;
    if (item.archivedAt && dk >= item.archivedAt) return false;
    // One-time items stay on Today until done, then live on their completion day.
    if (item.recur === 'once') return item.doneOn ? dk === item.doneOn : dk === todayKey();
    if (item.recur === 'weekly') return (item.days || []).includes(fromKey(dk).getDay());
    return true;
  }
  const getEntry = (dk, id) => (state.log[dk] && state.log[dk][id]) || null;
  const countOf = (dk, id) => { const e = getEntry(dk, id); return e ? e.c : 0; };
  const isDone = (item, dk) => { const e = getEntry(dk, item.id); return !!e && e.c >= (e.t || item.target); };

  // Write progress for a day; the log keeps a snapshot of title/target/category for history.
  function setCount(item, dk, value) {
    const c = Math.max(0, Math.floor(value));
    if (c === 0) {
      if (state.log[dk]) {
        delete state.log[dk][item.id];
        if (!Object.keys(state.log[dk]).length) delete state.log[dk];
      }
    } else {
      (state.log[dk] = state.log[dk] || {})[item.id] = { c, t: item.target, n: item.title, g: item.category };
    }
    if (item.recur === 'once') item.doneOn = c >= item.target ? dk : (item.doneOn === dk ? null : item.doneOn);
    save();
  }

  function dayStats(dk) {
    const list = state.items.filter((i) => scheduledOn(i, dk));
    const done = list.filter((i) => isDone(i, dk)).length;
    const reps = Object.values(state.log[dk] || {}).reduce((a, e) => a + e.c, 0);
    return { dk, list, sched: list.length, done, reps, pct: list.length ? done / list.length : 0 };
  }

  function earliestKey() {
    const keys = [...state.items.map((i) => i.createdAt), ...Object.keys(state.log)].filter(Boolean).sort();
    return keys[0] || todayKey();
  }

  // Aggregate stats for the last n days (n = 0 → all time).
  function rangeStats(n) {
    const today = todayKey();
    const start = n ? shiftKey(today, -(n - 1)) : earliestKey();
    const days = dayRange(start, today).map(dayStats);
    const sched = days.reduce((a, d) => a + d.sched, 0);
    const done = days.reduce((a, d) => a + d.done, 0);
    const cats = {};
    days.forEach((d) => d.list.forEach((i) => {
      const c = (cats[i.category] = cats[i.category] || { sched: 0, done: 0 });
      c.sched++; if (isDone(i, d.dk)) c.done++;
    }));
    return { days, sched, done, rate: sched ? done / sched : null, cats };
  }

  // A "perfect day" = every item due that day was completed. Today never breaks a streak while pending.
  function streaks() {
    const today = todayKey();
    let run = 0, best = 0, perfect = 0;
    dayRange(earliestKey(), today).forEach((dk) => {
      const s = dayStats(dk);
      if (!s.sched) return;
      if (s.done === s.sched) { run++; perfect++; best = Math.max(best, run); }
      else if (dk !== today) run = 0;
    });
    return { current: run, best, perfect };
  }

  // Per-item streak of consecutive completed due-days (ending today or yesterday).
  function itemStreak(item) {
    const today = todayKey();
    let n = 0, dk = today;
    for (let i = 0; i < 400 && dk >= item.createdAt; i++, dk = shiftKey(dk, -1)) {
      if (item.recur === 'once') break;
      if (!scheduledOn(item, dk)) continue;
      if (isDone(item, dk)) n++;
      else if (dk !== today) break;
    }
    return n;
  }

  function totals() {
    let done = 0, reps = 0;
    Object.values(state.log).forEach((day) => Object.values(day).forEach((e) => { reps += e.c; if (e.c >= e.t) done++; }));
    return { done, reps };
  }

  const categories = () => [...new Set(state.items.map((i) => i.category))];
  const recurText = (i) => i.recur === 'daily' ? 'Every day' : i.recur === 'once' ? 'One-time'
    : (i.days || []).map((d) => WEEKDAYS[d]).join(', ') || 'Weekly';

  /* ================= Rendering: Today ================= */
  function cardHTML(item) {
    const dk = todayKey();
    const c = countOf(dk, item.id), t = item.target, done = c >= t, multi = t > 1;
    const st = itemStreak(item);
    return `<article class="card${done ? ' is-done' : ''}" data-id="${item.id}">
      <button class="check" type="button" data-action="toggle" aria-pressed="${done}" aria-label="${done ? 'Mark as not done' : multi ? 'Complete all' : 'Mark as done'}: ${esc(item.title)}">${icon('check')}</button>
      <div>
        <h3 class="card-title" dir="auto">${esc(item.title)}</h3>
        <p class="card-meta"><span class="tag">${esc(item.category)}</span>${done ? '<span class="badge-done">Done</span>' : ''}${st >= 2 ? `<span class="streak" title="${st}-day streak">${icon('flame')}${st}</span>` : ''}${item.note ? `<span class="note" dir="auto">${esc(item.note)}</span>` : ''}</p>
        ${multi ? `<div class="bar" role="progressbar" aria-valuemin="0" aria-valuemax="${t}" aria-valuenow="${c}"><span style="width:${Math.min(100, (c / t) * 100)}%"></span></div>` : ''}
      </div>
      ${multi ? `<div class="card-actions">
        <span class="count"><b>${fmt(c)}</b> / ${fmt(t)}</span>
        <div class="stepper">
          <button type="button" data-action="dec" aria-label="Decrease">−</button>
          ${t >= 30 ? '<button type="button" data-action="inc10" aria-label="Add 10">+10</button>' : ''}
          <button type="button" class="inc" data-action="inc" aria-label="Add 1">+1</button>
        </div></div>` : ''}
    </article>`;
  }

  function renderSummary() {
    const s = dayStats(todayKey());
    const h = new Date().getHours();
    const hello = h < 5 ? 'Good night' : h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
    const name = state.profile && state.profile.name ? `, ${state.profile.name}` : '';
    $('#today-date').textContent = longDate(todayKey());
    $('#today-greeting').textContent = `${hello}${name}`;
    const allDone = s.sched > 0 && s.done === s.sched;
    const sub = $('#today-sub');
    sub.className = 'sub' + (allDone ? ' ok' : '');
    sub.textContent = !s.sched ? 'Nothing scheduled today.' : allDone ? 'All done for today — well done!' : `${s.done} of ${s.sched} done`;
    $('#ring').classList.toggle('is-complete', allDone);
    $('#ring-fg').style.strokeDashoffset = RING_LEN * (1 - s.pct);
    $('#ring-label').textContent = s.sched ? `${s.done}/${s.sched}` : '–';
  }

  function renderToday() {
    renderSummary();
    const today = dayStats(todayKey());
    const cats = [...new Set(today.list.map((i) => i.category))];
    if (filterCat !== 'all' && !cats.includes(filterCat)) filterCat = 'all';

    $('#today-filters').innerHTML = cats.length > 1
      ? ['all', ...cats].map((c) => `<button type="button" class="chip" data-action="filter" data-cat="${esc(c)}" aria-pressed="${c === filterCat}">${c === 'all' ? 'All' : esc(c)}</button>`).join('')
      : '';

    const list = $('#today-list');
    if (!state.items.some((i) => !i.archivedAt)) {
      list.innerHTML = `<div class="empty"><h2>Nothing here yet</h2><p>Add your first wird, habit or task.</p>
        <button class="btn primary" type="button" data-action="add">${icon('plus')} Add item</button>
        <button class="btn" type="button" data-action="samples">Load examples</button></div>`;
    } else if (!today.sched) {
      list.innerHTML = '<div class="empty"><h2>Free day</h2><p>No items are scheduled for today.</p></div>';
    } else {
      list.innerHTML = today.list.filter((i) => filterCat === 'all' || i.category === filterCat).map(cardHTML).join('');
    }
  }

  // Replace one card in place (keeps focus and scroll while tapping +1).
  function updateCard(id, focusAction) {
    const item = state.items.find((i) => i.id === id);
    const old = $(`.card[data-id="${id}"]`);
    if (!item || !old) return renderToday();
    const wasDone = old.classList.contains('is-done');
    const tpl = document.createElement('template');
    tpl.innerHTML = cardHTML(item).trim();
    const fresh = tpl.content.firstElementChild;
    old.replaceWith(fresh);
    if (focusAction) { const b = $(`[data-action="${focusAction}"]`, fresh); if (b) b.focus({ preventScroll: true }); }
    if (isDone(item, todayKey()) && !wasDone) {
      fresh.classList.add('just-done');
      if (navigator.vibrate) navigator.vibrate(30);
    }
    renderSummary();
  }

  /* ================= Rendering: Items ================= */
  function renderItems() {
    const items = state.items.filter((i) => !i.archivedAt);
    $('#items-sub').textContent = items.length ? `${plural(items.length, 'item')} · tap the pencil to edit` : '';
    if (!items.length) {
      $('#items-list').innerHTML = `<div class="empty"><h2>No items yet</h2><p>Create anything you want to track.</p>
        <button class="btn primary" type="button" data-action="add">${icon('plus')} Add item</button></div>`;
      return;
    }
    $('#items-list').innerHTML = categories().filter((c) => items.some((i) => i.category === c)).map((c) =>
      `<h2 class="group-title">${esc(c)}</h2>` + items.filter((i) => i.category === c).map((i) => `
      <div class="row" data-id="${i.id}">
        <div class="row-main">
          <h3 dir="auto">${esc(i.title)}</h3>
          <p class="row-meta">${esc(recurText(i))} · target ${fmt(i.target)}${i.note ? ` · <span dir="auto">${esc(i.note)}</span>` : ''}</p>
        </div>
        <button class="icon-btn" type="button" data-action="edit" aria-label="Edit ${esc(i.title)}">${icon('edit')}</button>
        <button class="icon-btn" type="button" data-action="delete" aria-label="Delete ${esc(i.title)}">${icon('trash')}</button>
      </div>`).join('')).join('');
  }

  /* ================= Rendering: Profile ================= */
  function barCaption(dk) {
    const s = dayStats(dk);
    return `${esc(shortDate(dk))}: ${s.sched ? `${s.done} of ${s.sched} items done` : 'nothing scheduled'} · ${plural(s.reps, 'repetition')}`;
  }

  function weekChartHTML() {
    const today = todayKey();
    const days = dayRange(shiftKey(today, -6), today).map(dayStats);
    const prev = dayRange(shiftKey(today, -13), shiftKey(today, -7)).map(dayStats);
    const sum = (a, k) => a.reduce((x, d) => x + d[k], 0);
    const rate = sum(days, 'sched') ? sum(days, 'done') / sum(days, 'sched') : null;
    const prevRate = sum(prev, 'sched') ? sum(prev, 'done') / sum(prev, 'sched') : null;
    let delta = 'Not enough data to compare with last week';
    if (rate != null && prevRate != null) {
      const d = Math.round((rate - prevRate) * 100);
      delta = d === 0 ? 'Same as the previous 7 days' : `${d > 0 ? '▲' : '▼'} ${Math.abs(d)} pts vs the previous 7 days`;
    }
    selectedBar = selectedBar && days.some((d) => d.dk === selectedBar) ? selectedBar : today;
    return `<div class="panel">
      <div class="panel-head"><h2>Last 7 days</h2></div>
      <div class="big">${pct(rate)}</div>
      <p class="delta">Daily average completion · ${delta}</p>
      <div class="chart" role="group" aria-label="Completion by day">
        ${days.map((d) => `<button type="button" class="bar-col${d.sched && d.done === d.sched ? ' full' : ''}${d.dk === selectedBar ? ' sel' : ''}" data-action="bar" data-dk="${d.dk}" aria-label="${esc(barCaption(d.dk))}">
          <span class="bar-track"><span class="bar-fill" style="height:${d.sched ? Math.max(4, d.pct * 100) : 4}%"></span></span>
          <span>${WEEKDAYS[fromKey(d.dk).getDay()]}</span></button>`).join('')}
      </div>
      <p class="bar-caption" id="bar-caption">${barCaption(selectedBar)}</p>
    </div>`;
  }

  function heatmapHTML() {
    const today = todayKey();
    const start = shiftKey(today, -(7 * 11 + fromKey(today).getDay())); // grid starts on a Sunday
    let cells = '';
    for (let i = 0; i < 84; i++) {
      const dk = shiftKey(start, i);
      if (dk > today) { cells += '<i class="hm future"></i>'; continue; }
      const s = dayStats(dk);
      const cls = !s.sched ? '' : s.done === s.sched ? 'full' : s.pct >= 0.5 ? 'l2' : s.done > 0 ? 'l1' : '';
      cells += `<i class="hm ${cls}" title="${esc(shortDate(dk))}: ${s.sched ? `${s.done}/${s.sched}` : 'none'}"></i>`;
    }
    return `<div class="panel"><div class="panel-head"><h2>Consistency · 12 weeks</h2></div>
      <div class="heatmap" role="img" aria-label="Heatmap of daily completion over the last 12 weeks">${cells}</div>
      <div class="legend"><span><i class="hm"></i>None</span><span><i class="hm l1"></i>Some</span><span><i class="hm l2"></i>Most</span><span><i class="hm full"></i>All done</span></div></div>`;
  }

  function timelineHTML() {
    const keys = Object.keys(state.log).sort().reverse();
    if (!keys.length) return '<p class="muted">No activity yet. Complete something today and it will show up here.</p>';
    const today = todayKey();
    const rows = keys.slice(0, timelineLimit).map((dk) => {
      const entries = Object.entries(state.log[dk]).map(([id, e]) => ({ id, ...e }))
        .sort((a, b) => (b.c >= b.t) - (a.c >= a.t));
      const doneN = entries.filter((e) => e.c >= e.t).length;
      const reps = entries.reduce((a, e) => a + e.c, 0);
      const total = Math.max(dayStats(dk).sched, doneN);
      const sentence = doneN
        ? `On ${esc(longDate(dk))}, you completed ${plural(doneN, 'item')} and counted ${plural(reps, 'repetition')}.`
        : `On ${esc(longDate(dk))}, you made progress on ${plural(entries.length, 'item')} (${plural(reps, 'repetition')}) without finishing any.`;
      return `<details class="day${doneN === total ? ' all-done' : ''}">
        <summary><span>${esc(shortDate(dk))}${dk === today ? ' · Today' : ''}</span><span class="day-sum">${doneN}/${total} done</span></summary>
        <p class="day-sentence">${sentence}</p>
        <ul>${entries.map((e) => {
          const item = state.items.find((i) => i.id === e.id);
          return `<li class="${e.c >= e.t ? 'done' : ''}"><span class="dot">${e.c >= e.t ? icon('check') : ''}</span><span dir="auto">${esc(e.n || (item && item.title) || 'Item')}</span><span>${e.t > 1 ? `${fmt(e.c)}/${fmt(e.t)}` : e.c >= e.t ? 'Done' : ''}</span></li>`;
        }).join('')}</ul></details>`;
    }).join('');
    return rows + (keys.length > timelineLimit ? '<button class="btn small" type="button" data-action="more-days" style="margin-top:10px">Show older days</button>' : '');
  }

  function renderProfile() {
    const p = state.profile || { name: 'You' };
    const rs = rangeStats(statsRange), st = streaks(), tot = totals();
    const rangeLabel = statsRange === 7 ? 'last 7 days' : statsRange === 30 ? 'last 30 days' : 'all time';
    const cats = Object.entries(rs.cats).sort((a, b) => b[1].sched - a[1].sched);
    $('#profile-root').innerHTML = `
      <div class="profile-head">
        <div class="avatar" aria-hidden="true">${esc([...(p.name || '?')][0].toUpperCase())}</div>
        <div>
          <h1 dir="auto">${esc(p.name)}</h1>
          <p class="sub" dir="auto">${p.motto ? esc(p.motto) : `Tracking since ${esc(shortDate(p.createdAt || earliestKey()))}`}</p>
        </div>
        <button class="btn small" type="button" data-action="edit-profile">Edit</button>
      </div>

      <div class="panel">
        <div class="panel-head"><h2>Overview</h2>
          <div class="segmented" role="group" aria-label="Range">
            ${[[7, '7d'], [30, '30d'], [0, 'All']].map(([v, l]) => `<label><input type="radio" name="range" value="${v}" data-action="range" ${v === statsRange ? 'checked' : ''}><span>${l}</span></label>`).join('')}
          </div>
        </div>
        <div class="stats">
          <div class="stat"><b>${pct(rs.rate)}</b><span>Completion rate · ${rangeLabel}</span></div>
          <div class="stat"><b>${fmt(tot.done)}</b><span>Items accomplished</span></div>
          <div class="stat"><b>${fmt(tot.reps)}</b><span>Repetitions counted</span></div>
          <div class="stat"><b>${icon('flame')} ${st.current}</b><span>Current streak (days)</span></div>
          <div class="stat"><b>${st.best}</b><span>Best streak</span></div>
          <div class="stat"><b>${st.perfect}</b><span>Perfect days</span></div>
        </div>
      </div>

      ${weekChartHTML()}

      <div class="panel"><div class="panel-head"><h2>By category · ${rangeLabel}</h2></div>
        ${cats.length ? cats.map(([c, v]) => `<div class="cat-row${v.done === v.sched ? ' full' : ''}">
          <div class="cat-top"><span dir="auto">${esc(c)}</span><span>${v.done}/${v.sched} · ${pct(v.done / v.sched)}</span></div>
          <div class="bar"><span style="width:${(v.done / v.sched) * 100}%"></span></div></div>`).join('') : '<p class="muted">No data for this range yet.</p>'}
      </div>

      ${heatmapHTML()}

      <div class="panel"><div class="panel-head"><h2>Activity log</h2></div>${timelineHTML()}</div>

      <div class="panel"><div class="panel-head"><h2>Your data</h2></div>
        <p class="muted" style="margin-bottom:12px;font-size:.9rem">Stored only in this browser. Export a backup now and then.</p>
        <div class="data-actions">
          <button class="btn small" type="button" data-action="export">${icon('download')} Export</button>
          <button class="btn small" type="button" data-action="import">${icon('upload')} Import</button>
          <button class="btn small danger" type="button" data-action="reset-all">Erase everything</button>
        </div>
      </div>`;
  }

  /* ================= Chrome: views, theme, toast ================= */
  const VIEWS = ['today', 'items', 'profile'];

  function render() {
    $$('.view').forEach((v) => { v.hidden = v.dataset.view !== view; });
    $$('[data-nav]').forEach((a) => (a.dataset.nav === view ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current')));
    $('#fab').hidden = view === 'profile';
    $('#category-list').innerHTML = categories().map((c) => `<option value="${esc(c)}">`).join('');
    updateThemeIcon();
    if (view === 'today') renderToday();
    else if (view === 'items') renderItems();
    else renderProfile();
  }

  function route() {
    const v = location.hash.slice(1);
    view = VIEWS.includes(v) ? v : 'today';
    render();
    window.scrollTo(0, 0);
  }

  const currentTheme = () => document.documentElement.dataset.theme || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
  function updateThemeIcon() {
    $('#theme-icon').setAttribute('href', currentTheme() === 'dark' ? '#i-sun' : '#i-moon');
  }
  function toggleTheme() {
    const next = currentTheme() === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = next;
    try { localStorage.setItem(THEME_KEY, next); } catch (e) { /* ignore */ }
    updateThemeIcon();
  }

  let toastTimer;
  function toast(msg) {
    const el = $('#toast');
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), 2600);
  }

  /* ================= Item dialog ================= */
  const itemDialog = $('#item-dialog');
  const itemForm = $('#item-form');

  function syncWeekdayField() {
    $('#weekday-field').hidden = itemForm.elements.recur.value !== 'weekly';
  }

  function openItemDialog(item) {
    editingId = item ? item.id : null;
    $('#item-dialog-title').textContent = item ? 'Edit item' : 'New item';
    $('#delete-btn').hidden = !item;
    const f = itemForm.elements;
    f.title.value = item ? item.title : '';
    f.note.value = item ? item.note || '' : '';
    f.category.value = item ? item.category : (categories()[0] || '');
    f.recur.value = item ? item.recur : 'daily';
    f.target.value = item ? item.target : 1;
    const days = item && item.recur === 'weekly' ? item.days : [new Date().getDay()];
    $$('input[name="day"]', itemForm).forEach((c) => { c.checked = days.includes(Number(c.value)); });
    syncWeekdayField();
    itemDialog.showModal();
    f.title.focus();
  }

  function saveItem(e) {
    e.preventDefault();
    const f = new FormData(itemForm);
    const title = String(f.get('title')).trim();
    if (!title) return toast('Please enter a title');
    const recur = f.get('recur');
    const days = f.getAll('day').map(Number).sort();
    if (recur === 'weekly' && !days.length) return toast('Pick at least one weekday');
    const data = {
      title,
      note: String(f.get('note')).trim(),
      category: String(f.get('category')).trim() || 'General',
      recur,
      days: recur === 'weekly' ? days : [],
      target: Math.min(1000000, Math.max(1, parseInt(f.get('target'), 10) || 1)),
    };
    if (editingId) {
      const item = state.items.find((i) => i.id === editingId);
      Object.assign(item, data);
      if (recur !== 'once') item.doneOn = null;
      const c = countOf(todayKey(), item.id);
      if (c > 0) setCount(item, todayKey(), c); // refresh today's snapshot + one-time status
    } else {
      state.items.push({ id: uid(), createdAt: todayKey(), archivedAt: null, doneOn: null, ...data });
    }
    save();
    itemDialog.close();
    render();
    toast(editingId ? 'Item updated' : 'Item added');
  }

  function deleteItem(id) {
    const item = state.items.find((i) => i.id === id);
    if (!item) return;
    const hasHistory = Object.values(state.log).some((d) => d[id]);
    if (!confirm(`Delete "${item.title}"?${hasHistory ? '\nIts past activity stays in your history.' : ''}`)) return;
    if (hasHistory) item.archivedAt = todayKey(); // keep history, stop scheduling
    else state.items = state.items.filter((i) => i.id !== id);
    save();
    if (itemDialog.open) itemDialog.close();
    render();
    toast('Item deleted');
  }

  /* ================= Profile dialog ================= */
  const profileDialog = $('#profile-dialog');
  const profileForm = $('#profile-form');

  function openProfileDialog(firstRun) {
    const p = state.profile || {};
    $('#profile-dialog-title').textContent = firstRun ? 'Welcome' : 'Edit profile';
    $('#profile-lead').hidden = !firstRun;
    $('#profile-submit').textContent = firstRun ? 'Get started' : 'Save';
    $('#skip-btn').hidden = !firstRun;
    $('#profile-cancel').hidden = firstRun;
    profileForm.elements.name.value = p.name || '';
    profileForm.elements.motto.value = p.motto || '';
    profileDialog.dataset.first = firstRun ? '1' : '';
    profileDialog.showModal();
    profileForm.elements.name.focus();
  }

  function saveProfile(e) {
    e.preventDefault();
    const f = profileForm.elements;
    state.profile = {
      name: f.name.value.trim() || 'Friend',
      motto: f.motto.value.trim(),
      createdAt: (state.profile && state.profile.createdAt) || todayKey(),
    };
    save();
    profileDialog.close();
    render();
  }

  /* ================= Data tools ================= */
  function exportData() {
    const blob = new Blob([JSON.stringify({ app: 'daily-tracker', version: 1, exportedAt: new Date().toISOString(), state }, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `daily-tracker-backup-${todayKey()}.json`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  function importData(file) {
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(reader.result);
        const incoming = normalize(parsed.state || parsed);
        if (!confirm('Replace all current data with this backup?')) return;
        state = incoming; save(); render(); toast('Backup imported');
      } catch (err) { toast('That file is not a valid backup'); }
    };
    reader.readAsText(file);
  }

  /* ================= Events ================= */
  const actions = {
    theme: toggleTheme,
    add: () => openItemDialog(null),
    'close-dialog': (el) => el.closest('dialog').close(),
    'delete-item': () => deleteItem(editingId),
    'skip-profile': () => { state.profile = { name: 'Friend', motto: '', createdAt: todayKey() }; save(); profileDialog.close(); render(); },
    samples: () => { SAMPLES.forEach((s) => state.items.push({ id: uid(), createdAt: todayKey(), archivedAt: null, doneOn: null, note: '', days: [], ...s })); save(); render(); },
    filter: (el) => { filterCat = el.dataset.cat; renderToday(); },
    edit: (el) => openItemDialog(state.items.find((i) => i.id === el.closest('[data-id]').dataset.id)),
    delete: (el) => deleteItem(el.closest('[data-id]').dataset.id),
    'edit-profile': () => openProfileDialog(false),
    range: (el) => { statsRange = Number(el.value); renderProfile(); },
    bar: (el) => {
      selectedBar = el.dataset.dk;
      $$('.bar-col').forEach((b) => b.classList.toggle('sel', b === el));
      $('#bar-caption').innerHTML = barCaption(selectedBar);
    },
    'more-days': () => { timelineLimit += 14; renderProfile(); },
    export: exportData,
    import: () => $('#import-file').click(),
    'reset-all': () => {
      if (!confirm('Erase all items, history and your profile from this browser?')) return;
      state = normalize({}); save(); render(); openProfileDialog(true);
    },
  };

  // Counter buttons on cards
  const cardActions = {
    toggle: (item, c) => (c >= item.target ? 0 : item.target),
    inc: (item, c) => c + 1,
    inc10: (item, c) => c + 10,
    dec: (item, c) => c - 1,
  };

  document.addEventListener('click', (e) => {
    const el = e.target.closest('[data-action]');
    if (!el) return;
    const name = el.dataset.action;
    if (cardActions[name]) {
      const card = el.closest('.card');
      const item = card && state.items.find((i) => i.id === card.dataset.id);
      if (!item) return;
      setCount(item, todayKey(), cardActions[name](item, countOf(todayKey(), item.id)));
      updateCard(item.id, name === 'toggle' ? 'toggle' : name);
    } else if (actions[name] && name !== 'range') {
      actions[name](el);
    }
  });
  document.addEventListener('change', (e) => {
    if (e.target.matches('[data-action="range"]')) actions.range(e.target);
  });

  itemForm.addEventListener('submit', saveItem);
  profileForm.addEventListener('submit', saveProfile);
  itemForm.addEventListener('change', (e) => { if (e.target.name === 'recur') syncWeekdayField(); });
  $('#target-chips').addEventListener('click', (e) => {
    const b = e.target.closest('[data-target]');
    if (b) itemForm.elements.target.value = b.dataset.target;
  });
  $('#import-file').addEventListener('change', (e) => { if (e.target.files[0]) importData(e.target.files[0]); e.target.value = ''; });

  // Click on the dialog backdrop closes it (except the first-run welcome)
  [itemDialog, profileDialog].forEach((d) => d.addEventListener('click', (e) => {
    if (e.target === d && !d.dataset.first) d.close();
  }));
  profileDialog.addEventListener('cancel', (e) => { if (profileDialog.dataset.first) e.preventDefault(); });

  /* ================= Daily reset engine & sync ================= */
  // Progress is keyed by date, so "reset" = the new day has no entries yet.
  // We only need to notice the date change and re-render (works across midnight, sleep, tab restore).
  function checkRollover() {
    const t = todayKey();
    if (t === currentDay) return;
    currentDay = t;
    selectedBar = null;
    render();
    toast('New day — your recurring items are fresh');
  }
  setInterval(checkRollover, 30000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) checkRollover(); });
  window.addEventListener('focus', checkRollover);

  // Keep multiple tabs in sync
  window.addEventListener('storage', (e) => { if (e.key === STORE_KEY) { state = load(); render(); } });
  window.addEventListener('hashchange', route);

  /* ================= Init ================= */
  $('#weekdays').innerHTML = WEEKDAYS.map((d, i) => `<label><input type="checkbox" name="day" value="${i}"><span>${d}</span></label>`).join('');
  $('#target-chips').innerHTML = TARGET_PRESETS.map((n) => `<button type="button" class="chip" data-target="${n}">${fmt(n)}</button>`).join('');
  route();
  if (!state.profile) openProfileDialog(true);
})();
