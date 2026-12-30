export interface SkillSwapConfig {
  firebaseToken: string;
  renderServerUrl?: string;
  renderUploaderUrl?: string;
}

export interface PrivateCourseStorageConfig {
  releaseTagPrefix: string;
  vercelApiBaseUrl?: string;
  firebaseProjectId?: string;
  firestoreDatabaseId?: string;
}

let activeConfig: SkillSwapConfig = {
  firebaseToken: 'YOUR_FIREBASE_TOKEN',
  renderServerUrl: '',
  renderUploaderUrl: '',
};

let activePrivateCourseConfig: PrivateCourseStorageConfig = {
  releaseTagPrefix: 'course-',
  vercelApiBaseUrl: '',
  firebaseProjectId: 'YOUR_FIREBASE_PROJECT_ID',
  firestoreDatabaseId: 'YOUR_FIRESTORE_DATABASE_ID',
};

export interface CertificateStorageConfig {
  releaseTag: string;
  releaseName: string;
  vercelApiBaseUrl?: string;
}

let activeCertificateConfig: CertificateStorageConfig = {
  releaseTag: 'skillswap-certificates',
  releaseName: 'SkillSwap Verified Certificates',
  vercelApiBaseUrl: '',
};

export function registerSkillSwapConfig(config: SkillSwapConfig): void {
  activeConfig = {
    ...config,
    firebaseToken: 'YOUR_FIREBASE_TOKEN',
  };
}

export function getSkillSwapConfig(): SkillSwapConfig {
  return activeConfig;
}

export function registerPrivateCourseConfig(config: PrivateCourseStorageConfig): void {
  activePrivateCourseConfig = {
    ...config,
  };
}

export function getPrivateCourseConfig(): PrivateCourseStorageConfig {
  return activePrivateCourseConfig;
}

export function registerCertificateStorageConfig(config: CertificateStorageConfig): void {
  activeCertificateConfig = {
    ...config,
  };
}

export function getCertificateStorageConfig(): CertificateStorageConfig {
  return activeCertificateConfig;
}

export function isConfiguredValue(val: string | undefined): val is string {
  return Boolean(val && val.trim().length > 0 && !val.trim().startsWith('YOUR_'));
}
