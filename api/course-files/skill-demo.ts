import { handleOptions, handleSkillDemoUpload } from './_lib';

export async function OPTIONS(request: Request): Promise<Response> {
  return handleOptions(request);
}

export async function POST(request: Request): Promise<Response> {
  return handleSkillDemoUpload(request);
}
