"""Azure Integration Engineer Roadmap — Python Web Server, YouTube Resolver & Hybrid RAG/LLM/Proxy Bot."""
import glob
import html
import json
import math
import os
import re
import urllib.parse
from collections import Counter

import httpx
from flask import Flask, jsonify, request, send_file, send_from_directory

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
DATA_DIR = os.path.join(BASE_DIR, "data")
STATIC_DIR = os.path.join(BASE_DIR, "static")

app = Flask(__name__, static_folder=STATIC_DIR, static_url_path="/static")

_CACHE = {
    "modules": None,
    "questions": None,
    "kb_docs": None,
    "readme": None,
    "rag_index": None,
    "youtube": {},
}


def load_modules():
    if _CACHE["modules"] is None:
        with open(os.path.join(DATA_DIR, "modules.json"), "r", encoding="utf-8") as f:
            _CACHE["modules"] = json.load(f)
    return _CACHE["modules"]


def load_questions():
    if _CACHE["questions"] is None:
        items = []
        for path in sorted(glob.glob(os.path.join(DATA_DIR, "questions_*.json"))):
            with open(path, "r", encoding="utf-8") as f:
                items.extend(json.load(f))
        _CACHE["questions"] = items
    return _CACHE["questions"]


def load_readme():
    if _CACHE["readme"] is None:
        readme_path = os.path.join(BASE_DIR, "README.md")
        if os.path.exists(readme_path):
            with open(readme_path, "r", encoding="utf-8") as f:
                _CACHE["readme"] = f.read()
        else:
            _CACHE["readme"] = ""
    return _CACHE["readme"]


def load_kb_docs():
    if _CACHE["kb_docs"] is None:
        kb_path = os.path.join(DATA_DIR, "kb_qa.json")
        if os.path.exists(kb_path):
            with open(kb_path, "r", encoding="utf-8") as f:
                _CACHE["kb_docs"] = json.load(f).get("documents", [])
        else:
            _CACHE["kb_docs"] = []
    return _CACHE["kb_docs"]


def tokenize(text: str) -> list:
    return [t for t in re.findall(r"[a-z0-9_.\-]+", (text or "").lower()) if len(t) > 1]


def build_rag_index():
    """Build in-memory TF-IDF + BM25 index dynamically over kb_qa.json."""
    if _CACHE["rag_index"] is not None:
        return _CACHE["rag_index"]

    docs = load_kb_docs()
    n_docs = max(1, len(docs))
    df = Counter()
    doc_tfs = []
    doc_lens = []

    for doc in docs:
        text = " ".join([
            doc.get("title", ""),
            doc.get("title", ""),
            doc.get("section", ""),
            " ".join(doc.get("tags", [])),
            doc.get("scenario", ""),
            doc.get("content", ""),
        ])
        tokens = tokenize(text)
        tf = Counter(tokens)
        doc_tfs.append(tf)
        doc_lens.append(len(tokens))
        for term in tf.keys():
            df[term] += 1

    avg_dl = sum(doc_lens) / max(1, len(doc_lens))
    idf = {term: math.log(1.0 + (n_docs - freq + 0.5) / (freq + 0.5)) for term, freq in df.items()}

    _CACHE["rag_index"] = {
        "docs": docs,
        "tfs": doc_tfs,
        "lens": doc_lens,
        "avg_dl": avg_dl,
        "idf": idf,
    }
    return _CACHE["rag_index"]


def retrieve_rag(query: str, top_k: int = 4) -> list:
    idx = build_rag_index()
    q_tokens = tokenize(query)
    if not q_tokens or not idx["docs"]:
        return []

    k1 = 1.5
    b = 0.75
    scores = []
    q_set = set(q_tokens)

    for i, doc in enumerate(idx["docs"]):
        tf = idx["tfs"][i]
        dl = idx["lens"][i] or 1
        score = 0.0
        matched = 0
        for term in q_tokens:
            if term in tf:
                matched += 1
                f = tf[term]
                term_idf = idx["idf"].get(term, 0.5)
                score += term_idf * (f * (k1 + 1.0)) / (f + k1 * (1.0 - b + b * (dl / idx["avg_dl"])))
        if score > 0:
            # Boost exact title phrase/keyword overlap
            title_low = doc.get("title", "").lower()
            title_bonus = sum(0.8 for t in q_set if t in title_low)
            coverage = matched / max(1, len(q_tokens))
            raw_conf = min(0.98, (score / (score + 11.0)) * 0.65 + coverage * 0.35 + min(0.12, title_bonus * 0.04))
            scores.append((raw_conf, doc))

    scores.sort(key=lambda x: x[0], reverse=True)
    return [{"confidence": round(conf, 3), "doc": doc} for conf, doc in scores[:top_k]]


def _parse_duration_seconds(text: str) -> int:
    """Convert 'HH:MM:SS' or 'MM:SS' duration string into total seconds."""
    if not text or not isinstance(text, str):
        return 0
    parts = [p.strip() for p in text.strip().split(":") if p.strip().isdigit()]
    if not parts:
        return 0
    vals = [int(p) for p in parts]
    if len(vals) == 3:
        return vals[0] * 3600 + vals[1] * 60 + vals[2]
    if len(vals) == 2:
        return vals[0] * 60 + vals[1]
    return vals[0]


def _extract_yt_initial_data(page_html: str) -> dict | None:
    m = re.search(r"var\s+ytInitialData\s*=\s*(\{.*?\});\s*</script>", page_html, re.S)
    if not m:
        m = re.search(r"ytInitialData\s*=\s*(\{.*?\});", page_html, re.S)
    if not m:
        return None
    try:
        return json.loads(m.group(1))
    except Exception:
        return None


def _walk_yt_renderers(node, videos: list, playlists: list):
    if isinstance(node, dict):
        if "videoRenderer" in node:
            vr = node["videoRenderer"]
            vid = vr.get("videoId")
            dur_txt = (vr.get("lengthText") or {}).get("simpleText", "")
            title_runs = (vr.get("title") or {}).get("runs") or []
            title = "".join(r.get("text", "") for r in title_runs)
            owner_runs = (vr.get("ownerText") or {}).get("runs") or []
            channel = "".join(r.get("text", "") for r in owner_runs)
            if vid and dur_txt:
                videos.append({
                    "video_id": vid,
                    "title": title,
                    "channel": channel,
                    "duration": dur_txt,
                    "duration_sec": _parse_duration_seconds(dur_txt),
                })
        elif "playlistRenderer" in node:
            pr = node["playlistRenderer"]
            pid = pr.get("playlistId")
            title = ((pr.get("title") or {}).get("simpleText")) or ""
            owner_runs = (pr.get("longBylineText") or {}).get("runs") or []
            channel = "".join(r.get("text", "") for r in owner_runs)
            count = pr.get("videoCount", "")
            if pid:
                playlists.append({
                    "playlist_id": pid,
                    "title": title,
                    "channel": channel,
                    "video_count": count,
                })
        elif "lockupViewModel" in node:
            lm = node["lockupViewModel"]
            if lm.get("contentType") == "LOCKUP_CONTENT_TYPE_PLAYLIST" and lm.get("contentId"):
                meta = lm.get("metadata") or {}
                title = ((meta.get("lockupMetadataViewModel") or {}).get("title") or {}).get("content", "")
                playlists.append({
                    "playlist_id": lm["contentId"],
                    "title": title,
                    "channel": "YouTube Playlist",
                    "video_count": "Series",
                })
        for v in node.values():
            _walk_yt_renderers(v, videos, playlists)
    elif isinstance(node, list):
        for item in node:
            _walk_yt_renderers(item, videos, playlists)


_GENERIC_YT_WORDS = {
    "azure", "microsoft", "official", "full", "course", "tutorial", "deep", "dive",
    "masterclass", "master", "class", "workshop", "session", "series", "playlist",
    "complete", "guide", "overview", "for", "with", "and", "the", "level", "up",
    "john", "savill", "reactor", "learn", "freecodecamp", "develop", "solutions",
    "based", "architecture", "patterns", "v2", "or",
}


def _topic_relevance_score(query: str, title: str) -> float:
    """Strictly reward videos whose title actually matches the requested Azure topic."""
    q_low = (query or "").lower()
    t_low = (title or "").lower()

    # Exact key phrase match check
    key_phrases = [
        "logic apps", "logic app", "service bus", "durable functions", "azure functions",
        "event grid", "event hubs", "event hub", "api management", "apim",
        "data factory", "integration services", "az-204", "az 204",
        "flex consumption", "isolated worker", "mqtt", "kafka", "b2b", "edi",
    ]
    phrase_score = 0.0
    matched_any_phrase = False
    for ph in key_phrases:
        if ph in q_low:
            if ph in t_low:
                phrase_score += 45.0
                matched_any_phrase = True
            else:
                phrase_score -= 25.0

    # Specific non-generic query tokens
    q_tokens = [w for w in tokenize(q_low) if w not in _GENERIC_YT_WORDS and len(w) > 2]
    if q_tokens:
        hits = sum(1 for w in q_tokens if w in t_low)
        ratio = hits / len(q_tokens)
        if hits == 0 and not matched_any_phrase:
            return -60.0
        return phrase_score + (ratio * 30.0)
    return phrase_score


def _channel_trust_bonus(channel: str, title: str) -> float:
    hay = f"{channel} {title}".lower()
    bonus = 0.0
    for kw, w in [
        ("microsoft azure", 5.0),
        ("microsoft reactor", 5.0),
        ("microsoft developer", 4.5),
        ("microsoft learn", 4.5),
        ("john savill", 4.5),
        ("freecodecamp", 4.0),
        ("adam marczak", 3.5),
        ("stephen", 3.0),
        ("microsoft", 3.0),
        ("full course", 2.5),
        ("master class", 2.5),
        ("masterclass", 2.5),
        ("deep dive", 2.0),
    ]:
        if kw in hay:
            bonus += w
    return bonus


def _verify_youtube_oembed(video_id: str) -> dict | None:
    if not re.fullmatch(r"[A-Za-z0-9_-]{11}", video_id or ""):
        return None
    try:
        oembed_url = f"https://www.youtube.com/oembed?url=https://www.youtube.com/watch?v={video_id}&format=json"
        with httpx.Client(timeout=6.0, follow_redirects=True) as client:
            r = client.get(oembed_url, headers={"User-Agent": "Mozilla/5.0"})
            if r.status_code == 200:
                meta = r.json()
                return {
                    "video_id": video_id,
                    "title": meta.get("title"),
                    "author": meta.get("author_name"),
                    "watch_url": f"https://www.youtube.com/watch?v={video_id}",
                }
    except Exception:
        return None
    return None


def resolve_official_youtube(
    query: str,
    preferred_id: str = "",
    min_minutes: int = 20,
    prefer_playlist: bool = False,
) -> dict:
    cache_key = f"{preferred_id}::{min_minutes}::{prefer_playlist}::{query}".strip().lower()
    if cache_key in _CACHE["youtube"]:
        return _CACHE["youtube"][cache_key]

    if preferred_id:
        verified = _verify_youtube_oembed(preferred_id)
        if verified:
            verified["source"] = "oEmbed Verified"
            _CACHE["youtube"][cache_key] = verified
            return verified

    min_seconds = max(600, min_minutes * 60)
    headers = {"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64)"}

    try:
        with httpx.Client(timeout=9.0, follow_redirects=True) as client:
            # 1. If official playlist is requested, search YouTube Playlists (sp=EgIQAw%3D%3D)
            if prefer_playlist:
                pl_url = "https://www.youtube.com/results?" + urllib.parse.urlencode({"search_query": query, "sp": "EgIQAw=="})
                rp = client.get(pl_url, headers=headers)
                if rp.status_code == 200:
                    data = _extract_yt_initial_data(rp.text)
                    vids, pls = [], []
                    if data:
                        _walk_yt_renderers(data, vids, pls)
                    pls.sort(key=lambda p: _topic_relevance_score(query, p["title"]) + _channel_trust_bonus(p["channel"], p["title"]), reverse=True)
                    if pls:
                        best_pl = pls[0]
                        res = {
                            "playlist_id": best_pl["playlist_id"],
                            "title": best_pl["title"] or query,
                            "author": best_pl["channel"] or "Microsoft Official Playlist",
                            "duration": f"Series ({best_pl.get('video_count') or 'Multi-Part'})",
                            "is_full_course": True,
                            "watch_url": f"https://www.youtube.com/playlist?list={best_pl['playlist_id']}",
                            "source": "Official Full Course Playlist",
                        }
                        _CACHE["youtube"][cache_key] = res
                        return res

            # 2. Search with YouTube's >20 min filter (sp=EgIYAg==), then fallback to unfiltered search
            all_videos = []
            for sp_param in ["EgIYAg==", None]:
                params = {"search_query": query}
                if sp_param:
                    params["sp"] = sp_param
                r = client.get("https://www.youtube.com/results?" + urllib.parse.urlencode(params), headers=headers)
                if r.status_code == 200:
                    data = _extract_yt_initial_data(r.text)
                    if data:
                        vids, pls = [], []
                        _walk_yt_renderers(data, vids, pls)
                        all_videos.extend(vids)
                if any(v["duration_sec"] >= min_seconds for v in all_videos):
                    break

            # Deduplicate and rank strongly in favor of full-course duration (>= min_seconds) + trusted channels
            seen = set()
            unique_vids = []
            for v in all_videos:
                if v["video_id"] not in seen and v["duration_sec"] >= 300:  # strictly skip Shorts / <5m clips
                    seen.add(v["video_id"])
                    unique_vids.append(v)

            # Fallback to >= 180s only if zero >=5m candidates existed
            if not unique_vids:
                for v in all_videos:
                    if v["video_id"] not in seen:
                        seen.add(v["video_id"])
                        unique_vids.append(v)

            def score_candidate(v: dict) -> float:
                d = v["duration_sec"]
                topic_score = _topic_relevance_score(query, v["title"])
                meets_min = 18.0 if d >= min_seconds else (10.0 if d >= 900 else 0.0)
                dur_score = min(12.0, d / 360.0)
                return topic_score + meets_min + dur_score + _channel_trust_bonus(v["channel"], v["title"])

            unique_vids.sort(key=score_candidate, reverse=True)

            for v in unique_vids[:8]:
                verified = _verify_youtube_oembed(v["video_id"])
                if verified:
                    verified["duration"] = v["duration"]
                    verified["duration_sec"] = v["duration_sec"]
                    verified["is_full_course"] = v["duration_sec"] >= 900
                    verified["source"] = f"Full Course ({v['duration']})" if v["duration_sec"] >= 900 else f"Official ({v['duration']})"
                    _CACHE["youtube"][cache_key] = verified
                    return verified
    except Exception as exc:
        return {"video_id": None, "message": f"Offline or blocked network ({type(exc).__name__}). Use external YouTube link."}

    return {"video_id": None, "message": "No embeddable full-course video resolved automatically; click Open on YouTube."}


def _invisible_search_proxy(query: str) -> list:
    """Server-side invisible Google/Microsoft Learn style search proxy."""
    results = []
    # 1. Query official Microsoft Learn Catalog / Search API silently
    try:
        ms_url = "https://learn.microsoft.com/api/search?" + urllib.parse.urlencode({
            "search": f"Azure {query}",
            "locale": "en-us",
            "$top": 3,
        })
        with httpx.Client(timeout=6.0, follow_redirects=True) as client:
            r = client.get(ms_url, headers={"User-Agent": "Mozilla/5.0"})
            if r.status_code == 200:
                data = r.json()
                for item in data.get("results", [])[:3]:
                    results.append({
                        "title": item.get("title", "Microsoft Learn"),
                        "url": item.get("url", "https://learn.microsoft.com"),
                        "snippet": re.sub(r"<[^>]+>", "", item.get("description", "") or "")[:240],
                    })
    except Exception:
        pass

    # 2. Fallback / supplement via DuckDuckGo HTML search proxy
    if len(results) < 2:
        try:
            ddg_url = "https://html.duckduckgo.com/html/?" + urllib.parse.urlencode({"q": f"site:learn.microsoft.com OR Azure {query}"})
            with httpx.Client(timeout=6.0, follow_redirects=True) as client:
                r = client.get(ddg_url, headers={"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64)"})
                if r.status_code == 200:
                    links = re.findall(r'<a[^>]+class="result__a"[^>]+href="([^"]+)"[^>]*>(.*?)</a>', r.text, re.S)
                    snippets = re.findall(r'<a[^>]+class="result__snippet"[^>]*>(.*?)</a>', r.text, re.S)
                    for idx, (href, raw_title) in enumerate(links[:3]):
                        clean_title = html.unescape(re.sub(r"<[^>]+>", "", raw_title)).strip()
                        clean_snip = html.unescape(re.sub(r"<[^>]+>", "", snippets[idx])).strip() if idx < len(snippets) else ""
                        if clean_title:
                            results.append({"title": clean_title, "url": href, "snippet": clean_snip[:240]})
        except Exception:
            pass

    return results[:4]


def _synthesize_with_llm(provider: str, api_key: str, query: str, rag_hits: list, web_hits: list) -> tuple[str | None, str]:
    key = (api_key or "").strip()
    if provider == "openai":
        key = key or os.environ.get("OPENAI_API_KEY", "")
    elif provider == "gemini":
        key = key or os.environ.get("GEMINI_API_KEY", "")
    else:
        return None, "built-in"

    if not key:
        return None, "built-in"

    context_blocks = []
    for h in rag_hits:
        d = h["doc"]
        context_blocks.append(f"[{d.get('id')}] {d.get('title')}\n{d.get('answer', '')[:900]}")
    for w in web_hits:
        context_blocks.append(f"[Web Proxy: {w['title']}]({w['url']})\n{w['snippet']}")

    system_msg = (
        "You are an Azure Integration Principal Architect Assistant. Answer concisely and accurately "
        "using ONLY the provided JSON DB RAG context and Web Proxy snippets. Mention key limits, "
        "patterns, and anti-patterns."
    )
    user_msg = f"Question: {query}\n\nContext:\n" + "\n\n---\n\n".join(context_blocks)

    try:
        if provider == "openai":
            with httpx.Client(timeout=15.0) as client:
                r = client.post(
                    "https://api.openai.com/v1/chat/completions",
                    headers={"Authorization": f"Bearer {key}", "Content-Type": "application/json"},
                    json={
                        "model": "gpt-4o-mini",
                        "messages": [{"role": "system", "content": system_msg}, {"role": "user", "content": user_msg}],
                        "temperature": 0.2,
                        "max_tokens": 500,
                    },
                )
                if r.status_code == 200:
                    return r.json()["choices"][0]["message"]["content"], "OpenAI"
        elif provider == "gemini":
            with httpx.Client(timeout=15.0) as client:
                r = client.post(
                    f"https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key={urllib.parse.quote(key)}",
                    json={"contents": [{"parts": [{"text": system_msg + "\n\n" + user_msg}]}]},
                )
                if r.status_code == 200:
                    cands = r.json().get("candidates", [])
                    if cands:
                        return cands[0]["content"]["parts"][0]["text"], "Gemini"
    except Exception:
        pass

    return None, "built-in"


@app.after_request
def add_no_cache_for_encrypted_assets(response):
    if request.path.startswith("/static/enc/") or request.path == "/static/boot.js":
        response.headers["Cache-Control"] = "no-store, no-cache, must-revalidate, max-age=0"
        response.headers["Pragma"] = "no-cache"
    return response


@app.route("/")
def index():
    """Serve the minimal bootstrapper that decrypts static/enc/*.enc in-browser."""
    return """<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Loading Encrypted Azure Integration Roadmap...</title>
  <style>
    body{margin:0;background:#070d19;color:#e2e8f0;font-family:system-ui,sans-serif;min-height:100vh}
    .boot-wrap{display:flex;align-items:center;justify-content:center;min-height:100vh}
    .loader{text-align:center;padding:24px}
    .spin{width:36px;height:36px;border:3px solid rgba(56,189,248,.25);border-top-color:#38bdf8;border-radius:50%;animation:sp .8s linear infinite;margin:0 auto 12px}
    @keyframes sp{to{transform:rotate(360deg)}}
  </style>
</head>
<body>
  <div class="boot-wrap">
    <div class="loader">
      <div class="spin"></div>
      <div>Decrypting HTML, CSS &amp; JS bundles (SHA256-CTR-HMAC)...</div>
    </div>
  </div>
  <script src="/static/boot.js?v=2"></script>
</body>
</html>"""


@app.route("/favicon.ico")
def favicon():
    svg = (
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 36 36">'
        '<rect width="36" height="36" rx="10" fill="#0078D4"/>'
        '<path d="M10 24L16.5 10L21 19L17.5 24H10Z" fill="#fff"/>'
        '<path d="M18.5 13L26 24H18.5L21 19L18.5 13Z" fill="#7dd3fc"/></svg>'
    )
    return svg, 200, {"Content-Type": "image/svg+xml", "Cache-Control": "public, max-age=86400"}


@app.route("/api/health")
def health():
    return jsonify({"status": "ok", "questions": len(load_questions()), "kb_docs": len(load_kb_docs())})


@app.route("/api/bootstrap")
def api_bootstrap():
    return jsonify({
        "modules": load_modules(),
        "questions": load_questions(),
        "readme": load_readme(),
        "kb_docs": load_kb_docs(),
    })


@app.route("/api/kb/download")
def api_kb_download():
    kb_path = os.path.join(DATA_DIR, "kb_qa.json")
    return send_file(kb_path, as_attachment=True, download_name="azure_integration_qa_db.json", mimetype="application/json")


@app.route("/api/readme/raw")
def api_readme_raw():
    return send_file(os.path.join(BASE_DIR, "README.md"), as_attachment=True, download_name="README.md", mimetype="text/markdown")


@app.route("/api/youtube/resolve")
def api_youtube_resolve():
    query = request.args.get("q", "").strip() or "Azure Integration Services full course Microsoft"
    preferred_id = request.args.get("video_id", "").strip()
    try:
        min_minutes = int(request.args.get("min_minutes", "20"))
    except ValueError:
        min_minutes = 20
    prefer_playlist = request.args.get("prefer_playlist", "false").lower() in ("1", "true", "yes")
    return jsonify(resolve_official_youtube(query, preferred_id, min_minutes=min_minutes, prefer_playlist=prefer_playlist))


@app.route("/api/bot/ask", methods=["POST"])
def api_bot_ask():
    payload = request.get_json(silent=True) or {}
    query = (payload.get("query") or "").strip()
    provider = (payload.get("provider") or "built-in").strip().lower()
    api_key = (payload.get("api_key") or "").strip()
    allow_web_proxy = bool(payload.get("allow_web_proxy", True))

    if not query:
        return jsonify({"error": "Empty query"}), 400

    rag_hits = retrieve_rag(query, top_k=3)
    top_conf = rag_hits[0]["confidence"] if rag_hits else 0.0

    web_hits = []
    mode = "rag_json_db"
    if top_conf < 0.58 and allow_web_proxy:
        web_hits = _invisible_search_proxy(query)
        mode = "hybrid_rag_web" if (rag_hits and top_conf >= 0.30) else "web_proxy_rag"

    llm_answer, llm_used = _synthesize_with_llm(provider, api_key, query, rag_hits, web_hits)

    if llm_answer:
        answer = llm_answer
    elif rag_hits and top_conf >= 0.45:
        primary = rag_hits[0]["doc"]
        parts = [f"**{primary.get('title')}**\n\n{primary.get('answer', '')}"]
        if len(rag_hits) > 1 and rag_hits[1]["confidence"] >= 0.35:
            sec = rag_hits[1]["doc"]
            parts.append(f"**Related ({sec.get('id')} — {sec.get('title')}):**\n{sec.get('answer', '')[:380]}...")
        answer = "\n\n---\n\n".join(parts)
    elif web_hits:
        answer = (
            f"I didn't find a high-confidence match in the local JSON DB (`{round(top_conf*100)}%`), "
            f"so my **invisible search proxy** retrieved live official documentation below:"
        )
    else:
        answer = (
            "No exact match found in the JSON DB and live search proxy returned no external snippets. "
            "Try rephrasing with Azure service terms (Logic Apps, Service Bus, Functions, Event Grid, Event Hubs, APIM)."
        )

    citations = [
        {"id": h["doc"].get("id"), "title": h["doc"].get("title"), "section": h["doc"].get("section")}
        for h in rag_hits
    ]

    return jsonify({
        "mode": mode,
        "confidence": top_conf,
        "llm_used": llm_used,
        "answer": answer,
        "citations": citations,
        "web_results": web_hits,
    })


@app.route("/static/<path:filename>")
def serve_static(filename):
    return send_from_directory(STATIC_DIR, filename)


if __name__ == "__main__":
    port = int(os.environ.get("PORT", "5000"))
    app.run(host="0.0.0.0", port=port, debug=False)
