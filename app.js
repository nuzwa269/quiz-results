/* مقیاس الادب — مقابلہ نتیجہ ایپ */
(function () {
  const QUIZ = window.QUIZ;
  const M = window.Matcher;
  const QS = QUIZ.questions;
  const QBY = Object.fromEntries(QS.map((q) => [q.id, q]));
  const DAYS = [...new Set(QS.map((q) => q.day))].sort((a, b) => a - b);
  const LETTERS = ["الف", "ب", "ج", "د"];
  const KEY = "mq-results-v1";

  // ---------- ڈیٹا ----------
  function blank() {
    return { password: "", posts: {}, comments: {}, fetchedAt: {}, merges: {}, names: {}, winner: null };
  }
  let S = load();
  function load() {
    try { return Object.assign(blank(), JSON.parse(localStorage.getItem(KEY) || "{}")); }
    catch { return blank(); }
  }
  function save() {
    nameIndex = null;
    try { localStorage.setItem(KEY, JSON.stringify(S)); }
    catch { toast("محفوظ نہیں ہو سکا — براؤزر کی جگہ بھر گئی ہے؟", true); }
  }

  const ui = { tab: "questions", day: todayDay(), openQ: null, filter: "all", resFrom: DAYS[0], resTo: DAYS[DAYS.length - 1],
    onlyEligible: false, expanded: null, busy: false };

  function todayDay() {
    const today = new Date().toISOString().slice(0, 10);
    const q = [...QS].reverse().find((x) => x.date <= today);
    return q ? q.day : DAYS[0];
  }

  // ---------- مددگار ----------
  const $ = (sel, el = document) => el.querySelector(sel);
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const urNum = (n) => String(n);

  let toastTimer;
  function toast(msg, err) {
    const t = $("#toast");
    t.textContent = msg; t.hidden = false; t.className = "toast" + (err ? " err" : "");
    clearTimeout(toastTimer); toastTimer = setTimeout(() => (t.hidden = true), err ? 5000 : 2500);
  }

  // پیسٹ کیے گئے نام کو اسی نام کے فیس بک والے شخص سے خود جوڑ دیں
  let nameIndex = null;
  function fbKeyForName(name) {
    if (!nameIndex) {
      nameIndex = {};
      Object.values(S.comments).forEach((list) => list.forEach((c) => {
        if (c.uid && c.name) nameIndex[M.normalize(c.name)] = "fb:" + c.uid;
      }));
    }
    return nameIndex[M.normalize(name)];
  }
  function personKey(c) {
    const k = c.uid ? "fb:" + c.uid : fbKeyForName(c.name) || "n:" + M.normalize(c.name);
    return resolveMerge(k);
  }
  function resolveMerge(k) {
    let seen = 0;
    while (S.merges[k] && seen++ < 20) k = S.merges[k];
    return k;
  }

  // کمنٹ کی حتمی حالت: دستی فیصلہ یا خودکار
  function judged(c, q) {
    const auto = M.judge(c.text, q);
    const status = c.override || auto.status;
    return { status, auto, manual: !!c.override };
  }

  // ہر سوال پر ہر شخص کا پہلا (نظرانداز نہ کیا گیا) کمنٹ
  function firstByPerson(qid) {
    const q = QBY[qid];
    const list = (S.comments[qid] || []).slice().sort((a, b) => (a.time || "").localeCompare(b.time || ""));
    const out = new Map();
    const dupes = new Set();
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

  function hasData(qid) { return (S.comments[qid] || []).length > 0; }

  function computeResults(fromDay, toDay) {
    const qids = QS.filter((q) => q.day >= fromDay && q.day <= toDay && hasData(q.id)).map((q) => q.id);
    const people = new Map();
    qids.forEach((qid) => {
      firstByPerson(qid).out.forEach(({ c, j }, k) => {
        if (!people.has(k)) people.set(k, { key: k, name: S.names[k] || c.name || "(نام نہیں)", hasName: !!(S.names[k] || c.name), per: {}, correct: 0, wrong: 0, unclear: 0 });
        const p = people.get(k);
        if (!S.names[k] && !p.hasName && c.name) { p.name = c.name; p.hasName = true; }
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

  async function linkPosts() {
    const first = QS[0].date;
    const since = new Date(new Date(first).getTime() - 2 * 86400000).toISOString().slice(0, 10);
    const { posts } = await api("posts", { since });
    let n = 0;
    posts.forEach((p) => {
      const q = M.findQuestionForPost(p.message, QS);
      if (q && !S.posts[q.id]) { S.posts[q.id] = p.id; n++; }
    });
    save();
    return { found: n, total: Object.keys(S.posts).length, scanned: posts.length };
  }

  async function fetchComments(qid) {
    const postId = S.posts[qid];
    if (!postId) throw new Error("اس سوال کی پوسٹ ابھی نہیں جڑی");
    const { comments, missingNames } = await api("comments", { post: postId });
    const old = S.comments[qid] || [];
    const byCid = Object.fromEntries(old.map((c) => [c.cid, c]));
    const merged = comments.map((c) => Object.assign({ src: "fb" }, c, { override: byCid[c.cid] ? byCid[c.cid].override : null }));
    // پیسٹ سے آئے کمنٹس برقرار رکھیں
    old.filter((c) => c.src === "paste").forEach((c) => merged.push(c));
    S.comments[qid] = merged;
    S.fetchedAt[qid] = new Date().toISOString();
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

  // ---------- رینڈر ----------
  function render() {
    $("#title").textContent = QUIZ.title;
    const loaded = QS.filter((q) => hasData(q.id)).length;
    $("#sub").textContent = `${DAYS.length} دن · ${QS.length} سوالات · ${loaded} سوالات کا ڈیٹا درج`;
    document.querySelectorAll("#tabs button").forEach((b) => b.classList.toggle("on", b.dataset.tab === ui.tab));
    const v = $("#view");
    if (ui.tab === "questions") v.innerHTML = ui.openQ ? viewQuestion(ui.openQ) : viewDay();
    if (ui.tab === "results") v.innerHTML = viewResults();
    if (ui.tab === "settings") v.innerHTML = viewSettings();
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
      const linked = !!S.posts[q.id];
      const when = S.fetchedAt[q.id] ? new Date(S.fetchedAt[q.id]).toLocaleString("ur-PK", { dateStyle: "short", timeStyle: "short" }) : "";
      return `<div class="card">
        <div class="muted">سوال ${q.n} · نمبر ${q.id} · ${q.date}</div>
        <div class="qtext">${esc(q.q)}</div>
        <div>درست جواب: <span class="ans">${LETTERS[q.answer - 1]}) ${esc(q.options[q.answer - 1])}</span></div>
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
        ${Object.keys(S.posts).length ? `<button class="btn sm navy" data-act="fetch-day">اس دن کے سب کمنٹس لائیں</button>` : ""}
      </div>${cards}`;
  }

  function viewQuestion(qid) {
    const q = QBY[qid];
    const { dupes } = firstByPerson(qid);
    const all = (S.comments[qid] || []).slice().sort((a, b) => (a.time || "").localeCompare(b.time || ""));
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
        <div>درست جواب: <span class="ans">${LETTERS[q.answer - 1]}) ${esc(q.options[q.answer - 1])}</span></div>
        <div class="stats">
          <span class="pill">${s.total} شرکاء</span><span class="pill c">✓ ${s.correct}</span>
          <span class="pill w">✗ ${s.wrong}</span><span class="pill u">؟ ${s.unclear}</span>
        </div>
        ${S.posts[qid] ? `<button class="btn sm navy" data-act="fetch" data-q="${qid}">فیس بک سے کمنٹس لائیں / تازہ کریں</button>` : ""}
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
    const { qids, list } = computeResults(ui.resFrom, ui.resTo);
    const eligible = list.filter((p) => p.eligible);
    const shown = ui.onlyEligible ? eligible : list;
    const pendingUnclear = list.reduce((n, p) => n + p.unclear, 0);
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
    const winner = S.winner && S.winner.range === `${ui.resFrom}-${ui.resTo}` ? S.winner : null;
    return `<div class="card">
        <div class="row">
          <div class="grow"><label class="lbl">سے</label><select data-act="from">${opt(ui.resFrom)}</select></div>
          <div class="grow"><label class="lbl">تک</label><select data-act="to">${opt(ui.resTo)}</select></div>
        </div>
        <div class="muted" style="margin-top:6px">اس دورانیے میں ${qids.length} سوالات کا ڈیٹا درج ہے · کل ${list.length} شرکاء · ${eligible.length} کے تمام جواب درست</div>
        ${pendingUnclear ? `<div class="note" style="color:var(--warn);font-size:12.5px">ابھی ${pendingUnclear} جوابات جانچ طلب (؟) ہیں — حتمی نتیجے سے پہلے انہیں "سوالات" میں دیکھ لیں۔</div>` : ""}
        <hr class="sep" />
        <div class="row">
          <label class="row grow" style="gap:6px"><input type="checkbox" data-act="only" ${ui.onlyEligible ? "checked" : ""} /> صرف تمام درست جواب والے</label>
        </div>
        <div class="row" style="margin-top:6px">
          <button class="btn sm gold" data-act="draw" ${eligible.length ? "" : "disabled"}>🎲 قرعہ اندازی</button>
          <button class="btn sm navy" data-act="copy">📋 اعلان کاپی کریں</button>
          <button class="btn sm ghost" data-act="csv">⬇ Excel (CSV)</button>
        </div>
        ${winner ? `<div class="winner">🎉 ${esc(winner.name)}<div class="muted">قرعہ اندازی: ${new Date(winner.at).toLocaleString("ur-PK")}</div></div>` : ""}
      </div>
      ${rows || `<div class="empty">ابھی کوئی نتیجہ نہیں — پہلے سوالات کے کمنٹس درج کریں۔</div>`}`;
  }

  function viewSettings() {
    const linked = Object.keys(S.posts).length;
    return `<div class="card">
        <h3>فیس بک سے خودکار کمنٹس</h3>
        <label class="lbl">ایپ کا پاس ورڈ</label>
        <input type="password" id="pw" value="${esc(S.password)}" placeholder="وہی پاس ورڈ جو Vercel میں APP_PASSWORD رکھا" />
        <div class="row" style="margin-top:8px">
          <button class="btn sm" data-act="savepw">محفوظ کریں اور کنکشن جانچیں</button>
        </div>
        <hr class="sep" />
        <div class="muted">${linked} / ${QS.length} سوالات کی پوسٹس جڑی ہوئی ہیں</div>
        <div class="row" style="margin-top:6px">
          <button class="btn sm navy" data-act="link">پیج کی پوسٹس تلاش کر کے جوڑیں</button>
          <button class="btn sm navy" data-act="fetch-all" ${linked ? "" : "disabled"}>تمام جڑی پوسٹس کے کمنٹس لائیں</button>
        </div>
        <div class="help" style="margin-top:6px">ایپ پیج کی پوسٹس میں سوال کا متن ڈھونڈ کر خود پہچان لیتی ہے کہ کون سی پوسٹ کس سوال کی ہے۔</div>
      </div>

      <div class="card">
        <h3>بیک اپ</h3>
        <div class="help">ڈیٹا اسی براؤزر میں محفوظ رہتا ہے۔ موبائل اور کمپیوٹر کا ڈیٹا الگ الگ ہوتا ہے: فیس بک والے کمنٹس دوسرے آلے پر دوبارہ "لائیں" سے آ جائیں گے، لیکن دستی فیصلے اور پیسٹ کیا ڈیٹا منتقل کرنے کے لیے بیک اپ فائل استعمال کریں۔</div>
        <div class="row" style="margin-top:6px">
          <button class="btn sm" data-act="export">⬇ بیک اپ فائل</button>
          <label class="btn sm gold" style="display:inline-block">⬆ بیک اپ واپس لائیں<input type="file" id="importFile" accept=".json,application/json" hidden /></label>
          <button class="btn sm danger" data-act="reset">سارا ڈیٹا صاف کریں</button>
        </div>
      </div>

      <div class="card help">
        <h3>طریقۂ کار</h3>
        <ol>
          <li>"ترتیبات" میں پاس ورڈ لکھ کر "پوسٹس تلاش کر کے جوڑیں" دبائیں۔</li>
          <li>"تمام جڑی پوسٹس کے کمنٹس لائیں" دبائیں — ہر جواب خود درست ✓، غلط ✗ یا جانچ طلب ؟ میں بٹ جائے گا۔</li>
          <li>"سوالات" میں پیلے ؟ والے کمنٹس دیکھ کر نشان دبا کر فیصلہ کریں۔</li>
          <li>"نتیجہ" میں ایک ہی شخص کے دو نام ہوں تو انہیں ضم کریں، پھر قرعہ اندازی کریں اور اعلان کاپی کریں۔</li>
        </ol>
        فیس بک کا کنکشن نہ ہو تو ہر سوال میں کمنٹس کاپی کر کے پیسٹ بھی کیے جا سکتے ہیں۔
      </div>`;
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
    else if (act === "open") { ui.openQ = qid; ui.filter = "all"; render(); window.scrollTo(0, 0); }
    else if (act === "back") { ui.openQ = null; render(); }
    else if (act === "filter") { ui.filter = el.dataset.f; render(); }
    else if (act === "fetch") {
      runBusy(el, async () => {
        const r = await fetchComments(qid);
        toast(`${r.count} کمنٹس آ گئے` + (r.missingNames ? ` — ${r.missingNames} کے نام فیس بک نے نہیں دیے` : ""), !!r.missingNames);
      });
    }
    else if (act === "fetch-day" || act === "fetch-all") {
      const ids = QS.filter((q) => S.posts[q.id] && (act === "fetch-all" || q.day === ui.day)).map((q) => q.id);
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
      const text = $("#paste").value;
      const entries = M.parsePasted(text);
      if (!entries.length) { toast("کوئی کمنٹ نہیں ملا", true); return; }
      const base = Date.now();
      S.comments[qid] = (S.comments[qid] || []).concat(entries.map((en, i) => ({
        cid: "p-" + uid(), uid: null, name: en.name, text: en.text, src: "paste",
        time: new Date(base + i).toISOString(), override: null,
      })));
      save(); toast(`${entries.length} کمنٹس شامل ہو گئے`); render();
    }
    else if (act === "cycle") {
      const c = (S.comments[qid] || []).find((x) => x.cid === el.dataset.cid);
      if (!c) return;
      const order = [null, "correct", "wrong", "ignore"];
      c.override = order[(order.indexOf(c.override) + 1) % order.length];
      save(); render();
    }
    else if (act === "del") {
      S.comments[qid] = (S.comments[qid] || []).filter((x) => x.cid !== el.dataset.cid);
      save(); render();
    }
    else if (act === "expand") { ui.expanded = ui.expanded === el.dataset.k ? null : el.dataset.k; render(); }
    else if (act === "rename") {
      const k = el.dataset.k;
      const cur = computeResults(DAYS[0], DAYS[DAYS.length - 1]).list.find((p) => p.key === k);
      const v = prompt("درست نام لکھیں", cur ? cur.name : "");
      if (v && v.trim()) { S.names[k] = v.trim(); save(); render(); }
    }
    else if (act === "merge") {
      const k = el.dataset.k;
      const target = document.getElementById("merge-" + k).value;
      if (!target) { toast("پہلے فہرست سے وہ نام چنیں جس میں ضم کرنا ہے", true); return; }
      S.merges[k] = target; ui.expanded = target; save(); toast("دونوں نام ایک کر دیے گئے"); render();
    }
    else if (act === "draw") {
      const el2 = computeResults(ui.resFrom, ui.resTo).list.filter((p) => p.eligible);
      if (!el2.length) return;
      const arr = new Uint32Array(1); crypto.getRandomValues(arr);
      const w = el2[arr[0] % el2.length];
      S.winner = { key: w.key, name: w.name, at: new Date().toISOString(), range: `${ui.resFrom}-${ui.resTo}`, pool: el2.length };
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
      download(`muqabla-backup-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(Object.assign({}, S, { password: "" }), null, 1), "application/json");
    }
    else if (act === "reset") {
      if (confirm("کیا آپ واقعی سارا ڈیٹا صاف کرنا چاہتی ہیں؟ یہ واپس نہیں آئے گا (اگر بیک اپ نہ ہو)۔")) {
        const pw = S.password; S = blank(); S.password = pw; save(); render(); toast("ڈیٹا صاف ہو گیا");
      }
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
        if (!d || typeof d.comments !== "object") throw new Error();
        const pw = S.password; S = Object.assign(blank(), d); S.password = pw; save(); render(); toast("بیک اپ واپس آ گیا");
      }).catch(() => toast("یہ درست بیک اپ فائل نہیں", true));
    }
  });

  function copyAnnouncement() {
    const { qids, list } = computeResults(ui.resFrom, ui.resTo);
    const eligible = list.filter((p) => p.eligible);
    const winner = S.winner && S.winner.range === `${ui.resFrom}-${ui.resTo}` ? S.winner : null;
    const lines = [
      `🏆 ${QUIZ.title}`,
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
