# backend/app/vision.py
import io
import os
import base64
import json
from typing import Dict, List, Any, Tuple, Optional
from collections import defaultdict
from PIL import Image, UnidentifiedImageError

# ---------------- Optional WordNet (semantic “food” check) ----------------
_HAS_WN = False
wn = None
try:
    from nltk.corpus import wordnet as wn  # type: ignore
    _HAS_WN = True
except Exception:
    _HAS_WN = False
    wn = None

# =========================
#   ENV – CONFIG KNOBS
# =========================

# Provider: "openai" | "gemini"
VLM_PROVIDER = os.getenv("FOOD_VLM_PROVIDER", "gemini").lower()
VLM_MODEL = os.getenv("FOOD_VLM_MODEL", "gemini-1.5-flash").strip()  # default chosen per provider below
OPENAI_API_KEY = os.getenv("OPENAI_API_KEY", "").strip()
GOOGLE_API_KEY = os.getenv("GEMINI_API_KEY", "").strip()

# Filtering policy
FILTER_MODE = os.getenv("FOOD_FILTER_MODE", "wordnet").lower()

def _parse_csv_env(name: str) -> set[str]:
    raw = os.getenv(name, "")
    return {s.strip().lower() for s in raw.split(",") if s.strip()}

INCLUDE = _parse_csv_env("FOOD_INCLUDE")
EXCLUDE = _parse_csv_env("FOOD_EXCLUDE")

# Fallback deny list ONLY if WordNet isn’t available and EXCLUDE is not set
DEFAULT_EXCLUDE = {
    "person", "dining table", "table", "chair", "couch", "bed", "toilet", "sink",
    "tv", "laptop", "keyboard", "mouse", "cell phone", "remote", "book",
    "car", "bus", "truck", "motorcycle", "bicycle", "boat",
    "dog", "cat", "horse", "bird", "bowl", "plate", "utensil",
}

# WordNet “food-like” hypernym hints (env overridable)
FOOD_WN_HINTS = [h.strip().lower() for h in os.getenv(
    "FOOD_WN_HINTS",
    "food,edible,fruit,vegetable,meat,fish,seafood,bread,dairy,cheese,egg,"
    "cereal,grain,nut,spice,herb,condiment,beverage,drink"
).split(",") if h.strip()]

# VLM decoding parameters
VLM_TEMPERATURE = float(os.getenv("FOOD_VLM_TEMPERATURE", "0.2"))
VLM_MAX_TOKENS = int(os.getenv("FOOD_VLM_MAX_TOKENS", "800"))

# Label normalization map (no regex)
# Add more with FOOD_LABEL_NORMALIZE="roma>tomato,garlic clove>garlic"
def _parse_norm_env(raw: str) -> Dict[str, str]:
    m: Dict[str, str] = {}
    if not raw:
        return m
    parts = [p for p in raw.split(",") if ">" in p]
    for p in parts:
        a, b = p.split(">", 1)
        a = a.strip().lower()
        b = b.strip().lower()
        if a and b:
            m[a] = b
    return m

ENV_NORM = _parse_norm_env(os.getenv("FOOD_LABEL_NORMALIZE",""))

_BASE_NORM = {
    # onions
    "red onion": "onion",
    "white onion": "onion",
    "yellow onion": "onion",
    "shallot": "onion",
    "spring onion": "onion",
    "scallion": "onion",
    # garlic
    "garlic clove": "garlic",
    "garlic bulb": "garlic",
    # potato
    "russet potato": "potato",
    "new potato": "potato",
    # tomatoes
    "roma": "tomato",
    "cherry tomato": "tomato",
    "tomatoes": "tomato",
    # peppers
    "capsicum": "pepper",
    "bell pepper": "pepper",
    # chilis
    "green chili": "chili",
    "red chili": "chili",
}

# =========================
#   Utilities
# =========================

def _pil_from_bytes(b: bytes) -> Image.Image:
    if not b:
        raise ValueError("Empty image data")
    try:
        return Image.open(io.BytesIO(b)).convert("RGB")
    except UnidentifiedImageError as e:
        raise ValueError("Uploaded file is not a valid image") from e

def _img_to_data_url(img: Image.Image, fmt: str = "JPEG", quality: int = 90) -> str:
    buf = io.BytesIO()
    img.save(buf, format=fmt, quality=quality)
    b64 = base64.b64encode(buf.getvalue()).decode("utf-8")
    mime = "image/jpeg" if fmt.upper() == "JPEG" else f"image/{fmt.lower()}"
    return f"data:{mime};base64,{b64}"

def _wordnet_is_food(label: str) -> bool:
    if not _HAS_WN or wn is None:
        return False
    label = (label or "").replace("_", " ").lower()
    try:
        syns = wn.synsets(label)
        if not syns and label.endswith("s"):
            syns = wn.synsets(label[:-1])
        for syn in syns:
            for h in syn.closure(lambda s: s.hypernyms()):
                for ln in h.lemma_names():
                    lnl = ln.lower()
                    for hint in FOOD_WN_HINTS:
                        if hint in lnl:
                            return True
    except Exception:
        pass
    return False

def _accept_label(label: str) -> bool:
    n = (label or "").lower()
    if FILTER_MODE == "wordnet":
        if _HAS_WN and wn is not None:
            return _wordnet_is_food(n)
        return n not in (EXCLUDE or DEFAULT_EXCLUDE)
    if FILTER_MODE == "include":
        return (not INCLUDE) or n in INCLUDE
    if FILTER_MODE == "exclude":
        return n not in (EXCLUDE or DEFAULT_EXCLUDE)
    return True

def _normalize_label(name: str) -> str:
    n = (name or "").lower()
    if n in ENV_NORM:
        return ENV_NORM[n]
    if n in _BASE_NORM:
        return _BASE_NORM[n]
    # light contains checks (no regex)
    if "onion" in n: return "onion"
    if "garlic" in n: return "garlic"
    if "potato" in n: return "potato"
    if "tomato" in n: return "tomato"
    return n

# =========================
#   VLM Adapters
# =========================

def _call_openai_vision(img: Image.Image) -> Dict[str, Any]:
    """
    Calls OpenAI Responses API with an image and asks for strict JSON:
    { "ingredients": [ {"name": "onion", "count": 3}, ... ] }
    """
    try:
        from openai import OpenAI  # pip install openai>=1.3
    except Exception as e:
        raise RuntimeError("openai package is not installed") from e
    if not OPENAI_API_KEY:
        raise RuntimeError("OPENAI_API_KEY is not set")

    model = VLM_MODEL or "gpt-4o-mini"
    client = OpenAI(api_key=OPENAI_API_KEY)

    instruction = (
        "You are a vision model that lists ONLY edible food ingredients present in the photo. "
        "Do not mention containers, bowls, tables, utensils, or non-food items. "
        "Group identical items and return approximate counts (whole items only). "
        "If unsure about an item, omit it rather than guessing. "
        "Output STRICT JSON with this schema:\n"
        "{ \"ingredients\": [ {\"name\": string, \"count\": integer} ] }\n"
        "Names should be generic (e.g., 'onion', 'garlic', 'potato', 'tomato'). "
        "No extra keys, no prose."
    )

    img_url = _img_to_data_url(img, fmt="JPEG", quality=90)

    resp = client.responses.create(
        model=model,
        temperature=VLM_TEMPERATURE,
        max_output_tokens=VLM_MAX_TOKENS,
        input=[
            {
                "role": "user",
                "content": [
                    {"type": "input_text", "text": instruction},
                    {"type": "input_image", "image_url": img_url},
                ],
            }
        ],
        # response_format can help enforce JSON for some models
        response_format={"type": "json_object"},
    )

    # OpenAI Responses API returns a message object with content parts
    try:
        text = resp.output_text
    except Exception:
        # compatibility: extract the first text
        text = ""
        for c in getattr(resp, "output", []) or []:
            if getattr(c, "content", None):
                for part in c.content:
                    if getattr(part, "text", None):
                        text = part.text
                        break

    if not text:
        raise RuntimeError("OpenAI returned empty content")

    try:
        data = json.loads(text)
        if not isinstance(data, dict) or "ingredients" not in data:
            raise ValueError("Invalid JSON structure")
        return data
    except Exception as e:
        raise RuntimeError(f"Failed to parse OpenAI JSON: {e}. Raw: {text[:200]}")

def _call_gemini_vision(img: Image.Image) -> Dict[str, Any]:
    """
    Calls Google Gemini with an image and asks for strict JSON.
    """
    try:
        import google.generativeai as genai  # pip install google-generativeai
    except Exception as e:
        raise RuntimeError("google-generativeai package is not installed") from e
    if not GOOGLE_API_KEY:
        raise RuntimeError("GOOGLE_API_KEY is not set")

    model_name = VLM_MODEL or "gemini-1.5-flash"
    genai.configure(api_key=GOOGLE_API_KEY)
    model = genai.GenerativeModel(model_name)

    instruction = (
        "You are a vision model that lists ONLY edible food ingredients present in the photo. "
        "Exclude containers, bowls, tables, utensils, and non-food items. "
        "Group identical items and return approximate counts (whole items only). "
        "If unsure about an item, omit it. "
        "Return STRICT JSON exactly matching:\n"
        "{ \"ingredients\": [ {\"name\": string, \"count\": integer} ] }"
    )

    # Gemini accepts PIL image directly wrapped as bytes
    buf = io.BytesIO()
    img.save(buf, format="JPEG", quality=90)
    image_bytes = buf.getvalue()

    rsp = model.generate_content(
        [instruction, {"mime_type": "image/jpeg", "data": image_bytes}],
        generation_config={"temperature": VLM_TEMPERATURE, "max_output_tokens": VLM_MAX_TOKENS},
    )

    text = rsp.text if hasattr(rsp, "text") else ""
    if not text:
        # try candidates
        try:
            text = rsp.candidates[0].content.parts[0].text
        except Exception:
            pass

    if not text:
        raise RuntimeError("Gemini returned empty content")

    # Some Gemini models wrap JSON in markdown fences; try to locate JSON first char
    text_stripped = text.strip()
    # Avoid regex by simple trimming
    if text_stripped.startswith("```"):
        # find first { and last }
        start = text_stripped.find("{")
        end = text_stripped.rfind("}")
        if start != -1 and end != -1 and end > start:
            text_stripped = text_stripped[start:end+1]

    try:
        data = json.loads(text_stripped)
        if not isinstance(data, dict) or "ingredients" not in data:
            raise ValueError("Invalid JSON structure")
        return data
    except Exception as e:
        raise RuntimeError(f"Failed to parse Gemini JSON: {e}. Raw: {text[:200]}")

# =========================
#   Public API
# =========================

def detect_ingredients_from_image(image_bytes: bytes) -> Dict[str, Any]:
    """
    Detect and/or tag ingredients from an image using a Vision LLM.

    Returns:
      {
        "mode": "vlm",
        "detected": [{"name": str, "count": int, "confidence": float}, ...],
        "boxes": [],
        "filter": { ... }
      }
    """
    img = _pil_from_bytes(image_bytes)

    # --- 1) Ask the VLM for ingredients as strict JSON ---
    if VLM_PROVIDER == "gemini":
        raw = _call_gemini_vision(img)
        provider = "gemini"
        model = VLM_MODEL or "gemini-1.5-flash"
    else:
        raw = _call_openai_vision(img)
        provider = "openai"
        model = VLM_MODEL or "gpt-4o-mini"

    # Expect: {"ingredients": [{"name": "...", "count": 3}, ...]}
    ingreds = raw.get("ingredients") or []
    cleaned: Dict[str, List[int]] = defaultdict(list)

    for item in ingreds:
        try:
            name = str(item.get("name", "")).strip().lower()
            count = int(item.get("count", 1))
        except Exception:
            continue
        if not name:
            continue
        # normalization + filtering
        name = _normalize_label(name)
        if not _accept_label(name):
            continue
        if FILTER_MODE == "include" and INCLUDE:
            if name not in INCLUDE:
                continue
        if FILTER_MODE in ("exclude", "wordnet"):
            # extra deny for obvious non-food leftovers
            if name in (EXCLUDE or DEFAULT_EXCLUDE):
                continue
        # counts should be positive small integers
        count = max(1, min(count, 100))
        cleaned[name].append(count)

    detected = []
    for n, counts in cleaned.items():
        # Use average count if multiple tiles/estimates came back
        avg = sum(counts) / max(1, len(counts))
        detected.append({"name": n, "count": int(round(avg)), "confidence": 0.9})

    # sort by count desc, then name
    detected.sort(key=lambda d: (-d["count"], d["name"]))

    return {
        "mode": "vlm",
        "detected": detected,
        "boxes": [],   # VLMs don’t return stable boxes in a standard way; omitted
        "filter": {
            "provider": provider,
            "model": model,
            "filter_mode": FILTER_MODE,
            "include_count": len(INCLUDE),
            "exclude_count": len(EXCLUDE or DEFAULT_EXCLUDE) if FILTER_MODE in ("wordnet", "exclude") else 0,
            "wordnet_loaded": bool(_HAS_WN and wn is not None),
            "temperature": VLM_TEMPERATURE,
        },
    }
