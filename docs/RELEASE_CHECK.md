# Destila Release Verification Log (`docs/RELEASE_CHECK.md`)

---

## PART A — One-Command Docker (`${APP_PORT:-8080}:80`, Clean-Copy Verified)

### Changes Applied
- Published **only one host port** (`"${APP_PORT:-8080}:80"` on nginx `frontend`) in `docker-compose.yml`; removed host port mappings for `backend` (`8000`) and `postgres` (`5432`).
- Added `frontend/.dockerignore`, `backend/.dockerignore`, and root `.dockerignore` to keep build contexts tiny and free of `data/`, `node_modules/`, `dist/`, `.cache/`, and `__pycache__/`.
- Added `backend/app/bootstrap.py` and fixed a PostgreSQL `ACCESS SHARE` vs `DROP TABLE` self-deadlock in `backend/app/ingest/loader.py` (`db.commit()` after `Customer.count()`).
- Documented `APP_PORT`, `./data/` placement, and `"port is busy"` override (`APP_PORT=8090 docker compose up --build`) in `README.md` and `.env.example`.

### Observed Run Output (Clean Copy, `node_modules=False`, `.cache=False`, host ports `8000` & `5173` occupied)
```text
HAS_NODE_MODULES=False HAS_CACHE=False
PORTS_LISTENING:
  TCP    0.0.0.0:8000           0.0.0.0:0              LISTENING       26200
  TCP    127.0.0.1:5173         0.0.0.0:0              LISTENING       16712
CLEAN_DOCKER_TIME_TO_FIRST_SCREEN_SEC=49.89
NAME                            IMAGE                         SERVICE    STATUS                    PORTS
destila_clean_copy-backend-1    destila_clean_copy-backend    backend    Up 38 seconds (healthy)   8000/tcp
destila_clean_copy-frontend-1   destila_clean_copy-frontend   frontend   Up 1 second               0.0.0.0:8080->80/tcp, [::]:8080->80/tcp
destila_clean_copy-postgres-1   postgres:16-alpine            postgres   Up 44 seconds (healthy)   5432/tcp
PLAYWRIGHT SMOKE & RESPONSIVE MATRIX PASSED (E2E_URL=http://127.0.0.1:8080)
APP_PORT_8090_OK=True (0.0.0.0:8090->80/tcp)
```
