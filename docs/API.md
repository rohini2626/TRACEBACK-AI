# Traceback AI — API Documentation

All API routes live under `src/app/api/` and return JSON with standard HTTP status codes (`200`, `201`, `400`, `401`, `403`, `404`, `429`, `500`).

## Health & Authentication

- `GET /api/health` — Returns runtime status (`authMode`, `storageMode`, `realtimeMode`, `aiConfigured`, `aiProvider`).
- `POST /api/auth/otp/request` — `{ phone }` — Requests a phone verification OTP via Supabase Auth (or hashed dev challenge when `ENABLE_DEV_MODE=true`). Rate-limited by IP and phone.
- `POST /api/auth/otp/verify` — `{ phone, code, displayName?, homeCity?, preferredArea? }` — Verifies OTP and establishes HTTP-only session cookies.
- `POST /api/auth/logout` — Clears session cookies.
- `GET /api/auth/me` — Returns current `user`, `unreadNotifications`, `authMode`, `aiConfigured`.
- `PATCH /api/auth/me` — Updates authenticated user's profile and location privacy preferences.

## Civic Reports & AI Analysis

- `GET /api/reports?tab=recent|nearby|trending|resolved&category=...&status=...&search=...&area=...&dateFrom=...` — Lists public reports with obfuscated coordinates (unless `shareExactLocation` is enabled).
- `POST /api/reports/analyze` — `multipart/form-data` (`file`, `caption?`, `category?`, `approximateArea?`, `lat?`, `lng?`) — Validates file magic bytes & size, computes SHA-256 + dHash/aHash + RGB histogram, runs AI vision analysis (if configured), and returns `duplicateCandidates`.
- `POST /api/reports` — `multipart/form-data` — Uploads media to cloud storage first, computes hashes & embeddings, links to existing shared civic issue (or creates one), and emits a real-time event.
- `GET /api/reports/:id` — Fetch single report.
- `PATCH /api/reports/:id` — Edit report (`caption`, `category`, `approximateArea`). Author or moderator only.
- `DELETE /api/reports/:id` — Delete report. Author or moderator only.
- `POST /api/reports/:id/like` — Toggle support reaction.
- `POST /api/reports/:id/bookmark` — Toggle personal bookmark.
- `GET /api/reports/:id/comments` — List comments & nested replies.
- `POST /api/reports/:id/comments` — Add comment or reply (`{ content, parentId? }`).

## Shared Civic Issues & Live Updates

- `GET /api/issues` — List shared civic issues.
- `GET /api/issues/:id` — Get shared issue record, connected reports, and timeline updates.
- `POST /api/issues/:id/follow` — Subscribe/unsubscribe to status notifications.
- `POST /api/issues/:id/updates` — `multipart/form-data` (`content`, `updateType`, `file?`, `newStatus?`) — Post community field update or resolution evidence (status changes restricted to moderators).
- `GET /api/live` — Recent live updates and active issues.
- `GET /api/realtime/stream` — Server-Sent Events (SSE) stream for live feed, comments, likes, and notifications.

## Analytics, Notifications & Moderation

- `GET /api/analytics` — Aggregated civic metrics and recurring hotspots.
- `GET /api/bookmarks` — Authenticated user's bookmarked reports.
- `GET /api/notifications` & `PATCH /api/notifications` — List and mark notifications read.
- `POST /api/flags` — Submit abuse or incorrect-duplicate-match flag.
- `POST /api/users/block` — Mute or block another user.
- `GET /api/moderation` & `PATCH /api/moderation` — Role-protected (`moderator` / `admin`) queue and moderation actions.
