/* Miqyas ul Adab — Quiz Results app (multiple competitions, Urdu / English UI) */
(function () {
  const M = window.Matcher;
  const LETTERS = ["الف", "ب", "ج", "د"];
  const KEY = "mq-app-v2";
  const OLD_KEY = "mq-results-v1";
  const LANG_KEY = "mq-lang";

  // ---------- language ----------
  let lang = "ur";
  try { lang = localStorage.getItem(LANG_KEY) === "en" ? "en" : "ur"; } catch {}
  const T = (ur, en) => (lang === "en" ? en : ur);
  const locale = () => (lang === "en" ? "en-GB" : "ur-PK");
  const NOTES = {
    empty: ["خالی کمنٹ", "Empty comment"],
    multi: ["ایک سے زیادہ آپشن لکھے", "More than one option written"],
    partial: ["ادھورا جواب، اندازے سے پہچانا", "Partial answer, matched by a keyword"],
    letter: ["صرف حرف لکھا (الف/ب/ج)", "Only a letter written (A/B/C)"],
    none: ["کوئی آپشن نہیں ملا", "No option found"],
    noanswer: ["اس سوال کا درست جواب ابھی نہیں چنا گیا", "The correct answer for this question is not set yet"],
  };
  const noteText = (code) => (NOTES[code] ? T(NOTES[code][0], NOTES[code][1]) : code || "");
  function applyLang() {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === "en" ? "ltr" : "rtl";
    document.body.classList.toggle("en", lang === "en");
    document.title = T("مقابلہ نتیجہ — مقیاس الادب", "Quiz Results — Miqyas ul Adab");
    const tabs = { questions: T("سوالات", "Questions"), results: T("نتیجہ", "Results"), comps: T("مقابلے", "Competitions"), settings: T("ترتیبات", "Settings") };
    document.querySelectorAll("#tabs button").forEach((b) => (b.textContent = tabs[b.dataset.tab]));
    $("#langBtn").textContent = lang === "en" ? "اردو" : "English";
  }

  // ---------- helpers ----------
  const $ = (sel, el = document) => el.querySelector(sel);
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const todayISO = () => new Date().toISOString().slice(0, 10);
  const addDays = (iso, n) => new Date(new Date(iso + "T00:00:00Z").getTime() + n * 86400000).toISOString().slice(0, 10);
  const optLabel = (i) => (lang === "en" ? "ABCD"[i] : LETTERS[i]);

  let toastTimer;
  function toast(msg, err) {
    const t = $("#toast");
    t.textContent = msg; t.hidden = false; t.className = "toast" + (err ? " err" : "");
    clearTimeout(toastTimer); toastTimer = setTimeout(() => (t.hidden = true), err ? 5000 : 2500);
  }

  // ---------- data ----------
  function newComp(title, startDate, perDay, questions) {
    return { id: "c" + uid(), title, startDate, perDay, created: new Date().toISOString(),
      questions: questions || [], posts: {}, comments: {}, fetchedAt: {}, merges: {}, names: {}, winner: null };
  }

  // First competition from questions.js (plus data from the previous app version)
  function seedComp() {
    const Q = (window.QUIZ && window.QUIZ.questions) || [];
    const c = newComp(window.QUIZ ? window.QUIZ.title : "Competition 1", Q[0] ? Q[0].date : todayISO(), 3,
      Q.map((q) => ({ id: q.id, q: q.q, options: q.options.slice(), answer: q.answer })));
    c.id = "seed-2026-12";
    try {
      const old = JSON.parse(localStorage.getItem(OLD_KEY) || "null");
      if (old) ["posts", "comments", "fetchedAt", "merges", "names", "winner"].forEach((k) => { if (old[k]) c[k] = old[k]; });
    } catch {}
    return c;
  }

  function load() {
    let d = null;
    try { d = JSON.parse(localStorage.getItem(KEY) || "null"); } catch {}
    if (!d || !d.comps || !Object.keys(d.comps).length) {
      let pw = "";
      try { pw = (JSON.parse(localStorage.getItem(OLD_KEY) || "{}").password) || ""; } catch {}
      const c = seedComp();
      d = { password: pw, activeId: c.id, comps: { [c.id]: c } };
    }
    if (!d.comps[d.activeId]) d.activeId = Object.keys(d.comps)[0];
    return d;
  }
  let S = load();
  let C = S.comps[S.activeId];

  let nameIndex = null;
  function save() {
    nameIndex = null;
    try { localStorage.setItem(KEY, JSON.stringify(S)); }
    catch { toast(T("محفوظ نہیں ہو سکا — براؤزر کی جگہ بھر گئی ہے؟", "Could not save — is browser storage full?"), true); }
  }

  // Day, number and date come from the question's position and the competition settings
  let QS = [], QBY = {}, DAYS = [];
  function derive() {
    const per = Math.max(1, Number(C.perDay) || 1);
    QS = C.questions.map((q, i) => {
      const day = Math.floor(i / per) + 1;
      return Object.assign({}, q, { day, n: (i % per) + 1, date: addDays(C.startDate || todayISO(), day - 1) });
    });
    QBY = Object.fromEntries(QS.map((q) => [q.id, q]));
    DAYS = [...new Set(QS.map((q) => q.day))];
  }
  derive();

  function switchComp(id) {
    S.activeId = id; C = S.comps[id]; derive(); save();
    ui.day = todayDay(); ui.openQ = null; ui.expanded = null; ui.editQ = null;
    ui.resFrom = DAYS[0] || 1; ui.resTo = DAYS[DAYS.length - 1] || 1;
  }

  const ui = { tab: "questions", day: 1, openQ: null, filter: "all", resFrom: 1, resTo: 1,
    onlyEligible: false, expanded: null, busy: false, editQ: null, newForm: false };
  function todayDay() {
    const t = todayISO();
    const q = [...QS].reverse().find((x) => x.date <= t);
    return q ? q.day : DAYS[0] || 1;
  }
  ui.day = todayDay(); ui.resFrom = DAYS[0] || 1; ui.resTo = DAYS[DAYS.length - 1] || 1;

  // ---------- participants and results ----------
  // A pasted name that matches a Facebook commenter's name is treated as the same person
  function fbKeyForName(name) {
    if (!nameIndex) {
      nameIndex = {};
      Object.values(C.comments).forEach((list) => list.forEach((c) => {
        if (c.uid && c.name) nameIndex[M.normalize(c.name)] = "fb:" + c.uid;
      }));
    }
    return nameIndex[M.normalize(name)];
  }
  function resolveMerge(k) {
    let seen = 0;
    while (C.merges[k] && seen++ < 20) k = C.merges[k];
    return k;
  }
  function personKey(c) {
    const k = c.uid ? "fb:" + c.uid : fbKeyForName(c.name) || "n:" + M.normalize(c.name);
    return resolveMerge(k);
  }

  // Final status of a comment: manual decision, else automatic
  function judged(c, q) {
    const auto = q.answer ? M.judge(c.text, q) : { status: "unclear", picked: null, note: "noanswer" };
    return { status: c.override || auto.status, auto, manual: !!c.override };
  }

  // Each person's first (not ignored) comment on a question
  function firstByPerson(qid) {
    const q = QBY[qid];
    const list = (C.comments[qid] || []).slice().sort((a, b) => (a.time || "").localeCompare(b.time || ""));
    const out = new Map(), dupes = new Set();
    list.forEach((c) => {
      if (c.override === "ignore") return;
      const k = personKey(c);
      if (out.has(k)) { dupes.add(c.cid); return; }
      out.set(k, { c, j: judged(c, q) });
    });
    return { out, dupes };
  }

  function qStats(qid) {
    const { out } = firstByPerson(qid);
    const s = { total: out.size, correct: 0, wrong: 0, unclear: 0 };
    out.forEach(({ j }) => { s[j.status] = (s[j.status] || 0) + 1; });
    return s;
  }
  const hasData = (qid) => (C.comments[qid] || []).length > 0;

  function computeResults(fromDay, toDay) {
    const qids = QS.filter((q) => q.day >= fromDay && q.day <= toDay && q.answer && hasData(q.id)).map((q) => q.id);
    const people = new Map();
    const noName = T("(نام نہیں)", "(no name)");
    qids.forEach((qid) => {
      firstByPerson(qid).out.forEach(({ c, j }, k) => {
        if (!people.has(k)) people.set(k, { key: k, name: C.names[k] || c.name || noName, hasName: !!(C.names[k] || c.name), per: {}, correct: 0, wrong: 0, unclear: 0 });
        const p = people.get(k);
        if (!C.names[k] && !p.hasName && c.name) { p.name = c.name; p.hasName = true; }
        p.per[qid] = j.status;
        p[j.status]++;
      });
    });
    const list = [...people.values()].map((p) => Object.assign(p, { answered: Object.keys(p.per).length }));
    list.sort((a, b) => b.correct - a.correct || b.answered - a.answered || a.name.localeCompare(b.name));
    let rank = 0, prev = null;
    list.forEach((p, i) => { if (p.correct !== prev) { rank = i + 1; prev = p.correct; } p.rank = rank; p.eligible = qids.length > 0 && p.correct === qids.length; });
    return { qids, list };
  }

  // ---------- Facebook ----------
  async function api(action, params = {}) {
    if (!S.password) throw new Error(T("پہلے ترتیبات میں ایپ کا پاس ورڈ لکھیں", "Enter the app password in Settings first"));
    const qs = new URLSearchParams(Object.assign({ action }, params)).toString();
    let res;
    try { res = await fetch("/api/fb?" + qs, { headers: { "x-app-key": S.password } }); }
    catch { throw new Error(T("سرور سے رابطہ نہیں ہو سکا — انٹرنیٹ چیک کریں", "Could not reach the server — check the internet connection")); }
    const body = await res.json().catch(() => ({ error: T("سرور کا جواب سمجھ نہیں آیا (کیا ایپ Vercel پر چل رہی ہے؟)", "Unexpected server response (is the app running on Vercel?)") }));
    if (!res.ok || body.error) throw new Error((lang === "ur" && body.error_ur) || body.error || "HTTP " + res.status);
    return body;
  }

  async function pagePosts() {
    const since = addDays(C.startDate || todayISO(), -2);
    return (await api("posts", { since })).posts;
  }

  async function linkPosts() {
    const posts = await pagePosts();
    let n = 0;
    posts.forEach((p) => {
      const q = M.findQuestionForPost(p.message, QS);
      if (q && !C.posts[q.id]) { C.posts[q.id] = p.id; n++; }
    });
    save();
    return { found: n, total: Object.keys(C.posts).length, scanned: posts.length };
  }

  // Read the question and options from a post caption
  function parseCaption(msg) {
    const lines = String(msg || "").split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    const options = [];
    let q = null;
    lines.forEach((l) => {
      const o = l.match(/^(الف|ب|ج|د|[A-Da-d])\s*[)\-:．.]\s*(.+)$/);
      if (o) { options.push(o[2].trim()); return; }
      if (!q && /^❓/.test(l)) q = l.replace(/^❓\s*/, "");
    });
    if (!q) q = lines.find((l) => /[؟?]\s*$/.test(l) && !/کیا آپ جانتے ہیں/.test(l)) || null;
    if (!q || options.length < 2) return null;
    return { q: q.replace(/^[\s🌟❓]+/, "").trim(), options: options.slice(0, 4) };
  }

  async function importFromFacebook() {
    const posts = (await pagePosts()).slice().sort((a, b) => (a.created_time || "").localeCompare(b.created_time || ""));
    const have = new Set(C.questions.map((q) => M.normalize(q.q)));
    let added = 0;
    posts.forEach((p) => {
      const parsed = parseCaption(p.message);
      if (!parsed) return;
      const k = M.normalize(parsed.q);
      if (have.has(k)) return;
      have.add(k);
      const id = nextQid();
      C.questions.push({ id, q: parsed.q, options: parsed.options, answer: 0 });
      C.posts[id] = p.id;
      added++;
    });
    derive(); save();
    return { added, scanned: posts.length };
  }

  async function fetchComments(qid) {
    const postId = C.posts[qid];
    if (!postId) throw new Error(T("اس سوال کی پوسٹ ابھی نہیں جڑی", "This question's post is not linked yet"));
    const { comments, missingNames } = await api("comments", { post: postId });
    const old = C.comments[qid] || [];
    const byCid = Object.fromEntries(old.map((c) => [c.cid, c]));
    const merged = comments.map((c) => Object.assign({ src: "fb" }, c, { override: byCid[c.cid] ? byCid[c.cid].override : null }));
    old.filter((c) => c.src === "paste").forEach((c) => merged.push(c)); // keep pasted comments
    C.comments[qid] = merged;
    C.fetchedAt[qid] = new Date().toISOString();
    save();
    return { count: comments.length, missingNames };
  }

  async function runBusy(btn, fn) {
    if (ui.busy) return;
    ui.busy = true;
    const label = btn ? btn.textContent : "";
    if (btn) { btn.disabled = true; btn.textContent = T("انتظار کریں…", "Please wait…"); }
    try { await fn(); }
    catch (e) { toast(e.message, true); }
    finally { ui.busy = false; if (btn) { btn.disabled = false; btn.textContent = label; } render(); }
  }

  function nextQid() {
    return C.questions.reduce((m, q) => Math.max(m, Number(q.id) || 0), 0) + 1;
  }

  // ---------- rendering ----------
  function render() {
    applyLang();
    $("#title").textContent = C.title;
    const loaded = QS.filter((q) => hasData(q.id)).length;
    $("#sub").textContent = T(`${DAYS.length} دن · ${QS.length} سوالات · ${loaded} سوالات کا ڈیٹا درج`,
      `${DAYS.length} days · ${QS.length} questions · ${loaded} with data`);
    document.querySelectorAll("#tabs button").forEach((b) => b.classList.toggle("on", b.dataset.tab === ui.tab));
    const v = $("#view");
    if (ui.tab === "questions") v.innerHTML = !QS.length ? viewNoQuestions() : ui.openQ ? viewQuestion(ui.openQ) : viewDay();
    if (ui.tab === "results") v.innerHTML = viewResults();
    if (ui.tab === "comps") v.innerHTML = viewComps();
    if (ui.tab === "settings") v.innerHTML = viewSettings();
  }

  function viewNoQuestions() {
    return `<div class="card empty">${T("اس مقابلے میں ابھی کوئی سوال نہیں۔", "This competition has no questions yet.")}<br />
      <button class="btn" data-act="goto-comps" style="margin-top:8px">${T('"مقابلے" میں جا کر سوالات ڈالیں', 'Add questions under "Competitions"')}</button></div>`;
  }

  function answerLine(q) {
    if (!q.answer) return `<div class="note" style="color:var(--warn)">⚠ ${T("درست جواب ابھی نہیں چنا — نیچے درست آپشن دبائیں", "Correct answer not set — tap the correct option below")}</div>
      <div class="filters">${q.options.map((o, i) => `<button data-act="set-ans" data-q="${q.id}" data-i="${i + 1}">${optLabel(i)}) ${esc(o)}</button>`).join("")}</div>`;
    return `<div>${T("درست جواب:", "Correct answer:")} <span class="ans">${optLabel(q.answer - 1)}) ${esc(q.options[q.answer - 1])}</span></div>`;
  }

  function viewDay() {
    const chips = DAYS.map((d) => {
      const ids = QS.filter((q) => q.day === d).map((q) => q.id);
      const n = ids.filter(hasData).length;
      const dot = n ? `<span class="dot ${n < ids.length ? "part" : ""}"></span>` : "";
      return `<button class="day ${d === ui.day ? "on" : ""}" data-act="day" data-day="${d}">${d}${dot}</button>`;
    }).join("");
    const qs = QS.filter((q) => q.day === ui.day);
    const cards = qs.map((q) => {
      const s = qStats(q.id);
      const linked = !!C.posts[q.id];
      const when = C.fetchedAt[q.id] ? new Date(C.fetchedAt[q.id]).toLocaleString(locale(), { dateStyle: "short", timeStyle: "short" }) : "";
      return `<div class="card">
        <div class="muted">${T(`سوال ${q.n} · نمبر ${q.id}`, `Question ${q.n} · No. ${q.id}`)} · ${q.date}</div>
        <div class="qtext">${esc(q.q)}</div>
        ${answerLine(q)}
        <div class="stats">
          <span class="pill">${s.total} ${T("شرکاء", "participants")}</span>
          <span class="pill c">✓ ${s.correct}</span>
          <span class="pill w">✗ ${s.wrong}</span>
          ${s.unclear ? `<span class="pill u">? ${s.unclear} ${T("جانچ طلب", "to review")}</span>` : ""}
        </div>
        <div class="row">
          <button class="btn sm" data-act="open" data-q="${q.id}">${T("کمنٹس / اندراج", "Comments / entry")}</button>
          ${linked ? `<button class="btn sm navy" data-act="fetch" data-q="${q.id}">${T("فیس بک سے لائیں", "Fetch from Facebook")}</button>` : `<span class="muted">${T("پوسٹ فیس بک سے نہیں جڑی", "Post not linked to Facebook")}</span>`}
          ${when ? `<span class="muted">${T("آخری بار:", "Last fetched:")} ${when}</span>` : ""}
        </div>
      </div>`;
    }).join("");
    return `<div class="days">${chips}</div>
      <div class="row" style="margin-bottom:8px">
        <div class="grow"><b>${T("دن", "Day")} ${ui.day}</b> <span class="muted">${qs[0] ? qs[0].date : ""}</span></div>
        ${Object.keys(C.posts).length ? `<button class="btn sm navy" data-act="fetch-day">${T("اس دن کے سب کمنٹس لائیں", "Fetch all comments for this day")}</button>` : ""}
      </div>${cards}`;
  }

  function viewQuestion(qid) {
    const q = QBY[qid];
    if (!q) { ui.openQ = null; return viewDay(); }
    const { dupes } = firstByPerson(qid);
    const all = (C.comments[qid] || []).slice().sort((a, b) => (a.time || "").localeCompare(b.time || ""));
    const s = qStats(qid);
    const rows = all.map((c) => {
      const j = judged(c, q);
      const shown = c.override === "ignore" ? "ignore" : j.status;
      if (ui.filter !== "all" && ui.filter !== shown) return "";
      const icon = { correct: "✓", wrong: "✗", unclear: "?", ignore: "–" }[shown];
      const dupe = dupes.has(c.cid);
      const note = c.override === "ignore" ? T("نظرانداز", "Ignored") : dupe ? T("دوسرا کمنٹ — صرف پہلا گنا جاتا ہے", "Second comment — only the first one counts") :
        j.manual ? T("دستی فیصلہ", "Manual decision") : noteText(j.auto.note);
      return `<div class="cm ${dupe ? "dupe" : ""}">
        <button class="badge ${shown} ${j.manual ? "manual" : ""}" data-act="cycle" data-cid="${esc(c.cid)}" title="${T("بدلنے کے لیے دبائیں", "Tap to change")}">${icon}</button>
        <div class="grow">
          <div class="name">${esc(c.name || T("(نام نہیں ملا)", "(name not available)"))}${c.src === "paste" ? ` <span class="muted">· ${T("پیسٹ", "pasted")}</span>` : ""}${c.reply ? ` <span class="muted">· ${T("جوابی کمنٹ", "reply")}</span>` : ""}</div>
          <div class="text">${esc(c.text) || `<span class="muted">${T("(خالی)", "(empty)")}</span>`}</div>
          ${note ? `<div class="note">${esc(note)}</div>` : ""}
        </div>
        ${c.src === "paste" ? `<button class="btn sm ghost" data-act="del" data-cid="${esc(c.cid)}">${T("ہٹائیں", "Remove")}</button>` : ""}
      </div>`;
    }).join("");
    const f = (id, label) => `<button class="${ui.filter === id ? "on" : ""}" data-act="filter" data-f="${id}">${label}</button>`;
    return `<button class="btn sm ghost" data-act="back">${T("→ دن", "← Day")} ${q.day} ${T("پر واپس", "")}</button>
      <div class="card" style="margin-top:10px">
        <div class="muted">${T(`دن ${q.day} · سوال ${q.n} · نمبر ${q.id}`, `Day ${q.day} · Question ${q.n} · No. ${q.id}`)}</div>
        <div class="qtext">${esc(q.q)}</div>
        <div class="muted">${q.options.map((o, i) => `${optLabel(i)}) ${esc(o)}`).join(" &nbsp;·&nbsp; ")}</div>
        ${answerLine(q)}
        <div class="stats">
          <span class="pill">${s.total} ${T("شرکاء", "participants")}</span><span class="pill c">✓ ${s.correct}</span>
          <span class="pill w">✗ ${s.wrong}</span><span class="pill u">? ${s.unclear}</span>
        </div>
        ${C.posts[qid] ? `<button class="btn sm navy" data-act="fetch" data-q="${qid}">${T("فیس بک سے کمنٹس لائیں / تازہ کریں", "Fetch / refresh comments from Facebook")}</button>` : ""}
      </div>

      <div class="card">
        <h3>${T("کمنٹس پیسٹ کریں", "Paste comments")}</h3>
        <div class="help">${T('فیس بک پوسٹ پر "All comments" چن کر کمنٹس کاپی کریں اور یہاں پیسٹ کریں۔ ہر کمنٹ کا نام اور جواب خود الگ ہو جائیں گے۔ "نام: جواب" کی صورت میں بھی لکھ سکتی ہیں۔',
          'On the Facebook post choose "All comments", copy the comments and paste them here. Names and answers are separated automatically. You can also type "Name: answer" lines.')}</div>
        <textarea id="paste" rows="5" placeholder="${T("یہاں پیسٹ کریں…", "Paste here…")}"></textarea>
        <div class="row" style="margin-top:6px"><button class="btn sm" data-act="paste" data-q="${qid}">${T("فہرست میں شامل کریں", "Add to list")}</button></div>
      </div>

      <div class="card">
        <div class="row"><h3 class="grow">${T("کمنٹس", "Comments")} (${all.length})</h3></div>
        <div class="help">${T('نشان کو دبانے سے ترتیب سے بدلتا ہے: درست ← غلط ← نظرانداز ← خودکار۔ پیلا "?" والا کمنٹ آپ کے فیصلے کا منتظر ہے۔',
          'Tapping the badge cycles: correct → wrong → ignore → automatic. Yellow "?" comments are waiting for your decision.')}</div>
        <div class="filters">${f("all", T("سب", "All"))}${f("correct", T("درست", "Correct"))}${f("wrong", T("غلط", "Wrong"))}${f("unclear", T("جانچ طلب", "To review"))}${f("ignore", T("نظرانداز", "Ignored"))}</div>
        ${rows || `<div class="empty">${T("کوئی کمنٹ نہیں", "No comments")}</div>`}
      </div>`;
  }

  function viewResults() {
    if (!QS.length) return viewNoQuestions();
    const { qids, list } = computeResults(ui.resFrom, ui.resTo);
    const eligible = list.filter((p) => p.eligible);
    const shown = ui.onlyEligible ? eligible : list;
    const pendingUnclear = list.reduce((n, p) => n + p.unclear, 0);
    const noAnswer = QS.filter((q) => q.day >= ui.resFrom && q.day <= ui.resTo && !q.answer && hasData(q.id)).length;
    const opt = (sel) => DAYS.map((d) => `<option value="${d}" ${d === sel ? "selected" : ""}>${T("دن", "Day")} ${d}</option>`).join("");
    const medal = (r) => (r === 1 ? "🥇" : r === 2 ? "🥈" : r === 3 ? "🥉" : "");
    const rows = shown.map((p) => {
      const open = ui.expanded === p.key;
      const grid = open ? `<div class="grid">${qids.map((id) => `<div class="cell ${p.per[id] || ""}" title="${esc(QBY[id].q)}">${QBY[id].day}.${QBY[id].n}</div>`).join("")}</div>
        <div class="row" style="margin-top:8px">
          <button class="btn sm ghost" data-act="rename" data-k="${esc(p.key)}">${T("نام درست کریں", "Edit name")}</button>
          <select id="merge-${esc(p.key)}" style="width:auto;flex:1;min-width:140px"><option value="">${T("— اس شخص کو کسی اور میں ضم کریں —", "— Merge this person into… —")}</option>
            ${list.filter((o) => o.key !== p.key).map((o) => `<option value="${esc(o.key)}">${esc(o.name)}</option>`).join("")}</select>
          <button class="btn sm gold" data-act="merge" data-k="${esc(p.key)}">${T("ضم کریں", "Merge")}</button>
        </div>` : "";
      return `<div class="card">
        <div class="rank" data-act="expand" data-k="${esc(p.key)}">
          <div class="pos">${medal(p.rank) || `<span>${p.rank}</span>`}</div>
          <div class="grow"><div class="nm">${esc(p.name)} ${p.eligible ? "🏆" : ""}</div>
            <div class="muted">${T(`${p.answered} سوالات میں شرکت`, `answered ${p.answered}`)} · ✗ ${p.wrong}${p.unclear ? ` · ? ${p.unclear}` : ""}</div></div>
          <div class="score">${p.correct}/${qids.length}</div>
        </div>${grid}
      </div>`;
    }).join("");
    const winner = C.winner && C.winner.range === `${ui.resFrom}-${ui.resTo}` ? C.winner : null;
    return `<div class="card">
        <div class="row">
          <div class="grow"><label class="lbl">${T("سے", "From")}</label><select data-act="from">${opt(ui.resFrom)}</select></div>
          <div class="grow"><label class="lbl">${T("تک", "To")}</label><select data-act="to">${opt(ui.resTo)}</select></div>
        </div>
        <div class="muted" style="margin-top:6px">${T(`اس دورانیے میں ${qids.length} سوالات کا ڈیٹا درج ہے · کل ${list.length} شرکاء · ${eligible.length} کے تمام جواب درست`,
          `${qids.length} questions with data in this range · ${list.length} participants · ${eligible.length} with all answers correct`)}</div>
        ${noAnswer ? `<div class="note" style="color:var(--warn);font-size:12.5px">${T(`${noAnswer} سوالات کا درست جواب ابھی نہیں چنا، اس لیے وہ نتیجے میں شامل نہیں۔`, `${noAnswer} questions have no correct answer set, so they are not counted.`)}</div>` : ""}
        ${pendingUnclear ? `<div class="note" style="color:var(--warn);font-size:12.5px">${T(`ابھی ${pendingUnclear} جوابات جانچ طلب (?) ہیں — حتمی نتیجے سے پہلے انہیں "سوالات" میں دیکھ لیں۔`, `${pendingUnclear} answers still need review (?) — check them under "Questions" before the final result.`)}</div>` : ""}
        <hr class="sep" />
        <label class="row" style="gap:6px"><input type="checkbox" data-act="only" ${ui.onlyEligible ? "checked" : ""} /> ${T("صرف تمام درست جواب والے", "Only those with all answers correct")}</label>
        <div class="row" style="margin-top:6px">
          <button class="btn sm gold" data-act="draw" ${eligible.length ? "" : "disabled"}>🎲 ${T("قرعہ اندازی", "Lucky draw")}</button>
          <button class="btn sm navy" data-act="copy">📋 ${T("اعلان کاپی کریں", "Copy announcement")}</button>
          <button class="btn sm ghost" data-act="csv">⬇ Excel (CSV)</button>
        </div>
        ${winner ? `<div class="winner">🎉 ${esc(winner.name)}<div class="muted">${T("قرعہ اندازی:", "Drawn:")} ${new Date(winner.at).toLocaleString(locale())}</div></div>` : ""}
      </div>
      ${rows || `<div class="empty">${T("ابھی کوئی نتیجہ نہیں — پہلے سوالات کے کمنٹس درج کریں۔", "No results yet — add comments to the questions first.")}</div>`}`;
  }

  function questionForm(q) {
    const opts = q ? q.options.slice() : ["", "", ""];
    while (opts.length < 4) opts.push("");
    return `<div class="card" id="qform">
      <h3>${q ? T(`سوال نمبر ${q.id} میں تبدیلی`, `Edit question No. ${q.id}`) : T("نیا سوال", "New question")}</h3>
      <label class="lbl">${T("سوال", "Question")}</label>
      <textarea id="f-q" rows="2" dir="auto">${esc(q ? q.q : "")}</textarea>
      <div class="help">${T("آپشن لکھیں اور درست آپشن کے سامنے والا دائرہ چنیں (چوتھا آپشن اختیاری ہے)", "Type the options and select the circle next to the correct one (the fourth option is optional)")}</div>
      ${opts.map((o, i) => `<div class="row" style="margin-top:4px">
        <input type="radio" name="f-ans" value="${i + 1}" ${q && q.answer === i + 1 ? "checked" : ""} />
        <b style="width:28px">${optLabel(i)}</b>
        <input type="text" class="grow" id="f-o${i}" value="${esc(o)}" dir="auto" style="width:auto" />
      </div>`).join("")}
      <div class="row" style="margin-top:8px">
        <button class="btn sm" data-act="q-save" data-q="${q ? q.id : ""}">${T("محفوظ کریں", "Save")}</button>
        <button class="btn sm ghost" data-act="q-cancel">${T("منسوخ", "Cancel")}</button>
      </div>
    </div>`;
  }

  function viewComps() {
    const comps = Object.values(S.comps).sort((a, b) => (b.created || "").localeCompare(a.created || ""));
    const list = comps.map((c) => {
      const active = c.id === S.activeId;
      return `<div class="cm">
        <div class="grow"><div class="name">${esc(c.title)} ${active ? `<span class="pill c">${T("موجودہ", "current")}</span>` : ""}</div>
          <div class="muted">${T(`${c.questions.length} سوالات · آغاز ${esc(c.startDate || "")} · روزانہ ${c.perDay} سوال`,
            `${c.questions.length} questions · starts ${esc(c.startDate || "")} · ${c.perDay} per day`)}</div></div>
        ${active ? "" : `<button class="btn sm" data-act="comp-open" data-c="${c.id}">${T("کھولیں", "Open")}</button>`}
        ${comps.length > 1 ? `<button class="btn sm ghost" data-act="comp-del" data-c="${c.id}">${T("حذف", "Delete")}</button>` : ""}
      </div>`;
    }).join("");

    const newForm = ui.newForm ? `<div class="card">
      <h3>${T("نیا مقابلہ", "New competition")}</h3>
      <label class="lbl">${T("نام", "Name")}</label><input type="text" id="n-title" dir="auto" placeholder="${T("مثلاً: سیرت النبی ﷺ مقابلہ — فروری", "e.g. Seerah quiz — February")}" />
      <div class="row">
        <div class="grow"><label class="lbl">${T("آغاز کی تاریخ", "Start date")}</label><input type="text" id="n-start" value="${todayISO()}" placeholder="YYYY-MM-DD" /></div>
        <div class="grow"><label class="lbl">${T("روزانہ سوالات", "Questions per day")}</label><input type="number" id="n-per" value="3" min="1" max="20" /></div>
      </div>
      <div class="row" style="margin-top:8px">
        <button class="btn sm" data-act="comp-create">${T("بنائیں", "Create")}</button>
        <button class="btn sm ghost" data-act="comp-new-cancel">${T("منسوخ", "Cancel")}</button>
      </div>
    </div>` : "";

    const qrows = QS.map((q) => `<div class="cm">
      <div class="grow">
        <div class="muted">${T(`نمبر ${q.id} · دن ${q.day} · سوال ${q.n}`, `No. ${q.id} · Day ${q.day} · Question ${q.n}`)}${C.posts[q.id] ? T(" · 🔗 پوسٹ جڑی ہوئی", " · 🔗 post linked") : ""}</div>
        <div class="text"><b>${esc(q.q)}</b></div>
        <div class="muted">${q.options.map((o, i) => `${i + 1 === q.answer ? "✓ " : ""}${optLabel(i)}) ${esc(o)}`).join(" · ")}</div>
        ${q.answer ? "" : `<div class="note">⚠ ${T("درست جواب نہیں چنا", "Correct answer not set")}</div>`}
      </div>
      <div class="row" style="flex-direction:column;gap:4px">
        <button class="btn sm ghost" data-act="q-edit" data-q="${q.id}">${T("ترمیم", "Edit")}</button>
        <button class="btn sm ghost" data-act="q-del" data-q="${q.id}">${T("حذف", "Delete")}</button>
      </div>
    </div>`).join("");

    return `<div class="card">
        <div class="row"><h3 class="grow">${T("تمام مقابلے", "All competitions")}</h3>
          ${ui.newForm ? "" : `<button class="btn sm gold" data-act="comp-new">＋ ${T("نیا مقابلہ", "New competition")}</button>`}</div>
        ${list}
      </div>
      ${newForm}

      <div class="card">
        <h3>${T("موجودہ مقابلہ:", "Current competition:")} ${esc(C.title)}</h3>
        <label class="lbl">${T("نام", "Name")}</label><input type="text" id="e-title" dir="auto" value="${esc(C.title)}" />
        <div class="row">
          <div class="grow"><label class="lbl">${T("آغاز کی تاریخ", "Start date")}</label><input type="text" id="e-start" value="${esc(C.startDate || "")}" placeholder="YYYY-MM-DD" /></div>
          <div class="grow"><label class="lbl">${T("روزانہ سوالات", "Questions per day")}</label><input type="number" id="e-per" value="${C.perDay}" min="1" max="20" /></div>
        </div>
        <div class="row" style="margin-top:8px"><button class="btn sm" data-act="comp-save">${T("تبدیلیاں محفوظ کریں", "Save changes")}</button></div>
        <div class="help">${T("سوالات اسی ترتیب سے دنوں میں بٹتے ہیں جس ترتیب سے نیچے فہرست میں ہیں۔", "Questions are split into days in the order of the list below.")}</div>
      </div>

      <div class="card">
        <h3>${T("سوالات ڈالیں", "Add questions")}</h3>
        <div class="row">
          <button class="btn sm" data-act="q-new">＋ ${T("ایک سوال لکھیں", "Type a question")}</button>
          <button class="btn sm navy" data-act="q-fb">${T("فیس بک کی پوسٹس سے لیں", "Import from Facebook posts")}</button>
          <label class="btn sm gold" style="display:inline-block">⬆ ${T("فائل سے (JSON)", "From file (JSON)")}<input type="file" id="qFile" accept=".json,application/json" hidden /></label>
        </div>
        <div class="help">${T('"فیس بک کی پوسٹس سے لیں" آغاز کی تاریخ کے بعد کی پوسٹس میں سے سوال اور آپشن (الف) ب) ج)) خود نکال لیتا ہے۔ اس کے بعد ہر سوال کا درست جواب چننا ہو گا۔',
          '"Import from Facebook posts" reads the question and options (الف) ب) ج)) from posts after the start date. You then set the correct answer for each question.')}</div>
      </div>
      ${ui.editQ === "new" ? questionForm(null) : ""}
      ${ui.editQ && ui.editQ !== "new" && QBY[ui.editQ] ? questionForm(QBY[ui.editQ]) : ""}

      <div class="card">
        <h3>${T("سوالات کی فہرست", "Question list")} (${QS.length})</h3>
        ${qrows || `<div class="empty">${T("ابھی کوئی سوال نہیں", "No questions yet")}</div>`}
      </div>`;
  }

  function viewSettings() {
    const linked = Object.keys(C.posts).length;
    return `<div class="card">
        <h3>${T("زبان", "Language")}</h3>
        <div class="row">
          <button class="btn sm ${lang === "ur" ? "" : "ghost"}" data-act="lang" data-l="ur">اردو</button>
          <button class="btn sm ${lang === "en" ? "" : "ghost"}" data-act="lang" data-l="en">English</button>
        </div>
      </div>

      <div class="card">
        <h3>${T("فیس بک سے خودکار کمنٹس", "Automatic comments from Facebook")}</h3>
        <label class="lbl">${T("ایپ کا پاس ورڈ", "App password")}</label>
        <input type="password" id="pw" value="${esc(S.password)}" placeholder="${T("وہی پاس ورڈ جو Vercel میں APP_PASSWORD رکھا", "The APP_PASSWORD set in Vercel")}" />
        <div class="row" style="margin-top:8px">
          <button class="btn sm" data-act="savepw">${T("محفوظ کریں اور کنکشن جانچیں", "Save and test connection")}</button>
        </div>
        <hr class="sep" />
        <div class="muted">${T(`موجودہ مقابلہ: ${esc(C.title)} · ${linked} / ${QS.length} سوالات کی پوسٹس جڑی ہوئی ہیں`, `Current competition: ${esc(C.title)} · ${linked} / ${QS.length} questions linked to posts`)}</div>
        <div class="row" style="margin-top:6px">
          <button class="btn sm navy" data-act="link">${T("پیج کی پوسٹس تلاش کر کے جوڑیں", "Find and link Page posts")}</button>
          <button class="btn sm navy" data-act="fetch-all" ${linked ? "" : "disabled"}>${T("تمام جڑی پوسٹس کے کمنٹس لائیں", "Fetch comments for all linked posts")}</button>
        </div>
        <div class="help" style="margin-top:6px">${T("ایپ پیج کی پوسٹس میں سوال کا متن ڈھونڈ کر خود پہچان لیتی ہے کہ کون سی پوسٹ کس سوال کی ہے۔", "The app finds which post belongs to which question by looking for the question text.")}</div>
      </div>

      <div class="card">
        <h3>${T("بیک اپ", "Backup")}</h3>
        <div class="help">${T("ڈیٹا اسی براؤزر میں محفوظ رہتا ہے۔ موبائل اور کمپیوٹر کا ڈیٹا الگ الگ ہوتا ہے۔ دستی فیصلے، پیسٹ کیا ڈیٹا اور خود ڈالے گئے سوالات دوسرے آلے پر لے جانے کے لیے بیک اپ فائل استعمال کریں۔ بیک اپ میں تمام مقابلے شامل ہوتے ہیں۔",
          "Data is stored in this browser, separately on each device. Use the backup file to move manual decisions, pasted data and your own questions to another device. The backup contains all competitions.")}</div>
        <div class="row" style="margin-top:6px">
          <button class="btn sm" data-act="export">⬇ ${T("بیک اپ فائل", "Download backup")}</button>
          <label class="btn sm gold" style="display:inline-block">⬆ ${T("بیک اپ واپس لائیں", "Restore backup")}<input type="file" id="importFile" accept=".json,application/json" hidden /></label>
          <button class="btn sm danger" data-act="reset">${T("اس مقابلے کے کمنٹس صاف کریں", "Clear this competition's comments")}</button>
        </div>
      </div>

      <div class="card help">
        <h3>${T("طریقۂ کار", "How it works")}</h3>
        <ol>${lang === "en" ? `
          <li>For a new competition, use "＋ New competition" under "Competitions" and add questions.</li>
          <li>In "Settings", enter the password and press "Find and link Page posts".</li>
          <li>Press "Fetch comments for all linked posts" — every answer is sorted into correct ✓, wrong ✗ or to review ?.</li>
          <li>Under "Questions", check the yellow ? comments and tap the badge to decide.</li>
          <li>Under "Results", merge any person listed twice, run the lucky draw and copy the announcement.</li>` : `
          <li>نیا مقابلہ ہو تو "مقابلے" میں "＋ نیا مقابلہ" بنائیں اور سوالات ڈالیں۔</li>
          <li>"ترتیبات" میں پاس ورڈ لکھ کر "پوسٹس تلاش کر کے جوڑیں" دبائیں۔</li>
          <li>"تمام جڑی پوسٹس کے کمنٹس لائیں" دبائیں — ہر جواب خود درست ✓، غلط ✗ یا جانچ طلب ? میں بٹ جائے گا۔</li>
          <li>"سوالات" میں پیلے ? والے کمنٹس دیکھ کر نشان دبا کر فیصلہ کریں۔</li>
          <li>"نتیجہ" میں ایک ہی شخص کے دو نام ہوں تو انہیں ضم کریں، پھر قرعہ اندازی کریں اور اعلان کاپی کریں۔</li>`}
        </ol>
        ${T("فیس بک کا کنکشن نہ ہو تو ہر سوال میں کمنٹس کاپی کر کے پیسٹ بھی کیے جا سکتے ہیں۔", "Without a Facebook connection, comments can be copied and pasted into each question.")}
      </div>`;
  }

  // ---------- questions from a file ----------
  function questionsFromJson(d) {
    const arr = Array.isArray(d) ? d : d && Array.isArray(d.questions) ? d.questions : null;
    if (!arr) throw new Error(T("فائل میں سوالات نہیں ملے", "No questions found in the file"));
    const out = arr.map((x) => ({
      q: String(x.q || x.question || "").trim(),
      options: (x.options || x.o || []).map((o) => String(o).trim()).filter(Boolean).slice(0, 4),
      answer: Number(x.answer) || 0,
    })).filter((x) => x.q && x.options.length >= 2);
    out.forEach((x) => { if (x.answer < 0 || x.answer > x.options.length) x.answer = 0; });
    if (!out.length) throw new Error(T("فائل میں کوئی درست سوال نہیں ملا", "No valid question found in the file"));
    return out;
  }

  // ---------- actions ----------
  document.addEventListener("click", (e) => {
    const tabBtn = e.target.closest("#tabs button");
    if (tabBtn) { ui.tab = tabBtn.dataset.tab; render(); window.scrollTo(0, 0); return; }
    if (e.target.closest("#langBtn")) { setLang(lang === "en" ? "ur" : "en"); return; }
    const el = e.target.closest("[data-act]");
    if (!el || el.tagName === "SELECT" || (el.tagName === "INPUT" && el.type === "checkbox")) return;
    const act = el.dataset.act;
    const qid = Number(el.dataset.q || ui.openQ);

    if (act === "day") { ui.day = Number(el.dataset.day); render(); }
    else if (act === "lang") { setLang(el.dataset.l); }
    else if (act === "goto-comps") { ui.tab = "comps"; render(); }
    else if (act === "open") { ui.openQ = qid; ui.filter = "all"; render(); window.scrollTo(0, 0); }
    else if (act === "back") { ui.openQ = null; render(); }
    else if (act === "filter") { ui.filter = el.dataset.f; render(); }
    else if (act === "set-ans") {
      const q = C.questions.find((x) => x.id === qid);
      if (q) { q.answer = Number(el.dataset.i); derive(); save(); toast(T("درست جواب محفوظ ہو گیا", "Correct answer saved")); render(); }
    }
    else if (act === "fetch") {
      runBusy(el, async () => {
        const r = await fetchComments(qid);
        const miss = r.missingNames ? T(` — ${r.missingNames} کے نام فیس بک نے نہیں دیے`, ` — Facebook gave no name for ${r.missingNames}`) : "";
        toast(T(`${r.count} کمنٹس آ گئے`, `${r.count} comments fetched`) + miss, !!r.missingNames);
      });
    }
    else if (act === "fetch-day" || act === "fetch-all") {
      const ids = QS.filter((q) => C.posts[q.id] && (act === "fetch-all" || q.day === ui.day)).map((q) => q.id);
      runBusy(el, async () => {
        let total = 0, missing = 0, failed = 0;
        for (let i = 0; i < ids.length; i++) {
          el.textContent = `${i + 1} / ${ids.length}…`;
          try { const r = await fetchComments(ids[i]); total += r.count; missing += r.missingNames; }
          catch (err) { failed++; if (failed === 1) toast(err.message, true); }
        }
        toast(T(`${ids.length - failed} پوسٹس سے ${total} کمنٹس آ گئے`, `${total} comments from ${ids.length - failed} posts`) +
          (missing ? T(` · ${missing} بغیر نام`, ` · ${missing} without a name`) : "") +
          (failed ? T(` · ${failed} ناکام`, ` · ${failed} failed`) : ""), !!(missing || failed));
      });
    }
    else if (act === "paste") {
      const entries = M.parsePasted($("#paste").value);
      if (!entries.length) { toast(T("کوئی کمنٹ نہیں ملا", "No comments found"), true); return; }
      const base = Date.now();
      C.comments[qid] = (C.comments[qid] || []).concat(entries.map((en, i) => ({
        cid: "p-" + uid(), uid: null, name: en.name, text: en.text, src: "paste",
        time: new Date(base + i).toISOString(), override: null,
      })));
      save(); toast(T(`${entries.length} کمنٹس شامل ہو گئے`, `${entries.length} comments added`)); render();
    }
    else if (act === "cycle") {
      const c = (C.comments[qid] || []).find((x) => x.cid === el.dataset.cid);
      if (!c) return;
      const order = [null, "correct", "wrong", "ignore"];
      c.override = order[(order.indexOf(c.override) + 1) % order.length];
      save(); render();
    }
    else if (act === "del") {
      C.comments[qid] = (C.comments[qid] || []).filter((x) => x.cid !== el.dataset.cid);
      save(); render();
    }
    else if (act === "expand") { ui.expanded = ui.expanded === el.dataset.k ? null : el.dataset.k; render(); }
    else if (act === "rename") {
      const k = el.dataset.k;
      const cur = computeResults(DAYS[0], DAYS[DAYS.length - 1]).list.find((p) => p.key === k);
      const v = prompt(T("درست نام لکھیں", "Enter the correct name"), cur ? cur.name : "");
      if (v && v.trim()) { C.names[k] = v.trim(); save(); render(); }
    }
    else if (act === "merge") {
      const k = el.dataset.k;
      const target = document.getElementById("merge-" + k).value;
      if (!target) { toast(T("پہلے فہرست سے وہ نام چنیں جس میں ضم کرنا ہے", "First choose the name to merge into"), true); return; }
      C.merges[k] = target; ui.expanded = target; save(); toast(T("دونوں نام ایک کر دیے گئے", "The two names were merged")); render();
    }
    else if (act === "draw") {
      const pool = computeResults(ui.resFrom, ui.resTo).list.filter((p) => p.eligible);
      if (!pool.length) return;
      const arr = new Uint32Array(1); crypto.getRandomValues(arr);
      const w = pool[arr[0] % pool.length];
      C.winner = { key: w.key, name: w.name, at: new Date().toISOString(), range: `${ui.resFrom}-${ui.resTo}`, pool: pool.length };
      save(); render();
    }
    else if (act === "copy") { copyAnnouncement(); }
    else if (act === "csv") { downloadCsv(); }
    else if (act === "savepw") {
      S.password = $("#pw").value.trim(); save();
      runBusy(el, async () => { const r = await api("ping"); toast(T(`کنکشن درست ہے: ${r.page.name}`, `Connected: ${r.page.name}`)); });
    }
    else if (act === "link") {
      runBusy(el, async () => {
        const r = await linkPosts();
        toast(T(`${r.scanned} پوسٹس دیکھیں، ${r.found} نئی جڑیں · کل ${r.total} جڑی ہوئی`, `${r.scanned} posts checked, ${r.found} newly linked · ${r.total} linked in total`));
      });
    }
    else if (act === "export") {
      download(`muqabla-backup-${todayISO()}.json`, JSON.stringify(Object.assign({}, S, { password: "" }), null, 1), "application/json");
    }
    else if (act === "reset") {
      if (confirm(T(`"${C.title}" کے تمام کمنٹس، فیصلے اور جڑی پوسٹس صاف ہو جائیں گی (سوالات باقی رہیں گے)۔ یہ واپس نہیں آئیں گے اگر بیک اپ نہ ہو۔ جاری رکھیں؟`,
        `All comments, decisions and linked posts of "${C.title}" will be cleared (questions are kept). This cannot be undone without a backup. Continue?`))) {
        Object.assign(C, { posts: {}, comments: {}, fetchedAt: {}, merges: {}, names: {}, winner: null });
        save(); render(); toast(T("ڈیٹا صاف ہو گیا", "Data cleared"));
      }
    }
    // --- competitions ---
    else if (act === "comp-new") { ui.newForm = true; render(); }
    else if (act === "comp-new-cancel") { ui.newForm = false; render(); }
    else if (act === "comp-create") {
      const title = $("#n-title").value.trim();
      const start = $("#n-start").value.trim();
      const per = Math.max(1, Math.min(20, Number($("#n-per").value) || 1));
      if (!title) { toast(T("مقابلے کا نام لکھیں", "Enter a competition name"), true); return; }
      if (!/^\d{4}-\d{2}-\d{2}$/.test(start)) { toast(T("تاریخ اس طرح لکھیں: 2027-02-01", "Write the date like this: 2027-02-01"), true); return; }
      const c = newComp(title, start, per, []);
      S.comps[c.id] = c; ui.newForm = false; switchComp(c.id); ui.tab = "comps";
      toast(T("نیا مقابلہ بن گیا — اب سوالات ڈالیں", "Competition created — now add questions")); render();
    }
    else if (act === "comp-open") { switchComp(el.dataset.c); ui.tab = "questions"; toast(T(`"${C.title}" کھل گیا`, `Opened "${C.title}"`)); render(); }
    else if (act === "comp-del") {
      const c = S.comps[el.dataset.c];
      if (!c || Object.keys(S.comps).length < 2) return;
      if (confirm(T(`"${c.title}" اور اس کا سارا ڈیٹا (سوالات، کمنٹس، نتیجہ) ہمیشہ کے لیے حذف ہو جائے گا۔ پہلے بیک اپ لے لیں۔ حذف کریں؟`,
        `"${c.title}" and all its data (questions, comments, results) will be deleted permanently. Take a backup first. Delete?`))) {
        delete S.comps[c.id];
        if (S.activeId === c.id) switchComp(Object.keys(S.comps)[0]);
        save(); render(); toast(T("مقابلہ حذف ہو گیا", "Competition deleted"));
      }
    }
    else if (act === "comp-save") {
      const start = $("#e-start").value.trim();
      if (!/^\d{4}-\d{2}-\d{2}$/.test(start)) { toast(T("تاریخ اس طرح لکھیں: 2027-02-01", "Write the date like this: 2027-02-01"), true); return; }
      C.title = $("#e-title").value.trim() || C.title;
      C.startDate = start;
      C.perDay = Math.max(1, Math.min(20, Number($("#e-per").value) || 1));
      derive(); ui.resFrom = DAYS[0] || 1; ui.resTo = DAYS[DAYS.length - 1] || 1; ui.day = todayDay();
      save(); render(); toast(T("محفوظ ہو گیا", "Saved"));
    }
    // --- questions ---
    else if (act === "q-new") { ui.editQ = "new"; render(); $("#qform").scrollIntoView({ behavior: "smooth" }); }
    else if (act === "q-edit") { ui.editQ = qid; render(); $("#qform").scrollIntoView({ behavior: "smooth" }); }
    else if (act === "q-cancel") { ui.editQ = null; render(); }
    else if (act === "q-save") {
      const text = $("#f-q").value.trim();
      const options = [0, 1, 2, 3].map((i) => $("#f-o" + i).value.trim());
      while (options.length && !options[options.length - 1]) options.pop();
      const checked = document.querySelector('input[name="f-ans"]:checked');
      const answer = checked ? Number(checked.value) : 0;
      if (!text) { toast(T("سوال لکھیں", "Enter the question"), true); return; }
      if (options.length < 2 || options.some((o) => !o)) { toast(T("کم از کم دو آپشن لکھیں اور بیچ میں کوئی خالی نہ چھوڑیں", "Enter at least two options, with no empty ones in between"), true); return; }
      if (!answer || answer > options.length) { toast(T("درست آپشن کا دائرہ چنیں", "Select the correct option"), true); return; }
      if (el.dataset.q) {
        const q = C.questions.find((x) => x.id === Number(el.dataset.q));
        Object.assign(q, { q: text, options, answer });
      } else {
        C.questions.push({ id: nextQid(), q: text, options, answer });
      }
      ui.editQ = el.dataset.q ? null : "new";
      derive(); save(); render(); toast(T("سوال محفوظ ہو گیا", "Question saved"));
    }
    else if (act === "q-del") {
      const n = (C.comments[qid] || []).length;
      const msg = n ? T(`یہ سوال اور اس کے ${n} کمنٹس حذف کر دیے جائیں؟`, `Delete this question and its ${n} comments?`)
        : T("یہ سوال حذف کر دیا جائے؟", "Delete this question?");
      if (confirm(msg)) {
        C.questions = C.questions.filter((x) => x.id !== qid);
        delete C.comments[qid]; delete C.posts[qid]; delete C.fetchedAt[qid];
        if (ui.editQ === qid) ui.editQ = null;
        derive(); save(); render(); toast(T("سوال حذف ہو گیا", "Question deleted"));
      }
    }
    else if (act === "q-fb") {
      runBusy(el, async () => {
        const r = await importFromFacebook();
        toast(T(`${r.scanned} پوسٹس دیکھیں، ${r.added} نئے سوالات شامل ہوئے`, `${r.scanned} posts checked, ${r.added} questions added`) +
          (r.added ? T(" — اب ہر سوال کا درست جواب چنیں", " — now set each question's correct answer") : ""));
      });
    }
  });

  document.addEventListener("change", (e) => {
    const el = e.target;
    if (el.dataset.act === "from") { ui.resFrom = Number(el.value); if (ui.resTo < ui.resFrom) ui.resTo = ui.resFrom; render(); }
    else if (el.dataset.act === "to") { ui.resTo = Number(el.value); if (ui.resFrom > ui.resTo) ui.resFrom = ui.resTo; render(); }
    else if (el.dataset.act === "only") { ui.onlyEligible = el.checked; render(); }
    else if (el.id === "importFile" && el.files[0]) {
      el.files[0].text().then((t) => {
        const d = JSON.parse(t);
        const pw = S.password;
        if (d && d.comps) { S = d; }
        else if (d && typeof d.comments === "object") { // backup from the previous app version
          const c = seedComp(); ["posts", "comments", "fetchedAt", "merges", "names", "winner"].forEach((k) => { if (d[k]) c[k] = d[k]; });
          S.comps[c.id] = c; S.activeId = c.id;
        } else throw new Error();
        S.password = pw;
        switchComp(S.comps[S.activeId] ? S.activeId : Object.keys(S.comps)[0]);
        render(); toast(T("بیک اپ واپس آ گیا", "Backup restored"));
      }).catch(() => toast(T("یہ درست بیک اپ فائل نہیں", "This is not a valid backup file"), true));
      el.value = "";
    }
    else if (el.id === "qFile" && el.files[0]) {
      el.files[0].text().then((t) => {
        const qs = questionsFromJson(JSON.parse(t));
        const have = new Set(C.questions.map((q) => M.normalize(q.q)));
        let added = 0, noAns = 0;
        qs.forEach((x) => {
          if (have.has(M.normalize(x.q))) return;
          have.add(M.normalize(x.q));
          C.questions.push({ id: nextQid(), q: x.q, options: x.options, answer: x.answer });
          added++; if (!x.answer) noAns++;
        });
        derive(); save(); render();
        toast(T(`${added} سوالات شامل ہوئے`, `${added} questions added`) +
          (noAns ? T(` · ${noAns} کا درست جواب چننا باقی`, ` · ${noAns} still need a correct answer`) : ""), !!noAns);
      }).catch((err) => toast(err.message && err.message.length > 3 ? err.message : T("فائل پڑھی نہیں جا سکی", "Could not read the file"), true));
      el.value = "";
    }
  });

  function setLang(l) {
    lang = l === "en" ? "en" : "ur";
    try { localStorage.setItem(LANG_KEY, lang); } catch {}
    render();
  }

  // The announcement is written in the current interface language
  function copyAnnouncement() {
    const { qids, list } = computeResults(ui.resFrom, ui.resTo);
    const eligible = list.filter((p) => p.eligible);
    const winner = C.winner && C.winner.range === `${ui.resFrom}-${ui.resTo}` ? C.winner : null;
    const lines = [
      `🏆 ${C.title}`,
      T(`📅 دن ${ui.resFrom} تا دن ${ui.resTo} · ${qids.length} سوالات`, `📅 Day ${ui.resFrom} to day ${ui.resTo} · ${qids.length} questions`),
      "",
      T(`کل شرکاء: ${list.length}`, `Participants: ${list.length}`),
      T(`تمام سوالات کے درست جواب دینے والے: ${eligible.length}`, `All answers correct: ${eligible.length}`),
      "",
    ];
    if (winner) lines.push(T(`🎉 قرعہ اندازی میں کامیاب: ${winner.name}`, `🎉 Lucky draw winner: ${winner.name}`),
      T("مبارک ہو! انعام کے لیے پیج کو میسج کریں۔", "Congratulations! Please message the Page to claim the prize."), "");
    if (eligible.length) {
      lines.push(T("✅ تمام درست جوابات:", "✅ All answers correct:"));
      eligible.forEach((p, i) => lines.push(`${i + 1}. ${p.name}`));
      lines.push("");
    }
    const near = list.filter((p) => !p.eligible).slice(0, 10);
    if (near.length) {
      lines.push(T("🌟 نمایاں شرکاء:", "🌟 Notable participants:"));
      near.forEach((p) => lines.push(`• ${p.name} — ${p.correct}/${qids.length}`));
      lines.push("");
    }
    lines.push(T("شرکت کرنے والے تمام دوستوں کا شکریہ! 🌹", "Thank you to everyone who took part! 🌹"), "#مقیاس_الادب");
    const text = lines.join("\n");
    (navigator.clipboard ? navigator.clipboard.writeText(text) : Promise.reject())
      .then(() => toast(T("اعلان کاپی ہو گیا", "Announcement copied")))
      .catch(() => { prompt(T("کاپی کریں:", "Copy:"), text); });
  }

  function downloadCsv() {
    const { qids, list } = computeResults(ui.resFrom, ui.resTo);
    const mark = { correct: "1", wrong: "0", unclear: "?" };
    const head = lang === "en"
      ? ["Rank", "Name", "Correct", "Wrong", "To review", "Answered", "All correct", ...qids.map((id) => `D${QBY[id].day}-Q${QBY[id].n}`)]
      : ["درجہ", "نام", "درست", "غلط", "جانچ طلب", "شرکت", "تمام درست", ...qids.map((id) => `د${QBY[id].day}-س${QBY[id].n}`)];
    const rows = list.map((p) => [p.rank, p.name, p.correct, p.wrong, p.unclear, p.answered, p.eligible ? T("ہاں", "Yes") : "",
      ...qids.map((id) => mark[p.per[id]] || "")]);
    const csv = [head, ...rows].map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(",")).join("\r\n");
    download(`quiz-results-day-${ui.resFrom}-${ui.resTo}.csv`, "﻿" + csv, "text/csv");
  }

  function download(name, content, type) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([content], { type }));
    a.download = name; document.body.appendChild(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  }

  render();
})();
