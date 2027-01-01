import { handleOptions } from '../course-files/_lib.js';
import { handleEduhelpRequest } from './_lib.js';

export async function OPTIONS(request: Request): Promise<Response> {
  return handleOptions(request);
}

export async function GET(request: Request): Promise<Response> {
  return handleEduhelpRequest(request);
}

export async function POST(request: Request): Promise<Response> {
  return handleEduhelpRequest(request);
}
