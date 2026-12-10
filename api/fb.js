// Vercel serverless function: reads the Page's posts and comments from the Facebook Graph API.
// The token stays on the server (Vercel Environment Variables) and never reaches the browser.
//
// Required Environment Variables:
//   FB_PAGE_ID       Page id
//   FB_PAGE_TOKEN    Page access token (pages_read_engagement + pages_read_user_content)
//   APP_PASSWORD     App password, so nobody else can use this function
// Optional:
//   FB_API_VERSION   e.g. v24.0
//
// Errors are returned as { error: English text, error_ur: Urdu text }.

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

// Follow paging links and collect all results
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
    return res.status(500).json({ error: "FB_PAGE_ID, FB_PAGE_TOKEN or APP_PASSWORD is not set on the server", error_ur: "سرور پر FB_PAGE_ID، FB_PAGE_TOKEN یا APP_PASSWORD سیٹ نہیں ہے" });
  }
  if (req.headers["x-app-key"] !== APP_PASSWORD) {
    return res.status(401).json({ error: "Wrong password", error_ur: "پاس ورڈ درست نہیں" });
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
      if (!/^[0-9_]+$/.test(post)) return res.status(400).json({ error: "Invalid post id", error_ur: "پوسٹ ID درست نہیں" });
      const first = await graphGet(`${post}/comments`, {
        fields: "id,message,created_time,from{id,name},parent{id}",
        filter: "stream",
        order: "chronological",
        limit: "100",
      });
      const raw = await collect(first, 100);
      const comments = raw
        .filter((c) => !(c.from && c.from.id === FB_PAGE_ID)) // skip the Page's own comments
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

    return res.status(400).json({ error: "Unknown action", error_ur: "نامعلوم action" });
  } catch (err) {
    return res.status(502).json({ error: `Facebook: ${err.message}`, error_ur: `فیس بک: ${err.message}`, code: err.code || null });
  }
};
