import { handleOptions, handleTigrisStatus } from './_lib';

export async function OPTIONS(request: Request): Promise<Response> {
  return handleOptions(request);
}

export async function GET(request: Request): Promise<Response> {
  return handleTigrisStatus(request);
}
