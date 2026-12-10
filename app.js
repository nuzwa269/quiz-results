/* مقیاس الادب — مقابلہ نتیجہ ایپ (کئی مقابلے) */
(function () {
  const M = window.Matcher;
  const LETTERS = ["الف", "ب", "ج", "د"];
  const KEY = "mq-app-v2";
  const OLD_KEY = "mq-results-v1";

  // ---------- مددگار ----------
  const $ = (sel, el = document) => el.querySelector(sel);
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const todayISO = () => new Date().toISOString().slice(0, 10);
  const addDays = (iso, n) => new Date(new Date(iso + "T00:00:00Z").getTime() + n * 86400000).toISOString().slice(0, 10);

  let toastTimer;
  function toast(msg, err) {
    const t = $("#toast");
    t.textContent = msg; t.hidden = false; t.className = "toast" + (err ? " err" : "");
    clearTimeout(toastTimer); toastTimer = setTimeout(() => (t.hidden = true), err ? 5000 : 2500);
  }

  // ---------- ڈیٹا ----------
  function newComp(title, startDate, perDay, questions) {
    return { id: "c" + uid(), title, startDate, perDay, created: new Date().toISOString(),
      questions: questions || [], posts: {}, comments: {}, fetchedAt: {}, merges: {}, names: {}, winner: null };
  }

  // پہلا مقابلہ questions.js سے (اور پرانے ورژن کا ڈیٹا ساتھ)
  function seedComp() {
    const Q = (window.QUIZ && window.QUIZ.questions) || [];
    const c = newComp(window.QUIZ ? window.QUIZ.title : "پہلا مقابلہ", Q[0] ? Q[0].date : todayISO(), 3,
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
    catch { toast("محفوظ نہیں ہو سکا — براؤزر کی جگہ بھر گئی ہے؟", true); }
  }

  // سوالات کی ترتیب سے دن، نمبر اور تاریخ نکالنا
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

  // ---------- شرکاء اور نتیجہ ----------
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

  function judged(c, q) {
    const auto = q.answer ? M.judge(c.text, q) : { status: "unclear", picked: null, note: "اس سوال کا درست جواب ابھی نہیں چنا گیا" };
    return { status: c.override || auto.status, auto, manual: !!c.override };
  }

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
    qids.forEach((qid) => {
      firstByPerson(qid).out.forEach(({ c, j }, k) => {
        if (!people.has(k)) people.set(k, { key: k, name: C.names[k] || c.name || "(نام نہیں)", hasName: !!(C.names[k] || c.name), per: {}, correct: 0, wrong: 0, unclear: 0 });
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

  // ---------- فیس بک ----------
  async function api(action, params = {}) {
    if (!S.password) throw new Error("پہلے ترتیبات میں ایپ کا پاس ورڈ لکھیں");
    const qs = new URLSearchParams(Object.assign({ action }, params)).toString();
    let res;
    try { res = await fetch("/api/fb?" + qs, { headers: { "x-app-key": S.password } }); }
    catch { throw new Error("سرور سے رابطہ نہیں ہو سکا — انٹرنیٹ چیک کریں"); }
    const body = await res.json().catch(() => ({ error: "سرور کا جواب سمجھ نہیں آیا (کیا ایپ Vercel پر چل رہی ہے؟)" }));
    if (!res.ok || body.error) throw new Error(body.error || "HTTP " + res.status);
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

  // پوسٹ کے کیپشن سے سوال اور آپشن نکالنا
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
    if (!postId) throw new Error("اس سوال کی پوسٹ ابھی نہیں جڑی");
    const { comments, missingNames } = await api("comments", { post: postId });
    const old = C.comments[qid] || [];
    const byCid = Object.fromEntries(old.map((c) => [c.cid, c]));
    const merged = comments.map((c) => Object.assign({ src: "fb" }, c, { override: byCid[c.cid] ? byCid[c.cid].override : null }));
    old.filter((c) => c.src === "paste").forEach((c) => merged.push(c));
    C.comments[qid] = merged;
    C.fetchedAt[qid] = new Date().toISOString();
    save();
    return { count: comments.length, missingNames };
  }

  async function runBusy(btn, fn) {
    if (ui.busy) return;
    ui.busy = true;
    const label = btn ? btn.textContent : "";
    if (btn) { btn.disabled = true; btn.textContent = "انتظار کریں…"; }
    try { await fn(); }
    catch (e) { toast(e.message, true); }
    finally { ui.busy = false; if (btn) { btn.disabled = false; btn.textContent = label; } render(); }
  }

  function nextQid() {
    return C.questions.reduce((m, q) => Math.max(m, Number(q.id) || 0), 0) + 1;
  }

  // ---------- رینڈر ----------
  function render() {
    $("#title").textContent = C.title;
    const loaded = QS.filter((q) => hasData(q.id)).length;
    $("#sub").textContent = `${DAYS.length} دن · ${QS.length} سوالات · ${loaded} سوالات کا ڈیٹا درج`;
    document.querySelectorAll("#tabs button").forEach((b) => b.classList.toggle("on", b.dataset.tab === ui.tab));
    const v = $("#view");
    if (ui.tab === "questions") v.innerHTML = !QS.length ? viewNoQuestions() : ui.openQ ? viewQuestion(ui.openQ) : viewDay();
    if (ui.tab === "results") v.innerHTML = viewResults();
    if (ui.tab === "comps") v.innerHTML = viewComps();
    if (ui.tab === "settings") v.innerHTML = viewSettings();
  }

  function viewNoQuestions() {
    return `<div class="card empty">اس مقابلے میں ابھی کوئی سوال نہیں۔<br />
      <button class="btn" data-act="goto-comps" style="margin-top:8px">"مقابلے" میں جا کر سوالات ڈالیں</button></div>`;
  }

  function answerLine(q) {
    if (!q.answer) return `<div class="note" style="color:var(--warn)">⚠ درست جواب ابھی نہیں چنا — نیچے درست آپشن دبائیں</div>
      <div class="filters">${q.options.map((o, i) => `<button data-act="set-ans" data-q="${q.id}" data-i="${i + 1}">${LETTERS[i]}) ${esc(o)}</button>`).join("")}</div>`;
    return `<div>درست جواب: <span class="ans">${LETTERS[q.answer - 1]}) ${esc(q.options[q.answer - 1])}</span></div>`;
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
      const when = C.fetchedAt[q.id] ? new Date(C.fetchedAt[q.id]).toLocaleString("ur-PK", { dateStyle: "short", timeStyle: "short" }) : "";
      return `<div class="card">
        <div class="muted">سوال ${q.n} · نمبر ${q.id} · ${q.date}</div>
        <div class="qtext">${esc(q.q)}</div>
        ${answerLine(q)}
        <div class="stats">
          <span class="pill">${s.total} شرکاء</span>
          <span class="pill c">✓ ${s.correct}</span>
          <span class="pill w">✗ ${s.wrong}</span>
          ${s.unclear ? `<span class="pill u">؟ ${s.unclear} جانچ طلب</span>` : ""}
        </div>
        <div class="row">
          <button class="btn sm" data-act="open" data-q="${q.id}">کمنٹس / اندراج</button>
          ${linked ? `<button class="btn sm navy" data-act="fetch" data-q="${q.id}">فیس بک سے لائیں</button>` : `<span class="muted">پوسٹ فیس بک سے نہیں جڑی</span>`}
          ${when ? `<span class="muted">آخری بار: ${when}</span>` : ""}
        </div>
      </div>`;
    }).join("");
    return `<div class="days">${chips}</div>
      <div class="row" style="margin-bottom:8px">
        <div class="grow"><b>دن ${ui.day}</b> <span class="muted">${qs[0] ? qs[0].date : ""}</span></div>
        ${Object.keys(C.posts).length ? `<button class="btn sm navy" data-act="fetch-day">اس دن کے سب کمنٹس لائیں</button>` : ""}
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
      const icon = { correct: "✓", wrong: "✗", unclear: "؟", ignore: "–" }[shown];
      const dupe = dupes.has(c.cid);
      const note = c.override === "ignore" ? "نظرانداز" : dupe ? "دوسرا کمنٹ — صرف پہلا گنا جاتا ہے" :
        j.manual ? "دستی فیصلہ" : j.auto.note;
      return `<div class="cm ${dupe ? "dupe" : ""}">
        <button class="badge ${shown} ${j.manual ? "manual" : ""}" data-act="cycle" data-cid="${esc(c.cid)}" title="بدلنے کے لیے دبائیں">${icon}</button>
        <div class="grow">
          <div class="name">${esc(c.name || "(نام نہیں ملا)")}${c.src === "paste" ? ` <span class="muted">· پیسٹ</span>` : ""}${c.reply ? ` <span class="muted">· جوابی کمنٹ</span>` : ""}</div>
          <div class="text">${esc(c.text) || `<span class="muted">(خالی)</span>`}</div>
          ${note ? `<div class="note">${esc(note)}</div>` : ""}
        </div>
        ${c.src === "paste" ? `<button class="btn sm ghost" data-act="del" data-cid="${esc(c.cid)}">ہٹائیں</button>` : ""}
      </div>`;
    }).join("");
    const f = (id, label) => `<button class="${ui.filter === id ? "on" : ""}" data-act="filter" data-f="${id}">${label}</button>`;
    return `<button class="btn sm ghost" data-act="back">→ دن ${q.day} پر واپس</button>
      <div class="card" style="margin-top:10px">
        <div class="muted">دن ${q.day} · سوال ${q.n} · نمبر ${q.id}</div>
        <div class="qtext">${esc(q.q)}</div>
        <div class="muted">${q.options.map((o, i) => `${LETTERS[i]}) ${esc(o)}`).join(" &nbsp;·&nbsp; ")}</div>
        ${answerLine(q)}
        <div class="stats">
          <span class="pill">${s.total} شرکاء</span><span class="pill c">✓ ${s.correct}</span>
          <span class="pill w">✗ ${s.wrong}</span><span class="pill u">؟ ${s.unclear}</span>
        </div>
        ${C.posts[qid] ? `<button class="btn sm navy" data-act="fetch" data-q="${qid}">فیس بک سے کمنٹس لائیں / تازہ کریں</button>` : ""}
      </div>

      <div class="card">
        <h3>کمنٹس پیسٹ کریں</h3>
        <div class="help">فیس بک پوسٹ پر "All comments" چن کر کمنٹس کاپی کریں اور یہاں پیسٹ کریں۔ ہر کمنٹ کا نام اور جواب خود الگ ہو جائیں گے۔ "نام: جواب" کی صورت میں بھی لکھ سکتی ہیں۔</div>
        <textarea id="paste" rows="5" placeholder="یہاں پیسٹ کریں…"></textarea>
        <div class="row" style="margin-top:6px"><button class="btn sm" data-act="paste" data-q="${qid}">فہرست میں شامل کریں</button></div>
      </div>

      <div class="card">
        <div class="row"><h3 class="grow">کمنٹس (${all.length})</h3></div>
        <div class="help">نشان کو دبانے سے ترتیب سے بدلتا ہے: درست ← غلط ← نظرانداز ← خودکار۔ پیلا "؟" والا کمنٹ آپ کے فیصلے کا منتظر ہے۔</div>
        <div class="filters">${f("all", "سب")}${f("correct", "درست")}${f("wrong", "غلط")}${f("unclear", "جانچ طلب")}${f("ignore", "نظرانداز")}</div>
        ${rows || `<div class="empty">کوئی کمنٹ نہیں</div>`}
      </div>`;
  }

  function viewResults() {
    if (!QS.length) return viewNoQuestions();
    const { qids, list } = computeResults(ui.resFrom, ui.resTo);
    const eligible = list.filter((p) => p.eligible);
    const shown = ui.onlyEligible ? eligible : list;
    const pendingUnclear = list.reduce((n, p) => n + p.unclear, 0);
    const noAnswer = QS.filter((q) => q.day >= ui.resFrom && q.day <= ui.resTo && !q.answer && hasData(q.id)).length;
    const opt = (sel) => DAYS.map((d) => `<option value="${d}" ${d === sel ? "selected" : ""}>دن ${d}</option>`).join("");
    const medal = (r) => (r === 1 ? "🥇" : r === 2 ? "🥈" : r === 3 ? "🥉" : "");
    const rows = shown.map((p) => {
      const open = ui.expanded === p.key;
      const grid = open ? `<div class="grid">${qids.map((id) => `<div class="cell ${p.per[id] || ""}" title="${esc(QBY[id].q)}">${QBY[id].day}.${QBY[id].n}</div>`).join("")}</div>
        <div class="row" style="margin-top:8px">
          <button class="btn sm ghost" data-act="rename" data-k="${esc(p.key)}">نام درست کریں</button>
          <select id="merge-${esc(p.key)}" style="width:auto;flex:1;min-width:140px"><option value="">— اس شخص کو کسی اور میں ضم کریں —</option>
            ${list.filter((o) => o.key !== p.key).map((o) => `<option value="${esc(o.key)}">${esc(o.name)}</option>`).join("")}</select>
          <button class="btn sm gold" data-act="merge" data-k="${esc(p.key)}">ضم کریں</button>
        </div>` : "";
      return `<div class="card">
        <div class="rank" data-act="expand" data-k="${esc(p.key)}">
          <div class="pos">${medal(p.rank) || `<span>${p.rank}</span>`}</div>
          <div class="grow"><div class="nm">${esc(p.name)} ${p.eligible ? "🏆" : ""}</div>
            <div class="muted">${p.answered} سوالات میں شرکت · ✗ ${p.wrong}${p.unclear ? ` · ؟ ${p.unclear}` : ""}</div></div>
          <div class="score">${p.correct}/${qids.length}</div>
        </div>${grid}
      </div>`;
    }).join("");
    const winner = C.winner && C.winner.range === `${ui.resFrom}-${ui.resTo}` ? C.winner : null;
    return `<div class="card">
        <div class="row">
          <div class="grow"><label class="lbl">سے</label><select data-act="from">${opt(ui.resFrom)}</select></div>
          <div class="grow"><label class="lbl">تک</label><select data-act="to">${opt(ui.resTo)}</select></div>
        </div>
        <div class="muted" style="margin-top:6px">اس دورانیے میں ${qids.length} سوالات کا ڈیٹا درج ہے · کل ${list.length} شرکاء · ${eligible.length} کے تمام جواب درست</div>
        ${noAnswer ? `<div class="note" style="color:var(--warn);font-size:12.5px">${noAnswer} سوالات کا درست جواب ابھی نہیں چنا، اس لیے وہ نتیجے میں شامل نہیں۔</div>` : ""}
        ${pendingUnclear ? `<div class="note" style="color:var(--warn);font-size:12.5px">ابھی ${pendingUnclear} جوابات جانچ طلب (؟) ہیں — حتمی نتیجے سے پہلے انہیں "سوالات" میں دیکھ لیں۔</div>` : ""}
        <hr class="sep" />
        <label class="row" style="gap:6px"><input type="checkbox" data-act="only" ${ui.onlyEligible ? "checked" : ""} /> صرف تمام درست جواب والے</label>
        <div class="row" style="margin-top:6px">
          <button class="btn sm gold" data-act="draw" ${eligible.length ? "" : "disabled"}>🎲 قرعہ اندازی</button>
          <button class="btn sm navy" data-act="copy">📋 اعلان کاپی کریں</button>
          <button class="btn sm ghost" data-act="csv">⬇ Excel (CSV)</button>
        </div>
        ${winner ? `<div class="winner">🎉 ${esc(winner.name)}<div class="muted">قرعہ اندازی: ${new Date(winner.at).toLocaleString("ur-PK")}</div></div>` : ""}
      </div>
      ${rows || `<div class="empty">ابھی کوئی نتیجہ نہیں — پہلے سوالات کے کمنٹس درج کریں۔</div>`}`;
  }

  function questionForm(q) {
    const opts = q ? q.options.slice() : ["", "", ""];
    while (opts.length < 4) opts.push("");
    return `<div class="card" id="qform">
      <h3>${q ? `سوال نمبر ${q.id} میں تبدیلی` : "نیا سوال"}</h3>
      <label class="lbl">سوال</label>
      <textarea id="f-q" rows="2">${esc(q ? q.q : "")}</textarea>
      <div class="help">آپشن لکھیں اور درست آپشن کے سامنے والا دائرہ چنیں (چوتھا آپشن اختیاری ہے)</div>
      ${opts.map((o, i) => `<div class="row" style="margin-top:4px">
        <input type="radio" name="f-ans" value="${i + 1}" ${q && q.answer === i + 1 ? "checked" : ""} />
        <b style="width:28px">${LETTERS[i]}</b>
        <input type="text" class="grow" id="f-o${i}" value="${esc(o)}" style="width:auto" />
      </div>`).join("")}
      <div class="row" style="margin-top:8px">
        <button class="btn sm" data-act="q-save" data-q="${q ? q.id : ""}">محفوظ کریں</button>
        <button class="btn sm ghost" data-act="q-cancel">منسوخ</button>
      </div>
    </div>`;
  }

  function viewComps() {
    const comps = Object.values(S.comps).sort((a, b) => (b.created || "").localeCompare(a.created || ""));
    const list = comps.map((c) => {
      const active = c.id === S.activeId;
      return `<div class="cm">
        <div class="grow"><div class="name">${esc(c.title)} ${active ? `<span class="pill c">موجودہ</span>` : ""}</div>
          <div class="muted">${c.questions.length} سوالات · آغاز ${esc(c.startDate || "")} · روزانہ ${c.perDay} سوال</div></div>
        ${active ? "" : `<button class="btn sm" data-act="comp-open" data-c="${c.id}">کھولیں</button>`}
        ${comps.length > 1 ? `<button class="btn sm ghost" data-act="comp-del" data-c="${c.id}">حذف</button>` : ""}
      </div>`;
    }).join("");

    const newForm = ui.newForm ? `<div class="card">
      <h3>نیا مقابلہ</h3>
      <label class="lbl">نام</label><input type="text" id="n-title" placeholder="مثلاً: سیرت النبی ﷺ مقابلہ — فروری" />
      <div class="row">
        <div class="grow"><label class="lbl">آغاز کی تاریخ</label><input type="text" id="n-start" value="${todayISO()}" placeholder="YYYY-MM-DD" /></div>
        <div class="grow"><label class="lbl">روزانہ سوالات</label><input type="number" id="n-per" value="3" min="1" max="20" /></div>
      </div>
      <div class="row" style="margin-top:8px">
        <button class="btn sm" data-act="comp-create">بنائیں</button>
        <button class="btn sm ghost" data-act="comp-new-cancel">منسوخ</button>
      </div>
    </div>` : "";

    const qrows = QS.map((q) => `<div class="cm">
      <div class="grow">
        <div class="muted">نمبر ${q.id} · دن ${q.day} · سوال ${q.n}${C.posts[q.id] ? " · 🔗 پوسٹ جڑی ہوئی" : ""}</div>
        <div class="text"><b>${esc(q.q)}</b></div>
        <div class="muted">${q.options.map((o, i) => `${i + 1 === q.answer ? "✓ " : ""}${LETTERS[i]}) ${esc(o)}`).join(" · ")}</div>
        ${q.answer ? "" : `<div class="note">⚠ درست جواب نہیں چنا</div>`}
      </div>
      <div class="row" style="flex-direction:column;gap:4px">
        <button class="btn sm ghost" data-act="q-edit" data-q="${q.id}">ترمیم</button>
        <button class="btn sm ghost" data-act="q-del" data-q="${q.id}">حذف</button>
      </div>
    </div>`).join("");

    return `<div class="card">
        <div class="row"><h3 class="grow">تمام مقابلے</h3>
          ${ui.newForm ? "" : `<button class="btn sm gold" data-act="comp-new">＋ نیا مقابلہ</button>`}</div>
        ${list}
      </div>
      ${newForm}

      <div class="card">
        <h3>موجودہ مقابلہ: ${esc(C.title)}</h3>
        <label class="lbl">نام</label><input type="text" id="e-title" value="${esc(C.title)}" />
        <div class="row">
          <div class="grow"><label class="lbl">آغاز کی تاریخ</label><input type="text" id="e-start" value="${esc(C.startDate || "")}" placeholder="YYYY-MM-DD" /></div>
          <div class="grow"><label class="lbl">روزانہ سوالات</label><input type="number" id="e-per" value="${C.perDay}" min="1" max="20" /></div>
        </div>
        <div class="row" style="margin-top:8px"><button class="btn sm" data-act="comp-save">تبدیلیاں محفوظ کریں</button></div>
        <div class="help">سوالات اسی ترتیب سے دنوں میں بٹتے ہیں جس ترتیب سے نیچے فہرست میں ہیں۔</div>
      </div>

      <div class="card">
        <h3>سوالات ڈالیں</h3>
        <div class="row">
          <button class="btn sm" data-act="q-new">＋ ایک سوال لکھیں</button>
          <button class="btn sm navy" data-act="q-fb">فیس بک کی پوسٹس سے لیں</button>
          <label class="btn sm gold" style="display:inline-block">⬆ فائل سے (JSON)<input type="file" id="qFile" accept=".json,application/json" hidden /></label>
        </div>
        <div class="help">"فیس بک کی پوسٹس سے لیں" آغاز کی تاریخ کے بعد کی پوسٹس میں سے سوال اور آپشن (الف) ب) ج)) خود نکال لیتا ہے۔ اس کے بعد ہر سوال کا درست جواب چننا ہو گا۔</div>
      </div>
      ${ui.editQ === "new" ? questionForm(null) : ""}
      ${ui.editQ && ui.editQ !== "new" && QBY[ui.editQ] ? questionForm(QBY[ui.editQ]) : ""}

      <div class="card">
        <h3>سوالات کی فہرست (${QS.length})</h3>
        ${qrows || `<div class="empty">ابھی کوئی سوال نہیں</div>`}
      </div>`;
  }

  function viewSettings() {
    const linked = Object.keys(C.posts).length;
    return `<div class="card">
        <h3>فیس بک سے خودکار کمنٹس</h3>
        <label class="lbl">ایپ کا پاس ورڈ</label>
        <input type="password" id="pw" value="${esc(S.password)}" placeholder="وہی پاس ورڈ جو Vercel میں APP_PASSWORD رکھا" />
        <div class="row" style="margin-top:8px">
          <button class="btn sm" data-act="savepw">محفوظ کریں اور کنکشن جانچیں</button>
        </div>
        <hr class="sep" />
        <div class="muted">موجودہ مقابلہ: ${esc(C.title)} · ${linked} / ${QS.length} سوالات کی پوسٹس جڑی ہوئی ہیں</div>
        <div class="row" style="margin-top:6px">
          <button class="btn sm navy" data-act="link">پیج کی پوسٹس تلاش کر کے جوڑیں</button>
          <button class="btn sm navy" data-act="fetch-all" ${linked ? "" : "disabled"}>تمام جڑی پوسٹس کے کمنٹس لائیں</button>
        </div>
        <div class="help" style="margin-top:6px">ایپ پیج کی پوسٹس میں سوال کا متن ڈھونڈ کر خود پہچان لیتی ہے کہ کون سی پوسٹ کس سوال کی ہے۔</div>
      </div>

      <div class="card">
        <h3>بیک اپ</h3>
        <div class="help">ڈیٹا اسی براؤزر میں محفوظ رہتا ہے۔ موبائل اور کمپیوٹر کا ڈیٹا الگ الگ ہوتا ہے۔ دستی فیصلے، پیسٹ کیا ڈیٹا اور خود ڈالے گئے سوالات دوسرے آلے پر لے جانے کے لیے بیک اپ فائل استعمال کریں۔ بیک اپ میں تمام مقابلے شامل ہوتے ہیں۔</div>
        <div class="row" style="margin-top:6px">
          <button class="btn sm" data-act="export">⬇ بیک اپ فائل</button>
          <label class="btn sm gold" style="display:inline-block">⬆ بیک اپ واپس لائیں<input type="file" id="importFile" accept=".json,application/json" hidden /></label>
          <button class="btn sm danger" data-act="reset">اس مقابلے کے کمنٹس صاف کریں</button>
        </div>
      </div>

      <div class="card help">
        <h3>طریقۂ کار</h3>
        <ol>
          <li>نیا مقابلہ ہو تو "مقابلے" میں "＋ نیا مقابلہ" بنائیں اور سوالات ڈالیں۔</li>
          <li>"ترتیبات" میں پاس ورڈ لکھ کر "پوسٹس تلاش کر کے جوڑیں" دبائیں۔</li>
          <li>"تمام جڑی پوسٹس کے کمنٹس لائیں" دبائیں — ہر جواب خود درست ✓، غلط ✗ یا جانچ طلب ؟ میں بٹ جائے گا۔</li>
          <li>"سوالات" میں پیلے ؟ والے کمنٹس دیکھ کر نشان دبا کر فیصلہ کریں۔</li>
          <li>"نتیجہ" میں ایک ہی شخص کے دو نام ہوں تو انہیں ضم کریں، پھر قرعہ اندازی کریں اور اعلان کاپی کریں۔</li>
        </ol>
        فیس بک کا کنکشن نہ ہو تو ہر سوال میں کمنٹس کاپی کر کے پیسٹ بھی کیے جا سکتے ہیں۔
      </div>`;
  }

  // ---------- سوالات فائل سے ----------
  function questionsFromJson(d) {
    const arr = Array.isArray(d) ? d : d && Array.isArray(d.questions) ? d.questions : null;
    if (!arr) throw new Error("فائل میں سوالات نہیں ملے");
    const out = arr.map((x) => ({
      q: String(x.q || x.question || "").trim(),
      options: (x.options || x.o || []).map((o) => String(o).trim()).filter(Boolean).slice(0, 4),
      answer: Number(x.answer) || 0,
    })).filter((x) => x.q && x.options.length >= 2);
    out.forEach((x) => { if (x.answer < 0 || x.answer > x.options.length) x.answer = 0; });
    if (!out.length) throw new Error("فائل میں کوئی درست سوال نہیں ملا");
    return out;
  }

  // ---------- عمل ----------
  document.addEventListener("click", (e) => {
    const tabBtn = e.target.closest("#tabs button");
    if (tabBtn) { ui.tab = tabBtn.dataset.tab; render(); window.scrollTo(0, 0); return; }
    const el = e.target.closest("[data-act]");
    if (!el || el.tagName === "SELECT" || (el.tagName === "INPUT" && el.type === "checkbox")) return;
    const act = el.dataset.act;
    const qid = Number(el.dataset.q || ui.openQ);

    if (act === "day") { ui.day = Number(el.dataset.day); render(); }
    else if (act === "goto-comps") { ui.tab = "comps"; render(); }
    else if (act === "open") { ui.openQ = qid; ui.filter = "all"; render(); window.scrollTo(0, 0); }
    else if (act === "back") { ui.openQ = null; render(); }
    else if (act === "filter") { ui.filter = el.dataset.f; render(); }
    else if (act === "set-ans") {
      const q = C.questions.find((x) => x.id === qid);
      if (q) { q.answer = Number(el.dataset.i); derive(); save(); toast("درست جواب محفوظ ہو گیا"); render(); }
    }
    else if (act === "fetch") {
      runBusy(el, async () => {
        const r = await fetchComments(qid);
        toast(`${r.count} کمنٹس آ گئے` + (r.missingNames ? ` — ${r.missingNames} کے نام فیس بک نے نہیں دیے` : ""), !!r.missingNames);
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
        toast(`${ids.length - failed} پوسٹس سے ${total} کمنٹس آ گئے` + (missing ? ` · ${missing} بغیر نام` : "") + (failed ? ` · ${failed} ناکام` : ""), !!(missing || failed));
      });
    }
    else if (act === "paste") {
      const entries = M.parsePasted($("#paste").value);
      if (!entries.length) { toast("کوئی کمنٹ نہیں ملا", true); return; }
      const base = Date.now();
      C.comments[qid] = (C.comments[qid] || []).concat(entries.map((en, i) => ({
        cid: "p-" + uid(), uid: null, name: en.name, text: en.text, src: "paste",
        time: new Date(base + i).toISOString(), override: null,
      })));
      save(); toast(`${entries.length} کمنٹس شامل ہو گئے`); render();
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
      const v = prompt("درست نام لکھیں", cur ? cur.name : "");
      if (v && v.trim()) { C.names[k] = v.trim(); save(); render(); }
    }
    else if (act === "merge") {
      const k = el.dataset.k;
      const target = document.getElementById("merge-" + k).value;
      if (!target) { toast("پہلے فہرست سے وہ نام چنیں جس میں ضم کرنا ہے", true); return; }
      C.merges[k] = target; ui.expanded = target; save(); toast("دونوں نام ایک کر دیے گئے"); render();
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
      runBusy(el, async () => { const r = await api("ping"); toast(`کنکشن درست ہے: ${r.page.name}`); });
    }
    else if (act === "link") {
      runBusy(el, async () => { const r = await linkPosts(); toast(`${r.scanned} پوسٹس دیکھیں، ${r.found} نئی جڑیں · کل ${r.total} جڑی ہوئی`); });
    }
    else if (act === "export") {
      download(`muqabla-backup-${todayISO()}.json`, JSON.stringify(Object.assign({}, S, { password: "" }), null, 1), "application/json");
    }
    else if (act === "reset") {
      if (confirm(`"${C.title}" کے تمام کمنٹس، فیصلے اور جڑی پوسٹس صاف ہو جائیں گی (سوالات باقی رہیں گے)۔ یہ واپس نہیں آئیں گے اگر بیک اپ نہ ہو۔ جاری رکھیں؟`)) {
        Object.assign(C, { posts: {}, comments: {}, fetchedAt: {}, merges: {}, names: {}, winner: null });
        save(); render(); toast("ڈیٹا صاف ہو گیا");
      }
    }
    // --- مقابلے ---
    else if (act === "comp-new") { ui.newForm = true; render(); }
    else if (act === "comp-new-cancel") { ui.newForm = false; render(); }
    else if (act === "comp-create") {
      const title = $("#n-title").value.trim();
      const start = $("#n-start").value.trim();
      const per = Math.max(1, Math.min(20, Number($("#n-per").value) || 1));
      if (!title) { toast("مقابلے کا نام لکھیں", true); return; }
      if (!/^\d{4}-\d{2}-\d{2}$/.test(start)) { toast("تاریخ اس طرح لکھیں: 2027-02-01", true); return; }
      const c = newComp(title, start, per, []);
      S.comps[c.id] = c; ui.newForm = false; switchComp(c.id); ui.tab = "comps";
      toast("نیا مقابلہ بن گیا — اب سوالات ڈالیں"); render();
    }
    else if (act === "comp-open") { switchComp(el.dataset.c); ui.tab = "questions"; toast(`"${C.title}" کھل گیا`); render(); }
    else if (act === "comp-del") {
      const c = S.comps[el.dataset.c];
      if (!c || Object.keys(S.comps).length < 2) return;
      if (confirm(`"${c.title}" اور اس کا سارا ڈیٹا (سوالات، کمنٹس، نتیجہ) ہمیشہ کے لیے حذف ہو جائے گا۔ پہلے بیک اپ لے لیں۔ حذف کریں؟`)) {
        delete S.comps[c.id];
        if (S.activeId === c.id) switchComp(Object.keys(S.comps)[0]);
        save(); render(); toast("مقابلہ حذف ہو گیا");
      }
    }
    else if (act === "comp-save") {
      const start = $("#e-start").value.trim();
      if (!/^\d{4}-\d{2}-\d{2}$/.test(start)) { toast("تاریخ اس طرح لکھیں: 2027-02-01", true); return; }
      C.title = $("#e-title").value.trim() || C.title;
      C.startDate = start;
      C.perDay = Math.max(1, Math.min(20, Number($("#e-per").value) || 1));
      derive(); ui.resFrom = DAYS[0] || 1; ui.resTo = DAYS[DAYS.length - 1] || 1; ui.day = todayDay();
      save(); render(); toast("محفوظ ہو گیا");
    }
    // --- سوالات ---
    else if (act === "q-new") { ui.editQ = "new"; render(); $("#qform").scrollIntoView({ behavior: "smooth" }); }
    else if (act === "q-edit") { ui.editQ = qid; render(); $("#qform").scrollIntoView({ behavior: "smooth" }); }
    else if (act === "q-cancel") { ui.editQ = null; render(); }
    else if (act === "q-save") {
      const text = $("#f-q").value.trim();
      const options = [0, 1, 2, 3].map((i) => $("#f-o" + i).value.trim());
      while (options.length && !options[options.length - 1]) options.pop();
      const checked = document.querySelector('input[name="f-ans"]:checked');
      const answer = checked ? Number(checked.value) : 0;
      if (!text) { toast("سوال لکھیں", true); return; }
      if (options.length < 2 || options.some((o) => !o)) { toast("کم از کم دو آپشن لکھیں اور بیچ میں کوئی خالی نہ چھوڑیں", true); return; }
      if (!answer || answer > options.length) { toast("درست آپشن کا دائرہ چنیں", true); return; }
      if (el.dataset.q) {
        const q = C.questions.find((x) => x.id === Number(el.dataset.q));
        Object.assign(q, { q: text, options, answer });
      } else {
        C.questions.push({ id: nextQid(), q: text, options, answer });
      }
      ui.editQ = el.dataset.q ? null : "new";
      derive(); save(); render(); toast("سوال محفوظ ہو گیا");
    }
    else if (act === "q-del") {
      const q = QBY[qid];
      const n = (C.comments[qid] || []).length;
      if (confirm(`یہ سوال${n ? ` اور اس کے ${n} کمنٹس` : ""} حذف کر دیے جائیں؟`)) {
        C.questions = C.questions.filter((x) => x.id !== qid);
        delete C.comments[qid]; delete C.posts[qid]; delete C.fetchedAt[qid];
        if (ui.editQ === qid) ui.editQ = null;
        derive(); save(); render(); toast(`"${q.q.slice(0, 30)}…" حذف ہو گیا`);
      }
    }
    else if (act === "q-fb") {
      runBusy(el, async () => {
        const r = await importFromFacebook();
        toast(`${r.scanned} پوسٹس دیکھیں، ${r.added} نئے سوالات شامل ہوئے` + (r.added ? " — اب ہر سوال کا درست جواب چنیں" : ""));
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
        else if (d && typeof d.comments === "object") { // پرانے ورژن کا بیک اپ
          const c = seedComp(); ["posts", "comments", "fetchedAt", "merges", "names", "winner"].forEach((k) => { if (d[k]) c[k] = d[k]; });
          S.comps[c.id] = c; S.activeId = c.id;
        } else throw new Error();
        S.password = pw;
        switchComp(S.comps[S.activeId] ? S.activeId : Object.keys(S.comps)[0]);
        render(); toast("بیک اپ واپس آ گیا");
      }).catch(() => toast("یہ درست بیک اپ فائل نہیں", true));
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
        toast(`${added} سوالات شامل ہوئے` + (noAns ? ` · ${noAns} کا درست جواب چننا باقی` : ""), !!noAns);
      }).catch((err) => toast(err.message && err.message.length > 3 ? err.message : "فائل پڑھی نہیں جا سکی", true));
      el.value = "";
    }
  });

  function copyAnnouncement() {
    const { qids, list } = computeResults(ui.resFrom, ui.resTo);
    const eligible = list.filter((p) => p.eligible);
    const winner = C.winner && C.winner.range === `${ui.resFrom}-${ui.resTo}` ? C.winner : null;
    const lines = [
      `🏆 ${C.title}`,
      `📅 دن ${ui.resFrom} تا دن ${ui.resTo} · ${qids.length} سوالات`,
      "",
      `کل شرکاء: ${list.length}`,
      `تمام سوالات کے درست جواب دینے والے: ${eligible.length}`,
      "",
    ];
    if (winner) lines.push(`🎉 قرعہ اندازی میں کامیاب: ${winner.name}`, "مبارک ہو! انعام کے لیے پیج کو میسج کریں۔", "");
    if (eligible.length) {
      lines.push("✅ تمام درست جوابات:");
      eligible.forEach((p, i) => lines.push(`${i + 1}. ${p.name}`));
      lines.push("");
    }
    const near = list.filter((p) => !p.eligible).slice(0, 10);
    if (near.length) {
      lines.push("🌟 نمایاں شرکاء:");
      near.forEach((p) => lines.push(`• ${p.name} — ${p.correct}/${qids.length}`));
      lines.push("");
    }
    lines.push("شرکت کرنے والے تمام دوستوں کا شکریہ! 🌹", "#مقیاس_الادب");
    const text = lines.join("\n");
    (navigator.clipboard ? navigator.clipboard.writeText(text) : Promise.reject())
      .then(() => toast("اعلان کاپی ہو گیا"))
      .catch(() => { prompt("کاپی کریں:", text); });
  }

  function downloadCsv() {
    const { qids, list } = computeResults(ui.resFrom, ui.resTo);
    const mark = { correct: "1", wrong: "0", unclear: "?" };
    const head = ["درجہ", "نام", "درست", "غلط", "جانچ طلب", "شرکت", "تمام درست", ...qids.map((id) => `د${QBY[id].day}-س${QBY[id].n}`)];
    const rows = list.map((p) => [p.rank, p.name, p.correct, p.wrong, p.unclear, p.answered, p.eligible ? "ہاں" : "",
      ...qids.map((id) => mark[p.per[id]] || "")]);
    const csv = [head, ...rows].map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(",")).join("\r\n");
    download(`muqabla-natija-din-${ui.resFrom}-${ui.resTo}.csv`, "﻿" + csv, "text/csv");
  }

  function download(name, content, type) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([content], { type }));
    a.download = name; document.body.appendChild(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  }

  render();
})();
