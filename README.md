# SkillSwap

**Official URL:** [https://skillswap.is-a.dev/](https://skillswap.is-a.dev/)

SkillSwap is a peer-to-peer skill exchange community and online course marketplace where members trade skills directly at zero cost, browse 100+ free open courses, publish structured classes, earn SkillCoins, and collaborate via direct messaging.

## Architecture Overview

- **Frontend**: React 19, TypeScript, Vite, Tailwind CSS v4, Motion (`Playfair Display`, `Plus Jakarta Sans`, `JetBrains Mono`).
- **Authentication & Database**: Firebase Auth (Email/Password + Google Sign-In) and Cloud Firestore (`skillswap-80174` / database `ai-studio-remixuntitled-0d0760a3-b643-46f1-8338-81d53b6611b0`) secured by `firestore.rules`.
- **Android App Wrapper**: Capacitor (`@capacitor/android`, `@capgo/capacitor-social-login`) using the native Google Sign-In bridge (`?nativeGoogleAuth=1`).
- **Serverless & Express Backend (`api/` & `server.ts`)**:
  - Private course archive management (`/api/course-files/*`) storing ZIPs, PDFs, and course videos in private GitHub Releases via server-side `GITHUB_SECRET_TOKEN`, gated behind Firebase token and Firestore enrollment checks.
  - Suspended users & certificate ID ledger read via Supabase RPC (`is_user_suspended`, `list_suspended_users`, `get_certificate_by_code`) and written via Supabase Edge Function (`knackbit-sync`).
  - Course thumbnail uploads to the public thumbnails repository (`Skillswpa`).
  - APK download proxy (`/api/download/apk`) and Admin Console commands (`/List`, `/Givem`, `/Takem`, course moderation).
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
- `GITHUB_SECRET_TOKEN`: GitHub Personal Access Token (server-side only in Vercel Environment Variables, Contents Read & Write permissions) for private course archive releases and thumbnail uploads.
- `GITHUB_OWNER`: GitHub owner/username (`rdpaction7`).
- `GITHUB_THUMBNAILS_REPO`: Public repository for course thumbnails (`Skillswpa`).
- `GITHUB_PRIVATE_COURSE_REPO`: Private repository storing course ZIP/PDF/video release assets (`course`).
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

- [ ] Configure `GITHUB_SECRET_TOKEN`, repository environment variables, and Supabase RPC/Edge Function secrets in Vercel.
- [ ] Verify authorized domains and sign-in providers in Firebase Authentication Console.
- [ ] Confirm `firestore.rules` and `firestore.indexes.json` are deployed.
- [ ] Verify `/robots.txt`, `/sitemap.xml`, and `/zohoverify/verifyforzoho.html` resolve directly on `https://skillswap.is-a.dev/`.
