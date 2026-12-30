# SkillSwap

**Official URL:** [https://skillswap.is-a.dev/](https://skillswap.is-a.dev/)

SkillSwap is a peer-to-peer skill exchange community and online course marketplace where members trade skills directly at zero cost, browse 100+ free open courses, publish structured classes, earn SkillCoins, and collaborate via direct messaging.

## Architecture Overview

- **Frontend**: React 19, TypeScript, Vite, Tailwind CSS v4, Motion (`Playfair Display`, `Plus Jakarta Sans`, `JetBrains Mono`).
- **Authentication & Database**: Firebase Auth (Email/Password + Google Sign-In) and Cloud Firestore (`skillswap-80174` / database `ai-studio-remixuntitled-0d0760a3-b643-46f1-8338-81d53b6611b0`) secured by `firestore.rules`.
- **Android App Wrapper**: Capacitor (`@capacitor/android`, `@capgo/capacitor-social-login`) using the native Google Sign-In bridge (`?nativeGoogleAuth=1`).
- **Serverless & Express Backend (`api/` & `server.ts`)**:
  - Storage management (`/api/tigris/*`) supporting Backblaze B2 for videos and Internet Archive via Cloudflare Worker proxy for all files, videos, thumbnails, avatars, and certificates (with 2–3 hour expiring signed links).
  - Suspended users & certificate ID ledger read via Supabase RPC (`is_user_suspended`, `list_suspended_users`, `get_certificate_by_code`) and written via Supabase Edge Function (`knackbit-sync`).
  - APK download proxy (`/api/download/apk`) and Admin Console commands (`/List`, `/Givem`, `/Takem`, `/serverswitch`, `/servertest`, course moderation).
- **SEO & Domain Verification**:
  - Consolidated JSON-LD (`Organization`, `WebSite`, `WebPage`) in `index.html`, plus route-specific canonical HTML shells pre-rendered at build time (`/`, `/courses`, `/discover`, `/privacy`, `/terms`) and dynamic SPA meta syncing via `src/lib/seo.ts`.
  - Crawler rules in `public/robots.txt`, `public/sitemap.xml`, and `X-Robots-Tag` headers in `vercel.json` and `server.ts` for private workspace and API routes.
  - Zoho domain ownership verification file served at `/zohoverify/verifyforzoho.html`.

## Setup & Configuration

### 1. Install Dependencies
```bash
npm install
```

### 2. Firebase Console Configuration
1. Open the Firebase Console for project `skillswap-80174`.
2. Go to **Authentication → Sign-in method** and enable **Email/Password** and **Google**.
3. Under **Authentication → Settings → Authorized domains**, ensure `skillswap.is-a.dev` and your deployment preview domains are listed.
4. Deploy Firestore rules and indexes when updating security rules:
   ```bash
   firebase deploy --only firestore:rules,firestore:indexes
   ```

### 3. Environment Variables (`.env` / Vercel)
Copy `.env.example` to `.env` for local backend usage and configure secrets in Vercel Environment Variables:
- `ACCESS`, `B2_KEY_ID`, `B2_BUCKET`, `B2_ENDPOINT`, `B2_REGION`, `VIDEO_CDN_URL`: Backblaze B2 server-side storage credentials and CDN URL.
- `CF_ARCHIVE_PROXY_SECRET`, `CF_ARCHIVE_TTL_SECONDS`, `CF_ARCHIVE_WORKER_URL`: Internet Archive Cloudflare Worker proxy settings (bucket name and Internet Archive S3 keys live strictly inside the Cloudflare Worker).
- `APK_DOWNLOAD_URL`: Optional HTTPS URL for the Android APK download proxy (`/api/download/apk`).
- `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SECRET_KEY` (or `SUPABASE_SERVICE_ROLE_KEY`), `SUPABASE_EDGE_URL`, `SUPABASE_EDGE_SECRET` (and `FUNCTION_*` equivalents): Server-side Supabase RPC & Edge Function credentials (`VITE_SUPABASE_URL` & `VITE_SUPABASE_ANON_KEY` optional for client RPC fallback).
- `FIREBASE_SERVICE_ACCOUNT_KEY`: Optional Firebase Admin service account JSON string for elevated Admin SDK queries.
- `ADMIN_ALLOWLIST_EMAILS`: Comma-separated admin emails.
- `GEMINI_API_KEY`: Optional Gemini API key if enabling server-side AI endpoints.
- `APP_URL`: Deployed origin URL (e.g. `https://skillswap.is-a.dev`).

## Commands

- **Development Server**: `npm run dev`
- **Typecheck**: `npm run lint`
- **Production Build**: `npm run build`
- **Production Start**: `npm start`
- **Android Capacitor Sync**: `npm run cap:sync`
- **Lint Firestore Rules**: `npx eslint firestore.rules`
- **Run Tests**:
  ```bash
  npx tsx src/lib/__tests__/seo.test.ts
  npx tsx src/lib/__tests__/announcementMarkdown.test.ts
  npx tsx src/sml/__tests__/sml.test.ts
  ```

## Deployment Checklist

- [ ] Configure storage (`ACCESS` / `CF_ARCHIVE_PROXY_SECRET`) and Supabase RPC/Edge Function secrets in Vercel.
- [ ] Verify authorized domains and sign-in providers in Firebase Authentication Console.
- [ ] Confirm `firestore.rules` and `firestore.indexes.json` are deployed.
- [ ] Verify `/robots.txt`, `/sitemap.xml`, and `/zohoverify/verifyforzoho.html` resolve directly on `https://skillswap.is-a.dev/`.
