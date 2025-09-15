import os
import json

# This module now mainly exposes helpers reused by providers.
# The direct Gemini calls are retained for backward-compatibility,
# but main paths should go through app.llm_providers.get_provider().

try:
    import google.generativeai as genai
except ImportError:
    genai = None

try:
    from dotenv import load_dotenv  # optional
    load_dotenv()
except Exception:
    pass

def _get_api_key() -> str | None:
    return os.getenv("GEMINI_API_KEY") or os.getenv("GOOGLE_API_KEY")

def _response_text(resp) -> str:
    """Try to pull a plain string from Gemini response without regex."""
    if hasattr(resp, "text") and isinstance(resp.text, str) and resp.text.strip():
        return resp.text
    cand = getattr(resp, "candidates", None)
    if cand and len(cand) > 0:
        c0 = cand[0]
        t = getattr(c0, "content", None)
        if isinstance(t, str) and t.strip():
            return t
        return str(c0)
    return str(resp)

def _strip_code_fences(s: str) -> str:
    """Remove ```...``` or ```json ...``` fences if present (no regex)."""
    if not isinstance(s, str):
        return s
    t = s.strip()
    if t.startswith("```"):
        lines = t.splitlines()
        lines = lines[1:]
        if lines and lines[-1].strip().startswith("```"):
            lines = lines[:-1]
        return "\n".join(lines).strip()
    return t

def _balanced_json_slice(text: str) -> str | None:
    """Find first balanced {...} or [...] block (ignoring braces inside quotes)."""
    if not text:
        return None
    start_idx = None
    start_ch = None
    for i, ch in enumerate(text):
        if ch in "{[":
            start_idx = i
            start_ch = ch
            break
    if start_idx is None:
        return None

    end_ch = "}" if start_ch == "{" else "]"
    depth = 0
    in_str = False
    esc = False
    for i in range(start_idx, len(text)):
        c = text[i]
        if in_str:
            if esc:
                esc = False
            elif c == "\\":
                esc = True
            elif c == '"':
                in_str = False
        else:
            if c == '"':
                in_str = True
            elif c == start_ch:
                depth += 1
            elif c == end_ch:
                depth -= 1
                if depth == 0:
                    return text[start_idx : i + 1]
    return None

def _safe_parse_json(text: str):
    """Best-effort JSON parse: raw -> (strip fences) -> balanced slice parse."""
    if not text:
        return None
    try:
        return json.loads(text)
    except Exception:
        pass
    stripped = _strip_code_fences(text)
    if stripped != text:
        try:
            return json.loads(stripped)
        except Exception:
            pass
    sl = _balanced_json_slice(stripped)
    if sl:
        try:
            return json.loads(sl)
        except Exception:
            pass
    return None

def _normalize_recipe_obj(d: dict):
    """Ensure consistent keys; lowercase nutrition keys."""
    if not isinstance(d, dict):
        return None
    title = d.get("title") or "Generated Recipe"
    ingredients = d.get("ingredients") or []
    instructions = d.get("instructions") or []
    nutrition = d.get("nutrition") or {}
    if isinstance(nutrition, dict):
        nutrition = { (k or "").lower(): v for k, v in nutrition.items() }
    return {
        "title": title,
        "ingredients": ingredients,
        "instructions": instructions,
        "nutrition": nutrition,
    }

# --- Back-compat direct Gemini paths (optional) ---

def generate_recipes_structs(ingredients, preferences=None, k=3, max_tokens=1600):
    api_key = _get_api_key()
    if genai is None or not api_key:
        base_ings = [
            "1 onion, chopped",
            "1 tomato, chopped",
            "1 clove garlic, minced",
            "1 cup cooked chicken, shredded",
            "2 slices bread",
            "1/4 cup shredded cheese",
        ]
        base_instr = [
            "Sauté onion and garlic in a pan until softened.",
            "Add chopped tomato and cook for 2–3 minutes.",
            "Stir in shredded chicken.",
            "Spread mixture evenly on bread slices.",
            "Top with shredded cheese and broil until melted.",
        ]
        base_nut = {
            "calories": "~350",
            "protein": "High",
            "fat": "Low",
            "carbohydrates": "Medium",
        }
        return [
            _normalize_recipe_obj({
                "title": f"Demo Garlic Chicken Toast Variant {i+1}",
                "ingredients": base_ings,
                "instructions": base_instr,
                "nutrition": base_nut,
            })
            for i in range(k)
        ]

    genai.configure(api_key=api_key)
    prompt = (
        "You are a helpful chef assistant.\n"
        f"Given these ingredients: {', '.join(ingredients)}\n"
        f"User preferences: {preferences or {}}\n\n"
        f"Produce a JSON ARRAY of EXACTLY {k} different recipes.\n"
        "Each item MUST be an object with:\n"
        "- title (string)\n"
        "- ingredients (array of strings)\n"
        "- instructions (array of strings)\n"
        "- nutrition (object with keys: calories, protein, fat, carbohydrates)\n\n"
        "Return ONLY the JSON array. No prose. No markdown. No code fences."
    )
    try:
        model = genai.GenerativeModel("gemini-1.5-flash")
        resp = model.generate_content(prompt)
        text = _response_text(resp)
    except Exception as e:
        return [{
            "title": "Generation error",
            "ingredients": ingredients,
            "instructions": [f"Error: {e}"],
            "nutrition": {},
        }]

    parsed = _safe_parse_json(text)
    if isinstance(parsed, list):
        out = []
        for item in parsed[:k]:
            norm = _normalize_recipe_obj(item)
            if norm:
                out.append(norm)
        return out
    if isinstance(parsed, dict):
        norm = _normalize_recipe_obj(parsed)
        return [norm] if norm else []
    return []

def generate_recipe_struct(ingredients, preferences=None, max_tokens=800):
    items = generate_recipes_structs(ingredients, preferences, k=1, max_tokens=max_tokens)
    return items[0] if items else {
        "title": "Generated recipe (raw)",
        "ingredients": ingredients,
        "instructions": [],
        "nutrition": {},
    }

def generate_substitutes(ingredient: str, max_tokens: int = 200):
    api_key = _get_api_key()
    demo_subs = {
        "chili flakes": ["cayenne pepper", "paprika", "crushed red pepper", "hot sauce"],
        "chilli flakes": ["cayenne pepper", "paprika", "crushed red pepper", "hot sauce"],
        "garlic": ["garlic powder", "shallots", "onion", "garlic-infused oil"],
        "butter": ["olive oil", "ghee", "coconut oil", "margarine"],
    }
    if genai is None or not api_key:
        key = (ingredient or "").strip().lower()
        return demo_subs.get(key, ["No demo substitute available"])

    genai.configure(api_key=api_key)
    prompt = (
        'You are a culinary assistant.\n'
        f'Given a single ingredient: "{ingredient}",\n'
        "return a JSON array of up to 8 common substitutes (just the list of names). "
        "Return ONLY the JSON array — no prose, no markdown."
    )
    try:
        model = genai.GenerativeModel("gemini-1.5-flash")
        resp = model.generate_content(prompt)
        text = _response_text(resp)
    except Exception:
        return []

    parsed = _safe_parse_json(text)
    if isinstance(parsed, list) and all(isinstance(x, str) for x in parsed):
        return parsed

    text = (text or "").replace("\r", "\n")
    text = _strip_code_fences(text)
    parts = []
    for chunk in text.split("\n"):
        for p in chunk.split(","):
            p = p.strip(" •\t")
            if p:
                parts.append(p)
    return parts[:8] if parts else []
