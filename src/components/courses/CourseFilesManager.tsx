import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Archive,
  Download,
  Eye,
  FileText,
  Film,
  Headphones,
  Image as ImageIcon,
  Loader2,
  Lock,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { auth } from '@/src/lib/firebase';
import { ConfirmDialog } from '@/src/components/ui/ConfirmDialog';
import { ProtectedVideoPlayer } from '@/src/components/ui/ProtectedVideoPlayer';
import { useToast } from '@/src/components/ui/Toast';
import {
  authorizeCourseFileDownload,
  CourseFilesApiError,
  deletePrivateCourseFile,
  formatUploadStatsLabel,
  getUploadSizeLimitInfo,
  listPrivateCourseFiles,
  replacePrivateCourseFile,
  uploadPrivateCourseFile,
  type CoursePrivateFileKind,
  type CoursePrivateFileSummary,
  type UploadProgressInfo,
} from '@/src/services/courseFilesService';

const COURSE_FILE_ACCEPT =
  '.zip,.pdf,.mp4,.webm,.mov,.m4v,.mkv,.mp3,.wav,.m4a,.ogg,.docx,.pptx,.xlsx,.txt,.md,.csv,.png,.jpg,.jpeg,.webp';

export interface CourseFilesManagerProps {
  courseId: string;
  courseTitle: string;
  coursePrice: number;
  courseStatus?: string;
  mode: 'creator' | 'classroom';
  canManage: boolean;
  canDownload: boolean;
  isDemo?: boolean;
  onEnroll?: () => void;
  onOpenAuth?: () => void;
}

interface ActivePreviewState {
  file: CoursePrivateFileSummary;
  url: string;
  isBlob: boolean;
}

function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatDateShort(iso: string): string {
  if (!iso) return '';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return '';
  return dt.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

function kindBadgeLabel(kind: CoursePrivateFileKind): string {
  switch (kind) {
    case 'zip':
      return 'ZIP';
    case 'pdf':
      return 'PDF';
    case 'video':
      return 'VIDEO';
    case 'audio':
      return 'AUDIO';
    case 'image':
      return 'IMAGE';
    default:
      return 'FILE';
  }
}

function KindIcon({ kind }: { kind: CoursePrivateFileKind }) {
  if (kind === 'zip') return <Archive className="h-4 w-4 shrink-0 text-[#8C6239]" />;
  if (kind === 'video') return <Film className="h-4 w-4 shrink-0 text-[#8C6239]" />;
  if (kind === 'audio') return <Headphones className="h-4 w-4 shrink-0 text-[#8C6239]" />;
  if (kind === 'image') return <ImageIcon className="h-4 w-4 shrink-0 text-[#8C6239]" />;
  return <FileText className="h-4 w-4 shrink-0 text-[#8C6239]" />;
}

function isPreviewableKind(kind: CoursePrivateFileKind): boolean {
  return kind === 'video' || kind === 'pdf' || kind === 'audio' || kind === 'image';
}

export function CourseFilesManager({
  courseId,
  courseTitle,
  coursePrice,
  courseStatus = 'approved',
  mode,
  canManage,
  canDownload,
  isDemo = false,
  onEnroll,
  onOpenAuth,
}: CourseFilesManagerProps) {
  const { showToast } = useToast();
  const isSignedIn = Boolean(auth?.currentUser) && !isDemo;

  const [loading, setLoading] = useState(false);
  const [configured, setConfigured] = useState<boolean | null>(null);
  const [files, setFiles] = useState<CoursePrivateFileSummary[]>([]);
  const [serverCanManage, setServerCanManage] = useState(false);
  const [serverCanDownload, setServerCanDownload] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [progressPct, setProgressPct] = useState(0);
  const [uploadStats, setUploadStats] = useState<UploadProgressInfo | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<CoursePrivateFileSummary | null>(null);
  const [deletingBusy, setDeletingBusy] = useState(false);

  const [preview, setPreview] = useState<ActivePreviewState | null>(null);
  const previewBlobRef = useRef<string | null>(null);

  const clearPreview = useCallback(() => {
    if (previewBlobRef.current) {
      URL.revokeObjectURL(previewBlobRef.current);
      previewBlobRef.current = null;
    }
    setPreview(null);
  }, []);

  useEffect(() => {
    return () => {
      if (previewBlobRef.current) {
        URL.revokeObjectURL(previewBlobRef.current);
        previewBlobRef.current = null;
      }
    };
  }, []);

  const loadFiles = useCallback(async () => {
    if (!isSignedIn || !courseId) {
      setFiles([]);
      setConfigured(null);
      return;
    }
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await listPrivateCourseFiles(courseId);
      setConfigured(res.configured);
      setFiles(Array.isArray(res.files) ? res.files : []);
      setServerCanManage(Boolean(res.canManage));
      setServerCanDownload(Boolean(res.canDownload));
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to load private course files.';
      setErrorMsg(msg);
      setFiles([]);
    } finally {
      setLoading(false);
    }
  }, [courseId, isSignedIn]);

  useEffect(() => {
    clearPreview();
    void loadFiles();
  }, [loadFiles, canManage, canDownload, clearPreview]);

  const effectiveCanManage = canManage || serverCanManage;
  const effectiveCanDownload = effectiveCanManage || (canDownload && serverCanDownload);
  const sizeLimitInfo = useMemo(() => getUploadSizeLimitInfo(), []);

  const handleUploadNewFile = async (file: File) => {
    setErrorMsg(null);
    setBusyAction('upload');
    setProgressPct(4);
    setUploadStats(null);
    try {
      const uploaded = await uploadPrivateCourseFile(
        courseId,
        file,
        courseTitle,
        setProgressPct,
        setUploadStats
      );
      showToast(`Uploaded "${uploaded.displayName}" to private course vault.`, 'success');
      await loadFiles();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Course file upload failed.';
      setErrorMsg(msg);
      showToast(msg, 'error');
    } finally {
      setBusyAction(null);
      setProgressPct(0);
      setUploadStats(null);
    }
  };

  const handleReplaceFile = async (target: CoursePrivateFileSummary, newFile: File) => {
    setErrorMsg(null);
    setBusyAction(`replace:${target.id}`);
    setProgressPct(4);
    setUploadStats(null);
    try {
      const replaced = await replacePrivateCourseFile(
        courseId,
        target.id,
        newFile,
        setProgressPct,
        setUploadStats
      );
      if (preview?.file.id === target.id) {
        clearPreview();
      }
      showToast(`Replaced "${target.displayName}" with "${replaced.displayName}".`, 'success');
      await loadFiles();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to replace course file.';
      setErrorMsg(msg);
      showToast(msg, 'error');
    } finally {
      setBusyAction(null);
      setProgressPct(0);
      setUploadStats(null);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeletingBusy(true);
    try {
      await deletePrivateCourseFile(courseId, deleteTarget.id);
      if (preview?.file.id === deleteTarget.id) {
        clearPreview();
      }
      showToast(`Deleted "${deleteTarget.displayName}".`, 'success');
      setDeleteTarget(null);
      await loadFiles();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to delete file.', 'error');
    } finally {
      setDeletingBusy(false);
    }
  };

  const handleDownloadFile = async (file: CoursePrivateFileSummary) => {
    setErrorMsg(null);
    setBusyAction(`download:${file.id}`);
    try {
      let authRes = await authorizeCourseFileDownload(courseId, file.id, 'signed', 'attachment');
      let targetHref = authRes.downloadUrl || authRes.blobUrl || '';
      let isBlob = Boolean(authRes.blobUrl && !authRes.downloadUrl);

      if (!targetHref) {
        authRes = await authorizeCourseFileDownload(courseId, file.id, 'stream', 'attachment');
        targetHref = authRes.blobUrl || '';
        isBlob = true;
      }

      if (!targetHref) {
        throw new Error('Unable to obtain authorized file download URL.');
      }

      const link = document.createElement('a');
      link.href = targetHref;
      link.download = file.displayName || authRes.filename || 'course_file';
      link.rel = 'noopener noreferrer';
      document.body.appendChild(link);
      link.click();
      link.remove();

      if (isBlob) {
        const created = targetHref;
        setTimeout(() => URL.revokeObjectURL(created), 60_000);
      }

      showToast(`Downloading "${file.displayName}"...`, 'success');
    } catch (err) {
      const msg =
        err instanceof CourseFilesApiError
          ? err.message
          : err instanceof Error
          ? err.message
          : 'Download failed.';
      setErrorMsg(msg);
      showToast(msg, 'error');
    } finally {
      setBusyAction(null);
    }
  };

  const handleViewFile = async (file: CoursePrivateFileSummary) => {
    if (preview?.file.id === file.id) {
      clearPreview();
      return;
    }
    setErrorMsg(null);
    setBusyAction(`view:${file.id}`);
    clearPreview();
    try {
      // PDFs must load as an authenticated Blob URL so browser iframe CSP/X-Frame-Options doesn't block them
      const preferStream = file.kind === 'pdf';
      const authRes = await authorizeCourseFileDownload(
        courseId,
        file.id,
        preferStream ? 'stream' : 'signed',
        'inline'
      );
      const targetUrl = authRes.blobUrl || authRes.downloadUrl || '';
      if (!targetUrl) {
        throw new Error('Preview stream is unavailable for this file.');
      }
      const isBlob = Boolean(authRes.blobUrl);
      if (isBlob) {
        previewBlobRef.current = targetUrl;
      }
      setPreview({ file, url: targetUrl, isBlob });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to open file preview.';
      setErrorMsg(msg);
      showToast(msg, 'error');
    } finally {
      setBusyAction(null);
    }
  };

  if (!isSignedIn) {
    return (
      <div className="min-w-0 overflow-hidden rounded-xl border border-[#E2D8C8] bg-[#FAF7F2] p-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <p className="flex items-center gap-1.5 text-xs font-semibold text-[#231B15]">
              <Lock className="h-3.5 w-3.5 text-[#8C6239]" />
              <span>Private Course Files &amp; Downloads</span>
            </p>
            <p className="mt-0.5 text-[11px] leading-relaxed text-[#5E5044]">
              Sign in with your SkillSwap account to verify course access and download course ZIPs, PDFs, or videos.
            </p>
          </div>
          {onOpenAuth && (
            <button
              type="button"
              onClick={onOpenAuth}
              className="shrink-0 rounded-lg bg-[#231B15] px-3.5 py-2 text-xs font-medium text-[#FAF7F2] hover:bg-[#3A2E25]"
            >
              Sign In to Unlock
            </button>
          )}
        </div>
      </div>
    );
  }

  // In learner classroom, hide empty unconfigured vault unless the user can manage it
  if (mode === 'classroom' && configured === false && !effectiveCanManage) {
    return null;
  }

  return (
    <div className="min-w-0 space-y-3 overflow-hidden rounded-xl border border-[#E2D8C8] bg-[#FAF7F2] p-3.5 sm:p-4">
      {/* Header Row */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E2D8C8] pb-2.5">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <ShieldCheck className="h-4 w-4 shrink-0 text-[#4E5D42]" />
            <p className="text-xs font-semibold text-[#231B15]">
              {mode === 'creator'
                ? 'Private Course Files (ZIP, PDF, Video)'
                : 'Course Downloads & Private Materials'}
            </p>
            <span className="font-mono-tabular rounded bg-[#F3EDE2] px-2 py-0.5 text-[10px] font-semibold text-[#8C6239]">
              {files.length} file{files.length === 1 ? '' : 's'}
            </span>
          </div>
          <p className="mt-0.5 text-[11px] text-[#5E5044]">
            {mode === 'creator'
              ? `Stored privately on the server (${sizeLimitInfo.maxMb} MB max). Public listings stay visible while files stay protected behind purchase verification.`
              : effectiveCanDownload
              ? 'Verified access — preview or download protected course ZIPs, PDFs, and videos.'
              : 'Course files are protected. Purchase or enroll in this course to unlock downloads.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={loading || busyAction !== null}
            onClick={() => void loadFiles()}
            aria-label="Refresh course files"
            className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-[#E2D8C8] bg-white px-2.5 py-1 text-[11px] font-medium text-[#5E5044] hover:bg-[#F3EDE2] disabled:opacity-50"
          >
            <RefreshCw className={`h-3 w-3 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>

          {effectiveCanManage && configured !== false && (
            <label className="inline-flex min-h-[34px] cursor-pointer items-center gap-1.5 rounded-lg bg-[#231B15] px-3 py-1 text-xs font-medium text-[#FAF7F2] hover:bg-[#3A2E25]">
              <Upload className="h-3.5 w-3.5" />
              <span>
                {busyAction === 'upload' ? `Uploading ${progressPct}%` : 'Upload Course File'}
              </span>
              <input
                type="file"
                accept={COURSE_FILE_ACCEPT}
                disabled={busyAction !== null}
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = '';
                  if (f) void handleUploadNewFile(f);
                }}
              />
            </label>
          )}
        </div>
      </div>

      {/* Upload Progress Indicator */}
      {(busyAction === 'upload' || busyAction?.startsWith('replace:')) && (
        <div className="space-y-1.5 rounded-lg border border-[#8C6239]/30 bg-white p-2.5">
          <div className="flex items-center justify-between text-[11px] font-medium text-[#231B15]">
            <span>
              {busyAction === 'upload'
                ? 'Uploading securely to server...'
                : 'Uploading replacement asset...'}
            </span>
            <span className="font-mono-tabular text-[#8C6239]">{progressPct}%</span>
          </div>
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#F3EDE2]">
            <div
              className="h-full rounded-full bg-[#8C6239] transition-all duration-150"
              style={{ width: `${Math.max(4, Math.min(100, progressPct))}%` }}
            />
          </div>
          {uploadStats && (
            <p className="font-mono-tabular text-[11px] text-[#847566]">
              {formatUploadStatsLabel(uploadStats)}
            </p>
          )}
        </div>
      )}

      {/* Configuration Notice when server storage is not set yet */}
      {configured === false && effectiveCanManage && (
        <div className="flex items-start gap-2 rounded-lg border border-[#8C6239]/40 bg-[#F3EDE2] p-3 text-[11px] leading-relaxed text-[#5E5044]">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#8C6239]" />
          <div>
            <p className="font-semibold text-[#231B15]">Server Storage Not Configured Yet</p>
            <p className="mt-0.5">
              Configure the server storage environment variables to enable private course ZIP, PDF, and video storage.
            </p>
          </div>
        </div>
      )}

      {/* Error Message */}
      {errorMsg && (
        <div className="flex items-start gap-2 rounded-lg border border-[#C86D51]/40 bg-[#FDF3EF] p-2.5 text-[11px] text-[#7B321C]">
          <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span className="min-w-0 flex-1 break-words">{errorMsg}</span>
        </div>
      )}

      {/* Inline File Preview Stage */}
      {preview && (
        <div className="space-y-2 rounded-xl border border-[#8C6239]/40 bg-white p-3">
          <div className="flex items-center justify-between gap-2 border-b border-[#E2D8C8] pb-2">
            <div className="flex min-w-0 items-center gap-2">
              <KindIcon kind={preview.file.kind} />
              <span className="truncate text-xs font-semibold text-[#231B15]">
                Previewing: {preview.file.displayName}
              </span>
            </div>
            <button
              type="button"
              onClick={clearPreview}
              aria-label="Close file preview"
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-[#E2D8C8] text-[#5E5044] hover:bg-[#FAF7F2]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>

          {preview.file.kind === 'video' ? (
            <ProtectedVideoPlayer
              src={preview.url}
              title={preview.file.displayName}
              compact
            />
          ) : preview.file.kind === 'pdf' ? (
            <div className="h-[340px] w-full overflow-hidden rounded-lg border border-[#E2D8C8] bg-[#FAF7F2]">
              <iframe
                title={`PDF preview: ${preview.file.displayName}`}
                src={preview.url}
                className="h-full w-full border-0"
              />
            </div>
          ) : preview.file.kind === 'audio' ? (
            <audio controls src={preview.url} className="w-full" />
          ) : preview.file.kind === 'image' ? (
            <div className="overflow-hidden rounded-lg border border-[#E2D8C8] bg-[#18130F]">
              <img
                src={preview.url}
                alt={preview.file.displayName}
                className="max-h-[340px] w-full object-contain"
              />
            </div>
          ) : null}
        </div>
      )}

      {/* File List */}
      {loading ? (
        <div className="flex items-center gap-2 rounded-lg border border-[#E2D8C8] bg-white p-3 text-xs text-[#5E5044]">
          <Loader2 className="h-4 w-4 animate-spin text-[#8C6239]" />
          <span>Verifying access and loading private course files...</span>
        </div>
      ) : files.length === 0 ? (
        <div className="rounded-lg border border-dashed border-[#E2D8C8] bg-white/70 p-3.5 text-center text-[11px] text-[#847566]">
          {configured === false
            ? 'Private course files will appear here once storage is configured.'
            : effectiveCanManage
            ? 'No private course files uploaded yet. Upload ZIP packages, PDF workbooks, or videos above.'
            : 'No downloadable archive files are attached to this course yet.'}
        </div>
      ) : (
        <div className="space-y-2">
          {!effectiveCanDownload && (
            <div className="flex flex-col gap-2 rounded-lg border border-[#8C6239]/35 bg-[#F3EDE2] p-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex min-w-0 items-start gap-2">
                <Lock className="mt-0.5 h-4 w-4 shrink-0 text-[#8C6239]" />
                <p className="text-[11px] leading-relaxed text-[#231B15]">
                  {coursePrice === 0
                    ? `Enroll free in "${courseTitle || 'this course'}" to unlock & download all ${files.length} file${
                        files.length === 1 ? '' : 's'
                      }.`
                    : `Purchase "${courseTitle || 'this course'}" (${coursePrice} SC) to unlock & download all ${
                        files.length
                      } file${files.length === 1 ? '' : 's'}.`}
                </p>
              </div>
              {courseStatus === 'approved' && onEnroll && (
                <button
                  type="button"
                  onClick={onEnroll}
                  className="shrink-0 rounded-lg bg-[#231B15] px-3 py-1.5 text-xs font-medium text-[#FAF7F2] hover:bg-[#3A2E25]"
                >
                  {coursePrice === 0 ? 'Enroll Free to Download' : `Unlock for ${coursePrice} SC`}
                </button>
              )}
            </div>
          )}

          {files.map((file) => {
            const isViewing = preview?.file.id === file.id;
            const isReplacing = busyAction === `replace:${file.id}`;
            const isDownloading = busyAction === `download:${file.id}`;
            const isLoadingView = busyAction === `view:${file.id}`;

            return (
              <div
                key={`${file.id}_${file.name}`}
                className="flex flex-col gap-2.5 rounded-lg border border-[#E2D8C8] bg-white p-3 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="flex min-w-0 flex-1 items-center gap-2.5">
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#E2D8C8] bg-[#FAF7F2]">
                    <KindIcon kind={file.kind} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <p title={file.displayName} className="truncate text-xs font-semibold text-[#231B15]">
                        {file.displayName}
                      </p>
                      <span className="font-mono-tabular shrink-0 rounded bg-[#F3EDE2] px-1.5 py-0.5 text-[10px] font-semibold text-[#8C6239]">
                        {kindBadgeLabel(file.kind)}
                      </span>
                    </div>
                    <p className="mt-0.5 font-mono-tabular text-[10px] text-[#847566]">
                      {formatFileSize(file.size)}
                      {' · Private server'}
                      {file.updatedAt ? ` · Updated ${formatDateShort(file.updatedAt)}` : ''}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 sm:shrink-0">
                  {effectiveCanDownload ? (
                    <>
                      {isPreviewableKind(file.kind) && (
                        <button
                          type="button"
                          disabled={busyAction !== null}
                          onClick={() => void handleViewFile(file)}
                          className={`inline-flex min-h-[34px] items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-medium transition-colors disabled:opacity-50 ${
                            isViewing
                              ? 'border-[#8C6239] bg-[#8C6239] text-white'
                              : 'border-[#E2D8C8] bg-[#FAF7F2] text-[#231B15] hover:bg-[#F3EDE2]'
                          }`}
                        >
                          {isLoadingView ? (
                            <Loader2 className="h-3 w-3 animate-spin" />
                          ) : (
                            <Eye className="h-3 w-3" />
                          )}
                          <span>{isViewing ? 'Hide' : 'View'}</span>
                        </button>
                      )}

                      <button
                        type="button"
                        disabled={busyAction !== null}
                        onClick={() => void handleDownloadFile(file)}
                        className="inline-flex min-h-[34px] items-center gap-1 rounded-lg bg-[#231B15] px-3 py-1 text-[11px] font-medium text-[#FAF7F2] hover:bg-[#3A2E25] disabled:opacity-50"
                      >
                        {isDownloading ? (
                          <Loader2 className="h-3 w-3 animate-spin" />
                        ) : (
                          <Download className="h-3 w-3" />
                        )}
                        <span>{isDownloading ? 'Authorizing...' : 'Download'}</span>
                      </button>
                    </>
                  ) : (
                    <span className="inline-flex min-h-[32px] items-center gap-1 rounded-lg border border-[#E2D8C8] bg-[#FAF7F2] px-2.5 py-1 text-[11px] font-medium text-[#847566]">
                      <Lock className="h-3 w-3" />
                      Locked
                    </span>
                  )}

                  {effectiveCanManage && (
                    <>
                      <label className="inline-flex min-h-[34px] cursor-pointer items-center gap-1 rounded-lg border border-[#E2D8C8] bg-[#FAF7F2] px-2.5 py-1 text-[11px] font-medium text-[#231B15] hover:bg-[#F3EDE2]">
                        <RefreshCw className={`h-3 w-3 text-[#8C6239] ${isReplacing ? 'animate-spin' : ''}`} />
                        <span>{isReplacing ? `${progressPct}%` : 'Replace'}</span>
                        <input
                          type="file"
                          accept={COURSE_FILE_ACCEPT}
                          disabled={busyAction !== null}
                          className="hidden"
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            e.target.value = '';
                            if (f) void handleReplaceFile(file, f);
                          }}
                        />
                      </label>

                      <button
                        type="button"
                        disabled={busyAction !== null}
                        onClick={() => setDeleteTarget(file)}
                        aria-label={`Delete ${file.displayName}`}
                        className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-[#C86D51]/40 bg-[#FDF3EF] px-2.5 py-1 text-[11px] font-medium text-[#A1452C] hover:bg-[#F9E3DA] disabled:opacity-50"
                      >
                        <Trash2 className="h-3 w-3" />
                        <span>Delete</span>
                      </button>
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete Private Course File"
        description={
          deleteTarget
            ? `Permanently delete "${deleteTarget.displayName}" from the server? Enrolled learners will no longer be able to download this file.`
            : ''
        }
        confirmLabel="Delete File"
        tone="danger"
        busy={deletingBusy}
        onConfirm={() => void handleConfirmDelete()}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
