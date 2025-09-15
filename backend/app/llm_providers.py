import os
import time
import logging
from typing import List, Dict, Any, Optional

# Reuse helpers (no regex) + Gemini fallbacks
from app.gemini_client import (
    _safe_parse_json,
    _normalize_recipe_obj,
    generate_recipes_structs as _gemini_generate_list,
    generate_substitutes as _gemini_subs,
)

logger = logging.getLogger("ragchef")

# --- ensure provider logs reach the uvicorn console ---
try:
    uvicorn_err = logging.getLogger("uvicorn.error")
    if uvicorn_err.handlers and not logger.handlers:
        for h in uvicorn_err.handlers:
            logger.addHandler(h)
    level = os.getenv("LOG_LEVEL", "").upper() or uvicorn_err.level
    logger.setLevel(getattr(logging, str(level), logging.INFO))
    logger.propagate = False
except Exception:
    pass


# ------------------------------------------------------------
# Local demo fallback
# ------------------------------------------------------------
class LocalDemoProvider:
    def suggest_recipes(self, ingredients: List[str], preferences: Optional[Dict[str, Any]] = None, k: int = 3):
        base = {
            "title": "Demo Garlic Chicken Toast",
            "ingredients": [
                "1 onion, chopped", "1 tomato, chopped", "1 clove garlic, minced",
                "1 cup cooked chicken, shredded", "2 slices bread", "1/4 cup shredded cheese",
            ],
            "instructions": [
                "Sauté onion and garlic until softened.",
                "Add tomato and cook 2–3 min.",
                "Stir in chicken.",
                "Spread on bread.",
                "Top with cheese and broil.",
            ],
            "nutrition": {"calories": "~350", "protein": "High", "fat": "Low", "carbohydrates": "Medium"},
        }
        out = []
        for i in range(max(1, k)):
            it = dict(base)
            it["title"] = f"{base['title']} Variant {i+1}"
            norm = _normalize_recipe_obj(it)
            if norm:
                out.append(norm)
        return out[:k]

    def substitutes(self, ingredient: str, k: int = 8):
        demo = {
            "chili flakes": ["cayenne pepper", "paprika", "crushed red pepper", "hot sauce"],
            "garlic": ["garlic powder", "shallots", "onion", "garlic-infused oil"],
            "butter": ["olive oil", "ghee", "coconut oil", "margarine"],
        }
        key = (ingredient or "").strip().lower()
        vals = demo.get(key, [])
        return (vals[:k] if vals else ["No demo substitute available"])[:k]


# ------------------------------------------------------------
# Gemini provider (fallback 1)
# ------------------------------------------------------------
class GeminiProvider:
    def suggest_recipes(self, ingredients: List[str], preferences: Optional[Dict[str, Any]] = None, k: int = 3):
        try:
            t0 = time.perf_counter()
            items = _gemini_generate_list(ingredients, preferences, k=k)
            dt = time.perf_counter() - t0
            n = len(items or [])
            logger.info("Provider[Gemini]: %d item(s) in %.2fs", n, dt)
            return items[:k] if isinstance(items, list) else []
        except Exception as e:
            logger.exception("Provider[Gemini]: error %s", e)
            return []

    def substitutes(self, ingredient: str, k: int = 8):
        try:
            t0 = time.perf_counter()
            items = _gemini_subs(ingredient)
            dt = time.perf_counter() - t0
            n = len(items or [])
            logger.info("Provider[Gemini/Subs]: %d item(s) in %.2fs", n, dt)
            return (items or [])[:k]
        except Exception as e:
            logger.exception("Provider[Gemini/Subs]: error %s", e)
            return []


# ------------------------------------------------------------
# RAG provider (primary) with DeepLake ↔ Chroma + embedding healthcheck
# ------------------------------------------------------------
class RAGProvider:
    """
    Retrieval: Chroma (preferred) or DeepLake
    Embeddings: NVIDIA (default) → spaCy fallback (auto if NVIDIA fails)
    LLM: ChatNVIDIA

    Env:
      RAG_ENABLED=true
      RAG_STORE=auto|chroma|deeplake
      RAG_CHROMA_DIR=./chroma_store
      RAG_DATASET_PATH=./my_deeplake/my_deeplake/
      RAG_EMBEDDINGS=auto|nvidia|spacy
      RAG_EMBED_MODEL=NV-Embed-QA
      RAG_SPACY_MODEL=en_core_web_sm
      RAG_LLM=nvidia/llama-3.1-nemotron-51b-instruct
      NVIDIA_API_KEY=...
      # If set, ensure it's the AI endpoint (not integrate):
      # NVIDIA_API_BASE=https://ai.api.nvidia.com/v1
    """
    def __init__(self):
        self.enabled = (os.getenv("RAG_ENABLED", "true").lower() not in ("0", "false", "no"))
        self._ready = False
        self._err: Optional[str] = None
        self._qa = None
        self._init_once()

    @property
    def status(self):
        return {"ready": self._ready, "error": self._err}

    # ----- helpers -----------------------------------------------------
    def _make_embeddings(self):
        """Create embeddings backend with healthcheck + auto-fallback."""
        emb_choice = os.getenv("RAG_EMBEDDINGS", "auto").lower()

        # Prefer NVIDIA unless user forced spacy
        if emb_choice in ("auto", "nvidia"):
            try:
                from langchain_nvidia_ai_endpoints import NVIDIAEmbeddings  # type: ignore
                emb_model = os.getenv("RAG_EMBED_MODEL", "NV-Embed-QA")
                nvidia_emb = NVIDIAEmbeddings(model=emb_model)
                # Healthcheck: one tiny embed to catch 404/function errors early
                try:
                    _ = nvidia_emb.embed_query("rag-healthcheck")
                    logger.info("RAG: using NVIDIAEmbeddings model=%s", emb_model)
                    return nvidia_emb
                except Exception as e:
                    logger.warning("RAG: NVIDIAEmbeddings healthcheck failed (%s). Will try spaCy.", e)
                    if emb_choice == "nvidia":
                        raise  # user forced nvidia, bubble up
            except Exception as e:
                logger.warning("RAG: NVIDIAEmbeddings unavailable: %s", e)
                if emb_choice == "nvidia":
                    raise

        if emb_choice in ("auto", "spacy"):
            try:
                from langchain_community.embeddings.spacy_embeddings import SpacyEmbeddings  # type: ignore
                spacy_model = os.getenv("RAG_SPACY_MODEL", "en_core_web_sm")
                spacy_emb = SpacyEmbeddings(model_name=spacy_model)
                # quick ping to ensure model loads
                _ = spacy_emb.embed_query("rag-healthcheck")
                logger.info("RAG: using SpacyEmbeddings model=%s", spacy_model)
                return spacy_emb
            except Exception as e:
                logger.warning("RAG: SpacyEmbeddings unavailable: %s", e)
                if emb_choice == "spacy":
                    raise

        raise RuntimeError("No embeddings backend available (NVIDIA failed and spaCy not installed).")

    def _make_vectorstore(self, embeddings):
        """Try Chroma first (modern), then DeepLake if present."""
        store_choice = os.getenv("RAG_STORE", "auto").lower()

        # Try langchain-chroma first (avoids deprecation)
        if store_choice in ("auto", "chroma"):
            try:
                try:
                    from langchain_chroma import Chroma  # modern
                except Exception:
                    from langchain_community.vectorstores import Chroma  # fallback import
                persist_dir = os.getenv("RAG_CHROMA_DIR", "./chroma_store")
                os.makedirs(persist_dir, exist_ok=True)
                db = Chroma(persist_directory=persist_dir, embedding_function=embeddings)
                logger.info("RAG: using Chroma store at %s", persist_dir)
                return db, f"chroma:{persist_dir}"
            except Exception as e:
                logger.warning("RAG: Chroma unavailable (%s)", e)
                if store_choice == "chroma":
                    raise

        if store_choice in ("auto", "deeplake"):
            try:
                from langchain_community.vectorstores import DeepLake
                ds_path = os.getenv("RAG_DATASET_PATH", "./my_deeplake/my_deeplake/")
                db = DeepLake(dataset_path=ds_path, embedding=embeddings, read_only=True)
                logger.info("RAG: using DeepLake store at %s", ds_path)
                return db, f"deeplake:{ds_path}"
            except Exception as e:
                logger.warning("RAG: DeepLake unavailable (%s)", e)
                if store_choice == "deeplake":
                    raise

        raise RuntimeError("No vector store available (Chroma and DeepLake both unavailable).")

    # ----- init --------------------------------------------------------
    def _init_once(self):
        if not self.enabled:
            self._err = "RAG disabled by env"
            logger.info("RAG: disabled by env")
            return
        if self._ready:
            return
        try:
            embeddings = self._make_embeddings()

            from langchain.chains import RetrievalQA
            from langchain.prompts import ChatPromptTemplate
            from langchain_nvidia_ai_endpoints import ChatNVIDIA

            db, store_used = self._make_vectorstore(embeddings)
            llm_name = os.getenv("RAG_LLM", "nvidia/llama-3.1-nemotron-51b-instruct")
            llm = ChatNVIDIA(model=llm_name)

            system_prompt = (
                "You are an assistant that provides recipes based ONLY on the user's available ingredients "
                "and optional preferences. Use retrieved context to ground your answers. "
                "If you don't know, say you don't know.\n\n"
                "OUTPUT FORMAT: Return a JSON ARRAY of objects, no prose. Each object must have:\n"
                "- title (string)\n"
                "- ingredients (array of strings; only items the user has; mark extras with '(optional)')\n"
                "- instructions (array of strings; concise steps)\n"
                "- nutrition (object with keys: calories, protein, fat, carbohydrates)\n"
                "{context}"
            )
            prompt = ChatPromptTemplate.from_messages([
                ("system", system_prompt),
                ("human", "{question}"),
            ])

            retriever = db.as_retriever()
            self._qa = RetrievalQA.from_chain_type(
                llm=llm,
                chain_type="stuff",
                retriever=retriever,
                chain_type_kwargs={"prompt": prompt},
                input_key="question",
                return_source_documents=False,
            )
            self._ready = True
            self._err = None
            logger.info(
                "RAG: initialized (store=%s, emb=%s, llm=%s)",
                store_used, os.getenv("RAG_EMBEDDINGS", "auto"), llm_name
            )
        except Exception as e:
            self._ready = False
            self._err = f"RAG init error: {e}"
            logger.exception("RAG: initialization failed: %s", e)

    # ----- API ---------------------------------------------------------
    def suggest_recipes(self, ingredients: List[str], preferences: Optional[Dict[str, Any]] = None, k: int = 3):
        if not self.enabled or not self._ready or not self._qa:
            logger.info("RAG: not ready (enabled=%s, ready=%s)", self.enabled, self._ready)
            return []
        prefs = preferences or {}
        ing_list = ", ".join([str(x) for x in (ingredients or [])])
        question = (
            f"Create EXACTLY {k} different recipes using ONLY these ingredients: { ing_list }.\n"
            f"User preferences: { prefs }.\n"
            "Basic pantry items like salt, pepper, oil, and water are allowed.\n"
            "Mark any ingredient not in the list as '(optional)'.\n"
            "Return ONLY a JSON ARRAY as specified—no markdown."
        )
        try:
            t0 = time.perf_counter()
            result = self._qa.invoke({"question": question})
            dt = time.perf_counter() - t0
            text = result.get("result") if isinstance(result, dict) else str(result)
            parsed = _safe_parse_json(text)
            out = []
            if isinstance(parsed, list):
                for item in parsed[:k]:
                    norm = _normalize_recipe_obj(item)
                    if norm:
                        out.append(norm)
            elif isinstance(parsed, dict):
                norm = _normalize_recipe_obj(parsed)
                if norm:
                    out = [norm]
            logger.info("Provider[RAG]: %d item(s) in %.2fs", len(out), dt)
            return out[:k]
        except Exception as e:
            logger.exception("Provider[RAG]: error %s", e)
            return []

    def substitutes(self, ingredient: str, k: int = 8):
        # Let downstream providers handle substitutes
        return []


# ------------------------------------------------------------
# Provider chain: RAG → Gemini → Local
# ------------------------------------------------------------
class ChainedProvider:
    def __init__(self):
        self._rag: Optional[RAGProvider] = None
        self._gem = GeminiProvider()
        self._loc = LocalDemoProvider()
        self._meta = {"source": "none", "rag_ready": False, "rag_error": None}

        if os.getenv("RAG_ENABLED", "true").lower() not in ("0", "false", "no"):
            try:
                self._rag = RAGProvider()
            except Exception as e:
                self._rag = None
                self._meta.update({"rag_ready": False, "rag_error": str(e)})

        st = (self._rag.status if self._rag else {"ready": False, "error": "disabled"})
        self._meta.update({"rag_ready": bool(st.get("ready")), "rag_error": st.get("error")})
        logger.info("ProviderChain: RAG ready=%s error=%s", st.get("ready"), st.get("error"))

    def _set_meta(self, source: str):
        rag_ready = False
        rag_error = None
        if self._rag and hasattr(self._rag, "status"):
            st = self._rag.status
            rag_ready = bool(st.get("ready"))
            rag_error = st.get("error")
        self._meta.update({"source": source, "rag_ready": rag_ready, "rag_error": rag_error})

    def meta(self):
        return dict(self._meta)

    def suggest_recipes(self, ingredients: List[str], preferences: Optional[Dict[str, Any]] = None, k: int = 3):
        # 1) Try RAG
        if self._rag:
            try:
                items = self._rag.suggest_recipes(ingredients, preferences, k)
                if items:
                    self._set_meta("rag")
                    logger.info("ProviderChain: selected=RAG (items=%d)", len(items))
                    return items[:k]
                else:
                    logger.info("ProviderChain: RAG yielded no items, falling back to Gemini")
            except Exception as e:
                logger.exception("ProviderChain: RAG error -> fallback. %s", e)

        # 2) Try Gemini
        try:
            items = self._gem.suggest_recipes(ingredients, preferences, k)
            if items:
                self._set_meta("gemini")
                logger.info("ProviderChain: selected=Gemini (items=%d)", len(items))
                return items[:k]
            else:
                logger.info("ProviderChain: Gemini yielded no items, falling back to Local")
        except Exception as e:
            logger.exception("ProviderChain: Gemini error -> fallback. %s", e)

        # 3) Local demo
        self._set_meta("local")
        items = self._loc.suggest_recipes(ingredients, preferences, k)
        logger.info("ProviderChain: selected=Local (items=%d)", len(items))
        return items

    def substitutes(self, ingredient: str, k: int = 8):
        # Prefer Gemini for substitutes, then local
        try:
            items = self._gem.substitutes(ingredient, k)
            if items:
                self._set_meta("gemini")
                logger.info("ProviderChain/Subs: selected=Gemini (items=%d)", len(items))
                return items[:k]
        except Exception as e:
            logger.exception("ProviderChain/Subs: Gemini error -> fallback. %s", e)

        self._set_meta("local")
        items = self._loc.substitutes(ingredient, k)
        logger.info("ProviderChain/Subs: selected=Local (items=%d)", len(items))
        return items


# Public factory used by main.py
def get_provider():
    return ChainedProvider()
