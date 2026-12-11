'use strict';
/* =====================================================================
   Screens and clicks. Every change goes through act():
   reload the latest data → apply the change → run() → save → reload.
   ===================================================================== */

let STORE = null; // the store (demo or SharePoint)
const ui = { shots: {}, view: 'mytasks', openTask: null, openFac: null, openGroup: null, answer: null, sel: new Set(), busy: false, errors: [], forWho: null, trackerFilter: 'active', q: '', outFilter: 'active', dropped: [],
  allF: { lead: '', who: '', fac: '', corp: '' }, myF: { fac: '', corp: '', by: 'fac' }, doneSort: { k: 'on', dir: -1 }, doneAll: false,
  an: { tab: 'overview', lead: '', corp: null, step: null } };
const $ = s => document.querySelector(s);
const me = () => st.me.email;
const meName = () => st.me.name;
function toast(t, ms) { document.querySelectorAll('.toast').forEach(x => x.remove()); const el = document.createElement('div'); el.className = 'toast'; el.textContent = t; document.body.appendChild(el); setTimeout(() => el.remove(), ms || 3200); }
function setStatus(t, bad) { const e = $('#status'); if (e) { e.textContent = t; e.className = 'status' + (bad ? ' bad' : ''); } }

// ---------- start ----------
async function boot() {
  const demo = /[?&]demo\b/.test(location.search) || !CFG.clientId;
  STORE = demo ? DemoStore() : SPStore();
  try {
    const ok = await STORE.init();
    if (ok === false) return; // gone to the Microsoft sign-in page
    if (STORE.needsSetup) return renderSetup();
    // the first load includes archived rows, so completed facilities archived by older versions come back (run() un-archives them)
    await STORE.load({ archived: true });
    await settle();
    if (demo) { ui.view = 'new'; }
    readLink();
    render();
    if (!demo) setInterval(poll, 90 * 1000);
  } catch (e) { fatal(e); }
}
function fatal(e) {
  console.error(e);
  if (e.noAccess) {
    $('#sub').textContent = 'No access yet';
    $('#main').innerHTML = `<div class="center card"><h1>You don't have access yet</h1><p>You're signed in as <b>${esc(e.who || 'your Microsoft account')}</b>. The app keeps its data on the Chicago Transitions SharePoint site, and this account isn't a member of it yet.</p><p>Ask Raizy to add you. Once she does, refresh this page.</p><p class="meta">Signed in with the wrong account? <button class="linkish" id="signout_na" style="background:none;border:0;padding:0">Sign out</button> and sign in with your @gentell.com email.</p><button class="btn pri" onclick="location.reload()">Refresh</button></div>`;
    const so = document.getElementById('signout_na'); if (so) so.onclick = () => STORE.signOut();
    return;
  }
  $('#sub').textContent = 'Problem';
  $('#main').innerHTML = `<div class="center card"><h1>Something went wrong</h1><p class="err">${esc(e.message || e)}</p><p class="meta">Refresh the page. If it keeps happening, send Raizy a screenshot of this.</p><button class="btn pri" onclick="location.reload()">Refresh</button></div>`;
}
function renderSetup() {
  $('#sub').textContent = 'First-time setup';
  $('#main').innerHTML = `<div class="center card"><h1>Set up the lists</h1><p>The app didn't find its 4 SharePoint lists on <b>${esc(CFG.siteUrl)}</b>. Click below to create them (CT Data, CT Outbox, CT Inbox, CT Numbers). It takes about a minute and only happens once.</p><div id="setup_msg"></div><button class="btn pri" id="do_setup">Create the lists</button></div>`;
  $('#do_setup').onclick = async () => {
    $('#do_setup').disabled = true; $('#setup_msg').innerHTML = '<p class="meta">Creating…</p>';
    try { await STORE.setup(); location.reload(); }
    catch (e) { $('#setup_msg').innerHTML = `<p class="err">${esc(e.message)}</p><p class="meta">Most likely you're not an owner of the SharePoint site, or IT hasn't approved the app yet.</p>`; $('#do_setup').disabled = false; }
  };
}
// run the rules and save until nothing else changes.
// After a save the screen already matches what was saved, so it only loads again when it might not
// (a row someone else created at the same moment, a failed write, an email the flow already sent).
async function settle() {
  for (let i = 0; i < 3; i++) {
    run();
    const r = await STORE.save();
    if (!r.ok) { ui.errors = r.errors; break; }
    if (STORE.mode === 'demo' || !r.wrote) break;
    if (r.reload) await STORE.load();
  }
}
// the button that was clicked shows a spinner until the save is done (render() swaps it out afterwards)
let pressedBtn = null;
document.addEventListener('click', e => { const b = e.target.closest && e.target.closest('button'); pressedBtn = b && !b.closest('.seg') ? b : null; }, true);
document.addEventListener('submit', e => { pressedBtn = e.submitter || (e.target.querySelector && e.target.querySelector('button[type=submit]')) || null; }, true);
function btnLoading(b, on, label) {
  if (!b) return;
  if (on) { if (!b.dataset.label) b.dataset.label = b.innerHTML; b.classList.add('loading'); b.disabled = true; b.setAttribute('aria-busy', 'true'); b.innerHTML = '<span class="spin" aria-hidden="true"></span>' + esc(label || 'Saving…'); }
  else if (b.isConnected && b.dataset.label) { b.innerHTML = b.dataset.label; delete b.dataset.label; b.classList.remove('loading'); b.disabled = false; b.removeAttribute('aria-busy'); }
}
async function act(fn, okMsg) {
  if (ui.busy) { toast('Still saving the last change…'); return false; }
  ui.busy = true; setStatus('Saving…');
  const btn = pressedBtn && pressedBtn.isConnected ? pressedBtn : null; pressedBtn = null;
  btnLoading(btn, true);
  try { return await act2(fn, okMsg); } finally { btnLoading(btn, false); }
}
async function act2(fn, okMsg) {
  try {
    await STORE.load();
    const before = new Set(st.mails.map(m => m.key));
    const r = await fn();
    if (r === false) { ui.busy = false; setStatus(''); return false; }
    ui.errors = [];
    await settle();
    ui.busy = false;
    setStatus(ui.errors.length ? 'Not saved' : 'Saved', !!ui.errors.length);
    render();
    // a holiday: say so when this click made emails that wait for the next business day
    const hol = holidayName(st.today), held = hol && !ui.errors.length ? st.mails.filter(m => !before.has(m.key) && heldKeys.has(m.key) && m.status === 'Queued') : [];
    if (held.length) toast((okMsg ? okMsg + '. ' : '') + 'Today is ' + hol + ': ' + (held.length === 1 ? 'the email' : held.length + ' emails') + ' to people who aren\'t transition leads will go out ' + fmt(held[0].day) + ' at 8 am Eastern.', 8000);
    else if (okMsg && !ui.errors.length) toast(okMsg);
    return true;
  } catch (e) {
    ui.busy = false; console.error(e);
    ui.errors = [e.message || String(e)]; setStatus('Not saved', true);
    try { await STORE.load(); } catch (_) { }
    render(); return false;
  }
}
const bkCount = () => { const c = $('#bk_count'); if (c) c.textContent = ui.sel.size + ' selected'; const a = $('#bk_all'), boxes = [...document.querySelectorAll('[data-selfac]')]; if (a) a.checked = boxes.length > 0 && boxes.every(x => x.checked); };
async function poll() {
  if (ui.busy || document.visibilityState !== 'visible' || ui.openWork || ui.openTask || ui.openFac || ui.openGroup || ui.openNf || ui.next || ['new', 'nfnew', 'bulkct', 'bulknf', 'settings'].includes(ui.view)) return;
  const a = document.activeElement; if (a && a.dataset && a.dataset.leadnote) return; // typing notes on the tracker
  if ([...document.querySelectorAll('#bkbox input, #bkbox select')].some(x => x.value)) return;
  if ([...document.querySelectorAll('[data-cprice]')].some(x => x.value !== x.dataset.saved)) return; // price table typed on Tracker → Corporates, not saved yet // something typed into "Change selected"
  try { ui.busy = true; await STORE.load({ full: true }); await settle(); ui.busy = false; render(); } catch (e) { ui.busy = false; console.error(e); }
}
function readLink() {
  const q = new URLSearchParams(location.search);
  if (q.get('task')) { const t = taskByKey(q.get('task')); if (t) { ui.openTask = t.key; ui.answer = q.get('answer'); } else toast('That task isn\'t open anymore.'); }
  if (q.get('fac')) { const f = facById(+q.get('fac')); if (f) ui.openFac = f.id; }
  if (q.get('view')) ui.view = q.get('view');
  if (q.toString() && STORE.mode !== 'demo') history.replaceState(null, '', location.pathname);
}

// ---------- lists used on screens ----------
const forWho = () => ui.forWho || me();
function openTasksFor(who) { return st.tasks.filter(t => t.assignee === who && !done(t) && !t.archived && !(t.fac && facById(t.fac) && facById(t.fac).hold)); }
// corporate tasks first (Nov 18 2026), then high importance, then by due date
const isCorpTask = t => !!t && !t.fac && !t.nf;
const urg = t => [isWaiting(t) ? 1 : 0, isCorpTask(t) ? 0 : 1, isHighTask(t) ? 0 : 1, t.due];
const cmp = (a, b) => { const x = urg(a), y = urg(b); return x[0] - y[0] || x[1] - y[1] || x[2] - y[2] || (x[3] < y[3] ? -1 : x[3] > y[3] ? 1 : 0); };
const HIGH_PILL = '<span class="pill p-high" title="The Brightree report is done. Schedule as soon as possible, before the last delivery dates change.">High importance</span>';
// facility page: where the provider + eSign info stands
function esStatus(f) {
  if (f.esignDone) return 'In the portal ' + fmtS(f.esignDone) + (f.esignDoneBy ? ' <span class="meta">(' + esc(f.esignDoneBy) + ')</span>' : '');
  if (f.esignGot) { const t = tasksOf(f, 'ESIGN_PORTAL').find(x => !done(x)); return 'Received ' + fmtS(f.esignGot) + ' <span class="meta">' + (t ? '(task: ' + esc(nameOf(t.assignee)) + ')' : esPsDone(f) ? '' : '(goes on the portal setup task)') + '</span>'; }
  if (f.esignAsk) return 'Asked ' + esc(esGreet()) + ' ' + fmtS(f.esignAsk) + (f.esignRound ? ' <span class="meta">(asked again ' + fmtS(f.esignRoundFrom) + ')</span>' : '');
  return f.complete ? '-' : '<span class="meta">Not asked yet</span>';
}
function waitingOn(f) {
  if (f.hold) return ['On hold'];
  if (f.complete) return [];
  const g = G(f), w = [];
  st.tasks.filter(t => !t.fac && f.group && lc(t.group) === lc(f.group) && !done(t)).forEach(t => w.push(taskTitle(t) + ' (' + nameOf(t.assignee) + ')'));
  if (hasPrice(g) && !f.inPortal && !fTask(f, 'PORTAL_ADD')) w.push('Add to Brightree (' + roleName('portal') + ')');
  if (ctlNeeded(f)) w.push('Gentell WC Transition Lead (' + roleName('rules') + ', "Pick the reps")');
  if (f.email1 && !f.email2 && noticeWaitsContacts(f)) w.push('Contacts, before the transfer notice to the facility goes out');
  if (f.email3 && !f.e3Done && !f.e3Reply && !schedIn(f)) w.push('Reply to the contacts request (' + (e3Names(f).join(' / ') || 'wound rep / regional') + ')');
  if (f.email2 && !done(fTask(f, 'GDD'))) w.push('GDD answer (' + roleName('gdd') + ')');
  if (f.esignAsk && !f.esignGot && !f.esignDone) w.push('Provider and eSign info (' + esGreet() + ')');
  if (!f.esignAsk && !f.esignGot && !f.esignDone && !esTo().length) w.push('Provider and eSign info: no email in Settings ("Provider and eSign info")');
  return w;
}
// by = 'fac' (a block per facility; corporate tasks get their own block) or 'corp' (a block per corporate)
// facOk(f): which facilities to list under allFacs (the ones with nothing to do right now)
function groupedTasks(ts, showWho, allFacs, facOk, by) {
  if (by === 'corp') return corpBlocks(ts, showWho);
  const g = {}; ts.forEach(t => { const k = t.fac ? 'f' + t.fac : t.nf ? 'n' + t.nf : 'g' + t.group; (g[k] = g[k] || []).push(t); });
  const blocks = Object.entries(g).map(([k, arr]) => [k, arr.sort(cmp)]).sort((a, b) => cmp(a[1][0], b[1][0]));
  let html = blocks.map(([k, arr]) => blockHtml(k, arr, showWho)).join('');
  if (allFacs) html += st.facs.filter(f => !f.complete && !f.archived && !g['f' + f.id] && (!facOk || facOk(f))).map(f => { const [s2, c2] = stageOf(f); const w = waitingOn(f); return `<div class="fgroup"><div class="fhead"><b class="linkish" data-fac="${f.id}">${esc(facName(f))}</b><span class="meta">${esc(f.group)}</span><span class="pill ${c2}">${s2}</span></div>${chiTag(f)}<div class="instr">Nothing to do on this facility right now.${w.length ? ' Waiting on: ' + w.map(esc).join(' · ') : ''}</div></div>`; }).join('');
  return html;
}
const corpKey = t => { const f = t.fac ? facById(t.fac) : null, n = t.nf ? nfById(t.nf) : null; return lc(f ? (f.group || '__nocorp') : n ? (n.group || '__nocorp') : t.group); };
// a corporate key's name: the app's corporate, or as typed on a new facility
const corpLabel = k => k === '__nocorp' ? 'No corporate yet' : grp(k) ? grp(k).name : ((nfs().find(n => lc(n.group) === k) || {}).group || k);
function corpBlocks(ts, showWho) {
  const g = {}; ts.forEach(t => { const k = corpKey(t); (g[k] = g[k] || []).push(t); });
  return Object.entries(g).map(([k, arr]) => [k, arr.sort(cmp)]).sort((a, b) => cmp(a[1][0], b[1][0])).map(([k, arr]) => {
    const name = corpLabel(k), nf = new Set(arr.filter(t => t.fac || t.nf).map(t => t.fac ? 'f' + t.fac : 'n' + t.nf)).size;
    return `<div class="fgroup"><div class="fhead"><b>${esc(name)}</b><span class="meta">${nf ? nf + ' facilit' + (nf > 1 ? 'ies' : 'y') : 'whole corporate'}</span><span class="meta" style="margin-left:auto">${arr.length} task${arr.length > 1 ? 's' : ''}</span></div>${arr.map(t => taskLine(t, showWho, true)).join('')}</div>`;
  }).join('');
}
// the transition lead(s) running a task: the facility's, or for a corporate task the corporate's and its facilities'
function taskLeads(t) {
  if (t.nf) { const n = nfById(t.nf); return n && n.lead ? [n.lead] : []; }
  if (t.fac) { const f = facById(t.fac); return f ? [amOf(f)] : []; }
  const g = grp(t.group); return [...new Set([g && g.am, ...(g ? facsOfGroup(g.name).map(amOf) : [])].filter(Boolean))];
}
// "Send reminder" (transition leads and admins), on "All open tasks" and in the task. Never 2 reminders within 24 hours.
const mayRemind = t => (isAm(me()) || isAdmin(me())) && t.assignee && t.assignee !== me() && !done(t) && !isWaiting(t);
// contacts request: the same "Remind" for transition leads and admins, as a follow-up on the email thread (Nov 18 2026)
const mayRemindE3 = f => !!f && (isAm(me()) || isAdmin(me())) && e3Chasing(f);
const e3RemindLink = f => mayRemindE3(f) && canRemindE3(f) ? `<button class="wremind" data-e3remind="${f.id}" title="Email ${esc(e3Names(f).join(' and ') || 'the wound rep and regional')} a follow-up on the contacts request now" aria-label="Send a follow-up on the contacts request">Remind</button>` : '';
function e3RemInfo(f) {
  if (!e3Chasing(f)) return '';
  const l = lastE3Rem(f), nx = e3Rems(f).find(m => m.status === 'Queued' && remAt(m) > nowMs());
  return `<div class="meta">${l ? 'Last follow-up ' + esc(whenET(remAt(l))) + '.' : 'No follow-up yet.'}${nx ? ' Next automatic one ' + esc(whenET(remAt(nx))) + '.' : ''}</div>`;
}
function e3RemindBtn(f) {
  if (!mayRemindE3(f)) return '';
  if (canRemindE3(f)) return `<button class="btn sm" data-e3remind="${f.id}" title="Emails ${esc(e3Names(f).join(' and ') || 'the wound rep and regional')} a follow-up on the contacts request now">Contacts: send reminder</button>`;
  return '';
}
function remindBtn(t) {
  if (!mayRemind(t)) return '';
  if (canRemind(t)) return `<button class="btn sm remind" data-remind="${esc(t.key)}" title="Emails ${esc(nameOf(t.assignee))} a reminder now">Send reminder</button>`;
  const l = lastReminder(t);
  return `<div class="remind-wait" title="Next reminder possible ${esc(whenET(nextReminderAt(t)))}">Reminded ${l ? esc(whenET(remAt(l))) : ''}</div>`;
}
const facLink = f => `<a class="linkish faclink" href="?${STORE && STORE.mode === 'demo' ? 'demo&' : ''}fac=${f.id}" data-facpage="${f.id}">Facility page</a>`;
function blockHtml(k, arr, showWho) {
  if (k[0] === 'n') { const n = nfById(+k.slice(1)), [s1, c1] = n ? nfStage(n) : ['', '']; return `<div class="fgroup"><div class="fhead"><b ${n ? `class="linkish" data-nf="${n.id}"` : ''}>${esc(n ? n.name : 'New facility')}</b><span class="meta">${esc(n ? n.group : '')}</span><span class="pill p-req">New facility</span>${s1 ? `<span class="pill ${c1}">${s1}</span>` : ''}<span class="meta" style="margin-left:auto">${arr.length} task${arr.length > 1 ? 's' : ''}</span></div>${arr.map(t => taskLine(t, showWho)).join('')}</div>`; }
  const f = k[0] === 'f' ? facById(+k.slice(1)) : null; const [s, c] = f ? stageOf(f) : ['Corporate task', 'p-req'];
  const w = f ? waitingOn(f) : [];
  return `<div class="fgroup"><div class="fhead"><b ${f ? `class="linkish" data-fac="${f.id}"` : ''}>${esc(f ? facName(f) : (arr[0].group === '__nocorp' ? 'No corporate yet' : arr[0].group))}</b>${f ? chiTag(f) : ''}<span class="meta">${f ? esc(f.group || 'corporate not known yet') : 'whole corporate'}</span><span class="pill ${c}">${s}</span>${f && atRisk(f) ? '<span class="pill p-risk">At risk</span>' : ''}<span class="meta" style="margin-left:auto">${arr.length} task${arr.length > 1 ? 's' : ''}</span></div>${arr.map(t => taskLine(t, showWho)).join('')}${w.length ? `<div class="meta" style="padding-left:4px">Also waiting on: ${w.map(esc).join(' · ')}</div>` : ''}</div>`;
}
function taskLine(t, showWho, showFac) {
  const f = t.fac ? facById(t.fac) : null, wait = isWaiting(t), over = !wait && st.today > t.due;
 const nfr = t.nf ? nfById(t.nf) : null;
 const where = f ? (showFac ? esc(facName(f)) + (chiName(f) ? ' (Chicago: ' + esc(f.name) + ')' : '') : esc(f.group)) : nfr ? (showFac ? esc(nfr.name) : esc(nfr.group)) + ' · new facility' : esc(t.group === '__nocorp' ? '' : (showFac ? 'Whole corporate' : t.group));
  return `<div class="task ${wait ? 'wait' : ''} ${over ? 'over' : ''}" data-task="${esc(t.key)}" tabindex="0"><div style="min-width:0"><div class="t">${esc(taskTitle(t))}</div>${t.type === 'PUMPS' ? `<div class="m pumprule">${esc(PUMP_RULE)}</div>` : ''}${noteMark(t)}<div class="m">${where}${showWho ? ' · <b>' + esc(nameOf(t.assignee)) + '</b>' : ''}${f ? ' · ' + facLink(f) : ''}</div></div><div class="r">${isHighTask(t) ? HIGH_PILL : ''}${wait ? '<span class="pill p-chi">Starts ' + fmtS(t.opensOn) + '</span>' : over ? '<span class="pill p-hold">Overdue</span>' : ''}<div>Due ${fmtS(t.due)}</div>${showWho ? remindBtn(t) : ''}</div></div>`;
}

// ---------- page ----------
function render() {
  const admin = isAdmin(me()), demo = STORE.mode === 'demo';
  $('#sub').textContent = demo ? 'Demo · nothing is sent · today ' + fmt(st.today) : meName();
  $('#topctl').innerHTML = (demo ? `<label for="who">Viewing as</label><select id="who">${sortedPeople().map(p => `<option value="${esc(lc(p.email))}" ${lc(p.email) === me() ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select><span class="day">${fmt(st.today)}</span><button class="btn" id="nextDay" title="Moves the demo to the next business day. Scheduled emails go out.">Next business day ▸</button><button class="btn" id="reset">Reset demo</button>` : '') + `<span class="status" id="status"></span>${demo ? '' : '<button class="btn sm" id="refresh" title="Get the latest">↻ Refresh</button><button class="btn sm" id="signout">Sign out</button>'}`;
  // banners
  const b = [];
  if (ui.errors.length) b.push(`<div class="banner bad"><b>Not saved.</b> ${ui.errors.map(esc).join(' · ')} <button class="linkish" id="reload">Reload and try again</button></div>`);
  if (STORE.warning) b.push(`<div class="banner warn">${esc(STORE.warning)}</div>`);
  const probs = settingsProblems();
  if (probs.length) b.push(`<div class="banner warn"><b>Setup isn't finished.</b> ${admin ? 'Open <button class="linkish" data-view="settings">Settings</button>: ' + probs.map(esc).join(' ') : 'Raizy is still filling in Settings, so emails may not go out yet.'}</div>`);
  const failed = st.mails.filter(m => m.status === 'Failed').length;
  if (failed && admin) b.push(`<div class="banner bad"><b>${failed} email${failed > 1 ? 's' : ''} failed.</b> <button class="linkish" data-view="outbox" data-outfilter="Failed">Open the Outbox</button> to see why and retry.</div>`);
  $('#banners').innerHTML = b.join('');
  // nav
  const mine = openTasksFor(forWho()).filter(t => !isWaiting(t)).length;
  const open = st.tasks.filter(t => !done(t) && !t.archived && !isWaiting(t)).length;
  const nav = [['mytasks', typeof workOn === 'function' && workOn() && isAm(forWho()) ? 'My work' : 'My tasks', mine], ['tracker', 'Tracker', st.facs.filter(f => !f.complete).length], ['nftracker', 'New facilities tracker', nfs().filter(n => !n.scheduled && !n.deleted).length], ['all', 'All open tasks', open], ['groups', 'Corporates', Object.keys(st.groups).length], ['analytics', 'Analytics', ''], ['sep'], ['inbox', 'Mailbox', st.inbox.length], ['outbox', 'Outbox', st.mails.filter(m => m.status === 'Queued').length || ''], ...(admin ? [['settings', 'Settings', '']] : []), ['sep'], ['new', '+ New transition request', ''], ['nfnew', '+ New facility scheduling request', '']];
  $('#nav').innerHTML = nav.map(n => n[0] === 'sep' ? '<div class="sep"></div>' : `<button class="${ui.view === n[0] ? 'on' : ''}" data-view="${n[0]}"><span>${n[1]}</span><span class="count">${n[2]}</span></button>`).join('');
  const m = $('#main');
  if (ui.view === 'mytasks' && typeof workOn === 'function' && workOn()) { m.innerHTML = workHtml(); setTimeout(maybeIntro, 50); }
  else if (ui.view === 'mytasks') {
    const all = openTasksFor(forWho()).filter(t => !isWaiting(t)), F = ui.myF; // tasks that haven't started yet only show on the facility page
    const ts = all.filter(t => (!F.fac || t.fac === +F.fac) && (!F.corp || corpKey(t) === F.corp));
    const who = admin && !demo ? `<label class="meta" for="forwho">Show tasks for</label><select id="forwho">${[...new Set([me(), ...sortedPeople().map(p => lc(p.email)).filter(Boolean)])].map(e => `<option value="${esc(e)}" ${e === forWho() ? 'selected' : ''}>${esc(nameOf(e))}${e === me() ? ' (me)' : ''}</option>`).join('')}</select>` : '';
    const flt = `<div class="filters">${who}${facSel('mt_fac', all, F.fac)}${corpSel('mt_corp', all, F.corp)}<span class="meta" style="margin-left:6px">Group by</span><div class="seg" role="group">${[['fac', 'Facility'], ['corp', 'Corporate']].map(([v, l]) => `<button type="button" class="segb ${F.by === v ? 'on' : ''}" data-mtby="${v}" aria-pressed="${F.by === v}">${l}</button>`).join('')}</div>${F.fac || F.corp ? '<button class="btn sm" data-clearf="my">Clear filters</button>' : ''}</div>`;
    m.innerHTML = `<h1>My tasks</h1><p class="sub">${forWho() === me() ? 'Your' : esc(nameOf(forWho())) + '\'s'} open tasks, grouped by ${F.by === 'corp' ? 'corporate' : 'facility'}, most urgent first. Click one to do it. Each one also came by email. Tasks that haven't started yet are on the facility page.</p>${flt}<div class="list">${groupedTasks(ts, false, false, null, F.by) || `<div class="empty">${all.length ? 'No tasks match these filters.' : 'Nothing to do right now.'}</div>`}</div>`;
  } else if (ui.view === 'all') {
    const all = st.tasks.filter(t => !done(t) && !t.archived && !isWaiting(t) && !(t.fac && facById(t.fac) && facById(t.fac).hold)), F = ui.allF;
    const ts = all.filter(t => (!F.who || t.assignee === F.who) && (!F.lead || taskLeads(t).includes(F.lead)) && (!F.fac || t.fac === +F.fac) && (!F.corp || corpKey(t) === F.corp));
    // facilities with nothing to do: only when no person filter is set (they have no tasks for anyone)
    const facOk = F.who ? () => false : f => (!F.lead || amOf(f) === F.lead) && (!F.fac || f.id === +F.fac) && (!F.corp || lc(f.group || '__nocorp') === F.corp);
    const leads = [...new Set([...all.flatMap(taskLeads), ...st.facs.filter(f => !f.complete && !f.archived).map(amOf)].filter(Boolean))].sort((a, b) => nameOf(a).localeCompare(nameOf(b)));
    const whos = [...new Set(all.map(t => t.assignee).filter(Boolean))].sort((a, b) => nameOf(a).localeCompare(nameOf(b)));
    const open = st.facs.filter(f => !f.complete && !f.archived && !f.hold);
    const flt = `<div class="filters"><select id="at_lead" aria-label="Transition lead"><option value="">All transition leads</option>${leads.map(e => `<option value="${esc(e)}" ${e === F.lead ? 'selected' : ''}>${esc(nameOf(e))}</option>`).join('')}</select><select id="at_who" aria-label="Assigned to"><option value="">Anyone's tasks</option>${whos.map(e => `<option value="${esc(e)}" ${e === F.who ? 'selected' : ''}>${esc(nameOf(e))}${e === me() ? ' (me)' : ''}</option>`).join('')}</select>${facSel('at_fac', all, F.fac, open)}${corpSel('at_corp', all, F.corp, open)}${F.lead || F.who || F.fac || F.corp ? '<button class="btn sm" data-clearf="all">Clear filters</button>' : ''}<span class="meta">${ts.length} of ${all.length} tasks</span></div>`;
    if (lookOn()) m.innerHTML = allLookHtml(all, ts, flt, facOk); else
    m.innerHTML = `<h1>All open tasks</h1><p class="sub">Anyone can open anyone's task and finish it. The app records who actually did it, and the person it was assigned to gets an FYI email. "Transition lead" shows every task on the facilities they run, whoever it's assigned to. Tasks that haven't started yet are on the facility page.</p>${flt}<div class="list">${groupedTasks(ts, true, true, facOk) || '<div class="empty">No open tasks match.</div>'}</div>${doneTable()}`;
  } else if (ui.view === 'analytics') { m.innerHTML = analyticsHtml(); analyticsAfter();
  } else if (ui.view === 'tracker') m.innerHTML = trackerHtml();
  else if (ui.view === 'groups') m.innerHTML = lookOn() ? groupsLookHtml() : groupsHtml();
  else if (ui.view === 'inbox') m.innerHTML = inboxHtml();
  else if (ui.view === 'outbox') m.innerHTML = outboxHtml();
  else if (ui.view === 'settings') m.innerHTML = admin ? settingsHtml() : '<div class="empty">Only admins can change settings.</div>';
  else if (ui.view === 'new') { m.innerHTML = requestHtml(); corpInfo(); redrawPrice(); }
  else if (ui.view === 'nftracker') m.innerHTML = nfTrackerHtml();
  else if (ui.view === 'bulkct' || ui.view === 'bulknf') m.innerHTML = bulkHtml(ui.view === 'bulkct' ? 'ct' : 'nf');
  else if (ui.view === 'nfnew') { m.innerHTML = nfRequestHtml(); nfPreview('nf_'); }
  renderLayer();
  syncRepLocks();
}
// filter dropdowns: facilities / corporates that have tasks in the list (plus any extra facilities passed in)
function facSel(id, ts, v, extra) {
  const ids = [...new Set([...ts.map(t => t.fac).filter(Boolean), ...(extra || []).map(f => f.id)])].map(facById).filter(Boolean).sort((a, b) => facName(a).localeCompare(facName(b)));
  return `<select id="${id}" aria-label="Facility"><option value="">All facilities</option>${ids.map(f => `<option value="${f.id}" ${String(f.id) === String(v) ? 'selected' : ''}>${esc(facName(f))}</option>`).join('')}</select>`;
}
function corpSel(id, ts, v, extra) {
  const ks = [...new Set([...ts.map(corpKey), ...(extra || []).map(f => lc(f.group || '__nocorp'))])].filter(Boolean);
  const label = corpLabel;
  return `<select id="${id}" aria-label="Corporate"><option value="">All corporates</option>${ks.sort((a, b) => label(a).localeCompare(label(b))).map(k => `<option value="${esc(k)}" ${k === v ? 'selected' : ''}>${esc(label(k))}</option>`).join('')}</select>`;
}
// sortable by task, assigned to, done by, date; newest first by default
const DONE_COLS = [['task', 'Task', t => taskTitle(t)], ['fac', 'Facility', t => { const f = t.fac && facById(t.fac), n = t.nf && nfById(t.nf); return f ? facName(f) : n ? n.name : ''; }], ['who', 'Assigned to', t => nameOf(t.assignee)], ['by', 'Done by', t => t.doneByName || nameOf(t.doneBy)], ['on', 'On', t => t.doneOn || '']];
function doneTable() {
  const all = st.tasks.filter(t => t.status === 'Done' && !t.archived);
  if (!all.length) return '';
  const S = ui.doneSort, col = DONE_COLS.find(c => c[0] === S.k) || DONE_COLS[4], idx = new Map(st.tasks.map((t, i) => [t, i]));
  const ts = all.slice().sort((a, b) => { const x = col[2](a), y = col[2](b); return (x < y ? -1 : x > y ? 1 : 0) * S.dir || (b.doneOn || '').localeCompare(a.doneOn || '') || idx.get(b) - idx.get(a); });
  const shown = ui.doneAll ? ts : ts.slice(0, 25);
  const th = ([k, l]) => `<th aria-sort="${S.k === k ? (S.dir > 0 ? 'ascending' : 'descending') : 'none'}">${k === 'fac' ? l : `<button class="thsort" data-donesort="${k}">${l}${S.k === k ? (S.dir > 0 ? ' ▲' : ' ▼') : ''}</button>`}</th>`;
  return `<h2>Recently done <span class="meta">${all.length}</span></h2><div class="tablewrap"><table><tr>${DONE_COLS.map(th).join('')}</tr>${shown.map(t => { const f = t.fac && facById(t.fac); const nd = t.nf && nfById(t.nf); return `<tr class="click" data-task="${esc(t.key)}"><td>${esc(taskTitle(t))}</td><td>${f ? facLink(f).replace('Facility page', esc(facName(f))) + chiTag(f) : nd ? esc(nd.name) + ' <span class="meta">(new facility)</span>' : '<span class="meta">' + esc(t.group === '__nocorp' ? '' : t.group) + '</span>'}</td><td>${esc(nameOf(t.assignee))}</td><td>${t.doneBy !== t.assignee ? '<b>' + esc(t.doneByName || nameOf(t.doneBy)) + '</b>' : esc(t.doneByName || nameOf(t.doneBy))}</td><td class="num">${fmtS(t.doneOn)}</td></tr>`; }).join('')}</table></div>${ts.length > 25 ? `<div style="margin-top:8px"><button class="btn sm" data-doneall>${ui.doneAll ? 'Show the latest 25' : 'Show all ' + ts.length}</button></div>` : ''}`;
}
// tracker: "Facilities" (rows per facility) or "Corporates" (corporate-level info, price table edited right in the row), Dec 9 2026
const trkSwitch = () => `<div class="row" style="margin-bottom:10px;gap:6px" role="tablist">${[['fac', 'Facilities'], ['corp', 'Corporates']].map(([v, l]) => `<button class="btn sm ${(ui.trkMode || 'fac') === v ? 'pri' : ''}" data-trkmode="${v}" role="tab" aria-selected="${(ui.trkMode || 'fac') === v}">${l}</button>`).join('')}</div>`;
function trackerCorpHtml() {
  const q = lc(ui.q);
  const gs = Object.values(st.groups).filter(g => facsOfGroup(g.name).some(f => !f.deleted)).filter(g => !q || lc(g.name + ' ' + facsOfGroup(g.name).map(f => facName(f) + ' ' + f.name).join(' ')).includes(q)).sort((a, b) => a.name.localeCompare(b.name));
  const row = g => {
    const fs = facsOfGroup(g.name).filter(f => !f.deleted), open = fs.filter(f => !f.complete), set = portalSetFacs(g).length, pt = st.tasks.find(t => t.type === 'PRICE' && !t.fac && lc(t.group) === lc(g.name) && !done(t));
    const cov = covKnown(g) ? AREAS.map(a => a + ': ' + g.cov[a]).join('; ') : '<span class="meta">missing</span>';
    return `<tr data-corprow="${esc(g.name)}"><td><b>${esc(g.name)}</b>${g.standalone ? ' <span class="tag">no corporate</span>' : ''}</td><td title="${esc(fs.map(facName).join(', '))}">${fs.length} <span class="meta">(${open.length} open)</span></td>
      <td style="min-width:240px"><div class="row" style="gap:6px;flex-wrap:nowrap"><input type="text" data-cprice="${esc(g.name)}" value="${esc(g.price || '')}" data-saved="${esc(g.price || '')}" placeholder="${(g.existing || g.oldPrice) && !g.price ? 'In the portal already' : 'Not picked yet'}" aria-label="Price table for ${esc(g.name)}"><button class="btn sm" data-cpsave="${esc(g.name)}">Save</button></div>
      <div class="meta" style="margin-top:3px">For all ${fs.length} facilit${fs.length === 1 ? 'y' : 'ies'} in this corporate${g.priceAuto ? '. Default (areas of care)' : ''}${pt ? '. Waiting on ' + esc(nameOf(pt.assignee)) : ''}${set ? '. ' + set + ' set up in the portal: changing it gives the transition lead an "Update the portal" task' : ''}.</div></td>
      <td class="meta" style="max-width:260px">${cov}</td><td>${esc(nameOf(g.am)) || '<span class="meta">-</span>'}</td><td>${esc(g.emr) || '<span class="meta">none yet</span>'}</td><td><button class="btn sm" data-editgrp="${esc(g.name)}">Edit corporate</button></td></tr>`;
  };
  return `<h1>Tracker</h1><p class="sub">Corporate info is the same for every facility in the corporate. Change the price table right here and click Save: every facility in that corporate uses it. "Edit corporate" changes everything else (rep rule, areas of care, contacts).</p>${trkSwitch()}
  <div class="filters"><input type="text" id="tq" placeholder="Search corporate or facility" value="${esc(ui.q)}"></div>
  <div id="cp_err"></div><div class="tablewrap"><table><tr><th>Corporate</th><th>Facilities</th><th>Price table</th><th>Areas of care</th><th>Transition lead</th><th>EMR login</th><th></th></tr>${gs.map(row).join('') || '<tr><td colspan="7" class="meta">No corporates here.</td></tr>'}</table></div>`;
}
function trackerHtml() {
  if (ui.trkMode === 'corp') return trackerCorpHtml();
  const q = lc(ui.q), F = ui.trackerFilter;
  const fs = st.facs.filter(f => !f.deleted && (F === 'all' || (F === 'active' && !f.complete && !f.hold) || (F === 'complete' && f.complete) || (F === 'hold' && f.hold)) && (!q || lc(facName(f) + ' ' + f.name + ' ' + f.group + ' CT-' + pad(f.id)).includes(q)));
  const R = peopleOpts(repList()), A = peopleOpts(amList());
  return `<h1>Tracker</h1><p class="sub">Replaces both Chicago tabs on the sheet. Click a row for the facility page; "Edit details" opens it with every detail ready to change. Type in "Transition lead notes" right here: it saves when you click out of the box. Tick rows to change reps, leads, the wound rep / regional or the stage for all of them at once.</p>
  ${trkSwitch()}
  <div class="filters"><input type="text" id="tq" placeholder="Search facility, corporate, CT number" value="${esc(ui.q)}">${[['active', 'Active'], ['hold', 'On hold'], ['complete', 'Complete'], ['all', 'All']].map(([v, l]) => `<button class="btn sm ${F === v ? 'pri' : ''}" data-tfilter="${v}">${l}</button>`).join('')}<button class="btn sm" id="csv">Download as Excel (CSV)</button></div>
  <details class="card bulk" id="bkbox" ${ui.bkOpen ? 'open' : ''} style="padding:10px"><summary><b>Change selected</b> <span class="meta" id="bk_count">${ui.sel.size} selected</span>${tip('Tick rows below (or the box at the top of the list to tick everything shown), fill only what should change, then "Apply to selected". Blank boxes aren\'t changed. Works like "Edit details" on each facility: a new transition lead gets an email, an intake rep changed after the handoff email tells the transition lead to send a correction, and picking the wound rep and regional closes an open FastCare task.')}</summary>
    <div class="row" style="margin-top:8px">${fld('Intake rep', sel('bk_rep', R, '', true))}${fld('Clinical rep', sel('bk_clin', [['__same', 'Same as intake rep'], ...R], '', true))}${fld('Account manager', sel('bk_acct', R, '', true))}${fld('Transition lead', sel('bk_am', A, '', true))}${fld('Marketing rep', mktSel('bk_mkt', '', 'Select…').replace('</select>', '<option value="__none">None (clear it)</option></select>'))}</div>
    <div class="row">${fld('Gentell WC Transition Lead', ctlPick('bk_ctl', null))}${fld('Wound and Product Specialist', personPick('bk_w', null))}${fld('Regional Manager', personPick('bk_r', null))}</div>
    <div id="bk_err"></div><div class="row" style="align-items:center"><button class="btn sm pri" id="bk_go">Apply to selected</button><span class="meta" style="margin-left:auto">Stage</span><select id="bk_hold" style="width:auto"><option value="">Stage…</option><option>On hold</option><option>Take off hold</option></select><button class="btn sm" id="bk_hgo">Apply</button></div></details>
  <div class="tablewrap"><table><tr><th><input type="checkbox" id="bk_all" aria-label="Select all shown" ${fs.length && fs.every(f => ui.sel.has(f.id)) ? 'checked' : ''}></th><th>CT</th><th>Facility</th><th>Corporate</th><th>Stage</th><th>Intake rep</th><th>Account manager</th><th>Transition lead</th><th>Gentell WC Transition Lead</th><th>First DOS</th><th>Ordering</th><th>Delivery</th><th>Transition lead notes</th></tr>${fs.map(f => { const [s, c] = stageOf(f); return `<tr class="click" data-fac="${f.id}"><td><input type="checkbox" data-selfac="${f.id}" ${ui.sel.has(f.id) ? 'checked' : ''} aria-label="select"></td><td class="num">${pad(f.id)}</td><td><b>${esc(facName(f))}</b>${chiTag(f)}<div><button class="linkish sm-link" data-editfac="${f.id}">Edit details</button></div></td><td>${esc(f.group)}</td><td><span class="pill ${c}">${s}</span>${atRisk(f) ? ' <span class="pill p-risk">At risk</span>' : ''}</td><td>${esc(nameOf(f.rep)) || autoRepTxt(f) || '<span class="meta">none</span>'}</td><td>${esc(nameOf(acctOf(f)))}</td><td>${esc(nameOf(amOf(f)))}</td><td>${ctlSet(f) ? esc(ctlShow(f)) : ctlNeeded(f) ? '<span class="meta">not picked</span>' : ''}</td><td class="num">${f.dates ? fmtS(f.dates.dos) : ''}</td><td class="num">${f.dates ? fmtS(f.dates.ord) : ''}</td><td class="num">${f.dates ? fmtS(f.dates.del) : ''}</td><td class="notecell">${noteBox(f, 'tr')}</td></tr>`; }).join('') || '<tr><td colspan="13" class="meta">No facilities here.</td></tr>'}</table></div>`;
}
// transition lead notes: always editable (tracker, facility page, and every task assigned to the transition lead). Saves on blur or "Save notes".
// notes show on a task when it's for the facility's transition lead or anyone ticked "Transition lead"
const leadTaskNotes = (t, f) => !!f && (t.assignee === amOf(f) || isAm(t.assignee));
function noteBox(f, where) {
  const by = f.leadNotesBy ? `<div class="meta notemeta">Last changed by ${esc(f.leadNotesBy)} ${fmtS(f.leadNotesOn)}</div>` : '';
  if (where === 'tr') return `<textarea class="leadnote" data-leadnote="${f.id}" aria-label="Transition lead notes for ${esc(facName(f))}" placeholder="Add a note">${esc(f.leadNotes || '')}</textarea>`;
  return `<div class="card leadnotebox" id="lnbox_${where}"><b>Transition lead notes</b>${tip('The same notes as on the tracker. Anyone can read them; the transition lead keeps them up to date.')}<textarea id="ln_${where}" data-leadnote-f="${f.id}" data-saved="${esc(f.leadNotes || '')}" placeholder="No notes yet. Add anything the team should know about this transition.">${esc(f.leadNotes || '')}</textarea>${by}<div class="row" style="margin-top:6px;align-items:center"><button type="button" class="btn sm pri" data-savenote="${f.id}" data-notebox="ln_${where}">Save notes</button><span class="meta lnunsaved" hidden>Not saved yet: click Save notes.</span></div></div>`;
}
async function saveNote(id, val) {
  return act(() => { const f = facById(id); if (!f || (f.leadNotes || '') === val) return false; f.leadNotes = val; f.leadNotesBy = meName(); f.leadNotesOn = st.today; }, 'Notes saved');
}
function trackerCsv() {
  const rows = [['CT', 'Facility (portal)', 'Chicago name', 'Corporate', 'Stage', 'Intake rep', 'Clinical rep', 'Account manager', 'Marketing rep', 'Transition lead', 'Gentell WC Transition Lead', 'First DOS', 'Ordering', 'Delivery', 'Chicago handoff email', 'Email to Gentell WC Transition Lead', 'Transfer notice to facility', 'Contacts request', 'Contacts done', 'GDD', 'Requested', 'Transition lead notes']];
  st.facs.forEach(f => rows.push(['CT-' + pad(f.id), facName(f), f.name, f.group, stageOf(f)[0], nameOf(f.rep), nameOf(f.clin), nameOf(acctOf(f)), mktName(mktOf(f)), nameOf(amOf(f)), ctlShow(f), f.dates ? fmtS(f.dates.dos) : '', f.dates ? fmtS(f.dates.ord) : '', f.dates ? fmtS(f.dates.del) : '', fmtS(f.email1), fmtS(f.e1b), fmtS(f.email2), fmtS(f.email3), fmtS(f.e3Done), f.gdd ? f.gdd + (f.gddWh ? ' (' + f.gddWh + ')' : '') : '', fmtS(f.requested), f.leadNotes || '']));
  const csv = rows.map(r => r.map(x => '"' + String(x ?? '').replace(/"/g, '""') + '"').join(',')).join('\r\n');
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv' })); a.download = 'Chicago transitions ' + st.today + '.csv'; a.click();
}
function groupsHtml() {
  const gs = Object.values(st.groups).sort((a, b) => a.name.localeCompare(b.name));
  return `<h1>Corporates</h1><p class="sub">Corporate info is entered once. Every facility under it picks it up. Click "Edit" to change anything.</p><div class="list">${gs.map(g => `<div class="card"><div class="row" style="justify-content:space-between;align-items:center"><b>${esc(g.name)}${g.standalone ? '<span class="tag">standalone</span>' : ''}</b><span class="meta">${facsOfGroup(g.name).length} facilities</span></div><div class="kv" style="margin-top:8px"><div>Rep rule</div><div>${partialRule(g) ? (esc(ruleText(g)) || '<span class="meta">none</span>') : g.rep ? esc(nameOf(g.rep)) + ' / clinical ' + esc(nameOf(g.clin)) + (g.acct ? ' / account manager ' + esc(nameOf(g.acct)) : '') + ' / transition lead ' + esc(nameOf(g.am)) + (ctlSet(g) ? ' / Gentell WC Transition Lead ' + esc(ctlLabel(g.ctl)) : '') : ctlSet(g) ? 'Gentell WC Transition Lead ' + esc(ctlLabel(g.ctl)) : '<span class="meta">none</span>'}</div><div>Marketing rep</div><div>${esc(mktName(g.mkt)) || '<span class="meta">none</span>'}</div><div>Areas of care</div><div>${covKnown(g) ? AREAS.map(a => a + ': ' + g.cov[a]).join('; ') : '<span class="meta">missing</span>'}</div><div>Price table</div><div>${esc(g.price) || '<span class="meta">missing</span>'}</div><div>Corporate contacts</div><div>${(g.contacts || []).map(c => esc((c.first + ' ' + c.last).trim() + ' (' + c.dept + ') ' + c.email)).join('<br>') || '<span class="meta">none</span>'}</div><div>EMR login</div><div>${esc(g.emr) || '<span class="meta">none yet</span>'}</div><div>Corporate note</div><div>${g.noteDone ? 'Done' : 'Not yet'}</div></div><div class="row" style="margin-top:10px;align-items:center"><select data-copysrc="${esc(g.name)}" aria-label="Copy from corporate"><option value="">Copy from corporate…</option>${gs.filter(x => x !== g).map(x => `<option>${esc(x.name)}</option>`).join('')}</select><button class="btn sm" data-copy="${esc(g.name)}">Copy areas of care, price table, rep rule, account manager, transition lead</button><button class="btn sm pri" data-editgrp="${esc(g.name)}" style="margin-left:auto">Edit</button></div></div>`).join('') || '<div class="empty">No corporates yet. They\'re added by requests.</div>'}</div>`;
}
function inboxHtml() {
  const facOpts = st.facs.filter(f => !f.archived).map(f => [String(f.id), facName(f)]).sort((a, b) => a[1].localeCompare(b[1], undefined, { sensitivity: 'base' }));
  return `<h1>Mailbox</h1><p class="sub">Emails that came into ${esc(CFG.mailbox)} in the last ${INBOX_DAYS} days, newest first. The app matches them to a facility by the [CT-0000] number or the facility name in the subject. Not matched? Pick the facility.</p><div class="tablewrap"><table><tr><th>Received</th><th>From</th><th>Subject</th><th>Facility</th><th></th></tr>${st.inbox.map(m => `<tr><td class="num">${esc((m.received || '').slice(0, 10))}</td><td>${esc(m.from)}</td><td>${esc(m.subject)}${m.isEmail2 ? ' <span class="pill p-sent">Transfer notice</span>' : ''}${m.isE3Reply ? ' <span class="pill p-sent">Contacts reply</span>' : ''}<div class="meta">${esc((m.preview || '').slice(0, 160))}</div></td><td>${m.fac && facById(m.fac) ? `<span class="linkish" data-fac="${m.fac}">${esc(facName(facById(m.fac)))}</span>` : `<select data-linkin="${m._id}"><option value="">Pick a facility…</option>${facOpts.map(o => `<option value="${o[0]}">${esc(o[1])}</option>`).join('')}</select>`}</td><td>${m.path ? `<a href="${esc(STORE.fileUrl(m.path))}" target="_blank" rel="noopener">Open email</a>` : ''}</td></tr>`).join('') || '<tr><td colspan="5" class="meta">Nothing yet.</td></tr>'}</table></div>`;
}
const mailPill = m => m.status === 'Sent' ? '<span class="pill p-sent">Sent</span>' : m.status === 'Failed' ? '<span class="pill p-hold">Failed</span>' : m.status === 'Cancelled' ? '<span class="pill p-req">Cancelled</span>' : m.day > st.today ? '<span class="pill p-chi">Scheduled</span>' : '<span class="pill p-setup">Sending</span>';
// emails show the contacts screenshot as an attachment (cid:); in the app, point it at the file instead
const shotSrc = (x, name, path) => { const f = x.fac && facById(x.fac), mine = f && [f.contactsShot, f.corpShot].find(s => s && s.name === name); return (x.code === 'TEST' && ui.testData && ui.testData[name]) || (mine && mine.data) || STORE.fileUrl(path); };
const mailBody = x => [[x.attachName, x.attachPath], [x.attachName2, x.attachPath2]].filter(([n]) => n).reduce((b, [n, p]) => b.split('cid:' + n).join(esc(shotSrc(x, n, p))), x.body);
function mailHtml(x, admin) {
  return `<details class="mail"><summary><span class="code">${esc(x.code)}</span><span class="subj">${esc(x.subject)}</span><span class="meta num">${x.importance === 'High' ? '<span class="pill p-hold">High</span> ' : ''}${mailPill(x)} ${fmtS(x.day)}</span></summary><div class="hdr"><span>To</span><span>${esc(x.to.join('; '))}</span>${x.cc.length ? `<span>CC</span><span>${esc(x.cc.join('; '))}</span>` : ''}${x.error ? `<span>Note</span><span class="err">${esc(x.error)}</span>` : ''}</div><div class="mailbody">${mailBody(x)}</div>${admin && (x.status === 'Failed' || x.status === 'Cancelled') ? `<div class="mailbtns" style="flex-direction:column;align-items:stretch"><div class="row">${fld('To (fix it here if it\'s wrong; separate with ;)', `<input type="text" data-rto="${esc(x.key)}" value="${esc(x.to.join('; '))}">`)}${fld('CC', `<input type="text" data-rcc="${esc(x.key)}" value="${esc(x.cc.join('; '))}">`)}</div><div><button class="btn sm pri" data-retry="${esc(x.key)}">Send it again</button></div></div>` : ''}${admin && x.status === 'Queued' ? `<div class="mailbtns"><button class="btn sm" data-cancelmail="${esc(x.key)}">Don't send</button></div>` : ''}</details>`;
}
// Cancelled emails never show. Scheduled ones (not sent yet) get their own section.
function mailSections(ms, admin, h) {
  const live = ms.filter(m => m.status !== 'Cancelled');
  const parts = [
    ['Failed', live.filter(m => m.status === 'Failed')],
    ['Going out now', live.filter(m => m.status === 'Queued' && m.day <= st.today)],
    ['Sent', live.filter(m => m.status === 'Sent')],
    ['Scheduled (not sent yet)', live.filter(m => m.status === 'Queued' && m.day > st.today).sort((x, y) => x.day.localeCompare(y.day))]
  ].filter(p => p[1].length);
  return parts.map(([t, list]) => `<${h} class="mailsec">${t} <span class="meta">${list.length}</span>${admin && t === 'Failed' && list.length > 1 ? ` <button class="btn sm pri" data-retryall="${esc(list.map(m => m.key).join('|'))}">Send all ${list.length} again</button>` : ''}</${h}><div class="list">${list.map(m => mailHtml(m, admin)).join('')}</div>`).join('') || '<div class="empty">Nothing here.</div>';
}
function outboxHtml() {
  return `<h1>Outbox</h1><p class="sub">Every email the app sent or will send (last ${OUTBOX_DAYS} days). The "CT - Send emails" flow sends them from ${esc(CFG.mailbox)} within about 5 minutes; scheduled ones go out early that morning (7 or 8 am Eastern). Scheduled ones that aren't needed anymore (the task got done first) are dropped automatically.</p>${mailSections(st.mails, isAdmin(me()), 'h2')}`;
}

// ---------- info for "already done" steps (request form and facility page) ----------
// keys = the ticked steps (with what they include); facs = [{ name, f }] (f = the facility, to prefill). Ids: <prefix><field>_<i>
function preInfoHtml(prefix, keys, facs) {
  const need = PRE_INFO.filter(k => keys.includes(k) && !(prefix === 'rq_pi_' && ['price', 'emrc'].includes(k))); if (!need.length || !facs.length) return '';
  const cads = ['Monthly', 'Weekly', 'Biweekly'];
  const one = (x, i) => { const f = x.f || {}, d = f.dates || {}, id = n => prefix + n + '_' + i;
    return `<div class="card" style="padding:8px 10px;display:flex;flex-direction:column;gap:6px">${facs.length > 1 ? '<b>' + esc(x.name) + '</b>' : ''}
      ${need.includes('price') || need.includes('emrc') ? `<div class="row">${need.includes('price') ? fld('Price table (for all of ' + esc(f.group || 'the corporate') + ')', txt(id('price'), '', 'e.g. Infinity (GNS G/XCEL25)')) : ''}${need.includes('emrc') ? fld('"Emr Username" (for all of ' + esc(f.group || 'the corporate') + ')', txt(id('emru'), '', 'e.g. ihcm.lakewood')) : ''}</div>` : ''}
      ${need.includes('added') ? `<div class="row">${fld('Facility name as Brightree shows it (our portal name)', txt(id('pn'), f.portalName || '', String(x.name || '').replace(/\s*\([A-Z]{2}\)\s*$/, '') + '- 123456'))}</div>` : ''}
      ${need.includes('gdd') ? `<div class="row">${fld('Did it get orders from GDD?', sel(id('gdd'), ['Yes', 'No'], ['Yes', 'No'].includes(f.gdd) ? f.gdd : ''))}<div id="${id('whb')}" ${f.gdd === 'Yes' ? '' : 'hidden'}>${fld('Which warehouse?', sel(id('wh'), st.settings.warehouses, f.gddWh || '', true))}</div></div>` : ''}
      ${need.includes('wr') ? `<div class="row">${fld('Wound and Product Specialist', personPick(id('w'), f.wound))}${fld('Regional Manager', personPick(id('r'), f.regional))}</div>` : ''}
      ${need.includes('sched') ? `<div class="row">${fld('Ordering date', dt(id('ord'), d.ord))}${fld('Date of service', dt(id('dos'), d.dos))}${fld('Delivery date', dt(id('del'), d.del))}${fld('Enteral ships', sel(id('cad'), cads, CAD_L[(f.bt || {}).cadence] || 'Monthly', true))}</div>` : ''}</div>`; };
  return `<div class="sect" style="margin-top:8px">Details for what's already done${tip('The app needs these to carry on without the skipped tasks.')}</div><div style="display:flex;flex-direction:column;gap:8px">${facs.map(one).join('')}</div>`;
}
function readPreInfo(prefix, i) { const id = n => prefix + n + '_' + i; return { price: V(id('price')), emrUser: V(id('emru')), pn: V(id('pn')), gdd: V(id('gdd')), gddWh: V(id('wh')), wound: readPerson(id('w')), regional: readPerson(id('r')), ord: V(id('ord')), dos: V(id('dos')), del: V(id('del')), cad: V(id('cad')) }; }
// already scheduled but the handoff email isn't sent yet: it goes out with these dates, so the ordering date can't have passed
const schedPast = (keys, i, label) => keys.includes('sched') && !keys.includes('e1') && i.ord && i.ord < st.today ? (label ? label + ': ' : '') + '"Scheduled": the ordering date has passed, and the Chicago handoff email would go out with it. Tick "Chicago handoff email sent" too if it already went out, or fix the dates.' : '';
// redraws the details box, keeping what was typed
function redrawPreInfo(boxId, prefix, keys, facs) {
  const box = document.getElementById(boxId); if (!box) return;
  const keep = {}; box.querySelectorAll('input,select').forEach(e => { if (e.id) keep[e.id] = e.value; });
  box.innerHTML = preInfoHtml(prefix, keys, facs);
  box.querySelectorAll('input,select').forEach(e => { if (e.id in keep && keep[e.id] !== '') { e.value = keep[e.id]; if (e.type === 'hidden') segSync(e.id); if (e.tagName === 'SELECT') e.dispatchEvent(new Event('change', { bubbles: true })); } });
  box.querySelectorAll('[id*="_gdd_"]').forEach(e => { const b = document.getElementById(e.id.replace('_gdd_', '_whb_')); if (b) b.hidden = e.value !== 'Yes'; });
}
const rqKeys = () => stepChain(PRE_ITEMS.map(x => x[0]).filter(k => V('rq_pre_' + k)));
const rqFacs = () => V('rq_fac').split('\n').map(l => l.split(';')[0].trim()).filter(Boolean).map(name => ({ name }));
const fsKeys = f => stepChain([...document.querySelectorAll('[data-step]:checked:not(:disabled):not([data-wasdone])')].map(x => x.dataset.step)).filter(k => !stepIsDone(f, k));

// ---------- new request ----------
function requestHtml() {
  const demo = STORE.mode === 'demo';
  return `<h1>New transition request</h1><p class="sub">${demo ? 'Filled with a demo request. Change anything. ' : ''}Everything else is automatic: each person gets an email for their part.</p><div class="row" style="margin-bottom:10px;align-items:center"><button class="btn sm" data-view="bulkct">Bulk upload (Excel)</button><span class="meta">Many facilities from many corporates at once.</span></div><form id="rq" class="card rqform">
    <section><h2 class="rqh">Facilities being transferred${tip('Address and corporate are optional. No corporate or "?" = don\'t know yet (it goes on the transition lead\'s FastCare task). "none" = no corporate. Spaces around the semicolons are ignored. The address has to end with the state (2 letters or the full name) and zip.')}</h2>
      <div class="rqi">One per line: <span class="q">Name; full address; corporate</span>. Use the Chicago (Gentell) name, usually the one with the state in parentheses. Our portal name gets added on the "Add to Brightree" task.</div>
      <textarea id="rq_fac" aria-label="Facilities being transferred" style="min-height:90px">${demo ? 'Waters Of Lagrange; 123 Demo St, LaGrange, IN 46761; Infinity Healthcare Management\nWaters Of Princeton; 456 Demo Ave, Princeton, IN 47670; Infinity Healthcare Management' : ''}</textarea><div id="rq_corpinfo" class="note"></div></section>
    <section><h2 class="rqh">Reason for transition</h2><textarea id="rq_why" class="plain" aria-label="Reason for transition">${demo ? 'Infinity is moving its Indiana buildings to Lakewood. Chicago already knows (demo).' : ''}</textarea></section>
    <section><h2 class="rqh">Areas of care${tip('Leave "Not sure" and the app asks you later.')}</h2><div class="areas">${AREAS.map(a => fld(a, sel('rq_' + a, [...covOpts(a), 'Not sure'], 'Not sure', true))).join('')}</div><div class="predone" style="margin-top:8px">${chk('rq_covdiff', 'Some facilities have different areas of care' + tip('The areas above are the corporate\'s. Pick a different answer only where a facility is different. "Same as above" = the corporate\'s.'))}</div><div id="rq_covfac"></div></section>
    <section><h2 class="rqh">Price table${tip('Optional, 1 per corporate. Filled in: nobody gets a "Price table" task for that corporate. Blank: ' + esc(roleName('price')) + ' is asked once the areas of care are known, as before.')}</h2><div id="rq_price"></div></section>
    <section><h2 class="rqh">GNS Lakewood roles${tip('All optional. No intake rep: the corporate rule, or ' + esc(roleName('rules')) + ' picks one. The account manager gets copied on the emails the intake rep gets. The transition lead runs this transition: gets the tasks and emails.')}</h2>
      <div class="row">${fld('Account manager', sel('rq_acct', peopleOpts(repList()), '', true))}${fld('Intake rep', sel('rq_rep', peopleOpts(repList()), '', true))}${fld('Transition lead', sel('rq_am', peopleOpts(amList()), '', true))}${fld('Marketing rep', mktSel('rq_mkt', ''), 'Optional. Blank = none.')}</div></section>
    <section><h2 class="rqh">Gentell WC${tip('Optional. The Gentell WC Transition Lead sends the transfer email to the facility. Anyone at Gentell: start typing a name. They\'re copied on the Chicago handoff email and the in-service &amp; contacts request to the wound rep and regional. Blank: ' + esc(roleName('rules')) + ' picks one.')}</h2>
      <div class="row">${fld('Gentell WC Transition Lead', ctlPick('rq_ctl', null), 'For every facility on this request.')}</div></section>
    <section><h2 class="rqh">Contacts${tip('Optional. Only if you have them.')}</h2>
      <div class="row"><button type="button" class="btn sm" data-showce="rq_corpbox">+ Add corporate contact</button><button type="button" class="btn sm" data-showce="rq_fctsbox">+ Add facility contact</button></div>
      <div class="field" id="rq_corpbox" hidden><label>Corporate contacts</label>${contactEditor('rq_corp', 'Corporate', false)}<div class="hint">Put the main person first. Not needed if the corporate already has contacts in the app.</div></div>
      <div class="field" id="rq_fctsbox" hidden><label>Facility contacts</label>${contactEditor('rq_fcts', '', true)}<div class="hint">Several facilities? Type the facility name in the first box. Leave it blank for all of them.</div></div></section>
    <section><details class="rqd" id="rq_pre"><summary><h2 class="rqh">Already done${tip('Tick anything that\'s already taken care of, for every facility on this request. The app skips those tasks. Some ticks ask for details below them.')}<span class="meta" id="rq_precount"></span></h2></summary>
      <div class="predone">${PRE_ITEMS.map(([k, l, h]) => k === 'price' ? `<label class="chk" style="opacity:.55"><input type="checkbox" id="rq_pre_price" disabled><span>${esc(l)} <span class="meta">Fill in the Price table box above to skip.</span></span></label>` : chk('rq_pre_' + k, esc(l) + (h ? tip(esc(h)) : ''))).join('')}</div><div id="rq_emr"></div><div id="rq_preinfo"></div></details></section>
    <section><h2 class="rqh">Attachments${tip('PDFs, docs, or emails you saved from Outlook first. Saved in SharePoint, in a folder for this request. Linked on every task.')}</h2>
      <div class="drop" id="rq_drop" tabindex="0"><b>Drag files here</b> or <label class="linkish" for="rq_files">browse</label><input type="file" id="rq_files" multiple hidden></div><div class="rqi" style="margin-top:6px">Emails: forward them to <span class="q">${esc(CFG.mailbox)}</span> with the facility name in the subject. They show up on the facility page under "Mailbox".</div><div id="rq_list" class="meta">${ui.dropped.map(f => esc(f.name)).join(', ')}</div></section>
    <div id="rq_err"></div><div><button class="btn pri" type="submit">Submit request</button></div></form>`;
}
// "Some facilities have different areas of care": 1 row per facility line, "Same as above" = the corporate's. Keeps picks by facility name when the lines change.
const SAME_COV = 'Same as above';
function redrawCovFac() {
  const box = document.getElementById('rq_covfac'); if (!box) return;
  if (!V('rq_covdiff')) { box.innerHTML = ''; return; }
  const keep = {}; box.querySelectorAll('[data-covrow]').forEach(r => AREAS.forEach((a, j) => { const e = document.getElementById(r.id + '_' + j); if (e) keep[lc(r.dataset.covrow) + '|' + a] = e.value; }));
  const facs = rqFacs();
  box.innerHTML = facs.length ? `<div class="covfac">${facs.map((x, i) => `<div class="covrow" id="rq_cf_${i}" data-covrow="${esc(x.name)}"><div class="covname">${esc(x.name)}</div><div class="areas">${AREAS.map((a, j) => fld(a, sel('rq_cf_' + i + '_' + j, [SAME_COV, ...covOpts(a)], keep[lc(x.name) + '|' + a] || SAME_COV, true).replace('<option  value="">Select…</option>', '').replace('<option value="">Select…</option>', ''))).join('')}</div></div>`).join('')}</div>` : '<div class="meta">Add the facilities above first.</div>';
}
// facility-only areas of care from the request form, per line (only the ones that differ from "Same as above")
function readCovFac(i) { const o = {}; if (!V('rq_covdiff')) return o; AREAS.forEach((a, j) => { const v = V('rq_cf_' + i + '_' + j); if (v && v !== SAME_COV) o[a] = v; }); return o; }
// "Price table": 1 box per corporate typed on the facility lines (Dec 9 2026). Keeps what's typed by corporate name.
function rqCorps() {
  const out = [], seen = {};
  V('rq_fac').split('\n').map(l => l.trim()).filter(Boolean).forEach(l => {
    const p = l.split(';').map(x => x.trim()), name = p[0], c3 = p[2] || ''; if (!name) return;
    const none = /^(none|no corporate|standalone)$/i.test(c3); if (!none && (!c3 || c3 === '?')) { seen.__unknown = 1; return; }
    const g = none ? name : c3; if (seen[lc(g)]) return; seen[lc(g)] = 1; out.push({ name: grp(g) ? grp(g).name : g, none });
  });
  return { list: out, unknown: !!seen.__unknown };
}
function redrawPrice() {
  const box = document.getElementById('rq_price'); if (!box) return;
  const keep = {}; box.querySelectorAll('[data-prcorp]').forEach(e => { keep[lc(e.dataset.prcorp)] = e.value; });
  const { list, unknown } = rqCorps();
  box.innerHTML = (list.length ? '<div class="row">' + list.map((c, i) => { const g = grp(c.name), has = g && g.price && !g.priceAuto;
    return fld(esc(c.name) + (c.none ? ' <span class="meta">(no corporate)</span>' : ''), `<input type="text" id="rq_pr_${i}" data-prcorp="${esc(c.name)}" value="${esc(keep[lc(c.name)] || '')}" placeholder="e.g. Infinity (GNS G/XCEL25)" aria-label="Price table for ${esc(c.name)}">` + (has ? '<div class="meta" style="margin-top:3px">Already in the app: "' + esc(g.price) + '". Leave blank.</div>' : g && g.priceAuto ? '<div class="meta" style="margin-top:3px">Now the default (' + esc(g.price) + ') because of the areas of care. Type one to use it instead.</div>' : ''));
  }).join('') + '</div>' : '<div class="meta">' + (unknown ? '' : 'Add the facilities above first.') + '</div>')
    + (unknown ? '<div class="meta">Facilities with no corporate yet: the price table is asked once the corporate is known.</div>' : '');
}
// "Corporate already has EMR access" on the request: 1 "Emr Username" box per corporate typed on the facility lines (Dec 9 2026)
function redrawEmr() {
  const box = document.getElementById('rq_emr'); if (!box) return;
  if (!V('rq_pre_emrc')) { box.innerHTML = ''; return; }
  const keep = {}; box.querySelectorAll('[data-emrcorp]').forEach(e => { keep[lc(e.dataset.emrcorp)] = e.value; });
  const { list, unknown } = rqCorps();
  box.innerHTML = `<div class="sect" style="margin-top:8px">"Emr Username" for each corporate${tip('For the whole corporate. At portal setup the transition lead copies the EMR info from another facility in the corporate.')}</div>`
    + (list.length ? '<div class="row">' + list.map((c, i) => { const g = grp(c.name);
      if (g && g.emr) return fld(esc(c.name), '<div class="meta">Already in the app: "' + esc(g.emr) + '"</div>');
      return fld(esc(c.name) + (c.none ? ' <span class="meta">(no corporate)</span>' : ''), `<input type="text" id="rq_emr_${i}" data-emrcorp="${esc(c.name)}" value="${esc(keep[lc(c.name)] || '')}" placeholder="e.g. ihcm.lakewood" aria-label="Emr Username for ${esc(c.name)}">` + (emrLogin(g) ? '<div class="meta" style="margin-top:3px">Already has EMR access in the app. Optional.</div>' : ''));
    }).join('') + '</div>' : '<div class="meta">' + (unknown ? '' : 'Add the facilities above first.') + '</div>')
    + (unknown ? '<div class="meta">Facilities with no corporate yet: EMR access is handled once the corporate is known.</div>' : '');
}
const readEmrs = () => { const o = {}; document.querySelectorAll('#rq_emr [data-emrcorp]').forEach(e => { const v = e.value.trim(); if (v) o[lc(e.dataset.emrcorp)] = v; }); return o; };
const readPrices = () => { const o = {}; document.querySelectorAll('#rq_price [data-prcorp]').forEach(e => { const v = e.value.trim(); if (v) o[lc(e.dataset.prcorp)] = v; }); return o; };
// under the facilities box: which corporates are new to the app (catches typos)
function corpInfo() {
  const box = $('#rq_corpinfo'); if (!box) return;
  const names = [...new Set(V('rq_fac').split('\n').map(l => (l.split(';')[2] || '').trim()).filter(c => c && c !== '?' && !/^(none|no corporate|standalone)$/i.test(c)))];
  box.innerHTML = names.map(n => grp(n) ? `<b>${esc(grp(n).name)}</b>: already in the app` : `<b>${esc(n)}</b>: new to the app`).join(' · ');
}
function parseRequest() {
  const lines = V('rq_fac').split('\n').map(l => l.trim()).filter(Boolean);
  if (!lines.length) return { err: 'Add at least 1 facility.' };
  if (V('rq_ctl') && !readCtl('rq_ctl')) return { err: 'Pick the Gentell WC Transition Lead from the list (start typing their name, or Use regional), or leave it blank.' };
  for (const id of ['rq_corp', 'rq_fcts']) { const e = ceErr(id); if (e) return { err: (id === 'rq_corp' ? 'Corporate' : 'Facility') + ' contacts: ' + e }; }
  const out = [];
  for (const l of lines) {
    const p = l.split(';').map(x => x.trim()); const name = p[0], address = p[1] || '', c3 = p[2] || '';
    if (!name) return { err: 'A line has no facility name: "' + l + '"' };
    const none = /^(none|no corporate|standalone)$/i.test(c3);
    const unknown = !c3 || c3 === '?';
    const group = none ? name : unknown ? '' : c3;
    if (V('rq_pre_wr') && unknown) return { err: '"' + name + '" has no corporate. Add it to the line, or untick "FastCare info gathered" (FastCare is where the transition lead would find it).' };
    if (V('rq_pre_wr') && !address && !V('rq_pre_added')) return { err: '"' + name + '" has no address, and Amy needs it to add it to Brightree. Add it to the line, or untick "FastCare info gathered".' };
    // the address only has to be readable here; a state with no ship point gets an "Address" task later
    if (address && addressFormatProblem(address)) return { err: '"' + name + '": ' + addressFormatProblem(address) + ' Or leave the address out.' };
    const dup = st.facs.find(f => !f.archived && !f.complete && lc(f.name) === lc(name));
    if (dup && !ui.confirmDup) { ui.confirmDup = true; return { err: '"' + name + '" is already in the tracker (CT-' + pad(dup.id) + '). Submit again if this really is a new request.' }; }
    out.push({ name, address: address ? normAddr(address) : '', group, none, state: stateFrom(address) });
  }
  // price tables: a corporate that already has a different one blocks the request
  const prices = readPrices();
  for (const l of out) { const e = l.group && reqPriceProblem(l.group, prices[lc(l.group)]); if (e) return { err: 'Price table: ' + e }; }
  // "Corporate already has EMR access": a username for every corporate on the request that doesn't have EMR access in the app
  const emrs = readEmrs();
  if (V('rq_pre_emrc')) {
    if (!out.some(l => l.group)) return { err: '"Corporate already has EMR access" needs the corporate on the facility lines. Add it, or untick it.' };
    for (const l of out) { const g = l.group && grp(l.group); if (l.group && !(g && g.emr) && !emrs[lc(l.group)] && !emrLogin(g)) return { err: '"Corporate already has EMR access": type the "Emr Username" for ' + (g ? g.name : l.group) + ' (under "Already done").' }; }
  }
  // info the ticked "already done" steps need, per facility
  const keys = stepChain(PRE_ITEMS.map(x => x[0]).filter(k => V('rq_pre_' + k))).filter(k => !['price', 'emrc'].includes(k));
  for (let i = 0; i < out.length; i++) {
    const info = readPreInfo('rq_pi_', i), e = preInfoProblem(keys, info, out.length > 1 ? out[i].name : '') || schedPast(keys, info, out.length > 1 ? out[i].name : '');
    if (e) return { err: e + ' (under "Already done")' };
    out[i].info = info;
  }
  return { lines: out, prices, emrs };
}
async function submitRequest() {
  const p = parseRequest();
  if (p.err) { $('#rq_err').innerHTML = '<div class="err">' + esc(p.err) + '</div>'; return; }
  const covIn = {}; AREAS.forEach(a => { const v = V('rq_' + a); if (v && v !== 'Not sure') covIn[a] = v; });
  const corp = readContacts('rq_corp'), fcts = readContacts('rq_fcts'), why = V('rq_why'), rep = V('rq_rep'), am = V('rq_am'), acct = V('rq_acct'), mkt = V('rq_mkt'), ctl = readCtl('rq_ctl');
  const files = ui.dropped.slice(), pre = {}; PRE_ITEMS.forEach(([k]) => { if (V('rq_pre_' + k)) pre[k] = true; });
  $('#rq button[type=submit]').disabled = true; $('#rq_err').innerHTML = '<div class="meta">Saving…</div>';
  const ok = await act(async () => {
    const ids = await STORE.allocateIds(p.lines.length);
    const folder = 'CT-' + pad(ids[0]) + ' ' + st.today;
    const saved = [];
    for (const f of files) saved.push(await STORE.uploadFile(folder, f));
    const req = { key: 'req:' + pad(ids[0]), by: me(), byName: meName(), at: st.today, why, files: saved, facIds: ids };
    st.reqs.push(req);
    // each line's areas = the request's, with "Some facilities have different areas of care" on top; the corporate's = the request's row, else the most common
    const wants = p.lines.map((l, i) => Object.assign({}, covIn, readCovFac(i)));
    const corpPick = {}; p.lines.forEach((l, i) => { if (l.group) (corpPick[lc(l.group)] = corpPick[lc(l.group)] || []).push(readCovFac(i)); });
    Object.keys(corpPick).forEach(k => corpPick[k] = Object.assign(corpCovPick(corpPick[k]), covIn));
    const created = p.lines.map((l, i) => {
      if (l.group) { const g = ensureGroup(l.group, l.none); if (pre.emrc && !g.emr && p.emrs[lc(l.group)]) g.emr = p.emrs[lc(l.group)]; setReqPrice(g, p.prices[lc(l.group)]); g.cov = Object.assign({}, corpPick[lc(l.group)], g.cov || {}); if (corp.length && !(g.contacts || []).length) g.contacts = corp.map(c => ({ first: c.first, last: c.last, dept: c.dept, note: c.note, email: c.email })); }
      const f = { id: ids[i], req: req.key, name: l.name, address: l.address, state: l.state, group: l.group ? grp(l.group).name : '', pendingCov: Object.assign({}, covIn), rep, clin: rep, am, acct, contacts: [], requested: st.today, requester: me(), why, files: saved };
      if (ctl) f.ctl = ctl;
      if (mkt) f.mkt = mkt;
      if (f.group) setFacCov(f, wants[i]); else if (Object.keys(wants[i]).length) f.pendingFacCov = wants[i];
      const fpre = Object.assign({}, pre); if (!l.group) delete fpre.emrc; // no corporate yet: EMR access is handled once it's known
      applyPre(f, fpre, l, l.info);
      fcts.forEach(c => { if (c.fac && !lc(l.name).startsWith(lc(c.fac))) return; addContacts(f, [c], 'requester'); });
      if (pre.ct) f.contacts.forEach(c => c.inPortal = true);
      st.facs.push(f); return f;
    });
    // "New transition" to each transition lead with their facilities; "Request received" only if the requester isn't one of them
    const amOfNew = f => f.am || (f.group ? G(f).am : '') || '';
    const byAm = {}; created.forEach(f => { const a = lc(amOfNew(f)); if (a) (byAm[a] = byAm[a] || []).push(f); });
    Object.entries(byAm).forEach(([a, list]) => mail({ key: 'm:E2:' + req.key + ':' + a, code: 'E2', to: [a], link: 'none', subject: 'New transition: ' + list.map(f => f.name).join(', '),
      body: `<p>${list.length} facilit${list.length > 1 ? 'ies' : 'y'}${list[0].group ? ' from <b>' + esc(list[0].group) + '</b>' : ''}, requested by ${esc(meName())}.</p><p><b>Why:</b> ${esc(why) || '-'}</p>${saved.length ? '<p><b>Attachments:</b> ' + saved.map(f => `<a href="${esc(f.url)}">${esc(f.name)}</a>`).join(', ') + '</p>' : ''}${Object.keys(pre).length ? '<p><b>Already done:</b> ' + esc(preList(list[0]).join(', ')) + '</p>' : ''}${amFirstTasks(list)}` }));
    if (!byAm[me()]) mail({ key: 'm:E1:' + req.key, code: 'E1', to: [me()], link: 'none', fyi: true, subject: 'Request received: ' + created.map(f => f.name).join(', '), body: `<p>Got it. ${created.map(f => esc(f.name) + ' (CT-' + pad(f.id) + ')').join(', ')}.</p><p>You'll get an email if anything is needed from you.</p>` });
  }, 'Request submitted');
  if (ok) { ui.dropped = []; ui.confirmDup = false; ui.view = 'mytasks'; render(); }
  else { const b = $('#rq button[type=submit]'); if (b) b.disabled = false; }
}

// ---------- settings (admin) ----------
function settingsHtml() {
  const s = st.settings, P = people();
  const personOpts = [...P].sort(byName).map(p => [p.name, p.name]);
  return `<h1>Settings</h1><p class="sub">Who does what, and the lists the app uses. Changes apply to new tasks and emails right away.</p><form id="setf" class="settings-grid">
  <div class="card"><b>Team</b>${tip('Everyone the app assigns tasks to. Tick Transition lead / Rep / account manager / Admin. "Find missing emails" looks blank emails up in the company address book.')}
    <div class="tablewrap" style="margin-top:8px"><table class="team"><tr><th>Name</th><th>Email</th><th>Transition lead</th><th>Rep / account manager</th><th>Ext</th><th>Admin</th><th></th></tr>${P.map((p, i) => `<tr data-pi="${i}"><td><input type="text" class="p-name" value="${esc(p.name)}"></td><td><input type="text" class="p-email" value="${esc(p.email)}" placeholder="name@gentell.com"></td><td><input type="checkbox" class="p-am" ${p.am ? 'checked' : ''} aria-label="Transition lead"></td><td><input type="checkbox" class="p-rep" ${p.rep ? 'checked' : ''} aria-label="Intake rep"></td><td><input type="text" class="p-ext" value="${esc(p.ext || '')}" style="width:60px"></td><td><input type="checkbox" class="p-admin" ${p.admin ? 'checked' : ''} aria-label="Admin"></td><td><button type="button" class="btn sm" data-delperson="${i}">Remove</button></td></tr>`).join('')}</table></div>
    <div class="row" style="margin-top:8px"><button type="button" class="btn sm" id="addperson">+ Add a person</button><button type="button" class="btn sm" id="findemails">Find missing emails</button></div></div>
  <div class="card"><b>Intake reps picked at scheduling</b>${tip('Facilities with this account manager get no intake rep until they\'re scheduled. On the schedule task, the first rep below with 0 or 1 facilities ordering that day gets it, otherwise the first with 2. Everyone at 3 or more: the date moves to the next business day. Facilities already scheduled keep their rep.')}<div class="row" style="margin-top:8px">${fld('Account manager', sel('s_autoacct', [...P].filter(p => p.rep && validEmail(p.email)).sort(byName).map(p => [lc(p.email), p.name]), (s.autoRep || {}).acct || '', true), 'Blank = off: every facility gets its intake rep the usual way.')}${fld('Their reps, in the order they get picked (1 name per line)', `<textarea id="s_autoreps" class="plain">${esc(((s.autoRep || {}).reps || []).map(e => nameOf(e)).join('\n'))}</textarea>`, 'Each one needs "Rep / account manager" ticked under Team.')}</div></div>
  <div class="card"><b>New facility scheduling</b>${tip('When a new facility (not from GNS Chicago) is scheduled, the account manager and intake rep get an email, plus these people. The schedule lead is CC\'d.')}<div class="row" style="margin-top:8px">${fld('"Scheduled" email also goes to (1 email per line)', `<textarea id="s_nfnotify" class="plain">${esc((s.nfNotify || []).join('\n'))}</textarea>`)}</div></div>
  <div class="card"><b>My work screen</b>${tip('Ticked: transition leads see their facilities as cards and work each one in a side panel; everyone else checks off pumps and GDD right on the screen. Untick to go back to the old "My tasks" list for everyone. Nothing else changes either way.')}<div style="margin-top:8px">${chk('s_newwork', 'Use the new My work screen', s.newWork !== false)}</div></div>
  <div class="card"><b>New look</b>${tip('Ticked: All open tasks and Corporates show as cards, and the facility page, corporate page and Settings are grouped into sections that open on click. Untick to go back to the old look everywhere else. Nothing else changes either way.')}<div style="margin-top:8px">${chk('s_newlook', 'Use the new look on the other screens', s.newLook !== false)}</div></div>
  <div class="card"><b>Transition lead emails</b>${tip('Ticked: transition leads find their own tasks in "My tasks" instead of getting emails about them. Changes after the Chicago handoff email (dates, address, rep, Gentell WC Transition Lead) come as a task instead of an email.')}<div style="margin-top:8px">${chk('s_leadquiet', 'Don\'t email transition leads about their own tasks', s.leadQuiet)}</div><div class="hint">Stops, for the facility's transition lead: to-do emails, reminders, "Reassigned to you", "Back in your queue", "Done by", "Not needed anymore", "On hold" / "Back on", "No reply" and "At risk" alerts. Still sent: "New transition", "You're now the transition lead", "Transition complete", reminders someone sends by hand, tasks on a facility they aren't the transition lead for, and every email they're CC'd on.</div></div>
  <div class="card"><b>Who does what</b><div class="row" style="margin-top:8px">${Object.entries(ROLES).map(([r, l]) => fld(esc(l), sel('role_' + r, personOpts, s.roles[r], true))).join('')}</div></div>
  <div class="card"><b>Chicago handoff email</b><div class="row" style="margin-top:8px">${fld('Greeting name', txt('s_greet', s.chicagoGreeting), '"Hi ___,"')}${fld('Greeting name when we don\'t take enteral', txt('s_greet2', s.chicagoGreetingNoEnt || 'Brittany'), 'Used when enteral is "Don\'t Supply".')}</div><div class="row">${fld('To (1 email per line)', `<textarea id="s_e1to" class="plain">${esc(s.e1To.join('\n'))}</textarea>`, 'The new intake rep is added automatically.')}${fld('CC (1 email per line)', `<textarea id="s_e1cc" class="plain">${esc(s.e1Cc.join('\n'))}</textarea>`, 'The transition lead and account manager are added automatically.')}</div><div class="meta">Only the new date and "stop supplying". The Gentell WC Transition Lead is added to To automatically.</div></div>
  <div class="card"><b>Transfer notice to the facility</b>${tip('The app sends it from the mailbox once the transition lead pastes the facility contacts on the "Send the transfer notice" task. These people are CC\'d on every one.')}<div class="row" style="margin-top:8px">${fld('CC (1 email per line)', `<textarea id="s_e1bto" class="plain">${esc((s.e1bTo || []).join('\n'))}</textarea>`, 'The Gentell WC Transition Lead, regional, wound rep, transition lead, intake rep (David on his facilities) and account manager are added automatically.')}${fld('Also CC (1 email per line)', `<textarea id="s_e1bcc" class="plain">${esc((s.e1bCc || []).join('\n'))}</textarea>`, 'Same as the box before it.')}</div></div>
  <div class="card"><b>Provider and eSign info</b>${tip('1 email per facility as soon as the request is saved, CC the transition lead. Asks for the provider(s) who signed the forms: name, NPI, email, and eSign / email / fax. Follow-ups after 2 and 4 business days, then the transition lead is told.')}<div class="row" style="margin-top:8px">${fld('To (1 email per line)', `<textarea id="s_esto" class="plain">${esc((s.esignTo || []).join('\n'))}</textarea>`, 'The transition lead is CC\'d automatically.')}${fld('Greeting name', txt('s_esgreet', s.esignGreet || 'Anthony'), '"Hi ___,"')}</div><div style="margin-top:8px"><button type="button" class="btn sm" id="estest">Send a test</button> <span class="meta">From the mailbox to the To above, CC you, for a made-up facility (CT-0000), with a line on top saying it's a test. Save Settings first if you changed them.</span></div></div>
  <div class="card"><b>Values</b><div class="row" style="margin-top:8px">${fld('In-service booking link', txt('s_inservice', s.inserviceUrl, 'https://…'), 'The "Click Here to Schedule an In-Service Call" link in the transfer email to the facility, and the in-service ask to the wound rep and regional.')}${fld('"Biller" in the portal', txt('s_biller', s.biller))}${fld('Default price table', txt('s_tier2', s.tier2Price || '2022 Tier 2'), 'Used when every area of care except wound care is Covered Only or Don\'t Supply.')}</div><div class="row">${fld('Business days to do a task: helpers', txt('s_hdays', String(s.helperDays)))}${fld('Business days to do a task: transition leads', txt('s_adays', String(s.amDays)))}</div></div>
  <div class="card"><b>GDD warehouses</b>${tip('1 per line. Chris picks from these.')}<textarea id="s_wh" class="plain" style="min-height:150px">${esc(s.warehouses.join('\n'))}</textarea></div>
  <div class="card"><b>Portal contact departments</b>${tip('1 per line: Name | Facility or Corporate')}<textarea id="s_depts" class="plain" style="min-height:150px">${esc(s.depts.map(d => d.name + ' | ' + d.type).join('\n'))}</textarea></div>
  <div class="card"><b>Ship points</b>${tip('1 per line: number: state codes')}<div class="row">${fld('Enteral / uro (the "Ship Point" field)', `<textarea id="s_shipent" class="plain">${esc(Object.entries(s.shipEnt).map(([k, v]) => k + ': ' + v).join('\n'))}</textarea>`)}${fld('"Ship Point- United Ostomy, Fordmed"', `<textarea id="s_shipost" class="plain">${esc(Object.entries(s.shipOst).map(([k, v]) => k + ': ' + v).join('\n'))}</textarea>`)}</div></div>
  <div id="set_err"></div><div><button class="btn pri" type="submit">Save settings</button></div></form>
  <div class="card" style="margin-top:14px;max-width:900px"><b>Test the contacts request screenshots</b>${tip('Sends a test email only to you, through the real "CT - Send emails" flow, so you can check the screenshot shows up properly in Outlook. Nothing in any transition changes.')}
    <p class="meta" style="margin:6px 0 8px">Paste a screenshot in one or both boxes, then click "Send me a test". You get the contacts part of the email, exactly as the wound rep and regional would see it.</p>
    <div class="row"><div class="field"><label>Facility contacts</label>${shotZone('test', 'fac', ui.shots.test_fac)}</div><div class="field"><label>Corporate contacts</label>${shotZone('test', 'corp', ui.shots.test_corp)}</div></div>
    <div style="margin-top:8px"><button type="button" class="btn pri" id="sendtest">Send me a test</button></div></div>`;
}
function readSettingsForm() {
  const rows = [...document.querySelectorAll('.team tr[data-pi]')].map(r => ({ name: r.querySelector('.p-name').value.trim(), email: lc(r.querySelector('.p-email').value), am: r.querySelector('.p-am').checked, rep: r.querySelector('.p-rep').checked, ext: r.querySelector('.p-ext').value.trim(), admin: r.querySelector('.p-admin').checked })).filter(p => p.name || p.email);
  const errs = [];
  rows.forEach(p => { if (!p.name) errs.push('A row has an email but no name.'); if (p.email && !validEmail(p.email)) errs.push(p.name + ': "' + p.email + '" isn\'t an email.'); });
  const names = rows.map(p => lc(p.name)); if (new Set(names).size !== names.length) errs.push('2 people have the same name. Make them different (add a last initial).');
  if (!rows.some(p => p.admin && lc(p.email) === me())) errs.push('Keep yourself as an admin, or you\'ll lose access to Settings.');
  const emails = id => V(id).split(/[\n;,]+/).map(x => lc(x)).filter(Boolean);
  const e1To = emails('s_e1to'), e1Cc = emails('s_e1cc'), nfNotify = emails('s_nfnotify'), esignTo = emails('s_esto'), e1bTo = emails('s_e1bto'), e1bCc = emails('s_e1bcc');
  esignTo.forEach(e => { if (!validEmail(e)) errs.push('Provider and eSign info: "' + e + '" isn\'t an email.'); });
  if (!esignTo.length) errs.push('Provider and eSign info: put at least 1 email.');
  [...e1bTo, ...e1bCc].forEach(e => { if (!validEmail(e)) errs.push('Transfer notice to the facility: "' + e + '" isn\'t an email.'); });
  nfNotify.forEach(e => { if (!validEmail(e)) errs.push('New facility scheduling: "' + e + '" isn\'t an email.'); });
  [...e1To, ...e1Cc].forEach(e => { if (!validEmail(e)) errs.push('Chicago handoff email list: "' + e + '" isn\'t an email.'); });
  const roles = {}; for (const r in ROLES) roles[r] = V('role_' + r);
  const lines = id => V(id).split('\n').map(x => x.trim()).filter(Boolean);
  const depts = lines('s_depts').map(l => { const [n, t] = l.split('|').map(x => x.trim()); if (!n || !/^(facility|corporate)$/i.test(t || '')) errs.push('Department line "' + l + '" needs "| Facility" or "| Corporate".'); return { name: n, type: /^c/i.test(t || '') ? 'Corporate' : 'Facility' }; });
  const ship = id => { const o = {}; lines(id).forEach(l => { const m = l.match(/^(\d+)\s*:\s*(.+)$/); if (!m) errs.push('Ship point line "' + l + '" should look like "1: CT DE IL".'); else o[m[1]] = m[2].toUpperCase().replace(/[^A-Z ]/g, ' ').replace(/\s+/g, ' ').trim(); }); return o; };
  const shipEnt = ship('s_shipent'), shipOst = ship('s_shipost');
  const hd = +V('s_hdays'), ad = +V('s_adays');
  if (!(hd >= 1 && hd <= 10) || !(ad >= 1 && ad <= 10)) errs.push('Business days must be between 1 and 10.');
  if (V('s_inservice') && !/^https?:\/\//.test(V('s_inservice'))) errs.push('The in-service link has to start with https://');
  // intake reps picked at scheduling: names → emails from the Team table above
  const autoReps = lines('s_autoreps').map(n => { const p = rows.find(r => lc(r.name) === lc(n)) || rows.find(r => lc(r.email) === lc(n)); if (!p) errs.push('Intake reps picked at scheduling: "' + n + '" isn\'t on the Team list.'); else if (!p.rep || !validEmail(p.email)) errs.push('Intake reps picked at scheduling: ' + p.name + ' needs an email and "Rep / account manager" ticked.'); return p ? lc(p.email) : ''; }).filter(Boolean);
  if (V('s_autoacct') && !autoReps.length) errs.push('Intake reps picked at scheduling: add at least 1 rep, or leave the account manager blank.');
  if (new Set(autoReps).size !== autoReps.length) errs.push('Intake reps picked at scheduling: a rep is listed twice.');
  return { errs, val: { people: rows, roles, chicagoGreeting: V('s_greet'), chicagoGreetingNoEnt: V('s_greet2') || 'Brittany', e1To, e1Cc, e1bTo, e1bCc, esignTo, esignGreet: V('s_esgreet') || 'Anthony', inserviceUrl: V('s_inservice'), biller: V('s_biller'), tier2Price: V('s_tier2') || '2022 Tier 2', helperDays: hd, amDays: ad, warehouses: lines('s_wh'), depts, shipEnt, shipOst, autoRep: { acct: V('s_autoacct'), reps: autoReps }, nfNotify, leadQuiet: !!V('s_leadquiet'), newWork: !!V('s_newwork'), newLook: !!V('s_newlook') } };
}

// ---------- drawers ----------
function renderLayer() {
  const L = $('#layer');
  if (ui.next) { const f = facById(ui.next.fac); L.innerHTML = f ? nextDrawer(f, ui.next.from) : ''; if (!f || !L.innerHTML) ui.next = null; }
  else if (ui.openWork && typeof workPanel === 'function') { L.innerHTML = workPanel(ui.openWork); if (!L.innerHTML) ui.openWork = null; }
  else if (ui.openTask) { const t = taskByKey(ui.openTask); L.innerHTML = t ? taskDrawer(t) : ''; if (!t) ui.openTask = null; }
  else if (ui.openFac) { const f = facById(ui.openFac); L.innerHTML = f ? facDrawer(f) : ''; }
  else if (ui.openGroup) { const g = grp(ui.openGroup); L.innerHTML = g ? corpDrawer(g) : ''; }
  else if (ui.openNf) { const n = nfById(ui.openNf); L.innerHTML = n ? nfDrawer(n) : ''; if (!n) ui.openNf = null; else nfPreview('nfe_', n.id); }
  else L.innerHTML = '';
  if (ui.openTask) { const g = document.getElementById('g'); if (g && g.value === 'Yes') { const b = document.getElementById('whbox'); if (b) b.hidden = false; } }
  syncRepLocks();
  lookAfter();
}
const closeX = '<button class="btn sm" data-close aria-label="Close">✕</button>';
// right after the Brightree report or the portal setup is done: recommend doing the next one now, with a button straight to it
const NEXT_TXT = {
  PORTAL_SETUP: ['Portal setup', 'The schedule is based on the dates in the Brightree report, and the portal setup is best done before scheduling so every detail is in. Doing all three together keeps the dates from changing (if Chicago ships again in the meantime, the dates move and billing overlaps).'],
  SCHEDULE: ['Scheduling', 'The schedule is based on the dates in the Brightree report. Schedule now and the Chicago handoff email goes out right away, before Chicago ships again and the dates change (that would overlap billing).']
};
function nextDrawer(f, from) {
  const n = nextStep(f, from); if (!n) return '';
  const [label, why] = NEXT_TXT[n.to], t = n.task, mine = t && t.assignee === me();
  const body = t ? `<div class="row" style="margin-top:10px"><button class="btn pri" data-gotask="${esc(t.key)}">Go to the ${label.toLowerCase()} task</button><button class="btn" data-close>Not now</button></div>${mine ? '' : `<div class="meta" style="margin-top:6px">It's assigned to ${esc(nameOf(t.assignee))}. You can still do it.</div>`}`
    : `<div class="note" style="margin-top:8px">The ${label.toLowerCase()} task isn't ready yet.${n.waiting.length ? ' Still waiting on: ' + n.waiting.map(esc).join(' · ') + '.' : ''} You'll get an email as soon as it is.</div><div class="row" style="margin-top:10px"><button class="btn" data-close>OK</button></div>`;
  return `<div class="scrim" data-close></div><div class="drawer" role="dialog" aria-label="Next step"><header><div style="flex:1;min-width:0"><div class="meta">${esc(facName(f))} · CT-${pad(f.id)}</div><h1 style="font-size:17px">${from === 'BRIGHTREE' ? 'Brightree report saved' : 'Portal setup done'}</h1></div>${closeX}</header><div class="body">
  <div class="okmsg">Done. Recorded as done by ${esc(meName())}.</div>
  <div class="card" style="padding:12px;border-color:var(--accent)"><b>Recommended: do the ${label.toLowerCase()} now</b><div style="margin-top:4px">${esc(why)}</div>${n.to === 'SCHEDULE' && t ? '<div class="meta" style="margin-top:4px">The scheduling task is marked high importance.</div>' : ''}${body}</div></div></div>`;
}
function taskDrawer(t) {
  const def = TT[t.type], f = t.fac ? facById(t.fac) : null, isDone = done(t);
  const ppl = [...new Map([[t.assignee, nameOf(t.assignee)], ...people().filter(p => validEmail(p.email)).map(p => [lc(p.email), p.name])]).entries()].sort((a, b) => String(a[1]).localeCompare(String(b[1]), undefined, { sensitivity: 'base' }));
  const req = f && f.req ? st.reqs.find(r => r.key === f.req) : null;
  const quick = ui.answer && def.quick && !isDone ? `<div class="card" style="padding:12px;border-color:var(--accent)"><b>Record "${esc(ui.answer)}" for this task?</b><div class="meta">You clicked "${esc(ui.answer)}" in the email.</div><div class="row" style="margin-top:8px"><button class="btn pri" data-quick="${esc(ui.answer)}">Yes, record "${esc(ui.answer)}"</button><button class="btn" data-noquick>No, let me fill the form</button></div></div>` : '';
  return `<div class="scrim" data-close></div><div class="drawer" role="dialog" aria-label="Task"><header><div style="min-width:0;flex:1"><div class="meta">${t.nf ? (() => { const n = nfById(t.nf); return n ? `<span class="linkish" data-nf="${n.id}">${esc(n.name)}</span> · ${nfNo(n)} · new facility · ${esc(n.group)}` : 'New facility'; })() : f ? `<span class="linkish" data-fac="${f.id}">${esc(facName(f))}</span>${chiName(f) ? ' (Chicago: ' + esc(f.name) + ')' : ''} · CT-${pad(f.id)} · ${esc(f.group)} · ${facLink(f).replace('Facility page', 'Open facility page')}` : 'Corporate: ' + esc(t.group === '__nocorp' ? 'not known yet' : t.group)}</div><h1 style="font-size:17px">${esc(def.title(t))}</h1><div class="meta">Assigned to <b>${esc(nameOf(t.assignee))}</b> · due ${fmt(t.due)}${isWaiting(t) ? ' · starts ' + fmt(t.opensOn) : ''} · ${esc(t.status)}</div>${isHighTask(t) ? HIGH_PILL : ''}</div>${closeX}</header><div class="body">
${taskBody(t)}
  </div></div>`;
}
// the inside of a task: its form and everything that can be done with it. compact = a box in the My work panel
function taskBody(t, compact) {
  const def = TT[t.type], f = t.fac ? facById(t.fac) : null, isDone = done(t);
  const ppl = [...new Map([[t.assignee, nameOf(t.assignee)], ...people().filter(p => validEmail(p.email)).map(p => [lc(p.email), p.name])]).entries()].sort((a, b) => String(a[1]).localeCompare(String(b[1]), undefined, { sensitivity: 'base' }));
  const quick = ui.answer && def.quick && !isDone ? `<div class="card" style="padding:12px;border-color:var(--accent)"><b>Record "${esc(ui.answer)}" for this task?</b><div class="meta">You clicked "${esc(ui.answer)}" in the email.</div><div class="row" style="margin-top:8px"><button class="btn pri" data-quick="${esc(ui.answer)}">Yes, record "${esc(ui.answer)}"</button><button class="btn" data-noquick>No, let me fill the form</button></div></div>` : '';
  if (compact) {
    const more = [mayRemind(t) ? `<div class="row" style="align-items:center;justify-content:space-between"><span class="meta">${(() => { const l = lastReminder(t); return l ? 'Last reminder ' + esc(whenET(remAt(l))) + '.' : 'No reminder sent yet.'; })()}</span>${remindBtn(t)}</div>` : '',
      `<div class="row" style="align-items:center"><label for="re" class="meta">Reassign to</label><select id="re">${reassignOpts(t, ppl)}</select><button class="btn sm" id="re_go">Reassign</button></div>`].filter(Boolean).join('');
    const notes = [isHighTask(t) ? 'High importance: the Brightree report is done. Schedule as soon as possible, before the last delivery dates change.' : '', me() !== t.assignee ? 'This is ' + nameOf(t.assignee) + '\'s task. You can finish it anyway. It\'ll say "Done by ' + meName() + '" and ' + nameOf(t.assignee) + ' gets an FYI email.' : '', t.reopened ? 'Put back in the queue ' + fmt(t.reopened) + '. What was entered last time is filled in: change only what was wrong.' : ''].filter(Boolean);
    return `<div class="wbmeta">Due ${fmtS(t.due)}${notes.length ? tip(notes.map(esc).join('<br><br>')) : ''}</div>
  ${quick}
  ${f && (f.files || []).length ? `<div class="meta">${(f.files || []).length ? '<b>Attachments:</b> ' + f.files.map(x => `<a href="${esc(x.url)}" target="_blank" rel="noopener">${esc(x.name)}</a>`).join(', ') : ''}</div>` : ''}
  ${taskNotesBox(t)}
  <form id="tf" style="display:flex;flex-direction:column;gap:12px">${def.form(t)}<div id="tf_err"></div><div class="row" style="align-items:center"><button class="btn pri" type="submit">${def.submit ? esc(def.submit(t)) : 'Mark done'}</button>${STORE.mode === 'demo' ? '<button class="btn" type="button" id="tf_ex">Fill example</button>' : ''}</div></form>
  <details class="wmore"><summary>Reassign${mayRemind(t) ? ' or remind' : ''}</summary>${more}</details>`;
  }
  return `  ${isDone ? `<div class="okmsg">${t.status === 'Not needed' ? 'Not needed anymore' : 'Done by <b>' + esc(t.doneByName || nameOf(t.doneBy)) + '</b>'} on ${fmt(t.doneOn)}${t.doneBy && t.doneBy !== t.assignee ? ' (assigned to ' + esc(nameOf(t.assignee)) + ')' : ''}${t.closedOnFac ? ', marked done on the facility page' : ''}.</div>${taskNotesBox(t)}${reopenCard(t, ppl)}` : `
  ${t.reopened ? `<div class="note">Put back in the queue ${fmt(t.reopened)}${(t.history || []).length ? ' by ' + esc(t.history[t.history.length - 1].reopenedByName) : ''}. What was entered last time is filled in below: change only what was wrong.</div>` : ''}
  ${quick}
  ${me() !== t.assignee ? `<div class="instr">This is ${esc(nameOf(t.assignee))}'s task. You can finish it anyway. It'll say "Done by ${esc(meName())}" and ${esc(nameOf(t.assignee))} gets an FYI email.</div>` : ''}
  ${isWaiting(t) ? `<div class="note">Starts ${fmt(t.opensOn)}. You can do it now if it's ready.</div>` : ''}
  ${leadTaskNotes(t, f) ? noteBox(f, 'task') : ''}
  ${f && (f.why || (f.files || []).length) ? `<div class="meta">${f.why ? '<b>Why:</b> ' + esc(f.why) : ''}${(f.files || []).length ? ' · <b>Attachments:</b> ' + f.files.map(x => `<a href="${esc(x.url)}" target="_blank" rel="noopener">${esc(x.name)}</a>`).join(', ') : ''}</div>` : ''}
  ${taskNotesBox(t)}
  <form id="tf" style="display:flex;flex-direction:column;gap:12px">${def.form(t)}<div id="tf_err"></div><div class="row" style="align-items:center"><button class="btn pri" type="submit">${def.submit ? esc(def.submit(t)) : 'Mark done'}</button>${STORE.mode === 'demo' ? '<button class="btn" type="button" id="tf_ex">Fill example</button>' : ''}</div></form>
  ${mayRemind(t) ? `<div class="card" style="padding:10px"><div class="row" style="align-items:center;justify-content:space-between"><span class="meta">${(() => { const l = lastReminder(t); return l ? 'Last reminder ' + esc(whenET(remAt(l))) + '.' : 'No reminder sent yet.'; })()} ${canRemind(t) ? '' : 'Next one possible ' + esc(whenET(nextReminderAt(t))) + '.'}</span>${remindBtn(t)}</div></div>` : ''}
  <div class="card" style="padding:10px"><div class="row" style="align-items:center"><label for="re" class="meta">Reassign to</label><select id="re">${reassignOpts(t, ppl)}</select><button class="btn sm" id="re_go">Reassign</button></div></div>`}`;
}
// task notes: the list + (open tasks) a box to add one. Kept on the task whoever it's assigned to.
function taskNotesBox(t) {
  const ns = taskNotes(t), open = !done(t);
  if (!ns.length && !open) return '';
  return `<div class="card tnotes" style="padding:10px"><b>Task notes</b>${tip('Notes stay on this task, even if it\'s reassigned. The person it\'s reassigned to sees them in the "Reassigned to you" email.')}
  ${ns.length ? `<div class="tnlist">${ns.map(n => `<div class="tn"><div class="meta">${esc(n.byName || nameOf(n.by))} · ${fmtS(n.on)}</div><div class="tnt">${esc(n.text)}</div></div>`).join('')}</div>` : '<div class="meta">No notes yet.</div>'}
  ${open ? `<div class="field" style="margin-top:6px"><label for="tn_text" class="meta">Add a note</label><textarea id="tn_text" rows="2" style="min-height:48px"></textarea></div><div class="row"><button type="button" class="btn sm" id="tn_add">Add note</button></div>` : ''}</div>`;
}
// latest note, short, for task cards
function noteMark(t) {
  const ns = taskNotes(t); if (!ns.length) return '';
  const l = ns[ns.length - 1], full = (l.byName || nameOf(l.by)) + ', ' + fmtS(l.on) + ': ' + l.text;
  return `<div class="tnmark" title="${esc(full)}">✎ ${ns.length > 1 ? ns.length + ' notes · ' : ''}${esc(l.text.length > 60 ? l.text.slice(0, 57) + '…' : l.text)}</div>`;
}
// Reassign list: "Transition Lead" first (the facility's / schedule / corporate lead; grayed out when it's already theirs), then everyone
function reassignOpts(t, ppl) {
  const l = taskLead(t), mine = l && lc(t.assignee) === l;
  const lead = l ? `<option value="__lead"${mine ? ' disabled' : ''}>Transition Lead (${esc(nameOf(l))})${mine ? ': already assigned' : ''}</option>` : '';
  return lead + ppl.map(([e, n]) => `<option value="${esc(e)}" ${e === t.assignee ? 'selected' : ''}>${esc(n)}</option>`).join('');
}
// a done task checked off by mistake: put it back for the same person or someone else
function reopenCard(t, ppl) {
  if (t.status !== 'Done') return '';
  if (!canReopen(t)) return t.type === 'SCHEDULE' ? '<div class="meta">This one sent the Chicago handoff email, so it can\'t be put back. Dates wrong? Use "Dates changed: send correction" on the facility page.</div>' : '';
  return `<div class="card" style="padding:10px"><b>Checked off by mistake?</b><div class="meta" style="margin:2px 0 8px">Puts it back in the queue as an open task. Nothing that was entered is erased. The person gets an email that it's back.</div><div class="row" style="align-items:center"><label for="ro" class="meta">Assign to</label><select id="ro">${ppl.map(([e, n]) => `<option value="${esc(e)}" ${e === t.assignee ? 'selected' : ''}>${esc(n)}${e === t.assignee ? ' (same person)' : ''}</option>`).join('')}</select><button class="btn sm pri" id="ro_go">Put back in the queue</button></div></div>`;
}
// facility page: tick steps that are already done (same list as "Already done" on the request)
function stepsCard(f) {
  if (f.deleted) return '';
  const items = PRE_ITEMS.map(([k, l, h]) => { const d = stepIsDone(f, k), n = d ? 0 : stepTasks(f, k).length; return `<label class="chk ${d ? 'isdone' : ''}"${d ? ' title="Not actually done? Untick it."' : ''}><input type="checkbox" id="fs_pre_${k}" data-step="${k}" ${d ? 'checked data-wasdone="1"' : ''}><span>${esc(l)}${d ? ' <span class="tag">done</span>' : n ? ' <span class="meta">(closes ' + n + ' open task' + (n > 1 ? 's' : '') + ')</span>' : ''}${h ? tip(esc(h)) : ''}</span></label>`; }).join('');
  return `<details class="card" style="padding:10px" id="fsteps"><summary><b>Mark steps done</b> <span class="meta">(already taken care of outside the app)</span></summary><div class="meta" style="margin:6px 0">Tick what's already done. Their open tasks close, and anyone those tasks were sent to gets an email that they don't need to do them. Something marked done that isn't? Untick it: its task comes back and its emails go out.</div><div class="predone">${items}</div><div id="fs_preinfo"></div><div id="fs_err"></div><div style="margin-top:8px"><button class="btn sm pri" id="fs_go">Mark ticked steps done</button></div></details>`;
}
// the clinical box on the corporate's rule: "same as intake" when the rule says so (older rules: when clinical = intake)
const ruleClinVal = g => g.clinSame || (!partialRule(g) && g.rep && (!g.clin || g.clin === g.rep)) ? '__same' : (g.clin || '');
function corpDrawer(g) {
  const R = peopleOpts(repList()), A = peopleOpts(amList());
  return `<div class="scrim" data-close></div><div class="drawer" role="dialog" aria-label="Corporate"><header><div style="flex:1;min-width:0"><div class="meta">Corporate</div><h1 style="font-size:17px">${esc(g.name)}</h1><div class="meta">${facsOfGroup(g.name).length} facilities</div></div>${closeX}</header><div class="body">
  <form id="gf" style="display:flex;flex-direction:column;gap:12px">
  <div class="card" style="padding:10px"><b>Rep rule</b>${tip('Fill in the positions that are the same for every facility in this corporate. Leave a position blank and it gets picked per facility each time (on the "Pick the reps" task). Changing the rule never changes facilities that already have someone, unless you tick them under "Apply to open facilities" below.')}<div class="row">${fld('Intake rep', selPer('ge_rep', R, g.rep))}${fld('Clinical rep', selPer('ge_clin', [['__same', 'Same as intake rep'], ...R], ruleClinVal(g)))}${fld('Account manager', selPer('ge_acct', R, g.acct))}${fld('Transition lead', selPer('ge_am', A, g.am))}${fld('Gentell WC Transition Lead' + tip('Anyone at Gentell: start typing a name. Facilities in this corporate that don\'t have one get this person.'), ctlPick('ge_ctl', g.ctl))}${fld('Marketing rep' + tip('Facilities in this corporate that don\'t have their own marketing rep get this one. Blank = none.'), mktSel('ge_mkt', g.mkt))}</div><div class="meta">Blank = picked per facility (marketing rep: blank = none).</div></div>
  <div class="card" style="padding:10px"><b>Areas of care</b><div class="row">${AREAS.map(a => fld(a, sel('ge_cov_' + a, covOpts(a), (g.cov || {})[a], true))).join('')}</div></div>
  <div class="row">${fld('"Price Table"', txt('ge_price', g.price))}${fld('"Emr Username"', txt('ge_emr', g.emr))}</div>
  <div class="field"><label>Corporate contacts</label>${contactEditor('ge_corp', 'Corporate', false, g.contacts)}</div>
  ${chk('ge_note', 'Corporate note is in the portal', g.noteDone)}${chk('ge_sa', 'Standalone (Independent HQ in FastCare)', g.standalone)}
  <div class="card" style="padding:10px"><b>Apply to open facilities</b>${tip('Overwrites what each open facility in this corporate has for the ticked items. Unticked items stay as they are on each facility.')}<div class="meta" style="margin:2px 0 6px">${facsOfGroup(g.name).filter(f => !f.complete).length} open facilities. Tick only what should change on all of them.</div><div class="predone">${chk('ge_ap_rep', 'Intake rep')}${chk('ge_ap_clin', 'Clinical rep')}${chk('ge_ap_acct', 'Account manager')}${chk('ge_ap_am', 'Transition lead')}${chk('ge_ap_ctl', 'Gentell WC Transition Lead')}${chk('ge_ap_cov', 'Areas of care (facilities go back to the corporate\'s)')}</div></div>
  <div id="gf_err"></div><div><button class="btn pri" type="submit">Save</button></div></form></div></div>`;
}
function facDrawer(f) {
  const g = G(f), [s, c] = stageOf(f), ts = tasksOf(f).concat(st.tasks.filter(t => !t.fac && f.group && lc(t.group) === lc(f.group)));
  const ms = st.mails.filter(m => m.fac === f.id || (m.task && ts.some(t => t.key === m.task)));
  const ins = st.inbox.filter(m => m.fac === f.id);
  const R = peopleOpts(repList()), A = peopleOpts(amList()), demo = STORE.mode === 'demo';
  return `<div class="scrim" data-close></div><div class="drawer" role="dialog" aria-label="Facility"><header><div style="flex:1;min-width:0"><div class="meta">CT-${pad(f.id)} · ${esc(f.group || 'corporate not known yet')}</div><h1 style="font-size:17px">${esc(facName(f))}</h1>${chiTag(f)}<span class="pill ${c}">${s}</span>${atRisk(f) ? ' <span class="pill p-risk">At risk</span>' : ''}</div>${closeX}</header><div class="body">
  ${noteBox(f, 'fac')}
  ${editDetails(f, R, A)}
  <div class="kv"><div>Chicago name</div><div>${esc(f.name)}</div><div>Address</div><div>${esc(f.address) || '-'} ${f.state ? '(' + esc(f.state) + ')' : ''}</div><div>Intake / clinical rep</div><div>${esc(nameOf(f.rep)) || autoRepTxt(f) || 'none'} / ${esc(nameOf(f.clin) || '-')}${f.repAuto ? '<div class="meta">' + (f.repAuto.override ? 'Picked by hand at scheduling (the rules picked ' + esc(nameOf(f.repAuto.pick) || 'nobody: everyone was full') + ')' : 'Picked automatically at scheduling') + ', ordering ' + fmtS(f.repAuto.ord) + '</div>' : ''}${(f.repHistory || []).length ? '<div class="meta">Intake rep before: ' + f.repHistory.map(h => esc(nameOf(h.rep)) + ' (cleared ' + fmtS(h.on) + ')').join(', ') + '</div>' : ''}</div><div>Account manager</div><div>${esc(nameOf(acctOf(f)) || '-')}</div><div>Marketing rep</div><div>${esc(mktName(mktOf(f))) || 'None'}</div><div>Transition lead</div><div>${esc(nameOf(amOf(f)))}</div><div>Wound rep / regional</div><div>${esc(f.wound ? f.wound.name : '-')} / ${esc(f.regional ? f.regional.name : '-')}</div><div>Gentell WC Transition Lead</div><div>${ctlOf(f) ? esc(ctlShow(f)) + ' <span class="meta">' + esc(ctlEmail(f)) + '</span>' : ctlSet(f) ? esc(ctlShow(f)) : ctlNeeded(f) ? '<span class="meta">Not picked yet (' + esc(roleName('rules')) + ', "Pick the reps")</span>' : '-'}${f.e1b ? '<div class="meta">Emailed to send the facility email ' + fmtS(f.e1b) + '</div>' : ''}</div><div>Providers (eSign)</div><div>${esStatus(f)}</div>${f.emrOwn ? '<div>EMR login</div><div>Its own (not ' + esc(f.group) + '\'s)' + (f.emrOwnUser ? ': ' + esc(f.emrOwnUser) : ': waiting on ' + esc(roleName('emr'))) + '</div>' : ''}<div>Why</div><div>${esc(f.why) || '-'}</div>${(f.files || []).length ? `<div>Attachments</div><div>${f.files.map(x => `<a href="${esc(x.url)}" target="_blank" rel="noopener">${esc(x.name)}</a>`).join(', ')}</div>` : ''}<div>Pumps checked / GDD</div><div>${f.pumps === 'already done' ? 'Yes (already done when requested)' : f.pumps ? 'Yes' : 'not yet'} / ${esc(f.gdd || '?')}${f.gddWh ? ' (' + esc(f.gddWh) + ')' : ''}</div>${f.dates ? `<div>First DOS</div><div class="num">${fmt(f.dates.dos)}</div><div>Ordering</div><div class="num">${fmt(f.dates.ord)}</div><div>Delivery</div><div class="num">${fmt(f.dates.del)} · OS Days ${f.dates.os}</div>` : ''}<div>Chicago handoff email</div><div class="num">${fmtS(f.email1) || '-'}</div><div>Transfer notice to facility</div><div class="num">${fmtS(f.email2) || '-'}${f.email2By ? ' (' + esc(f.email2By) + ')' : ''}${f.notice ? '<div class="meta">To: ' + f.notice.to.map(c => esc(c.name)).join(', ') + '</div>' : ''}</div><div>Contacts request</div><div class="num">${fmtS(f.email3) || '-'}</div>${f.email3 ? `<div>Their reply</div><div>${f.e3Done ? 'Taken care of ' + fmtS(f.e3Done) + (f.e3DoneBy ? ' (' + esc(nameOf(f.e3DoneBy) || f.e3DoneBy) + ')' : '') : f.e3Reply ? 'Replied ' + fmtS(f.e3Reply.at) + (f.e3Reply.late ? ' (after it was scheduled)' : '') + ', the transition lead is putting it in' : e3Skipped(f) ? 'Skipped: never received, and the facility is scheduled, so no more follow-ups. If they send it later, the transition lead gets a task to put it in.' : 'Waiting for their reply' + e3RemInfo(f)}${(f.reopened || []).length ? '<div class="meta">Reopened ' + f.reopened.map(r => fmtS(r.on) + ': ' + esc(r.why)).join('; ') + '</div>' : ''}</div>` : ''}${f.pre ? `<div>Done before the request</div><div>${esc(preList(f).join(', '))}</div>` : ''}</div>
  <div class="row">${f.email1 && !f.email2 ? '<button class="btn pri sm" data-fact="e2">' + 'Transfer notice already sent' + '</button>' : ''}${f.email1 ? '<button class="btn sm" data-fact="corr">Dates changed: send correction</button>' : ''}${f.email3 && !f.e3Done ? '<button class="btn sm" data-fact="e3done">Contacts: taken care of</button>' : ''}${e3RemindBtn(f)}<button class="btn sm" data-fact="hold">${f.hold ? 'Take off hold' : 'Put on hold'}</button>${isAdmin(me()) ? '<button class="btn sm" data-fact="del" style="margin-left:auto">Delete (test or mistake)</button>' : ''}${demo && f.email1 && !f.email2 ? '<button class="btn sm" data-fact="sim_e2">Demo: Chicago CCs the mailbox on the transfer notice</button>' : ''}${demo && f.email3 && !f.e3Done && !f.e3Reply ? '<button class="btn sm" data-fact="sim_e3">Demo: wound rep replies to the contacts request</button>' : ''}${demo && f.esignAsk && !f.esignGot && !f.esignDone ? '<button class="btn sm" data-fact="sim_es">Demo: Anthony replies with the eSign info</button>' : ''}</div>
  ${attachCard('ct', f)}
  ${stepsCard(f)}
  ${f.dates ? dateEditor(f) : ''}
  <div class="card" style="padding:10px"><b>Areas of care</b><div class="meta">From ${esc(f.group || 'the corporate')} unless changed here. A change here is for this facility only.${f.email1 ? ' The Chicago handoff email already went out: dates won\'t recalculate.' : ' Dates recalculate.'}</div><form id="fcov"><div class="row">${AREAS.map(a => fld(a + ((f.cov && f.cov[a]) ? ' <span class="tag">this facility</span>' : ''), sel('fc_' + a, covOpts(a), FG(f).cov[a], true))).join('')}</div><div class="row" style="margin-top:6px"><button class="btn sm pri" type="submit">Save areas of care</button><button class="btn sm" type="button" data-covreset="1">Use the corporate's</button></div></form></div>
  <div class="card" style="padding:10px"><b>Contacts</b>${f.contacts.length ? contactTable(f.contacts) : '<div class="meta">None yet.</div>'}${f.contacts.length ? `<details style="margin-top:6px"><summary class="linkish">Edit these contacts</summary><div class="meta" style="margin:4px 0">A changed contact goes on the next "Contacts into portal" task. Removing one here doesn't remove it from the portal.</div>${contactEditor('fac_edcts', '', false, f.contacts)}<div class="row" style="margin-top:6px"><button class="btn sm pri" data-savects="1">Save contacts</button></div><div id="fac_ederr"></div></details>` : ''}<div class="sect" style="margin-top:8px">Add contacts${tip('Add contacts any time. They go on the next "Contacts into portal" task' + (f.email3 ? '' : ' and in the contacts request') + '.')}</div>${contactEditor('fac_cts', '', false)}<div class="row" style="margin-top:6px"><button class="btn sm pri" data-addcts="1">Add contacts</button></div><div id="fac_err"></div></div>
  <h2 style="margin:4px 0 0">Tasks</h2><div class="tablewrap"><table><tr><th>Task</th><th>Assigned</th><th>Status</th><th>Done by</th></tr>${ts.map(t => `<tr class="click" data-task="${esc(t.key)}"><td>${esc(taskTitle(t))}</td><td>${esc(nameOf(t.assignee))}</td><td>${isWaiting(t) ? 'Starts ' + fmtS(t.opensOn) : esc(t.status)}</td><td>${esc(t.doneByName || nameOf(t.doneBy) || '')}</td></tr>`).join('')}</table></div>
  <h2 style="margin:4px 0 0">Mailbox (emails that came in)</h2>${ins.length ? `<div class="tablewrap"><table><tr><th>Received</th><th>From</th><th>Subject</th><th></th></tr>${ins.map(m => `<tr><td class="num">${esc((m.received || '').slice(0, 10))}</td><td>${esc(m.from)}</td><td>${esc(m.subject)}<div class="meta">${esc((m.preview || '').slice(0, 200))}</div></td><td>${m.path ? `<a href="${esc(STORE.fileUrl(m.path))}" target="_blank" rel="noopener">Open</a>` : ''}</td></tr>`).join('')}</table></div>` : '<div class="meta">None yet.</div>'}
  <h2 style="margin:4px 0 0">Emails from the app</h2>${ms.some(m => m.status !== 'Cancelled') ? mailSections(ms, isAdmin(me()), 'h3') : '<div class="meta">None yet.</div>'}</div></div>`;
}
// a dropdown always has the facility's current person, even if they're no longer ticked as a rep / transition lead in Settings
// marketing rep box: blank = none (Dec 9 2026)
const mktSel = (id, v, blankL) => `<select id="${id}"><option value="">${esc(blankL || 'None')}</option>${mktOpts(v).map(o => `<option value="${esc(o[0])}" ${v && lc(o[0]) === lc(v) ? 'selected' : ''}>${esc(o[1])}</option>`).join('')}</select>`;
const withCur = (opts, v) => !v || opts.some(o => o[0] === v) ? opts : [...opts, [v, nameOf(v)]];
// ---------- intake rep locked while the account manager is David (picked at scheduling) ----------
const autoRepTxt = f => autoPending(f) ? '<span class="meta" title="' + esc(AUTO_REP_TIP) + '">Picked at scheduling</span>' : '';
function lockRep(el, on) {
  if (!el) return;
  if (on && el.value) { el.value = ''; el.dispatchEvent(new Event('change', { bubbles: true })); }
  el.disabled = !!on;
  const ci = el.closest('.combo') && el.closest('.combo').querySelector('.combo-in'); if (ci) { ci.disabled = !!on; if (on) ci.value = ''; ci.title = on ? AUTO_REP_TIP : ''; }
  el.title = on ? AUTO_REP_TIP : '';
  const box = el.closest('.field') || el.closest('td'); if (!box) return;
  box.title = on ? AUTO_REP_TIP : '';
  let n = box.querySelector(':scope > .replock'); if (on && !n) { n = document.createElement('div'); n.className = 'meta replock'; n.textContent = 'Assigned automatically during scheduling'; box.appendChild(n); }
  if (!on && n) n.remove();
}
// every intake rep box next to an account manager: locked when that account manager's reps are picked at scheduling
function syncRepLocks() {
  if (!st || !st.settings) return;
  const $id = x => document.getElementById(x);
  if ($id('rq_rep')) lockRep($id('rq_rep'), isAutoAcct(V('rq_acct')));
  if ($id('nf_rep')) lockRep($id('nf_rep'), isAutoAcct(V('nf_acct')));
  if ($id('nfe_rep')) lockRep($id('nfe_rep'), isAutoAcct(V('nfe_acct')));
  if ($id('nr_rep')) lockRep($id('nr_rep'), isAutoAcct(V('nr_acct')));
  if ($id('ge_rep')) lockRep($id('ge_rep'), isAutoAcct(V('ge_acct')));
  if ($id('fd_rep') && ui.openFac) { const f = facById(ui.openFac); if (f) lockRep($id('fd_rep'), !f.email1 && !f.manualDates && isAutoAcct(V('fd_acct') || acctOf(f))); }
  const t = ui.openTask && taskByKey(ui.openTask);
  if (t && t.type === 'RULE' && !done(t)) {
    const g = t.group === '__nocorp' ? null : grp(t.group);
    if ($id('rep')) lockRep($id('rep'), isAutoAcct(V('acct')));
    ruleFacs(t).forEach(f => lockRep($id('rep_' + f.id), !f.email1 && !f.manualDates && isAutoAcct(V('acct_' + f.id) || V('acct') || f.acct || (g && g.acct) || '')));
  }
}
// every detail entered for the facility; nothing that was filled in can be cleared (a done task stays done)
function editDetails(f, R, A) {
  const g = G(f), b = f.bt || {}, cadV = ({ 4: 'Monthly', 2: 'Biweekly', 1: 'Weekly' })[b.cadence] || 'Monthly';
  // a task still open for something this form can fill in: say that filling it in closes the task
  const closes = (type, what) => { const t = fTask(f, type); return t && !done(t) && !t.archived ? '<div class="meta">' + what + ' closes the "' + esc(taskTitle(t)) + '" task' + (t.assignee && t.assignee !== me() ? ' (' + esc(nameOf(t.assignee)) + ' gets an email that it\'s not needed)' : '') + '.</div>' : ''; };
  const btFirst = !f.bt && datesOpen(f) && !f.manualDates;
  const bt = btFirst ? `<div class="sect">Brightree report${tip('Last delivery dates from the GNS Lakewood Report in Chicago\'s Brightree (Delivery Actual date). The dates calculate from them.')}</div><div class="row">${fld('Last enteral (Delivery Actual date)', dt('fd_le', ''))}${fld('Last uro / ostomy / trach', dt('fd_lo', ''))}${fld('Enteral ships', sel('fd_cad', ['Monthly', 'Weekly', 'Biweekly'], 'Monthly'))}</div>${chk('fd_btnone', BT_NONE_L)}${closes('BRIGHTREE', 'Entering them')}`
    : !f.bt ? '' : !datesOpen(f) ? `<div class="meta">Brightree report: last enteral ${b.lastEnt ? fmtS(b.lastEnt) : '-'}, last uro / ostomy / trach ${b.lastOuts ? fmtS(b.lastOuts) : '-'}. The Chicago handoff email went out, so these can't change here.</div>`
    : `<div class="sect">Brightree report${tip('Changing a date recalculates the recommended dates. A date of service picked by hand goes back to the new recommended one.')}</div><div class="row">${fld('Last enteral (Delivery Actual date)', dt('fd_le', b.lastEnt))}${fld('Last uro / ostomy / trach', dt('fd_lo', b.lastOuts))}${fld('Enteral ships', sel('fd_cad', ['Monthly', 'Weekly', 'Biweekly'], cadV))}</div>${chk('fd_btnone', BT_NONE_L, b.noDates)}`;
  const gdd = `<div class="row">${fld('GDD orders?', sel('fd_gdd', ['Yes', 'No'], ['Yes', 'No'].includes(f.gdd) ? f.gdd : '', true), f.gdd === 'Already done' ? 'Marked "already done" on the request. Pick Yes or No only if you know.' : '')}<div class="field" id="fd_whbox" ${f.gdd === 'Yes' ? '' : 'hidden'}><label>GDD warehouse</label>${sel('fd_wh', st.settings.warehouses, f.gddWh || '', true)}</div></div>${closes('GDD', 'Answering it')}`;
  return `<details class="card" style="padding:10px" id="fdetbox" ${ui.editOpen === f.id ? 'open' : ''}><summary><b>Edit details</b> <span class="meta">(changes here don't touch the portal or Brightree. Changed after the portal setup? You get an "Update the portal" task)</span></summary><form id="fdet" style="display:flex;flex-direction:column;gap:8px;margin-top:8px">
    <div class="row">${fld('Chicago name', txt('fd_name', f.name), 'The name GNS Chicago / Gentell uses (from the request). Used to search Chicago\'s Brightree and FastCare.')}${fld('Portal name', txt('fd_pn', f.portalName), 'Our name in Brightree and the portal, exactly as Brightree shows it. Once it\'s in, it\'s the name everywhere in the app and in every email.' + (f.inPortal ? '' : ' Typing it in means the facility is in Brightree.'))}</div>${f.inPortal ? '' : closes('PORTAL_ADD', 'Typing in the portal name')}
    <div class="row">${fld('Address', txt('fd_addr', f.address, '123 Main St, City, ST 12345'), 'The state (' + esc(f.state || 'none yet') + ') comes from the end of the address (2 letters or the full name, then the zip). It decides the ship point and delivery date.')}</div>
    <div class="row">${fld('Corporate', sel('fd_grp', [...Object.values(st.groups).filter(x => !x.standalone || lc(x.name) === lc(f.group)).map(x => x.name).sort(az), 'New corporate…'], g.name, true))}<div class="field" id="fd_newbox" hidden><label>New corporate name</label>${txt('fd_newcorp', '')}</div></div>${chk('fd_none', 'No corporate (standalone)', g.standalone)}
    <div class="row">${fld('Intake rep', sel('fd_rep', withCur(R, f.rep), f.rep, true))}${fld('Clinical rep', sel('fd_clin', withCur(R, f.clin), f.clin, true))}${fld('Account manager', sel('fd_acct', withCur(R, acctOf(f)), acctOf(f), true))}${fld('Transition lead', sel('fd_am', withCur(A, f.am || amOf(f)), f.am || amOf(f), true))}${fld('Marketing rep', mktSel('fd_mkt', mktOf(f)))}</div>
    <div class="row">${fld('Wound and Product Specialist', personPick('fd_w', f.wound))}${fld('Regional Manager', personPick('fd_r', f.regional))}${fld('Gentell WC Transition Lead', ctlPick('fd_ctl', f.ctl), 'CC\'d on the transfer notice the app sends to the facility. Pick "Use regional" to use the Regional Manager.')}</div>${f.email3 && !f.e3Done ? '<div class="meta">The contacts request already went out. A change here only affects its follow-ups.</div>' : ''}${f.group ? closes('FASTCARE', 'Picking both') : ''}${f.group && fTask(f, 'FASTCARE') && !done(fTask(f, 'FASTCARE')) && !f.noE3 ? '<div class="meta">Then the contacts request goes to them, without a FastCare contacts screenshot.</div>' : ''}
    ${gdd}${bt}${emrOwnBox(f)}
    <div class="row">${fld('Reason for transition', txt('fd_why', f.why))}</div>
    <div id="fd_err"></div><div><button class="btn sm pri" type="submit">Save details</button></div></form></details>`;
}
// own EMR login (Dec 11 2026): only for a facility in a corporate; can't be unticked once Priscilla set it up
function emrOwnBox(f) {
  const g = G(f); if (!f.group || !g || (g.standalone && !f.emrOwn)) return '';
  const locked = f.emrOwn && (f.emrOwnDone || preDone(f, 'emr'));
  const box = chk('fd_emrown', 'Has its own EMR login (not the ' + esc(f.group) + ' one)', !!f.emrOwn);
  return `<div>${locked ? box.replace('type="checkbox"', 'type="checkbox" disabled') : box}<div class="meta">${locked ? 'Priscilla set it up' + (f.emrOwnUser ? ' (username ' + esc(f.emrOwnUser) + ')' : '') + ', so this can\'t be unticked.' : f.emrOwn ? 'Priscilla gets her own "EMR access" task for this facility once it\'s in Brightree. Unticking it before she\'s done puts it back on the ' + esc(f.group) + ' login (she gets an email that it\'s not needed).' : 'Tick it when this facility isn\'t on the corporate\'s EMR login. Priscilla gets her own "EMR access" task for it once it\'s in Brightree, and the Schedule task waits for it.'}</div></div>`;
}
function deLive(changed) {
  const f = facById(+document.querySelector('[data-savedates]').dataset.savedates); if (!f) return;
  const r = derive(f, f.dates.dos), v = V(changed); if (!v) return;
  const dos = changed === 'de_dos' ? v : changed === 'de_ord' ? addBiz(v, r.back) : addBiz(v, -r.ship);
  const d = derive(f, dos);
  $('#de_ord').value = d.ord; $('#de_dos').value = d.dos; $('#de_del').value = d.del;
  $('#de_info').textContent = d.day + ' delivery · OS Days ' + d.os + ' · ' + (d.partB ? 'Part B only: ordering 2 business days before DOS' : 'ordering 1 business day before DOS') + ' · Ship Point ' + d.ship;
  $('#de_warn').innerHTML = dateWarn(f, dos).map(x => '<div class="err" style="margin-top:6px">' + esc(x) + '</div>').join('');
}
function fillExample(t) {
  const ex = TT[t.type].example(t);
  for (const k in ex) {
    if (Array.isArray(ex[k])) { setContacts(k, ex[k]); continue; }
    const e = document.getElementById(k); if (!e) continue;
    if (e.type === 'checkbox') e.checked = !!ex[k];
    else { if (e.tagName === 'SELECT' && ![...e.options].some(o => o.value === ex[k])) e.insertAdjacentHTML('beforeend', `<option value="${esc(ex[k])}">${esc(ex[k])}</option>`); e.value = ex[k]; e.dispatchEvent(new Event('change', { bubbles: true })); }
  }
}

// ---------- clicks ----------
document.addEventListener('click', async e => {
  const T = e.target;
  const v = T.closest('[data-view]'); if (v) { ui.view = v.dataset.view; if (v.dataset.outfilter) ui.outFilter = v.dataset.outfilter; ui.openWork = ui.openTask = ui.openFac = ui.openGroup = ui.openNf = ui.next = null; render(); return; }
  if (T.closest('[data-close]')) { ui.openWork = ui.openTask = ui.openFac = ui.openGroup = ui.openNf = ui.next = null; ui.answer = null; renderLayer(); return; }
  const gt = T.closest('[data-gotask]'); if (gt) { ui.next = null; ui.openWork = null; ui.openTask = gt.dataset.gotask; ui.openFac = ui.openGroup = null; ui.answer = null; renderLayer(); return; }
  if (T.closest('[data-leadnote]')) { e.stopPropagation(); return; } // typing in the tracker notes box doesn't open the facility
  const ef = T.closest('[data-editfac]'); if (ef) { e.stopPropagation(); ui.openWork = null; ui.openFac = +ef.dataset.editfac; ui.editOpen = ui.openFac; ui.openTask = ui.openGroup = null; renderLayer(); const b = document.getElementById('fdetbox'); if (b) b.scrollIntoView({ block: 'start' }); return; }
  const sn = T.closest('[data-savenote]'); if (sn) { const id = +sn.dataset.savenote, box = document.getElementById(sn.dataset.notebox); if (!box) return; const ok = await saveNote(id, box.value.trim()); if (!ok && !ui.errors.length) toast('No changes to save.'); return; }
  const rc = T.closest('[data-recheckbt]'); if (rc) { const id = +rc.dataset.recheckbt, vals = { le: V('rc_le'), lo: V('rc_lo'), cad: V('rc_cad'), none: V('rc_none') }; let res = null;
    const f0 = facById(id), pre = f0 && (updateBtCheck(f0, vals)); if (pre) { $('#rc_err').innerHTML = '<div class="err">' + esc(pre) + '</div>'; return; }
    await act(() => { res = updateBt(facById(id), vals, me(), meName()); if (res.err) return false; });
    if (res && res.err) { toast(res.err); return; }
    if (res && !ui.errors.length) { const f = facById(id); toast(!res.changed ? 'Rechecked. The last delivery dates are the same' + (res.cadChanged ? ' (enteral frequency updated)' : '') + '.' : 'Dates recalculated. Recommended date of service: ' + (f.dates ? fmt(f.dates.dos) : 'none yet') + (res.dropped ? '. The date picked by hand was replaced.' : '.')); }
    return; }
  const svc = T.closest('[data-savects]'); if (svc) { const id = ui.openFac, list = readContacts('fac_edcts'), er = ceErr('fac_edcts'); if (er) { $('#fac_ederr').innerHTML = '<div class="err">' + esc(er) + '</div>'; return; } let r = null;
    await act(() => { r = saveContacts(facById(id), list, meName()); }, 'Contacts saved');
    if (r && r.removedInPortal && !ui.errors.length) toast('Saved. ' + r.removedInPortal + ' removed contact' + (r.removedInPortal > 1 ? 's are' : ' is') + ' still in the portal: remove ' + (r.removedInPortal > 1 ? 'them' : 'it') + ' there yourself.');
    return; }
  const cb = T.closest('[data-selfac]'); if (cb) { const i = +cb.dataset.selfac; cb.checked ? ui.sel.add(i) : ui.sel.delete(i); e.stopPropagation(); bkCount(); return; }
  if (T.id === 'bk_all') { document.querySelectorAll('[data-selfac]').forEach(x => { x.checked = T.checked; T.checked ? ui.sel.add(+x.dataset.selfac) : ui.sel.delete(+x.dataset.selfac); }); bkCount(); return; }
  if (T.closest('#bkbox > summary')) setTimeout(() => { const d = $('#bkbox'); ui.bkOpen = !!(d && d.open); });
  // "Facility page" link inside a task row: opens the facility, not the task (Ctrl/middle-click still opens a new tab)
  const fp = T.closest('[data-facpage]'); if (fp) { if (e.ctrlKey || e.metaKey || e.shiftKey) return; e.preventDefault(); ui.openWork = null; ui.openFac = +fp.dataset.facpage; ui.openTask = ui.openGroup = null; ui.answer = null; renderLayer(); return; }
  const rm = T.closest('[data-remind]'); if (rm) { e.stopPropagation(); const key = rm.dataset.remind; let why = '', who = ''; rm.disabled = true;
    await act(() => { const t = taskByKey(key); who = t ? nameOf(t.assignee) : ''; why = sendReminder(t, me(), meName()); if (why) return false; });
    if (why) toast(why); else if (!ui.errors.length) toast('Reminder sent to ' + who + '. No more reminders on this task for 24 hours.'); return; }
  const r3 = T.closest('[data-e3remind]'); if (r3) { e.stopPropagation(); const id = +r3.dataset.e3remind; let why = '', who = ''; r3.disabled = true;
    await act(() => { const f = facById(id); who = f ? e3Names(f).join(' and ') || 'the wound rep and regional' : ''; why = sendE3Reminder(f, me(), meName()); if (why) return false; });
    if (why) toast(why); else if (!ui.errors.length) toast('Follow-up on the contacts request sent to ' + who + '. No more follow-ups for 24 hours.'); return; }
  const mb = T.closest('[data-mtby]'); if (mb) { ui.myF.by = mb.dataset.mtby; render(); return; }
  const cf = T.closest('[data-clearf]'); if (cf) { if (cf.dataset.clearf === 'my') Object.assign(ui.myF, { fac: '', corp: '' }); else ui.allF = { lead: '', who: '', fac: '', corp: '' }; render(); return; }
  const ds = T.closest('[data-donesort]'); if (ds) { const k = ds.dataset.donesort; ui.doneSort = ui.doneSort.k === k ? { k, dir: -ui.doneSort.dir } : { k, dir: k === 'on' ? -1 : 1 }; render(); return; }
  if (T.closest('[data-doneall]')) { ui.doneAll = !ui.doneAll; render(); return; }
  if (typeof analyticsClick === 'function' && analyticsClick(T)) return;
  const tk = T.closest('[data-task]'); if (tk) { ui.openWork = null; ui.openTask = tk.dataset.task; ui.openFac = ui.openGroup = ui.openNf = null; ui.answer = null; renderLayer(); return; }
  const fr = T.closest('[data-fac]'); if (fr && !T.closest('select') && !T.closest('textarea')) { ui.editOpen = null; ui.openWork = null; ui.openFac = +fr.dataset.fac; ui.openTask = ui.openGroup = ui.openNf = null; renderLayer(); return; }
  const eg = T.closest('[data-editgrp]'); if (eg) { ui.openGroup = eg.dataset.editgrp; ui.openWork = ui.openTask = ui.openFac = null; renderLayer(); return; }
  if (T.id === 'reload') { ui.errors = []; await act(async () => { }); return; }
  if (T.id === 'refresh') { await act(async () => { }, 'Up to date'); return; }
  if (T.id === 'signout') { STORE.signOut(); return; }
  const sc = T.closest('[data-showce]'); if (sc) { const b = document.getElementById(sc.dataset.showce); if (b) { b.hidden = false; const i = b.querySelector('input'); if (i) i.focus(); } sc.hidden = true; return; }
  // transfer notice task: add the pasted contacts, ✕ one, add one back
  const ntr = T.closest('[data-ntreset]'); if (ntr && ui.openTask) { const t = taskByKey(ui.openTask), s = noticeState(t); s.edited = false; s.body = ''; $('#nt_body').innerHTML = noticeBody(facById(t.fac)); ntr.hidden = true; $('#nt_edmsg').textContent = ''; return; }
  const nta = T.closest('[data-ntadd],[data-ntmail],[data-ntx],[data-ntback]'); if (nta && ui.openTask) {
    const t = taskByKey(ui.openTask); if (!t) return; const s = noticeState(t);
    if (nta.dataset.ntadd) {
      const raw = V('nt_paste'); if (!raw) { s.msg = 'Paste the contacts first (click in the box, Ctrl+V).'; }
      else { const r = parseContactsPaste(raw, s.list); s.list.push(...r.list); r.noEmail.forEach(n => { if (!s.noEmail.includes(n)) s.noEmail.push(n); });
        s.msg = r.list.length ? 'Added ' + r.list.length + (r.list.length === 1 ? ' contact.' : ' contacts.') : EMAIL_IN.test(raw) ? 'Nothing new: everyone in that paste is already on the list.' : 'No email addresses in that paste. Copy the contacts table from the portal and try again.';
        $('#nt_paste').value = ''; }
    } else if (nta.dataset.ntmail) {
      // emails typed by hand: email only, any number, separated by commas, spaces or semicolons
      const words = V('nt_extra').split(/[\s,;]+/).filter(Boolean), bad = words.filter(w => !validEmail(w));
      if (!words.length) s.msg = 'Type an email address first.';
      else if (bad.length) { s.msg = 'Not an email address: ' + bad.join(', ') + '. Nothing was added; fix it and click "Add email" again.'; }
      else { const have = new Set(s.list.map(c => lc(c.email))), add = [...new Set(words.map(lc))].filter(e => !have.has(e));
        add.forEach(e => { s.list.push({ name: e, dept: '', email: e, typed: true }); s.off.delete(e); });
        s.msg = add.length ? 'Added ' + add.length + (add.length === 1 ? ' email.' : ' emails.') : 'Already on the list.'; $('#nt_extra').value = ''; }
    } else if (nta.dataset.ntx) s.off.add(nta.dataset.ntx); else s.off.delete(nta.dataset.ntback);
    $('#nt_box').outerHTML = noticeBox(t); $('#tf_err').innerHTML = ''; return;
  }
  if (T.id === 'tf_ex') { fillExample(taskByKey(ui.openTask)); return; }
  if (T.id === 'csv') { trackerCsv(); return; }
  if (T.id === 'loadarch') { ui.busy = true; try { await STORE.load({ archived: true }); } finally { ui.busy = false; } ui.trackerFilter = 'all'; render(); toast('Archived facilities loaded'); return; }
  const tm = T.closest('[data-trkmode]'); if (tm) { ui.trkMode = tm.dataset.trkmode; render(); return; }
  const cps = T.closest('[data-cpsave]'); if (cps) {
    const name = cps.dataset.cpsave, inp = [...document.querySelectorAll('[data-cprice]')].find(e => e.dataset.cprice === name), val = inp ? inp.value.trim() : '', g = grp(name);
    const err = m => { $('#cp_err').innerHTML = '<div class="err">' + esc(m) + '</div>'; };
    if (!g) return err(name + ' isn\'t in the app anymore. Reload the page.');
    if (!val) return err(g.price ? 'The price table can\'t be cleared. Type the right one for ' + g.name + '.' : 'Type the price table for ' + g.name + '.');
    if (val === (g.price || '')) { toast('No change'); return; }
    const fs = facsOfGroup(g.name).filter(f => !f.deleted), set = portalSetFacs(g);
    if (!confirm('Change the price table for ' + g.name + (g.price ? ' from "' + g.price + '"' : '') + ' to "' + val + '"?\n\nThis changes it for all ' + fs.length + ' facilit' + (fs.length === 1 ? 'y' : 'ies') + ' in this corporate: ' + fs.map(facName).join(', ') + '.' + (set.length ? '\n\n' + set.length + ' already set up in the portal (' + set.map(facName).join(', ') + '): their transition lead gets an "Update the portal" task.' : ''))) return;
    await act(() => { setCorpPrice(grp(name), val, me(), meName()); }, 'Price table saved for ' + g.name);
    return;
  }
  const tf = T.closest('[data-tfilter]'); if (tf) { ui.trackerFilter = tf.dataset.tfilter; render(); return; }
  const of = T.closest('[data-outfilter]'); if (of) { ui.outFilter = of.dataset.outfilter; render(); return; }
  // email-button answers (GDD "No", pumps "Checked")
  const qk = T.closest('[data-quick]'); if (qk) { const key = ui.openTask, a = qk.dataset.quick; await act(() => { const t = taskByKey(key); if (!t || done(t)) { toast('Already done.'); return false; } if (!TT[t.type].quick(t, a)) return false; finishTask(t, me(), meName()); }, 'Recorded "' + a + '"'); ui.answer = null; ui.openTask = null; renderLayer(); return; }
  if (T.closest('[data-noquick]')) { ui.answer = null; renderLayer(); return; }
  if (T.id === 'ro_go') { const key = ui.openTask, to = $('#ro').value; let why = '';
    const ok = await act(() => { const t = taskByKey(key); why = reopenTask(t, to, me(), meName()); if (why) return false; });
    if (why) { toast(why); return; }
    if (ok) { const t = taskByKey(key); if (t && done(t)) toast('Put back, but it closed itself again: what it asks for is already filled in. Change it on the ' + (t.fac ? 'facility' : 'corporate') + ' page instead.'); else if (!ui.errors.length) toast('Back in the queue for ' + nameOf(t.assignee) + '.'); }
    return; }
  if (T.id === 'fs_go') { const id = ui.openFac, f0 = facById(id), keys = [...document.querySelectorAll('[data-step]:checked:not(:disabled):not([data-wasdone])')].map(x => x.dataset.step);
    const all = stepChain(keys).filter(k => !stepIsDone(f0, k)), info = readPreInfo('fs_pi_', 0), err = stepProblem(f0, all) || preInfoProblem(all, info) || schedPast(all.concat(f0.email1 ? ['e1'] : []), info);
    if (err) { $('#fs_err').innerHTML = '<div class="err">' + esc(err) + '</div>'; return; }
    const ts = [...new Set(all.flatMap(k => stepTasks(f0, k)))], others = [...new Set(ts.map(t => t.assignee).filter(a => a && a !== me()))];
    if (!confirm('Mark ' + all.length + ' step' + (all.length > 1 ? 's' : '') + ' done for ' + facName(f0) + '?' + (ts.length ? '\n\nCloses: ' + ts.map(taskTitle).join('; ') + '.' : '\n\nNo open tasks to close.') + (others.length ? '\n\nEmails ' + others.map(nameOf).join(', ') + ' that ' + (ts.length > 1 ? 'they\'re' : 'it\'s') + ' not needed anymore.' : '') + (all.includes('price') || all.includes('emrc') ? '\n\nThe price table / EMR access applies to every facility in ' + f0.group + '.' : ''))) return;
    let res = null;
    await act(() => { res = markStepsDone(facById(id), keys, me(), meName(), info); if (res.err) return false; }, 'Marked done');
    if (res && res.err) toast(res.err);
    return; }
  if (T.id === 'tn_add') {
    const key = ui.openTask, text = ($('#tn_text') || {}).value || '';
    if (!text.trim()) { toast('Type a note first.'); return; }
    let err = ''; const keep = snapForm('#tf'); // what's typed in the task form so far stays after the redraw
    await act(() => { const t = taskByKey(key); err = addTaskNote(t, me(), meName(), text); if (err) return false; }, 'Note added');
    if (err) { toast(err); return; }
    Object.entries(keep).forEach(([id, v]) => { const el = document.getElementById(id); if (!el || !el.closest('#tf')) return; if (el.type === 'checkbox') el.checked = v; else if (el.type !== 'file') el.value = v; if (el.tagName === 'SELECT') { const w = el.closest('.combo'), ci = w && w.querySelector('.combo-in'); if (ci) ci.value = el.selectedIndex >= 0 && el.value !== '' ? el.options[el.selectedIndex].text : ''; } });
    return;
  }
  if (T.id === 're_go') {
    const key = ui.openTask, pick = $('#re').value, t0 = taskByKey(key), toLead = pick === '__lead', to = toLead ? (t0 ? taskLead(t0) : '') : pick;
    if (toLead && !to) { toast('This task has no transition lead.'); return; }
    await act(() => { const t = taskByKey(key); if (!t) return false; const who = toLead ? taskLead(t) : to; if (!who || lc(who) === lc(t.assignee)) return false; reassign(t, who, meName(), toLead); }, 'Reassigned to ' + (toLead ? 'the transition lead, ' : '') + nameOf(to));
    return;
  }
  if (T.id === 'bk_go') {
    const sel = [...ui.sel], err = m => { $('#bk_err').innerHTML = '<div class="err">' + esc(m) + '</div>'; };
    const ch = { rep: V('bk_rep'), clin: V('bk_clin'), acct: V('bk_acct'), am: V('bk_am'), mkt: V('bk_mkt') };
    for (const [k, id, label] of [['ctl', 'bk_ctl', 'Gentell WC Transition Lead'], ['wound', 'bk_w', 'Wound and Product Specialist'], ['regional', 'bk_r', 'Regional Manager']]) { const rd = k === 'ctl' ? readCtl : readPerson; if (V(id) && !rd(id)) return err('Pick the ' + label + ' from the list (start typing their name' + (k === 'ctl' ? ', or Use regional' : '') + ').'); ch[k] = rd(id); }
    if (!sel.length) return err('Tick the facilities to change first.');
    if (!Object.values(ch).some(Boolean)) return err('Fill at least 1 box. Blank boxes aren\'t changed.');
    let res = null;
    const ok = await act(() => { res = bulkEdit(sel, ch, me(), meName()); if (!res.done) return false; }, 'Updated');
    if (!res) return;
    if (res.skipped.length) err((res.done ? 'Updated ' + res.done + ' facilit' + (res.done === 1 ? 'y' : 'ies') + '. ' : 'Nothing changed. ') + 'Not changed: ' + res.skipped.map(x => x[0] + ' (' + x[1] + ')').join('; '));
    else if (ok) { toast('Updated ' + res.done + ' facilit' + (res.done === 1 ? 'y' : 'ies')); ui.bkOpen = false; ui.sel.clear(); render(); }
    return;
  }
  if (T.id === 'bk_hgo') { const v2 = $('#bk_hold').value, sel = [...ui.sel]; if (!sel.length || !v2) { toast('Tick rows and pick a stage.'); return; } await act(() => { sel.forEach(i => { const f = facById(i); if (f && !!f.hold !== (v2 === 'On hold')) holdToggle(f, v2 === 'On hold', meName()); }); }, 'Updated ' + sel.length + ' facilities'); return; }
  const cp = T.closest('[data-copy]'); if (cp) {
    const to = cp.dataset.copy, src = document.querySelector(`[data-copysrc="${CSS.escape(to)}"]`).value; if (!src) { toast('Pick a corporate to copy from.'); return; }
    await act(() => { const g = grp(to), s = grp(src); if (!g || !s) return false; g.cov = { ...s.cov }; if (s.price !== g.price) g.priceReq = false; g.price = s.price; g.rep = s.rep; g.clin = s.clin; g.am = s.am; g.acct = s.acct; if (partialRule(s)) { g.ruleIndiv = [...s.ruleIndiv]; g.clinSame = !!s.clinSame; } else { delete g.ruleIndiv; delete g.clinSame; }
      st.tasks.filter(t => !t.fac && lc(t.group) === lc(to) && !done(t) && ['AREAS', 'PRICE', 'RULE'].includes(t.type)).forEach(t => finishTask(t, me(), meName() + ' (copied from ' + src + ')'));
      facsOfGroup(to).forEach(f => applyRule(f, g)); }, 'Copied from ' + src); return; }
  if (T.closest('[data-addcts]')) { const id = ui.openFac, v2 = readContacts('fac_cts'); if (!v2.length) return; const er = ceErr('fac_cts'); if (er) { $('#fac_err').innerHTML = '<div class="err">' + esc(er) + '</div>'; return; } await act(() => { addContacts(facById(id), v2, meName()); }, 'Contacts added'); return; }
  const ar = T.closest('[data-addrow]'); if (ar) { const box = document.getElementById(ar.dataset.addrow); box.insertAdjacentHTML('beforeend', ceRow(box.dataset.kind, !!box.dataset.withfac, {})); return; }
  const dr = T.closest('[data-delrow]'); if (dr) { const box = dr.closest('.ce'); if (box.querySelectorAll('.ce-row').length > 1) dr.closest('.ce-row').remove(); else dr.closest('.ce-row').querySelectorAll('input,select').forEach(x => x.value = ''); return; }
  const sb = T.closest('[data-segval]'); if (sb) { const id = sb.parentElement.dataset.seg, h = document.getElementById(id); h.value = sb.dataset.segval; segSync(id); h.dispatchEvent(new Event('change', { bubbles: true })); return; }
  if (T.closest('[data-applyall]')) { const t = taskByKey(ui.openTask); ruleFacs(t).forEach(f => { ['rep', 'clin', 'acct', 'am'].forEach(k => { const val = V(k), el = document.getElementById(k + '_' + f.id); if (el && val && val !== '__same') { el.value = val; el.dispatchEvent(new Event('change', { bubbles: true })); } }); const c = document.getElementById('ctl_' + f.id); if (c && readCtl('ctl')) c.value = V('ctl'); }); toast('Applied to all rows'); return; }
  if (T.closest('[data-covreset]')) { const id = ui.openFac; await act(() => { facById(id).cov = {}; }, 'Back to the corporate\'s areas of care'); return; }
  const sd = T.closest('[data-savedates]'); if (sd) { const id = +sd.dataset.savedates, dos = V('de_dos'); if (!dos) return; await act(() => saveDates(facById(id), dos, meName()), 'Dates saved'); return; }
  const rd = T.closest('[data-recdates]'); if (rd) { const id = +rd.dataset.recdates; await act(() => { const f = facById(id); saveDates(f, f.rec.dos, meName()); }, 'Back to recommended dates'); return; }
  const fa = T.closest('[data-fact]'); if (fa) {
    const id = ui.openFac, k = fa.dataset.fact;
    if (k === 'e2') await act(() => markEmail2(facById(id), meName()), 'Marked as sent by Chicago');
    if (k === 'e3done') await act(() => markE3Done(facById(id), meName()), 'Marked as taken care of. No more follow-ups.');
    if (k === 'sim_es') await act(() => { const f = facById(id); st.inbox.unshift({ _id: uid(), subject: 'RE: ' + ES_SUBJECT(f), from: esTo()[0], to: [amOf(f)], cc: [CFG.mailbox], received: st.today + 'T15:00:00Z', preview: 'Dr. Jane Smith, NPI 1234567890, jsmith@demo.com, prefers eSign.', path: '', processed: false }); }, 'Anthony replied (demo).');
    if (k === 'sim_e3') await act(() => { const f = facById(id); st.inbox.unshift({ _id: uid(), subject: 'RE: ' + E3_SUBJECT(f), from: f.wound.email, to: [CFG.mailbox], cc: [amOf(f)], received: st.today + 'T15:00:00Z', preview: 'Hi, the dietician is Jane Doe (jane.doe@demo.com). The facility booked the in-service for next Tuesday. Thanks!', path: '', processed: false }); }, 'The wound rep replied');
    if (k === 'corr') { if (!confirm('Send Chicago a CORRECTION email with the current dates?' + (facById(id).e1b && !facById(id).notice ? ' The Gentell WC Transition Lead gets a corrected facility email too.' : '') + (facById(id).notice ? ' The facility gets a corrected transfer notice too' + (facById(id).notice.edited ? ', in the standard wording (changes made to the first one aren\'t carried over).' : '.') : ''))) return; await act(() => sendEmail1(facById(id), true), 'Correction sent'); }
    if (k === 'del') { if (!confirm('Delete this facility? Its tasks close and any emails not sent yet are cancelled. Use it for test facilities or mistakes.')) return; const ok = await act(() => deleteFacility(facById(id), meName()), 'Deleted'); if (ok) { ui.openFac = null; renderLayer(); } return; }
    if (k === 'hold') await act(() => { const f = facById(id); holdToggle(f, !f.hold, meName()); }, 'Saved');
    if (k === 'sim_e2') await act(() => { const f = facById(id); st.inbox.unshift({ _id: uid(), subject: facName(f) + ' - Transfer from GNS Chicago to Lakewood', from: 'chicago.rep@demo.gentell.com', to: ['facility@demo.com'], cc: [CFG.mailbox, f.rep], received: st.today + 'T14:00:00Z', preview: 'Hello, I hope you\'re doing well! We are pleased to inform you…', path: '', processed: false }); }, 'The transfer notice arrived in the mailbox');
    return;
  }
  const rt = T.closest('[data-retry]'); if (rt) {
    const key = rt.dataset.retry, split = s => (s || '').split(/[;,\s]+/).map(lc).filter(Boolean);
    const to = split(document.querySelector(`[data-rto="${CSS.escape(key)}"]`).value), cc = split(document.querySelector(`[data-rcc="${CSS.escape(key)}"]`).value);
    const bad = [...to, ...cc].filter(e => !validEmail(e)); if (!to.length || bad.length) { toast(!to.length ? 'Put at least 1 address in To.' : 'Not an email: ' + bad.join(', ')); return; }
    await act(() => { const m = st.mails.find(x => x.key === key); if (!m) return false; m.to = to; m.cc = cc.filter(e => !to.includes(e)); m.status = 'Queued'; m.error = ''; m.sendOn = new Date(Date.now() - 60000).toISOString(); }, 'It goes out within 5 minutes'); return; }
  const ra = T.closest('[data-retryall]'); if (ra) { const keys = ra.dataset.retryall.split('|'); await act(() => { let n = 0; for (const m of st.mails) if (keys.includes(m.key) && m.status === 'Failed') { m.status = 'Queued'; m.error = ''; m.sendOn = new Date(Date.now() - 60000).toISOString(); n++; } return n ? undefined : false; }, 'They go out within 5 minutes'); return; }
  const cm = T.closest('[data-cancelmail]'); if (cm) { const key = cm.dataset.cancelmail; await act(() => { const m = st.mails.find(x => x.key === key); if (!m) return false; m.status = 'Cancelled'; }, 'Cancelled'); return; }
  if (T.id === 'addperson') { const tb = document.querySelector('.team tbody') || document.querySelector('.team'); tb.insertAdjacentHTML('beforeend', `<tr data-pi="n"><td><input type="text" class="p-name"></td><td><input type="text" class="p-email" placeholder="name@gentell.com"></td><td><input type="checkbox" class="p-am"></td><td><input type="checkbox" class="p-rep"></td><td><input type="text" class="p-ext" style="width:60px"></td><td><input type="checkbox" class="p-admin"></td><td><button type="button" class="btn sm" data-delperson>Remove</button></td></tr>`); return; }
  const dp = T.closest('[data-delperson]'); if (dp) { dp.closest('tr').remove(); return; }
  if (T.id === 'findemails') {
    const rows = [...document.querySelectorAll('.team tr[data-pi]')].filter(r => !r.querySelector('.p-email').value.trim() && r.querySelector('.p-name').value.trim());
    let found = 0;
    for (const r of rows) { try { const res = await STORE.searchPeople(r.querySelector('.p-name').value.trim()); if (res.length === 1 || (res[0] && lc(res[0].name) === lc(r.querySelector('.p-name').value))) { r.querySelector('.p-email').value = res[0].email; found++; } } catch (err) { toast(err.message); break; } }
    toast(found + ' of ' + rows.length + ' found. Check them, then "Save settings".'); return;
  }
  if (T.id === 'nextDay') { st.today = addWork(st.today, 1); await act(() => { }, 'Now ' + fmt(st.today)); return; }
  if (T.id === 'reset') { await STORE.init(); ui.view = 'new'; ui.openWork = ui.openTask = ui.openFac = ui.openGroup = null; ui.errors = []; render(); toast('Demo reset'); return; }
});
function segSync(id) { const h = document.getElementById(id), g = document.querySelector(`[data-seg="${id}"]`); if (!h || !g) return; g.querySelectorAll('.segb').forEach(b => { const on = b.dataset.segval === h.value; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); }); }

// ---------- forms ----------
document.addEventListener('submit', async e => {
  e.preventDefault();
  const id = e.target.id;
  if (id === 'rq') { await submitRequest(); return; }
  if (id === 'tf') {
    const key = ui.openTask, t = taskByKey(key), msg = TT[t.type].validate(t);
    if (msg) { $('#tf_err').innerHTML = '<div class="err">' + esc(msg) + '</div>'; return; }
    if (t.type === 'FAC_NOTICE') { const n = noticeOn(noticeState(t)).length; if (!confirm('Send the transfer notice to ' + n + (n === 1 ? ' person' : ' people') + ' now?')) return; }
    // the FastCare screenshots are uploaded to SharePoint first; the task then saves where they are
    ui.shotSaved = {};
    if (t.type === 'FASTCARE' && (shotFor(t, 'fac') || shotFor(t, 'corp'))) {
      const sb = $('#tf button[type=submit]'); btnLoading(sb, true, 'Uploading…'); pressedBtn = sb;
      $('#tf_err').innerHTML = '<div class="meta">Uploading the screenshots…</div>';
      try { const f = facById(t.fac); for (const [w, pre] of [['fac', 'facility'], ['corp', 'corporate']]) { const s = shotFor(t, w); if (!s) continue; const name = pre + '-contacts-CT-' + pad(f.id) + '.jpg'; const r = await STORE.uploadFile('CT-' + pad(f.id), new File([s.blob], name, { type: 'image/jpeg' })); ui.shotSaved[w] = { name, path: r.path, url: r.url, data: r.data || '' }; } }
      catch (e) { btnLoading($('#tf button[type=submit]'), false); $('#tf_err').innerHTML = '<div class="err">A screenshot didn\'t upload: ' + esc(e.message || e) + '. Try again.</div>'; return; }
    }
    // what's on the form now is what gets saved, even if the panel is closed or another task opened while it saves
    const snap = snapForm('#tf'); let late = '';
    const ok = await act(() => { const t2 = taskByKey(key); if (!t2 || done(t2)) { toast('Someone already finished this task.'); return false; }
      formSnap = snap; try { late = TT[t2.type].validate(t2); if (late) return false; TT[t2.type].done(t2, { by: me(), byName: meName() }); } finally { formSnap = null; } finishTask(t2, me(), meName()); }, 'Done. Recorded as done by ' + meName() + '.');
    if (late) { const er = $('#tf_err'); if (er) er.innerHTML = '<div class="err">' + esc(late) + '</div>'; toast('Not saved: ' + late); }
    if (ok) { if (t.type === 'FASTCARE') { delete ui.shots.fc_fac; delete ui.shots.fc_corp; } if (t.type === 'FAC_NOTICE') ui.notice = null; ui.openTask = null;
      if (!ui.openWork && ['BRIGHTREE', 'PORTAL_SETUP'].includes(t.type) && !ui.errors.length && nextStep(facById(t.fac), t.type)) ui.next = { fac: t.fac, from: t.type };
      renderLayer(); }
    return;
  }
  if (id === 'fdet') {
    const fid = ui.openFac, f0 = facById(fid), has = x => !!document.getElementById(x);
    const vals = { name: V('fd_name'), pn: V('fd_pn'), addr: V('fd_addr'), grp: V('fd_grp'), newCorp: V('fd_newcorp'), noCorp: V('fd_none'), rep: V('fd_rep'), clin: V('fd_clin'), am: V('fd_am'), acct: V('fd_acct'), mkt: V('fd_mkt') !== mktOf(facById(ui.openFac) || {}) ? V('fd_mkt') : undefined, why: V('fd_why') };
    if (has('fd_w')) { vals.wound = readPerson('fd_w'); vals.woundRaw = V('fd_w'); vals.regional = readPerson('fd_r'); vals.regionalRaw = V('fd_r'); }
    if (has('fd_ctl')) { vals.ctl = readCtl('fd_ctl'); vals.ctlRaw = V('fd_ctl'); }
    if (has('fd_gdd')) { vals.gdd = V('fd_gdd'); vals.gddWh = V('fd_wh'); }
    if (has('fd_emrown') && !$('#fd_emrown').disabled) vals.emrOwn = V('fd_emrown');
    if (has('fd_le')) { vals.le = V('fd_le'); vals.lo = V('fd_lo'); vals.cad = V('fd_cad'); vals.none = V('fd_btnone'); }
    // check against what's on screen first, so a mistake shows next to the form; checked again on the latest data when saving
    let err = editFacilityCheck(f0, vals); if (err) { $('#fd_err').innerHTML = '<div class="err">' + esc(err) + '</div>'; return; }
    let res = null;
    await act(() => { res = editFacility(facById(fid), Object.assign({}, vals), me(), meName()); if (typeof res === 'string') return false; }, 'Saved');
    if (typeof res === 'string') { toast(res); return; }
    if (res && res.bt && res.bt.changed && !ui.errors.length) toast('Saved. Dates recalculated' + (res.bt.dropped ? ': the date picked by hand was replaced by the new recommended one.' : '.'));
    else if (res && res.closed && res.closed.length && !ui.errors.length) toast('Saved. Closed: ' + res.closed.map(taskTitle).join('; ') + '.' + (res.fcLeft ? ' ' + res.fcLeft : ''));
    else if (res && res.fcLeft && !ui.errors.length) toast('Saved. ' + res.fcLeft);
    return;
  }
  if (id === 'fcov') { const fid = ui.openFac, vals = {}; AREAS.forEach(a => vals[a] = V('fc_' + a)); await act(() => { const f = facById(fid), g = G(f); f.cov = {}; AREAS.forEach(a => { if (vals[a] && vals[a] !== (g.cov || {})[a]) f.cov[a] = vals[a]; }); }, 'Areas of care saved'); return; }
  if (id === 'gf') {
    const er = ceErr('ge_corp'); if (er) { $('#gf_err').innerHTML = '<div class="err">Corporate contacts: ' + esc(er) + '</div>'; return; }
    const name = ui.openGroup, vals = { rep: V('ge_rep'), clin: V('ge_clin'), am: V('ge_am'), acct: V('ge_acct'), mkt: V('ge_mkt'), price: V('ge_price'), emr: V('ge_emr'), contacts: readContacts('ge_corp'), note: V('ge_note'), sa: V('ge_sa'), ap: {}, cov: {} };
    ['rep', 'clin', 'acct', 'am', 'cov', 'ctl'].forEach(k => vals.ap[k] = V('ge_ap_' + k));
    if (V('ge_ctl') && !readCtl('ge_ctl')) { $('#gf_err').innerHTML = '<div class="err">Pick the Gentell WC Transition Lead from the list (start typing their name, or Use regional), or leave it blank.</div>'; return; }
    vals.ctl = readCtl('ge_ctl');
    const blankAp = ['rep', 'clin', 'acct', 'am', 'ctl'].filter(k => vals.ap[k] && !vals[k]);
    if (blankAp.length) { $('#gf_err').innerHTML = '<div class="err">' + esc(blankAp.map(posName).join(', ')) + ' is blank in the rule, so there\'s nothing to apply. Pick someone or untick it under "Apply to open facilities".</div>'; return; }
    const g0 = grp(name), ruleChanged = partialRule(g0) || ['rep', 'acct', 'am'].some(k => (vals[k] || '') !== (g0[k] || '')) || vals.clin !== ruleClinVal(g0);
    AREAS.forEach(a => vals.cov[a] = V('ge_cov_' + a));
    const ok = await act(() => {
      // the rep rule: only rewritten when it changed, so older corporates keep working exactly as before unless someone edits their rule
      const g = grp(name); if (ruleChanged) setRule(g, vals); g.cov = g.cov || {}; AREAS.forEach(a => { if (vals.cov[a]) g.cov[a] = vals.cov[a]; }); if (vals.price !== g.price) { g.priceAuto = false; g.priceReq = false; } g.price = vals.price; g.emr = vals.emr; g.contacts = vals.contacts.map(c => ({ first: c.first, last: c.last, dept: c.dept, note: c.note, email: c.email })); g.noteDone = vals.note; g.standalone = vals.sa;
      // Gentell WC Transition Lead on the corporate: fills facilities that have none (applyRule); "Apply to open facilities" overwrites
      if (vals.ctl) g.ctl = vals.ctl; else delete g.ctl;
      if (vals.mkt) g.mkt = vals.mkt; else delete g.mkt; // marketing rep: facilities without their own use it (mktOf)
      facsOfGroup(g.name).filter(f => !f.complete).forEach(f => { if (vals.ap.ctl) setCtl(f, vals.ctl, meName()); if (vals.ap.rep && !autoPending(f) && !(vals.ap.acct && isAutoAcct(vals.acct) && !f.email1 && !f.manualDates)) f.rep = vals.rep; if (vals.ap.clin) f.clin = vals.clin === '__same' ? f.rep : vals.clin; if (vals.ap.acct) f.acct = vals.acct; if (vals.ap.am) f.am = vals.am; if (vals.ap.cov) f.cov = {}; });
      st.tasks.filter(t => !t.fac && lc(t.group) === lc(g.name) && !done(t)).forEach(t => { if ((t.type === 'AREAS' && covKnown(g)) || (t.type === 'PRICE' && g.price) || (t.type === 'EMR' && g.emr) || (t.type === 'CORP_NOTE' && g.noteDone) || (t.type === 'RULE' && !facsOfGroup(g.name).some(f => ruleNeeds(f).length))) finishTask(t, me(), meName() + ' (edited the corporate)'); });
    }, 'Saved ' + name);
    if (ok) { ui.openGroup = null; renderLayer(); }
    return;
  }
  if (id === 'setf') {
    const r = readSettingsForm(); if (r.errs.length) { $('#set_err').innerHTML = '<div class="err">' + r.errs.map(esc).join('<br>') + '</div>'; return; }
    await act(() => { Object.assign(st.settings, r.val); }, 'Settings saved');
  }
});

// ---------- typing, picking, dragging ----------
let ppTimer = null;
document.addEventListener('input', e => {
  if (e.target.id === 'tq') { ui.q = e.target.value; const pos = e.target.selectionStart; render(); const n = $('#tq'); n.focus(); n.setSelectionRange(pos, pos); return; }
  if (e.target.classList.contains('pp')) {
    const inp = e.target, q = inp.value.trim(); if (/<[^>]+>$/.test(q)) return;
    clearTimeout(ppTimer); ppTimer = setTimeout(async () => { try { const res = await STORE.searchPeople(q); const dl = document.getElementById(inp.id + '_dl'); if (dl) dl.innerHTML = (inp.dataset.ctl ? `<option value="${USE_REG}"></option>` : '') + res.slice().sort(byName).map(p => `<option value="${esc(p.name + ' <' + p.email + '>')}"></option>`).join(''); } catch (err) { console.error(err); } }, 250);
  }
  if (e.target.id === 'rq_fac') ui.confirmDup = false;
});
document.addEventListener('input', e => { if (e.target.id === 'rq_fac') { corpInfo(); redrawCovFac(); redrawPrice(); redrawEmr(); if (PRE_INFO.some(k => V('rq_pre_' + k))) redrawPreInfo('rq_preinfo', 'rq_pi_', rqKeys(), rqFacs()); } });
// facility page: a step marked done is unticked (it wasn't actually done)
async function unmarkClick(box, k) {
  const id = ui.openFac, f = facById(id); if (!f) return;
  const recheck = () => { box.checked = true; };
  const pv = unmarkPreview(id, k);
  if (pv.err) { recheck(); $('#fs_err').innerHTML = '<div class="err">' + esc(pv.err) + '</div>'; return; }
  const lines = [...pv.tasks.map(t => (t.closed ? 'Closes for now: ' : t.back ? 'Back in the queue: ' : 'New task: ') + t.title + (t.closed ? '' : ' (' + t.who + (t.opens ? ', starts ' + fmt(t.opens) : '') + ')')),
    ...pv.mails.map(m => 'Email' + (m.day ? ' on ' + fmt(m.day) : ' now') + ': "' + m.subj + '" to ' + m.to)];
  const msg = 'Untick "' + stepLabel(k) + '" for ' + facName(f) + '?\n\n' + (lines.length ? lines.map(l => '• ' + l).join('\n') : 'No new tasks or emails yet. They come once the steps before it are done.') + (pv.tasks.some(t => !t.closed) ? '\n\nEach person gets an email about their task.' : '') + (['price', 'emrc'].includes(k) ? '\n\nThis applies to every facility in ' + f.group + '.' + (k === 'emrc' ? ' Use this when the corporate needs a new EMR login too.' : '') : '') + (f.complete && ['e2', 'gdd', 'e3', 'wr', 'es', 'esp'].includes(k) ? '\n\nThe facility won\'t show as complete until this is done.' : '');
  if (!confirm(msg)) { recheck(); return; }
  let res = null;
  await act(() => { res = unmarkStep(facById(id), k, me(), meName()); if (res.err) return false; }, 'Unticked "' + stepLabel(k) + '"');
  if (res && res.err) { toast(res.err); recheck(); }
}
document.addEventListener('change', async e => {
  const id = e.target.id;
  if (id === 'rq_files') addFiles(e.target.files);
  if (id === 'rq_covdiff') redrawCovFac();
  if (id === 'rq_pre_emrc') redrawEmr();
  if (id.startsWith('rq_pre_')) setTimeout(() => { const n = document.querySelectorAll('.predone input:checked').length, c = $('#rq_precount'); if (c) c.textContent = n ? n + ' ticked' : ''; });
  // "Already done": later steps imply the earlier ones
  for (const pre of ['rq_pre_', 'fs_pre_']) {
    if (!id.startsWith(pre)) continue;
    const k = id.slice(pre.length), set = (x, v) => { const el = document.getElementById(pre + x); if (el && !el.disabled && !el.dataset.wasdone) el.checked = v; };
    if (e.target.dataset.wasdone) { if (!e.target.checked) unmarkClick(e.target, k); continue; }
    if (e.target.checked) (PRE_IMPLY[k] || []).forEach(x => set(x, true));
    else Object.keys(PRE_IMPLY).forEach(x => { if (PRE_IMPLY[x].includes(k)) set(x, false); });
    if (pre === 'rq_pre_') redrawPreInfo('rq_preinfo', 'rq_pi_', rqKeys(), rqFacs());
    else { const f = facById(ui.openFac); if (f) redrawPreInfo('fs_preinfo', 'fs_pi_', fsKeys(f), [{ name: facName(f), f }]); }
  }
  const pg = id.match(/^(rq_pi_|fs_pi_)gdd_(\d+)$/); if (pg) { const b = document.getElementById(pg[1] + 'whb_' + pg[2]); if (b) b.hidden = e.target.value !== 'Yes'; }
  if (id === 'fc_grp') { const b = $('#fc_newbox'); if (b) b.hidden = e.target.value !== 'New corporate…'; }
  if (id === 'fd_grp') { const b = $('#fd_newbox'); if (b) b.hidden = e.target.value !== 'New corporate…'; }
  if (['de_ord', 'de_dos', 'de_del'].includes(id)) deLive(id);
  if (/(^|_)acct(_\d+)?$/.test(id)) syncRepLocks();
  if (id === 'sc_rep') { const t = taskByKey(ui.openTask), f = t && (t.nf ? nfById(t.nf) : facById(t.fac)); if (f && f.dates) { ui.scRep = e.target.value && e.target.value !== V('sc_auto') ? { fac: f.id, rep: e.target.value } : null; const w = $('#sc_warn'); if (w) w.innerHTML = autoRepWarn(f, e.target.value, f.dates.ord).map(x => '<div class="err" style="margin-top:6px">' + esc(x) + '</div>').join(''); } }
  if (e.target.type === 'hidden') segSync(id);
  if (e.target.classList.contains('ce-dept')) { const n = e.target.closest('.ce-row').querySelector('.ce-note'); n.hidden = e.target.value !== 'Other'; }
  if (id === 'g') { const b = $('#whbox'); if (b) b.hidden = e.target.value !== 'Yes'; }
  const np = id.match(/^de_push_(\d+)$/); if (np) { const fid = +np[1], push = e.target.checked; await act(() => { const f = facById(fid); if (!f || !!f.noPush === !push) return false; f.noPush = !push; f.noPushBy = meName(); }, push ? 'Pushed out' : 'Not pushed out: back to the original dates'); return; }
  if (id === 'fd_gdd') { const b = $('#fd_whbox'); if (b) b.hidden = e.target.value !== 'Yes'; }
  const ln = e.target.dataset && e.target.dataset.leadnote; if (ln) { const val = e.target.value.trim(); setTimeout(async () => { const nx = document.activeElement && document.activeElement.dataset ? document.activeElement.dataset.leadnote : null; await saveNote(+ln, val); if (nx) { const el = document.querySelector(`[data-leadnote="${nx}"]`); if (el) { el.focus(); el.setSelectionRange(el.value.length, el.value.length); } } }); }
  if (id === 'who') { const p = person(e.target.value); st.me = { email: lc(p.email), name: p.name }; ui.openWork = ui.openTask = ui.openFac = ui.openGroup = null; render(); }
  if (id === 'forwho') { ui.forWho = e.target.value === me() ? null : e.target.value; Object.assign(ui.myF, { fac: '', corp: '' }); render(); }
  if (id === 'mt_fac' || id === 'mt_corp') { ui.myF[id.slice(3)] = e.target.value; render(); }
  if (['at_lead', 'at_who', 'at_fac', 'at_corp'].includes(id)) { ui.allF[id.slice(3)] = e.target.value; render(); }
  if (typeof analyticsChange === 'function') analyticsChange(e.target);
  const li = e.target.closest && e.target.closest('[data-linkin]'); if (li && li.value) { const mid = li.dataset.linkin, fid = +li.value; await act(() => { const m = st.inbox.find(x => String(x._id) === String(mid)); if (m) { m.fac = fid; m.processed = true; } }, 'Linked'); }
});
document.addEventListener('keydown', e => { if (e.key === 'Escape' && (ui.openWork || ui.openTask || ui.openFac || ui.openGroup || ui.openNf || ui.next)) { ui.openWork = ui.openTask = ui.openFac = ui.openGroup = ui.openNf = ui.next = null; renderLayer(); } if (e.key === 'Enter' && e.target.classList && e.target.classList.contains('task')) e.target.click(); });
function addFiles(list) { ui.dropped = [...ui.dropped, ...list]; const l = $('#rq_list'); if (l) l.textContent = ui.dropped.map(f => f.name).join(', '); }
document.addEventListener('dragover', e => { const z = e.target.closest && e.target.closest('#rq_drop'); if (z) { e.preventDefault(); z.classList.add('over'); } });
document.addEventListener('dragleave', e => { const z = e.target.closest && e.target.closest('#rq_drop'); if (z) z.classList.remove('over'); });
document.addEventListener('drop', e => {
  const z = e.target.closest && e.target.closest('#rq_drop'); if (!z) return; e.preventDefault(); z.classList.remove('over');
  if (e.dataTransfer.files && e.dataTransfer.files.length) addFiles(e.dataTransfer.files);
  else $('#rq_list').innerHTML = '<div class="err">Outlook didn\'t hand over a file. Browsers can\'t take emails dragged straight from Outlook. Forward the email to ' + esc(CFG.mailbox) + ' instead, or drag it to your desktop first, then drag that file here.</div>';
});

boot();

// ---------- info buttons ----------
// Helper text (.hint under a field, .sub under a page title) is tucked behind a small "i" button next to the label or title.
function infoize(root) {
  root.querySelectorAll('.hint:not([data-tipped]), p.sub:not([data-tipped])').forEach(h => {
    h.dataset.tipped = '1';
    if (!h.textContent.trim()) { h.remove(); return; }
    let anchor = null;
    if (h.classList.contains('hint')) { const fld = h.closest('.field'); anchor = fld && fld.querySelector(':scope > label'); }
    else { let p = h.previousElementSibling; if (p && /^H[12]$/.test(p.tagName)) anchor = p; }
    if (!anchor) return;
    const w = document.createElement('span'); w.className = 'infow';
    w.innerHTML = `<button type="button" class="info" aria-label="More info" aria-expanded="false">${INFO_SVG}</button>`;
    const tip = document.createElement('span'); tip.className = 'tip'; tip.setAttribute('role', 'note');
    while (h.firstChild) tip.appendChild(h.firstChild);
    w.appendChild(tip); anchor.appendChild(w); h.remove();
  });
}
document.addEventListener('click', e => {
  const b = e.target.closest('.info');
  document.querySelectorAll('.infow.open').forEach(w => { if (!b || !w.contains(b)) { w.classList.remove('open'); w.firstChild.setAttribute('aria-expanded', 'false'); } });
  if (b) { e.preventDefault(); e.stopPropagation(); const w = b.parentNode, on = !w.classList.contains('open'); w.classList.toggle('open', on); b.setAttribute('aria-expanded', String(on)); if (on) placeTip(w); }
}, true);
document.addEventListener('keydown', e => { if (e.key === 'Escape') document.querySelectorAll('.infow.open').forEach(w => w.classList.remove('open')); });
new MutationObserver(() => { infoize(document.getElementById('main')); infoize(document.getElementById('layer')); }).observe(document.body, { childList: true, subtree: true });
function placeTip(w) { const t = w.querySelector('.tip'); if (!t) return; t.style.left = ''; const r = t.getBoundingClientRect(); if (r.width && r.right > innerWidth - 8) t.style.left = (-8 - (r.right - innerWidth + 8)) + 'px'; }
document.addEventListener('mouseover', e => { const w = e.target.closest && e.target.closest('.infow'); if (w) placeTip(w); });
document.addEventListener('focusin', e => { const w = e.target.closest && e.target.closest('.infow'); if (w) placeTip(w); });

// ---------- screenshots (FastCare task, Settings test): paste or pick, shrink to a reasonable JPEG, preview ----------
// boxes are data-shot="<ctx>_<which>"; a paste goes to the box last clicked/focused, else the first empty one
let lastShotBox = null;
document.addEventListener('focusin', e => { const z = e.target.closest && e.target.closest('[data-shot]'); if (z) lastShotBox = z.dataset.shot; });
async function takeShot(file, key) {
  if (!file || !/^image\//.test(file.type)) return;
  const boxes = [...document.querySelectorAll('[data-shot]')].map(z => z.dataset.shot); if (!boxes.length) return;
  key = key || (boxes.includes(lastShotBox) ? lastShotBox : boxes.find(k => !ui.shots[k]) || boxes[0]);
  const t = ui.openTask && taskByKey(ui.openTask);
  const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = URL.createObjectURL(file); });
  const w = Math.min(1400, img.naturalWidth), h = Math.round(img.naturalHeight * w / img.naturalWidth), c = document.createElement('canvas'); c.width = w; c.height = h;
  const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, w, h); x.drawImage(img, 0, 0, w, h);
  const blob = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.88));
  ui.shots[key] = { task: t ? t.key : '', blob, url: URL.createObjectURL(blob) };
  redrawShot(key);
  if (key.startsWith('fc_')) { const n = document.getElementById('fc_nocts'); if (n) n.checked = false; }
}
function redrawShot(key) { const [ctx, which] = key.split('_'), z = document.getElementById('shot_' + key); if (z) z.outerHTML = shotZone(ctx, which, ui.shots[key]); }
document.addEventListener('paste', e => { const it = [...((e.clipboardData && e.clipboardData.items) || [])].find(i => i.type.startsWith('image/')); if (it && document.querySelector('[data-shot]')) { e.preventDefault(); takeShot(it.getAsFile()); } });
document.addEventListener('change', e => { const k = e.target.dataset && e.target.dataset.shotfile; if (k) takeShot(e.target.files[0], k); });
document.addEventListener('click', async e => {
  const x = e.target.closest && e.target.closest('[data-shotx]'); if (x) { delete ui.shots[x.dataset.shotx]; redrawShot(x.dataset.shotx); return; }
  if (e.target.id === 'estest') {
    if (!esTo().length) { toast('Put an email under "Provider and eSign info" and save Settings first.'); return; }
    e.target.disabled = true;
    const fake = { id: 0, name: 'Sample Facility', group: 'Sample Corporate' };
    const ok = await act(() => { mail({ key: 'm:TEST:es:' + uid(), code: 'TEST', to: esTo(), cc: [me()], link: 'none', noTag: true, subject: 'TEST: [CT-0000] Sample Facility- Provider and eSign info needed', body: '<p style="color:#6B6F75"><i>This is just a test so you can see what these emails will look like. No need to reply to this one. The real ones come 1 per facility, with the transition lead CC\'d.</i></p><hr>' + esignBody(fake, meName()) }); }, 'Test queued. It goes out from the mailbox within a few minutes.');
    e.target.disabled = false; return;
  }
  if (e.target.id === 'sendtest') {
    const picked = [['fac', 'test-facility-contacts.jpg'], ['corp', 'test-corporate-contacts.jpg']].filter(([w]) => ui.shots['test_' + w]);
    if (!picked.length) { toast('Paste a screenshot first.'); return; }
    e.target.disabled = true; const saved = {};
    try { for (const [w, name] of picked) { const r = await STORE.uploadFile('TEST', new File([ui.shots['test_' + w].blob], name, { type: 'image/jpeg' })); saved[w] = { name, path: r.path, data: r.data || '' }; } }
    catch (err) { e.target.disabled = false; toast('A screenshot didn\'t upload: ' + (err.message || err)); return; }
    const fake = { id: 0, name: 'Test Facility', group: '', contacts: [{ first: 'Sample', last: 'Contact', dept: 'Administrator', email: 'sample.contact@example.com' }], contactsShot: saved.fac || null, corpShot: saved.corp || null };
    const ok = await act(() => { mail(Object.assign({ key: 'm:TEST:' + uid(), code: 'TEST', to: [me()], link: 'none', subject: 'TEST: contacts request screenshots', body: '<p>This is a test. Below is the contacts part of the contacts request, the way the wound rep and regional see it. If the screenshots show here, it works.</p><hr>' + e3Contacts(fake) }, e3Attach(fake))); }, 'Test queued. It goes to you within about 5 minutes.');
    if (ok) { ui.testData = Object.assign(ui.testData || {}, ...Object.values(saved).map(v => ({ [v.name]: v.data }))); delete ui.shots.test_fac; delete ui.shots.test_corp; }
    return;
  }
});

// the sticky left menu sits right under the top bar, whatever its height
function setTopH() { const t = document.querySelector('.top'); if (t) document.documentElement.style.setProperty('--topH', t.offsetHeight + 'px'); }
window.addEventListener('resize', setTopH); window.addEventListener('load', setTopH); new ResizeObserver(setTopH).observe(document.querySelector('.top'));
// transfer notice task: Enter in the "Type their email" box adds it (instead of sending the form)
document.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.id === 'nt_extra') { e.preventDefault(); const b = document.querySelector('[data-ntmail]'); if (b) b.click(); } });
// transfer notice task: the lead changes the email's wording (kept until sent, only for this facility)
// notes box on the facility page / task / My work: say so while what's typed isn't saved
document.addEventListener('input', e => { const ta = e.target; if (!ta.dataset || !ta.dataset.leadnoteF) return; const box = ta.closest('.leadnotebox'), m = box && box.querySelector('.lnunsaved'); if (m) m.hidden = ta.value.trim() === (ta.dataset.saved || '').trim(); });
document.addEventListener('input', e => { if (e.target.id !== 'nt_body' || !ui.openTask) return; const s = noticeState(taskByKey(ui.openTask)); s.body = e.target.innerHTML; s.edited = true; const r = document.querySelector('[data-ntreset]'); if (r) r.hidden = false; const m = document.getElementById('nt_edmsg'); if (m) m.textContent = 'You changed this email.'; });
