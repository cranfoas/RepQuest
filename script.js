/*
AI Use Disclosure (script.js):
Tool(s): Claude
Purpose: Helped write this app logic (saving data, adding/editing/deleting exercises, pips, level-up, XP and streak).
Human Role: I chose the 3-session rule, reviewed and tested the behavior, and edited the code.
*/
(() => {
  'use strict';

  const GOAL = 3;                 // three performance pips toward a weight upgrade
  const KEY = 'repquest-v1';      // localStorage key
  const $ = (selector) => document.querySelector(selector);
  const uid = () => Math.random().toString(36).slice(2, 9);
  const today = () => new Date().toLocaleDateString('en-CA');
  const esc = (t) => String(t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const round = (n) => Math.round(n * 100) / 100;
  const daysAgo = (n) => new Date(Date.now() - n * 864e5).toLocaleDateString('en-CA');
  const level = () => 1 + Math.floor(state.xp / 10);
  const modal = (id) => bootstrap.Modal.getOrCreateInstance($(id));

  // ---------- Data ----------
  // past = earlier weights, oldest first. They become the lift's progress graph.
  const ex = (name, muscle, weight, step, unit, sessions, tier, goal, past = [], firstSetReps = 0) => {
    const all = [...past, weight];
    const hist = all.map((w, i) => ({ d: daysAgo((all.length - 1 - i) * 7), w }));
    return { id: uid(), name, muscle, weight, step, unit, sessions, tier, goal, hist,
      mode: 'standard', setCount: 3, sets: [], bestFirstSetReps: firstSetReps, prs: { weight: 0, reps: 0, estimated1RM: 0, volume: 0 }, logs: [] };
  };

  function seed() {
    return {
      active: 'push', xp: 64, stats: { logs: 14, ups: 19, daysMade: 0 }, ach: {},
      streak: { count: 4, last: new Date(Date.now() - 864e5).toLocaleDateString('en-CA') },
      days: [
        { id: 'push', name: 'Push Day', exercises: [
          ex('Barbell Bench Press', 'Chest', 115, 5, 'lbs', 3, 4, '3 sets of 8-10 reps with clean form', [95, 100, 105, 110], 12),
          ex('Seated Dumbbell Press', 'Shoulders', 35, 5, 'lbs', 2, 3, '3 sets of 10 reps without failure', [25, 30]),
          ex('Cable Tricep Pushdown', 'Triceps', 45, 5, 'lbs', 1, 2, '3 sets of 12 reps with full extension', [35, 40])] },
        { id: 'pull', name: 'Pull Day', exercises: [
          ex('Lat Pulldown', 'Back', 100, 10, 'lbs', 2, 5, '3 sets of 10 reps, controlled tempo', [70, 80, 90]),
          ex('Dumbbell Hammer Curls', 'Biceps', 25, 5, 'lbs', 1, 3, '3 sets of 12 reps per arm', [15, 20])] },
        { id: 'legs', name: 'Leg Day', exercises: [
          ex('Barbell Back Squat', 'Quads', 155, 10, 'lbs', 3, 6, '3 sets of 8 reps below parallel', [115, 125, 135, 145], 12)] },
        { id: 'cardio', name: 'Abs & Cardio', exercises: [
          ex('Incline Treadmill Walk', '12% incline', 20, 5, 'min', 2, 1, 'Hold 3.0 mph for 3 sessions', [10, 15])] }
      ]
    };
  }

  // A brand-new user: no exercises, no XP, no stickers, just empty days to fill
  function blank() {
    return {
      active: 'push', xp: 0, stats: { logs: 0, ups: 0, daysMade: 0 }, ach: {}, streak: { count: 0, last: null },
      days: [
        { id: 'push', name: 'Push Day', exercises: [] },
        { id: 'pull', name: 'Pull Day', exercises: [] },
        { id: 'legs', name: 'Leg Day', exercises: [] },
        { id: 'cardio', name: 'Abs & Cardio', exercises: [] }
      ]
    };
  }

  // Fills in anything an older saved version is missing
  function normalize(s) {
    s.stats = s.stats || { logs: 0, ups: 0, daysMade: 0 };
    s.ach = s.ach || {};
    s.days.forEach((d) => d.exercises.forEach((e) => {
      if (!Array.isArray(e.hist) || !e.hist.length) e.hist = [{ d: today(), w: e.weight }];
      e.mode = e.mode || 'standard';
      e.setCount = Math.min(10, Math.max(1, Number(e.setCount) || 3));
      e.prs = e.prs || { weight: 0, reps: 0, estimated1RM: 0, volume: 0 };
      e.logs = Array.isArray(e.logs) ? e.logs : [];
      e.bestFirstSetReps = Math.max(0, Number(e.bestFirstSetReps) || 0);
    }));
    return s;
  }
  let state;
  try { state = JSON.parse(localStorage.getItem(KEY)); } catch (e) { state = null; }
  state = normalize(state && Array.isArray(state.days) && state.days.length ? state : seed());
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) { /* storage blocked: app still works this visit */ } };

  const activeDay = () => state.days.find((d) => d.id === state.active) || state.days[0];
  const pipCount = (e) => e.bestFirstSetReps >= 12 ? 3 : e.bestFirstSetReps >= 10 ? 2 : e.bestFirstSetReps >= 8 ? 1 : 0;
  const isReady = (e) => pipCount(e) >= GOAL;
  let ctx = null; // the exercise a modal is working on

  // ---------- Rendering ----------
  // Step chart of every weight this lift has had (inline SVG, no chart library)
  function graphHtml(e) {
    const workoutPoints = (e.logs || []).map((log) => ({
      d: log.date,
      w: Math.max(...(log.sets || []).map((set) => Number(set.weight) || 0))
    })).filter((point) => point.w > 0);
    const h = workoutPoints.length >= 2 ? workoutPoints : e.hist;
    if (h.length < 2) return '<p class="small text-secondary-custom mb-3">Log a few workouts to build your strength history.</p>';
    const ws = h.map((p) => p.w), lo = Math.min(...ws), span = (Math.max(...ws) - lo) || 1;
    const pts = h.map((p, i) => [4 + (i / (h.length - 1)) * 232, 42 - ((p.w - lo) / span) * 34]);
    let line = `M${pts[0][0]} ${pts[0][1]}`;
    for (let i = 1; i < pts.length; i++) line += ` H${pts[i][0]} V${pts[i][1]}`;
    const last = pts[pts.length - 1];
    const text = `${ws[0]} to ${ws[ws.length - 1]} ${e.unit} · ${h.length} logged points`;
    return `<figure class="graph mb-3">
      <svg viewBox="0 0 240 50" role="img" aria-label="${text}">
        <path class="graph-area" d="${line} V48 H${pts[0][0]} Z"/>
        <path class="graph-line" d="${line}"/>
        <circle class="graph-dot" cx="${last[0]}" cy="${last[1]}" r="3.5"/>
      </svg>
      <figcaption class="small text-secondary-custom">${text}</figcaption>
    </figure>`;
  }
  function cardHtml(e) {
    const ready = isReady(e);
    const next = round(e.weight + e.step);
    const earnedPips = pipCount(e);
    const pips = Array.from({ length: GOAL }, (_, i) => `<span class="pip${i < earnedPips ? ' filled' : ''}"></span>`).join('');
    const masteryVisual = `<div class="pips" role="img" aria-label="${earnedPips} of ${GOAL} upgrade pips earned; best first set ${e.bestFirstSetReps || 0} reps">${pips}</div>`;
    const modeLabel = ({ standard: 'Rep-based', top: 'Top set + back-off', custom: 'Custom sets' })[e.mode || 'standard'];
    const pr = e.prs || {};
    const prLine = pr.weight || pr.reps
      ? `<div class="pr-strip mb-3"><span class="small fw-semibold">🏆 Personal best</span><strong>${pr.weight || 0} ${esc(e.unit)} × ${pr.reps || 0} reps</strong><span class="small text-secondary-custom">Est. 1RM: ${pr.estimated1RM || 0} ${esc(e.unit)}</span></div>`
      : `<div class="pr-strip mb-3"><span class="small fw-semibold">🏆 No PR yet</span><span class="small text-secondary-custom">Log a workout to start your records</span></div>`;
    return `<div class="col-md-6">
      <article class="card quest-card h-100${ready ? ' quest-card-ready' : ''}" data-id="${e.id}">
        <div class="card-body d-flex flex-column">
          <div class="d-flex justify-content-between align-items-start mb-2 gap-2">
            <span class="badge ${ready ? 'bg-gold text-dark fw-bold' : 'tier-badge'}">${ready ? '⭐ LEVEL UP READY' : 'Tier ' + e.tier}</span>
            <div class="d-flex align-items-center gap-2">
              <span class="text-secondary-custom small">${esc(e.muscle)}</span>
              <button type="button" class="btn btn-sm edit-btn js-edit" aria-label="Edit ${esc(e.name)}">Edit</button>
            </div>
          </div>
          <h3 class="h5 card-title fw-bold mb-2">${esc(e.name)}</h3>
          <p class="weight-display mb-2">Current: <strong>${e.weight} ${e.unit}</strong> <span class="${ready ? 'text-gold' : 'text-secondary-custom'}">→ Next: ${next} ${e.unit}</span></p>
          <p class="small text-secondary-custom mb-1">Progression: ${esc(modeLabel)} · ${e.setCount || 3} working sets</p>
          <p class="small text-secondary-custom mb-3">Quest: ${esc(e.goal)}</p>
          ${prLine}
          ${graphHtml(e)}
          <div class="mt-auto">
            <div class="d-flex justify-content-between align-items-center mb-3">
              <span class="small fw-semibold">Upgrade progress <span class="text-secondary-custom">${e.bestFirstSetReps || 0} / 12 first-set reps</span></span>
              ${masteryVisual}
            </div>
            <button type="button" class="btn w-100 ${ready ? 'btn-gold fw-bold js-upgrade' : 'btn-accent fw-semibold js-log'}">${ready ? `Claim upgrade: move to ${next} ${e.unit}` : "Log today's quest"}</button>
          </div>
        </div>
      </article>
    </div>`;
  }

  function render() {
    const day = activeDay();
    state.active = day.id;

    $('#splitTabs').innerHTML = state.days.map((d) =>
      `<li class="nav-item" role="presentation"><button type="button" class="nav-link fw-semibold px-4${d.id === day.id ? ' active' : ''}${d.exercises.some(isReady) ? ' has-ready' : ''}" role="tab" id="tab-${d.id}" aria-controls="dayPanel" aria-selected="${d.id === day.id}" data-day="${d.id}">${esc(d.name)}${d.exercises.some(isReady) ? '<span class="visually-hidden"> (level up ready)</span>' : ''}</button></li>`).join('');

    const sorted = [...day.exercises].sort((a, b) => isReady(b) - isReady(a)); // ready cards first
    $('#dayPanel').setAttribute('aria-labelledby', `tab-${day.id}`);
    $('#dayPanel').innerHTML =
      `<div class="d-flex justify-content-between align-items-center mb-3 gap-2">
         <h2 class="h5 fw-bold mb-0">${esc(day.name)}</h2>
         <div class="d-flex gap-2">
           <button type="button" class="btn btn-outline-accent btn-sm fw-semibold js-add">+ Add exercise</button>
           ${state.days.length > 1 ? '<button type="button" class="btn btn-sm edit-btn js-delday">Delete day</button>' : ''}
         </div>
       </div>` +
      (sorted.length
        ? `<div class="row g-4">${sorted.map(cardHtml).join('')}</div>`
        : `<div class="empty-state text-center p-4 p-md-5 rounded-3">
             <p class="fw-semibold mb-1">No quests on ${esc(day.name)} yet</p>
             <p class="small text-secondary-custom mb-3">Add the first lift or machine you use on this day.</p>
             <button type="button" class="btn btn-accent fw-semibold js-add">Add your first exercise</button>
           </div>`);

    const level = 1 + Math.floor(state.xp / 10);
    const into = state.xp % 10;
    $('#levelBadge').textContent = `Lv. ${level} Lifter`;
    $('#streakBadge').textContent = `🔥 ${state.streak.count}-day streak`;
    $('#xpText').textContent = `Lv. ${level} · ${into} / 10 XP`;
    $('#xpBar').style.width = `${into * 10}%`;
    $('#xpTrack').setAttribute('aria-valuenow', into);

    const ready = state.days.reduce((n, d) => n + d.exercises.filter(isReady).length, 0);
    $('#readyNote').textContent = ready ? `⭐ ${ready} level-up${ready > 1 ? 's' : ''} ready to claim` : '';
    renderPet();
  }

  // ---------- Feedback ----------
  let toastTimer;
  function toast(msg) {
    const el = $('#toast');
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), 2600);
  }

  function confetti() {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const colors = ['#fbbf24', '#10b981', '#f9fafb', '#f59e0b'];
    for (let i = 0; i < 40; i++) {
      const bit = document.createElement('span');
      bit.className = 'confetti';
      bit.style.cssText = `left:${Math.random() * 100}vw;background:${colors[i % 4]};animation-delay:${Math.random() * 0.4}s;--drift:${Math.random() * 160 - 80}px`;
      document.body.append(bit);
      setTimeout(() => bit.remove(), 2400);
    }
  }

  // Two-tap confirm so we never need a confirm() popup
  function twoTap(button, armedLabel, action) {
    if (button.dataset.armed) { action(); return; }
    const original = button.textContent;
    button.dataset.armed = '1';
    button.textContent = armedLabel;
    setTimeout(() => { if (button.isConnected) { delete button.dataset.armed; button.textContent = original; } }, 3000);
  }

  // ---------- Common exercises (picked from the "Add exercise" popup) ----------
  // [name, step, unit (default lbs), goal (default 3 sets of 10)]
  const DEFAULT_GOAL = '3 sets of 10 reps with clean form';
  const COMMON = {
    Chest: [['Barbell Bench Press', 5], ['Incline Dumbbell Press', 5], ['Chest Press Machine', 10], ['Cable Crossover', 5], ['Push-Ups', 2, 'reps', '3 sets of clean push-ups']],
    Shoulders: [['Overhead Press', 5], ['Seated Dumbbell Press', 5], ['Lateral Raise', 2.5, 'lbs', '3 sets of 12 reps, controlled'], ['Face Pull', 5, 'lbs', '3 sets of 15 reps']],
    Back: [['Lat Pulldown', 10], ['Seated Cable Row', 10], ['Barbell Row', 5, 'lbs', '3 sets of 8 reps, flat back'], ['Deadlift', 10, 'lbs', '3 sets of 5 reps, tight form'], ['Pull-Ups', 1, 'reps', '3 sets of clean pull-ups']],
    Arms: [['Cable Tricep Pushdown', 5, 'lbs', '3 sets of 12 reps, full extension'], ['Skull Crushers', 5, 'lbs', '3 sets of 10 reps'], ['Barbell Curl', 5, 'lbs', '3 sets of 10 reps, no swinging'], ['Dumbbell Hammer Curls', 5, 'lbs', '3 sets of 12 reps per arm'], ['Tricep Dips', 2, 'reps', '3 sets of clean dips']],
    Legs: [['Barbell Back Squat', 10, 'lbs', '3 sets of 8 reps below parallel'], ['Leg Press', 10], ['Romanian Deadlift', 10, 'lbs', '3 sets of 10 reps, soft knees'], ['Leg Extension', 10], ['Leg Curl', 10], ['Standing Calf Raise', 10, 'lbs', '3 sets of 15 reps']],
    'Core & Cardio': [['Cable Crunch', 5, 'lbs', '3 sets of 15 reps'], ['Hanging Leg Raise', 2, 'reps', '3 sets of clean reps'], ['Incline Treadmill Walk', 5, 'min', '20 minutes at a steady pace'], ['Stationary Bike', 5, 'min', '20 minutes at a steady pace'], ['Rowing Machine', 5, 'min', '15 minutes at a steady pace']]
  };
  let pendingPreset = null; // chosen in the picker, opened in the form once the picker has closed

  function renderPick() {
    const q = $('#pickSearch').value.trim();
    const needle = q.toLowerCase();
    let html = '';
    for (const [group, items] of Object.entries(COMMON)) {
      const hits = items.filter((i) => !needle || i[0].toLowerCase().includes(needle) || group.toLowerCase().includes(needle));
      if (hits.length) {
        html += `<h3 class="pick-group">${group}</h3><div class="pick-grid">${hits.map((i) => `<button type="button" class="pick-item" data-pick="${esc(i[0])}">${esc(i[0])}</button>`).join('')}</div>`;
      }
    }
    $('#pickList').innerHTML = html || `<p class="text-secondary-custom mb-0">Nothing matches. Use the button below to add "${esc(q)}" yourself.</p>`;
    $('#pickCustom').textContent = q && !html ? `+ Create "${q}"` : '+ Create your own';
  }

  function openPicker() {
    $('#pickSearch').value = '';
    renderPick();
    modal('#pickModal').show();
  }

  function choose(preset) {
    pendingPreset = preset;
    modal('#pickModal').hide();
  }

  $('#pickSearch').addEventListener('input', renderPick);
  $('#pickCustom').addEventListener('click', () => choose({ name: $('#pickSearch').value.trim() }));
  $('#pickModal').addEventListener('shown.bs.modal', () => $('#pickSearch').focus());
  $('#pickModal').addEventListener('hidden.bs.modal', () => {
    if (pendingPreset) { const p = pendingPreset; pendingPreset = null; openExercise(null, p); }
  });
  // Land on the weight box when a name is already filled in, so the next thing you do is enter your weight
  $('#exModal').addEventListener('shown.bs.modal', () => ($('#exName').value ? $('#exWeight') : $('#exName')).focus());

  // ---------- Exercise form ----------
  function openExercise(e, preset = {}) {
    ctx = e || null;
    $('#exModalLabel').textContent = e ? 'Edit exercise' : 'Add exercise';
    $('#exDay').innerHTML = state.days.map((d) => `<option value="${d.id}">${esc(d.name)}</option>`).join('');
    $('#exDay').value = activeDay().id;
    $('#exName').value = e ? e.name : (preset.name || '');
    $('#exMuscle').value = e ? e.muscle : (preset.muscle || '');
    $('#exWeight').value = e ? e.weight : '';
    $('#exStep').value = e ? e.step : (preset.step || 5);
    $('#exUnit').value = e ? e.unit : (preset.unit || 'lbs');
    $('#exGoal').value = e ? e.goal : (preset.goal || DEFAULT_GOAL);
    $('#exMode').value = e ? (e.mode || 'standard') : (preset.mode || 'standard');
    $('#exSetCount').value = e ? (e.setCount || 3) : (preset.setCount || 3);
    $('#exPrWeight').value = e && e.prs && e.prs.weight ? e.prs.weight : '';
    $('#exPrReps').value = e && e.prs && e.prs.reps ? e.prs.reps : '';
    const del = $('#deleteEx');
    del.hidden = !e;
    del.textContent = 'Delete exercise';
    delete del.dataset.armed;
    modal('#exModal').show();
  }

  $('#exForm').addEventListener('submit', (event) => {
    event.preventDefault();
    const data = {
      name: $('#exName').value.trim(), muscle: $('#exMuscle').value.trim() || 'General',
      weight: round(parseFloat($('#exWeight').value)), step: round(parseFloat($('#exStep').value)),
      unit: $('#exUnit').value, goal: $('#exGoal').value.trim(),
      mode: $('#exMode').value, setCount: Math.min(10, Math.max(1, parseInt($('#exSetCount').value, 10) || 3))
    };
    const manualPrWeight = Math.max(0, parseFloat($('#exPrWeight').value) || 0);
    const manualPrReps = Math.max(0, parseInt($('#exPrReps').value, 10) || 0);
    data.prs = { weight: manualPrWeight, reps: manualPrReps,
      estimated1RM: manualPrWeight && manualPrReps ? round(manualPrWeight * (1 + manualPrReps / 30)) : 0,
      volume: 0 };
    if (!data.name) return;
    const dayId = $('#exDay').value;
    if (ctx) {
      const changed = ctx.weight !== data.weight;
      const oldPr = ctx.prs || {};
      if (changed) ctx.bestFirstSetReps = 0;
      if (!manualPrWeight && !manualPrReps) data.prs = oldPr;
      else data.prs = { ...oldPr, ...data.prs, volume: oldPr.volume || 0 };
      Object.assign(ctx, data);
      if (changed) ctx.hist.push({ d: today(), w: ctx.weight });
      const from = state.days.find((d) => d.exercises.includes(ctx));
      if (from.id !== dayId) {
        from.exercises.splice(from.exercises.indexOf(ctx), 1);
        state.days.find((d) => d.id === dayId).exercises.push(ctx);
      }
      toast('Exercise updated');
    } else {
      state.days.find((d) => d.id === dayId).exercises.push({ id: uid(), sessions: 0, tier: 1, hist: [{ d: today(), w: data.weight }], logs: [], ...data });
      toast(`${data.name} added`);
    }
    state.active = dayId;
    save(); render(); checkAch();
    modal('#exModal').hide();
  });

  $('#deleteEx').addEventListener('click', (event) => {
    twoTap(event.currentTarget, 'Tap again to delete', () => {
      const from = state.days.find((d) => d.exercises.includes(ctx));
      from.exercises.splice(from.exercises.indexOf(ctx), 1);
      save(); render();
      modal('#exModal').hide();
      toast('Exercise deleted');
    });
  });

  // ---------- Custom day form ----------
  $('#dayForm').addEventListener('submit', (event) => {
    event.preventDefault();
    const name = $('#dayName').value.trim();
    if (!name) return;
    const day = { id: uid(), name, exercises: [] };
    state.days.push(day);
    state.active = day.id;
    state.stats.daysMade += 1;
    $('#dayName').value = '';
    save(); render(); checkAch();
    modal('#dayModal').hide();
  });

  // ---------- Log and upgrade ----------
  function renderLogSets(e) {
    const count = Math.min(10, Math.max(1, Number(e.setCount) || 3));
    const mode = e.mode || 'standard';
    $('#logSets').innerHTML = Array.from({ length: count }, (_, i) => {
      const suggestedWeight = mode === 'top' && i > 0 ? round(e.weight + e.step) : e.weight;
      return `<div class="log-set-row">
        <strong class="log-set-number">Set ${i + 1}</strong>
        <label class="small">Weight<input class="form-control form-control-sm js-set-weight" type="number" min="0" step="any" value="${suggestedWeight}" aria-label="Set ${i + 1} weight"></label>
        <label class="small">Reps<input class="form-control form-control-sm js-set-reps" type="number" min="0" step="1" value="10" aria-label="Set ${i + 1} reps"></label>
        <label class="small">Effort<select class="form-select form-select-sm js-set-effort" aria-label="Set ${i + 1} effort">
          <option value="2">Easy</option><option value="1" selected>Hard</option><option value="0">Failure</option>
        </select></label>
      </div>`;
    }).join('');
    $('#logFeel').value = 'clean';
  }

  $('#saveLog').addEventListener('click', () => {
    if (!ctx) return;
    const sets = [...$('#logSets').querySelectorAll('.log-set-row')].map((row) => ({
      weight: Math.max(0, parseFloat(row.querySelector('.js-set-weight').value) || 0),
      reps: Math.max(0, parseInt(row.querySelector('.js-set-reps').value, 10) || 0),
      effort: Number(row.querySelector('.js-set-effort').value)
    })).filter((set) => set.weight > 0 && set.reps > 0);
    if (!sets.length) { toast('Enter at least one completed set.'); return; }

    // Pips are universal across progression styles and use the first working set
    // at the current working weight: 8 reps = 1, 10 = 2, 12+ = 3.
    const firstSet = sets[0];
    if (firstSet.weight === Number(ctx.weight)) {
      ctx.bestFirstSetReps = Math.max(Number(ctx.bestFirstSetReps) || 0, firstSet.reps);
    }

    const date = today();
    const volume = sets.reduce((sum, set) => sum + set.weight * set.reps, 0);
    const bestSet = sets.reduce((best, set) => {
      const e1rm = set.weight * (1 + set.reps / 30);
      return !best || e1rm > best.e1rm ? { ...set, e1rm } : best;
    }, null);
    const prs = ctx.prs || { weight: 0, reps: 0, estimated1RM: 0, volume: 0 };
    const newPrs = [];
    const heaviestSet = sets.reduce((best, set) => !best || set.weight > best.weight ? set : best, null);
    if (heaviestSet && heaviestSet.weight > (prs.weight || 0)) {
      prs.weight = heaviestSet.weight;
      prs.reps = heaviestSet.reps;
      newPrs.push('weight');
    } else if (heaviestSet && heaviestSet.weight === (prs.weight || 0) && heaviestSet.reps > (prs.reps || 0)) {
      prs.reps = heaviestSet.reps;
      newPrs.push('rep');
    }
    if (bestSet && bestSet.e1rm > (prs.estimated1RM || 0)) { prs.estimated1RM = round(bestSet.e1rm); newPrs.push('estimated strength'); }
    if (volume > (prs.volume || 0)) { prs.volume = round(volume); newPrs.push('volume'); }
    ctx.prs = prs;
    ctx.logs = ctx.logs || [];
    ctx.logs.push({ date, sets, volume: round(volume) });
    if (ctx.logs.length > 100) ctx.logs.shift();

    const clean = $('#logFeel').value === 'clean';
    if (clean) {
      if ((ctx.mode || 'standard') === 'standard') ctx.sessions = Math.min((ctx.sessions || 0) + 1, GOAL);
      else ctx.sessions = (ctx.sessions || 0) + 1;
      state.xp += 1;
      state.stats.logs += 1;
    }
    const t = today(), s = state.streak;
    if (s.last !== t) {
      s.count = s.last === new Date(Date.now() - 864e5).toLocaleDateString('en-CA') ? s.count + 1 : 1;
      s.last = t;
    }
    save(); render(); checkAch(); petReact('bounce');
    toast(newPrs.length ? `🏆 New ${[...new Set(newPrs)].join(', ')} PR!` : clean ? '+1 XP · workout saved' : 'Workout saved · keep building');
  });

  $('#confirmUpgrade').addEventListener('click', () => {
    ctx.weight = round(ctx.weight + ctx.step);
    ctx.tier += 1;
    ctx.sessions = 0;
    ctx.bestFirstSetReps = 0;
    ctx.hist.push({ d: today(), w: ctx.weight });
    state.stats.ups += 1;
    state.xp += 5;
    save(); render();
    confetti();
    checkAch(); petReact('dance');
    toast(`⭐ ${ctx.name} is now ${ctx.weight} ${ctx.unit} (+5 XP)`);
  });

  // ---------- Achievements ----------
  const ACH = [
    { id: 'first', icon: '🏋️', name: 'First Rep', desc: 'Log your first clean session', test: () => state.stats.logs >= 1 },
    { id: 'five', icon: '✋', name: 'Five Alive', desc: 'Log 5 clean sessions', test: () => state.stats.logs >= 5 },
    { id: 'up', icon: '⭐', name: 'Level Up', desc: 'Claim your first upgrade', test: () => state.stats.ups >= 1 },
    { id: 'triple', icon: '🔱', name: 'Triple Threat', desc: 'Claim 3 upgrades', test: () => state.stats.ups >= 3 },
    { id: 'week', icon: '🔥', name: 'Week Warrior', desc: 'Reach a 7-day streak', test: () => state.streak.count >= 7 },
    { id: 'rising', icon: '🌟', name: 'Rising Star', desc: 'Reach level 5', test: () => level() >= 5 },
    { id: 'crown', icon: '👑', name: 'Champion', desc: 'Reach level 10', test: () => level() >= 10 },
    { id: 'collector', icon: '🧰', name: 'Iron Collector', desc: 'Track 10 exercises', test: () => state.days.reduce((n, d) => n + d.exercises.length, 0) >= 10 },
    { id: 'plate', icon: '💪', name: 'Plate Master', desc: 'Reach 200 lbs (or 90 kg) on a lift', test: () => state.days.some((d) => d.exercises.some((e) => (e.unit === 'lbs' && e.weight >= 200) || (e.unit === 'kg' && e.weight >= 90))) },
    { id: 'split', icon: '🗂️', name: 'Split Builder', desc: 'Add a custom day', test: () => state.stats.daysMade >= 1 }
  ];

  // Unlock any newly earned stickers. silent = no toast or confetti (used on load).
  function checkAch(silent) {
    const fresh = ACH.filter((a) => !state.ach[a.id] && a.test());
    if (!fresh.length) return;
    fresh.forEach((a) => { state.ach[a.id] = today(); });
    save(); renderPet();
    if (!silent) setTimeout(() => { toast(`${fresh[0].icon} Sticker unlocked: ${fresh.map((a) => a.name).join(', ')}`); confetti(); }, 1400);
  }

  function renderStickers() {
    $('#stickerCount').textContent = `${Object.keys(state.ach).length} of ${ACH.length} unlocked`;
    $('#stickerGrid').innerHTML = ACH.map((a) => {
      const got = state.ach[a.id];
      return `<li class="sticker ${got ? 'earned' : 'locked'}">
        <span class="sticker-icon" aria-hidden="true">${got ? a.icon : '🔒'}</span>
        <span class="fw-bold small">${a.name}${got ? '' : '<span class="visually-hidden"> (locked)</span>'}</span>
        <span class="small text-secondary-custom">${got ? 'Earned ' + got : a.desc}</span>
      </li>`;
    }).join('');
  }

  // ---------- Pet ----------
  const STAGES = ['Egg', 'Hatchling', 'Brawler', 'Champion'];
  const EVOLVE_AT = [3, 6, 10]; // levels where Repto evolves
  const stageNow = () => EVOLVE_AT.filter((l) => level() >= l).length;
  const moodNow = () => (!state.streak.last ? 'normal' : state.streak.last === today() ? 'happy' : state.streak.last === daysAgo(1) ? 'normal' : 'sleepy');

  function petSvg(stage, mood) {
    const ink = '#0b0d10';
    const zzz = mood === 'sleepy' ? '<text x="72" y="26" font-size="16" font-weight="700" fill="#9ca3af">z</text><text x="82" y="14" font-size="11" font-weight="700" fill="#9ca3af">z</text>' : '';
    if (stage === 0) {
      return `<svg viewBox="0 0 100 100" aria-hidden="true"><ellipse cx="50" cy="58" rx="27" ry="34" fill="#f3ead2"/><circle cx="40" cy="48" r="5" fill="#10b981" opacity=".6"/><circle cx="58" cy="68" r="6" fill="#fbbf24" opacity=".7"/><circle cx="61" cy="42" r="3.5" fill="#10b981" opacity=".6"/>${zzz}</svg>`;
    }
    const eyes = mood === 'sleepy'
      ? `<path d="M36 54h10M54 54h10" stroke="${ink}" stroke-width="3" stroke-linecap="round"/>`
      : mood === 'happy'
        ? `<path d="M36 56q5-9 10 0M54 56q5-9 10 0" fill="none" stroke="${ink}" stroke-width="3" stroke-linecap="round"/>`
        : `<circle cx="41" cy="53" r="4.5" fill="${ink}"/><circle cx="59" cy="53" r="4.5" fill="${ink}"/>`;
    const mouth = mood === 'happy'
      ? `<path d="M43 64q7 9 14 0z" fill="${ink}"/>`
      : `<path d="M45 65h10" stroke="${ink}" stroke-width="3" stroke-linecap="round"/>`;
    const big = stage >= 2;
    const body = big
      ? '<ellipse cx="50" cy="60" rx="31" ry="29" fill="#10b981"/><circle cx="17" cy="66" r="10" fill="#10b981"/><circle cx="83" cy="66" r="10" fill="#10b981"/><rect x="8" y="58" width="6" height="16" rx="2" fill="#fbbf24"/><rect x="86" y="58" width="6" height="16" rx="2" fill="#fbbf24"/>'
      : '<ellipse cx="50" cy="62" rx="27" ry="25" fill="#10b981"/>';
    const feet = '<ellipse cx="37" cy="90" rx="10" ry="5" fill="#059669"/><ellipse cx="63" cy="90" rx="10" ry="5" fill="#059669"/>';
    const belly = '<ellipse cx="50" cy="72" rx="15" ry="10" fill="#fff" opacity=".22"/>';
    const gear = stage === 3
      ? '<path d="M33 40l7-16 10 11 10-11 7 16z" fill="#fbbf24"/>'
      : stage === 2 ? '<rect x="22" y="38" width="56" height="6" rx="3" fill="#fbbf24"/>' : '';
    return `<svg viewBox="0 0 100 100" aria-hidden="true">${feet}${body}${belly}${eyes}${mouth}${gear}${zzz}</svg>`;
  }

  function renderPet() {
    const stage = stageNow(), mood = moodNow(), name = STAGES[stage];
    const ready = state.days.reduce((n, d) => n + d.exercises.filter(isReady).length, 0);
    const says = ready ? 'A lift is ready to level up. Let\'s claim it!'
      : stage === 0 && mood !== 'sleepy' ? 'Keep lifting and I will hatch soon!'
      : { happy: 'Great work today! Same time tomorrow?', normal: 'Ready when you are. Let\'s log a quest.', sleepy: 'Zzz... log a session to wake me up.' }[mood];
    const nextAt = EVOLVE_AT.find((l) => level() < l);
    const evo = nextAt ? `Evolves at Lv. ${nextAt} (${(nextAt - 1) * 10 - state.xp} XP to go)` : 'Fully evolved!';
    $('#petCard').innerHTML =
      `<div class="pet-art" id="petArt" role="img" aria-label="Repto the ${name.toLowerCase()}, feeling ${mood === 'normal' ? 'calm' : mood}">${petSvg(stage, mood)}</div>
       <div class="flex-grow-1">
         <div class="fw-bold">Repto <span class="text-secondary-custom fw-normal small">· ${name}</span></div>
         <p class="mb-1">${says}</p>
         <p class="small text-secondary-custom mb-0">${evo}</p>
       </div>
       <button type="button" class="btn btn-outline-accent btn-sm fw-semibold" data-bs-toggle="modal" data-bs-target="#stickerModal">🏅 Stickers ${Object.keys(state.ach).length}/${ACH.length}</button>`;
  }

  function petReact(kind) {
    const el = $('#petArt');
    if (!el) return;
    el.classList.remove('bounce', 'dance');
    void el.offsetWidth; // restart the animation
    el.classList.add(kind);
  }

  $('#stickerModal').addEventListener('show.bs.modal', renderStickers);

  // ---------- Click handling (cards are redrawn, so listen on the document) ----------
  document.addEventListener('click', (event) => {
    const btn = event.target.closest('button');
    if (!btn) return;
    if (btn.dataset.day) { state.active = btn.dataset.day; save(); render(); return; }
    if (btn.classList.contains('js-add')) { openPicker(); return; }
    if (btn.dataset.pick) {
      const group = Object.entries(COMMON).find(([, items]) => items.some((i) => i[0] === btn.dataset.pick));
      const i = group[1].find((item) => item[0] === btn.dataset.pick);
      choose({ name: i[0], muscle: group[0], step: i[1], unit: i[2] || 'lbs', goal: i[3] || DEFAULT_GOAL });
      return;
    }
    if (btn.classList.contains('js-delday')) {
      twoTap(btn, 'Tap again to delete', () => {
        state.days.splice(state.days.indexOf(activeDay()), 1);
        state.active = state.days[0].id;
        save(); render();
        toast('Day deleted');
      });
      return;
    }
    if (btn.id === 'freshBtn') {
      twoTap(btn, 'Tap again to erase everything', () => { state = normalize(blank()); save(); render(); toast('Fresh start! Add your first exercise.'); });
      return;
    }
    if (btn.id === 'resetBtn') {
      twoTap(btn, 'Tap again to reset', () => { state = normalize(seed()); checkAch(true); save(); render(); toast('Demo data restored'); });
      return;
    }
    const card = btn.closest('.quest-card');
    if (!card) return;
    ctx = activeDay().exercises.find((e) => e.id === card.dataset.id);
    if (btn.classList.contains('js-edit')) openExercise(ctx);
    if (btn.classList.contains('js-log')) {
      $('#logName').textContent = ctx.name;
      renderLogSets(ctx);
      modal('#logModal').show();
    }
    if (btn.classList.contains('js-upgrade')) {
      $('#upgradeText').textContent = `${ctx.name}: ${ctx.weight} ${ctx.unit} → ${round(ctx.weight + ctx.step)} ${ctx.unit}`;
      modal('#upgradeModal').show();
    }
  });

  checkAch(true);
  render();
})();
