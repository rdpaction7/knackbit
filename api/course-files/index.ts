import {
  handleCourseFilesReplace,
  handleCourseFilesUpload,
  handleCourseThumbnailUpload,
  handleOptions,
  handleSkillDemoUpload,
} from './_lib.js';
import {
  handleCourseFilesDeleteFromStorage,
  handleCourseFilesDownloadFromStorage,
  handleCourseFilesListFromStorage,
  handleCourseFilesStatusFromStorage,
} from '../tigris/_lib.js';

function getAction(request: Request): string {
  const url = new URL(request.url, 'http://localhost');
  const fromQuery = (url.searchParams.get('action') || '').trim().toLowerCase();
  if (fromQuery) return fromQuery;
  const match = url.pathname.match(/\/api\/course-files\/([^/?#]+)/i);
  return match ? decodeURIComponent(match[1]).trim().toLowerCase() : '';
}

function methodNotAllowed(): Response {
  return new Response(JSON.stringify({ error: 'Method not allowed.' }), {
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
      return request.method === 'GET' ? handleCourseFilesStatusFromStorage(request) : methodNotAllowed();
    case 'list':
      return request.method === 'GET' ? handleCourseFilesListFromStorage(request) : methodNotAllowed();
    case 'upload':
      return request.method === 'POST' ? handleCourseFilesUpload(request) : methodNotAllowed();
    case 'replace':
      return request.method === 'POST' || request.method === 'PUT'
        ? handleCourseFilesReplace(request)
        : methodNotAllowed();
    case 'delete':
      return request.method === 'DELETE' || request.method === 'POST'
        ? handleCourseFilesDeleteFromStorage(request)
        : methodNotAllowed();
    case 'download':
      return request.method === 'GET' || request.method === 'POST'
        ? handleCourseFilesDownloadFromStorage(request)
        : methodNotAllowed();
    case 'thumbnail':
      return request.method === 'POST' ? handleCourseThumbnailUpload(request) : methodNotAllowed();
    case 'skill-demo':
      return request.method === 'POST' ? handleSkillDemoUpload(request) : methodNotAllowed();
    default:
      return new Response(JSON.stringify({ error: 'Course files endpoint not found.' }), {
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
