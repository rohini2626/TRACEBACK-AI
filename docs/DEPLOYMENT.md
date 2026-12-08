# Traceback AI — Production Deployment Guide (Supabase + Vercel)

## 1. Supabase Setup

1. Create a new Supabase project at [supabase.com](https://supabase.com).
2. Open the **SQL Editor** and run all 5 migrations in exact order (or run `npx supabase link` followed by `npx supabase db push`):
   - `supabase/migrations/001_initial_schema.sql`
   - `supabase/migrations/002_storage_and_realtime.sql`
   - `supabase/migrations/003_email_auth_and_indexes.sql`
   - `supabase/migrations/004_security_hardening_rls.sql`
   - `supabase/migrations/005_auth_user_trigger.sql`
3. **Authentication (Email OTP + Phone OTP)**:
   - **Email OTP / Verification (Custom SMTP + Branded Template)**:
     - In Supabase Dashboard → **Authentication → Providers → Email**, ensure **Enable Email provider** and **Allow new users to sign up** are enabled.
     - Under **Authentication → URL Configuration**, set **Site URL** to `https://your-domain.vercel.app` (or `http://localhost:3106` while testing locally) and add `http://localhost:3106/auth/callback` and `https://your-domain.vercel.app/auth/callback` to **Redirect URLs**.
     - **Custom SMTP or Send Email Hook (Required for real users)**: Supabase's built-in email service is limited to ~2–4 emails/hour and is only for internal testing. Under **Authentication → Emails → SMTP Settings**, enable Custom SMTP using a verified domain via **Resend**, **Postmark**, **SendGrid**, or **Amazon SES** (host, port `587`/`465`, SMTP username, password/API key, and sender email), OR attach an Edge Function / HTTPS endpoint under **Authentication → Hooks → Send Email Hook**.
     - **Branded Email OTP Template**: Under **Authentication → Email Templates → Magic Link**, set subject to `Your Traceback AI verification code` and include both `{{ .Token }}` (for 6-digit OTP entry) and `{{ .ConfirmationURL }}`:
       ```html
       <h2>Verify your Traceback AI account</h2>
       <p>Enter this 6-digit verification code in Traceback AI:</p>
       <p style="font-size:24px;font-weight:700;letter-spacing:4px;">{{ .Token }}</p>
       <p>Or confirm directly in one click: <a href="{{ .ConfirmationURL }}">Sign in to Traceback AI</a></p>
       <p style="color:#64748b;font-size:12px;">If you did not request this code, you can ignore this email.</p>
       ```
   - **Phone OTP & India SMS Delivery (+91 / DLT Requirements)**:
     - Phone login remains clearly marked as **Unavailable** in Supabase mode until an SMS provider is connected, tested, and `NEXT_PUBLIC_ENABLE_PHONE_OTP=true` is set.
     - Under **Authentication → Providers → Phone**, enable **Phone provider** and configure a supported provider:
       - **Twilio / Vonage / MessageBird** (built into Supabase Auth), OR a **Custom SMS Hook** (**Authentication → Hooks → Send SMS Hook**) forwarding to an Indian SMS gateway (**MSG91**, **Gupshup**, **Kaleyra**, or **2Factor**).
     - **Mandatory India TRAI DLT Checklist for `+91` SMS Delivery**:
       1. Register your **Principal Entity (PE ID)** on a DLT portal (Jio TrueConnect, Airtel DLT, Vodafone Idea Vilpower, or BSNL).
       2. Register a 6-character **Sender ID / Header** (Transactional / Service Implicit).
       3. Register and get approval for the exact **OTP Content Template (Template ID)**, e.g. `Your Traceback AI verification code is {#var#}. Valid for 10 minutes.`. Ensure Supabase's SMS template (**Authentication → Email/SMS Templates → SMS**) matches the approved DLT template verbatim using `{{ .Code }}` in place of `{#var#}`.
       4. Complete **PE–TM (Entity to Telemarketer) Chain Binding** in your DLT portal and enter your approved **PE ID**, **Template ID**, and **Sender ID** securely in your SMS provider / Edge Function secrets (never in frontend code or Git).
       5. Set `NEXT_PUBLIC_ENABLE_PHONE_OTP=true` in `.env.local` / Vercel only after verifying a live test OTP SMS delivery.
4. **Storage**:
   - Verify the `civic-media` bucket exists under **Storage** (created by `002_storage_and_realtime.sql`) with public read access and authenticated upload policies.
5. **Promote a Moderator Account**:
   - After your first user registers, promote them in Supabase SQL Editor:
     ```sql
     UPDATE public.profiles SET role = 'moderator' WHERE email = 'your-email@example.com';
     ```

## 2. AI Vision Configuration

Set at least one vision API key in your environment variables:

- **Google Gemini (recommended, free tier available)**: `GEMINI_API_KEY` (and optional `GEMINI_VISION_MODEL=gemini-2.5-flash`)
- **OpenAI**: `OPENAI_API_KEY` (and optional `OPENAI_VISION_MODEL=gpt-4o-mini`, `OPENAI_EMBEDDING_MODEL=text-embedding-3-small`)

## 3. Complete Vercel Environment Variables Matrix

Configure these in **Vercel Project → Settings → Environment Variables** (Production & Preview):

| Variable Name | Public / Secret | Used For | Where to Obtain |
| --- | --- | --- | --- |
| `NEXT_PUBLIC_APP_URL` | Public | Canonical HTTPS app URL & auth callbacks | Your Vercel production URL (e.g. `https://traceback-ai.vercel.app`) |
| `NEXT_PUBLIC_SUPABASE_URL` | Public | Supabase project API URL | Supabase Dashboard → Project Settings → API |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Public | Supabase publishable/anon key for user sessions | Supabase Dashboard → Project Settings → API |
| `SUPABASE_SERVICE_ROLE_KEY` | **Secret (Server-only)** | Privileged DB/storage writes & verified profile sync | Supabase Dashboard → Project Settings → API (`service_role`) |
| `SUPABASE_STORAGE_BUCKET` | Public/Config | Media bucket name (default `civic-media`) | Created by `002_storage_and_realtime.sql` |
| `APP_SESSION_SECRET` | **Secret (Server-only)** | Cryptographic HMAC signing (min 32 random chars) | Generate via `openssl rand -base64 32` |
| `GEMINI_API_KEY` | **Secret (Server-only)** | AI Vision image classification & description | Google AI Studio (`aistudio.google.com/apikey`) |
| `GEMINI_VISION_MODEL` | Config | Vision model ID (default `gemini-2.5-flash`) | Optional override |
| `ENABLE_DEV_MODE` | Config | **MUST be `false` in production** | Explicitly set to `false` on Vercel |

> **Security Warning**: Never prefix `SUPABASE_SERVICE_ROLE_KEY`, `APP_SESSION_SECRET`, `GEMINI_API_KEY`, or `OPENAI_API_KEY` with `NEXT_PUBLIC_`. Never commit `.env` or `.env.local` to Git.

## 4. Deploy to Vercel & Verify

1. Push this repository to GitHub (confirm `.env*` and `.traceback-dev/` are ignored via `.gitignore`).
2. Import the repository into [Vercel](https://vercel.com) and add the environment variables above with `ENABLE_DEV_MODE=false`.
3. Deploy and verify `GET https://your-domain.vercel.app/api/health` returns:
   - `status: "production_ready"`
   - `authMode: "supabase"`
   - `storageMode: "supabase"`
   - `readiness.productionReady: true`
4. Run `npm run verify:services` locally with `.env.local` to verify live Supabase tables, `civic-media` storage, and Gemini Vision API responses.

## 5. Converting to a Native Mobile App (Capacitor)

Because the frontend and API live in a clean App Router structure with responsive mobile navigation and PWA assets:
1. Point Capacitor (`server.url` or static shell) at your deployed HTTPS URL.
2. Add `@capacitor/camera` and `@capacitor/geolocation` plugins to wrap native device permissions while using the exact same `/api/reports/analyze` and `/api/reports` endpoints.
