"""Build script: consolidates RAG JSON DB and encrypts HTML, CSS, and JS assets."""
import base64
import glob
import hashlib
import hmac
import json
import os
import secrets

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
DATA_DIR = os.path.join(BASE_DIR, "data")
SRC_DIR = os.path.join(BASE_DIR, "src")
ENC_DIR = os.path.join(BASE_DIR, "static", "enc")


def sha256_ctr_crypt(data: bytes, key: bytes, iv: bytes) -> bytes:
    """Pure-stdlib SHA-256 Counter Mode stream cipher (matches static/boot.js)."""
    out = bytearray(len(data))
    counter = 0
    pos = 0
    while pos < len(data):
        ctr_bytes = counter.to_bytes(4, "big")
        block = hashlib.sha256(key + iv + ctr_bytes).digest()
        take = min(32, len(data) - pos)
        for i in range(take):
            out[pos + i] = data[pos + i] ^ block[i]
        pos += take
        counter += 1
    return bytes(out)


def encrypt_payload(plaintext: str, key: bytes) -> dict:
    iv = secrets.token_bytes(16)
    raw = plaintext.encode("utf-8")
    ciphertext = sha256_ctr_crypt(raw, key, iv)
    tag = hmac.new(key, iv + ciphertext, hashlib.sha256).digest()
    return {
        "alg": "SHA256-CTR-HMAC",
        "iv": base64.b64encode(iv).decode("ascii"),
        "hmac": base64.b64encode(tag).decode("ascii"),
        "ct": base64.b64encode(ciphertext).decode("ascii"),
    }


def build_kb_json() -> list:
    """Consolidate modules, 300 Q&As, and README chunks into data/kb_qa.json."""
    docs = []
    modules_path = os.path.join(DATA_DIR, "modules.json")
    with open(modules_path, "r", encoding="utf-8") as f:
        modules = json.load(f)

    for sec in modules.get("sections", []):
        guide = sec.get("fresherGuide", {})
        cheat = sec.get("cheatsheet", {})
        docs.append({
            "id": f"MOD-{sec['id']}",
            "type": "module_cheatsheet",
            "section": sec["id"],
            "title": f"{sec['name']} — Overview & Cheatsheet",
            "tags": [sec["name"], sec["shortName"], "cheatsheet", "overview"],
            "content": " ".join([
                sec.get("tagline", ""),
                guide.get("mentalModel", ""),
                " ".join(guide.get("coreConcepts", [])),
                " ".join(cheat.get("interviewGold", [])),
                " ".join(cheat.get("limitsToRemember", [])),
            ]),
            "answer": (
                f"{sec['tagline']}\n\nMental Model: {guide.get('mentalModel', '')}\n\n"
                f"Interview Gold:\n- " + "\n- ".join(cheat.get("interviewGold", []))
            ),
        })

    for q_file in sorted(glob.glob(os.path.join(DATA_DIR, "questions_*.json"))):
        with open(q_file, "r", encoding="utf-8") as f:
            items = json.load(f)
        for q in items:
            docs.append({
                "id": q["id"],
                "type": "scenario_qa",
                "section": q["section"],
                "experience_band": q["experience_band"],
                "difficulty": q["difficulty"],
                "title": q["title"],
                "scenario": q["scenario"],
                "tags": q.get("key_concepts", []),
                "content": f"{q['title']} {q['scenario']} {q['answer']} {' '.join(q.get('key_concepts', []))} {q.get('anti_pattern', '')}",
                "answer": (
                    f"**Scenario:** {q['scenario']}\n\n"
                    f"**Solution:** {q['answer']}\n\n"
                    f"**Follow-up Probe:** {q.get('follow_up_probe', '')}\n"
                    f"**Avoid Anti-Pattern:** {q.get('anti_pattern', '')}"
                ),
            })

    readme_path = os.path.join(BASE_DIR, "README.md")
    if os.path.exists(readme_path):
        with open(readme_path, "r", encoding="utf-8") as f:
            readme_text = f.read()
        sections = readme_text.split("\n## ")
        for idx, chunk in enumerate(sections[1:], start=1):
            lines = chunk.splitlines()
            heading = lines[0].strip() if lines else f"Section {idx}"
            body = "\n".join(lines[1:]).strip()
            if len(body) > 40:
                docs.append({
                    "id": f"DOC-{idx:02d}",
                    "type": "handbook_section",
                    "section": "summary",
                    "title": f"Handbook: {heading}",
                    "tags": ["readme", "summary", "handbook"],
                    "content": f"{heading} {body[:2500]}",
                    "answer": body[:1400],
                })

    kb_out = os.path.join(DATA_DIR, "kb_qa.json")
    with open(kb_out, "w", encoding="utf-8") as f:
        json.dump({
            "name": "Azure Integration Engineer Roadmap RAG Knowledge Base",
            "version": "1.0.0",
            "total_documents": len(docs),
            "documents": docs,
        }, f, indent=2, ensure_ascii=False)
    print(f"Built {kb_out} with {len(docs)} RAG documents.")
    return docs


def build_encrypted_bundle():
    os.makedirs(ENC_DIR, exist_ok=True)
    key = secrets.token_bytes(32)

    with open(os.path.join(SRC_DIR, "app.html"), "r", encoding="utf-8") as f:
        html_raw = f.read()
    with open(os.path.join(SRC_DIR, "styles.css"), "r", encoding="utf-8") as f:
        css_raw = f.read()

    js_parts = []
    for js_name in ["diagrams.js", "bot.js", "app.js"]:
        with open(os.path.join(SRC_DIR, js_name), "r", encoding="utf-8") as f:
            js_parts.append(f"/* === {js_name} === */\n" + f.read())
    js_bundle = "\n\n".join(js_parts)

    assets = {
        "app.html.enc": encrypt_payload(html_raw, key),
        "styles.css.enc": encrypt_payload(css_raw, key),
        "app.bundle.js.enc": encrypt_payload(js_bundle, key),
    }

    for fname, payload in assets.items():
        with open(os.path.join(ENC_DIR, fname), "w", encoding="utf-8") as f:
            json.dump(payload, f)

    # Split obfuscated key shares inside manifest so static bundles stay encrypted
    mask = secrets.token_bytes(32)
    masked_key = bytes(a ^ b for a, b in zip(key, mask))
    manifest = {
        "cipher": "SHA256-CTR-HMAC",
        "build_id": secrets.token_hex(8),
        "s1": base64.b64encode(mask).decode("ascii"),
        "s2": base64.b64encode(masked_key).decode("ascii"),
        "files": list(assets.keys()),
    }
    with open(os.path.join(ENC_DIR, "manifest.json"), "w", encoding="utf-8") as f:
        json.dump(manifest, f)

    print(f"Encrypted HTML/CSS/JS bundles written to {ENC_DIR}")


if __name__ == "__main__":
    build_kb_json()
    build_encrypted_bundle()
