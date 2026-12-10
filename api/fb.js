// Vercel سرور فنکشن: فیس بک Graph API سے پیج کی پوسٹس اور کمنٹس لاتا ہے۔
// ٹوکن صرف سرور پر رہتا ہے (Vercel کے Environment Variables میں)، براؤزر تک نہیں جاتا۔
//
// ضروری Environment Variables:
//   FB_PAGE_ID       پیج کی ID
//   FB_PAGE_TOKEN    پیج کا ٹوکن (pages_read_engagement + pages_read_user_content)
//   APP_PASSWORD     ایپ کا پاس ورڈ، تاکہ کوئی اور اس فنکشن کو استعمال نہ کر سکے
// اختیاری:
//   FB_API_VERSION   مثلاً v24.0

const GRAPH = "https://graph.facebook.com";

async function graphGet(path, params) {
  const version = process.env.FB_API_VERSION || "v24.0";
  const url = new URL(`${GRAPH}/${version}/${path}`);
  Object.entries(params).forEach(([k, v]) => url.searchParams.set(k, v));
  url.searchParams.set("access_token", process.env.FB_PAGE_TOKEN);
  return fetchJson(url.toString());
}

async function fetchJson(url) {
  const res = await fetch(url);
  const body = await res.json().catch(() => ({}));
  if (!res.ok || body.error) {
    const e = body.error || {};
    const err = new Error(e.message || `HTTP ${res.status}`);
    err.code = e.code;
    throw err;
  }
  return body;
}

// تمام صفحات (paging) اکٹھے کرتا ہے
async function collect(first, maxPages = 50) {
  const all = [...(first.data || [])];
  let next = first.paging && first.paging.next;
  let pages = 1;
  while (next && pages < maxPages) {
    const body = await fetchJson(next);
    all.push(...(body.data || []));
    next = body.paging && body.paging.next;
    pages++;
  }
  return all;
}

module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  const { APP_PASSWORD, FB_PAGE_ID, FB_PAGE_TOKEN } = process.env;

  if (!APP_PASSWORD || !FB_PAGE_ID || !FB_PAGE_TOKEN) {
    return res.status(500).json({ error: "سرور پر FB_PAGE_ID، FB_PAGE_TOKEN یا APP_PASSWORD سیٹ نہیں ہے" });
  }
  if (req.headers["x-app-key"] !== APP_PASSWORD) {
    return res.status(401).json({ error: "پاس ورڈ درست نہیں" });
  }

  const action = req.query.action;
  try {
    if (action === "ping") {
      const page = await graphGet(FB_PAGE_ID, { fields: "id,name" });
      return res.json({ ok: true, page });
    }

    if (action === "posts") {
      // since = YYYY-MM-DD
      const params = { fields: "id,message,created_time", limit: "100" };
      if (req.query.since) params.since = String(Math.floor(new Date(req.query.since).getTime() / 1000));
      const first = await graphGet(`${FB_PAGE_ID}/posts`, params);
      const posts = await collect(first, 20);
      return res.json({ posts });
    }

    if (action === "comments") {
      const post = String(req.query.post || "");
      if (!/^[0-9_]+$/.test(post)) return res.status(400).json({ error: "پوسٹ ID درست نہیں" });
      const first = await graphGet(`${post}/comments`, {
        fields: "id,message,created_time,from{id,name},parent{id}",
        filter: "stream",
        order: "chronological",
        limit: "100",
      });
      const raw = await collect(first, 100);
      const comments = raw
        .filter((c) => !(c.from && c.from.id === FB_PAGE_ID)) // پیج کے اپنے کمنٹس نکال دیں
        .map((c) => ({
          cid: c.id,
          uid: c.from ? c.from.id : null,
          name: c.from ? c.from.name : null,
          text: c.message || "",
          time: c.created_time,
          reply: !!c.parent,
        }));
      const missingNames = comments.filter((c) => !c.name).length;
      return res.json({ comments, missingNames });
    }

    return res.status(400).json({ error: "نامعلوم action" });
  } catch (err) {
    return res.status(502).json({ error: `فیس بک: ${err.message}`, code: err.code || null });
  }
};
