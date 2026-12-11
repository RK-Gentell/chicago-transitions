'use strict';
/* =====================================================================
   Task types. Each one has:
   title(t)          what the task is called everywhere
   form(t)           the HTML inside the task drawer (instructions + fields)
   validate(t)       '' when the form is OK, otherwise the message to show
   done(t, ctx)      saves what the person entered (ctx = {by, byName})
   example(t)        demo mode only: fills the form
   opens(t)          tasks that wait for a date: the email sent on that date
   quick(t, answer)  tasks answerable straight from an email button
   ===================================================================== */

// ---------- form helpers ----------
// the Chicago (Gentell) name in small letters, shown wherever the portal name is once they differ
const chiTag = f => chiName(f) ? `<span class="chiname">Chicago: ${esc(f.name)}</span>` : '';
const optV = o => Array.isArray(o) ? o[0] : o, optL = o => Array.isArray(o) ? o[1] : o;
const sel = (id, opts, v, list) => (!list && opts.length === 2)
  ? `<div class="seg" role="group" data-seg="${id}">${opts.map(o => `<button type="button" class="segb ${optV(o) === v ? 'on' : ''}" data-segval="${esc(optV(o))}" aria-pressed="${optV(o) === v}">${esc(optL(o))}</button>`).join('')}</div><input type="hidden" id="${id}" value="${esc(v || '')}">`
  : `<select id="${id}">${[['', 'Select…'], ...opts].map(o => `<option ${optV(o) === v && v ? 'selected' : ''} value="${esc(optV(o))}">${esc(optL(o))}</option>`).join('')}</select>`;
const txt = (id, v, ph) => `<input type="text" id="${id}" value="${esc(v || '')}" placeholder="${esc(ph || '')}">`;
const dt = (id, v) => `<input type="date" id="${id}" value="${esc(v || '')}">`;
// small (i) button; the text shows on hover, focus or click
const INFO_SVG = '<svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true"><circle cx="12" cy="12" r="9.25" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M12 11v5.5" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/><circle cx="12" cy="7.9" r="1.05" fill="currentColor"/></svg>';
const tip = s => `<span class="infow"><button type="button" class="info" aria-label="More info" aria-expanded="false">${INFO_SVG}</button><span class="tip" role="note">${s}</span></span>`;
const fld = (label, inner, hint) => `<div class="field"><label>${label}</label>${inner}${hint ? `<div class="hint">${hint}</div>` : ''}</div>`;
const chk = (id, label, v) => `<label class="chk"><input type="checkbox" id="${id}" ${v ? 'checked' : ''}><span>${label}</span></label>`;
// formSnap: while a task's "Mark done" saves, V reads what was on the form when it was clicked (Nov 19 2026). The save reloads first;
// if the panel was closed or another task opened in that time, the form was gone and the task saved blanks (Optalis at Leonard).
let formSnap = null;
const V = id => { if (formSnap && Object.prototype.hasOwnProperty.call(formSnap, id)) return formSnap[id]; const e = document.getElementById(id); return e ? (e.type === 'checkbox' ? e.checked : e.value.trim()) : ''; };
function snapForm(sel) { const o = {}, box = document.querySelector(sel); if (box) box.querySelectorAll('input[id],select[id],textarea[id]').forEach(e => { o[e.id] = e.type === 'checkbox' ? e.checked : e.value.trim(); }); return o; }
const peopleOpts = list => list.map(p => [lc(p.email), p.name]).sort((a, b) => String(a[1]).localeCompare(String(b[1]), undefined, { sensitivity: 'base' }));
// a rule box where blank means "picked per facility"
const selPer = (id, opts, v) => sel(id, opts, v, true).replace('<option  value="">Select…</option>', '<option value="">Per facility</option>').replace('<option value="">Select…</option>', '<option value="">Per facility</option>');
// person picker: type a name, pick from the company address book
const personPick = (id, val) => `<input type="text" id="${id}" class="pp" list="${id}_dl" autocomplete="off" placeholder="Start typing a name" value="${esc(val && val.name ? val.name + ' <' + val.email + '>' : '')}"><datalist id="${id}_dl"></datalist>`;
// the Gentell WC Transition Lead box: a person, or "Use regional" (the facility's Regional Manager, Nov 2 2026)
const ctlPick = (id, val) => `<input type="text" id="${id}" class="pp" data-ctl="1" list="${id}_dl" autocomplete="off" placeholder="Start typing a name, or Use regional" value="${esc(val && val.useRegional ? USE_REG : val && val.name ? val.name + ' <' + val.email + '>' : '')}"><datalist id="${id}_dl"><option value="${USE_REG}"></option></datalist>`;
function readCtl(id) { return lc(V(id).trim()) === lc(USE_REG) ? { useRegional: true } : readPerson(id); }
function readPerson(id) { const v = V(id); const m = v.match(/^(.*?)\s*<([^>]+)>$/); if (m && validEmail(m[2])) return { name: m[1].trim(), email: lc(m[2]) }; return null; }

// ---------- contact row editor ----------
function ceRow(kind, withFac, c) {
  c = c || {}; const opts = st.settings.depts.filter(d => !kind || d.type === kind).map(d => d.name);
  return `<div class="ce-row">${withFac ? `<input type="text" class="ce-fac" placeholder="Facility (blank = all)" value="${esc(c.fac || '')}">` : ''}<input type="text" class="ce-first" placeholder="First" value="${esc(c.first || '')}"><input type="text" class="ce-last" placeholder="Last" value="${esc(c.last || '')}"><select class="ce-dept"><option value="">Department…</option>${opts.map(o => `<option ${o === c.dept ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select><input type="text" class="ce-note" placeholder="Position (for Other)" value="${esc(c.note || '')}" ${c.dept === 'Other' ? '' : 'hidden'}><input type="text" class="ce-email" placeholder="Email" value="${esc(c.email || '')}"><button type="button" class="btn sm" data-delrow aria-label="Remove this contact">Remove</button></div>`;
}
function contactEditor(id, kind, withFac, rows) { rows = rows && rows.length ? rows : [{}]; return `<div class="ce" id="${id}" data-kind="${kind || ''}" data-withfac="${withFac ? 1 : ''}">${rows.map(r => ceRow(kind, withFac, r)).join('')}</div><button type="button" class="btn sm" data-addrow="${id}">+ Add another contact</button>`; }
function readContacts(id) {
  const box = document.getElementById(id); if (!box) return [];
  return [...box.querySelectorAll('.ce-row')].map(r => ({ fac: r.querySelector('.ce-fac') ? r.querySelector('.ce-fac').value.trim() : '', first: r.querySelector('.ce-first').value.trim(), last: r.querySelector('.ce-last').value.trim(), dept: r.querySelector('.ce-dept').value, note: r.querySelector('.ce-note').value.trim(), email: r.querySelector('.ce-email').value.trim() })).filter(c => c.first || c.last || c.email || c.dept);
}
function ceErr(id) {
  const cs = readContacts(id);
  for (let i = 0; i < cs.length; i++) {
    const c = cs[i];
    if (!c.dept) return 'Contact ' + (i + 1) + ': pick a department.';
    if (c.dept === 'Other' && !c.note) return 'Contact ' + (i + 1) + ': "Other" needs the position.';
    if (c.email && !validEmail(c.email)) return 'Contact ' + (i + 1) + ': "' + c.email + '" isn\'t an email address.';
  }
  return '';
}
function setContacts(id, rows) { const box = document.getElementById(id); if (!box) return; box.innerHTML = rows.map(r => ceRow(box.dataset.kind, !!box.dataset.withfac, r)).join(''); }
// screenshot boxes (FastCare task: facility + corporate contacts; Settings test). Paste (Ctrl+V) or pick an image.
// Kept in ui.shots until "Mark done" / "Send me a test" uploads them. which = 'fac' | 'corp'.
const shotFor = (t, which) => { const s = typeof ui !== 'undefined' && ui.shots && ui.shots['fc_' + which]; return s && s.task === t.key ? s : null; };
function shotZone(ctx, which, s) {
  const id = 'shot_' + ctx + '_' + which;
  return `<div class="drop shot" id="${id}" data-shot="${ctx}_${which}" tabindex="0">${s ? `<img src="${s.url}" alt="Screenshot"><div><button type="button" class="btn sm" data-shotx="${ctx}_${which}">Remove</button></div>` : `<b>Click here and press Ctrl+V</b> to paste a screenshot, or <label class="linkish" for="${id}_file">choose an image</label>`}<input type="file" id="${id}_file" data-shotfile="${ctx}_${which}" accept="image/*" hidden></div>`;
}
const contactTable = list => `<div class="tablewrap"><table><tr><th>First</th><th>Last</th><th>Department</th><th>Email</th><th>From</th></tr>${list.map(c => `<tr><td>${esc(c.first) || '<span class="meta">no first name</span>'}</td><td>${esc(c.last)}</td><td>${esc(c.dept)}${c.note ? ' → "Note": ' + esc(c.note) : ''}</td><td>${esc(c.email)}</td><td>${esc(c.src)}</td></tr>`).join('')}</table></div>`;

// FastCare asks for the corporate / address only while they're still missing (they can be filled on the facility page first)
const fcNeed = t => { const n = t.need || {}, f = facById(t.fac) || {}; return { corp: !!n.corp && !f.group, addr: !!n.addr && !f.address }; };
// ---------- the task types ----------
const TT = {
  RULE: {
    title: t => t.group === '__nocorp' ? 'Pick the reps (corporate not known yet)' : 'Pick the reps for ' + t.group,
    form: t => {
      const fs = ruleFacs(t), R = peopleOpts(repList()), A = peopleOpts(amList()), g = t.group === '__nocorp' ? null : grp(t.group);
      const has = g && partialRule(g) && ruleText(g);
      // a row's box: needed → a dropdown; already set (by the rule or on the facility) → shown, still changeable
      const cell = (f, p) => { const opts = p === 'am' ? A : R, v = p === 'clin' ? f.clin : p === 'acct' ? f.acct : p === 'am' ? f.am : f.rep, need = ruleNeeds(f).includes(p) || (p === 'am' && !f.am && !(g && g.am)) || (p === 'rep' && !f.rep && !autoPending(f));
        if (p === 'rep' && autoPending(f)) return `<td>${sel(p + '_' + f.id, opts, '', true)}</td>`; // locked by syncRepLocks: picked at scheduling
        return `<td class="${need ? 'need' : ''}">${sel(p + '_' + f.id, opts, v, true)}${!v && !need ? `<div class="meta">${p === 'clin' ? 'same as intake' : p === 'acct' ? (g && g.acct ? 'from the rule' : 'none') : 'from the rule'}</div>` : ''}</td>`; };
      // Gentell WC Transition Lead: anyone in the company address book, typed in per facility (or once in the top row)
      const ctlCell = f => `<td class="${ctlNeeded(f) ? 'need' : ''}">${ctlPick('ctl_' + f.id, f.ctl)}</td>`;
      const onlyCtl = fs.length && fs.every(f => ruleNeeds(f).every(p => p === 'ctl'));
      return `<div class="instr">${fs.length} facilit${fs.length === 1 ? 'y needs' : 'ies need'} ${onlyCtl ? 'a Gentell WC Transition Lead' : 'reps'} picked.${has ? ' The corporate rule fills some positions (' + esc(ruleText(g)) + '); pick the rest per facility.' : ''} Same people for all? Fill the top row and click "Apply to all" (blank boxes in the top row are skipped). Different per facility? Change the rows below. Boxes outlined in blue are the ones still needed.</div>
      <div class="card" style="padding:10px"><b>All facilities</b><div class="row">${fld('Intake rep', selPer('rep', R, has ? g.rep : ''))}${fld('Clinical rep', selPer('clin', [['__same', 'Same as intake rep'], ...R], has ? (g.clinSame ? '__same' : g.clin) : '__same'))}${fld('Account manager', selPer('acct', R, has ? g.acct : ''))}${fld('Transition lead', selPer('am', A, has ? g.am : ''))}${fld('Gentell WC Transition Lead' + tip('The Gentell person CC\'d on the transfer notice the app sends to the facility. Anyone at Gentell: start typing a name. CC\'d on the Chicago handoff email and the in-service &amp; contacts request.'), ctlPick('ctl', g && g.ctl))}</div><button type="button" class="btn sm" data-applyall="1">Apply to all ↓</button></div>
      <div class="tablewrap"><table class="ruletbl"><tr><th>Facility</th><th>Intake rep</th><th>Clinical rep</th><th>Account manager</th><th>Transition lead</th><th>Gentell WC Transition Lead</th></tr>${fs.map(f => `<tr><td>${esc(facName(f))}${chiTag(f)}</td>${['rep', 'clin', 'acct', 'am'].map(p => cell(f, p)).join('')}${ctlCell(f)}</tr>`).join('')}</table></div>
      ${fld('Why these reps? (optional)', txt('why', '', 'Goes in the email to the transition lead'))}
      ${t.group === '__nocorp' ? '' : onlyCtl ? chk('rulectl', 'Save the top row\'s Gentell WC Transition Lead as the corporate rule. Future facilities under this corporate get them automatically.', true) : chk('rule', 'Save the top row as the corporate rule. Future facilities under this corporate get the positions filled in automatically (including the Gentell WC Transition Lead); positions left blank are picked per facility each time.', true)}`;
    },
    example: t => { const r = repList()[0], a = amList()[0], o = { rep: lc(r.email), am: lc(a.email), clin: '__same', acct: lc(r.email), ctl: 'Kyle King <kyle.king@demo.gentell.com>' }; ruleFacs(t).forEach(f => { o['rep_' + f.id] = lc(r.email); o['am_' + f.id] = lc(a.email); }); return o; },
    validate: t => {
      const g = t.group === '__nocorp' ? null : grp(t.group), top = p => { const v = V(p); return p === 'clin' && v === '__same' ? '' : v; };
      if (V('rule') && !['rep', 'clin', 'acct', 'am'].some(p => top(p)) && V('clin') !== '__same' && !readCtl('ctl')) return 'To save a corporate rule, fill at least 1 position in the top row (or untick "Save the top row as the corporate rule").';
      if (V('ctl') && !readCtl('ctl')) return 'Top row: pick the Gentell WC Transition Lead from the list (start typing their name, or Use regional).';
      for (const f of ruleFacs(t)) {
        if (V('ctl_' + f.id) && !readCtl('ctl_' + f.id)) return facName(f) + ': pick the Gentell WC Transition Lead from the list (start typing their name, or Use regional).';
        if (ctlNeeded(f) && !readCtl('ctl_' + f.id) && !readCtl('ctl')) return facName(f) + ': pick the Gentell WC Transition Lead (or fill the top row).';
        // a blank row box takes the top row's value; a position the new rule fills counts as filled
        const willRule = p => V('rule') && g && (p === 'clin' ? !!V('clin') : !!top(p));
        const has = p => !!(V(p + '_' + f.id) || top(p) || willRule(p) || (p === 'clin' && V('clin') === '__same') || (p === 'am' && (f.am || (!V('rule') && g && g.am))) || (p !== 'am' && f[p]));
        const need = [...new Set(['rep', 'am', ...(V('rule') && g ? ['rep', 'clin', 'acct', 'am'].filter(p => p === 'clin' ? !V('clin') : !top(p)) : ruleNeeds(f).filter(p => p !== 'ctl'))])];
        const rowAcct = V('acct_' + f.id) || top('acct') || f.acct || (g && g.acct) || '';
        const miss = need.filter(p => !has(p) && !(p === 'rep' && !f.email1 && !f.manualDates && isAutoAcct(rowAcct)));
        if (miss.length) return facName(f) + ': pick the ' + miss.map(posName).join(', ') + ' (or fill the top row).';
      }
      return '';
    },
    done: (t, ctx) => {
      const g = grp(t.group), top = p => V(p) === '__same' ? '' : V(p);
      if (g && V('rule')) { setRule(g, { rep: V('rep'), clin: V('clin'), acct: V('acct'), am: V('am') }); const c = readCtl('ctl'); if (c) g.ctl = c; else delete g.ctl; }
      if (g && V('rulectl') && readCtl('ctl')) g.ctl = readCtl('ctl'); // only the Gentell WC Transition Lead: the rest of the rule stays as it is
      const byAm = {};
      // facilities that only needed a Gentell WC Transition Lead: their transition lead already knows about them
      const onlyCtl = new Set(ruleFacs(t).filter(f => ruleNeeds(f).every(p => p === 'ctl')).map(f => f.id)), amWas = {};
      ruleFacs(t).forEach(f => {
        amWas[f.id] = amOf(f);
        const c = readCtl('ctl_' + f.id) || readCtl('ctl'); if (c) setCtl(f, c, ctx ? ctx.byName : '');
        f.acct = V('acct_' + f.id) || top('acct') || f.acct || '';
        // account manager David: no intake rep until scheduling, David is the clinical rep (run() keeps it that way)
        if (autoPending(f)) { f.rep = ''; f.clin = V('clin_' + f.id) || top('clin') || f.clin || acctOf(f); }
        else {
        f.rep = V('rep_' + f.id) || top('rep') || f.rep || (g && g.rep) || '';
        f.clin = V('clin_' + f.id) || top('clin') || f.clin || (g && g.clin && !g.clinSame ? g.clin : '') || f.rep;
        }
        f.am = V('am_' + f.id) || top('am') || f.am || (g && g.am) || '';
        const a = amOf(f); if (onlyCtl.has(f.id) && a === amWas[f.id]) return;
        (byAm[a] = byAm[a] || []).push(f);
      });
      // skip facilities this transition lead already got a "New transition" for when the request came in
      Object.entries(byAm).map(([am, list]) => [am, list.filter(f => !st.mails.some(m => m.key === 'm:E2:' + f.req + ':' + lc(am)))]).filter(([, list]) => list.length).forEach(([am, list]) => mail({ key: 'm:E2:' + t.key + ':' + am, code: 'E2', to: [am], link: 'none', subject: 'New transition: ' + list.map(f => f.name).join(', '), body: `<p>${esc(ctx.byName)} assigned you ${list.length} facilit${list.length > 1 ? 'ies' : 'y'}${t.group === '__nocorp' ? '' : ' from <b>' + esc(t.group) + '</b>'}: ${list.map(f => esc(f.name) + ' (intake rep ' + (autoPending(f) ? 'picked at scheduling' : esc(nameOf(f.rep))) + ')').join(', ')}.</p>${V('why') ? '<p><b>Why these reps:</b> ' + esc(V('why')) + '</p>' : ''}<p><b>Background:</b> ${esc(list[0].why) || '-'}</p><p>All requests already went out.</p>${amFirstTasks(list)}` }));
    }
  },
  AREAS: {
    title: t => 'Areas of care for ' + t.group,
    form: t => { const g = grp(t.group) || { cov: {} }, have = AREAS.filter(a => g.cov && g.cov[a]); return (have.length ? `<div class="instr">Already filled in: ${have.join(', ')}. Just pick the rest (you can still change these).</div>` : '') + `<div class="row">${AREAS.map(a => fld(a + (g.cov && g.cov[a] ? ' <span class="tag">filled in</span>' : ''), sel('cov_' + a, covOpts(a), g.cov && g.cov[a], true))).join('')}</div>`; },
    example: t => { const g = grp(t.group) || { cov: {} }; const d = { cov_Enteral: 'Covered and Noncovered', cov_Ostomy: 'Covered Only', cov_Urological: 'Covered Only', cov_Respiratory: 'Covered Only', 'cov_Wound Care': "Don't Supply", cov_Supplements: "Don't Supply" }; AREAS.forEach(a => { if (g.cov && g.cov[a]) d['cov_' + a] = g.cov[a]; }); return d; },
    validate: () => AREAS.every(a => V('cov_' + a)) ? '' : 'Pick all 6.',
    done: t => { const g = grp(t.group); g.cov = {}; AREAS.forEach(a => g.cov[a] = V('cov_' + a)); }
  },
  PRICE: {
    title: t => 'Price table for ' + t.group,
    form: t => { const g = grp(t.group); return `<div><b>Areas of care and what we're supplying</b>${areasTableHtml(g)}</div><div class="meta">Facilities: ${facsOfGroup(g.name).map(x => esc(facName(x))).join(', ')}</div>${fld('"Price Table"', txt('price', g.price || '', 'e.g. Infinity (GNS G/XCEL25)'))}`; },
    example: () => ({ price: 'Infinity (GNS G/XCEL25)' }),
    validate: () => V('price') ? '' : 'Enter the price table.',
    done: t => { grp(t.group).price = V('price'); }
  },
  CORP_NOTE: {
    title: t => 'Corporate note for ' + t.group,
    form: t => `<div class="instr">portal.isgmed.com → "Corporates" → search <span class="q">${esc(t.group)}</span> → edit. Add this note:</div><div class="tablewrap"><table class="vals"><tr><td>Note</td><td><b>${esc(CORP_NOTE_TEXT)}</b></td></tr></table></div><div class="note">Facilities in this corporate can't be marked scheduled until this is done.</div>${chk('ok', 'Added the note to the corporate in the portal')}`,
    example: () => ({ ok: true }), validate: () => V('ok') ? '' : 'Tick when the note is in the portal.',
    done: t => { grp(t.group).noteDone = true; }
  },
  EMR: {
    title: t => 'EMR access for ' + t.group,
    form: t => { const gf = facsOfGroup(t.group).filter(x => !x.hold && !x.emrOwn), own = facsOfGroup(t.group).filter(x => !x.hold && !x.deleted && x.emrOwn); return `<div class="instr">Enter "Emr", "Emr Username" and "Emr Password" in the portal on each facility below. Save the QR code on the server in the "Authenticator" folder, named the username.</div><div class="note">Only the username goes in here. Facilities that come into this corporate later get the EMR info from the transition lead at portal setup, copied from these.</div><ul>${gf.map(x => '<li>' + esc(facName(x)) + (x.inPortal ? '' : ' <b>(not in the portal yet)</b>') + '</li>').join('')}</ul>${own.length ? '<div class="meta">Not on this login (each has its own EMR login and its own task): ' + own.map(x => esc(facName(x))).join(', ') + '.</div>' : ''}${fld('"Emr Username"', txt('user', grp(t.group).emr || '', 'e.g. ihcm.lakewood'))}${chk('ok', 'Entered in the portal on every facility above, and saved the QR code')}`; },
    example: () => ({ user: 'ihcm.lakewood', ok: true }),
    validate: () => V('user') && V('ok') ? '' : 'Enter the username and confirm it\'s in the portal.',
    // the facilities she covered: on the list and in Brightree now (the rest get the EMR info at portal setup)
    done: t => { const g = grp(t.group); g.emr = V('user'); g.emrNew = true; g.emrFacs = facsOfGroup(t.group).filter(x => !x.hold && x.inPortal && !x.emrOwn).map(x => x.id); }
  },
  // a facility with its own EMR login, not the corporate's (Dec 11 2026)
  EMR_OWN: {
    title: t => 'EMR access for ' + facName(facById(t.fac)) + ' (own login)',
    form: t => { const f = facById(t.fac); return `<div class="instr">This facility has its own EMR login, not the ${esc(f.group)} one. Enter "Emr", "Emr Username" and "Emr Password" in the portal on <b>${esc(facName(f))}</b>. Save the QR code on the server in the "Authenticator" folder, named the username.</div><div class="note">${esc((f.emrOwn && f.emrOwn.byName) || 'Someone')} marked it as having its own login${f.emrOwn && f.emrOwn.on ? ' on ' + fmt(f.emrOwn.on) : ''}. The transition lead gets a "Check EMR access" step when you're done.</div>${fld('"Emr Username"', txt('user', f.emrOwnUser || '', 'e.g. optalis.leonard'))}${chk('ok', 'Entered in the portal on this facility, and saved the QR code')}`; },
    example: () => ({ user: 'own.lakewood', ok: true }),
    validate: () => V('user') && V('ok') ? '' : 'Enter the username and confirm it\'s in the portal.',
    done: (t, ctx) => { const f = facById(t.fac); f.emrOwnUser = V('user'); f.emrOwnDone = st.today; f.emrOwnBy = ctx ? ctx.byName : ''; f.emrChecked = ''; f.emrCheckDue = true; }
  },
  EMR_ADD: {
    title: t => 'Confirm corporate added ' + facName(facById(t.fac)) + ' to the EMR login',
    form: t => { const m = mainCorp(G(facById(t.fac))); return `<div class="instr">${m ? 'The system asked ' + esc(m.first + ' ' + m.last) + ' (' + esc(m.email) + '). Mark done when they confirm.' : 'No corporate contact with an email on file. Ask the corporate or facility to add this facility to the group\'s EMR login (' + esc(G(facById(t.fac)).emr) + ').'}</div>${chk('ok', 'Corporate confirmed')}`; },
    example: () => ({ ok: true }), validate: () => V('ok') ? '' : 'Tick when they confirm.', done: () => { }
  },
  PORTAL_ADD: {
    title: t => 'Add ' + facName(facById(t.fac)) + ' to Brightree',
    form: t => { const f = facById(t.fac), g = G(f); return `<div class="kv"><div>Chicago name</div><div>${esc(f.name)}</div><div>Address</div><div>${esc(f.address)}</div><div>Corporate</div><div>${g.standalone ? '<b>None. Set it up as its own corporate named "' + esc(f.group) + '"</b>' : esc(f.group)}</div><div>Price table</div><div>${esc(g.price || (g.existing || g.oldPrice ? 'Already set up for this corporate' : ''))}</div></div><div class="meta">Add it if it isn't there yet. Already there? Just mark done.</div>${fld('Facility name as Brightree shows it (our portal name)', txt('pn', f.portalName || '', 'Waters Of Lagrange- 211526'), 'From now on this is the facility\'s name everywhere in the app and in every email. The Chicago name stays visible in small letters.')}`; },
    example: t => ({ pn: facById(t.fac).name + '- 2115' + (26 + t.fac) }),
    validate: () => V('pn') ? '' : 'Enter the name as Brightree shows it.',
    done: t => { const f = facById(t.fac); f.inPortal = true; f.portalName = V('pn'); }
  },
  PUMPS: {
    title: t => 'Pumps: ' + facName(facById(t.fac)),
    form: () => `<div class="instr">Check if GNS Chicago sent this facility pumps, and add any to "Pump Tracking" in the portal.</div><div class="note"><b>${esc(PUMP_RULE)}</b></div>${chk('c', 'Checked, and added any pumps')}`,
    example: () => ({ c: true }), validate: () => V('c') ? '' : 'Tick when you\'ve checked.',
    done: t => { facById(t.fac).pumps = 'checked'; },
    quick: (t, a) => a === 'Checked' ? (facById(t.fac).pumps = 'checked', true) : false
  },
  GDD: {
    title: t => 'GDD orders for ' + facName(facById(t.fac)) + '?',
    form: t => { const f = facById(t.fac); return `${fld('Did it get orders from GDD?', sel('g', ['Yes', 'No'], ['Yes', 'No'].includes(f.gdd) ? f.gdd : ''))}<div id="whbox" ${f.gdd === 'Yes' ? '' : 'hidden'}>${fld('Which warehouse?', sel('wh', st.settings.warehouses, f.gddWh || '', true), 'Missing from the list? Ask Raizy to add it in Settings.')}</div>`; },
    example: () => ({ g: 'No' }),
    validate: () => !V('g') ? 'Pick one.' : (V('g') === 'Yes' && !V('wh')) ? 'Which warehouse?' : '',
    done: t => gddAnswer(facById(t.fac), V('g'), V('wh')),
    quick: (t, a) => a === 'No' ? (gddAnswer(facById(t.fac), 'No', ''), true) : false
  },
  GDD_PORTAL: {
    title: t => 'GDD warehouse in portal: ' + facName(facById(t.fac)),
    form: t => { const f = facById(t.fac); return `<div class="instr">portal.isgmed.com → the facility → edit pencil. "Main Vendor": <span class="q">${esc(f.gddWh)}</span>.</div><div class="note">Chris answered after the portal setup was done, so this is the only thing left to add.</div>${chk('ok', 'Saved')}`; },
    example: () => ({ ok: true }), validate: () => V('ok') ? '' : 'Tick when saved.', done: () => { }
  },
  FASTCARE: {
    title: t => 'FastCare: ' + facName(facById(t.fac)),
    form: t => {
      const f = facById(t.fac), n = fcNeed(t);
      const corpOpts = [...Object.values(st.groups).filter(g => !g.standalone).map(g => g.name).sort(az), 'New corporate…', 'No corporate (Independent HQ)'];
      return `<div class="instr">fastcare.gentell.com → "Facility" → "Search:" <span class="q">${esc(f.name)}</span> (1 word if the full name doesn't come up).${n.corp ? ' Corporate = "Ownership-Headquarters" / "Purchasing Group-Chain". "Independent HQ" means no corporate.' : ''} "Actions" → "Edit Facility" for the wound rep + regional, "Actions" → "Contacts" for contacts.</div>
      ${n.corp ? `<div class="row">${fld('Corporate', sel('fc_grp', corpOpts, f.group && grp(f.group) && !grp(f.group).standalone ? grp(f.group).name : '', true))}<div class="field" id="fc_newbox" hidden><label>New corporate name</label>${txt('fc_new', '')}</div></div>` : ''}
      ${n.addr ? fld('Address', txt('fc_addr', f.address || '', '123 Main St, City, ST 12345'), 'Paste it as it is in the portal. The state can be the 2 letters or the full name.') : ''}
      <div class="row">${fld('Wound and Product Specialist', personPick('w', f.wound), 'Pick from the list; it fills their Gentell email.')}${fld('Regional Manager', personPick('r', f.regional))}</div>
      <div class="sect">Contacts${tip('Take a screenshot of the contacts in FastCare and paste it here: facility contacts, corporate contacts, or both. They go into the contacts request so the wound rep and regional can check them.')}</div>
      <div class="row"><div class="field"><label>Facility contacts</label>${shotZone('fc', 'fac', shotFor(t, 'fac'))}</div><div class="field"><label>Corporate contacts</label>${shotZone('fc', 'corp', shotFor(t, 'corp'))}</div></div>
      ${f.contactsShot || f.corpShot ? `<div class="note">Already saved: the ${[f.contactsShot && 'facility', f.corpShot && 'corporate'].filter(Boolean).join(' and ')} contacts screenshot. Paste a new one only to replace it.</div>` : ''}
      ${chk('fc_nocts', 'No FastCare contacts available')}
      ${chk('fc_norev', 'We don\'t need the contacts reviewed' + tip('We already have the contacts and we\'re sure they\'re accurate. No contacts request goes to the wound rep and regional. They still get an email asking them to get the facility to book an in-service.'), !!f.noE3)}
      ${e3List(f).length ? `<div class="note">These also go in the email (added on the request, facility page or corporate): ${e3List(f).map(c => esc((c.first + ' ' + c.last).trim() || c.email)).join(', ')}</div>` : ''}`;
    },
    example: t => { const n = fcNeed(t); const o = { w: 'Peter West <peter.west@demo.gentell.com>', r: 'Brian McCauley <brian.mccauley@demo.gentell.com>' }; if (n.corp) { o.fc_grp = 'New corporate…'; o.fc_new = 'Infinity Healthcare Management'; } if (n.addr) o.fc_addr = '123 Demo St, LaGrange, IN 46761'; o.fc_nocts = true; return o; },
    validate: t => {
      const n = fcNeed(t);
      if (n.corp && !V('fc_grp')) return 'Pick the corporate (or "No corporate").';
      if (n.corp && V('fc_grp') === 'New corporate…' && !V('fc_new')) return 'Type the new corporate name.';
      // FastCare only needs an address it can read. A state with no ship point doesn't stop it: the transition lead gets an "Address" task that waits for one.
      if (n.addr && addressFormatProblem(V('fc_addr'))) return addressFormatProblem(V('fc_addr'));
      if (!readPerson('w')) return 'Pick the wound rep from the list (start typing their name).';
      if (!readPerson('r')) return 'Pick the regional from the list (start typing their name).';
      const f = facById(t.fac);
      if (!shotFor(t, 'fac') && !shotFor(t, 'corp') && !V('fc_nocts') && !V('fc_norev') && !f.contactsShot && !f.corpShot) return 'Paste a screenshot of the facility or corporate contacts (or both), or tick "No FastCare contacts available" or "We don\'t need the contacts reviewed".';
      return '';
    },
    done: (t, ctx) => {
      const f = facById(t.fac), n = fcNeed(t);
      if (n.addr) { f.address = normAddr(V('fc_addr')); f.state = stateFrom(f.address); }
      if (n.corp) {
        const v = V('fc_grp');
        if (v === 'No corporate (Independent HQ)') makeStandalone(f);
        else { const g = ensureGroup(v === 'New corporate…' ? V('fc_new') : v); f.group = g.name; if (f.pendingCov) g.cov = Object.assign({}, f.pendingCov, g.cov || {}); settleFacCov(f); }
      }
      const sv = (typeof ui !== 'undefined' && ui.shotSaved) || {};
      // done again after being put back: screenshots already saved stay unless a new one is pasted or "No FastCare contacts" is ticked
      const keep = !V('fc_nocts');
      f.contactsShot = sv.fac || (keep && f.contactsShot) || null; f.corpShot = sv.corp || (keep && f.corpShot) || null; f.noFcContacts = !f.contactsShot && !f.corpShot && !!V('fc_nocts');
      f.wound = readPerson('w'); f.regional = readPerson('r');
      // contacts don't need reviewing: no contacts request. Unticked when redoing the task: the request goes out after all.
      if (V('fc_norev')) { if (!f.email3 && !f.e3Done) { f.noE3 = true; f.e3NoReview = true; markE3Done(f, (ctx ? ctx.byName : '') + ' (contacts didn\'t need reviewing)'); } }
      else if (f.e3NoReview && !f.email3) { delete f.noE3; delete f.e3NoReview; delete f.e3Done; delete f.e3DoneBy; }
    }
  },
  BRIGHTREE: {
    title: t => 'Brightree report: ' + facName(facById(t.fac)),
    form: t => { const f = facById(t.fac); return `<div class="instr"><ol><li>GNS Chicago's Brightree: search the facility (Chicago name <span class="q">${esc(f.name)}</span>), copy "Name" exactly.</li><li>Star → "My Ad-Hoc Reports" → "GNS Lakewood Report". Error → log back in.</li><li>"Sales Order_Facility" "Equals" the name. "Delivery_Scheduled date" "Between" 01/01/2026 and <b>${fmtS(st.today)}</b>. "Request Report".</li><li>"My Scheduled Reports" → wait for "Completed" → open the CSV.</li><li>Sort by "Patient Full Name", then "Delivery Actual date" (column E, <b>never D</b>). Bottom row per area of care (column R).</li><li>"Save As" → "Excel Workbook" → Z: > GNS Chicago Transition > Sales Order Reports > ${esc(f.group || '(corporate)')} (create the folder if it's missing). Name it <span class="q">${esc(facName(f))} ${fmtS(st.today).replace(/\//g, '-')}</span>.</li></ol></div><div class="note">Only what the system needs goes in here: the dates (for scheduling), and how often enteral ships (the Chicago handoff email + schedule). Everything else on the report goes straight into the portal. Dates calculate from it.</div>
      <div class="row">${fld('Last enteral (Delivery Actual date)', dt('le', (f.bt || {}).lastEnt))}${fld('Last uro / ostomy / trach', dt('lo', (f.bt || {}).lastOuts))}</div>
      ${chk('bt_none', BT_NONE_L, (f.bt || {}).noDates)}<div class="meta" style="margin-top:-6px">Ticked: the dates calculate from the first available date.</div>
      <div class="row">${fld('Enteral ships', sel('cad', ['Monthly', 'Weekly', 'Biweekly'], ({ 4: 'Monthly', 2: 'Biweekly', 1: 'Weekly' })[(f.bt || {}).cadence] || 'Monthly'))}</div>`; },
    example: () => ({ le: add(st.today, -19), lo: add(st.today, -23), cad: 'Monthly' }),
    validate: () => { const dp = btDatesProblem(V('le'), V('lo'), V('bt_none')); if (dp) return dp; const fut = btFutureProblem(V('le'), V('lo')); if (fut) return fut; if (!V('cad')) return 'Pick how often enteral ships.'; return ''; },
    // never saves blank dates without the box (the save stops with an error instead)
    done: (t, ctx) => { const f = facById(t.fac), dp = btDatesProblem(V('le'), V('lo'), V('bt_none')); if (dp) throw new Error('Brightree report not saved: ' + dp); f.bt = { lastEnt: V('le'), lastOuts: V('lo'), cadence: ({ Monthly: '4', Biweekly: '2', Weekly: '1' })[V('cad')] || '4' }; if (V('bt_none')) f.bt.noDates = true; f.btAt = nowIso(); f.btBy = ctx ? ctx.byName : ''; }
  },
  PORTAL_SETUP: {
    title: t => 'Portal setup: ' + facName(facById(t.fac)),
    form: t => { const f = facById(t.fac); return f.dates ? portalForm(f) : '<div class="err">No dates yet: the facility needs a full address with a state that has a ship point. Fix it on the facility page.</div>'; }, example: t => { const f = facById(t.fac); return { ok: true, emrok: emrReady(f) || emrLeadNeeds(f) }; },
    validate: t => { const f = facById(t.fac); if (!f.dates) return 'No dates yet: fix the address on the facility page first.'; if (!V('ok')) return 'Tick when saved.'; if (emrReady(f) || emrLeadNeeds(f)) { const e = emrCheckProblem(); if (e) return e; } if (f.esignGot && !f.esignDone && !V('ps_es')) return 'Providers (eSign): pick where things stand.'; return ''; },
    done: (t, ctx) => { const f = facById(t.fac); if (f.esignGot && !f.esignDone && V('ps_es')) esignAnswer(f, V('ps_es'), ctx ? ctx.byName : ''); f.gtc = { wound: '', regional: '' }; gtMark(f, gtRows(f, true)); if (emrReady(f) || emrLeadNeeds(f)) emrCheckDone(f, emrLeadNeeds(f), ctx, 'at portal setup'); else if (!f.emrChecked) f.emrCheckDue = true; }
  },
  // a change after the Chicago handoff email, when Settings "Don't email transition leads about their own tasks" is ticked (instead of the email)
  LEAD_NOTE: {
    title: t => t.subject || ('Changed after the Chicago handoff email: ' + facName(facById(t.fac))),
    form: t => `<div class="instr">${t.note || ''}</div>${t.corr ? '<div class="note">Clicking "Dates changed: send correction" on the facility page closes this task.</div>' : ''}${chk('ok', 'Taken care of')}`,
    example: () => ({ ok: true }), validate: () => V('ok') ? '' : 'Tick when it\'s taken care of.',
    done: () => {}
  },
  EMR_CHECK: {
    title: t => 'Check EMR access: ' + facName(facById(t.fac)),
    form: t => { const f = facById(t.fac), u = emrUserOf(f); return `<div class="instr">EMR access for this facility is set up now${u ? ' (username <span class="q">' + esc(u) + '</span>' + (f.emrOwn ? ', its own login' : '') + ', QR code in the "Authenticator" folder)' : ''}. Log into the EMR and check that the access works and that we can see everything we need for this facility.</div><div class="note">${f.emrOwn && !f.emrFixed ? 'Priscilla set up this facility\'s own EMR login.' : t.key.includes('#') || f.emrFixed ? 'Priscilla fixed the access, so check it again.' : 'Portal setup was done before the EMR access was ready, so this check comes separately.'}</div>${emrChecks(false)}`; },
    example: () => ({ emrok: true }), validate: () => emrCheckProblem(),
    done: (t, ctx) => emrCheckDone(facById(t.fac), false, ctx, '')
  },
  EMR_PORTAL: {
    title: t => 'EMR info in portal: ' + facName(facById(t.fac)),
    form: t => `${emrCopyInstr(facById(t.fac))}${emrChecks(true)}`,
    example: () => ({ emrok: true }), validate: () => emrCheckProblem(),
    done: (t, ctx) => emrCheckDone(facById(t.fac), true, ctx, '')
  },
  // the transition lead logged in and can't get into this facility
  EMR_FIX: {
    title: t => 'EMR access problem: ' + facName(facById(t.fac)),
    form: t => { const f = facById(t.fac), g = G(f), b = f.emrBad || {}, u = emrUserOf(f); return `<div class="instr">${esc(b.byName || 'The transition lead')} logged into ${f.emrOwn ? 'this facility\'s own EMR login' : 'the <b>' + esc(g.name) + '</b> EMR'}${u ? ' (username <span class="q">' + esc(u) + '</span>)' : ''}${b.where ? ' ' + esc(b.where) : ''} and can't get into <b>${esc(facName(f))}</b>${b.on ? ' (' + fmt(b.on) + ')' : ''}. Get it added to the login, then mark this done.</div><div class="note">The transition lead gets a "Check EMR access" task when you do.</div>${chk('ok', 'Fixed: this facility is on the login')}`; },
    example: () => ({ ok: true }), validate: () => V('ok') ? '' : 'Tick when it\'s fixed.',
    done: (t, ctx) => { const f = facById(t.fac); (f.emrFixes = f.emrFixes || []).push(Object.assign({}, f.emrBad, { fixedOn: st.today, fixedBy: ctx ? ctx.byName : '' })); f.emrBad = null; f.emrFixed = st.today; f.emrChecked = ''; f.emrCheckDue = true; }
  },
  CONTACTS_PORTAL: {
    title: t => 'Contacts into portal: ' + facName(facById(t.fac)),
    form: t => { const f = facById(t.fac), g = G(f), list = f.contacts.filter(c => !c.inPortal), gt = gtMissing(f); return `<div class="instr">"Add Contact" for each. Position not in "Department" → "Other" + position in "Note". Leave "Include On". Only the ones not in the portal yet are listed.</div>${list.length ? contactTable(list) : f.ctNeedTask === t.key ? '<div class="meta">The contacts were received but aren\'t typed into the app. Add them from where you got them (the email, or the facility\'s attachments).</div>' : gt.length ? '' : '<div class="meta">All contacts are already in the portal.</div>'}${gt.length ? '<div class="sect">Gentell wound rep / regional</div><div class="note">Picked after the portal setup was done. Use these Departments: they set "Include On" so they get the overview email and doc request email.</div>' + gtTable(gt) : ''}${(g.contacts || []).length ? '<div class="meta">Corporate contacts too: ' + g.contacts.map(c => esc(c.first + ' ' + c.last + ' (' + c.dept + ')')).join(', ') + '</div>' : ''}${chk('ok', 'Entered in the portal')}`; },
    example: () => ({ ok: true }), validate: () => V('ok') ? '' : 'Tick when done.',
    done: t => { const f = facById(t.fac); f.contacts.forEach(c => c.inPortal = true); gtMark(f, gtMissing(f)); }
  },
  SCHEDULE: {
    title: t => 'Schedule: ' + facName(facById(t.fac)),
    form: t => { const f = facById(t.fac); return corpBlockBox(f) + (f.dates ? scheduleForm(f) : '<div class="err">No dates yet: the facility needs a full address with a state that has a ship point. Fix it on the facility page.</div>'); }, example: () => ({}),
    validate: t => { const f = facById(t.fac), cb = corpBlockers(f); if (cb.length) return (cb.some(x => x.fac) ? 'Do ' + (cb.length > 1 ? 'these tasks' : 'this task') : 'Do the corporate task' + (cb.length > 1 ? 's' : '') + ' for ' + f.group) + ' first: ' + cb.map(x => taskTitle(x) + ' (' + nameOf(x.assignee) + ')').join(', ') + '.'; if (!f.dates || !stateOK(f)) return 'No dates yet: fix the address on the facility page first.'; if (f.email1) return ''; const s = settingsProblems(); if (s.length) return 'The Chicago handoff email can\'t go out until Settings are finished: ' + s.join(' '); if (autoPending(f) && !V('sc_rep')) return 'Pick the intake rep.'; if (!f.rep && !autoPending(f)) return 'The facility has no intake rep.'; if (f.dates.ord < st.today) return 'The ordering date has passed. Change the dates above and click "Save dates" first.'; return ''; },
    // the handoff email was already marked sent: done only records the schedule
    // David's facilities: the intake rep is set now. Left as the rules picked it → picked again with the latest numbers (someone may have scheduled in between).
    done: (t, ctx) => { const f = facById(t.fac); if (autoPending(f)) autoAssign(f, V('sc_auto') === V('sc_rep') ? '' : V('sc_rep'), ctx ? ctx.byName : ''); if (f.email1) f.schedDone = st.today; else sendEmail1(f); }
  },
  ADDRESS: {
    title: t => 'Address: ' + facName(facById(t.fac)),
    form: t => { const f = facById(t.fac); return `<div class="instr">${f.address ? 'The address on file is <span class="q">' + esc(f.address) + '</span>, but ' + (stateFrom(f.address) ? 'there\'s no ship point for ' + esc(stateFrom(f.address)) + ' in Settings ("Ship points"). Ask Raizy to add it; this task closes itself once she does.' : 'it doesn\'t end with a state and zip.') : 'We don\'t have an address for this facility.'} The state decides the ship point, which decides the delivery date, so dates can\'t be worked out without it.</div>${fld('Full address', txt('ad_addr', f.address || '', '123 Main St, City, ST 12345'))}`; },
    example: () => ({ ad_addr: '123 Demo St, LaGrange, IN 46761' }),
    validate: () => addressProblem(V('ad_addr')),
    done: t => { const f = facById(t.fac); f.address = normAddr(V('ad_addr')); f.state = stateFrom(f.address); }
  },
  ESIGN_PORTAL: {
    title: t => 'eSign info into portal: ' + facName(facById(t.fac)),
    form: t => { const f = facById(t.fac); return f.esignDone ? '<div class="meta">The providers are already in the portal' + (f.esignDoneBy ? ' (' + esc(f.esignDoneBy) + ')' : '') + '.</div>' : esignPortalBox(f, 'ep_'); },
    example: () => ({ ep_es: 'done' }), validate: t => facById(t.fac).esignDone || V('ep_es') ? '' : 'Pick where things stand.',
    done: (t, ctx) => { const f = facById(t.fac); if (!f.esignDone) esignAnswer(f, V('ep_es'), ctx ? ctx.byName : ''); }
  },
  E3_REPLY: {
    title: t => 'Contacts reply: ' + facName(facById(t.fac)),
    form: t => { const f = facById(t.fac), r = t.reply || {}, m = (st.inbox || []).find(x => x._id && x._id === r.inbox);
      return `<div class="instr">${esc(r.from ? e3Who(f, r.from) : 'Someone')} replied to the contacts request${r.at ? ' on ' + fmt(r.at) : ''}. Put the info they sent (new contacts, corrections) into the portal.${m && m.path ? ` <a href="${esc(STORE.fileUrl(m.path))}" target="_blank" rel="noopener">Open their email</a>` : ''}</div>${m && m.preview ? `<div class="note">"${esc(m.preview.slice(0, 300))}"</div>` : ''}${fld('Where things stand', sel('e3s', [['done', 'Their info is in the portal']].concat(schedIn(f) ? [] : [['more', 'They didn\'t send everything yet: keep following up']]), '', true))}${schedIn(f) ? '<div class="meta">The facility is scheduled, so there are no more follow-ups on the contacts. Put in what they sent.</div>' : ''}`; },
    example: () => ({ e3s: 'done' }), validate: () => V('e3s') ? '' : 'Pick where things stand.',
    done: t => { const f = facById(t.fac); if (V('e3s') === 'more' && !schedIn(f)) { f.e3Reply = null; f.e3Round = (f.e3Round || 0) + 1; f.e3RoundFrom = st.today; } else markE3Done(f, typeof meName === 'function' ? meName() : ''); }
  },
  EMAIL3_FOLLOW: {
    title: t => 'Contacts follow-up: ' + facName(facById(t.fac)),
    form: t => { const f = facById(t.fac); const who = [...new Set([f.wound && f.wound.name, f.regional && f.regional.name].filter(Boolean))].map(esc).join(' and ') || 'the wound rep and regional'; return `<div class="instr">The contacts request went to ${who}${f.email3 ? ' on ' + fmt(f.email3) : ''}. It asked them to check our contacts, send the missing ones and get the in-service booked.<ol><li>Find their reply (subject <span class="q">${esc(facName(f))}- Transfer from GNS Chicago to Lakewood</span>).</li><li>Put any corrections and new contacts into the portal.</li><li>Pick the in-service status below and mark done.</li></ol></div><div class="note">Replies to ${esc(CFG.mailbox)} also show on the facility page under "Mailbox". No reply yet? Follow up with them, or mark done with "Not yet".</div>${fld('In-service', sel('is', ['Booked', 'Not yet', 'Facility didn\'t join'], '', true), 'The rep and Malka see this on the tracker.')}${chk('ok', 'Portal has their corrections and new contacts (or they had none)')}`; },
    example: () => ({ is: 'Booked', ok: true }),
    validate: () => V('ok') && V('is') ? '' : 'Pick the in-service status and tick the portal box.',
    done: t => { facById(t.fac).inservice = V('is'); },
    opens: t => { const f = facById(t.fac); return { subject: 'Follow up with ' + (f.wound && f.wound.name) + ' / ' + (f.regional && f.regional.name), body: '<p>No reply to the contacts request in 5 business days. Follow up, and mark the task done once the portal contacts are updated.</p>' }; }
  },
  PORTAL_UPDATE: {
    title: t => 'Update the portal: ' + facName(facById(t.fac)),
    form: t => { const items = t.items || []; return `<div class="instr">These details changed after the portal setup was done. portal.isgmed.com → "Facilities" → "Facilities" → search 1 word → edit pencil. Change each field to the value under "Now".</div><div class="tablewrap"><table class="vals"><tr><th>Field</th><th>Was</th><th>Now</th></tr>${items.map(i => `<tr><td>${esc(pvLabel(i.k))}</td><td>${esc(i.from) || '<span class="meta">blank</span>'}</td><td><b>${esc(i.to) || 'blank'}</b></td></tr>`).join('')}</table></div>${items.some(i => i.k === 'addr' || i.k === 'corp') ? '<div class="note">Address or corporate: change it in Brightree too.</div>' : ''}${items.some(i => i.k.startsWith('gt:')) ? '<div class="note">Contact changed: in the facility\'s contacts, delete the person under "Was" and "Add Contact" for the person under "Now" with the same Department (it sets "Include On").</div>' : ''}<div class="note">If something else changes before you do this, it's added to this list. If a change is undone, it comes off.</div>${chk('ok', 'Updated in the portal')}`; },
    example: () => ({ ok: true }), validate: () => V('ok') ? '' : 'Tick when the portal is updated.', done: () => { }
  },
  // the transfer notice to the facility, sent from the mailbox (Nov 17 2026). The contacts pasted from the portal live in ui.notice until sent.
  FAC_NOTICE: {
    title: t => 'Send the transfer notice: ' + facName(facById(t.fac)),
    submit: () => 'Send transfer notice',
    form: t => {
      const f = facById(t.fac), cc = noticeCc(f).map(e => esc(noticeCcName(f, e)));
      return `<div class="instr">This sends <b>${esc(facName(f))}</b> the email telling them about the transition, from ${esc(CFG.mailbox)}.<ol><li>In the portal, open the facility's contacts. Select the whole table, from "First Name" down to the last email, and copy it (Ctrl+C).</li><li>Click in the box below, paste (Ctrl+V), and click "Add these contacts".</li><li>Corporate contacts too? Copy them in the portal and paste them the same way. Each paste adds to the list.</li><li>Someone who isn't in the portal? Type their email in the box under it and click "Add email".</li><li>Click ✕ on anyone who shouldn't get it.</li><li>Click "Send transfer notice".</li></ol></div>
      ${noticeAsked(f) === 'chicago' && !f.notice ? `<div class="note">GNS Chicago was asked to send this in the Chicago handoff email on ${fmt(f.email1)}. When you send it here, they get a note that it went out, so the facility doesn't get it twice.</div>` : ''}
      ${f.e1b && !f.notice ? `<div class="note">${esc(f.e1bCtlName || 'The Gentell WC Transition Lead')} was asked to send this on ${fmt(f.e1b)}. When you send it here, they get a note that it went out, so the facility doesn't get it twice.</div>` : ''}
      ${f.notice ? `<div class="note">Sent before on ${fmt(f.notice.on)} by ${esc(f.notice.by)} to ${f.notice.to.length} ${f.notice.to.length === 1 ? 'person' : 'people'}.</div>` : ''}
      <div class="field"><label for="nt_paste">Paste the contacts from the portal</label><textarea id="nt_paste" class="plain" rows="4" placeholder="Click here and press Ctrl+V"></textarea><div class="row" style="margin-top:6px"><button type="button" class="btn sm pri" data-ntadd="1">Add these contacts</button></div></div>
      <div class="field"><label for="nt_extra">Someone who isn't in the portal? Type their email</label><div class="row" style="align-items:center"><input type="text" id="nt_extra" placeholder="name@facility.com" style="flex:1;min-width:220px"><button type="button" class="btn sm pri" data-ntmail="1">Add email</button></div><div class="hint">Email address only. To add several, put a comma or space between them.</div></div>
      ${noticeBox(t)}
      <div class="card" style="padding:10px"><div><span class="meta">CC:</span> ${cc.join(', ') || '-'}</div><div><span class="meta">Subject:</span> ${esc(NOTICE_SUBJECT(f))}</div><details style="margin-top:6px" ${noticeState(t).edited ? 'open' : ''}><summary class="linkish">See or change the email</summary><div class="hint" style="margin-top:6px">Click anywhere in the email to change the wording. The change is only for this facility. The subject stays the same (the app uses it to match replies).</div><div class="mailprev" id="nt_body" contenteditable="true" spellcheck="true">${noticeState(t).edited ? noticeState(t).body : noticeBody(f)}</div><div class="row" style="margin-top:6px;align-items:center"><button type="button" class="btn sm" data-ntreset="1" ${noticeState(t).edited ? '' : 'hidden'}>Undo my changes</button><span class="meta" id="nt_edmsg">${noticeState(t).edited ? 'You changed this email.' : ''}</span></div></details></div>`;
    },
    example: () => ({ nt_paste: 'First Name\tLast Name\tDepartment\tEmail\tNote\tInclude On\tActive\nBetty\tStickler\tMedical Records\tbetty.stickler@example.com\t\tICSODR\t\nJohn\tEvans\tAdministrator\tjohn.evans@example.com\t\tICSODR\t\nDoreen\tBrammer\tOther\tdoreen.brammer@example.com\tRDC\t\t' }),
    validate: t => {
      const s = noticeState(t), on = noticeOn(s);
      if (V('nt_paste')) return 'You pasted contacts but didn\'t click "Add these contacts" yet.';
      if (V('nt_extra')) return 'You typed an email but didn\'t click "Add email" yet.';
      if (!s.list.length) return 'Paste the contacts from the portal and click "Add these contacts".';
      if (!on.length) return 'Everyone is removed. Add at least 1 person back.';
      if (s.edited && !String(s.body || '').replace(/<[^>]*>/g, '').replace(/&nbsp;/g, ' ').trim()) return 'The email is empty. Type the email, or click "Undo my changes".';
      return '';
    },
    done: (t, ctx) => { const s = noticeState(t); sendNotice(facById(t.fac), noticeOn(s), ctx.byName, s.edited ? s.body : ''); }
  },
  CHICAGO_FOLLOW: {
    title: t => 'Chicago hasn\'t sent the facility email: ' + facName(facById(t.fac)),
    form: t => `<div class="instr">The system nudged Chicago once. Reach out to ${esc(facEmailWho(facById(t.fac)))} directly.</div>${chk('ok', 'Chicago confirmed it went out')}`,
    example: () => ({ ok: true }), validate: () => V('ok') ? '' : 'Tick when confirmed.',
    done: (t, ctx) => markEmail2(facById(t.fac), ctx.byName),
    opens: t => ({ subject: 'Chicago still hasn\'t sent it: ' + facName(facById(t.fac)), body: '<p>5 business days since the Chicago handoff email and no transfer notice to the facility yet. Reach out to ' + esc(facEmailWho(facById(t.fac))) + ' directly.</p>' })
  }
};

// wound rep + regional (from FastCare) as portal contacts, so they're on the overview email and doc request email
function gtSetupBox(f) {
  const rows = gtRows(f, true), miss = GT_ROLES.filter(r => !f[r.k]);
  return `<div class="sect">Contacts: Gentell wound rep + regional</div>${rows.length ? `<div class="instr">"Add Contact" for each, with this Department. Leave "Include On": the Department sets it (overview email + doc request email).</div>${gtTable(rows)}` : ''}${miss.length ? `<div class="note">No ${miss.map(r => r.k === 'wound' ? 'wound rep' : 'regional').join(' or ')} yet (FastCare isn't done). You'll get a "Contacts into portal" task once ${miss.length > 1 ? 'they\'re' : 'it\'s'} in.</div>` : ''}`;
}
// ---------- EMR info copied from another facility of the corporate (Nov 18 2026) ----------
function emrCopyInstr(f) {
  const g = G(f), src = emrFrom(f);
  return `<div class="instr">This corporate already has EMR access. Copy "Emr", "Emr Username" and "Emr Password" from ${src ? '<b>' + esc(facName(src)) + '</b> (same corporate)' : 'another <b>' + esc(g.name) + '</b> facility in the portal'} into this facility.${g.emr ? ' "Emr Username" is <span class="q">' + esc(g.emr) + '</span>.' : ''} The QR code is already in the "Authenticator" folder${g.emr ? ' (named <span class="q">' + esc(g.emr) + '</span>)' : ''}. Don't make a new one.</div><div class="instr">Then log into the EMR and check that you can get into this facility and see everything we need.</div>`;
}
// copy: the lead also put the EMR info in. Ticking "doesn't work" gives Priscilla a task.
const emrChecks = (copy, ok) => chk('emrok', copy ? 'Entered the EMR info and logged in: the access works and we have everything we need' : 'Logged in: the access works and we have everything we need', ok)
  + chk('emrbad', copy ? 'Entered the EMR info, but the access doesn\'t work for this facility (Priscilla gets a task)' : 'The access doesn\'t work for this facility (Priscilla gets a task)');
const emrCheckProblem = () => V('emrok') && V('emrbad') ? 'EMR access: tick only 1 box.' : V('emrok') || V('emrbad') ? '' : 'EMR access: log in, then tick whether the access works.';
function emrCheckDone(f, copy, ctx, where) {
  const by = ctx ? ctx.byName : '';
  if (copy && (V('emrok') || V('emrbad'))) { f.emrInfo = st.today; f.emrInfoBy = by; }
  if (V('emrok')) { f.emrChecked = st.today; f.emrCheckedBy = by; }
  else if (V('emrbad')) { f.emrBad = { on: st.today, byName: by, where }; f.emrChecked = ''; f.emrCheckDue = true; }
}
const PORTAL_AREAS = ['Enteral', 'Ostomy', 'Respiratory', 'Supplements', 'Urological', 'Wound Care'];
function portalForm(f) {
  const g = FG(f), d = f.dates, rep = nameOf(f.rep);
  const nonCovEnt = g.cov.Enteral === 'Covered and Noncovered';
  const rows = [['"Account Manager"', nameOf(acctOf(f)) || '(none picked. Pick one on the facility page)'], ['"Biller"', st.settings.biller], ['"Clinical Review"', nameOf(f.clin || f.rep) || 'Leave it for now (picked on the schedule task)'], ['"Insurance Specialist", "Intake Specialist"', autoPending(f) ? 'Leave it for now. It\'s picked automatically on the schedule task, and that task says to put it in.' : rep], ['"Price Table"', g.price ? g.price + ' (Amy usually fills it. Empty → type it)' : 'Already set up for this corporate. Leave it as it is.'], ['"Marketing Rep"', mktName(mktOf(f)) || 'None. Leave it blank'], ['"Pricing Group"', 'Placeholder Pricing Group'],
    ['"Main Vendor"', f.gdd === 'Yes' ? f.gddWh : f.gdd === 'No' ? 'Not GDD. Leave it as it is' : 'Chris hasn\'t answered yet. Leave it. If he says GDD, you get a separate task'],
    ['"Auto-supply ENFIT adapter"', nonCovEnt ? 'Check it if the pump is Kangaroo or Omni. Otherwise leave it' : 'Leave unchecked (enteral isn\'t non-covered)'],
    ['"Emergency Supply Days"', '4'], ['"Ship Point"', String(d.ship) + ' (' + f.state + ')'], ['"Ship Point- United Ostomy, Fordmed"', String(d.shipOst || '')],
    ['"Pump Brand"', 'Brand in the feed set name on the report (Cardinal KGR Omni Feed Set → Omni). No spike set on the report → from "Pump Tracking" (Eduardo: ' + (f.pumps === 'checked' ? 'checked ✓' : 'not checked yet') + ')'],
    ['"Spike Set"', 'Item code on the report minus the 3-letter prefix + "-N" (CAR-BSPFF → BSPFF-N). None on the report → leave blank'], ['"Syringe"', 'ISE-N'], ['"Drainage Bag"', '10273-N'],
    // areas of care in the portal's order (Rucky, Dec 11 2026), just the area name
    ...PORTAL_AREAS.map(a => [a, g.cov[a] + (a === 'Supplements' ? ' (report shows supplements sent → Facility Bulk Order)' : '')])];
  const notesRow = [['"Notes" and "General Info"', 'Transition from Chicago / anything useful from the report (skip respiratory) / no spike set on the report → "Rep to find out which spike set they use at the first pump-fed patient"']];
  const tbl = rs => `<div class="tablewrap"><table class="vals">${rs.map(r => `<tr><td>${esc(r[0])}</td><td><b>${esc(r[1])}</b></td></tr>`).join('')}</table></div>`;
  const emrBox = `<div class="sect">EMR access</div>` + (f.emrBad ? `<div class="note">Waiting on Priscilla: the access didn't work for this facility (${fmt(f.emrBad.on)}). You'll get a "Check EMR access" task when she fixes it.</div>`
    : emrLeadNeeds(f) ? emrCopyInstr(f) + emrChecks(true)
    : emrPortalOpen(f) ? `<div class="note">Finish the "EMR info in portal" task for this facility. It has the EMR steps.</div>`
    : f.emrOwn && !emrReady(f) ? `<div class="note">This facility has its own EMR login. Waiting on ${esc(roleName('emr'))} to set it up${f.inPortal ? '' : ' (her task comes once it\'s in Brightree)'}. You can finish the portal setup now; you'll get a "Check EMR access" task when she's done.</div>`
    : emrReady(f) ? `<div class="instr">Log into the EMR${emrUserOf(f) ? ' (username <span class="q">' + esc(emrUserOf(f)) + '</span>' + (f.emrOwn ? ', this facility\'s own login' : '') + ', QR code in the "Authenticator" folder)' : ''} and check that the access works and that we can see everything we need for this facility.</div>${emrChecks(false, !!f.emrChecked)}`
    : `<div class="note">EMR access isn't set up for this facility yet${f.emrChecked ? '' : '. You can finish the portal setup now; you\'ll get a "Check EMR access" task as soon as it\'s ready'}.</div>`);
  return `<div class="instr">portal.isgmed.com → "Facilities" → "Facilities" → search 1 word → check "Corporate" → edit pencil. Leave every other field as it is. Have the Brightree report open for the pump, spike set and supplements lines.</div><div class="note">Nothing here gets typed back into this app.</div>${tbl(rows)}${gtSetupBox(f)}<div class="note">Other contacts are a separate task, so this doesn't wait on them.</div>${tbl(notesRow)}${chk('ok', 'Saved ("Facility successfully updated.")' + (gtRows(f, true).length ? ', and the contacts above added' : ''))}${emrBox}${esSetupBox(f)}`;
}
// providers who sign the forms (from Anthony Price): on the portal setup when they're in; otherwise a separate task later
function esSetupBox(f) {
  const h = '<div class="sect">Providers (eSign)</div>';
  if (f.esignDone) return h + '<div class="meta">Already in the portal' + (f.esignDoneBy ? ' (' + esc(f.esignDoneBy) + ')' : '') + '.</div>';
  if (f.esignGot) return h + esignPortalBox(f, 'ps_');
  return h + '<div class="note">Not in yet' + (f.esignAsk ? ': we asked ' + esc(esGreet()) + ' on ' + fmt(f.esignAsk) : '') + '. You\'ll get a separate task once it comes in. Nothing here waits on it.</div>';
}
// Schedule task: open corporate tasks (corporate note, EMR access) come first; "Mark done" is blocked until they're done
function corpBlockBox(f) {
  const cb = corpBlockers(f); if (!cb.length) return '';
  return `<div class="card warnbox" style="padding:10px;margin-bottom:10px"><b>${cb.some(t => t.fac) ? 'Do ' + (cb.length > 1 ? 'these tasks' : 'this task') + ' first' : 'Do the corporate task' + (cb.length > 1 ? 's' : '') + ' for ' + esc(f.group) + ' first'}</b><div class="meta" style="margin:2px 0 6px">"Mark done" on this task is blocked until ${cb.length > 1 ? 'they\'re' : 'it\'s'} done.</div>${cb.map(t => `<div class="row" style="align-items:center;margin-top:4px"><span>${esc(taskTitle(t))} <span class="meta">(${esc(nameOf(t.assignee))}${t.assignee === me() ? ', you' : ''})</span></span><button type="button" class="btn sm" data-gotask="${esc(t.key)}">Open</button></div>`).join('')}</div>`;
}
function dateEditor(f) {
  if (f.manualDates) { const m = f.dates || manualDatesObj(f); return `<div class="card" style="padding:10px"><b>Dates (already scheduled)</b><div class="meta" style="margin-top:4px">Ordering ${fmt(m.ord)} · date of service ${fmt(m.dos)} · delivery ${fmt(m.del)} · enteral ships ${esc(CAD_L[f.manualDates.cadence] || 'Monthly')}</div><div class="meta">${esc(m.why[0])}.${f.email1 ? '' : ' The Chicago handoff email goes out with these dates as soon as the facility has an intake rep and its areas of care.'}</div></div>`; }
  const d = f.dates, r = f.rec, w = dateWarn(f, d.dos);
  return `<div class="card" style="padding:10px" id="dedit"><b>${d.changed ? 'Dates (changed)' : 'Recommended dates'}</b>${tip('Change any 1 date and the other 2 move with it.')}
  <div class="row">${fld('Ordering date', dt('de_ord', d.ord))}${fld('Date of service', dt('de_dos', d.dos))}${fld('Delivery date', dt('de_del', d.del))}</div>
  <div class="meta" id="de_info">${d.day} delivery · OS Days ${d.os} · ${d.partB ? 'Part B only: ordering 2 business days before DOS' : 'ordering 1 business day before DOS'} · Ship Point ${d.ship}</div>
  <div id="de_warn">${w.map(x => '<div class="err" style="margin-top:6px">' + esc(x) + '</div>').join('')}</div>
  ${r && r.weekPush ? `<div class="card ${r.pushedWeek ? 'pushbox' : 'warnbox'}" style="padding:8px 10px;margin-top:8px">${r.pushedWeek ? `<b>Pushed out</b><div class="meta" style="margin:2px 0 6px">The ordering date would have been ${fmt(r.weekPush.fromOrd)}, less than ${ORD_DAYS} days from today. First orders start processing a week before the ordering date, so it moved to ${fmt(r.ord)}.</div>` : `<b>Not pushed out (rush)</b><div class="meta" style="margin:2px 0 6px">The ordering date is less than ${ORD_DAYS} days from today. Tick the box to push it out again.</div>`}${chk('de_push_' + f.id, 'Push the ordering date to at least ' + ORD_DAYS + ' days from today', r.pushedWeek)}<div class="meta">Untick for a rush: the dates go back to the original calculation.${d.changed ? ' This changes the recommended dates; the dates picked by hand stay.' : ''}</div></div>` : ''}
  ${r && d.changed ? `<div class="meta">Recommended: ${fmt(r.dos)} (${esc(basisText(f))}).</div>` : ''}
  <details style="margin-top:6px"><summary class="meta">How the recommended dates were calculated</summary><ul class="meta">${(r || d).why.map(x => '<li>' + esc(x) + '</li>').join('')}</ul></details>
  <div class="row" style="margin-top:6px"><button type="button" class="btn sm pri" data-savedates="${f.id}">Save dates</button>${d.changed ? `<button type="button" class="btn sm" data-recdates="${f.id}">Back to recommended</button>` : ''}</div></div>`;
}
// the Brightree report's dates, editable on the schedule task. After 8 hours it opens with a warning to run the report again.
function btRecheck(f) {
  const b = f.bt || {}, w = btWhen(f), stale = btStale(f);
  const fields = `<div class="row">${fld('Last enteral (Delivery Actual date)', dt('rc_le', b.lastEnt))}${fld('Last uro / ostomy / trach', dt('rc_lo', b.lastOuts))}${fld('Enteral ships', sel('rc_cad', ['Monthly', 'Weekly', 'Biweekly'], ({ 4: 'Monthly', 2: 'Biweekly', 1: 'Weekly' })[b.cadence] || 'Monthly'))}</div>${chk('rc_none', BT_NONE_L, b.noDates)}<div id="rc_err"></div><div class="row"><button type="button" class="btn sm pri" data-recheckbt="${f.id}">Save and recalculate</button></div><div class="meta">Saving with new dates recalculates the recommended dates below${f.dosChosen ? ' and replaces the date of service picked by hand (' + fmt(f.dosChosen) + ')' : ''}. Same dates? Saving just records that you rechecked.</div>`;
  if (stale) return `<div class="card warnbox" id="btrc"><b>⚠ The Brightree report was run ${w ? esc(btWhenText(w)) : 'a while ago'}</b>${w && w.exact ? '' : ' <span class="meta">(time not recorded)</span>'}<div style="margin:4px 0 8px">That's more than 8 hours ago. Chicago may have shipped since, so the last delivery dates may have changed. Recommended: run the report again (same steps as the Brightree report task) and check the last delivery dates. Update them here if they changed.</div>${fields}</div>`;
  return `<details class="card" style="padding:10px" id="btrc"><summary><b>Brightree report dates</b> <span class="meta">(run ${w ? esc(btWhenText(w)) : '-'}${f.btBy ? ' by ' + esc(f.btBy) : ''})</span></summary><div class="meta" style="margin:6px 0">${!b.lastEnt && !b.lastOuts ? (b.noDates ? 'No deliveries on the report' : 'No last delivery dates were entered') + ': the dates are from the first available date.' : 'Last enteral ' + (b.lastEnt ? fmtS(b.lastEnt) : '-') + ' · last uro / ostomy / trach ' + (b.lastOuts ? fmtS(b.lastOuts) : '-') + '.'} Reran the report and something changed? Fix it here.</div>${fields}</details>`;
}
// David's facilities: who has room on the ordering date, the rep the rules pick, and warnings when someone else is picked
const AUTO_REP_TIP = 'This rep will be assigned automatically during scheduling.';
function autoRepBox(f) {
  const ord = f.dates.ord, pick = autoPick(ord, f.id), n = repLoad(ord, f.id), team = autoReps(), c = e => n[e] || 0;
  const mine = typeof ui !== 'undefined' && ui.scRep && ui.scRep.fac === f.id ? ui.scRep.rep : '';
  const cur = mine || pick;
  const opts = [...team.map(e => [e, nameOf(e)]), ...repList().filter(p => !team.includes(lc(p.email))).map(p => [lc(p.email), p.name + ' (not on the team)'])];
  return `<div class="card" style="padding:10px" id="screp"><b>Intake rep</b>${tip('Account manager ' + esc(nameOf(autoAcct())) + ': the intake rep is picked at scheduling. The rules: the first rep on the team with 0 or 1 facilities ordering that day, otherwise the first with 2. Everyone at 3 or more: the recommended date moves to the next business day. You can pick someone else or change the date; you\'ll see a warning.')}
  <div class="meta" style="margin:2px 0 6px">Facilities each rep already has ordering on <b>${fmt(ord)}</b> (Chicago transitions and new facilities in this app). Changed the date above? Click "Save dates" and this updates.</div>
  <div class="tablewrap"><table class="vals"><tr><th>Rep</th><th>Ordering ${fmtS(ord)}</th></tr>${team.map(e => `<tr><td>${esc(nameOf(e))}${e === pick ? ' <span class="tag">picked by the rules</span>' : ''}</td><td class="num">${c(e)}${c(e) >= AUTO_REP_FULL ? ' (full)' : ''}</td></tr>`).join('')}</table></div>
  ${fld('Intake rep for ' + esc(facName(f)), sel('sc_rep', withCur(opts, cur), cur, true), pick ? '' : 'Everyone is full that day. Pick a rep anyway, or change the date above.')}<input type="hidden" id="sc_auto" value="${esc(pick)}">
  <div id="sc_warn">${autoRepWarn(f, cur, ord).map(x => '<div class="err" style="margin-top:6px">' + esc(x) + '</div>').join('')}</div></div>`;
}
function scheduleForm(f) {
  const d = f.dates, b = f.bt, auto = !f.email1 && autoPending(f);
  return `${btRecheck(f)}${dateEditor(f)}${auto ? autoRepBox(f) : ''}<div class="instr"><ol><li>"Facilities" → schedule icon under "Actions" → "Facility Schedule".</li><li>"Start Date" <span class="q">${fmtS(d.del)}</span>, "Day of the Week" <span class="q">${d.day}</span>, "Weeks" <span class="q">4</span>, "OS Days" <span class="q">${d.os}</span>. "Save".</li>${b.cadence !== '4' ? `<li>"Select Area of Care" → "Enteral" → "Add Schedule": same Start Date and day, "Weeks" <span class="q">${b.cadence}</span>, "OS Days" <span class="q">${d.os}</span>. "Save".</li>` : ''}<li>"Generate Dates" → check "Override Manually" → "Save".</li><li>"Schedules" → Ordering Calendar → open the entry on ${fmt(d.ord)} and check the 3 dates match the ones above. Wrong? Recheck Start Date, Day of the Week and OS Days and generate again. Missing? The ordering date probably landed on a weekend.</li>${auto ? `<li>"Facilities" → edit pencil: "Insurance Specialist" and "Intake Specialist" = the intake rep picked above. "Clinical Review" <span class="q">${esc(nameOf(f.clin || autoAcct()))}</span>. "Save".</li>` : ''}<li>In the calendar pop-up for the ordering date, add the notes: <span class="q">Chicago transition</span> + <span class="q">Email Shani the list of eligible pump fed and trach pts so she can review Chicago's billing</span> + anything useful from the report.</li></ol></div>
  ${f.email1 ? '<div class="note">The Chicago handoff email was already marked sent, so "Mark done" only records the schedule. No email goes out. Changed a date above? Click "Save dates" first.</div>' : '<div class="note">"Mark done" sends the Chicago handoff email with these dates' + (auto ? ' and the intake rep picked above' : '') + '. Changed a date above? Click "Save dates" first.</div>'}`;
}

// ---------- transfer notice: the contacts pasted from the portal, as cards with ✕ (Nov 17 2026) ----------
function noticeState(t) { if (!ui.notice || ui.notice.task !== t.key) ui.notice = { task: t.key, list: [], off: new Set(), noEmail: [], msg: '' }; return ui.notice; }
const noticeOn = s => s.list.filter(c => !s.off.has(lc(c.email)));
function noticeBox(t) {
  const s = noticeState(t), on = noticeOn(s), off = s.list.filter(c => s.off.has(lc(c.email)));
  const card = (c, isOff) => `<div class="ntc${isOff ? ' off' : ''}"><div class="ntc-n">${esc(c.name)}</div><div class="ntc-d">${c.typed ? 'Typed in (not from the portal)' : esc(c.dept) || 'No department'}</div><div class="ntc-e">${c.typed ? '' : esc(c.email)}</div>${isOff ? `<button type="button" class="btn sm ntb" data-ntback="${esc(lc(c.email))}">Add back</button>` : `<button type="button" class="ntx" data-ntx="${esc(lc(c.email))}" aria-label="Remove ${esc(c.name)}" title="Don't send to ${esc(c.name)}">✕</button>`}</div>`;
  return `<div id="nt_box" style="display:flex;flex-direction:column;gap:8px">${s.msg ? `<div class="meta">${esc(s.msg)}</div>` : ''}${s.list.length ? `<div class="sect">Gets the email (${on.length})</div><div class="ntlist">${on.map(c => card(c)).join('') || '<div class="meta">Nobody. Add someone back below, or paste again.</div>'}</div>` : ''}${off.length ? `<div class="sect">Removed (${off.length})</div><div class="ntlist">${off.map(c => card(c, true)).join('')}</div>` : ''}${s.noEmail.length ? `<div class="note">Left out (no email in the portal): ${s.noEmail.map(esc).join(', ')}</div>` : ''}</div>`;
}

