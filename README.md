
# RAG Chef — Recipe-generator demo

This is a runnable starter project ("RAG Chef") with:
- FastAPI backend (SQLite via SQLModel) with JWT auth
- Simple Next.js frontend (minimal) calling backend endpoints
- Gemini (Google) integration wrapper using `google.generativeai` for recipe generation
- Basic user preferences storage

**Important:** This is a complete starter project but intentionally minimal so you can extend it.
It includes placeholders for advanced ML/DL components (image recognition, recommendation models, etc).

## Quick start (backend)
1. Create a Python virtual environment and install backend deps:
   ```bash
   cd backend
   python -m venv venv
   source venv/bin/activate   # on Windows use `venv\Scripts\activate`
   pip install -r requirements.txt
   ```

2. Check `.env` in `backend/` — it contains a default `GEMINI_API_KEY` (the key you supplied).
   You can change it or keep it.

3. Run the backend:
   ```bash
   uvicorn app.main:app --reload --port 8000
   ```

4. Open http://localhost:8000/docs for interactive API docs (Swagger UI).

## Quick start (frontend)
1. Install node modules and run:
   ```bash
   cd frontend
   npm install
   npm run dev
   ```
2. Open http://localhost:3000

## Notes
- The backend uses the Python package `google-generativeai` and expects internet access and a valid Gemini API key.
- If you prefer to use a different LLM or mock responses for offline testing, edit `backend/app/gemini_client.py`.
- To deploy the Next.js frontend on Vercel, point the project to the repository root. Vercel will read `vercel.json`, install and build the app from `frontend/`, and the `.vercelignore` file keeps the large backend assets out of the upload bundle.
- Expose your running FastAPI backend with HTTPS and provide its URL as environment variables in Vercel (`NEXT_PUBLIC_API_URL` for the browser and `BACKEND_URL` for the build-time proxy). With `BACKEND_URL` set, frontend requests to `/api/*` will automatically proxy to the backend, so you do not need to deal with CORS manually.

Enjoy — this is a base you can extend with the ML ideas we discussed (image recognition, recommendation, substitution graph, etc).
