import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Archive,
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
  authorizeTigrisDownload,
  deleteCoursePrivateFileRecord,
  deletePrivateCourseFile,
  detectSourceServerNumber,
  formatUploadStatsLabel,
  getStorageServerLabel,
  getUploadSizeLimitInfo,
  listPrivateCourseFiles,
  parseTigrisDownloadRef,
  replacePrivateCourseFile,
  saveCoursePrivateFileRecord,
  subscribeToCoursePrivateFiles,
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
  canManage?: boolean;
  canUpload?: boolean;
  canDelete?: boolean;
  canDownload: boolean;
  isDemo?: boolean;
  onEnroll?: () => void;
  onOpenAuth?: () => void;
  onFilesLoaded?: (files: CoursePrivateFileSummary[]) => void;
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

function kindLabel(kind: CoursePrivateFileKind): string {
  switch (kind) {
    case 'zip':
      return 'ZIP';
    case 'pdf':
      return 'PDF';
    case 'video':
      return 'Video';
    case 'audio':
      return 'Audio';
    case 'image':
      return 'Image';
    default:
      return 'File';
  }
}

function KindIcon({ kind }: { kind: CoursePrivateFileKind }) {
  if (kind === 'zip') return <Archive className="h-4 w-4 shrink-0 text-[var(--brand-pine)]" />;
  if (kind === 'video') return <Film className="h-4 w-4 shrink-0 text-[var(--brand-pine)]" />;
  if (kind === 'audio') return <Headphones className="h-4 w-4 shrink-0 text-[var(--brand-pine)]" />;
  if (kind === 'image') return <ImageIcon className="h-4 w-4 shrink-0 text-[var(--brand-pine)]" />;
  return <FileText className="h-4 w-4 shrink-0 text-[var(--brand-pine)]" />;
}

function isAutoInlineMediaKind(kind: CoursePrivateFileKind): boolean {
  return kind === 'video' || kind === 'image' || kind === 'audio';
}

function isPdfKind(kind: CoursePrivateFileKind): boolean {
  return kind === 'pdf';
}

/**
 * Automatically authorizes and renders video, image, and audio files inline
 * with zero extra "Preview" click required. Keeps downloads disabled and shows
 * the tiny 1 / 2 storage server indicator.
 */
function InlineProtectedMedia({
  courseId,
  file,
}: {
  courseId: string;
  file: CoursePrivateFileSummary;
}) {
  const [resolvedUrl, setResolvedUrl] = useState<string>('');
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const blobUrlRef = useRef<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    setResolvedUrl('');

    if (blobUrlRef.current) {
      URL.revokeObjectURL(blobUrlRef.current);
      blobUrlRef.current = null;
    }

    const run = async () => {
      try {
        const tigrisRef = parseTigrisDownloadRef(file.url);
        const authRes = tigrisRef
          ? await authorizeTigrisDownload(tigrisRef.key, 'inline', file.displayName)
          : await authorizeCourseFileDownload(
              courseId,
              file.id,
              'signed',
              'inline',
              file.name
            );
        if (cancelled) {
          if (authRes.blobUrl) URL.revokeObjectURL(authRes.blobUrl);
          return;
        }
        const targetUrl = authRes.blobUrl || authRes.downloadUrl || '';
        if (!targetUrl) {
          throw new Error('Unable to load protected media stream.');
        }
        if (authRes.blobUrl) {
          blobUrlRef.current = authRes.blobUrl;
        }
        setResolvedUrl(targetUrl);
      } catch (err) {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : 'Unable to load media.');
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    void run();

    return () => {
      cancelled = true;
      if (blobUrlRef.current) {
        URL.revokeObjectURL(blobUrlRef.current);
        blobUrlRef.current = null;
      }
    };
  }, [courseId, file.id, file.name, file.url, file.displayName]);

  const serverNum = detectSourceServerNumber(resolvedUrl, file.url, file.releaseTag);

  if (loading) {
    return (
      <div className="flex min-h-[120px] items-center justify-center gap-2 rounded-xl border border-[var(--lg-border)] bg-[var(--lg-surface-subtle)] px-4 py-6 text-xs text-[var(--text-muted)]">
        <Loader2 className="h-4 w-4 animate-spin text-[var(--brand-pine)]" />
        <span>Loading {kindLabel(file.kind).toLowerCase()}...</span>
      </div>
    );
  }

  if (error || !resolvedUrl) {
    return (
      <div className="flex items-center gap-2 rounded-xl border border-[var(--lg-danger-border)] bg-[var(--lg-danger-bg)] px-3.5 py-2.5 text-xs text-[var(--lg-danger-text)]">
        <AlertCircle className="h-3.5 w-3.5 shrink-0" />
        <span className="truncate">{error || 'Unable to display media.'}</span>
      </div>
    );
  }

  if (file.kind === 'video') {
    return (
      <ProtectedVideoPlayer
        src={resolvedUrl}
        sourceHint={file.releaseTag || file.url}
        title={file.displayName}
        compact
      />
    );
  }

  if (file.kind === 'image') {
    return (
      <div
        onContextMenu={(e) => e.preventDefault()}
        className="relative overflow-hidden rounded-xl border border-[var(--lg-border)] bg-black/90"
      >
        <img
          src={resolvedUrl}
          alt={file.displayName}
          referrerPolicy="no-referrer"
          draggable={false}
          onContextMenu={(e) => e.preventDefault()}
          className="no-media-save max-h-[420px] w-full select-none object-contain"
        />
        {serverNum && (
          <span
            aria-hidden="true"
            className="font-mono-tabular pointer-events-none absolute right-2 top-1.5 z-10 select-none text-[9px] font-medium leading-none text-white/40"
          >
            {serverNum}
          </span>
        )}
      </div>
    );
  }

  if (file.kind === 'audio') {
    return (
      <div
        onContextMenu={(e) => e.preventDefault()}
        className="relative flex items-center gap-2 rounded-xl border border-[var(--lg-border)] bg-[var(--lg-surface-subtle)] px-3 py-2.5"
      >
        <audio
          controls
          controlsList="nodownload noplaybackrate"
          src={resolvedUrl}
          onContextMenu={(e) => e.preventDefault()}
          className="w-full"
        />
        {serverNum && (
          <span
            aria-hidden="true"
            className="font-mono-tabular pointer-events-none shrink-0 select-none text-[9px] font-medium leading-none text-[var(--text-muted)] opacity-60"
          >
            {serverNum}
          </span>
        )}
      </div>
    );
  }

  return null;
}

export function CourseFilesManager({
  courseId,
  courseTitle,
  coursePrice,
  courseStatus = 'approved',
  mode,
  canManage,
  canUpload,
  canDelete,
  canDownload,
  isDemo = false,
  onEnroll,
  onOpenAuth,
  onFilesLoaded,
}: CourseFilesManagerProps) {
  const { showToast } = useToast();
  const isSignedIn = Boolean(auth?.currentUser) && !isDemo;

  const propCanUpload = canUpload ?? Boolean(canManage);
  const propCanDelete = canDelete ?? Boolean(canManage);

  const [loading, setLoading] = useState(false);
  const [files, setFiles] = useState<CoursePrivateFileSummary[]>([]);
  const [serverChecked, setServerChecked] = useState(false);
  const [serverCourseExists, setServerCourseExists] = useState(true);
  const [serverCanUpload, setServerCanUpload] = useState(false);
  const [serverCanDelete, setServerCanDelete] = useState(false);
  const [serverCanDownload, setServerCanDownload] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [progressPct, setProgressPct] = useState(0);
  const [uploadStats, setUploadStats] = useState<UploadProgressInfo | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<CoursePrivateFileSummary | null>(null);
  const [deletingBusy, setDeletingBusy] = useState(false);

  const [pdfPreview, setPdfPreview] = useState<ActivePreviewState | null>(null);
  const previewBlobRef = useRef<string | null>(null);
  const onFilesLoadedRef = useRef(onFilesLoaded);
  onFilesLoadedRef.current = onFilesLoaded;

  useEffect(() => {
    onFilesLoadedRef.current?.(files);
  }, [files]);

  const clearPreview = useCallback(() => {
    if (previewBlobRef.current) {
      URL.revokeObjectURL(previewBlobRef.current);
      previewBlobRef.current = null;
    }
    setPdfPreview(null);
  }, []);

  useEffect(() => {
    return () => {
      if (previewBlobRef.current) {
        URL.revokeObjectURL(previewBlobRef.current);
        previewBlobRef.current = null;
      }
    };
  }, []);

  // Reset all state & permissions strictly whenever courseId or auth state changes
  useEffect(() => {
    setFiles([]);
    setServerChecked(false);
    setServerCourseExists(true);
    setServerCanUpload(false);
    setServerCanDelete(false);
    setServerCanDownload(false);
    setErrorMsg(null);
    clearPreview();
  }, [courseId, isSignedIn, clearPreview]);

  const loadFiles = useCallback(async () => {
    if (!isSignedIn || !courseId) {
      setFiles([]);
      setServerChecked(false);
      setServerCanUpload(false);
      setServerCanDelete(false);
      setServerCanDownload(false);
      return;
    }
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await listPrivateCourseFiles(courseId);
      const fetched = Array.isArray(res.files) ? res.files : [];
      setFiles(fetched);
      setServerCourseExists(res.courseExists !== false);
      setServerCanUpload(Boolean(res.canUpload ?? res.canManage));
      setServerCanDelete(Boolean(res.canDelete ?? res.canManage));
      setServerCanDownload(Boolean(res.canDownload));
      setServerChecked(true);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to load private course files.';
      setErrorMsg(msg);
      setServerCanUpload(false);
      setServerCanDelete(false);
      setServerCanDownload(false);
      setServerChecked(false);
    } finally {
      setLoading(false);
    }
  }, [courseId, isSignedIn]);

  useEffect(() => {
    clearPreview();
    void loadFiles();
  }, [loadFiles, propCanUpload, propCanDelete, canDownload, clearPreview]);

  // Real-time Firestore listener ONLY when viewer is already authorized by server
  const effectiveCanUpload = Boolean(
    isSignedIn &&
      propCanUpload &&
      serverChecked &&
      (serverCanUpload || (!serverCourseExists && mode === 'creator'))
  );
  const effectiveCanDelete = Boolean(
    isSignedIn &&
      propCanDelete &&
      serverChecked &&
      (serverCanDelete || (!serverCourseExists && mode === 'creator'))
  );
  const effectiveCanView = Boolean(
    isSignedIn &&
      canDownload &&
      serverChecked &&
      (serverCanDownload || (!serverCourseExists && mode === 'creator' && propCanUpload))
  );

  useEffect(() => {
    if (!isSignedIn || !courseId || !effectiveCanView) return;
    const unsub = subscribeToCoursePrivateFiles(
      courseId,
      (firestoreFiles) => {
        if (firestoreFiles && firestoreFiles.length > 0) {
          setFiles((prev) => {
            const fsKeys = new Set(
              firestoreFiles.map((f) => (f.name || f.displayName || '').toLowerCase().trim())
            );
            const remaining = prev.filter(
              (f) => !fsKeys.has((f.name || f.displayName || '').toLowerCase().trim())
            );
            return [...firestoreFiles, ...remaining];
          });
        }
      },
      () => {
        // Silently ignore listener permission errors for unauthorized viewers
      }
    );
    return () => unsub();
  }, [courseId, isSignedIn, effectiveCanView]);

  const sizeLimitInfo = useMemo(() => getUploadSizeLimitInfo(), []);

  const handleUploadNewFile = async (file: File) => {
    if (!effectiveCanUpload) return;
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
      try {
        await saveCoursePrivateFileRecord(courseId, uploaded);
      } catch (saveErr) {
        console.warn('saveCoursePrivateFileRecord note:', saveErr);
      }
      setFiles((prev) => [
        uploaded,
        ...prev.filter(
          (item) => item.name !== uploaded.name && item.displayName !== uploaded.displayName
        ),
      ]);
      const serverLabel = getStorageServerLabel(uploaded.releaseTag, uploaded.url);
      showToast(`Uploaded "${uploaded.displayName}" to ${serverLabel}.`, 'success');
      void loadFiles();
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
    if (!effectiveCanUpload) return;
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
      try {
        await saveCoursePrivateFileRecord(courseId, replaced);
      } catch (saveErr) {
        console.warn('saveCoursePrivateFileRecord note:', saveErr);
      }
      if (target.name && target.name !== replaced.name) {
        await deletePrivateCourseFile(courseId, target.id, target.name).catch(() => {});
        await deleteCoursePrivateFileRecord(courseId, target.name);
      }
      if (pdfPreview?.file.id === target.id) {
        clearPreview();
      }
      const serverLabel = getStorageServerLabel(replaced.releaseTag, replaced.url);
      showToast(
        `Replaced "${target.displayName}" with "${replaced.displayName}" on ${serverLabel}.`,
        'success'
      );
      void loadFiles();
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
    if (!deleteTarget || !effectiveCanDelete) return;
    setDeletingBusy(true);
    try {
      await deletePrivateCourseFile(courseId, deleteTarget.id, deleteTarget.name);
      await deleteCoursePrivateFileRecord(courseId, deleteTarget.name);
      if (pdfPreview?.file.id === deleteTarget.id) {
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

  // Used ONLY for PDF files
  const handlePreviewPdf = async (file: CoursePrivateFileSummary) => {
    if (!effectiveCanView) {
      showToast('Purchase or enroll in this course to preview this PDF.', 'error');
      return;
    }
    if (pdfPreview?.file.id === file.id) {
      clearPreview();
      return;
    }
    setErrorMsg(null);
    setBusyAction(`view:${file.id}`);
    clearPreview();
    try {
      const authRes = await authorizeCourseFileDownload(
        courseId,
        file.id,
        'stream',
        'inline',
        file.name
      );
      const targetUrl = authRes.blobUrl || authRes.downloadUrl || '';
      if (!targetUrl) {
        throw new Error('PDF preview is unavailable for this file.');
      }
      const isBlob = Boolean(authRes.blobUrl);
      if (isBlob) {
        previewBlobRef.current = targetUrl;
      }
      setPdfPreview({ file, url: targetUrl, isBlob });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to open PDF preview.';
      setErrorMsg(msg);
      showToast(msg, 'error');
    } finally {
      setBusyAction(null);
    }
  };

  if (!isSignedIn) {
    return (
      <section className="min-w-0 border-t border-[var(--lg-border)] pt-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <p className="flex items-center gap-1.5 text-sm font-semibold text-[var(--text-espresso)]">
              <Lock className="h-4 w-4 shrink-0 text-[var(--brand-pine)]" />
              <span>Private Course Files</span>
            </p>
            <p className="mt-1 text-xs leading-relaxed text-[var(--text-umber)]">
              Sign in to verify access and view course materials.
            </p>
          </div>
          {onOpenAuth && (
            <button
              type="button"
              onClick={onOpenAuth}
              className="inline-flex min-h-[42px] w-full shrink-0 items-center justify-center whitespace-nowrap rounded-full bg-[var(--lg-cta-bg)] px-5 py-2 text-xs font-semibold text-[var(--lg-cta-text)] transition-colors hover:bg-[var(--lg-cta-hover)] sm:w-auto"
            >
              Sign in to unlock
            </button>
          )}
        </div>
      </section>
    );
  }

  // In learner classroom, hide empty vault unless viewer can upload/delete or there's an error
  if (
    mode === 'classroom' &&
    !loading &&
    files.length === 0 &&
    !effectiveCanUpload &&
    !effectiveCanDelete &&
    !errorMsg
  ) {
    return null;
  }

  return (
    <section className="min-w-0 space-y-4">
      {/* Clean Editorial Header Row */}
      <div className="flex flex-col gap-3 border-b border-[var(--lg-border)] pb-3.5 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
            <h4 className="font-serif-display flex items-center gap-1.5 text-base font-semibold text-[var(--text-espresso)]">
              <ShieldCheck className="h-4 w-4 shrink-0 text-[var(--brand-mint-ink)]" />
              <span>
                {mode === 'creator'
                  ? 'Private Course Files'
                  : 'Private Course Materials'}
              </span>
            </h4>
            <span aria-hidden="true" className="text-[var(--text-muted)]">·</span>
            <span className="font-mono-tabular text-xs text-[var(--text-muted)]">
              {files.length} {files.length === 1 ? 'file' : 'files'}
            </span>
          </div>
          <p className="mt-1 text-xs leading-relaxed text-[var(--text-umber)]">
            {mode === 'creator'
              ? effectiveCanUpload
                ? `ZIPs, PDFs, audio, images, or videos (${sizeLimitInfo.maxLabel} max). Protected behind enrollment verification. Downloads disabled.`
                : 'Read-only moderation view. Only the course creator can upload or replace files.'
              : effectiveCanView
              ? 'Videos, images, and audio play inline automatically. Click Preview on PDFs. Downloads are disabled.'
              : 'Purchase or enroll in this course to unlock private materials.'}
          </p>
        </div>

        <div className="flex w-full items-center gap-2 sm:w-auto sm:shrink-0">
          <button
            type="button"
            disabled={loading || busyAction !== null}
            onClick={() => void loadFiles()}
            aria-label="Refresh course files"
            className="inline-flex min-h-[40px] shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-full border border-[var(--lg-border)] bg-[var(--lg-surface)] px-3.5 py-1.5 text-xs font-medium text-[var(--text-umber)] transition-colors hover:bg-[var(--lg-surface-hover)] hover:text-[var(--text-espresso)] disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>

          {effectiveCanUpload && (
            <label className="inline-flex min-h-[40px] flex-1 cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-full bg-[var(--lg-cta-bg)] px-4 py-1.5 text-xs font-semibold text-[var(--lg-cta-text)] transition-colors hover:bg-[var(--lg-cta-hover)] sm:flex-initial">
              <Upload className="h-3.5 w-3.5 shrink-0" />
              <span>
                {busyAction === 'upload' ? `Uploading ${progressPct}%` : 'Upload file'}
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
        <div className="space-y-2 rounded-2xl border border-[var(--lg-border)] bg-[var(--lg-surface-subtle)] p-3.5">
          <div className="flex items-center justify-between gap-2 text-xs font-medium text-[var(--text-espresso)]">
            <span className="truncate">
              {busyAction === 'upload'
                ? 'Uploading privately to server...'
                : 'Uploading replacement file...'}
            </span>
            <span className="font-mono-tabular shrink-0 font-semibold text-[var(--brand-pine)]">
              {progressPct}%
            </span>
          </div>
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--lg-border)]">
            <div
              className="h-full rounded-full bg-[#00D68F] transition-all duration-150"
              style={{ width: `${Math.max(4, Math.min(100, progressPct))}%` }}
            />
          </div>
          {uploadStats && (
            <p className="font-mono-tabular text-[11px] text-[var(--text-muted)]">
              {formatUploadStatsLabel(uploadStats)}
            </p>
          )}
        </div>
      )}

      {/* Error Message */}
      {errorMsg && (
        <div className="flex items-start gap-2.5 rounded-2xl border border-[var(--lg-danger-border)] bg-[var(--lg-danger-bg)] p-3.5 text-xs text-[var(--lg-danger-text)]">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span className="min-w-0 flex-1 break-words">{errorMsg}</span>
        </div>
      )}

      {/* File List */}
      {loading ? (
        <div className="flex items-center gap-2.5 py-6 text-xs text-[var(--text-umber)]">
          <Loader2 className="h-4 w-4 animate-spin text-[var(--brand-pine)]" />
          <span>Verifying access and loading course files...</span>
        </div>
      ) : files.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-[var(--lg-border)] px-4 py-7 text-center text-xs text-[var(--text-muted)]">
          {effectiveCanUpload
            ? 'No private course files yet. Upload ZIP packages, PDFs, audio, images, or videos above.'
            : 'No course materials are attached to this course yet.'}
        </div>
      ) : (
        <div className="space-y-3">
          {!effectiveCanView && (
            <div className="flex flex-col gap-3 rounded-2xl border border-[var(--lg-info-border)] bg-[var(--lg-info-bg)] p-3.5 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex min-w-0 items-start gap-2.5">
                <Lock className="mt-0.5 h-4 w-4 shrink-0 text-[var(--brand-pine)]" />
                <p className="text-xs leading-relaxed text-[var(--text-espresso)]">
                  {coursePrice === 0
                    ? `Enroll free in "${courseTitle || 'this course'}" to unlock all ${files.length} file${
                        files.length === 1 ? '' : 's'
                      }.`
                    : `Purchase "${courseTitle || 'this course'}" (${coursePrice} SC) to unlock all ${
                        files.length
                      } file${files.length === 1 ? '' : 's'}.`}
                </p>
              </div>
              {courseStatus === 'approved' && onEnroll && (
                <button
                  type="button"
                  onClick={onEnroll}
                  className="inline-flex min-h-[40px] w-full shrink-0 items-center justify-center whitespace-nowrap rounded-full bg-[var(--lg-cta-bg)] px-4 py-2 text-xs font-semibold text-[var(--lg-cta-text)] transition-colors hover:bg-[var(--lg-cta-hover)] sm:w-auto"
                >
                  {coursePrice === 0 ? 'Enroll free' : `Unlock for ${coursePrice} SC`}
                </button>
              )}
            </div>
          )}

          <div className="divide-y divide-[var(--lg-border)]">
            {files.map((file) => {
              const isPdfOpen = pdfPreview?.file.id === file.id;
              const isReplacing = busyAction === `replace:${file.id}`;
              const isLoadingPdf = busyAction === `view:${file.id}`;
              const showInlineMedia = effectiveCanView && isAutoInlineMediaKind(file.kind);
              const showPdfButton = effectiveCanView && isPdfKind(file.kind);
              const pdfServerNum =
                isPdfOpen && pdfPreview
                  ? detectSourceServerNumber(pdfPreview.url, file.url, file.releaseTag)
                  : null;

              return (
                <div key={`${file.id}_${file.name}`} className="space-y-3 py-4 first:pt-2">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div className="flex min-w-0 flex-1 items-center gap-3">
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--lg-surface-subtle)]">
                        <KindIcon kind={file.kind} />
                      </div>
                      <div className="min-w-0 flex-1">
                        <p
                          title={file.displayName}
                          className="truncate text-sm font-medium text-[var(--text-espresso)]"
                        >
                          {file.displayName}
                        </p>
                        <p className="mt-0.5 flex flex-wrap items-center gap-1.5 truncate font-mono-tabular text-[11px] text-[var(--text-muted)]">
                          <span>{kindLabel(file.kind)}</span>
                          <span aria-hidden="true">·</span>
                          <span>{formatFileSize(file.size)}</span>
                          <span aria-hidden="true">·</span>
                          <span className="inline-flex items-center rounded border border-[var(--lg-border)] bg-[var(--lg-surface-subtle)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--text-umber)]">
                            {getStorageServerLabel(file.releaseTag, file.url)}
                          </span>
                          {file.updatedAt && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>{formatDateShort(file.updatedAt)}</span>
                            </>
                          )}
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 sm:shrink-0">
                      {!effectiveCanView ? (
                        <span className="inline-flex min-h-[34px] items-center gap-1.5 text-xs font-medium text-[var(--text-muted)]">
                          <Lock className="h-3.5 w-3.5" />
                          <span>Locked</span>
                        </span>
                      ) : showPdfButton ? (
                        <button
                          type="button"
                          disabled={busyAction !== null}
                          onClick={() => void handlePreviewPdf(file)}
                          className={`inline-flex min-h-[38px] items-center justify-center gap-1.5 whitespace-nowrap rounded-full border px-3.5 py-1.5 text-xs font-medium transition-colors disabled:opacity-50 ${
                            isPdfOpen
                              ? 'border-[var(--brand-pine)] bg-[var(--lg-cta-bg)] text-[var(--lg-cta-text)]'
                              : 'border-[var(--lg-border)] bg-[var(--lg-surface)] text-[var(--text-espresso)] hover:bg-[var(--lg-surface-hover)]'
                          }`}
                        >
                          {isLoadingPdf ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Eye className="h-3.5 w-3.5" />
                          )}
                          <span>{isPdfOpen ? 'Hide' : 'Preview'}</span>
                        </button>
                      ) : !showInlineMedia ? (
                        <span className="inline-flex min-h-[34px] items-center gap-1.5 px-1.5 text-xs font-medium text-[var(--text-muted)]">
                          <span>View-only</span>
                        </span>
                      ) : null}

                      {effectiveCanUpload && (
                        <label className="inline-flex min-h-[38px] cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-full border border-[var(--lg-border)] bg-[var(--lg-surface)] px-3.5 py-1.5 text-xs font-medium text-[var(--text-espresso)] transition-colors hover:bg-[var(--lg-surface-hover)]">
                          <RefreshCw
                            className={`h-3.5 w-3.5 text-[var(--brand-pine)] ${
                              isReplacing ? 'animate-spin' : ''
                            }`}
                          />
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
                      )}

                      {effectiveCanDelete && (
                        <button
                          type="button"
                          disabled={busyAction !== null}
                          onClick={() => setDeleteTarget(file)}
                          aria-label={`Delete ${file.displayName}`}
                          className="inline-flex min-h-[38px] items-center justify-center gap-1.5 whitespace-nowrap rounded-full border border-[var(--lg-danger-border)] bg-[var(--lg-danger-bg)] px-3 py-1.5 text-xs font-medium text-[var(--lg-danger-text)] transition-opacity hover:opacity-90 disabled:opacity-50"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          <span>Delete</span>
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Auto-rendered inline media for videos, images, and audio */}
                  {showInlineMedia && (
                    <InlineProtectedMedia courseId={courseId} file={file} />
                  )}

                  {/* Inline PDF preview stage (opened via Preview button) */}
                  {showPdfButton && isPdfOpen && pdfPreview && (
                    <div className="space-y-2 overflow-hidden rounded-2xl border border-[var(--lg-border)] bg-[var(--lg-surface-subtle)] p-3">
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate text-xs font-semibold text-[var(--text-espresso)]">
                          {file.displayName}
                        </span>
                        <button
                          type="button"
                          onClick={clearPreview}
                          aria-label="Close PDF preview"
                          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-[var(--lg-border)] bg-[var(--lg-surface)] text-[var(--text-umber)] hover:bg-[var(--lg-surface-hover)] hover:text-[var(--text-espresso)]"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                      <div
                        onContextMenu={(e) => e.preventDefault()}
                        className="relative h-[50vh] max-h-[420px] min-h-[260px] w-full overflow-hidden rounded-xl border border-[var(--lg-border)] bg-[var(--lg-surface)]"
                      >
                        <iframe
                          title={`PDF preview: ${file.displayName}`}
                          src={
                            pdfPreview.url.includes('#')
                              ? pdfPreview.url
                              : `${pdfPreview.url}#toolbar=0&navpanes=0&scrollbar=1`
                          }
                          className="h-full w-full border-0"
                        />
                        {pdfServerNum && (
                          <span
                            aria-hidden="true"
                            className="font-mono-tabular pointer-events-none absolute right-2 top-1.5 z-10 select-none text-[9px] font-medium leading-none text-[var(--text-muted)] opacity-60"
                          >
                            {pdfServerNum}
                          </span>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete Private Course File"
        description={
          deleteTarget
            ? `Permanently delete "${deleteTarget.displayName}" from the server? Enrolled learners will no longer be able to access this file.`
            : ''
        }
        confirmLabel="Delete File"
        tone="danger"
        busy={deletingBusy}
        onConfirm={() => void handleConfirmDelete()}
        onCancel={() => setDeleteTarget(null)}
      />
    </section>
  );
}
