import {
  handleOptions,
  handleTigrisDelete,
  handleTigrisMultipart,
  handleTigrisPresignDownload,
  handleTigrisPresignUpload,
  handleTigrisProxyUpload,
  handleTigrisPublicImage,
  handleTigrisServerTest,
  handleTigrisStatus,
} from './_lib.js';

function getAction(request: Request): string {
  const url = new URL(request.url, 'http://localhost');
  const fromQuery = (url.searchParams.get('action') || '').trim().toLowerCase();
  if (fromQuery) return fromQuery;
  const match = url.pathname.match(/\/api\/tigris\/([^/?#]+)/i);
  return match ? decodeURIComponent(match[1]).trim().toLowerCase() : '';
}

function methodNotAllowed(): Response {
  return new Response(JSON.stringify({ ok: false, error: 'Method not allowed.' }), {
    status: 405,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
}

async function dispatch(request: Request): Promise<Response> {
  if (request.method === 'OPTIONS') {
    return handleOptions(request);
  }

  const action = getAction(request);
  switch (action) {
    case 'status':
      return request.method === 'GET' ? handleTigrisStatus(request) : methodNotAllowed();
    case 'presign-upload':
      return request.method === 'POST' ? handleTigrisPresignUpload(request) : methodNotAllowed();
    case 'proxy-upload':
      return request.method === 'POST' || request.method === 'PUT'
        ? handleTigrisProxyUpload(request)
        : methodNotAllowed();
    case 'multipart':
      return request.method === 'POST' ? handleTigrisMultipart(request) : methodNotAllowed();
    case 'presign-download':
      return request.method === 'GET' ? handleTigrisPresignDownload(request) : methodNotAllowed();
    case 'public-image':
      return request.method === 'GET' || request.method === 'HEAD'
        ? handleTigrisPublicImage(request)
        : methodNotAllowed();
    case 'test':
      return request.method === 'GET' || request.method === 'POST'
        ? handleTigrisServerTest(request)
        : methodNotAllowed();
    case 'delete':
      return request.method === 'DELETE' || request.method === 'POST'
        ? handleTigrisDelete(request)
        : methodNotAllowed();
    default:
      return new Response(JSON.stringify({ ok: false, error: 'Video server endpoint not found.' }), {
        status: 404,
        headers: { 'Content-Type': 'application/json; charset=utf-8' },
      });
  }
}

export async function OPTIONS(request: Request): Promise<Response> {
  return dispatch(request);
}

export async function GET(request: Request): Promise<Response> {
  return dispatch(request);
}

export async function POST(request: Request): Promise<Response> {
  return dispatch(request);
}

export async function PUT(request: Request): Promise<Response> {
  return dispatch(request);
}

export async function DELETE(request: Request): Promise<Response> {
  return dispatch(request);
}
