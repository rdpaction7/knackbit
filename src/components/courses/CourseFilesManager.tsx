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
  authorizeTigrisDownload,
  CourseFilesApiError,
  deleteCoursePrivateFileRecord,
  deletePrivateCourseFile,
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
  canManage: boolean;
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
  onFilesLoaded,
}: CourseFilesManagerProps) {
  const { showToast } = useToast();
  const isSignedIn = Boolean(auth?.currentUser) && !isDemo;

  const [loading, setLoading] = useState(false);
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
      return;
    }
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await listPrivateCourseFiles(courseId);
      setFiles((prev) => {
        const fetched = Array.isArray(res.files) ? res.files : [];
        if (fetched.length === 0 && prev.length > 0) {
          return prev;
        }
        const fetchedKeys = new Set(
          fetched.map((f) => (f.name || f.displayName || '').toLowerCase().trim())
        );
        const keptLocal = prev.filter(
          (f) => !fetchedKeys.has((f.name || f.displayName || '').toLowerCase().trim())
        );
        return [...keptLocal, ...fetched];
      });
      setServerCanManage(Boolean(res.canManage));
      setServerCanDownload(Boolean(res.canDownload));
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to load private course files.';
      setErrorMsg(msg);
      // Retain existing state on network errors
    } finally {
      setLoading(false);
    }
  }, [courseId, isSignedIn]);

  useEffect(() => {
    clearPreview();
    void loadFiles();
  }, [loadFiles, canManage, canDownload, clearPreview]);

  useEffect(() => {
    if (!isSignedIn || !courseId) return;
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
      (err) => {
        console.warn('Live course files subscription notice:', err);
      }
    );
    return () => unsub();
  }, [courseId, isSignedIn]);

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
      if (preview?.file.id === target.id) {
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
    if (!deleteTarget) return;
    setDeletingBusy(true);
    try {
      await deletePrivateCourseFile(courseId, deleteTarget.id, deleteTarget.name);
      await deleteCoursePrivateFileRecord(courseId, deleteTarget.name);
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
      const isDirectExternal = /^https:\/\/archive\.org\/download\//i.test((file.url || '').trim());
      let targetHref = '';
      let isBlob = false;
      let resolvedName = file.displayName || 'course_file';

      if (isDirectExternal) {
        targetHref = file.url.trim();
      } else {
        const tigrisRef = parseTigrisDownloadRef(file.url);
        let authRes = tigrisRef
          ? await authorizeTigrisDownload(tigrisRef.key, 'attachment', file.displayName)
          : await authorizeCourseFileDownload(courseId, file.id, 'signed', 'attachment', file.name);
        targetHref = authRes.downloadUrl || authRes.blobUrl || '';
        isBlob = Boolean(authRes.blobUrl && !authRes.downloadUrl);
        resolvedName = file.displayName || authRes.filename || 'course_file';

        if (!targetHref) {
          authRes = await authorizeCourseFileDownload(courseId, file.id, 'stream', 'attachment', file.name);
          targetHref = authRes.blobUrl || '';
          isBlob = true;
        }
      }

      if (!targetHref) {
        throw new Error('Unable to obtain authorized file download URL.');
      }

      const link = document.createElement('a');
      link.href = targetHref;
      link.download = resolvedName;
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
      const isDirectExternal = /^https:\/\/archive\.org\/download\//i.test((file.url || '').trim());
      if (isDirectExternal) {
        setPreview({ file, url: file.url.trim(), isBlob: false });
        return;
      }

      // PDFs load as an authenticated Blob URL so iframe CSP/X-Frame-Options doesn't block them
      const preferStream = file.kind === 'pdf';
      const tigrisRef = parseTigrisDownloadRef(file.url);
      const authRes =
        !preferStream && tigrisRef
          ? await authorizeTigrisDownload(tigrisRef.key, 'inline', file.displayName)
          : await authorizeCourseFileDownload(
              courseId,
              file.id,
              preferStream ? 'stream' : 'signed',
              'inline',
              file.name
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
      <section className="min-w-0 border-t border-[var(--lg-border)] pt-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <p className="flex items-center gap-1.5 text-sm font-semibold text-[var(--text-espresso)]">
              <Lock className="h-4 w-4 shrink-0 text-[var(--brand-pine)]" />
              <span>Course Files &amp; Downloads</span>
            </p>
            <p className="mt-1 text-xs leading-relaxed text-[var(--text-umber)]">
              Sign in to verify access and download course ZIPs, PDFs, or videos.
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

  // In learner classroom, hide empty vault unless the viewer can manage it or there's an error
  if (mode === 'classroom' && !loading && files.length === 0 && !effectiveCanManage && !errorMsg) {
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
                  : 'Downloads & Private Materials'}
              </span>
            </h4>
            <span aria-hidden="true" className="text-[var(--text-muted)]">·</span>
            <span className="font-mono-tabular text-xs text-[var(--text-muted)]">
              {files.length} {files.length === 1 ? 'file' : 'files'}
            </span>
          </div>
          <p className="mt-1 text-xs leading-relaxed text-[var(--text-umber)]">
            {mode === 'creator'
              ? `ZIPs, PDFs, audio, or videos (${sizeLimitInfo.maxLabel} max). Protected behind enrollment verification.`
              : effectiveCanDownload
              ? 'Preview or download protected course ZIPs, PDFs, and videos.'
              : 'Purchase or enroll in this course to unlock private downloads.'}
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

          {effectiveCanManage && (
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

      {/* Inline File Preview Stage */}
      {preview && (
        <div className="space-y-3 overflow-hidden rounded-2xl border border-[var(--lg-border)] bg-[var(--lg-surface-subtle)] p-3.5 sm:p-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2">
              <KindIcon kind={preview.file.kind} />
              <span className="truncate text-xs font-semibold text-[var(--text-espresso)]">
                {preview.file.displayName}
              </span>
            </div>
            <button
              type="button"
              onClick={clearPreview}
              aria-label="Close file preview"
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-[var(--lg-border)] bg-[var(--lg-surface)] text-[var(--text-umber)] transition-colors hover:bg-[var(--lg-surface-hover)] hover:text-[var(--text-espresso)]"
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
            <div className="h-[50vh] max-h-[420px] min-h-[260px] w-full overflow-hidden rounded-xl border border-[var(--lg-border)] bg-[var(--lg-surface)]">
              <iframe
                title={`PDF preview: ${preview.file.displayName}`}
                src={preview.url}
                className="h-full w-full border-0"
              />
            </div>
          ) : preview.file.kind === 'audio' ? (
            <audio controls src={preview.url} className="w-full" />
          ) : preview.file.kind === 'image' ? (
            <div className="overflow-hidden rounded-xl border border-[var(--lg-border)] bg-black/90">
              <img
                src={preview.url}
                alt={preview.file.displayName}
                referrerPolicy="no-referrer"
                className="max-h-[380px] w-full object-contain"
              />
            </div>
          ) : null}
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
          {effectiveCanManage
            ? 'No private course files yet. Upload ZIP packages, PDFs, audio, or videos above.'
            : 'No downloadable files are attached to this course yet.'}
        </div>
      ) : (
        <div className="space-y-2.5">
          {!effectiveCanDownload && (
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
              const isViewing = preview?.file.id === file.id;
              const isReplacing = busyAction === `replace:${file.id}`;
              const isDownloading = busyAction === `download:${file.id}`;
              const isLoadingView = busyAction === `view:${file.id}`;

              return (
                <div
                  key={`${file.id}_${file.name}`}
                  className="flex flex-col gap-3 py-3.5 sm:flex-row sm:items-center sm:justify-between"
                >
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
                      <p className="mt-0.5 font-mono-tabular truncate text-[11px] text-[var(--text-muted)] flex items-center gap-1.5 flex-wrap">
                        <span>{kindLabel(file.kind)}</span>
                        <span aria-hidden="true"> · </span>
                        <span>{formatFileSize(file.size)}</span>
                        <span aria-hidden="true"> · </span>
                        <span className="inline-flex items-center rounded border border-[var(--lg-border)] bg-[var(--lg-surface-subtle)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--text-umber)]">
                          {getStorageServerLabel(file.releaseTag, file.url)}
                        </span>
                        {file.updatedAt && (
                          <>
                            <span aria-hidden="true"> · </span>
                            <span>{formatDateShort(file.updatedAt)}</span>
                          </>
                        )}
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
                            className={`inline-flex min-h-[38px] items-center justify-center gap-1.5 whitespace-nowrap rounded-full border px-3.5 py-1.5 text-xs font-medium transition-colors disabled:opacity-50 ${
                              isViewing
                                ? 'border-[var(--brand-pine)] bg-[var(--lg-cta-bg)] text-[var(--lg-cta-text)]'
                                : 'border-[var(--lg-border)] bg-[var(--lg-surface)] text-[var(--text-espresso)] hover:bg-[var(--lg-surface-hover)]'
                            }`}
                          >
                            {isLoadingView ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <Eye className="h-3.5 w-3.5" />
                            )}
                            <span>{isViewing ? 'Hide' : 'Preview'}</span>
                          </button>
                        )}

                        <button
                          type="button"
                          disabled={busyAction !== null}
                          onClick={() => void handleDownloadFile(file)}
                          className="inline-flex min-h-[38px] items-center justify-center gap-1.5 whitespace-nowrap rounded-full bg-[var(--lg-cta-bg)] px-3.5 py-1.5 text-xs font-semibold text-[var(--lg-cta-text)] transition-colors hover:bg-[var(--lg-cta-hover)] disabled:opacity-50"
                        >
                          {isDownloading ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Download className="h-3.5 w-3.5" />
                          )}
                          <span>{isDownloading ? 'Preparing...' : 'Download'}</span>
                        </button>
                      </>
                    ) : (
                      <span className="inline-flex min-h-[34px] items-center gap-1.5 text-xs font-medium text-[var(--text-muted)]">
                        <Lock className="h-3.5 w-3.5" />
                        <span>Locked</span>
                      </span>
                    )}

                    {effectiveCanManage && (
                      <>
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
                      </>
                    )}
                  </div>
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
            ? `Permanently delete "${deleteTarget.displayName}" from the server? Enrolled learners will no longer be able to download this file.`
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
