// Builds questions.js (seed questions for the first competition) from post-images/questions.built.json.
// Run: node scripts/build-data.js
const fs = require("fs");
const path = require("path");
const src = path.join(__dirname, "..", "..", "post-images", "questions.built.json");
const START = new Date(Date.UTC(2026, 11, 10)); // day 1 = 10 December 2026
const qs = JSON.parse(fs.readFileSync(src, "utf8")).map((q) => {
  const d = new Date(START.getTime() + (q.day - 1) * 86400000);
  return {
    id: q.id, day: q.day, n: q.n, q: q.q, options: q.options, answer: q.answer,
    date: d.toISOString().slice(0, 10),
  };
});
const out = "// Generated file - rebuild with: node scripts/build-data.js\nwindow.QUIZ = " +
  JSON.stringify({ title: "مقیاس الادب — انعامی سلسلہ سوالات", questions: qs }, null, 1) + ";\n";
fs.writeFileSync(path.join(__dirname, "..", "questions.js"), out);
console.log("questions:", qs.length, "days:", new Set(qs.map((q) => q.day)).size);
