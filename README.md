# CodeSage AI 🛡️

**CodeSage AI** is a production-grade, full-stack AI automated code review assistant. It empowers developers and engineering teams to upload source code files (up to **1 GB** total per review), inspect them using deep chunked LLM analysis with overlapping context, detect critical security vulnerabilities and bugs with severity classification, and generate downloadable, branded PDF audit reports.

Built with a soft **Neumorphic (Soft UI)** design system, CodeSage AI offers dual light/dark themes, strict multi-tenant isolation, 8 MB chunked resumable uploads, and intelligent content-hash caching.

---

## 🏗️ Architecture Overview

```text
+-----------------------------------------------------------------------------------+
|                                  CLIENT LAYER                                     |
|  React 18 + Vite SPA | Soft Neumorphic UI (Light & Dark) | WCAG AA Accessible      |
|                                                                                   |
|  +------------------+  +------------------+  +------------------+  +-----------+  |
|  |   Playground     |  | Resumable Chunk  |  |   Review Report  |  |  jsPDF    |  |
|  | Drag-Drop / +    |  | Slicer (8 MB)    |  |  Severity Filter |  | Generator |  |
|  +------------------+  +------------------+  +------------------+  +-----------+  |
+------------------------------------------+----------------------------------------+
                                           |
                               HTTP / REST (JWT Bearer)
                                           |
+------------------------------------------v----------------------------------------+
|                              FASTAPI BACKEND SERVICE                              |
|  Python 3.12 | Async Endpoints | Multi-Tenant Authorization | Rate Limiter        |
|                                                                                   |
|  +------------------+  +------------------+  +------------------+                 |
|  | Auth Service     |  | Upload Manager   |  | Rate Limiter     |                 |
|  | (Bcrypt / JWT)   |  | (SHA-256 Stream) |  | (10/hr, 50/day)  |                 |
|  +------------------+  +------------------+  +------------------+                 |
+------------------------------------------+----------------------------------------+
                     |                     |                     |
          SQLAlchemy 2.x Session           |           Storage Interface
                     |                     |                     |
     +---------------v---------------+     |     +---------------v---------------+
     |      DATABASE STORAGE         |     |     |       STORAGE BACKEND         |
     | PostgreSQL (or SQLite local)  |     |     | Local Disk (UUID) / AWS S3/R2 |
     | - Users, Uploads, Files       |     |     +-------------------------------+
     | - Reviews, Findings, Cache    |     |
     +-------------------------------+     |
                                           |
                                           v
               +-------------------------------------------------------+
               |             BACKGROUND REVIEW ENGINE                  |
               | - 300-Line Chunks with 20-Line Boundary Overlap       |
               | - SHA-256 Content-Hash LLM Cache Hit Check            |
               | - Senior Reviewer Prompt with JSON Output Parsing     |
               | - Token Budget Enforcer (MAX_TOKENS_PER_REVIEW)       |
               | - Exponential Backoff Retries (3 Attempts)            |
               | - Finding Deduplication (File + Line + Title)         |
               +---------------------------+---------------------------+
                                           |
                                   Async HTTPS (httpx)
                                           |
                                           v
               +-------------------------------------------------------+
               |               GROQ INFERENCE ENDPOINT                 |
               | OpenAI-Compatible Chat Completions API                |
               | Model: GROQ_MODEL (default: openai/gpt-oss-20b)       |
               +-------------------------------------------------------+
```

---

## ⚡ Key Features

1. **Neumorphic Soft UI Design**:
   - Distinct dual shadows (one light, one dark) creating a soft tactile depth.
   - Raised buttons with inset active/pressed transitions, inset input fields, and recessed progress meters.
   - Accessible light (`#e0e5ec`) and dark (`#272b30`) themes with `prefers-reduced-motion` compliance.

2. **1 GB Resumable & Chunked Uploads**:
   - Files are sliced into 8 MB chunks in the browser and streamed to disk.
   - Automatic retry up to 3 times per chunk with exponential backoff.
   - Server computes incremental SHA-256 hash without loading files into RAM (<10 MB peak memory).
   - Stored under randomized UUID paths to prevent directory traversal.

3. **Overlapping Boundary Chunking**:
   - Files are partitioned into ~300 lines with a 20-line sliding overlap.
   - Prevents bugs spanning chunk boundaries from escaping detection.

4. **Multi-Tenant Security & Zero Key Leakage**:
   - Groq API keys remain strictly on the backend.
   - Passwords hashed with bcrypt (minimum 8 characters).
   - Cross-user resource access returns HTTP 404 instead of 403 to avoid tenant enumeration.

5. **LLM Content Caching & Token Guardrails**:
   - Cached reviews by content hash & model ensure repeated reviews consume zero tokens.
   - `MAX_TOKENS_PER_REVIEW` enforces hard budgets, marking reviews as "partial" if limits are reached.

6. **Branded PDF Export**:
   - Client-side export via `jsPDF` with executive severity summaries, clean code diffs, and sanitize filters guaranteeing no LLM provider names leak into documents.

---

## 🚀 Quickstart: Running Locally

### Prerequisites
- Python 3.11 or 3.12
- Node.js 18+ (tested on Node 20+)
- A Groq API key from [https://console.groq.com/keys](https://console.groq.com/keys)

### 1. Backend Setup
```bash
# Navigate to backend directory
cd backend

# Create and activate virtual environment
python -m venv .venv

# Windows PowerShell:
.venv\Scripts\Activate.ps1
# macOS / Linux:
# source .venv/bin/activate

# Install dependencies
pip install -r requirements.txt

# Create .env configuration file
cp .env.example .env
```

Edit `backend/.env` with your settings:
```env
JWT_SECRET=your_super_secret_jwt_random_key_min_32_chars
GROQ_API_KEY=gsk_your_groq_api_key_here
```

Start the backend server:
```bash
uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload
```
The backend API will be available at `http://127.0.0.1:8000` (docs at `http://127.0.0.1:8000/docs`).

### 2. Frontend Setup
```bash
# Navigate to frontend directory in a separate terminal
cd frontend

# Install npm dependencies
npm install

# Create .env.local configuration file
cp .env.example .env.local
```

Ensure `frontend/.env.local` has:
```env
VITE_API_BASE_URL=http://localhost:8000
```

Start the Vite development server:
```bash
npm run dev
```
Open `http://localhost:5173` in your browser.

---

## 🧪 Testing & Verification

### Run Backend Pytest Suite
```bash
cd backend
python -m pytest tests/ -v
```
Verifies:
- User registration, duplicate emails, password validation, and JWT authentication
- 401 unauthorized checks and 404 cross-tenant isolation
- 8 MB chunk upload assembly, SHA-256 verification, and binary file rejection
- 300-line overlapping chunking (20 lines overlap)
- Token budget enforcement and finding deduplication

### Verify 1 GB Streaming Upload Memory Efficiency
Run our automated streaming test script:
```bash
cd backend
python verify_1gb_streaming.py
```
This script creates a 1 GB streaming upload and confirms peak memory usage is <10 MB.

### Build Frontend
```bash
cd frontend
npm run build
```

---

## 🌐 Production Deployment

### 1. Backend on Render.com
1. Create a new **Web Service** on Render and link your GitHub repository.
2. Configure settings:
   - **Root Directory**: `backend`
   - **Environment**: `Python 3`
   - **Build Command**: `pip install -r requirements.txt`
   - **Start Command**: `uvicorn app.main:app --host 0.0.0.0 --port $PORT`
3. Add a PostgreSQL database on Render, copy its Internal Database URL, and set `DATABASE_URL`.
4. Set Environment Variables:
   - `JWT_SECRET`: Random 64-char string
   - `GROQ_API_KEY`: Your Groq API key
   - `FRONTEND_ORIGIN`: Your deployed Vercel domain (e.g., `https://codesage-ai.vercel.app`)
   - `DATABASE_URL`: Render PostgreSQL connection string

### 2. Frontend on Vercel
1. Import repository on Vercel.
2. Configure settings:
   - **Framework Preset**: `Vite`
   - **Root Directory**: `frontend`
   - **Build Command**: `npm run build`
   - **Output Directory**: `dist`
3. Set Environment Variable:
   - `VITE_API_BASE_URL`: Your Render backend URL (e.g., `https://codesage-ai-api.onrender.com`)
4. Deploy!

---

## 🛡️ Environment Variables Reference

| Variable | Required | Default | Secret? | Location | Purpose |
|---|---|---|---|---|---|
| `JWT_SECRET` | **Yes** | *None* | **Yes** | `backend/.env`, Render | Secret key used to sign and verify JWT authentication tokens. |
| `GROQ_API_KEY` | **Yes** | *None* | **Yes** | `backend/.env`, Render | API key for Groq LLM inference. Kept strictly on the backend. |
| `GROQ_MODEL` | No | `openai/gpt-oss-20b` | No | `backend/.env`, Render | LLM model identifier used for code review. |
| `GROQ_BASE_URL` | No | `https://api.groq.com/openai/v1` | No | `backend/.env`, Render | OpenAI-compatible API base URL for Groq. |
| `DATABASE_URL` | No | `sqlite:///./codesage.db` | **Yes** | `backend/.env`, Render | PostgreSQL connection string in production (SQLite locally). |
| `FRONTEND_ORIGIN`| No | `http://localhost:5173` | No | `backend/.env`, Render | Allowed CORS origins (comma-separated for multiple). |
| `UPLOAD_DIR` | No | `./uploads` | No | `backend/.env`, Render | Local directory path for temporary chunk and file storage. |
| `MAX_UPLOAD_BYTES`| No | `1073741824` (1 GB) | No | `backend/.env`, Render | Maximum upload size per file and review session. |
| `CHUNK_SIZE_BYTES`| No | `8388608` (8 MB) | No | `backend/.env`, Render | Resumable chunk upload slice size. |
| `MAX_TOKENS_PER_REVIEW`| No | `2000000` | No | `backend/.env`, Render | Safety token limit; review is marked "partial" if reached. |
| `RATE_LIMIT_REVIEWS_PER_HOUR`| No | `10` | No | `backend/.env`, Render | Maximum review jobs per hour per user account. |
| `RATE_LIMIT_REVIEWS_PER_DAY`| No | `50` | No | `backend/.env`, Render | Maximum review jobs per day per user account. |
| `S3_BUCKET` | No | *None* | No | `backend/.env`, Render | S3 bucket name if using S3/R2 storage backend. |
| `S3_ENDPOINT_URL`| No | *None* | No | `backend/.env`, Render | Custom S3 endpoint URL (e.g. Cloudflare R2). |
| `S3_ACCESS_KEY_ID`| No | *None* | **Yes** | `backend/.env`, Render | AWS/R2 Access Key ID. |
| `S3_SECRET_ACCESS_KEY`| No| *None* | **Yes** | `backend/.env`, Render | AWS/R2 Secret Access Key. |
| `VITE_API_BASE_URL`| **Yes** | `http://localhost:8000`| No | `frontend/.env.local`, Vercel | Backend API base URL consumed by React client. |

---

## ⚖️ License
MIT License. Built for high-efficiency, privacy-preserving automated code review.

