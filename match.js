// Answer checking and parsing of comments pasted from Facebook
(function (root) {
  const DIGITS = { "۰": "0", "۱": "1", "۲": "2", "۳": "3", "۴": "4", "۵": "5", "۶": "6", "۷": "7", "۸": "8", "۹": "9",
    "٠": "0", "١": "1", "٢": "2", "٣": "3", "٤": "4", "٥": "5", "٦": "6", "٧": "7", "٨": "8", "٩": "9" };

  function normalize(s) {
    return String(s || "")
      .replace(/[ؐ-ًؚ-ٰٟۖ-ۭﷺﷻ]/g, "") // diacritics and honorific marks (ؓ ؒ ﷺ ...)
      .replace(/[۰-۹٠-٩]/g, (d) => DIGITS[d])
      .replace(/[يى]/g, "ی").replace(/ك/g, "ک").replace(/[ةۃ]/g, "ہ").replace(/ه/g, "ہ")
      .replace(/[أإآٱ]/g, "ا").replace(/ؤ/g, "و")
      .replace(/حضرت|سیدنا|سیدہ|رضی اللہ عنہا|رضی اللہ عنہ|رحمہ اللہ|علیہ السلام/g, " ")
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  // Keys that identify an option: the full text, the text outside brackets, and any numbers
  function optionKeys(opt) {
    const keys = new Set();
    const full = normalize(opt);
    if (full) keys.add(full);
    const outside = normalize(String(opt).replace(/\([^)]*\)/g, " "));
    if (outside) keys.add(outside);
    const nums = normalize(opt).match(/\d+/g);
    if (nums) nums.forEach((n) => keys.add(n));
    // Accept digits for number-word options, e.g. "10" for "دس سال"
    normalize(opt).split(" ").forEach((w) => { if (NUMBER_WORDS[w]) keys.add(NUMBER_WORDS[w]); });
    return [...keys];
  }

  const NUMBER_WORDS = (function () {
    const list = ["ایک","دو","تین","چار","پانچ","چھ","سات","آٹھ","نو","دس","گیارہ","بارہ","تیرہ","چودہ","پندرہ",
      "سولہ","سترہ","اٹھارہ","انیس","بیس","اکیس","بائیس","تئیس","چوبیس","پچیس","چھبیس","ستائیس","اٹھائیس","انتیس","تیس"];
    const m = {};
    list.forEach((w, i) => { m[normalize(w)] = String(i + 1); });
    Object.assign(m, { [normalize("چالیس")]: "40", [normalize("پچاس")]: "50", [normalize("ساٹھ")]: "60",
      [normalize("ستر")]: "70", [normalize("اسی")]: "80", [normalize("نوے")]: "90", [normalize("سو")]: "100" });
    return m;
  })();

  // Words that appear in only one option (e.g. "زہری" in "امام زہری"), for partial answers
  const GENERIC = new Set(["امام", "ابن", "بن", "بنت", "ام", "ابو", "سال", "دن", "ماہ", "عبد", "اللہ", "کی", "کا", "کے", "اور", "یا", "میں"]);
  function distinctWords(question) {
    const sets = question.options.map((o) => new Set(normalize(o.replace(/\([^)]*\)/g, " ")).split(" ").filter((w) => w.length >= 2 && !GENERIC.has(w))));
    return sets.map((set, i) => [...set].filter((w) => sets.every((other, j) => j === i || !other.has(w))));
  }

  function containsKey(text, key) {
    // Match whole words only, so "78" does not match "786"
    return (" " + text + " ").includes(" " + key + " ");
  }

  const LETTERS = ["الف", "ب", "ج", "د"];
  const LATIN = ["a", "b", "c", "d"];

  // Returns { status: "correct" | "wrong" | "unclear", picked: option number or null, note: note code }
  // Note codes: "" | "empty" | "multi" | "partial" | "letter" | "none"
  function judge(text, question) {
    const t = normalize(text);
    if (!t) return { status: "unclear", picked: null, note: "empty" };
    const hits = [];
    question.options.forEach((opt, i) => {
      const keys = optionKeys(opt);
      const best = keys.filter((k) => containsKey(t, k)).sort((a, b) => b.length - a.length)[0];
      if (best) hits.push({ i: i + 1, len: best.length });
    });
    // If one match is contained in a longer one (e.g. "زہری" inside "ابن شہاب زہری"), prefer the longer
    if (hits.length > 1) {
      hits.sort((a, b) => b.len - a.len);
      const top = hits[0];
      const topKeys = optionKeys(question.options[top.i - 1]);
      const others = hits.slice(1).filter((h) => {
        const k = optionKeys(question.options[h.i - 1]);
        return !k.some((x) => topKeys.some((y) => y !== x && y.includes(x)));
      });
      if (others.length === 0) hits.length = 1;
    }
    if (hits.length === 1) {
      const picked = hits[0].i;
      return { status: picked === question.answer ? "correct" : "wrong", picked, note: "" };
    }
    if (hits.length > 1) return { status: "unclear", picked: null, note: "multi" };
    const dw = distinctWords(question);
    const partial = dw.map((words, i) => (words.some((w) => containsKey(t, w)) ? i + 1 : 0)).filter(Boolean);
    if (partial.length === 1) {
      const picked = partial[0];
      return { status: picked === question.answer ? "correct" : "wrong", picked, note: "partial" };
    }
    const words = t.split(" ");
    if (words.length <= 2 && words.some((w) => LETTERS.includes(w) || LATIN.includes(w))) {
      return { status: "unclear", picked: null, note: "letter" };
    }
    return { status: "unclear", picked: null, note: "none" };
  }

  // Find which question a Facebook post belongs to, by its text
  function findQuestionForPost(message, questions) {
    const m = normalize(message);
    if (!m) return null;
    let best = null;
    questions.forEach((q) => {
      const k = normalize(q.q);
      if (k && m.includes(k) && (!best || k.length > normalize(best.q).length)) best = q;
    });
    return best;
  }

  // Split comments copied from Facebook into name / answer
  const META_RE = new RegExp(
    "^(" + [
      "like", "reply", "share", "send", "edited", "author", "top fan", "rising fan", "follow", "translate",
      "see translation", "hide", "manage", "edit", "delete", "most relevant", "newest", "all comments",
      "view more comments", "view more replies", "view all \\d+ replies", "view \\d+ repl(y|ies)",
      "write a comment.*", "write a public comment.*", "\\d+ repl(y|ies)", "·",
      "پسند", "پسند کریں", "جواب دیں", "جواب", "ترجمہ دیکھیں", "شیئر کریں", "مزید تبصرے دیکھیں",
      "\\d+\\s*(s|m|h|d|w|y|mo|mins?|hrs?|hours?|days?|weeks?|months?|years?)\\.?( ago)?",
      "\\d+\\s*(منٹ|گھنٹے|گھنٹہ|دن|ہفتے|ہفتہ|ماہ|سال)( پہلے)?",
      "just now", "ابھی",
    ].join("|") + ")$",
    "i"
  );

  function isMeta(line) {
    const l = line.replace(/[‎‏‪-‮]/g, "").trim();
    if (!l || META_RE.test(l)) return true;
    // Lines such as "Like Reply" or "2d · Like · Reply"
    const tokens = l.split(/[\s·]+/).filter(Boolean);
    return tokens.length > 1 && tokens.every((t) => META_TOKENS.has(t.toLowerCase()) || TIME_TOKEN.test(t));
  }
  const META_TOKENS = new Set(["like", "likes", "reply", "replies", "share", "send", "edited", "author", "follow",
    "پسند", "جواب", "دیں", "کریں", "شیئر"]);
  const TIME_TOKEN = /^\d+(s|m|h|d|w|y|mo|min|mins|hr|hrs)$/i;

  function parsePasted(text) {
    const lines = String(text || "").split(/\r?\n/).map((l) => l.trim());
    const blocks = [];
    let cur = [];
    lines.forEach((line) => {
      if (!line) { if (cur.length) { blocks.push(cur); cur = []; } return; }
      if (isMeta(line)) { if (cur.length >= 2) { blocks.push(cur); cur = []; } return; }
      cur.push(line);
    });
    if (cur.length) blocks.push(cur);

    const entries = [];
    blocks.forEach((b) => {
      if (b.length === 1) {
        // "Name: answer" or "Name - answer" on one line
        const m = b[0].match(/^(.{2,40}?)\s*[:：\-–—]\s*(.+)$/);
        if (m) entries.push({ name: m[1], text: m[2] });
        else entries.push({ name: b[0], text: "" });
      } else {
        entries.push({ name: b[0], text: b.slice(1).join(" ") });
      }
    });
    return entries.filter((e) => e.name);
  }

  const api = { normalize, judge, findQuestionForPost, parsePasted, optionKeys };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.Matcher = api;
})(this);
