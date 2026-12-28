import { handleOptions, handleTigrisDelete } from './_lib';

export async function OPTIONS(request: Request): Promise<Response> {
  return handleOptions(request);
}

export async function DELETE(request: Request): Promise<Response> {
  return handleTigrisDelete(request);
}

export async function POST(request: Request): Promise<Response> {
  return handleTigrisDelete(request);
}
