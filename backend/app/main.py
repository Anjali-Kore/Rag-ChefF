import os
import datetime
import secrets
import logging
from typing import List, Optional, Dict, Any

from fastapi import (
    FastAPI, HTTPException, Depends, Request, Response,
    UploadFile, File, Query, Header
)
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, EmailStr
from motor.motor_asyncio import AsyncIOMotorClient
from bson import ObjectId
from bson.errors import InvalidId

# ---- Auth helpers ----
from app.auth import (
    get_password_hash,
    verify_password,
    create_access_token,
    decode_token,
    ACCESS_TOKEN_EXPIRE_MINUTES,
)

# ---- Provider chain ----
from app.llm_providers import get_provider

# ---- Vision ----
from app.vision import detect_ingredients_from_image

# =====================================================================
# Logging
# =====================================================================
LOG_LEVEL = os.getenv("LOG_LEVEL", "INFO").upper()
logger = logging.getLogger("ragchef")
try:
    logger.setLevel(getattr(logging, LOG_LEVEL, logging.INFO))
except Exception:
    logger.setLevel(logging.INFO)

# --- make our logs visible in the uvicorn console ---
uvicorn_err = logging.getLogger("uvicorn.error")
if uvicorn_err.handlers:
    for h in uvicorn_err.handlers:
        if h not in logger.handlers:
            logger.addHandler(h)
else:
    import sys
    sh = logging.StreamHandler(sys.stdout)
    sh.setFormatter(logging.Formatter("%(levelname)s [%(name)s] %(message)s"))
    logger.addHandler(sh)
logger.propagate = False

# =====================================================================
# Environment / Config
# =====================================================================
MONGO_URL = os.getenv("MONGODB_URL", "mongodb://localhost:27017")
MONGO_DB = os.getenv("MONGODB_DB", "ragchef")

IN_PRODUCTION = bool(os.getenv("PRODUCTION"))
COOKIE_SECURE = True if IN_PRODUCTION else False
COOKIE_SAMESITE = os.getenv("COOKIE_SAMESITE", "lax")  # "lax" | "none" | "strict"

# CSRF
CSRF_COOKIE_NAME = "csrf_token"
CSRF_HEADER = "x-csrf-token"
ENFORCE_CSRF = os.getenv("ENFORCE_CSRF", "true").lower() not in ("0", "false", "no")

# Upload limits
MAX_UPLOAD_MB = float(os.getenv("MAX_UPLOAD_MB", "8"))
MAX_UPLOAD_BYTES = int(MAX_UPLOAD_MB * 1024 * 1024)

# =====================================================================
# Mongo setup
# =====================================================================
client = AsyncIOMotorClient(MONGO_URL)
db = client[MONGO_DB]
users = db["users"]

# =====================================================================
# FastAPI & CORS
# =====================================================================
app = FastAPI(title="RAG Chef – Backend")

app.add_middleware(
    CORSMiddleware,
    allow_origins=os.getenv("CORS_ALLOW_ORIGINS", "http://localhost:3000").split(","),
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
    expose_headers=["X-CSRF-Token", "X-Recipe-Source"],
)

provider = get_provider()

# =====================================================================
# Models
# =====================================================================
class SignupIn(BaseModel):
    username: str
    email: EmailStr
    password: str

class LoginIn(BaseModel):
    username: str
    password: str

class PreferencesIn(BaseModel):
    diet: List[str] = []
    preferredCuisines: List[str] = []

class RecipeRequest(BaseModel):
    ingredients: List[str]
    preferences: Optional[dict] = {}

class SubstituteRequest(BaseModel):
    ingredient: str

class RecipeIn(BaseModel):
    title: str
    ingredients: List[str]
    instructions: List[str]
    nutrition: Dict[str, Any] = {}

# =====================================================================
# Helpers
# =====================================================================
def _now_utc():
    return datetime.datetime.now(datetime.timezone.utc)

def _to_oid_or_none(value):
    try:
        return ObjectId(str(value))
    except (InvalidId, TypeError):
        return None

def _oid_str(value):
    if isinstance(value, ObjectId):
        return str(value)
    try:
        return str(ObjectId(str(value)))
    except (InvalidId, TypeError):
        return str(value) if value is not None else ""

def _recipe_full(rec: Dict[str, Any]) -> Dict[str, Any]:
    created_at = rec.get("createdAt")
    return {
        "id":           _oid_str(rec.get("_id")),
        "title":        rec.get("title"),
        "ingredients":  rec.get("ingredients", []),
        "instructions": rec.get("instructions", []),
        "nutrition":    rec.get("nutrition", {}),
        "createdAt":    created_at.isoformat() if created_at else None,
        "llmSource":    rec.get("llmSource"),
    }

def _recipe_summary(rec: Dict[str, Any]) -> Dict[str, Any]:
    first_ings = (rec.get("ingredients") or [])[:3]
    first_step = (rec.get("instructions") or [""])[0] if rec.get("instructions") else ""
    created_at = rec.get("createdAt")
    return {
        "id":        _oid_str(rec.get("_id")),
        "title":     rec.get("title", "Recipe"),
        "createdAt": created_at.isoformat() if created_at else None,
        "preview":   {"ingredients": first_ings, "firstStep": first_step},
        "hasNutrition": bool(rec.get("nutrition")),
    }

def _set_auth_cookies(response: Response, access_token: str):
    response.set_cookie(
        "access_token",
        access_token,
        httponly=True,
        secure=COOKIE_SECURE,
        samesite=COOKIE_SAMESITE,
        max_age=ACCESS_TOKEN_EXPIRE_MINUTES * 60,
        path="/",
    )
    csrf = secrets.token_urlsafe(32)
    response.set_cookie(
        CSRF_COOKIE_NAME,
        csrf,
        httponly=False,
        secure=COOKIE_SECURE,
        samesite=COOKIE_SAMESITE,
        max_age=ACCESS_TOKEN_EXPIRE_MINUTES * 60,
        path="/",
    )
    response.headers["X-CSRF-Token"] = csrf

async def get_current_user(request: Request):
    token = request.cookies.get("access_token")
    if not token:
        raise HTTPException(401, "Not authenticated")
    data = decode_token(token)
    if not data or "username" not in data:
        raise HTTPException(401, "Invalid token")
    user = await users.find_one({"username": data["username"]})
    if not user:
        raise HTTPException(401, "User not found")
    return user

async def require_csrf(request: Request, x_csrf_token: str = Header(None)):
    if not ENFORCE_CSRF:
        return
    if request.method in ("POST", "PUT", "PATCH", "DELETE"):
        cookie_token = request.cookies.get(CSRF_COOKIE_NAME)
        if not cookie_token:
            raise HTTPException(401, "Missing CSRF cookie; please re-login.")
        if not x_csrf_token or cookie_token != x_csrf_token:
            raise HTTPException(403, "CSRF check failed")

def _ensure_size_limit(data: bytes):
    if len(data) > MAX_UPLOAD_BYTES:
        raise HTTPException(413, f"File too large (>{MAX_UPLOAD_MB} MB)")

def _validate_ingredients(ingredients: List[str]):
    if not isinstance(ingredients, list) or len(ingredients) == 0:
        raise HTTPException(422, "At least one ingredient is required")
    if len(ingredients) > 64:
        raise HTTPException(413, "Too many ingredients")

# =====================================================================
# Startup: ensure indexes
# =====================================================================
@app.on_event("startup")
async def ensure_indexes():
    await users.create_index("username", unique=True)
    await users.create_index("email", unique=True)
    await users.create_index("recipes._id")
    logger.info("Startup: indexes ensured; LOG_LEVEL=%s", LOG_LEVEL)

# =====================================================================
# Auth endpoints
# =====================================================================
@app.post("/signup")
async def signup(payload: SignupIn, response: Response):
    if await users.find_one({"username": payload.username}):
        raise HTTPException(400, "Username already exists")
    if await users.find_one({"email": payload.email}):
        raise HTTPException(400, "Email already registered")

    now = _now_utc()
    user_doc = {
        "username":     payload.username,
        "email":        payload.email,
        "passwordHash": get_password_hash(payload.password),
        "preferences":  {"diet": [], "preferredCuisines": []},
        "recipes":      [],
        "feedback":     [],
        "createdAt":    now,
        "updatedAt":    now,
    }
    await users.insert_one(user_doc)

    token = create_access_token({"sub": payload.username})
    _set_auth_cookies(response, token)
    logger.info("Auth: signup username=%s", payload.username)
    return {"message": "Signed up"}

@app.post("/login")
async def login(payload: LoginIn, response: Response):
    user = await users.find_one({"username": payload.username})
    if not user or not verify_password(payload.password, user["passwordHash"]):
        raise HTTPException(401, "Invalid credentials")

    token = create_access_token({"sub": payload.username})
    _set_auth_cookies(response, token)
    logger.info("Auth: login username=%s", payload.username)
    return {"message": "Logged in"}

@app.post("/logout", dependencies=[Depends(require_csrf)])
async def logout(response: Response):
    response.delete_cookie("access_token", path="/")
    response.delete_cookie(CSRF_COOKIE_NAME, path="/")
    logger.info("Auth: logout")
    return {"message": "Logged out"}

# =====================================================================
# Preferences
# =====================================================================
@app.get("/preferences")
async def get_preferences(user=Depends(get_current_user)):
    return user.get("preferences", {"diet": [], "preferredCuisines": []})

@app.put("/preferences", dependencies=[Depends(require_csrf)])
async def set_preferences(payload: PreferencesIn, user=Depends(get_current_user)):
    now = _now_utc()
    await users.update_one(
        {"username": user["username"]},
        {"$set": {"preferences": payload.dict(), "updatedAt": now}}
    )
    logger.info("Prefs: set by user=%s", user["username"])
    return {"preferences": payload.dict()}

@app.delete("/preferences", dependencies=[Depends(require_csrf)])
async def clear_preferences(user=Depends(get_current_user)):
    now = _now_utc()
    defaults = {"diet": [], "preferredCuisines": []}
    await users.update_one(
        {"username": user["username"]},
        {"$set": {"preferences": defaults, "updatedAt": now}}
    )
    logger.info("Prefs: cleared by user=%s", user["username"])
    return {"preferences": defaults}

# =====================================================================
# Ingredient substitutes
# =====================================================================
@app.post("/substitute", dependencies=[Depends(require_csrf)])
async def substitute(req: SubstituteRequest, user=Depends(get_current_user)):
    subs = provider.substitutes(req.ingredient)
    meta = provider.meta()
    logger.info("Substitutes: source=%s user=%s ingredient=%s count=%d",
                meta.get("source", "unknown"), user["username"], req.ingredient, len(subs or []))
    return {
        "substitutes": subs,
        "source": meta.get("source", "unknown"),
        "rag_ready": meta.get("rag_ready", False),
        "rag_error": meta.get("rag_error"),
    }

# =====================================================================
# Recipe generation (Provider-based)
# =====================================================================
@app.post("/recipes/suggest", dependencies=[Depends(require_csrf)])
async def suggest_recipes(
    req: RecipeRequest,
    user=Depends(get_current_user),
    response: Response = None
):
    _validate_ingredients(req.ingredients)
    candidates = provider.suggest_recipes(req.ingredients, req.preferences or {}, k=3)
    if not candidates:
        raise HTTPException(500, "No suggestions available right now.")
    meta = provider.meta()
    if response is not None:
        response.headers["X-Recipe-Source"] = meta.get("source", "unknown")
    logger.info("Suggest: source=%s user=%s ingredients=%d candidates=%d rag_ready=%s",
                meta.get("source", "unknown"),
                user["username"],
                len(req.ingredients or []),
                len(candidates or []),
                meta.get("rag_ready", False))
    return {
        "candidates": candidates,
        "source": meta.get("source", "unknown"),
        "rag_ready": meta.get("rag_ready", False),
        "rag_error": meta.get("rag_error"),
    }

@app.post("/recipes/save", dependencies=[Depends(require_csrf)])
async def save_recipe(payload: RecipeIn, user=Depends(get_current_user)):
    recipe_id = ObjectId()
    doc = {
        "_id":          recipe_id,
        "title":        payload.title,
        "ingredients":  payload.ingredients,
        "instructions": payload.instructions,
        "nutrition":    payload.nutrition,
        "createdAt":    _now_utc(),
    }
    await users.update_one(
        {"username": user["username"]},
        {"$push": {"recipes": doc}, "$set": {"updatedAt": _now_utc()}},
        upsert=True,
    )
    logger.info("Save: user=%s recipe_id=%s title=%s", user["username"], recipe_id, payload.title)
    return {"recipe_id": str(recipe_id), **payload.dict()}

@app.post("/recipes/generate", dependencies=[Depends(require_csrf)])
async def generate_recipe(
    req: RecipeRequest,
    user=Depends(get_current_user),
    response: Response = None
):
    _validate_ingredients(req.ingredients)
    items = provider.suggest_recipes(req.ingredients, req.preferences or {}, k=1)
    data = items[0] if items else {
        "title": "Generated Recipe",
        "ingredients": req.ingredients,
        "instructions": [],
        "nutrition": {},
    }
    meta = provider.meta()
    if response is not None:
        response.headers["X-Recipe-Source"] = meta.get("source", "unknown")

    recipe_id = ObjectId()
    recipe_doc = {
        "_id":          recipe_id,
        "title":        data.get("title", "Generated Recipe"),
        "ingredients":  data.get("ingredients", []),
        "instructions": data.get("instructions", []),
        "nutrition":    data.get("nutrition", {}),
        "createdAt":    _now_utc(),
        "llmSource":    meta.get("source", "unknown"),
    }
    await users.update_one(
        {"username": user["username"]},
        {"$push": {"recipes": recipe_doc}, "$set": {"updatedAt": _now_utc()}},
        upsert=True,
    )
    logger.info("Generate: source=%s user=%s recipe_id=%s title=%s",
                meta.get("source", "unknown"), user["username"], recipe_id, recipe_doc["title"])
    return {
        "recipe_id":   str(recipe_id),
        "title":       recipe_doc["title"],
        "ingredients": recipe_doc["ingredients"],
        "instructions":recipe_doc["instructions"],
        "nutrition":   recipe_doc["nutrition"],
        "source":      meta.get("source", "unknown"),
        "rag_ready":   meta.get("rag_ready", False),
        "rag_error":   meta.get("rag_error"),
    }

@app.get("/recipes/my")
async def my_recipes(user=Depends(get_current_user)):
    raw = user.get("recipes", [])
    return [_recipe_full(r) for r in raw]

@app.get("/recipes/{recipe_id}")
async def recipe_by_id(recipe_id: str, user=Depends(get_current_user)):
    oid = _to_oid_or_none(recipe_id)

    doc = None
    if oid is not None:
        doc = await users.find_one(
            {"username": user["username"], "recipes._id": oid},
            {"recipes.$": 1}
        )

    if not doc:
        doc = await users.find_one(
            {"username": user["username"], "recipes._id": recipe_id},
            {"recipes.$": 1}
        )

    if not doc or not doc.get("recipes"):
        raise HTTPException(404, "Recipe not found")

    rec = doc["recipes"][0]
    return _recipe_full(rec)

# =====================================================================
# Recommendations (accordion-friendly)
# =====================================================================
@app.get("/recommendations")
async def recommendations(
    user=Depends(get_current_user),
    limit: int = Query(5, ge=1, le=50),
    summary: bool = Query(False, description="If true, return lightweight summaries for accordion headers"),
):
    raw = user.get("recipes", [])
    sorted_recipes = sorted(raw, key=lambda r: r.get("createdAt") or _now_utc(), reverse=True)[:limit]
    if summary:
        return {"recommendations": [_recipe_summary(r) for r in sorted_recipes]}
    return {"recommendations": [_recipe_full(r) for r in sorted_recipes]}

# =====================================================================
# Visual ingredient detection (upload + camera)
# =====================================================================
ALLOWED_IMAGE_TYPES = {
    "image/jpeg", "image/jpg", "image/png", "image/webp", "image/heic", "image/heif"
}

@app.post("/ingredients/detect/image", dependencies=[Depends(require_csrf)])
async def detect_from_image(
    file: UploadFile = File(...),
    user=Depends(get_current_user),
):
    if file.content_type not in ALLOWED_IMAGE_TYPES:
        raise HTTPException(400, f"Unsupported content type: {file.content_type}")
    data = await file.read()
    _ensure_size_limit(data)
    try:
        result = detect_ingredients_from_image(data)
        logger.info("Detect[image]: user=%s mode=%s count=%d", user["username"], result.get("mode"), len(result.get("detected", [])))
        return result
    except ValueError as e:
        raise HTTPException(400, str(e))
    except Exception as e:
        raise HTTPException(500, f"Failed to analyze image: {e}")

@app.post("/ingredients/detect/camera", dependencies=[Depends(require_csrf)])
async def detect_from_camera(
    file: UploadFile = File(...),
    user=Depends(get_current_user),
):
    if file.content_type not in ALLOWED_IMAGE_TYPES:
        raise HTTPException(400, f"Unsupported content type: {file.content_type}")
    data = await file.read()
    _ensure_size_limit(data)
    try:
        result = detect_ingredients_from_image(data)
        logger.info("Detect[camera]: user=%s mode=%s count=%d", user["username"], result.get("mode"), len(result.get("detected", [])))
        return result
    except ValueError as e:
        raise HTTPException(400, str(e))
    except Exception as e:
        raise HTTPException(500, f"Failed to analyze image: {e}")

# Optional tiny mock
@app.post("/ingredients/detect")
async def detect_mock(example: Optional[str] = None, user=Depends(get_current_user)):
    if example:
        return {"detected": ["tomato", "onion", "garlic"]}
    return {"detected": []}

# =====================================================================
# Debug
# =====================================================================
@app.get("/debug/model-source")
async def debug_model_source(user=Depends(get_current_user)):
    return provider.meta()

# =====================================================================
# Misc
# =====================================================================
@app.get("/health")
async def health():
    return {"status": "ok"}
