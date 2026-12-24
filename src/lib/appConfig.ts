export interface SkillSwapConfig {
  githubPatToken: string;
  githubUsername: string;
  firebaseToken: string;
  githubRepoId: string;
  renderServerUrl?: string;
  renderUploaderUrl?: string;
  cloudflareWorkerUrl?: string;
}

export interface PrivateCourseStorageConfig {
  githubOwner: string;
  thumbnailsRepo: string;
  thumbnailsBranch?: string;
  thumbnailsFolder?: string;
  privateCourseRepo: string;
  releaseTagPrefix: string;
  vercelApiBaseUrl?: string;
  vercelTokenEnvName: string;
  githubPatPlaceholder: string;
  firebaseProjectId?: string;
  firestoreDatabaseId?: string;
}

let activeConfig: SkillSwapConfig = {
  githubPatToken: 'YOUR_GITHUB_PAT_TOKEN',
  githubUsername: 'YOUR_GITHUB_USERNAME',
  firebaseToken: 'YOUR_FIREBASE_TOKEN',
  githubRepoId: 'YOUR_GITHUB_REPO_ID',
  renderServerUrl: '',
  renderUploaderUrl: '',
  cloudflareWorkerUrl: '',
};

let activePrivateCourseConfig: PrivateCourseStorageConfig = {
  githubOwner: 'YOUR_GITHUB_OWNER',
  thumbnailsRepo: 'Skillswpa',
  thumbnailsBranch: 'main',
  thumbnailsFolder: 'thumbnails',
  privateCourseRepo: 'YOUR_PRIVATE_COURSE_REPO',
  releaseTagPrefix: 'course-',
  vercelApiBaseUrl: '',
  vercelTokenEnvName: 'GITHUB_SECRET_TOKEN',
  githubPatPlaceholder: 'YOUR_GITHUB_SECRET_TOKEN',
  firebaseProjectId: 'YOUR_FIREBASE_PROJECT_ID',
  firestoreDatabaseId: 'YOUR_FIRESTORE_DATABASE_ID',
};

export interface CertificateStorageConfig {
  githubOwner: string;
  certificateRepo: string;
  releaseTag: string;
  releaseName: string;
  vercelApiBaseUrl?: string;
  vercelTokenEnvName: string;
  githubPatPlaceholder: string;
}

let activeCertificateConfig: CertificateStorageConfig = {
  githubOwner: 'YOUR_GITHUB_OWNER',
  certificateRepo: 'YOUR_CERTIFICATE_REPO',
  releaseTag: 'skillswap-certificates',
  releaseName: 'SkillSwap Verified Certificates',
  vercelApiBaseUrl: '',
  vercelTokenEnvName: 'GITHUB_SECRET_TOKEN',
  githubPatPlaceholder: 'YOUR_GITHUB_SECRET_TOKEN',
};

export function registerSkillSwapConfig(config: SkillSwapConfig): void {
  activeConfig = {
    ...config,
    githubPatToken: 'YOUR_GITHUB_SECRET_TOKEN',
    firebaseToken: 'YOUR_FIREBASE_TOKEN',
  };
}

export function getSkillSwapConfig(): SkillSwapConfig {
  return activeConfig;
}

export function registerPrivateCourseConfig(config: PrivateCourseStorageConfig): void {
  activePrivateCourseConfig = {
    ...config,
    githubPatPlaceholder: 'YOUR_GITHUB_SECRET_TOKEN',
  };
}

export function getPrivateCourseConfig(): PrivateCourseStorageConfig {
  return activePrivateCourseConfig;
}

export function registerCertificateStorageConfig(config: CertificateStorageConfig): void {
  activeCertificateConfig = {
    ...config,
    githubPatPlaceholder: 'YOUR_GITHUB_SECRET_TOKEN',
  };
}

export function getCertificateStorageConfig(): CertificateStorageConfig {
  return activeCertificateConfig;
}

export function isConfiguredValue(val: string | undefined): val is string {
  return Boolean(val && val.trim().length > 0 && !val.trim().startsWith('YOUR_'));
}
