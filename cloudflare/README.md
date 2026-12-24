# SkillSwap Cloudflare Worker Uploader (100 MB Limit)

This Cloudflare Worker allows you to upload videos, ZIPs, and PDFs up to **100 MB** directly into your GitHub Releases repositories in **1 single client request**, completely bypassing Vercel's 4.5 MB serverless limit.

## How It Works
1. Your browser sends **1 single request** with the video/file stream to the Cloudflare Worker.
2. The Cloudflare Worker directly streams the incoming bytes to GitHub's Releases upload endpoint (`uploads.github.com/...`).
3. It handles the 1,000-asset rollover, release tag creation (`course-<id>`), and CORS automatically.
4. It returns the exact asset URL and metadata back to SkillSwap.

---

## 2-Minute Setup in Cloudflare Dashboard (Free)

### Step 1: Create the Worker
1. Log in to [Cloudflare Dashboard](https://dash.cloudflare.com/) and go to **Workers & Pages**.
2. Click **Create Application** -> **Create Worker**.
3. Name it `skillswap-uploader` and click **Deploy**.
4. Click **Edit Code** (Quick Edit), delete the default code, and paste the contents of `cloudflare/worker.ts`.
5. Click **Save and Deploy**.

### Step 2: Add Your GitHub Secret Token
1. Go back to the Worker page, click **Settings** -> **Variables and Secrets**.
2. Under **Secrets**, click **Add**.
3. Name: `GITHUB_SECRET_TOKEN`
4. Value: Paste your GitHub Personal Access Token (the same one you set in Vercel).
5. Click **Encrypt and Save**.

*(Optional)* Under **Environment Variables**, you can set:
- `GITHUB_OWNER`: `rdpaction7`
- `PRIVATE_COURSE_REPO`: `course`
- `PUBLIC_REPO`: `Skillswpa`

### Step 3: Connect to SkillSwap
1. Copy your Worker URL from the Cloudflare Dashboard (e.g. `https://skillswap-uploader.<your-subdomain>.workers.dev`).
2. In `src/App.tsx`, paste it into `cloudflareWorkerUrl`:
   ```typescript
   export const SKILLSWAP_CONFIG_PLACEHOLDERS = {
     githubPatToken: 'YOUR_GITHUB_SECRET_TOKEN',
     githubUsername: 'rdpaction7',
     firebaseToken: 'YOUR_FIREBASE_TOKEN',
     githubRepoId: 'Skillswpa',
     renderServerUrl: '',
     renderUploaderUrl: '',
     cloudflareWorkerUrl: 'https://skillswap-uploader.<your-subdomain>.workers.dev',
   } as const;
   ```
3. Deploy or push your app. All file uploads now support up to **100 MB** in a single request!
