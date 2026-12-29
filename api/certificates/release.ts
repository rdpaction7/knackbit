import { handleCertificateReleaseSync, handleOptions } from '../course-files/_lib.js';

export async function OPTIONS(request: Request): Promise<Response> {
  return handleOptions(request);
}

export async function GET(request: Request): Promise<Response> {
  return handleCertificateReleaseSync(request);
}

export async function POST(request: Request): Promise<Response> {
  return handleCertificateReleaseSync(request);
}
