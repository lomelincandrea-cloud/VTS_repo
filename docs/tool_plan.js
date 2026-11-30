/* Tool: Annual plan (overview grid of all VTS, and the editable plan of one VTS), the Visit Sheet (F04) form,
   the list of Visit Sheets, Next visits (calendar and table), Send to phone and the Corrective Maintenance Log.
   Routes: #tool/plan (overview), #tool/plan/all/<year>, #tool/plan/<site>/<year> (edit one VTS), #tool/visit/<visit id>, #tool/sheets, #tool/visits. Uses window.ToolKit (tool.js), VTSStore (store.js), VTS_LEARN (learn_data.js).
   Rules: a draft is saved freely; an approved plan or a closed visit is changed only with a reason (edit history). */
window.ToolPlan = (function () {
  "use strict";
  const St = window.VTSStore, L = window.VTS_LEARN || {tasks: [], checklist: []};
  const K = () => window.ToolKit;
  const MV = {"Routine": "Routine visit", "After storm": "Post-storm visit", "Spring": "Spring visit", "Pre-storm": "Pre-storm visit", "January review": "January review (office)", "When needed": "When needed", "Corrective": "Corrective"};
  const TYPES = Object.keys(MV);
  const VT = t => t === "After storm" ? "Post-storm" : t;   /* stored value "After storm" (older records) is shown as the manual's post-storm visit */
  const ON_SITE = ["Routine", "After storm", "Spring", "Pre-storm"];
  /* nitrate methods as the Water Board reads them: a strip is a field check; only the laboratory measures */
  /* what each stored measurement is, in the words of the 1.4 table */
  const PAR = {water_at_inlet_no_shortcuts: "Water at the inlet, moving through the whole system", sediment_depth: "Sediment depth", jar_outlet_clearer: "Outlet jar less murky/brown than the inlet jar",
    nitrate: "Nitrate", turbidity: "Turbidity", vegetation_cover: "Plant cover", invasive_species_count: "Invasive species"};
  const METH = {"test strip": "Field check (test strip)", "portable photometer": "Field check (photometer)", "laboratory": "Laboratory (sample by a qualified professional, elap-certified laboratory)", "visual": "Visual check"};
  const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const BURROW_ITEMS = ["SB-CL-13", "SB-CL-18", "VD-CL-14", "TW-CL-12", "WB-CL-02", "WB-CL-07", "WB-CL-14"];
  const KITS = {
    "strip-n": {method: "test strip", name: "Nitrate test strips", range: "0 to 50 mg/L NO3-N", blocks: [0, 2, 5, 10, 20, 50], unit: "mg/L NO3-N"},
    "strip-3": {method: "test strip", name: "Nitrate test strips (nitrate scale)", range: "0 to 250 mg/L NO3", blocks: [0, 10, 25, 50, 100, 250], unit: "mg/L NO3"},
    "photometer": {method: "portable photometer", name: "Portable nitrate photometer", range: "0 to 30 mg/L NO3-N", unit: "mg/L NO3-N"}};
  const CATS = ["typo", "wrong site", "late result", "other"];
  const esc = s => K().esc(s), q = (s, r) => K().q(s, r), qa = (s, r) => K().qa(s, r);
  const taskBy = id => L.tasks.find(t => t.id === id);
  const nitrateSys = t => L.tasks.some(x => x.sys === t && /^Water Check/.test(x.name));
  const yearNow = () => new Date().getFullYear();

  function suggested(sys, type) {
    const ts = L.tasks.filter(t => t.sys === sys), routine = ts.filter(t => t.visit === "Routine visit").map(t => t.id);
    const own = ts.filter(t => t.visit === MV[type]).map(t => t.id);
    if (type === "Routine") return routine;
    if (type === "After storm") return own.length ? own : routine.filter(id => /_T01$/.test(id));
    if (type === "Spring" || type === "Pre-storm") return [...new Set([...routine, ...own])];
    return own;
  }
  const chosen = (sys, pv) => pv.tasks ? pv.tasks : suggested(sys, pv.type);
  const taskLink = id => { const t = taskBy(id); return `<a href="#learn/task/${id}">${esc(t ? t.name : id)}</a> <span class="l-src">${id}</span>`; };

  /* ================= Annual plan: Gantt ================= */
  const FIXED = [[1, 14, "January review"], [4, 15, "Spring"], [8, 19, "Pre-storm"]];
  const MON_LONG = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  const isRoutine = id => (taskBy(id) || {}).visit === "Routine visit";
  const keyOf = x => x.task || "+" + x.text;
  const label = k => k[0] === "+" ? esc(k.slice(1)) : `${esc((taskBy(k) || {}).name || k)} <span class="l-src">${k}</span>`;
  let editMode = false;
  /* after: how to redraw the page that is open (overview grid or one VTS's plan). openRec: the visit record shown under the grid. */
  let after = null, openRec = null;
  const redraw = (s, year) => after ? after() : plan(s.id, year);
  const money = n => n === null || n === undefined || isNaN(n) ? "—" : "$" + Math.round(n).toLocaleString("en-US");
  const rate = () => (St.data.organization || {}).labor_rate ?? null;
  function estCost(pv) {
    const mat = (pv.materials || []).reduce((a, m) => a + (+m.qty || 0) * (+m.unit_cost || 0), 0);
    const lab = pv.est_hours && pv.est_crew && rate() ? pv.est_hours * pv.est_crew * rate() : 0;
    return {mat, lab, total: mat + lab};
  }
  /* rows of the Gantt: every non-routine task in any visit, plus rows added with + */
  function ganttRows(s, p) {
    const base = L.tasks.filter(t => t.sys === s.type).sort((a, b) => a.no - b.no).map(t => t.id), set = new Set(p.rows || []);
    p.planned_visits.forEach(pv => { chosen(s.type, pv).forEach(id => set.add(id)); pv.extra_tasks.forEach(x => set.add(keyOf(x))); });
    const more = [...set].filter(k => !base.includes(k)).sort((a, b) => (a[0] === "+") - (b[0] === "+") || a.localeCompare(b));
    return [...base, ...more];
  }
  const plainText = h => String(h || "").replace(/<[^>]+>/g, "");
  const trimTo = (t, n) => (t = plainText(t).trim()).length <= n ? t : t.slice(0, n).replace(/\s+\S*$/, "") + "…";
  /* the floating card of a planned visit: title, tasks with codes, who, materials and cost, status */
  function visitCard(s, pv) {
    const ts = [...chosen(s.type, pv), ...pv.extra_tasks.map(keyOf)], c = estCost(pv), m = pv.materials || [], st = vStatus(s, pv);
    const who = pv.est_crew || pv.est_hours ? `Crew of ${pv.est_crew ?? "–"} people, ${pv.est_hours ?? "–"} h on site` : "Crew and hours not set yet";
    return `<p class="g-card-t">${esc(VT(pv.type))} visit, ${esc(shortDate(pv.date))}</p>
      <ul>${ts.map(k => `<li>${k[0] === "+" ? esc(k.slice(1)) : `${esc((taskBy(k) || {}).name || k)} <span class="l-src">${esc(k)}</span>`}</li>`).join("") || "<li>No tasks</li>"}</ul>
      <p><b>Who:</b> ${esc(who)}</p>
      <p><b>Materials:</b> ${m.length ? m.map(x => esc(`${x.qty} ${x.unit || ""} ${x.item}`)).join(", ") : "none"} · <b>Estimated cost:</b> ${money(c.total)}</p>
      <p><b>Status:</b> ${{done: "Done", plan: "Planned", late: "Overdue"}[st] || esc(st)}</p>
      <p class="g-card-f">Click to open the record</p>`;
  }
  let cardFor = null, touchArmed = null;
  function showCard(btn, html) {
    let c = document.getElementById("gCard");
    if (!c) { c = document.createElement("div"); c.id = "gCard"; c.className = "g-card"; c.setAttribute("role", "tooltip"); document.body.appendChild(c); }
    c.innerHTML = html; c.hidden = false; cardFor = btn; btn.setAttribute("aria-describedby", "gCard");
    const r = btn.getBoundingClientRect(), w = Math.min(320, window.innerWidth - 24);
    c.style.width = w + "px"; c.style.left = Math.max(12, Math.min(window.scrollX + r.left, window.scrollX + window.innerWidth - w - 12)) + "px"; c.style.top = (window.scrollY + r.bottom + 8) + "px";
  }
  function hideCard() { const c = document.getElementById("gCard"); if (c) c.hidden = true; if (cardFor) cardFor.removeAttribute("aria-describedby"); cardFor = null; }
  const visitHas = (s, pv, k) => k[0] === "+" ? pv.extra_tasks.some(x => keyOf(x) === k) : chosen(s.type, pv).includes(k) || pv.extra_tasks.some(x => x.task === k);
  const doneVisit = (s, pv) => St.visitsOf(s.id).find(v => v.status === "closed" && (v.planned_id === pv.id || v.date === pv.date));

  function plan(siteId, yearArg, recArg) {
    if (!siteId || siteId === "all") return overview(yearArg);
    if (recArg) openRec = recArg;
    after = null;
    const active = St.sites().filter(s => s.status !== "decommissioned");
    const s = St.site(siteId) || active[0];
    if (!s) { K().view().innerHTML = `<div class="panel">Add a VTS first in <a href="#tool/vts">My VTS</a>.</div>`; return; }
    const years = [...new Set([...St.data.annual_plans.filter(p => p.site === s.id).map(p => p.year), yearNow(), yearNow() + 1])].sort();
    const year = +yearArg || yearNow();
    const p = St.planOf(s.id, year);
    const head = `<p><a href="#tool/plan/all/${year}">← All VTS in ${year}</a></p><div class="l-row"><h2 style="margin:0">Annual plan (F03) of one VTS</h2><span class="l-sp"></span>
        <label class="l-lab">VTS <select id="pSite">${active.map(x => `<option value="${x.id}"${x.id === s.id ? " selected" : ""}>${esc(x.name)}</option>`).join("")}</select></label>
        <label class="l-lab">Year <select id="pYear">${years.map(y => `<option${y === year ? " selected" : ""}>${y}</option>`).join("")}</select></label><a class="btn ghost sm" href="#tool/vts/${s.id}/history/${year}">Site History</a></div><p class="t-intro">The year of one system on one page: which visits, which tasks, who goes, what it needs and what it costs. Select a month to open its Visit Sheet or send it to a phone.</p>`;
    if (!p) {
      K().view().innerHTML = head + `<div class="panel stack"><p>No plan for ${year} yet.</p><div class="row"><button class="btn" type="button" id="pNew">Create the ${year} plan</button></div>
        <p class="small muted">It starts with the visits the manual fixes: the January review, the spring visit in April and the pre-storm visit in August, with their tasks. Routine tasks are done at every visit. Add the other visits you need on the chart.</p></div>`;
      wire(); q("#pNew").onclick = () => { newPlan(s, year); plan(s.id, year); }; return;
    }
    p.rows = p.rows || [];
    const pvs = p.planned_visits.slice().sort((a, b) => a.date.localeCompare(b.date));
    const approved = p.status === "approved", rows = ganttRows(s, p);
    const routine = suggested(s.type, "Routine");
    const extraDone = St.visitsOf(s.id).filter(v => v.status === "closed" && v.date.slice(0, 4) === String(year) && !pvs.some(pv => pv.id === v.planned_id || pv.date === v.date));
    const byMonth = m => pvs.filter(pv => +pv.date.slice(5, 7) - 1 === m);
    const sel = pvs.find(pv => pv.id === openRec) || null, selM = sel ? +sel.date.slice(5, 7) - 1 : -1;
    const sc = m => m === selM ? ' class="g-sel"' : "";
    /* resource rows: one small button per visit in the month (crew and hours, materials), the cost per visit and the year total */
    const res = (kind, pv) => {
      if (kind === "crew") {
        /* a visit already done shows what its closed Visit Sheet recorded (crew size · crew hours); a planned one keeps the editable estimate */
        const dv = doneVisit(s, pv);
        if (dv) return `<span class="g-rec" title="Recorded on the closed Visit Sheet of ${esc(dv.date)}: crew size · total crew hours">${dv.crew_size ?? "–"} · ${dv.hours_crew_total ?? "–"} h<small>recorded</small></span>`;
        const set = pv.est_crew != null || pv.est_hours != null;
        return `<button type="button" class="g-cellb" data-ed="crew" data-pv="${pv.id}" aria-label="Crew and hours, ${esc(VT(pv.type))} ${esc(pv.date)}${set ? "" : ", not set"}">${set ? `${pv.est_crew ?? "–"} · ${pv.est_hours ?? "–"} h` : "Add"}</button>`;
      }
      const m = pv.materials || [];
      return `<button type="button" class="g-cellb g-tipb" data-ed="mat" data-pv="${pv.id}" aria-label="Materials, ${esc(VT(pv.type))} ${esc(pv.date)}: ${m.length ? m.map(x => `${x.qty} ${x.unit || ""} ${x.item}`).join(", ") : "none"}">${m.length} item${m.length === 1 ? "" : "s"}<span class="o-tip" aria-hidden="true">${m.length ? m.map(x => `${esc(x.qty)} ${esc(x.unit || "")} ${esc(x.item)}${x.unit_cost ? " · $" + esc(x.unit_cost) : ""}`).join("<br>") : "No materials yet. Select to add."}</span></button>`;
    };
    const yearCost = pvs.reduce((a, pv) => a + estCost(pv).total, 0), yearHours = pvs.reduce((a, pv) => a + (+pv.est_hours || 0), 0);
    const cell = (k, m, need) => {
      const hits = byMonth(m).filter(pv => visitHas(s, pv, k)), nm = k[0] === "+" ? k.slice(1) : (taskBy(k) || {}).name || k;
      if (!hits.length) return `<td class="g-c g-add${m === selM ? " g-sel" : ""}" data-k="${esc(k)}" data-m="${m}" tabindex="0" role="button" aria-label="Add ${esc(nm)} in ${MON_LONG[m]}"><span class="g-plus" aria-hidden="true">+</span>${need && m === 3 ? '<span class="g-need">as needed</span>' : ""}</td>`;
      return `<td class="g-c on${m === selM ? " g-sel" : ""}" data-k="${esc(k)}" data-m="${m}" data-open="${hits[0].id}" tabindex="0" role="button" aria-label="${esc(nm)}, ${MON_LONG[m]}: open the record">${hits.map(pv => { const dv = doneVisit(s, pv), done = dv && (dv.tasks_done || []).includes(k);
        const cls = done ? "done" : dv ? "miss" : "plan", sym = done ? "✓" : dv ? "–" : "✕", note = done ? " · done" : dv ? " · visit closed, task not marked done" : "";
        return `<span class="g-mark ${cls}" title="${esc(pv.date)} · ${esc(VT(pv.type))}${note}">${sym}<small>${+pv.date.slice(8)}</small></span>`; }).join("")}</td>`;
    };
    K().view().innerHTML = head + `
      <details class="g-help" id="gHelp"${helpOpen() ? " open" : ""}><summary>How to use this page</summary><ul>
        <li><b>Add:</b> click an empty month in a task's row (a + appears), or use "+ Add task" and choose the task and the day.</li>
        <li><b>Edit:</b> click a planned visit (✕ or a date in the Visits row) to open its record, then "Move to another month" or "Change tasks". Crew, hours and materials are edited in their rows.</li>
        <li><b>Remove:</b> open the visit and choose "Remove from plan", or use "Remove" to take a task or a visit out. On an approved plan every change asks for a reason.</li>
        <li><b>Colours and symbols:</b> ✕ planned · ✓ done (from the Site History) · – visit closed but the task was not marked done · the number is the day of the month · ● routine task, done at every visit · "as needed" tasks are scheduled only when needed.</li></ul></details>
      <div class="t-bar g-bar"><span>${approved ? `<span class="l-chip g">Approved</span> Changes ask for a reason.` : `<span class="l-chip y">Draft</span> Changes are saved as you go.`}</span><span class="l-sp"></span>
        <button class="btn sm" type="button" id="pAddT">+ Add task</button>
        <button class="btn ghost sm" type="button" id="pEdit" aria-pressed="${editMode}">${sel ? "Edit" : editMode ? "Done editing" : "Edit"}</button>
        <button class="btn ghost sm" type="button" id="pRemove">Remove</button>
        ${approved ? "" : `<button class="btn ghost sm" type="button" id="pApprove">Approve the plan</button>`}</div>
      ${editMode && !sel ? `<p class="l-banner">Editing: use the bin next to a task to take it out of the whole plan (it asks why). Click any month to schedule or move a task.</p>` : ""}
      <div class="g-act" id="gAct" aria-live="polite">${sel ? actBar(s, sel) : `<span class="l-src">Select a visit date in the Visits row to see its actions.</span>`}</div>
      <div class="scroll g-wrap"><table class="g-tab">
        <thead><tr><th class="g-t">Frequency · Task · Component</th>${MONTHS.map((m, i) => `<th${sc(i)}>${m}</th>`).join("")}<th>Year</th><th class="g-notes">Notes</th></tr></thead>
        <tbody>
          <tr class="g-visits"><th class="g-t">Planned visits <span class="l-src">select one</span></th>${MONTHS.map((_, m) => `<td${sc(m)}>${byMonth(m).map(pv => { const dv = doneVisit(s, pv);
            return `<button type="button" class="g-v ${dv ? "done" : ""}" data-pv="${pv.id}" aria-pressed="${pv.id === openRec}" title="${esc(VT(pv.type))} visit, ${esc(pv.date)}">${+pv.date.slice(8)}<small>${esc(pv.type.split(" ")[0])}</small></button>`; }).join("")}
            ${extraDone.filter(v => +v.date.slice(5, 7) - 1 === m).map(v => `<a class="g-v done extra" href="#tool/visit/${v.id}" title="${esc(VT(v.type))} visit, ${esc(v.date)} (not in the plan)">${+v.date.slice(8)}<small>${esc(v.type.split(" ")[0])}</small></a>`).join("")}</td>`).join("")}<td></td><td class="g-notes"><span class="l-src">Routine tasks are done at every visit.</span></td></tr>
          ${rows.map(k => { const t = k[0] === "+" ? null : taskBy(k), rout = isRoutine(k), need = t && t.visit === "When needed";
            return `<tr class="${rout ? "g-rout" : ""}"><th class="g-t">${t ? `<span class="g-freq">${esc(t.visit === "Corrective" || t.sys === "COR" ? "Corrective" : t.visit)}</span><a href="#learn/task/${k}">${label(k)}</a>${t.component ? ` <span class="g-comp">${esc(t.component)}</span>` : ""}` : `<span class="l-chip y">Extra</span> ${label(k)}`}${editMode && !rout ? ` <button type="button" class="g-del" data-del="${esc(k)}" aria-label="Remove this task from the plan">🗑</button>` : ""}</th>
              ${rout ? MONTHS.map((_, m) => `<td${sc(m)}>${byMonth(m).length ? '<span class="g-dot" title="At every visit">●</span>' : ""}</td>`).join("") : MONTHS.map((_, m) => cell(k, m, need)).join("")}<td></td>
              <td class="g-notes">${t ? esc(trimTo(t.when, 120)) : ""}</td></tr>`; }).join("")}
          <tr class="g-res"><th class="g-t">Crew and hours <span class="l-src">people · hours on site</span></th>${MONTHS.map((_, m) => `<td${sc(m)}>${byMonth(m).map(pv => res("crew", pv)).join("")}</td>`).join("")}<td>${yearHours ? yearHours + " h" : ""}</td><td></td></tr>
          <tr class="g-res"><th class="g-t">Materials</th>${MONTHS.map((_, m) => `<td${sc(m)}>${byMonth(m).map(pv => res("mat", pv)).join("")}</td>`).join("")}<td></td><td></td></tr>
          <tr class="g-res g-cost"><th class="g-t">Estimated cost <span class="l-chip r">Sample data</span>${rate() ? "" : `<br><a class="l-src" href="#tool/plan/all/${year}">Set a labor rate</a> <span class="l-src">to add labor</span>`}</th>${MONTHS.map((_, m) => `<td${sc(m)}>${byMonth(m).map(pv => `<span class="g-money">${money(estCost(pv).total)}</span>`).join("")}</td>`).join("")}<td><b>${money(yearCost)}</b></td><td></td></tr>
          <tr class="g-addrow"><th class="g-t" colspan="15"><div class="l-row"><span class="g-plusbig">+</span><select id="gAddSel" aria-label="Add a task"><option value="">Add a task…</option>
            ${L.tasks.filter(t => (t.sys === s.type || t.sys === "COR") && !rows.includes(t.id) && !routine.includes(t.id)).map(t => `<option value="${t.id}">${esc(t.id + " " + t.name)}</option>`).join("")}<option value="+">Another task (write it)</option></select>
            <input id="gAddTxt" placeholder="Describe the task" hidden><button class="btn ghost sm" type="button" id="gAdd">Add</button></div></th></tr>
        </tbody></table></div>
      <p class="l-src">✕ planned · ✓ done (from the Site History) · – visit closed but the task was not marked done · the number is the day of the month · ● routine tasks, done at every visit. Crew, hours, materials and the labor rate are set by the supervisor; crews do not record costs.</p>
      ${histOf([p.id])}`;
    wire();
    q("#pEdit").onclick = () => { if (sel) return tasksDlg(s, p, sel); editMode = !editMode; plan(s.id, year); };
    q("#pAddT").onclick = () => addTaskDlg(s, p, year);
    q("#pRemove").onclick = () => removeDlg(s, p, year, sel);
    q("#gHelp").ontoggle = e => { if (!e.target.open) try { localStorage.setItem("vts_plan_help_seen", "1"); } catch (x) {} };
    if (q("#pApprove")) q("#pApprove").onclick = () => { p.status = "approved"; p.approved = K().today(); St.persist(); plan(s.id, year); };
    q("#gAddSel").onchange = e => { q("#gAddTxt").hidden = e.target.value !== "+"; };
    q("#gAdd").onclick = () => {
      const v = q("#gAddSel").value, txt = q("#gAddTxt").value.trim(), k = v === "+" ? (txt ? "+" + txt : "") : v;
      if (!k) return;
      p.rows = [...new Set([...(p.rows || []), k])]; St.persist(); editMode = true; plan(s.id, year);
    };
    qa("[data-del]").forEach(b => b.onclick = () => {
      const k = b.dataset.del;
      reasonCat(`Remove "${k[0] === "+" ? k.slice(1) : (taskBy(k) || {}).name || k}" from the ${year} plan`, (reason, cat) => {
        const next = p.planned_visits.map(pv => { const v = JSON.parse(JSON.stringify(pv)); v.tasks = chosen(s.type, v).filter(t => t !== k); v.extra_tasks = v.extra_tasks.filter(x => keyOf(x) !== k); return v; });
        p.rows = (p.rows || []).filter(r => r !== k);
        St.update("annual_plans", p.id, {planned_visits: next}, `Task removed: ${k}. ${reason}`, cat); plan(s.id, year);
      }, null, true);
    });
    const openIt = id => { openRec = id; hideCard(); const y = window.scrollY; plan(s.id, year); window.scrollTo(0, y); const a = q("#gAct"); if (a) a.scrollIntoView({block: "nearest"}); };
    qa("td.g-c").forEach(td => { const go = () => td.dataset.open ? openIt(td.dataset.open) : cellDlg(s, p, td.dataset.k, +td.dataset.m, year);
      td.onclick = go; td.onkeydown = e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); go(); } }; });
    qa("[data-pv].g-v").forEach(b => {
      const pv = p.planned_visits.find(x => x.id === b.dataset.pv), card = () => showCard(b, visitCard(s, pv));
      b.onmouseenter = card; b.onfocus = card; b.onmouseleave = hideCard; b.onblur = hideCard;
      b.onkeydown = e => { if (e.key === "Escape") hideCard(); };
      b.onpointerdown = e => { b._touch = e.pointerType === "touch"; };
      b.onclick = e => { if (b._touch && touchArmed !== b) { e.preventDefault(); touchArmed = b; card(); return; }   /* touch: first tap shows the card, second opens */
        touchArmed = null; openIt(openRec === b.dataset.pv ? null : b.dataset.pv); };
    });
    document.onkeydown = e => { if (e.key === "Escape") hideCard(); };
    qa("[data-ed]").forEach(b => b.onclick = e => { e.stopPropagation(); openPop(s, p, b, year); });
    wireAct(s, p, year);
    if (popOpen) { const b = q(`[data-ed="${popOpen.kind}"][data-pv="${popOpen.pv}"]`); popOpen = null; if (b) openPop(s, p, b, year); }
  }
  /* the slim bar of actions for the selected visit */
  function actBar(s, pv) {
    const dv = St.visitsOf(s.id).find(v => v.planned_id === pv.id || v.date === pv.date);
    return `<b>${esc(VT(pv.type))} visit · ${esc(shortDate(pv.date))}</b>${chipOf(vStatus(s, pv))}<span class="l-sp"></span>
      ${dv ? `<a class="btn sm" href="#tool/visit/${dv.id}">Open the Visit Sheet</a>` : `<button class="btn sm" type="button" data-act="open">Open the Visit Sheet</button>`}
      <button class="btn ghost sm" type="button" data-act="send">Send to phone</button><button class="btn ghost sm" type="button" data-act="move">Move to another month</button>
      <button class="btn ghost sm" type="button" data-act="tasks">Change tasks</button>${dv ? "" : `<button class="btn ghost sm" type="button" data-act="rm">Remove from plan</button>`}
      <button class="btn ghost sm" type="button" data-act="close" aria-label="Clear the selection">×</button>`;
  }
  function wireAct(s, p, year) {
    const pv = p.planned_visits.find(x => x.id === openRec); if (!pv) return;
    const b = n => q(`#gAct [data-act="${n}"]`);
    if (b("open")) b("open").onclick = () => { const v = startVisit(s, pv); location.hash = "#tool/visit/" + v.id; };
    b("send").onclick = () => sendDlg(s, {date: pv.date, type: pv.type, planned_id: pv.id, tasks_planned: [...chosen(s.type, pv), ...pv.extra_tasks.map(keyOf)]});
    b("close").onclick = () => { openRec = null; const y = window.scrollY; plan(s.id, year); window.scrollTo(0, y); };
    b("tasks").onclick = () => tasksDlg(s, p, pv);
    if (b("rm")) b("rm").onclick = () => { openRec = null; changePlan(s, p, clone(p.planned_visits).filter(v => v.id !== pv.id), `${VT(pv.type)} visit of ${pv.date} removed from the plan`, true); };
    b("move").onclick = () => {
      const dv = St.visitsOf(s.id).find(v => v.planned_id === pv.id || v.date === pv.date);
      K().openDlg(`<h3>Move the visit to another month</h3><p class="l-src">All the tasks of this visit move with it.</p><form id="geF" class="stack"><div class="grid2">
          <div class="f"><label for="geD">Date</label><input type="date" id="geD" value="${pv.date}" required></div>
          <div class="f"><label for="geT">Type</label><select id="geT">${TYPES.map(t => `<option value="${t}"${t === pv.type ? " selected" : ""}>${VT(t)}</option>`).join("")}</select></div>
          <div class="f"><label for="geC">Crew (people)</label><input type="number" min="0" id="geC" value="${pv.est_crew ?? ""}"></div>
          <div class="f"><label for="geH">Hours on site</label><input type="number" min="0" step="0.5" id="geH" value="${pv.est_hours ?? ""}"></div></div>
        <div class="row"><button class="btn" type="submit">Save</button>${dv ? "" : `<button class="btn ghost" type="button" id="geRm">Remove the visit</button>`}<button class="btn ghost" type="button" data-close>Cancel</button></div></form>`);
      q("#geF").onsubmit = e => {
        e.preventDefault(); q("#toolDlg").close();
        const num = id => q(id).value === "" ? null : +q(id).value;
        const next = clone(p.planned_visits).map(v => v.id === pv.id ? {...v, date: q("#geD").value, type: q("#geT").value, est_crew: num("#geC"), est_hours: num("#geH")} : v);
        changePlan(s, p, next, `Visit of ${pv.date} edited`, false);
      };
      if (q("#geRm")) q("#geRm").onclick = () => { q("#toolDlg").close(); openRec = null; changePlan(s, p, clone(p.planned_visits).filter(v => v.id !== pv.id), "Visit removed", true); };
    };
  }
  function addTaskDlg(s, p, year) {
    const opts = L.tasks.filter(t => t.sys === s.type || t.sys === "COR").sort((a, b) => (a.sys === "COR") - (b.sys === "COR") || a.no - b.no);
    K().openDlg(`<h3>Add a task to the ${year} plan</h3><form id="atF" class="stack">
      <div class="f"><label for="atT">Task</label><select id="atT" required><option value="">Choose a task…</option>${opts.map(t => `<option value="${t.id}">${esc(t.id + " " + t.name)}</option>`).join("")}<option value="+">Another task (write it)</option></select></div>
      <div class="f" id="atTxtF" hidden><label for="atTxt">Describe the task</label><input id="atTxt"></div>
      <div class="f"><label for="atD">Day</label><input type="date" id="atD" min="${year}-01-01" max="${year}-12-31" value="${year}-${String(new Date().getMonth() + 1).padStart(2, "0")}-15" required></div>
      <p class="l-src">If another visit is planned that day, the task joins it; otherwise a new visit is added.</p>
      <div class="row"><button class="btn" type="submit">Add</button><button class="btn ghost" type="button" data-close>Cancel</button></div></form>`);
    q("#atT").onchange = e => { q("#atTxtF").hidden = e.target.value !== "+"; };
    q("#atF").onsubmit = e => { e.preventDefault(); const v = q("#atT").value, txt = q("#atTxt").value.trim(), k = v === "+" ? (txt ? "+" + txt : "") : v, day = q("#atD").value;
      if (!k || !day) return; q("#toolDlg").close(); p.rows = [...new Set([...(p.rows || []), k])];
      changePlan(s, p, addTo(s, clone(p.planned_visits), k, day, p), `${k[0] === "+" ? k.slice(1) : (taskBy(k) || {}).name || k} added on ${day}`, false); };
  }
  function removeDlg(s, p, year, sel) {
    const pvs = p.planned_visits.slice().sort((a, b) => a.date.localeCompare(b.date)).filter(pv => !St.visitsOf(s.id).some(v => v.status === "closed" && (v.planned_id === pv.id || v.date === pv.date)));
    const rows = ganttRows(s, p).filter(k => !isRoutine(k) && p.planned_visits.some(pv => visitHas(s, pv, k)));
    K().openDlg(`<h3>Remove from the ${year} plan</h3><form id="rmF" class="stack">
      <fieldset><legend>What do you want to remove?</legend><label class="check"><input type="radio" name="rmK" value="visit" checked> A visit, with all its tasks</label><label class="check"><input type="radio" name="rmK" value="task"> A task, from every month</label></fieldset>
      <div class="f" id="rmVF"><label for="rmV">Visit</label><select id="rmV">${pvs.map(pv => `<option value="${pv.id}"${sel && sel.id === pv.id ? " selected" : ""}>${esc(pv.date)} · ${esc(VT(pv.type))}</option>`).join("")}</select></div>
      <div class="f" id="rmTF" hidden><label for="rmT">Task</label><select id="rmT">${rows.map(k => `<option value="${esc(k)}">${k[0] === "+" ? esc(k.slice(1)) : esc(k + " " + ((taskBy(k) || {}).name || ""))}</option>`).join("")}</select></div>
      <p class="l-src">Visits already done stay: they are in the Site History. It asks for a reason.</p>
      <div class="row"><button class="btn" type="submit">Remove</button><button class="btn ghost" type="button" data-close>Cancel</button></div></form>`);
    qa("[name=rmK]").forEach(r => r.onchange = () => { const t = q("[name=rmK]:checked").value === "task"; q("#rmVF").hidden = t; q("#rmTF").hidden = !t; });
    q("#rmF").onsubmit = e => { e.preventDefault(); q("#toolDlg").close();
      if (q("[name=rmK]:checked").value === "visit") { const id = q("#rmV").value, pv = p.planned_visits.find(x => x.id === id); if (!pv) return; openRec = null;
        changePlan(s, p, clone(p.planned_visits).filter(v => v.id !== id), `${VT(pv.type)} visit of ${pv.date} removed from the plan`, true); }
      else { const k = q("#rmT").value; if (!k) return; p.rows = (p.rows || []).filter(r => r !== k);
        changePlan(s, p, removeFrom(s, clone(p.planned_visits), k, p.planned_visits.map(x => x.id)), `Task removed: ${k}`, true); } };
  }
  function tasksDlg(s, p, pv) {
    const opts = L.tasks.filter(t => t.sys === s.type || t.sys === "COR").sort((a, b) => (a.sys === "COR") - (b.sys === "COR") || a.no - b.no), free = pv.extra_tasks.filter(x => !x.task);
    K().openDlg(`<h3>Change tasks · ${esc(VT(pv.type))} visit, ${esc(shortDate(pv.date))}</h3><form id="ctF" class="stack"><div class="g-ctl">
      ${opts.map(t => `<label class="check"><input type="checkbox" value="${t.id}"${visitHas(s, pv, t.id) || isRoutine(t.id) ? " checked" : ""}${isRoutine(t.id) ? " disabled" : ""}> ${esc(t.name)} <span class="l-src">${t.id}${isRoutine(t.id) ? " · at every visit" : ""}</span></label>`).join("")}
      ${free.map(x => `<label class="check"><input type="checkbox" value="+${esc(x.text)}" checked> ${esc(x.text)} <span class="l-chip y">Extra</span></label>`).join("")}</div>
      <div class="row"><button class="btn" type="submit">Save</button><button class="btn ghost" type="button" data-close>Cancel</button></div></form>`);
    q("#ctF").onsubmit = e => { e.preventDefault(); const on = qa("#ctF input:checked:not(:disabled)").map(i => i.value); q("#toolDlg").close();
      const next = clone(p.planned_visits).map(v => v.id !== pv.id ? v : {...v, tasks: on.filter(k => k[0] !== "+" && (taskBy(k) || {}).sys === s.type),
        extra_tasks: [...on.filter(k => (taskBy(k) || {}).sys === "COR").map(k => ({task: k, text: taskBy(k).name})), ...on.filter(k => k[0] === "+").map(k => ({task: null, text: k.slice(1)}))]});
      changePlan(s, p, next, `Tasks of the visit of ${pv.date} changed`, false); };
  }
  const helpOpen = () => { try { return !localStorage.getItem("vts_plan_help_seen"); } catch (e) { return true; } };
  /* small editors that open in place, inside the cell: crew and hours, or the list of materials */
  let popOpen = null;
  function openPop(s, p, btn, year) {
    qa(".g-pop").forEach(x => x.remove());
    const pv = p.planned_visits.find(x => x.id === btn.dataset.pv), kind = btn.dataset.ed, td = btn.closest("td");
    const box = document.createElement("div"); box.className = "g-pop"; box.setAttribute("role", "dialog"); box.setAttribute("aria-label", kind === "crew" ? "Crew and hours" : "Materials");
    const save = (fn, what) => { popOpen = {pv: pv.id, kind}; changePlan(s, p, clone(p.planned_visits).map(v => v.id === pv.id ? fn(clone(v)) : v), what, false); };
    if (kind === "crew") {
      box.innerHTML = `<b>${esc(VT(pv.type))} · ${esc(shortDate(pv.date))}</b><label class="l-lab">Crew (people) <input type="number" min="0" data-c value="${pv.est_crew ?? ""}" style="width:5rem"></label>
        <label class="l-lab">Hours on site <input type="number" min="0" step="0.5" data-h value="${pv.est_hours ?? ""}" style="width:5rem"></label>
        <div class="row"><button class="btn sm" type="button" data-ok>Save</button><button class="btn ghost sm" type="button" data-x>Close</button></div>`;
      q("[data-ok]", box).onclick = () => { const n = sel => q(sel, box).value === "" ? null : +q(sel, box).value; popOpen = null; changePlan(s, p, clone(p.planned_visits).map(v => v.id === pv.id ? {...v, est_crew: n("[data-c]"), est_hours: n("[data-h]")} : v), `Crew and hours of the visit of ${pv.date} changed`, false); };
    } else {
      const m = pv.materials || [];
      box.innerHTML = `<b>Materials · ${esc(VT(pv.type))} · ${esc(shortDate(pv.date))}</b>
        <ul class="g-matl">${m.map((x, i) => `<li><span>${esc(x.qty)} ${esc(x.unit || "")} ${esc(x.item)}${x.unit_cost ? ` · $${esc(x.unit_cost)} each` : ""}</span><button class="btn ghost sm" type="button" data-rm="${i}" aria-label="Remove ${esc(x.item)}">Remove</button></li>`).join("") || "<li class='l-src'>No materials yet.</li>"}</ul>
        <div class="g-matadd"><input data-mi="item" placeholder="Item" aria-label="Item"><input data-mi="qty" type="number" min="0" step="any" placeholder="Qty" aria-label="Quantity"><input data-mi="unit" placeholder="Unit" aria-label="Unit"><input data-mi="unit_cost" type="number" min="0" step="any" placeholder="$ each" aria-label="Unit cost"></div>
        <div class="row"><button class="btn sm" type="button" data-add>Add</button><button class="btn ghost sm" type="button" data-x>Close</button></div>`;
      q("[data-add]", box).onclick = () => { const g = n => q(`[data-mi=${n}]`, box).value.trim(); if (!g("item")) return;
        save(v => (v.materials = [...(v.materials || []), {item: g("item"), qty: +g("qty") || 0, unit: g("unit"), unit_cost: +g("unit_cost") || 0}], v), `Material added to the visit of ${pv.date}: ${g("item")}`); };
      qa("[data-rm]", box).forEach(b => b.onclick = () => save(v => (v.materials.splice(+b.dataset.rm, 1), v), `Material removed from the visit of ${pv.date}`));
    }
    const close = () => { box.remove(); btn.focus(); };
    q("[data-x]", box).onclick = close;
    box.onkeydown = e => { if (e.key === "Escape") { e.stopPropagation(); close(); } };
    box.onclick = e => e.stopPropagation();
    td.appendChild(box); const f = q("input", box); if (f) f.focus();
  }
  function wire() {
    q("#pSite").onchange = e => location.hash = `#tool/plan/${e.target.value}/${q("#pYear").value}`;
    q("#pYear").onchange = e => location.hash = `#tool/plan/${q("#pSite").value}/${e.target.value}`;
  }
  function newPlan(s, year) {
    const id = `P-${s.id}-${year}`, d = (m, day) => `${year}-${String(m).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    St.put("annual_plans", {id, site: s.id, year, status: "draft", rows: [], planned_visits: FIXED.map(([m, day, t], i) => ({id: `${id}-${i + 1}`, date: d(m, day), type: t, extra_tasks: [], materials: []}))});
  }
  /* save a change. Draft: direct. Approved, or a removal: asks a reason (edit history). */
  function changePlan(s, p, next, what, needReason) {
    if (p.status !== "approved" && !needReason) { p.planned_visits = next; St.persist(); redraw(s, p.year); return; }
    reasonCat(`${p.status === "approved" ? "Change the approved plan" : "Change the plan"}: ${what}`, (reason, cat) => { St.update("annual_plans", p.id, {planned_visits: next}, `${what}. ${reason}`, cat); redraw(s, p.year); }, () => redraw(s, p.year), needReason);
  }
  const clone = o => JSON.parse(JSON.stringify(o));
  function typeFor(k, month) {
    const t = taskBy(k);
    if (!t) return "When needed";
    if (t.sys === "COR") return "Corrective";
    return {"Spring visit": "Spring", "Pre-storm visit": "Pre-storm", "January review (office)": "January review", "Post-storm visit": "After storm", "After storms": "After storm"}[t.visit] || "When needed";
  }
  /* click on a month cell in edit mode */
  function cellDlg(s, p, k, m, year) {
    const first = `${year}-${String(m + 1).padStart(2, "0")}-01`, last = new Date(year, m + 1, 0).getDate(), lastD = `${year}-${String(m + 1).padStart(2, "0")}-${last}`;
    const inMonth = p.planned_visits.filter(pv => +pv.date.slice(5, 7) - 1 === m), here = inMonth.filter(pv => visitHas(s, pv, k));
    const name = k[0] === "+" ? k.slice(1) : (taskBy(k) || {}).name || k;
    K().openDlg(`<h3>${esc(name)} · ${MON_LONG[m]} ${year}</h3>
      ${here.length ? `<p>Scheduled on ${here.map(pv => `<b>${esc(pv.date)}</b> (${esc(VT(pv.type))})`).join(", ")}.</p>` : ""}
      <form id="gcF" class="stack">
        <div class="f"><label for="gcD">${here.length ? "Move it to" : "Which day?"}</label><input type="date" id="gcD" min="${first}" max="${lastD}" value="${here[0] ? here[0].date : (inMonth[0] ? inMonth[0].date : `${year}-${String(m + 1).padStart(2, "0")}-15`)}" required></div>
        ${inMonth.length ? `<p class="l-src">Visits already planned this month: ${inMonth.map(pv => `${esc(pv.date)} (${esc(VT(pv.type))})`).join(", ")}. Choose one of those days to do the task in the same visit.</p>` : ""}
        <div class="row"><button class="btn" type="submit">${here.length ? "Move" : "Schedule"}</button>${here.length ? `<button class="btn ghost" type="button" id="gcRm">Take it out of ${MON_LONG[m]}</button>` : ""}<button class="btn ghost" type="button" data-close>Cancel</button></div></form>`);
    q("#gcF").onsubmit = e => {
      e.preventDefault(); const day = q("#gcD").value; if (!day) return;
      let next = clone(p.planned_visits);
      if (here.length) next = removeFrom(s, next, k, here.map(x => x.id));
      next = addTo(s, next, k, day, p);
      q("#toolDlg").close();
      changePlan(s, p, next, here.length ? `${name} moved to ${day}` : `${name} scheduled on ${day}`, false);
    };
    if (q("#gcRm")) q("#gcRm").onclick = () => { q("#toolDlg").close(); changePlan(s, p, removeFrom(s, clone(p.planned_visits), k, here.map(x => x.id)), `${name} taken out of ${MON_LONG[m]}`, true); };
  }
  function addTo(s, list, k, day, p) {
    let pv = list.find(v => v.date === day);
    if (!pv) { pv = {id: `${p.id}-${Date.now().toString(36)}`, date: day, type: typeFor(k), extra_tasks: [], materials: [], tasks: []}; list.push(pv); }
    if (k[0] === "+") { if (!pv.extra_tasks.some(x => keyOf(x) === k)) pv.extra_tasks.push({task: null, text: k.slice(1)}); }
    else if (suggested(s.type, pv.type).includes(k) || !taskBy(k) || taskBy(k).sys === s.type) { pv.tasks = [...new Set([...chosen(s.type, pv), k])]; }
    else if (!pv.extra_tasks.some(x => x.task === k)) pv.extra_tasks.push({task: k, text: (taskBy(k) || {}).name || k});
    return list;
  }
  function removeFrom(s, list, k, ids) {
    return list.map(pv => { if (!ids.includes(pv.id)) return pv; pv.tasks = chosen(s.type, pv).filter(t => t !== k); pv.extra_tasks = pv.extra_tasks.filter(x => keyOf(x) !== k); return pv; })
               .filter(pv => FIXED.some(f => f[2] === pv.type) || pv.type === "Routine" || pv.type === "After storm" || chosen(s.type, pv).length || pv.extra_tasks.length);
  }
  /* ================= Annual plan: overview of all VTS (rows) by month ================= */
  const SYM = {done: "✓", plan: "○", late: "!"}, WORD = {done: "Done", plan: "Planned", late: "Overdue"};
  function vStatus(s, pv) { return doneVisit(s, pv) ? "done" : pv.date < K().today() ? "late" : "plan"; }
  const chipOf = st => `<span class="o-key o-${st}"><span aria-hidden="true">${SYM[st]}</span> ${WORD[st]}</span>`;
  const shortDate = d => new Date(d + "T12:00:00").toLocaleDateString("en-US", {month: "short", day: "numeric"});
  function overview(yearArg) {
    const year = +yearArg || yearNow();
    after = () => overview(year);
    const sites = St.sites().filter(x => x.status !== "decommissioned" || (x.decommissioned && x.decommissioned.date.slice(0, 4) >= String(year)));
    const years = [...new Set([...St.data.annual_plans.map(x => x.year), yearNow(), yearNow() + 1])].sort();
    const monthCost = Array(12).fill(0), count = {done: 0, plan: 0, late: 0};
    let rowsHtml = "";
    sites.forEach(s => {
      const p = St.planOf(s.id, year), pvs = p ? p.planned_visits.slice().sort((a, b) => a.date.localeCompare(b.date)) : [];
      const extra = St.visitsOf(s.id).filter(v => v.status === "closed" && v.date.slice(0, 4) === String(year) && !pvs.some(pv => pv.id === v.planned_id || pv.date === v.date));
      const cells = Array.from({length: 12}, () => []);
      pvs.forEach(pv => {
        const st = vStatus(s, pv), c = estCost(pv), n = [...chosen(s.type, pv), ...pv.extra_tasks].length, m = +pv.date.slice(5, 7) - 1;
        count[st]++; monthCost[m] += c.total;
        const sum = `${VT(pv.type)} visit · ${shortDate(pv.date)} · ${n} task${n === 1 ? "" : "s"} · ${rate() ? "estimated " + money(c.total) : "Set a labor rate to see the cost"}`;
        cells[m].push(`<button type="button" class="o-chip o-${st}" data-site="${s.id}" data-pv="${pv.id}" aria-label="${esc(WORD[st] + ": " + sum)}"><span aria-hidden="true">${SYM[st]} ${+pv.date.slice(8)}</span><span class="o-tip" aria-hidden="true">${esc(WORD[st])} · ${esc(sum)}</span></button>`);
      });
      extra.forEach(v => { count.done++; cells[+v.date.slice(5, 7) - 1].push(`<a class="o-chip o-done o-extra" href="#tool/visit/${v.id}" aria-label="${esc(`Done: ${VT(v.type)} visit · ${shortDate(v.date)} · not in the plan`)}"><span aria-hidden="true">✓ ${+v.date.slice(8)}</span><span class="o-tip" aria-hidden="true">Done · ${esc(VT(v.type))} visit · ${esc(shortDate(v.date))} · not in the plan</span></a>`); });
      rowsHtml += `<tr><th class="g-t" scope="row"><span class="sdot" style="background:${K().COLOR[s.type]}"></span><a href="#tool/vts/${s.id}">${esc(s.name)}</a><br><span class="l-src">${esc(K().NAME[s.type])}${p ? (p.status === "approved" ? " · approved" : " · draft") : ""}</span>
          ${p ? "" : `<br><a class="l-src" href="#tool/plan/${s.id}/${year}">No plan for ${year}. Create it →</a>`}</th>${cells.map(c => `<td class="o-c">${c.join("")}</td>`).join("")}</tr>`;
    });
    K().view().innerHTML = `<div class="l-row"><h2 style="margin:0">Annual plan (F03)</h2><span class="l-sp"></span>
        <label class="l-lab">Year <select id="oYear">${years.map(y => `<option${y === year ? " selected" : ""}>${y}</option>`).join("")}</select></label>
        <label class="l-lab">Labor rate <input type="number" min="0" step="1" id="pRate" value="${rate() ?? ""}" placeholder="$ per person-hour" style="width:9rem"></label></div>
      <p class="t-intro">All your systems by month: ✓ done, ○ planned, ! overdue. Select a visit to open the plan of that system with the visit selected.</p>
      <p class="l-src">All your VTS in ${year}: ${count.done} done, ${count.plan} planned, ${count.late} overdue. Status uses today's date (${esc(K().today())}). Point at a visit for a summary; select it to open that VTS's plan with the visit selected.</p>
      <div class="scroll g-wrap"><table class="g-tab o-grid"><caption class="vh">Visits of every VTS by month in ${year}</caption>
        <thead><tr><th class="g-t" scope="col">VTS</th>${MONTHS.map(m => `<th scope="col">${m}</th>`).join("")}</tr></thead>
        <tbody>${rowsHtml || `<tr><td colspan="13">No VTS yet. <a href="#tool/vts/new">Register a system</a>.</td></tr>`}
          <tr class="o-cost"><th class="g-t" scope="row">Estimated cost <span class="l-chip r">Sample data</span>${rate() ? "" : `<br><span class="l-src">Materials only: set a labor rate</span>`}</th>${monthCost.map(c => `<td>${c ? money(c) : ""}</td>`).join("")}</tr></tbody></table></div>
      <p class="d-legend">${["done", "plan", "late"].map(chipOf).join(" ")} <span class="l-src">The number is the day of the month.</span></p>`;
    q("#oYear").onchange = e => { openRec = null; location.hash = `#tool/plan/all/${e.target.value}`; };
    q("#pRate").onchange = e => { St.data.organization.labor_rate = e.target.value === "" ? null : +e.target.value; St.persist(); overview(year); };
    qa(".o-chip[data-pv]").forEach(b => {
      b.onclick = () => { const f = findPv(b.dataset.pv); if (!f) return; openRec = f.pv.id; location.hash = `#tool/plan/${f.s.id}/${f.p.year}`; };
      b.onkeydown = e => { if (e.key === "Escape") b.classList.add("o-hide"); };
      b.onblur = () => b.classList.remove("o-hide");
    });
  }
  function findPv(id) {
    for (const p of St.data.annual_plans) { const pv = p.planned_visits.find(x => x.id === id); if (pv) return {s: St.site(p.site), p, pv}; }
    return null;
  }


  /* ---------- the Visit Sheet as the F04 of its system: header, Site Conditions, inspection checklist, tasks, crew ---------- */
  const NR = '<span class="muted">Not recorded</span>';
  const show = x => x === null || x === undefined || String(x).trim() === "" ? NR : esc(x);
  /* the checklist items of a system in the F04 order (by section, as in the Excel), each with its F04 number */
  function f04Items(sys) {
    const all = L.checklist.filter(i => i.sys === sys), secs = [...new Set(all.map(i => i.sec))];
    return secs.flatMap(sc => all.filter(i => i.sec === sc)).map((i, k) => ({...i, n: k + 1}));
  }
  const chkTypeOf = v => v.type === "Spring" ? "Routine" : VT(v.type);   /* F04 columns Routine / Post-storm / Pre-storm; the spring visit uses the routine items */
  /* the F04 visit columns in words (no letters: "P" could be post-storm or pre-storm) */
  const COLS = ["Routine", "Post-storm", "Pre-storm"];
  const colsNote = v => `<p class="l-src f04-cols">Visit columns of the F04: ${COLS.map(c => c === chkTypeOf(v) ? `<b>${c}</b>` : c).join(" · ")}. ${v.type === "Spring"
    ? "Spring visit: Routine items plus the spring tasks." : `This ${esc(VT(v.type).toLowerCase())} visit uses the ${esc(chkTypeOf(v))} column.`}</p>`;
  const itemsFor = (s, v) => v.type === "January review" ? [] : f04Items(s.type).filter(i => i.vis.includes(chkTypeOf(v)));
  function siteConditions(s) {
    const p = s.params || {}, rows = ((L.siteParams || {})[s.type] || []).map(f => {
      const k = f.field.toLowerCase();
      const val = k.startsWith("year built") ? s.year_built : k.startsWith("drainage area") ? (s.drainage_area ? `${s.drainage_area.value} ${s.drainage_area.unit}` : "") : K().paramValue(p, f.field);
      return `<tr><th>${esc(f.field)}</th><td>${show(val)}</td></tr>`; }).join("");
    return `<section class="f04-b"><h3>Site Conditions <span class="l-src">filled in by the supervisor from the design or the Annual plan</span></h3><table class="t-kv">${rows}</table>
      <p class="l-src"><a href="#tool/vts/${s.id}">Change them in the VTS record →</a></p></section>`;
  }
  const f04File = s => (L.downloads || []).find(d => d.code === `${s.type}_F04`);
  function f04Top(s) {
    const x = f04File(s);
    return `<div class="row f04-act no-print"><button class="btn ghost sm" type="button" onclick="window.print()">Print / Save as PDF</button>${x ? `<a class="btn ghost sm" href="${x.file}" download>Download Excel (blank F04)</a>` : ""}</div>`;
  }
  /* ================= Visit Sheet ================= */
  function startVisit(s, pv) {
    const id = `V-${s.id.replace(/^S-/, "")}-${pv.date}-${Date.now().toString(36).slice(-4)}`;
    const v = {id, site: s.id, date: pv.date, type: pv.type, status: "draft", planned_id: pv.id, crew_size: null, hours_on_site: null, hours_crew_total: null, last_rain: null,
      tasks_planned: [...chosen(s.type, pv), ...pv.extra_tasks.map(x => x.task || "+" + x.text)], tasks_done: [], mowing: null, invasive_removed: [], photos: [], all_photo_points_taken: null,
      notes: "", supervisor_role: "supervisor", sign_off: null, form: {items: {}, water: {kit: "strip-n"}, water_at_inlet: null}};
    St.put("visits", v); return v;
  }
  function visit(id) {
    const v = St.visit(id);
    if (!v) { K().view().innerHTML = `<p>Visit not found. <a href="#tool/plan">Back to the plan</a></p>`; return; }
    const s = St.site(v.site);
    if (v.status === "closed") return closedView(s, v);
    renderForm(s, v, {mode: "tool", box: () => K().view(), save: () => St.put("visits", v), again: () => visit(id)});
  }
  /* The Visit Sheet form. o.mode "tool" (supervisor, store) or "phone" (field page, saved on the phone). */
  function renderForm(s, v, o) {
    const id = v.id, phone = o.mode === "phone";
    const f = v.form = v.form || {items: {}, water: {kit: "strip-n"}};
    const items = itemsFor(s, v);
    const nitrate = nitrateSys(s.type), kit = KITS[f.water.kit || "strip-n"], pp = (s.params || {}).photo_points;
    const mowTask = v.tasks_planned.some(t => /_T03$/.test(t) && /Vegetation Maintenance/.test((taskBy(t) || {}).name || ""));
    let sec = "";
    o.box().innerHTML = `
      ${phone ? "" : `<p><a href="#tool/plan/${s.id}/${v.date.slice(0, 4)}">← Annual plan</a> · <a href="#tool/visits">← Next visits</a></p>`}
      <div class="t-card"><div class="t-band" style="background:${K().COLOR[s.type]}"><span>Visit Sheet (F04) · ${esc(s.type)}_F04</span><span class="l-sp"></span><span class="l-chip y">${phone ? "On this phone" : "Open"}</span></div>
      <form id="vf" class="t-head stack" novalidate>
        <h2 class="l-title" style="margin:0">${esc(s.name)} <span class="l-src">${esc(s.id)}</span></h2>
        ${phone ? "" : f04Top(s)}
        <div class="grid3"><div class="f"><label>Date</label><input type="date" name="date" value="${v.date}"></div>
          <div class="f"><label>Visit type</label><select name="type">${TYPES.map(t => `<option value="${t}"${t === v.type ? " selected" : ""}>${VT(t)}</option>`).join("")}</select></div>
          <div class="f"><label>Last rain (date, inches)</label><div class="l-row"><input type="date" name="rain_date" value="${v.last_rain?.date || ""}" style="flex:1"><input type="number" step="0.1" min="0" name="rain_in" value="${v.last_rain?.amount_in ?? ""}" style="width:6rem" aria-label="Rain amount, inches"></div></div></div>
        <div class="grid2"><div class="f"><label>Inspector</label><input name="inspector" value="${esc(v.inspector || "")}"></div><div class="f"><label>Weather</label><input name="weather" value="${esc(v.weather || "")}" placeholder="for example, sunny, light rain"></div></div>
        ${siteConditions(s)}
        ${ON_SITE.includes(v.type) ? `<fieldset><legend>Did water reach the inlet and move through the whole system, with no shortcuts?</legend>${yn("water_at_inlet", f.water_at_inlet)}</fieldset>` : ""}
        ${items.length ? `<h3>Inspection checklist <span class="l-src">${items.length} items for this visit</span></h3>${colsNote(v)}${items.map(i => { const a = f.items[i.id] || {}; const head = i.sec !== sec ? `<h4 class="t-sec">${esc(sec = i.sec)}</h4>` : "";
          return head + `<div class="t-item-q${a.a === "abnormal" ? " ab" : ""}" data-item="${i.id}"><p><b>${i.n}. ${esc(i.q)}</b> <span class="l-src">${i.id}${f.items[i.id] && f.items[i.id].a ? "" : " · not answered"}</span></p><p class="l-src">${esc(i.look)}</p>
            <div class="t-seg" role="group" aria-label="Answer">${[["ok", "OK"], ["abnormal", "Abnormal"], ["na", "N/A"]].map(([k, n]) => `<button type="button" data-ans="${k}" aria-pressed="${a.a === k}">${n}</button>`).join("")}</div>
            ${a.a === "abnormal" ? `<p class="l-warn"><b>If abnormal:</b> ${esc(i.ab)}</p><div class="grid2"><div class="f"><label>Location in the system</label><input data-k="loc" value="${esc(a.loc || "")}"></div><div class="f"><label>Notes</label><input data-k="note" value="${esc(a.note || "")}"></div></div>
              <label class="check"><input type="checkbox" data-k="photo"${a.photo ? " checked" : ""}> Photo taken${i.photo ? " (required for this item)" : ""}</label><label class="check"><input type="checkbox" data-k="fixed"${a.fixed ? " checked" : ""}> Fixed now (small fix)</label>
              ${BURROW_ITEMS.includes(i.id) ? `<div class="grid3"><div class="f"><label>About how many burrows</label><select data-k="count">${["", "none", "1 to 5", "more than 5"].map(o => `<option${a.count === o ? " selected" : ""}>${o}</option>`).join("")}</select></div>
                <div class="f"><label>Do they look in use?</label><select data-k="use">${["", "looks in use", "does not look in use", "not sure"].map(o => `<option${a.use === o ? " selected" : ""}>${o}</option>`).join("")}</select></div>
                <div class="f"><label>Since the last visit</label><select data-k="trend">${["", "more", "fewer", "about the same", "first time"].map(o => `<option${a.trend === o ? " selected" : ""}>${o}</option>`).join("")}</select></div></div>` : ""}
              ${i.go.length ? `<p class="l-src">Go to: ${i.go.map(taskLink).join(" · ")}</p>` : ""}` : ""}</div>`; }).join("")}` : (v.type === "January review" ? `<p class="l-src">Office review: no checklist.</p>` : "")}
        ${v.type === "Spring" ? `<fieldset class="t-req"><legend>Spring visit: water check <span class="l-chip r">Required items marked</span></legend>
          <div class="grid2"><div><p>Water flowing at the inlet?</p>${yn("flow_in", f.water.flow_in)}</div><div><p>Water flowing at the outlet?</p>${yn("flow_out", f.water.flow_out)}</div></div>
          <p><b>Required.</b> Jar comparison: is the outlet jar less murky/brown than the inlet jar?</p>${yn("jar", f.water.jar)}<label class="check"><input type="checkbox" name="jar_photo"${f.water.jar_photo ? " checked" : ""}> Photo of both jars side by side (required)</label>
          ${nitrate ? `<div class="f"><label>Kit or instrument</label><select name="kit">${Object.entries(KITS).map(([k, x]) => `<option value="${k}"${(f.water.kit || "strip-n") === k ? " selected" : ""}>${esc(x.name)} (${esc(x.range)})</option>`).join("")}</select></div>
            <div class="grid2">${["in", "out"].map(pt => `<div class="panel"><p><b>Required.</b> ${esc(METH[kit.method])}: nitrate at the ${pt === "in" ? "inlet" : "outlet"}</p>
              ${kit.blocks ? `<div class="f"><label>Closest color block</label><select name="${pt}_val"><option value=""></option>${kit.blocks.map(b => `<option${String(f.water[pt + "_val"]) === String(b) ? " selected" : ""}>${b}</option>`).join("")}</select></div>`
                           : `<div class="f"><label>Reading</label><input type="number" step="0.1" min="0" name="${pt}_val" value="${esc(f.water[pt + "_val"] ?? "")}"></div>`}
              <div class="f"><label>Unit, exactly as printed on the kit</label><input name="${pt}_unit" value="${esc(f.water[pt + "_unit"] || kit.unit)}"></div>
              <div class="f"><label>Time</label><input type="time" name="${pt}_time" value="${esc(f.water[pt + "_time"] || "")}"></div>
              <label class="check"><input type="checkbox" name="${pt}_photo"${f.water[pt + "_photo"] ? " checked" : ""}> Photo ${kit.blocks ? "of the strip next to its color scale" : "of the reading"} (required)</label></div>`).join("")}</div>
            <p class="l-src">Method: ${esc(kit.method)}. Do not convert units in the field. NO3 = NO3-N × 4.43. A field check shows that nitrate removal is happening; it is not a measurement of removal.</p>
            <div class="f"><label>Laboratory pair this year (once a year; sample by a qualified professional, elap-certified laboratory)</label><select name="lab">${["", "sent", "not done this year"].map(o => `<option${f.water.lab === o ? " selected" : ""}>${o}</option>`).join("")}</select></div>` : `<p class="l-src">Flow and clarity only. A sediment basin removes some nitrate, but its main job is to trap sediment.</p>`}</fieldset>` : ""}
        <fieldset><legend>Tasks of this visit (mark what was done)</legend>${v.tasks_planned.map(t => `<label class="check"><input type="checkbox" name="task" value="${esc(t)}"${v.tasks_done.includes(t) ? " checked" : ""}> ${t[0] === "+" ? `<span class="l-chip y">Extra</span> ${esc(t.slice(1))}` : taskLink(t)}</label>`).join("") || '<p class="l-src">No tasks planned.</p>'}</fieldset>
        ${mowTask ? `<fieldset><legend>Mowing record</legend><p class="l-src">Designated mowing areas: ${esc((s.params || {}).designated_mowing_areas || "not set in Site Conditions")}</p>
          <div class="f"><label>Areas mowed</label><input name="mow_areas" value="${esc((v.mowing?.areas || []).join("; "))}" placeholder="Berms, access paths, other"></div>
          <p>At the target height?</p>${yn("mow_target", v.mowing?.at_target_height)}<label class="check"><input type="checkbox" name="mow_photo"${v.mowing?.photo ? " checked" : ""}> Photo taken (the area looks different from the last visit)</label></fieldset>` : ""}
        <fieldset><legend>Before you leave</legend>
          ${ON_SITE.includes(v.type) ? `<label class="check"><input type="checkbox" name="pp"${v.all_photo_points_taken ? " checked" : ""}> Overview photos taken from all photo spots${pp ? ` (${pp.count}: ${esc(pp.where)})` : ""} <span class="l-chip r">Required</span></label>` : ""}
          <div class="grid3"><div class="f"><label>Crew size</label><input type="number" min="1" name="crew" value="${v.crew_size ?? ""}"></div><div class="f"><label>Hours on site</label><input type="number" min="0" step="0.25" name="hours" value="${v.hours_on_site ?? ""}"></div></div>
          <div class="f"><label>What was done; observations</label><textarea name="notes">${esc(v.notes || "")}</textarea></div></fieldset>
        <div id="vMissing"></div>
        ${phone ? `<div class="row"><button class="btn" type="button" id="vClose">Finish and send back</button><span class="l-src">Saved on this phone as you go.</span></div>`
                : `<div class="row"><button class="btn" type="button" id="vClose">Close the visit</button><button class="btn ghost" type="button" id="vSend">Send to phone</button><label class="btn ghost" for="vImp">Import results from the phone</label><input type="file" id="vImp" accept=".json,application/json" hidden><button class="btn ghost" type="button" id="vDel">Delete this draft</button></div><p class="l-src">Saved as you go (draft).</p><div id="vImpMsg"></div>`}
      </form></div>`;
    const root = o.box(), form = q("#vf", root), Q = sel => q(sel, root);
    const save = () => { readForm(v, form); o.save(); };
    form.addEventListener("change", e => { if (e.target.id === "vImp") return; save(); if (e.target.name === "type" || e.target.name === "kit") o.again(); });
    form.addEventListener("input", e => { if (e.target.matches("input[type=text],input:not([type]),textarea,input[type=number]")) save(); });
    qa("[data-ans]", form).forEach(b => b.onclick = () => { const it = b.closest("[data-item]").dataset.item; f.items[it] = {...(f.items[it] || {}), a: b.dataset.ans}; save(); o.again(); });
    qa("[data-yn]", form).forEach(b => b.onclick = () => { const k = b.dataset.yn, val = b.dataset.v === "yes"; setYn(v, k, val); o.save(); o.again(); });
    const miss = () => { const m = missing(s, v); if (!m.length) return false; Q("#vMissing").innerHTML = `<div class="l-warn"><b>Before ${phone ? "sending" : "closing"}, complete:</b><ul>${m.map(x => `<li>${esc(x)}</li>`).join("")}</ul></div>`; Q("#vMissing").scrollIntoView({block: "center"}); return true; };
    if (phone) { Q("#vClose").onclick = () => { save(); if (!miss()) o.finish(); }; return; }
    Q("#vDel").onclick = () => { if (confirm("Delete this draft visit?")) { St.remove("visits", id); location.hash = `#tool/plan/${s.id}/${v.date.slice(0, 4)}`; } };
    Q("#vClose").onclick = () => { save(); if (miss()) return; closeVisit(s, v); visit(id); };
    Q("#vSend").onclick = () => sendDlg(s, v);
    Q("#vImp").onchange = e => importResults(s, v, e.target.files[0]);
  }
  const yn = (k, val) => `<span class="t-seg" role="group">${[["yes", "Yes"], ["no", "No"]].map(([x, n]) => `<button type="button" data-yn="${k}" data-v="${x}" aria-pressed="${val === (x === "yes")}">${n}</button>`).join("")}</span>`;
  function setYn(v, k, val) {
    const f = v.form;
    if (k === "water_at_inlet") f.water_at_inlet = val;
    else if (k === "mow_target") v.mowing = {...(v.mowing || {areas: [], photo: null}), at_target_height: val};
    else f.water[k] = val;
  }
  function readForm(v, form) {
    const val = n => form.elements[n] ? form.elements[n].value : undefined, chk = n => form.elements[n] ? form.elements[n].checked : undefined;
    v.date = val("date") || v.date; v.type = val("type") || v.type;
    v.inspector = val("inspector") || null; v.weather = val("weather") || null;
    v.last_rain = val("rain_date") ? {date: val("rain_date"), amount_in: parseFloat(val("rain_in")) || 0} : null;
    v.tasks_done = qa("input[name=task]", form).filter(c => c.checked).map(c => c.value);
    if (form.elements.mow_areas) v.mowing = {...(v.mowing || {}), areas: val("mow_areas").split(";").map(x => x.trim()).filter(Boolean), photo: chk("mow_photo") ? `PH-${v.id}-mow` : null, at_target_height: v.mowing?.at_target_height ?? null};
    qa("[data-item]", form).forEach(box => { const it = box.dataset.item, a = v.form.items[it]; if (!a) return; qa("[data-k]", box).forEach(i => { a[i.dataset.k] = i.type === "checkbox" ? i.checked : i.value; }); });
    const w = v.form.water;
    ["kit", "in_val", "out_val", "in_unit", "out_unit", "in_time", "out_time", "lab"].forEach(n => { if (form.elements[n]) w[n] = val(n); });
    ["jar_photo", "in_photo", "out_photo"].forEach(n => { if (form.elements[n]) w[n] = chk(n); });
    if (form.elements.pp) v.all_photo_points_taken = chk("pp");
    v.crew_size = parseInt(val("crew"), 10) || null; v.hours_on_site = parseFloat(val("hours")) || null;
    v.hours_crew_total = v.crew_size && v.hours_on_site ? Math.round(v.crew_size * v.hours_on_site * 100) / 100 : null;
    v.notes = val("notes") || "";
  }
  function missing(s, v) {
    const m = [], w = v.form.water, nitrate = nitrateSys(s.type);
    if (ON_SITE.includes(v.type) && !v.all_photo_points_taken) m.push("Overview photos from all photo spots");
    if (v.type === "Spring") {
      if (w.jar === undefined || w.jar === null) m.push("Jar comparison answer (yes / no)");
      if (!w.jar_photo) m.push("Photo of the two jars");
      if (nitrate) ["in", "out"].forEach(pt => { const n = pt === "in" ? "inlet" : "outlet";
        if (w[pt + "_val"] === undefined || w[pt + "_val"] === "") m.push(`Nitrate reading at the ${n}`);
        if (!w[pt + "_unit"]) m.push(`Unit at the ${n}, as printed on the kit`);
        if (!w[pt + "_photo"]) m.push(`Photo of the ${n} reading`); });
    }
    return m;
  }
  function closeVisit(s, v) {
    const f = v.form, at = new Date().toISOString().slice(0, 19), role = (St.session() || {}).role || "crew";
    const mid = () => St.nextId("measurements", `M-${v.id.slice(2)}-`), oid = () => St.nextId("observations", `O-${v.id.slice(2)}-`);
    const meas = (ind, par, value, extra = {}) => St.add("measurements", {id: mid(), visit: v.id, indicator: ind, parameter: par, point: null, value_as_entered: String(value), unit_as_entered: null, method: "visual",
      instrument_or_kit: null, flow_present: null, sample_time: null, photo: null, recorded_by_role: role, recorded_at: at, ...extra});
    if (f.water_at_inlet !== null && f.water_at_inlet !== undefined) meas("IND-01", "water_at_inlet_no_shortcuts", f.water_at_inlet ? "yes" : "no");
    Object.entries(f.items).forEach(([item, a]) => {
      if (!a.a) return;
      const o = {id: oid(), visit: v.id, item, answer: a.a, location_in_system: a.loc || null, note: a.note || null, photo: a.a === "abnormal" && a.photo ? `PH-${v.id}-${item}` : null,
                 fixed_now: a.a === "abnormal" ? !!a.fixed : null, burrows: a.count ? {count_range: a.count, in_use: a.use || "not sure", trend: a.trend || "first time"} : null};
      St.add("observations", o);
      if (a.a === "abnormal" && !a.fixed) {
        const it = L.checklist.find(x => x.id === item) || {go: [], q: item};
        St.add("corrective_entries", {id: St.nextId("corrective_entries", "C-NEW-"), site: s.id, visit: v.id, observation: o.id, task: it.go.find(g => /^COR_/.test(g)) || it.go[0] || null, date: v.date,
          finding: `${a.note || it.q} (${item})`, location: a.loc || null, likely_cause: null, action_taken: null, urgency: null, materials_used: null, hours: null, status: "open", resolved_date: null, photos: o.photo ? [o.photo] : []});
      }
    });
    if (v.type === "Spring") {
      const w = f.water, flow = pt => w["flow_" + pt] === undefined ? null : w["flow_" + pt];
      meas("IND-03", "jar_outlet_clearer", w.jar ? "yes" : "no", {photo: `PH-${v.id}-jar`, flow_present: flow("in") && flow("out")});
      if (nitrateSys(s.type)) {
        const kit = KITS[w.kit || "strip-n"];
        ["in", "out"].forEach(pt => meas("IND-04", "nitrate", w[pt + "_val"], {point: pt === "in" ? "inlet" : "outlet", unit_as_entered: w[pt + "_unit"], method: kit.method,
          instrument_or_kit: {name: kit.name, range: kit.range, ...(kit.blocks ? {blocks: kit.blocks} : {})}, flow_present: flow(pt === "in" ? "in" : "out"), sample_time: w[pt + "_time"] || null, photo: `PH-${v.id}-${pt}`}));
        if (w.lab) { const y = +v.date.slice(0, 4), ex = St.data.laboratory_samples.find(l => l.site === s.id && l.year === y);
          if (ex) Object.assign(ex, {status: w.lab, visit: v.id}); else St.add("laboratory_samples", {site: s.id, year: y, status: w.lab, visit: v.id, laboratory: null, report_date: null}); }
      }
    }
    const pp = (s.params || {}).photo_points;
    v.photos = v.all_photo_points_taken && pp ? Array.from({length: pp.count}, (_, k) => ({id: `PH-${v.id}-pp${k + 1}`, photo_point: k + 1, caption: `Overview from photo spot ${k + 1}`})) : [];
    delete v.form; delete v.tasks_planned; v.status = "closed"; v.sign_off = {initials: "DEMO", date: K().today()};
    const i = St.data.visits.findIndex(x => x.id === v.id); St.data.visits[i] = v; St.persist();
  }

  /* ---------- closed visit: the whole F04, read-only; corrections with a reason ---------- */
  function closedView(s, v) {
    const obs = St.data.observations.filter(o => o.visit === v.id), ms = St.data.measurements.filter(m => m.visit === v.id), cor = St.data.corrective_entries.filter(c => c.visit === v.id);
    const lab = v.type === "Spring" && nitrateSys(s.type) ? St.data.laboratory_samples.find(l => l.site === s.id && l.year === +v.date.slice(0, 4)) : null;
    const ANS = {ok: "OK", abnormal: "Abnormal", na: "N/A"}, items = itemsFor(s, v);
    const fix = k => `<button class="btn ghost sm no-print" type="button" data-fix="${k}">Correct</button>`;
    let sec = "";
    const rows = items.map(i => {
      const o = obs.find(x => x.item === i.id), ab = o && o.answer === "abnormal";
      const head = i.sec !== sec ? `<tr class="f04-sec"><th colspan="10" scope="colgroup">${esc(sec = i.sec)}</th></tr>` : "";
      return head + `<tr class="${ab ? "f04-ab" : o ? "" : "f04-na"}"><td>${i.n}</td><td><b>${esc(i.q)}</b><br><span class="l-src">${esc(i.look)} · ${i.id}</span></td>
        ${COLS.map(c => `<td class="f04-vc">${i.vis.includes(c) ? `<span aria-label="applies at the ${c.toLowerCase()} visit">●</span>` : `<span class="muted" aria-label="does not apply">·</span>`}</td>`).join("")}
        <td>${o ? esc(ANS[o.answer] || o.answer) : '<span class="muted">Not answered</span>'}${o && o.burrows ? `<br><span class="l-src">${esc(o.burrows.count_range)}, ${esc(o.burrows.in_use)}, ${esc(o.burrows.trend)}</span>` : ""}</td>
        <td>${ab ? esc(i.ab) : ""}</td><td>${i.go.map(taskLink).join("<br>")}</td><td>${o && o.photo ? "Yes" : ""}</td><td>${esc([o && o.location_in_system, o && o.note].filter(Boolean).join(" · "))}${o && o.fixed_now ? " <span class='l-chip g'>Fixed now</span>" : ""}</td></tr>`; }).join("");
    const answered = items.filter(i => obs.some(o => o.item === i.id)).length;
    K().view().innerHTML = `
      <p class="no-print"><a href="#tool/plan/${s.id}/${v.date.slice(0, 4)}">← Annual plan</a> · <a href="#tool/sheets">← Visit Sheets</a></p>
      <div class="t-card f04"><div class="t-band" style="background:${K().COLOR[s.type]}"><span>Visit Sheet (F04) · ${esc(s.type)}_F04</span><span class="l-sp"></span><span class="l-chip g">Closed ${esc(v.sign_off?.date || "")}</span></div>
      <div class="t-head stack"><h2 class="l-title" style="margin:0">${esc(s.name)}</h2>
        <p class="t-intro">Closed. It is now in the <a href="#tool/log/${s.id}">Site History →</a></p>
        ${f04Top(s)}
        <section class="f04-b"><h3>Visit</h3><table class="t-kv">
          <tr><th>Site / VTS ID</th><td>${esc(s.name)} <span class="l-src">${esc(s.id)}</span></td></tr><tr><th>Date</th><td>${esc(v.date)}</td></tr>
          <tr><th>Inspector</th><td>${show(v.inspector)}</td></tr><tr><th>Visit type</th><td>${esc(VT(v.type))}</td></tr>
          <tr><th>Last rain (date / amount)</th><td>${v.last_rain ? `${esc(v.last_rain.date)} / ${esc(v.last_rain.amount_in)} in` : NR}</td></tr><tr><th>Weather</th><td>${show(v.weather)}</td></tr></table></section>
        ${siteConditions(s)}
        <section class="f04-b"><h3>Inspection checklist <span class="l-src">${items.length ? `${answered} of ${items.length} items answered` : ""}</span></h3>${items.length ? colsNote(v) : ""}
          ${items.length ? `<div class="scroll"><table class="c-tab f04-tab"><thead><tr><th>#</th><th>Item</th>${COLS.map(c => `<th class="f04-vc">${c}</th>`).join("")}<th>Answer</th><th>If abnormal</th><th>Go to task</th><th>Photo</th><th>Notes</th></tr></thead><tbody>${rows}</tbody></table></div>` : `<p class="l-src">Office review: no checklist.</p>`}</section>
        <section class="f04-b"><h3>Tasks performed, measurements and photos</h3><table class="t-kv">
          <tr><th>Tasks performed</th><td>${(v.tasks_done || []).map(t => t[0] === "+" ? esc(t.slice(1)) : taskLink(t)).join("<br>") || NR}</td></tr>
          ${v.mowing ? `<tr><th>Mowing</th><td>${esc((v.mowing.areas || []).join("; ") || "areas not recorded")}; at target height: ${v.mowing.at_target_height === null || v.mowing.at_target_height === undefined ? "not recorded" : v.mowing.at_target_height ? "yes" : "no"}</td></tr>` : ""}
          <tr><th>Photos</th><td>${v.all_photo_points_taken ? `Overview photos taken (${(v.photos || []).length})` : v.all_photo_points_taken === false ? "Overview photos not taken" : NR}</td></tr></table>
          ${ms.length ? `<div class="scroll"><table><thead><tr><th>Measurement</th><th>Point</th><th>Value as entered</th><th>Method</th><th></th></tr></thead><tbody>${ms.map(m => `<tr><td>${esc(PAR[m.parameter] || m.parameter)} <span class="l-src">${esc(window.VTSReport ? VTSReport.indOf(m) : m.indicator)}</span></td><td>${esc(m.point || "")}</td><td>${esc(m.value_as_entered)} ${esc(m.unit_as_entered || "")}</td><td>${esc(METH[m.method] || m.method)}${m.instrument_or_kit ? "<br><span class='l-src'>" + esc(m.instrument_or_kit.name || m.instrument_or_kit.laboratory || "") + "</span>" : ""}</td><td><button class="btn ghost sm no-print" type="button" data-mfix="${m.id}">Correct</button></td></tr>`).join("")}</tbody></table></div>` : `<p class="l-src">No measurements at this visit.</p>`}
          ${lab ? `<div class="panel"><b>Laboratory pair ${v.date.slice(0, 4)}:</b> ${esc(lab.status)}${lab.status !== "result received" && lab.status !== "not done this year" ? ` <button class="btn sm no-print" type="button" id="vLab">Add the laboratory results</button>` : ""}</div>` : ""}</section>
        <section class="f04-b"><h3>Crew, notes and sign-off</h3><table class="t-kv">
          <tr><th>Crew members</th><td>${show(v.crew_size)} ${fix("crew_size")}</td></tr><tr><th>Hours on site</th><td>${show(v.hours_on_site)} ${fix("hours_on_site")}</td></tr>
          <tr><th>Hours (crew total)</th><td>${show(v.hours_crew_total)}</td></tr><tr><th>Notes</th><td>${show(v.notes)} ${fix("notes")}</td></tr>
          <tr><th>Corrective Maintenance Log (F05) entries</th><td>${cor.length ? cor.map(c => `<a href="#tool/log/${s.id}">${esc(c.finding)}</a> <span class="l-chip ${c.status === "open" ? "y" : "g"}">${esc(c.status)}</span>`).join("<br>") : "None from this visit"}</td></tr>
          <tr><th>Supervisor sign-off</th><td>${v.sign_off ? `${esc(v.sign_off.initials)}, ${esc(v.sign_off.date)}` : NR}</td></tr></table></section>
        <p class="l-src">A closed visit is not overwritten. Each correction asks for a reason and stays in the change history.</p>
        ${histOf([v.id, ...ms.map(m => m.id)])}
      </div></div>`;
    const LBL = {crew_size: "Crew members", hours_on_site: "Hours on site", notes: "Notes"};
    qa("[data-fix]").forEach(b => b.onclick = () => correct(`Correct: ${LBL[b.dataset.fix]}`, v[b.dataset.fix], b.dataset.fix === "notes" ? "text" : "number", (val, reason, cat) => {
      const patch = {[b.dataset.fix]: b.dataset.fix === "notes" ? val : (val === "" ? null : +val)};
      if (b.dataset.fix !== "notes") { const c = b.dataset.fix === "crew_size" ? patch.crew_size : v.crew_size, h = b.dataset.fix === "hours_on_site" ? patch.hours_on_site : v.hours_on_site; patch.hours_crew_total = c && h ? Math.round(c * h * 100) / 100 : null; }
      St.update("visits", v.id, patch, reason, cat); visit(v.id); }));
    qa("[data-mfix]").forEach(b => b.onclick = () => { const m = ms.find(x => x.id === b.dataset.mfix);
      const kind = ["jar_outlet_clearer", "water_at_inlet_no_shortcuts"].includes(m.parameter) ? ["yes", "no"]
                 : m.method === "test strip" && m.instrument_or_kit && m.instrument_or_kit.blocks ? m.instrument_or_kit.blocks.map(String) : "number";
      correct(`Correct the value of ${esc(PAR[m.parameter] || m.parameter)}${m.point ? " (" + m.point + ")" : ""}`, m.value_as_entered, kind, (val, reason, cat) => { St.update("measurements", m.id, {value_as_entered: String(val)}, reason, cat); visit(v.id); }); });
    if (q("#vLab")) q("#vLab").onclick = () => labDlg(s, v, lab);
  }
  function histOf(ids) {
    const h = St.data.revisions.filter(r => ids.includes(r.record_id)).slice().reverse();
    return `<h3>Change history</h3>${h.length ? `<div class="scroll"><table><thead><tr><th>When</th><th>Record</th><th>Change</th><th>Reason</th><th>By</th></tr></thead><tbody>${h.map(r => `<tr><td>${esc(r.when.slice(0, 16).replace("T", " "))}</td><td>${esc(r.record_type)} ${esc(r.record_id)}</td><td>${esc(r.field)}: ${esc(sh(r.old_value))} → ${esc(sh(r.new_value))}</td><td>${esc(r.reason)}${r.category ? ` (${esc(r.category)})` : ""}</td><td>${esc(r.who_role)}</td></tr>`).join("")}</tbody></table></div>` : `<p class="muted">No changes recorded.</p>`}`;
  }
  const sh = x => x === null || x === undefined ? "none" : Array.isArray(x) ? `${x.length} item(s)` : typeof x === "object" ? "changed" : String(x);
  function reasonCat(title, done, cancel) {
    K().openDlg(`<h3>${esc(title)}</h3><form id="rcF" class="stack"><div class="f"><label for="rcR">Reason (required)</label><textarea id="rcR" required></textarea></div>
      <div class="f"><label for="rcC">Kind of change (optional)</label><select id="rcC"><option value="">—</option>${CATS.map(c => `<option>${c}</option>`).join("")}</select></div>
      <div class="row"><button class="btn" type="submit">Save</button><button class="btn ghost" type="button" data-close>Cancel</button></div></form>`);
    qa("#toolDlg [data-close]").forEach(b => b.onclick = () => { q("#toolDlg").close(); if (cancel) cancel(); });
    q("#rcF").onsubmit = e => { e.preventDefault(); const r = q("#rcR").value.trim(); if (!r) return; q("#toolDlg").close(); done(r, q("#rcC").value || null); };
  }
  function correct(title, cur, kind, done) {
    K().openDlg(`<h3>${esc(title)}</h3><form id="cF" class="stack"><p class="l-src">Current value: ${esc(cur ?? "not recorded")}</p>
      <div class="f"><label for="cV">New value</label>${Array.isArray(kind) ? `<select id="cV">${kind.map(o => `<option${String(cur) === o ? " selected" : ""}>${esc(o)}</option>`).join("")}</select>`
        : kind === "text" ? `<input id="cV" value="${esc(cur ?? "")}">` : `<input id="cV" type="number" step="any" min="0" required value="${esc(cur ?? "")}">`}</div>
      <div class="f"><label for="cR">Why are you changing it? (required)</label><textarea id="cR" required></textarea></div>
      <div class="f"><label for="cC">Kind of change (optional)</label><select id="cC"><option value="">—</option>${CATS.map(c => `<option>${c}</option>`).join("")}</select></div>
      <div class="row"><button class="btn" type="submit">Save the correction</button><button class="btn ghost" type="button" data-close>Cancel</button></div></form>`);
    q("#cF").onsubmit = e => { e.preventDefault(); const r = q("#cR").value.trim(); if (!r) return; q("#toolDlg").close(); done(q("#cV").value, r, q("#cC").value || null); };
  }
  function labDlg(s, v, lab) {
    K().openDlg(`<h3>Laboratory results, ${v.date.slice(0, 4)}</h3><form id="lbF" class="stack"><p class="l-src">From the laboratory report. Sample by a qualified professional, ELAP-certified laboratory. The results are shown as measured, not as compliance.</p>
      <div class="grid2"><div class="f"><label>Laboratory</label><input id="lbN" required></div><div class="f"><label>Report date</label><input type="date" id="lbD" required></div>
        <div class="f"><label>Nitrate, inlet</label><input type="number" step="0.01" id="lbI" required></div><div class="f"><label>Nitrate, outlet</label><input type="number" step="0.01" id="lbO" required></div>
        <div class="f"><label>Unit, as on the report</label><input id="lbU" value="mg/L NO3-N" required></div></div>
      <div class="grid2"><div class="f"><label>Turbidity, inlet (NTU, if measured)</label><input type="number" step="0.1" id="lbTI"></div><div class="f"><label>Turbidity, outlet (NTU, if measured)</label><input type="number" step="0.1" id="lbTO"></div></div>
      <div class="row"><button class="btn" type="submit">Save the results</button><button class="btn ghost" type="button" data-close>Cancel</button></div></form>`);
    q("#lbF").onsubmit = e => {
      e.preventDefault();
      const kit = {name: q("#lbN").value, laboratory: q("#lbN").value, report_date: q("#lbD").value}, at = q("#lbD").value + "T09:00:00";
      const add = (par, pt, val, unit) => St.add("measurements", {id: St.nextId("measurements", `M-${v.id.slice(2)}-L`), visit: v.id, indicator: par === "turbidity" ? "IND-03" : "IND-04", parameter: par, point: pt, value_as_entered: String(val), unit_as_entered: unit,
        method: "laboratory", instrument_or_kit: kit, flow_present: null, sample_time: null, photo: null, recorded_by_role: "laboratory", recorded_at: at});
      add("nitrate", "inlet", q("#lbI").value, q("#lbU").value); add("nitrate", "outlet", q("#lbO").value, q("#lbU").value);
      if (q("#lbTI").value) add("turbidity", "inlet", q("#lbTI").value, "NTU"); if (q("#lbTO").value) add("turbidity", "outlet", q("#lbTO").value, "NTU");
      Object.assign(lab, {status: "result received", laboratory: kit.laboratory, report_date: kit.report_date}); St.persist();
      q("#toolDlg").close(); visit(v.id);
    };
  }
  /* ================= Next visits: calendar and table ================= */
  function openPlanned() {
    const t = K().today(), y = +t.slice(0, 4), out = [];
    St.sites().filter(s => s.status !== "decommissioned").forEach(s => St.data.annual_plans.filter(p => p.site === s.id).forEach(p => p.planned_visits.forEach(pv => {
      const rec = St.visitsOf(s.id).find(v => v.planned_id === pv.id || (v.date === pv.date && v.type === pv.type) || v.date === pv.date);
      if (rec && rec.status === "closed") return;
      const status = rec ? "In progress" : pv.date < t ? "Overdue" : "Planned";
      if (status === "Overdue" && pv.date.slice(0, 4) !== String(y)) return;
      out.push({s, p, pv, rec, status});
    })));
    return out.sort((a, b) => a.pv.date.localeCompare(b.pv.date));
  }
  function upcoming() {
    const horizon = new Date(Date.now() + 120 * 864e5).toISOString().slice(0, 10);
    return openPlanned().filter(x => x.status !== "Planned" || x.pv.date <= horizon);
  }
  const cal = {y: null, m: null, day: null, site: ""};
  const pad = n => String(n).padStart(2, "0");
  function next(filter) {
    if (filter !== undefined) cal.site = filter || "";
    const t = K().today();
    if (cal.y === null) { cal.y = +t.slice(0, 4); cal.m = +t.slice(5, 7) - 1; }
    const all = openPlanned().filter(x => !cal.site || x.s.id === cal.site);
    const list = cal.day ? all.filter(x => x.pv.date === cal.day) : upcoming().filter(x => !cal.site || x.s.id === cal.site);
    const sites = St.sites().filter(s => s.status !== "decommissioned");
    const perDay = {}; all.forEach(x => { perDay[x.pv.date] = (perDay[x.pv.date] || 0) + 1; });
    const first = new Date(cal.y, cal.m, 1), days = new Date(cal.y, cal.m + 1, 0).getDate(), lead = (first.getDay() + 6) % 7;   /* weeks start on Monday */
    const focusDay = cal.day && cal.day.slice(0, 7) === `${cal.y}-${pad(cal.m + 1)}` ? cal.day : t.slice(0, 7) === `${cal.y}-${pad(cal.m + 1)}` ? t : `${cal.y}-${pad(cal.m + 1)}-01`;
    let cells = Array(lead).fill(`<td role="gridcell"></td>`);
    for (let d = 1; d <= days; d++) {
      const iso = `${cal.y}-${pad(cal.m + 1)}-${pad(d)}`, n = perDay[iso] || 0, late = all.some(x => x.pv.date === iso && x.status === "Overdue");
      cells.push(`<td role="gridcell"><button type="button" class="c-day${n ? " has" : ""}${late ? " late" : ""}${iso === t ? " today" : ""}" data-day="${iso}" aria-pressed="${iso === cal.day}" tabindex="${iso === focusDay ? 0 : -1}"
        aria-label="${new Date(iso + "T12:00:00").toLocaleDateString("en-US", {weekday: "long", month: "long", day: "numeric"})}${n ? `, ${n} visit${n > 1 ? "s" : ""}` : ", no visits"}${iso === t ? ", today" : ""}">${d}${n ? `<span class="c-n" aria-hidden="true">${n}</span>` : ""}</button></td>`);
    }
    while (cells.length % 7) cells.push(`<td role="gridcell"></td>`);
    const weeks = []; for (let i = 0; i < cells.length; i += 7) weeks.push(`<tr role="row">${cells.slice(i, i + 7).join("")}</tr>`);
    const monthName = first.toLocaleDateString("en-US", {month: "long", year: "numeric"});
    K().view().innerHTML = `<div class="l-row"><h2 style="margin:0">Next visits</h2><span class="l-sp"></span>
        <label class="l-lab">VTS <select id="nSite"><option value="">All</option>${sites.map(s => `<option value="${s.id}"${s.id === cal.site ? " selected" : ""}>${esc(s.name)}</option>`).join("")}</select></label></div>
      <p class="t-intro">Your upcoming visits. Changes here update the Annual plan.</p><p class="l-src">Pick a day in the calendar to see only that day.</p>
      <div class="c-wrap">
        <div class="c-cal panel"><div class="l-row c-head"><button class="btn ghost sm" type="button" id="cPrev" aria-label="Previous month">‹</button><b id="cTitle" aria-live="polite">${esc(monthName)}</b><button class="btn ghost sm" type="button" id="cNext" aria-label="Next month">›</button></div>
          <table role="grid" class="c-grid" aria-labelledby="cTitle"><thead><tr role="row">${["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map(d => `<th role="columnheader" scope="col">${d}</th>`).join("")}</tr></thead><tbody>${weeks.join("")}</tbody></table>
          <p class="l-src">A number marks the visits that day; a red edge, an overdue one. Arrow keys move between days.</p></div>
        <div class="stack">
          <p class="muted">${cal.day ? `Visits on ${esc(new Date(cal.day + "T12:00:00").toLocaleDateString("en-US", {weekday: "long", month: "long", day: "numeric", year: "numeric"}))}. <button class="rg-jump" type="button" id="cAll">Show the next four months</button>` : "Planned visits for the next four months, and any planned visit not recorded yet."}</p>
          <div class="scroll"><table class="c-tab"><thead><tr><th>Date</th><th>VTS</th><th>Visit</th><th>Tasks</th><th>Who</th><th>Status</th><th><span class="vh">Actions</span></th></tr></thead><tbody>
            ${list.map(x => { const tasks = [...chosen(x.s.type, x.pv), ...x.pv.extra_tasks.map(e => e.task || "+" + e.text)];
              return `<tr><td>${esc(shortDate(x.pv.date))}<br><span class="l-src">${esc(x.pv.date.slice(0, 4))}</span></td><td><span class="sdot" style="background:${K().COLOR[x.s.type]}"></span><a href="#tool/vts/${x.s.id}">${esc(x.s.name)}</a></td>
                <td>${esc(VT(x.pv.type))}${x.p.status === "draft" ? '<br><span class="l-src">plan still a draft</span>' : ""}</td>
                <td><details><summary>${tasks.length} task${tasks.length === 1 ? "" : "s"}</summary><ul class="t-tasks">${tasks.map(k => `<li>${k[0] === "+" ? esc(k.slice(1)) : taskLink(k)}</li>`).join("")}</ul></details></td>
                <td><span class="l-src">Not assigned</span></td>
                <td><span class="o-key ${x.status === "Overdue" ? "o-late" : x.status === "In progress" ? "o-prog" : "o-plan"}">${x.status === "Overdue" ? '<span aria-hidden="true">!</span> ' : ""}${x.status}</span></td>
                <td><div class="row" style="gap:.4rem"><button class="btn sm" type="button" data-open="${x.pv.id}">${x.rec ? "Continue the Visit Sheet" : "Open the Visit Sheet"}</button><button class="btn ghost sm" type="button" data-send="${x.pv.id}">Send to phone</button></div>
                  <div class="row nv-edit" style="gap:.4rem"><span data-resch-box="${x.pv.id}"><button class="btn ghost sm" type="button" data-resch="${x.pv.id}">Reschedule</button></span><a href="#tool/plan/${x.s.id}/${x.p.year}/${x.pv.id}">Edit tasks in the Annual plan →</a></div></td></tr>`; }).join("")
              || `<tr><td colspan="7">${cal.day ? "No open visits that day." : "No visits in the next four months."} <a href="#tool/plan">See the annual plan</a>.</td></tr>`}
          </tbody></table></div>
          <p class="l-src">"Who" stays empty until visits can be assigned to a person or crew.</p></div></div>`;
    q("#nSite").onchange = e => { cal.day = null; next(e.target.value); };
    /* Reschedule in place: a date picker in the row; the same Annual plan changes (an approved plan asks for a reason) */
    qa("[data-resch]").forEach(b => b.onclick = () => {
      const x = all.find(y => y.pv.id === b.dataset.resch); if (!x) return;
      const box = q(`[data-resch-box="${x.pv.id}"]`);
      box.innerHTML = `<label class="vh" for="rs-${x.pv.id}">New date</label><input type="date" id="rs-${x.pv.id}" value="${x.pv.date}" min="${x.p.year}-01-01" max="${x.p.year}-12-31"> <button class="btn sm" type="button" data-rok>Save</button> <button class="btn ghost sm" type="button" data-rx>Cancel</button>`;
      const inp = q("input", box); inp.focus();
      q("[data-rx]", box).onclick = () => next();
      q("[data-rok]", box).onclick = () => { const d = inp.value; if (!d || d === x.pv.date) return next();
        after = () => next();
        changePlan(x.s, x.p, clone(x.p.planned_visits).map(v => v.id === x.pv.id ? {...v, date: d} : v), `${VT(x.pv.type)} visit moved from ${x.pv.date} to ${d}`, false); };
    });
    q("#cPrev").onclick = () => { moveMonth(-1); next(); q("#cPrev").focus(); };
    q("#cNext").onclick = () => { moveMonth(1); next(); q("#cNext").focus(); };
    if (q("#cAll")) q("#cAll").onclick = () => { cal.day = null; next(); };
    qa(".c-day").forEach(b => {
      b.onclick = () => { cal.day = cal.day === b.dataset.day ? null : b.dataset.day; next(); const f = q(`.c-day[data-day="${b.dataset.day}"]`); if (f) f.focus(); };
      b.onkeydown = e => {
        const step = {ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7, Home: null, End: null}[e.key];
        if (step === undefined) return;
        e.preventDefault();
        const d = new Date(b.dataset.day + "T12:00:00");
        if (e.key === "Home") d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); else if (e.key === "End") d.setDate(d.getDate() + 6 - ((d.getDay() + 6) % 7)); else d.setDate(d.getDate() + step);
        const iso = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
        if (d.getMonth() !== cal.m || d.getFullYear() !== cal.y) { cal.y = d.getFullYear(); cal.m = d.getMonth(); next(); }
        qa(".c-day").forEach(x => x.tabIndex = -1); const f = q(`.c-day[data-day="${iso}"]`); if (f) { f.tabIndex = 0; f.focus(); }
      };
    });
    const find = b => list.find(x => x.pv.id === b.dataset.open || x.pv.id === b.dataset.send);
    qa("[data-open]").forEach(b => b.onclick = () => { const x = find(b); const v = x.rec || startVisit(x.s, x.pv); location.hash = "#tool/visit/" + v.id; });
    qa("[data-send]").forEach(b => b.onclick = () => { const x = find(b); sendDlg(x.s, {date: x.pv.date, type: x.pv.type, planned_id: x.pv.id, tasks_planned: [...chosen(x.s.type, x.pv), ...x.pv.extra_tasks.map(e => e.task || "+" + e.text)]}); });
  }
  function moveMonth(dir) { cal.m += dir; if (cal.m < 0) { cal.m = 11; cal.y--; } if (cal.m > 11) { cal.m = 0; cal.y++; } }

  /* ================= Visit Sheets: every visit record, open ones first ================= */
  let sheetSite = "";
  function sheets(filter) {
    if (filter !== undefined) sheetSite = filter || "";
    const all = St.data.visits.filter(v => !sheetSite || v.site === sheetSite).slice()
      .sort((a, b) => (a.status === "closed") - (b.status === "closed") || b.date.localeCompare(a.date));
    const open = all.filter(v => v.status !== "closed").length;
    K().view().innerHTML = `<div class="l-row"><h2 style="margin:0">Visit Sheets (F04)</h2><span class="l-sp"></span>
        <label class="l-lab">VTS <select id="vsSite"><option value="">All</option>${St.sites().map(s => `<option value="${s.id}"${s.id === sheetSite ? " selected" : ""}>${esc(s.name)}</option>`).join("")}</select></label></div>
      <p class="t-intro">A Visit Sheet is the form for one visit. Once closed, it becomes a line in the Site History.</p><p class="l-src">Open ones first. A visit counts in the reports only once it is closed.</p>
      <p class="l-src">${open} open, ${all.length - open} closed. Start a new Visit Sheet from Next visits or from a visit in the Annual plan.</p>
      <div class="scroll"><table><thead><tr><th>Date</th><th>VTS</th><th>Visit</th><th>Tasks done</th><th>Status</th><th><span class="vh">Open</span></th></tr></thead><tbody>
        ${all.map(v => { const s = St.site(v.site) || {name: v.site, type: "SB"}, closed = v.status === "closed";
          return `<tr><td>${esc(v.date)}</td><td><span class="sdot" style="background:${K().COLOR[s.type]}"></span>${esc(s.name)}</td><td>${esc(VT(v.type))}</td>
            <td>${(v.tasks_done || []).length} of ${(v.tasks_planned || []).length || "—"}</td>
            <td>${closed ? `<span class="o-key o-done"><span aria-hidden="true">✓</span> Closed</span>` : `<span class="o-key o-prog">Open</span>`}</td>
            <td><a href="#tool/visit/${v.id}">${closed ? "See the Visit Sheet" : "Continue the Visit Sheet"} →</a></td></tr>`; }).join("") || `<tr><td colspan="6">No Visit Sheets yet.</td></tr>`}
      </tbody></table></div>`;
    q("#vsSite").onchange = e => sheets(e.target.value);
  }

  /* ================= Send to phone (no server: the visit travels inside the link) ================= */
  const b64e = s => btoa(unescape(encodeURIComponent(s))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  const b64d = s => decodeURIComponent(escape(atob(s.replace(/-/g, "+").replace(/_/g, "/"))));
  function payload(s, v) {
    return {v: 1, org: St.data.organization.name, s: {id: s.id, name: s.name, type: s.type, params: s.params || {}}, d: v.date, vt: v.type, pid: v.planned_id || null, tasks: v.tasks_planned || []};
  }
  function linkFor(s, v) { return location.href.split("#")[0] + "#phone/" + b64e(JSON.stringify(payload(s, v))); }
  function sendDlg(s, v) {
    const url = linkFor(s, v);
    K().openDlg(`<h3>Send to phone</h3><p>${esc(s.name)} · ${esc(VT(v.type))} visit · ${esc(v.date)}</p>
      <div class="t-qr" id="sQr" aria-label="QR code with the link"></div>
      <div class="f"><label for="sUrl">Link for the operator's phone</label><input id="sUrl" readonly value="${esc(url)}"></div>
      <div class="row"><button class="btn sm" type="button" id="sCopy">Copy link</button>${navigator.share ? `<button class="btn ghost sm" type="button" id="sShare">Share…</button>` : ""}<a class="btn ghost sm" href="${esc(url)}" target="_blank" rel="noopener">Open it here</a></div>
      <p class="l-src">The phone opens the Visit Sheet with the tasks and Site Conditions already filled in. The link carries this visit's checklist (no exact location), so share it only with the crew.
        Answers stay on that phone until the operator taps "Finish and send back" and sends you the results file; then use "Import results from the phone" on this Visit Sheet.</p>`);
    q("#sUrl").onfocus = e => e.target.select();
    q("#sCopy").onclick = async () => { try { await navigator.clipboard.writeText(url); q("#sCopy").textContent = "Copied"; } catch (e) { q("#sUrl").select(); document.execCommand("copy"); q("#sCopy").textContent = "Copied"; } };
    if (q("#sShare")) q("#sShare").onclick = () => navigator.share({title: `Visit Sheet: ${s.name}`, text: `${VT(v.type)} visit on ${v.date}`, url}).catch(() => {});
    qr(q("#sQr"), url);
  }
  function qr(box, url) {
    const draw = () => { try { box.innerHTML = ""; new window.QRCode(box, {text: url, width: 220, height: 220, correctLevel: window.QRCode.CorrectLevel.L}); } catch (e) { box.innerHTML = '<p class="l-src">The link is too long for a QR code. Copy or share it instead.</p>'; } };
    if (window.QRCode) return draw();
    const sc = document.createElement("script"); sc.src = "https://cdnjs.cloudflare.com/ajax/libs/qrcodejs/1.0.0/qrcode.min.js";
    sc.onload = draw; sc.onerror = () => { box.innerHTML = '<p class="l-src">The QR code could not load. Copy or share the link instead.</p>'; }; document.head.appendChild(sc);
  }

  /* ================= Phone page (#phone/<payload>) ================= */
  function phone(code) {
    const box = q("#phoneView");
    let p;
    try { p = JSON.parse(b64d(code || "")); } catch (e) { box.innerHTML = `<div class="panel"><h2>This link is not complete</h2><p>Ask the supervisor to send the visit again.</p></div>`; return; }
    const key = "vts_phone_" + (p.pid || p.s.id + "_" + p.d);
    let v; try { v = JSON.parse(localStorage.getItem(key) || "null"); } catch (e) { v = null; }
    v = v || {id: "PHONE-" + (p.pid || p.d), site: p.s.id, date: p.d, type: p.vt, status: "draft", planned_id: p.pid, tasks_planned: p.tasks, tasks_done: [], mowing: null, photos: [], all_photo_points_taken: null,
              crew_size: null, hours_on_site: null, hours_crew_total: null, last_rain: null, notes: "", form: {items: {}, water: {kit: "strip-n"}, water_at_inlet: null}};
    const store = () => { try { localStorage.setItem(key, JSON.stringify(v)); } catch (e) {} };
    const s = p.s, conds = (L.siteParams && L.siteParams[s.type] || []).map(f => [f.field, K().paramValue(s.params, f.field)]).filter(([, x]) => x && x !== "see Design");
    const again = () => { renderForm(s, v, {mode: "phone", box: () => q("#phoneView #phoneForm"), save: store, again, finish}); };
    function finish() {
      const out = {kind: "vts-visit-results", version: 1, exported_at: new Date().toISOString().slice(0, 19), ref: {site: s.id, site_name: s.name, planned_id: p.pid, date: v.date, type: v.type},
                   visit: {date: v.date, type: v.type, last_rain: v.last_rain, tasks_done: v.tasks_done, mowing: v.mowing, all_photo_points_taken: v.all_photo_points_taken, crew_size: v.crew_size, hours_on_site: v.hours_on_site, notes: v.notes, form: v.form}};
      const name = `visit_${s.id}_${v.date}.json`, blob = new Blob([JSON.stringify(out, null, 1)], {type: "application/json"}), file = new File([blob], name, {type: "application/json"});
      q("#phoneView #phoneForm").insertAdjacentHTML("afterbegin", `<div class="panel stack t-done"><h3>Ready to send back</h3><p>Send this results file to your supervisor. They import it into the Visit Sheet and close the visit.</p>
        <div class="row">${navigator.canShare && navigator.canShare({files: [file]}) ? `<button class="btn" type="button" id="phShare">Share the results</button>` : ""}<a class="btn ghost" id="phDl" download="${name}">Download the results file</a></div>
        <p class="l-src">Your answers stay on this phone, so you can send them again.</p></div>`);
      q("#phoneView #phDl").href = URL.createObjectURL(blob);
      if (q("#phoneView #phShare")) q("#phoneView #phShare").onclick = () => navigator.share({files: [file], title: `Visit results: ${s.name}`}).catch(() => {});
      window.scrollTo(0, 0);
    }
    box.innerHTML = `<div class="stack"><p class="l-src">${esc(p.org || "")} · Visit Sheet for the field</p>
      ${conds.length ? `<details class="panel"><summary><b>Site Conditions</b> (from the supervisor)</summary><table class="t-kv">${conds.map(([k, x]) => `<tr><th>${esc(k)}</th><td>${esc(x)}</td></tr>`).join("")}</table></details>` : ""}
      <div id="phoneForm"></div></div>`;
    again();
  }
  async function importResults(s, v, file) {
    const msg = q("#toolView #vImpMsg");
    try {
      const r = JSON.parse(await file.text());
      if (r.kind !== "vts-visit-results") throw new Error("This is not a results file from the Visit Sheet.");
      if (r.ref.site !== s.id) throw new Error(`These results are for ${r.ref.site_name || r.ref.site}, not for ${s.name}.`);
      const w = r.visit;
      Object.assign(v, {date: w.date, type: w.type, last_rain: w.last_rain, tasks_done: w.tasks_done || [], mowing: w.mowing, all_photo_points_taken: w.all_photo_points_taken, crew_size: w.crew_size, hours_on_site: w.hours_on_site,
                        hours_crew_total: w.crew_size && w.hours_on_site ? Math.round(w.crew_size * w.hours_on_site * 100) / 100 : null, notes: w.notes || "", form: w.form || v.form});
      St.put("visits", v); visit(v.id);
      q("#toolView #vImpMsg").innerHTML = `<p class="l-banner">Imported ${Object.keys((w.form || {}).items || {}).length} checklist answers from the phone (sent ${esc(r.exported_at.replace("T", " "))}). Check them, then close the visit.</p>`;
    } catch (e) { msg.innerHTML = `<p class="l-warn">${esc(e.message || "The file could not be read.")}</p>`; }
  }
  /* ================= Corrective Maintenance Log (F05), interactive ================= */
  const COR_T04_ACTIONS = ["filled an inactive burrow", "reduced cover near the berm", "stopped work (nest or possible protected species)", "passed to the supervisor"];
  const STATUS_CHIP = {open: "y", escalated: "r", resolved: "g"};
  /* ================= Site History: Site History (F06) and Corrective Maintenance Log (F05) in one table ================= */
  const LOGF = {kind: "all", site: "", year: "", status: "", open: null};
  const VSTAT = {done: "Done", extra: "Done", noplan: "Done", missed: "Missed", planned: "Planned"};
  const SYMS = {Done: ["✓", "o-done"], Planned: ["○", "o-plan"], Missed: ["!", "o-late"], Open: ["○", "o-prog"], Escalated: ["!", "o-late"], Resolved: ["✓", "o-done"]};
  const stChip = t => `<span class="o-key ${SYMS[t][1]}"><span aria-hidden="true">${SYMS[t][0]}</span> ${t}</span>`;
  function logRows() {
    const rows = [];
    St.sites().forEach(s => {
      (window.ToolHistory ? window.ToolHistory.events(s) : []).filter(e => VSTAT[e.kind]).forEach(e => { const v = e.v || null;
        rows.push({date: e.date, s, kind: "Preventive", vtype: VT(v ? v.type : e.pvType || ""), crew: v ? v.crew_size : null, hours: v ? v.hours_crew_total : null, tasks: v ? (v.tasks_done || []) : [],
          notes: v ? v.notes : e.text, f05: v ? St.data.corrective_entries.filter(c => c.visit === v.id) : [], initials: v && v.sign_off ? v.sign_off.initials : null,
          what: e.title, result: e.text, status: VSTAT[e.kind], link: e.link, linkText: e.linkText}); });
      St.data.corrective_entries.filter(c => c.site === s.id).forEach(c => {
        const o = c.observation && St.data.observations.find(x => x.id === c.observation);
        rows.push({date: c.date, s, kind: "Corrective", vtype: "Corrective", crew: null, hours: c.hours, tasks: c.task ? [c.task] : [], notes: c.finding + (o && !c.finding.includes(o.item) ? ` (${o.item})` : ""), f05: [c], initials: null,
          what: c.finding, result: c.action_taken || "No action recorded yet", status: c.status[0].toUpperCase() + c.status.slice(1), c});
      });
    });
    return rows.sort((a, b) => b.date.localeCompare(a.date));
  }
  function corrective(siteArg) { LOGF.kind = "Corrective"; LOGF.status = ""; if (siteArg !== undefined) LOGF.site = siteArg || ""; log(); }
  function log(siteArg, fromRoute) {
    if (fromRoute) Object.assign(LOGF, {kind: "all", status: "", open: null, site: siteArg || ""});   /* arriving at #tool/log or #tool/log/<VTS>: both kinds */
    else if (siteArg !== undefined) LOGF.site = siteArg || "";
    const all = logRows(), base = all.filter(r => (LOGF.kind === "all" || r.kind === LOGF.kind) && (!LOGF.site || r.s.id === LOGF.site) && (!LOGF.year || r.date.slice(0, 4) === LOGF.year));
    const list = base.filter(r => !LOGF.status || r.status === LOGF.status);
    const years = [...new Set(all.map(r => r.date.slice(0, 4)))].sort().reverse();
    const sts = Object.keys(SYMS).filter(t => base.some(r => r.status === t));
    const nPrev = list.filter(r => r.kind === "Preventive").length, nCor = list.length - nPrev;
    K().view().innerHTML = `<div class="l-row"><h2 style="margin:0">Site History (F06)</h2><span class="l-sp"></span><button class="btn" type="button" id="cNew">Add a finding</button></div>
      <p class="t-intro">A Visit Sheet is the form for one visit. The Site History is the running record of all visits and repairs, one line each.</p>
      <p class="l-src">Columns of the Site History (F06). A repair is its own line; open it to see the columns of the Corrective Maintenance Log (F05).</p>
      <div class="l-row lg-filters">
        <label class="l-lab">Kind <select id="lgK">${[["all", "All"], ["Preventive", "Preventive visits"], ["Corrective", "Corrective repairs"]].map(([v, t]) => `<option value="${v}"${LOGF.kind === v ? " selected" : ""}>${t}</option>`).join("")}</select></label>
        <label class="l-lab">VTS <select id="lgS"><option value="">All</option>${St.sites().map(s => `<option value="${s.id}"${s.id === LOGF.site ? " selected" : ""}>${esc(s.name)}</option>`).join("")}</select></label>
        <label class="l-lab">Year <select id="lgY"><option value="">All years</option>${years.map(y => `<option${y === LOGF.year ? " selected" : ""}>${y}</option>`).join("")}</select></label>
        <span class="l-sp"></span><button class="btn ghost sm" type="button" id="lgCsv">Download CSV</button></div>
      <div class="l-pills" role="group" aria-label="Status"><button type="button" class="l-pill${!LOGF.status ? " on" : ""}" data-ls="" aria-pressed="${!LOGF.status}">All <small>${base.length}</small></button>${sts.map(t => `<button type="button" class="l-pill${LOGF.status === t ? " on" : ""}" data-ls="${t}" aria-pressed="${LOGF.status === t}">${SYMS[t][0]} ${t} <small>${base.filter(r => r.status === t).length}</small></button>`).join("")}</div>
      <p class="l-src">${list.length} rows: ${nPrev} preventive visit${nPrev === 1 ? "" : "s"}, ${nCor} corrective repair${nCor === 1 ? "" : "s"}. Newest first.</p>
      <div class="scroll"><table class="c-tab lg-tab"><thead><tr><th>Date</th><th>VTS</th><th>Visit type</th><th>Crew members</th><th>Hours (crew total)</th><th>Tasks performed</th><th>Notes</th><th>Corrective maintenance (F05 entry)</th><th>Supervisor initials</th><th>Status</th><th><span class="vh">Links</span></th></tr></thead><tbody>
        ${list.map((r, i) => {
          const mo = `${MONTHS[+r.date.slice(5, 7) - 1]} ${r.date.slice(0, 4)}`, sep = !i || mo !== `${MONTHS[+list[i - 1].date.slice(5, 7) - 1]} ${list[i - 1].date.slice(0, 4)}`;
          const open = r.c && LOGF.open === r.c.id;
          const links = r.c ? `<button class="btn ghost sm" type="button" data-lgo="${r.c.id}" aria-expanded="${open}">${open ? "Hide details" : "Details"}</button>`
            : r.link ? `<a href="${r.link}">${esc(r.linkText)} →</a>` : "";
          const vlink = r.c && r.c.visit ? ` <a href="#tool/visit/${r.c.visit}">Visit Sheet →</a>` : "";
          const dash = '<span class="muted">—</span>', f05 = r.f05.map(c => `${esc(c.id)}: ${esc(c.action_taken || c.status)}`).join("<br>");
          return `${sep ? `<tr class="lg-month"><th colspan="11" scope="colgroup">${mo}</th></tr>` : ""}<tr class="${r.kind === "Corrective" ? "lg-cor" : ""}${open ? " lg-open" : ""}"><td>${esc(r.date)}</td><td><span class="sdot" style="background:${K().COLOR[r.s.type]}"></span><a href="#tool/vts/${r.s.id}/history">${esc(r.s.name)}</a></td>
            <td>${esc(r.vtype)}${r.kind === "Corrective" ? "" : '<br><span class="l-src">Preventive</span>'}</td><td>${r.crew ?? dash}</td><td>${r.hours ?? dash}</td>
            <td>${r.tasks.map(t => t[0] === "+" ? esc(t.slice(1)) : `<span title="${esc((taskBy(t) || {}).name || t)}">${esc(t)}</span>`).join(", ") || dash}</td><td>${esc(r.notes || "") || dash}</td><td>${f05 || dash}</td><td>${esc(r.initials || "") || dash}</td><td>${stChip(r.status)}</td><td>${links}${vlink}</td></tr>
            ${open ? `<tr class="lg-detail"><td colspan="11">${f05Table(r.c)}${corCard(r.c)}</td></tr>` : ""}`; }).join("") || `<tr><td colspan="11">Nothing here with these filters.</td></tr>`}
      </tbody></table></div>`;
    q("#lgK").onchange = e => { LOGF.kind = e.target.value; LOGF.status = ""; log(); };
    q("#lgS").onchange = e => { LOGF.site = e.target.value; log(); };
    q("#lgY").onchange = e => { LOGF.year = e.target.value; log(); };
    qa("[data-ls]").forEach(b => b.onclick = () => { LOGF.status = b.dataset.ls; log(); });
    qa("[data-lgo]").forEach(b => b.onclick = () => { LOGF.open = LOGF.open === b.dataset.lgo ? null : b.dataset.lgo; const y = window.scrollY; log(); window.scrollTo(0, y); });
    q("#cNew").onclick = newFindingDlg;
    const cors = St.data.corrective_entries;
    qa("[data-csched]").forEach(b => b.onclick = () => scheduleDlg(cors.find(c => c.id === b.dataset.csched)));
    qa("[data-cact]").forEach(b => b.onclick = () => actionDlg(cors.find(c => c.id === b.dataset.cact)));
    q("#lgCsv").onclick = () => {
      const cell = x => `"${String(x ?? "").replace(/"/g, '""')}"`;
      const F05 = c => c ? [c.finding, c.location, c.likely_cause, c.action_taken, c.urgency, c.materials_used, c.hours, c.status === "resolved" ? "resolved " + (c.resolved_date || "") : c.status, (c.photos || []).join(" ")] : ["", "", "", "", "", "", "", "", ""];
      const csv = "\ufeff" + [["Date", "VTS", "Visit type", "Crew members", "Hours (crew total)", "Tasks performed", "Notes", "Corrective maintenance (F05 entry)", "Supervisor initials", "Status",
                                "Finding (from the checklist)", "Location", "Likely cause", "Action taken", "Urgency", "Materials used", "Hours", "Resolved / escalated", "Photos (before / after)"],
        ...list.map(r => [r.date, r.s.name, r.vtype, r.crew ?? "", r.hours ?? "", r.tasks.join("; "), r.notes || "", r.f05.map(c => c.id).join("; "), r.initials || "", r.status, ...F05(r.c)])].map(r => r.map(cell).join(",")).join("\r\n");
      const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([csv], {type: "text/csv"})); a.download = `maintenance_log${LOGF.site ? "_" + LOGF.site : ""}${LOGF.year ? "_" + LOGF.year : ""}.csv`; a.click();
    };
  }
  /* the open repair line shows the columns of the Corrective Maintenance Log (F05) */
  function f05Table(c) {
    const NRx = '<span class="muted">Not recorded</span>', val = x => x === null || x === undefined || x === "" ? NRx : esc(x);
    const res = c.status === "resolved" ? `Resolved${c.resolved_date ? " " + c.resolved_date : ""}` : c.status === "escalated" ? "Escalated" : "Open";
    const cols = [["Date", c.date], ["Finding (from the checklist)", c.finding], ["Location", c.location], ["Likely cause", c.likely_cause], ["Action taken", c.action_taken], ["Urgency", c.urgency],
                  ["Materials used", c.materials_used], ["Hours", c.hours], ["Resolved / escalated", res], ["Photos (before / after)", (c.photos || []).join(", ")]];
    return `<div class="scroll"><table class="c-tab f05-tab"><caption class="l-src">Corrective Maintenance Log (F05) · ${esc(c.id)}${c.visit ? ` · <a href="#tool/visit/${c.visit}">Open the Visit Sheet →</a>` : ""}</caption><thead><tr>${cols.map(([h]) => `<th>${h}</th>`).join("")}</tr></thead><tbody><tr>${cols.map(([, x]) => `<td>${val(x)}</td>`).join("")}</tr></tbody></table></div>`;
  }
  function corCard(c) {
    const s = St.site(c.site) || {name: c.site, type: "SB"}, t = c.task && taskBy(c.task), v = c.visit && St.visit(c.visit);
    return `<div class="t-cor ${c.status}"><div class="l-row"><span class="sdot" style="background:${K().COLOR[s.type]}"></span><b>${esc(s.name)}</b><span class="l-sp"></span><span class="l-chip ${STATUS_CHIP[c.status] || ""}">${esc(c.status)}</span></div>
      <p class="t-corf">${esc(c.finding)}</p>
      <p class="l-src">Found ${esc(c.date)}${c.location ? " · " + esc(c.location) : ""}${c.urgency ? " · urgency: " + esc(c.urgency) : ""}${v ? ` · <a href="#tool/visit/${v.id}">from the ${esc(VT(v.type))} visit</a>` : ""}</p>
      ${t ? `<p>Task: <a href="#learn/task/${t.id}">${esc(t.name)}</a> <span class="l-src">${t.id}</span></p>` : ""}
      ${c.scheduled ? `<p><span class="l-chip">Scheduled ${esc(c.scheduled.date)}</span> <a href="#tool/plan/${c.site}/${c.scheduled.date.slice(0, 4)}">see the plan</a></p>` : ""}
      ${c.action_taken ? `<p><b>Action:</b> ${esc(c.action_taken)}${c.resolved_date ? ` <span class="l-src">(${esc(c.resolved_date)})</span>` : ""}</p>` : ""}
      ${c.materials_used || c.hours || c.material_cost ? `<p class="l-src">${[c.materials_used && "Materials: " + esc(c.materials_used), c.hours && c.hours + " h", c.material_cost != null && "materials $" + c.material_cost].filter(Boolean).join(" · ")}</p>` : ""}
      ${(c.photos || []).length ? `<p class="l-src">Photos: ${c.photos.map(esc).join(", ")}</p>` : ""}
      <div class="row">${c.status !== "resolved" ? `<button class="btn ghost sm" type="button" data-csched="${c.id}">${c.scheduled ? "Reschedule" : "Schedule the repair"}</button>` : ""}<button class="btn sm" type="button" data-cact="${c.id}">${c.action_taken ? "Update the action" : "Record the action"}</button></div></div>`;
  }
  function planFor(s, year) { let p = St.planOf(s.id, year); if (!p) { newPlan(s, year); p = St.planOf(s.id, year); } return p; }
  function scheduleDlg(c) {
    const s = St.site(c.site), cors = L.tasks.filter(t => t.sys === "COR" || t.sys === s.type);
    K().openDlg(`<h3>Schedule the repair</h3><p>${esc(c.finding)}</p><form id="scF" class="stack">
      <div class="grid2"><div class="f"><label for="scD">Day</label><input type="date" id="scD" required value="${c.scheduled ? c.scheduled.date : K().today()}"></div>
        <div class="f"><label for="scT">Task</label><select id="scT">${cors.map(t => `<option value="${t.id}"${t.id === c.task ? " selected" : ""}>${esc(t.id + " " + t.name)}</option>`).join("")}<option value="+"${!c.task ? " selected" : ""}>Another task (the finding)</option></select></div></div>
      <p class="l-src">It is added to the annual plan of ${esc(s.name)} on that day (a new Corrective visit, or the visit already planned that day) and shows in Next visits.</p>
      <div class="row"><button class="btn" type="submit">Schedule</button><button class="btn ghost" type="button" data-close>Cancel</button></div></form>`);
    q("#scF").onsubmit = e => {
      e.preventDefault(); const day = q("#scD").value; if (!day) return;
      const k = q("#scT").value === "+" ? "+" + c.finding.slice(0, 80) : q("#scT").value, p = planFor(s, +day.slice(0, 4));
      let next = clone(p.planned_visits);
      if (c.scheduled && c.scheduled.date !== day) next = removeFrom(s, next, k, next.filter(v => v.date === c.scheduled.date).map(v => v.id));
      next = addTo(s, next, k, day, p);
      const pv = next.find(v => v.date === day);
      const finish = () => { St.update("corrective_entries", c.id, {scheduled: {date: day, planned_id: pv.id}, task: k[0] === "+" ? c.task : k}, `Repair scheduled for ${day}`, "scheduled"); log(); };
      q("#toolDlg").close();
      if (p.status === "approved") reasonCat(`Add the repair to the approved ${p.year} plan`, (reason, cat) => { St.update("annual_plans", p.id, {planned_visits: next}, `Repair scheduled (${c.id}) on ${day}. ${reason}`, cat); finish(); }, () => log());
      else { p.planned_visits = next; St.persist(); finish(); }
    };
  }
  function actionDlg(c) {
    const isBurrow = c.task === "COR_T04";
    K().openDlg(`<h3>Record the action</h3><p>${esc(c.finding)}</p><form id="acF" class="stack">
      <div class="f"><label for="acA">Action taken</label>${isBurrow ? `<select id="acA">${COR_T04_ACTIONS.map(a => `<option${a === c.action_taken ? " selected" : ""}>${a}</option>`).join("")}</select><p class="l-src">The four actions of Animal Burrows and Activity (COR_T04).</p>`
        : `<input id="acA" value="${esc(c.action_taken || "")}" required placeholder="For example: cleared the inlet">`}</div>
      <div class="grid2"><div class="f"><label for="acC">Likely cause</label><input id="acC" value="${esc(c.likely_cause || "")}"></div>
        <div class="f"><label for="acU">Urgency</label><select id="acU">${["", "Low", "Normal", "High"].map(u => `<option${u === (c.urgency || "") ? " selected" : ""}>${u}</option>`).join("")}</select></div>
        <div class="f"><label for="acM">Materials used</label><input id="acM" value="${esc(c.materials_used || "")}"></div>
        <div class="f"><label for="acMC">Cost of the materials ($, supervisor)</label><input id="acMC" type="number" min="0" step="any" value="${c.material_cost ?? ""}"></div>
        <div class="f"><label for="acH">Hours (crew total)</label><input id="acH" type="number" min="0" step="0.25" value="${c.hours ?? ""}"></div>
        <div class="f"><label for="acS">Status</label><select id="acS">${["open", "escalated", "resolved"].map(x => `<option${x === c.status ? " selected" : ""}>${x}</option>`).join("")}</select></div>
        <div class="f"><label for="acD">Date resolved</label><input id="acD" type="date" value="${c.resolved_date || K().today()}"></div></div>
      <label class="check"><input type="checkbox" id="acP"${(c.photos || []).some(p => /after/.test(p)) ? " checked" : ""}> Photo after the repair taken</label>
      <div class="row"><button class="btn" type="submit">Save</button><button class="btn ghost" type="button" data-close>Cancel</button></div></form>`);
    q("#acF").onsubmit = e => {
      e.preventDefault();
      const st = q("#acS").value, photos = (c.photos || []).filter(p => !/after/.test(p)).concat(q("#acP").checked ? [`PH-${c.id}-after`] : []);
      const patch = {action_taken: q("#acA").value.trim() || null, likely_cause: q("#acC").value.trim() || null, urgency: q("#acU").value || null, materials_used: q("#acM").value.trim() || null,
                     material_cost: q("#acMC").value === "" ? null : +q("#acMC").value, hours: q("#acH").value === "" ? null : +q("#acH").value, status: st, resolved_date: st === "resolved" ? q("#acD").value : null, photos};
      const changed = Object.fromEntries(Object.entries(patch).filter(([k, v]) => JSON.stringify(v) !== JSON.stringify(c[k] ?? null)));
      q("#toolDlg").close();
      if (Object.keys(changed).length) St.update("corrective_entries", c.id, changed, st === "resolved" && c.status !== "resolved" ? "Repair done and recorded" : "Action recorded", "action");
      log();
    };
  }
  function newFindingDlg() {
    const sites = St.sites().filter(s => s.status !== "decommissioned");
    K().openDlg(`<h3>Add a finding</h3><form id="nfF" class="stack">
      <div class="grid2"><div class="f"><label for="nfS">VTS</label><select id="nfS">${sites.map(s => `<option value="${s.id}"${s.id === LOGF.site ? " selected" : ""}>${esc(s.name)}</option>`).join("")}</select></div>
        <div class="f"><label for="nfD">Date found</label><input type="date" id="nfD" value="${K().today()}" required></div></div>
      <div class="f"><label for="nfF2">What was found</label><input id="nfF2" required></div>
      <div class="grid2"><div class="f"><label for="nfL">Location in the system</label><input id="nfL"></div>
        <div class="f"><label for="nfT">Task that fixes it</label><select id="nfT"><option value="">Not sure yet</option>${L.tasks.filter(t => t.sys === "COR").map(t => `<option value="${t.id}">${esc(t.id + " " + t.name)}</option>`).join("")}</select></div></div>
      <div class="row"><button class="btn" type="submit">Add</button><button class="btn ghost" type="button" data-close>Cancel</button></div></form>`);
    q("#nfF").onsubmit = e => {
      e.preventDefault();
      St.add("corrective_entries", {id: St.nextId("corrective_entries", "C-NEW-"), site: q("#nfS").value, visit: null, observation: null, task: q("#nfT").value || null, date: q("#nfD").value, finding: q("#nfF2").value.trim(),
        location: q("#nfL").value.trim() || null, likely_cause: null, action_taken: null, urgency: null, materials_used: null, material_cost: null, hours: null, status: "open", resolved_date: null, scheduled: null, photos: []});
      q("#toolDlg").close(); LOGF.kind = "Corrective"; LOGF.status = "Open"; LOGF.open = null; log();
    };
  }
  return {plan, visit, next, sheets, log, phone, corrective, newPlan};
})();
