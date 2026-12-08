# Traceback AI

**See it. Share it. Trace it.**

Traceback AI is a civic community platform that helps residents report, discover, and trace real-world civic infrastructure problems. Rather than collecting isolated complaints, Traceback AI connects duplicate and related reports into shared civic issue records to reveal recurring community problems.

## Core Capabilities

- **Phone OTP Onboarding & Profile Management** — Supabase Phone OTP authentication (with an explicitly marked development-only mode when SMS credentials are absent).
- **AI Vision Inspection** — Analyzes uploaded civic photos via Google Gemini (`GEMINI_API_KEY`) or OpenAI (`OPENAI_API_KEY`) for category, issue label, severity, civic relevance, and clarity, while letting the reporter review and override before publishing. Never fakes AI results when unconfigured.
- **Exact & Similar Image Duplicate Detection**:
  - **Exact duplicate**: SHA-256 cryptographic hash comparison.
  - **Visually similar image**: 64-bit dHash + 64-bit aHash perceptual hashing and 24-bin RGB histogram similarity via `sharp`.
  - **Same civic issue from different photos**: Confidence-based multi-signal matcher combining Haversine geographic proximity, category, text/embedding similarity, and time proximity.
- **Shared Civic Issue Records** — Aggregates unique reporters (`"N users have reported this issue"`), supporting media gallery, live timeline, transparent priority scoring, and follow/subscribe notifications.
- **Live Updates & Real-Time Feed** — Server-Sent Events (`/api/realtime/stream`) + Supabase Realtime publication for zero-refresh updates.
- **Civic Intelligence & Analytics** — Verified report counts, category/area breakdowns, reports over time, and AI-prioritized recurring hotspots.
- **Moderator Console** — Role-protected moderation queue for reviewing flags, updating issue tracking status, reassigning duplicate links, and managing spam.
- **PWA & Mobile-Ready** — Web app manifest, installable PNG icons, service worker caching, offline fallback page, and camera capture input.

## Quick Local Start

1. Install dependencies:
   ```bash
   npm install
   ```
2. Copy `.env.example` to `.env.local`:
   ```bash
   cp .env.example .env.local
   ```
3. Run the development server:
   ```bash
   npm run dev
   ```
4. Open [http://localhost:3000](http://localhost:3000).

## Verification Commands

- `npm run typecheck` — TypeScript strict check (`tsc --noEmit`)
- `npm run lint` — ESLint check
- `npm test` — Run automated Vitest test suite (`tests/*.test.ts`)
- `npm run build` — Next.js production build

## Documentation

- [API Reference](./docs/API.md)
- [Supabase & Vercel Deployment Guide](./docs/DEPLOYMENT.md)
- [Initial Database Schema & RLS](./supabase/migrations/001_initial_schema.sql)
- [Storage Bucket & Realtime Setup](./supabase/migrations/002_storage_and_realtime.sql)
