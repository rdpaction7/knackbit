import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Award,
  Check,
  Database,
  Download,
  Eye,
  Lock,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  X,
} from 'lucide-react';
import { useToast } from '@/src/components/ui/Toast';
import { CertificatePreviewModal } from '@/src/components/certificates/CertificatePreviewCard';
import { useBodyScrollLock } from '@/src/hooks/useBodyScrollLock';
import {
  formatCertificateDate,
  isValidCertificateIdFormat,
  normalizeCertificateCodeInput,
  normalizeCertificatePrefix,
} from '@/src/lib/certificates';
import { downloadCertificatePdf } from '@/src/lib/certificatePdf';
import { uploadCertificateImageToSkillswpa } from '@/src/services/courseFilesService';
import { syncCertificateToSupabase } from '@/src/services/certificateReleaseService';
import {
  creatorSaveCourseCertificateDefaults,
  creatorUpdateIssuedCertificate,
  getCertificateById,
  getCourseCertificateSetting,
  listCourseCertificatesForCreator,
} from '@/src/services/firestoreService';
import type {
  Certificate,
  Course,
  CourseCertificateSetting,
  SkillCategory,
} from '@/src/types';

interface CourseOwnerCertificateModalProps {
  course: Course;
  creatorUid: string;
  categories: SkillCategory[];
  onClose: () => void;
}

interface CertRowDraft {
  courseTitle: string;
  courseCategory: string;
  certificateCode: string;
}

const INPUT_CLASS =
  'mt-1.5 min-h-[40px] w-full rounded-xl border border-[var(--lg-input-border)] bg-[var(--lg-input-bg)] px-3 py-2 text-xs text-[var(--text-espresso)] outline-none transition-colors placeholder:text-[var(--text-muted)] focus:border-[var(--brand-pine)]';

const SECONDARY_BTN_CLASS =
  'inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-full border border-[var(--lg-border)] bg-[var(--lg-surface)] px-3.5 py-1.5 text-xs font-medium text-[var(--text-espresso)] transition-colors hover:bg-[var(--lg-surface-hover)] disabled:opacity-50';

export function CourseOwnerCertificateModal({
  course,
  creatorUid,
  categories,
  onClose,
}: CourseOwnerCertificateModalProps) {
  const { showToast } = useToast();

  useBodyScrollLock(true, onClose);

  const [loading, setLoading] = useState(true);
  const [setting, setSetting] = useState<CourseCertificateSetting | null>(null);

  const [defaultTitle, setDefaultTitle] = useState(course.title);
  const [defaultCategory, setDefaultCategory] = useState(course.category);
  const [defaultPrefix, setDefaultPrefix] = useState('KB');
  const [savingDefaults, setSavingDefaults] = useState(false);

  const [issuedCerts, setIssuedCerts] = useState<Certificate[]>([]);
  const [rowDrafts, setRowDrafts] = useState<Record<string, CertRowDraft>>({});
  const [savingCertId, setSavingCertId] = useState<string | null>(null);
  const [syncingCertId, setSyncingCertId] = useState<string | null>(null);

  const [lookupId, setLookupId] = useState('');
  const [lookingUp, setLookingUp] = useState(false);

  const [previewCert, setPreviewCert] = useState<Certificate | null>(null);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);

  const hydrateDrafts = (certs: Certificate[]) => {
    const next: Record<string, CertRowDraft> = {};
    for (const c of certs) {
      next[c.id] = {
        courseTitle: c.courseTitle,
        courseCategory: c.courseCategory,
        certificateCode: c.certificateCode,
      };
    }
    setRowDrafts(next);
  };

  const loadData = async () => {
    setLoading(true);
    try {
      const [s, certs] = await Promise.all([
        getCourseCertificateSetting(course.id).catch(() => null),
        listCourseCertificatesForCreator(course.id, creatorUid).catch(() => []),
      ]);
      setSetting(s);
      setDefaultTitle(s?.courseTitle || course.title);
      setDefaultCategory(s?.courseCategory || course.category);
      setDefaultPrefix(s?.certificateIdPrefix || 'KB');
      setIssuedCerts(certs);
      hydrateDrafts(certs);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadData();
  }, [course.id, creatorUid]);

  const handleSaveDefaults = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanTitle = defaultTitle.trim();
    const cleanCategory = defaultCategory.trim();
    if (!cleanTitle || !cleanCategory) {
      showToast('Course name and category cannot be empty.', 'error');
      return;
    }
    setSavingDefaults(true);
    try {
      const saved = await creatorSaveCourseCertificateDefaults(creatorUid, course, {
        courseTitle: cleanTitle,
        courseCategory: cleanCategory,
        certificateIdPrefix: defaultPrefix,
      });
      setSetting(saved);
      setDefaultTitle(saved.courseTitle);
      setDefaultCategory(saved.courseCategory || cleanCategory);
      setDefaultPrefix(saved.certificateIdPrefix || normalizeCertificatePrefix(defaultPrefix));
      showToast('Saved course certificate defaults (name, category & ID prefix).', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to save certificate defaults.', 'error');
    } finally {
      setSavingDefaults(false);
    }
  };

  const handleLookupById = async () => {
    const code = normalizeCertificateCodeInput(lookupId);
    if (!isValidCertificateIdFormat(code)) {
      showToast('Enter a valid Certificate ID (6–64 alphanumeric, hyphen, or underscore characters).', 'error');
      return;
    }
    setLookingUp(true);
    try {
      const cert = await getCertificateById(code);
      if (!cert) {
        showToast(`No certificate found with ID "${code}".`, 'info');
        return;
      }
      if (cert.courseId !== course.id) {
        showToast('That Certificate ID belongs to a different course.', 'error');
        return;
      }
      setIssuedCerts((prev) => {
        const exists = prev.some((item) => item.id === cert.id);
        return exists ? prev.map((item) => (item.id === cert.id ? cert : item)) : [cert, ...prev];
      });
      setRowDrafts((prev) => ({
        ...prev,
        [cert.id]: {
          courseTitle: cert.courseTitle,
          courseCategory: cert.courseCategory,
          certificateCode: cert.certificateCode,
        },
      }));
      setLookupId('');
      showToast(`Loaded certificate ${cert.certificateCode}.`, 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to look up certificate.', 'error');
    } finally {
      setLookingUp(false);
    }
  };

  const handleSaveIssuedCert = async (cert: Certificate) => {
    const draft = rowDrafts[cert.id];
    if (!draft) return;
    const cleanTitle = draft.courseTitle.trim();
    const cleanCategory = draft.courseCategory.trim();
    const cleanCode = draft.certificateCode.trim();

    if (!cleanTitle || !cleanCategory) {
      showToast('Course name and category are required.', 'error');
      return;
    }
    if (!isValidCertificateIdFormat(cleanCode)) {
      showToast('Certificate ID must be 6–64 chars (letters, numbers, "-" or "_").', 'error');
      return;
    }

    setSavingCertId(cert.id);
    try {
      const res = await creatorUpdateIssuedCertificate({
        creatorUid,
        courseId: course.id,
        existingCertificateId: cert.id,
        courseTitle: cleanTitle,
        courseCategory: cleanCategory,
        newCertificateCode: cleanCode,
      });

      setIssuedCerts((prev) =>
        prev.map((item) => (item.id === cert.id ? res.certificate : item))
      );
      setRowDrafts((prev) => {
        const next = { ...prev };
        if (res.rekeyed) {
          delete next[cert.id];
        }
        next[res.certificate.id] = {
          courseTitle: res.certificate.courseTitle,
          courseCategory: res.certificate.courseCategory,
          certificateCode: res.certificate.certificateCode,
        };
        return next;
      });

      if (res.releaseSync.synced) {
        showToast(
          `Saved ${res.certificate.certificateCode} and synced to Supabase.`,
          'success'
        );
      } else {
        showToast(
          res.releaseSync.error
            ? `Saved in Firestore (${res.certificate.certificateCode}). Supabase sync note: ${res.releaseSync.error}`
            : `Updated certificate ${res.certificate.certificateCode}.`,
          'success'
        );
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to update certificate.', 'error');
    } finally {
      setSavingCertId(null);
    }
  };

  const handleManualSyncRelease = async (cert: Certificate) => {
    setSyncingCertId(cert.id);
    try {
      const [supaRes, imgRes] = await Promise.allSettled([
        syncCertificateToSupabase(cert),
        uploadCertificateImageToSkillswpa(cert, { force: true }),
      ]);
      const supaOk = supaRes.status === 'fulfilled' && supaRes.value.synced;
      const imgOk = imgRes.status === 'fulfilled' && Boolean(imgRes.value?.url);
      if (supaOk && imgOk) {
        showToast(`Synced ${cert.certificateCode} to the server.`, 'success');
      } else if (supaOk) {
        showToast(`Synced ${cert.certificateCode} to the server.`, 'success');
      } else if (imgOk) {
        showToast(`Archived certificate image for ${cert.certificateCode} on the server.`, 'success');
      } else {
        const supaNote =
          supaRes.status === 'fulfilled'
            ? supaRes.value.error || supaRes.value.reason
            : supaRes.reason instanceof Error
            ? supaRes.reason.message
            : '';
        showToast(supaNote || 'Certificate sync skipped.', 'info');
      }
    } finally {
      setSyncingCertId(null);
    }
  };

  const handleDownload = async (cert: Certificate) => {
    setDownloadingId(cert.id);
    try {
      await downloadCertificatePdf(cert);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to generate certificate PDF.', 'error');
    } finally {
      setDownloadingId(null);
    }
  };

  const certificatesEnabled = setting ? setting.certificateEnabled !== false : true;
  const previewPrefix = normalizeCertificatePrefix(defaultPrefix);

  const modalContent = (
    <div
      className="ss-modal-overlay"
      role="dialog"
      aria-modal="true"
      aria-labelledby="owner-cert-modal-title"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="lg-modal ss-modal-frame max-w-4xl rounded-[24px]"
      >
        {/* Sticky Editorial Header */}
        <div className="flex shrink-0 items-start justify-between gap-3 border-b border-[var(--lg-border)] bg-[var(--lg-surface)] px-5 py-4 sm:px-6">
          <div className="min-w-0">
            <p className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--brand-mint-ink)]">
              <Award className="h-3.5 w-3.5 shrink-0" />
              Course Certificate Settings
            </p>
            <h2
              id="owner-cert-modal-title"
              className="mt-1 truncate font-serif-display text-xl font-bold text-[var(--text-espresso)] sm:text-2xl"
            >
              {course.title}
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-[var(--text-umber)]">
              Edit course name, category, and certificate ID or prefix. Learner names, completion dates, templates, and enablement stay locked.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close certificate settings"
            className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-[var(--lg-border)] bg-[var(--lg-surface)] text-[var(--text-umber)] transition-colors hover:bg-[var(--lg-surface-hover)] hover:text-[var(--text-espresso)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-5 sm:px-6">
          {/* Read-only Admin Enablement Summary */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--lg-border)] pb-4 text-xs">
            <div className="flex flex-wrap items-center gap-2 text-[var(--text-umber)]">
              <Lock className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" />
              <span>Certificate status:</span>
              {certificatesEnabled ? (
                <span className="inline-flex items-center gap-1 font-semibold text-[var(--brand-mint-ink)]">
                  <ShieldCheck className="h-3.5 w-3.5" /> Enabled by admin
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 font-semibold text-[var(--lg-danger-text)]">
                  <ShieldAlert className="h-3.5 w-3.5" /> Disabled by admin
                </span>
              )}
            </div>
            <span className="text-[11px] text-[var(--text-muted)]">
              Updates sync metadata and certificate images automatically.
            </span>
          </div>

          {loading ? (
            <div className="py-14 text-center text-sm text-[var(--text-umber)]">
              Loading course certificate configuration...
            </div>
          ) : (
            <div className="divide-y divide-[var(--lg-border)]">
              {/* Section 1: Future Certificate Defaults */}
              <form onSubmit={handleSaveDefaults} className="py-6">
                <div className="flex flex-col gap-1 sm:flex-row sm:items-baseline sm:justify-between sm:gap-3">
                  <div>
                    <h3 className="font-serif-display text-lg font-semibold text-[var(--text-espresso)]">
                      New certificate defaults
                    </h3>
                    <p className="mt-0.5 text-xs text-[var(--text-umber)]">
                      Applied to newly earned certificates for this course.
                    </p>
                  </div>
                  <span className="font-mono-tabular text-xs text-[var(--text-muted)]">
                    Sample ID: {previewPrefix}-9X7K2M4P1Q
                  </span>
                </div>

                <div className="mt-4 grid gap-3.5 sm:grid-cols-3">
                  <div>
                    <label className="block text-xs font-medium text-[var(--text-umber)]">
                      Certificate course name
                    </label>
                    <input
                      type="text"
                      required
                      maxLength={140}
                      value={defaultTitle}
                      onChange={(e) => setDefaultTitle(e.target.value)}
                      className={INPUT_CLASS}
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[var(--text-umber)]">
                      Certificate category
                    </label>
                    <input
                      type="text"
                      required
                      maxLength={80}
                      list="owner-cert-category-options"
                      value={defaultCategory}
                      onChange={(e) => setDefaultCategory(e.target.value)}
                      className={INPUT_CLASS}
                    />
                    <datalist id="owner-cert-category-options">
                      {categories.map((cat) => (
                        <option key={cat.id} value={cat.name} />
                      ))}
                    </datalist>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[var(--text-umber)]">
                      ID prefix (2–16 chars)
                    </label>
                    <input
                      type="text"
                      maxLength={16}
                      value={defaultPrefix}
                      onChange={(e) => setDefaultPrefix(e.target.value.replace(/[^a-zA-Z0-9_-]/g, ''))}
                      placeholder="KB"
                      className={`${INPUT_CLASS} font-mono-tabular uppercase`}
                    />
                  </div>
                </div>

                <div className="mt-4 flex justify-end">
                  <button
                    type="submit"
                    disabled={savingDefaults}
                    className="inline-flex min-h-[40px] w-full items-center justify-center gap-1.5 rounded-full bg-[var(--lg-cta-bg)] px-5 py-2 text-xs font-semibold text-[var(--lg-cta-text)] transition-colors hover:bg-[var(--lg-cta-hover)] disabled:opacity-50 sm:w-auto"
                  >
                    <Check className="h-3.5 w-3.5" />
                    {savingDefaults ? 'Saving...' : 'Save defaults'}
                  </button>
                </div>
              </form>

              {/* Section 2: Issued Certificates */}
              <div className="py-6">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
                  <div>
                    <h3 className="font-serif-display text-lg font-semibold text-[var(--text-espresso)]">
                      Issued certificates ({issuedCerts.length})
                    </h3>
                    <p className="mt-0.5 text-xs text-[var(--text-umber)]">
                      Update name, category, or certificate ID on individual learner credentials.
                    </p>
                  </div>
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                    <div className="flex w-full items-center gap-2 sm:w-auto">
                      <input
                        type="text"
                        value={lookupId}
                        onChange={(e) => setLookupId(e.target.value)}
                        placeholder="Lookup by Certificate ID..."
                        className="font-mono-tabular min-h-[38px] w-full min-w-0 flex-1 rounded-full border border-[var(--lg-input-border)] bg-[var(--lg-input-bg)] px-3.5 py-1.5 text-xs text-[var(--text-espresso)] outline-none transition-colors placeholder:text-[var(--text-muted)] focus:border-[var(--brand-pine)] sm:w-52"
                      />
                      <button
                        type="button"
                        disabled={lookingUp || !lookupId.trim()}
                        onClick={() => void handleLookupById()}
                        className={`${SECONDARY_BTN_CLASS} shrink-0`}
                      >
                        <Search className="h-3.5 w-3.5" />
                        Find
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={() => void loadData()}
                      className={`${SECONDARY_BTN_CLASS} w-full sm:w-auto`}
                    >
                      <RefreshCw className="h-3.5 w-3.5" />
                      Refresh
                    </button>
                  </div>
                </div>

                {issuedCerts.length === 0 ? (
                  <div className="mt-5 border-t border-dashed border-[var(--lg-border)] py-8 text-center text-xs leading-relaxed text-[var(--text-umber)]">
                    No issued certificates found for this course yet. Once a learner completes all lessons, their certificate will appear here automatically. You can also load an older certificate by ID above.
                  </div>
                ) : (
                  <div className="mt-4 divide-y divide-[var(--lg-border)] border-t border-[var(--lg-border)]">
                    {issuedCerts.map((cert) => {
                      const draft = rowDrafts[cert.id] || {
                        courseTitle: cert.courseTitle,
                        courseCategory: cert.courseCategory,
                        certificateCode: cert.certificateCode,
                      };
                      const isDirty =
                        draft.courseTitle.trim() !== cert.courseTitle ||
                        draft.courseCategory.trim() !== cert.courseCategory ||
                        draft.certificateCode.trim() !== cert.certificateCode;
                      const busy = savingCertId === cert.id;

                      return (
                        <div key={cert.id} className="py-5">
                          {/* Locked summary row */}
                          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                            <div className="min-w-0 text-xs">
                              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                                <span className="font-semibold text-[var(--text-espresso)]">
                                  {cert.studentName}
                                </span>
                                <span className="text-[var(--text-muted)]">·</span>
                                <span className="font-mono-tabular text-[var(--text-umber)]">
                                  {formatCertificateDate(cert.completionDate)}
                                </span>
                                <span className="text-[var(--text-muted)]">·</span>
                                <span className="text-[var(--text-muted)]">{cert.templateName}</span>
                                {cert.revoked && (
                                  <>
                                    <span className="text-[var(--text-muted)]">·</span>
                                    <span className="font-semibold text-[var(--lg-danger-text)]">
                                      Revoked by admin
                                    </span>
                                  </>
                                )}
                              </div>
                            </div>

                            <div className="flex flex-wrap items-center gap-2">
                              <button
                                type="button"
                                onClick={() => setPreviewCert(cert)}
                                className={SECONDARY_BTN_CLASS}
                              >
                                <Eye className="h-3.5 w-3.5" /> Preview
                              </button>
                              <button
                                type="button"
                                disabled={downloadingId === cert.id}
                                onClick={() => void handleDownload(cert)}
                                className={SECONDARY_BTN_CLASS}
                              >
                                <Download className="h-3.5 w-3.5" />
                                {downloadingId === cert.id ? 'PDF...' : 'PDF'}
                              </button>
                              <button
                                type="button"
                                disabled={syncingCertId === cert.id}
                                onClick={() => void handleManualSyncRelease(cert)}
                                title="Sync this certificate to Supabase"
                                className={SECONDARY_BTN_CLASS}
                              >
                                <Database className="h-3.5 w-3.5" />
                                {syncingCertId === cert.id ? 'Syncing...' : 'Sync'}
                              </button>
                            </div>
                          </div>

                          {/* Editable 3 fields ONLY */}
                          <div className="mt-4 grid gap-3 sm:grid-cols-3">
                            <div>
                              <label className="block text-xs font-medium text-[var(--text-umber)]">
                                Course name
                              </label>
                              <input
                                type="text"
                                maxLength={140}
                                value={draft.courseTitle}
                                onChange={(e) =>
                                  setRowDrafts((prev) => ({
                                    ...prev,
                                    [cert.id]: { ...draft, courseTitle: e.target.value },
                                  }))
                                }
                                className={INPUT_CLASS}
                              />
                            </div>
                            <div>
                              <label className="block text-xs font-medium text-[var(--text-umber)]">
                                Category
                              </label>
                              <input
                                type="text"
                                maxLength={80}
                                list="owner-cert-category-options"
                                value={draft.courseCategory}
                                onChange={(e) =>
                                  setRowDrafts((prev) => ({
                                    ...prev,
                                    [cert.id]: { ...draft, courseCategory: e.target.value },
                                  }))
                                }
                                className={INPUT_CLASS}
                              />
                            </div>
                            <div>
                              <label className="block text-xs font-medium text-[var(--text-umber)]">
                                Certificate ID
                              </label>
                              <input
                                type="text"
                                maxLength={64}
                                value={draft.certificateCode}
                                onChange={(e) =>
                                  setRowDrafts((prev) => ({
                                    ...prev,
                                    [cert.id]: {
                                      ...draft,
                                      certificateCode: e.target.value.replace(/[^a-zA-Z0-9_-]/g, ''),
                                    },
                                  }))
                                }
                                className={`${INPUT_CLASS} font-mono-tabular`}
                              />
                            </div>
                          </div>

                          <div className="mt-3.5 flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
                            <span className="truncate font-mono-tabular text-[11px] text-[var(--text-muted)]">
                              Verify path: /verify/{draft.certificateCode || cert.certificateCode}
                            </span>
                            <button
                              type="button"
                              disabled={!isDirty || busy}
                              onClick={() => void handleSaveIssuedCert(cert)}
                              className="inline-flex min-h-[38px] w-full items-center justify-center gap-1.5 rounded-full bg-[var(--lg-cta-bg)] px-4 py-1.5 text-xs font-semibold text-[var(--lg-cta-text)] transition-colors hover:bg-[var(--lg-cta-hover)] disabled:opacity-45 sm:w-auto"
                            >
                              <Check className="h-3.5 w-3.5" />
                              {busy ? 'Saving...' : 'Save certificate edits'}
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Sticky Footer */}
        <div className="flex shrink-0 items-center justify-end border-t border-[var(--lg-border)] bg-[var(--lg-surface)] px-5 py-3.5 sm:px-6">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex min-h-[40px] w-full items-center justify-center rounded-full border border-[var(--lg-border)] bg-[var(--lg-surface)] px-5 py-2 text-xs font-medium text-[var(--text-espresso)] transition-colors hover:bg-[var(--lg-surface-hover)] sm:w-auto"
          >
            Done
          </button>
        </div>
      </div>

      {previewCert && (
        <CertificatePreviewModal
          certificate={previewCert}
          onClose={() => setPreviewCert(null)}
        />
      )}
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modalContent, document.body) : modalContent;
}
