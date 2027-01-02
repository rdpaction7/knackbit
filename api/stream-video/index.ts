import { handleOptions } from '../course-files/_lib.js';
import { handleStreamVideoRequest } from './_lib.js';

export async function OPTIONS(request: Request): Promise<Response> {
  return handleOptions(request);
}

export async function GET(request: Request): Promise<Response> {
  return handleStreamVideoRequest(request);
}

export async function POST(request: Request): Promise<Response> {
  return handleStreamVideoRequest(request);
}
