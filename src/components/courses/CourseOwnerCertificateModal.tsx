import React, { useEffect, useState } from 'react';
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

export function CourseOwnerCertificateModal({
  course,
  creatorUid,
  categories,
  onClose,
}: CourseOwnerCertificateModalProps) {
  const { showToast } = useToast();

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
      const releaseTag = imgRes.status === 'fulfilled' ? imgRes.value?.releaseTag : '';

      if (supaOk && imgOk) {
        showToast(
          `Synced ${cert.certificateCode} to Supabase & Skillswpa Releases${releaseTag ? ` (${releaseTag})` : ''}.`,
          'success'
        );
      } else if (supaOk) {
        showToast(`Synced ${cert.certificateCode} to Supabase.`, 'success');
      } else if (imgOk) {
        showToast(
          `Archived certificate image for ${cert.certificateCode} to Skillswpa Releases${
            releaseTag ? ` (${releaseTag})` : ''
          }.`,
          'success'
        );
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

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#231B15]/60 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="owner-cert-modal-title"
    >
      <div className="max-h-[92vh] w-full max-w-4xl overflow-y-auto rounded-2xl border border-[#E2D8C8] bg-[#FFFDF9] p-6 shadow-2xl">
        {/* Header */}
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#E2D8C8] pb-4">
          <div>
            <p className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-[#8C6239]">
              <Award className="h-3.5 w-3.5" /> Course Owner Certificate Controls
            </p>
            <h2 id="owner-cert-modal-title" className="mt-1 font-serif-display text-2xl font-bold text-[#231B15]">
              {course.title}
            </h2>
            <p className="mt-1 text-xs text-[#5E5044]">
              Edit <strong>Course Name</strong>, <strong>Category</strong>, and <strong>Certificate ID / Prefix</strong> for this course only. Student names, completion dates, templates, and enablement stay locked.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close certificate settings"
            className="rounded-lg border border-[#E2D8C8] p-2 text-[#5E5044] hover:bg-[#F3EDE2] hover:text-[#231B15]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Read-only Admin Enablement Banner */}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E2D8C8] bg-[#FAF7F2] px-4 py-2.5 text-xs">
          <div className="flex items-center gap-2 text-[#5E5044]">
            <Lock className="h-3.5 w-3.5 text-[#847566]" />
            <span>
              Course Certificate Status:{' '}
              {certificatesEnabled ? (
                <span className="inline-flex items-center gap-1 font-semibold text-[#324028]">
                  <ShieldCheck className="h-3.5 w-3.5" /> Enabled by SkillSwap Admin
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 font-semibold text-[#A1452C]">
                  <ShieldAlert className="h-3.5 w-3.5" /> Disabled by SkillSwap Admin
                </span>
              )}
            </span>
          </div>
          <span className="text-[11px] text-[#847566]">
            Issued &amp; updated certificates archive metadata to Supabase and PNG images to Skillswpa Releases.
          </span>
        </div>

        {loading ? (
          <div className="py-12 text-center text-sm text-[#5E5044]">
            Loading course certificate configuration...
          </div>
        ) : (
          <div className="mt-5 space-y-6">
            {/* Section 1: Future Certificate Defaults */}
            <form
              onSubmit={handleSaveDefaults}
              className="rounded-xl border border-[#E2D8C8] bg-[#FAF7F2]/70 p-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="font-serif-display text-lg font-semibold text-[#231B15]">
                    New Certificate Defaults
                  </h3>
                  <p className="text-xs text-[#5E5044]">
                    Controls the Course Name, Category, and ID Prefix stamped on newly earned certificates for this course.
                  </p>
                </div>
                <span className="font-mono-tabular rounded-full border border-[#E2D8C8] bg-[#FFFDF9] px-2.5 py-1 text-[11px] text-[#8C6239]">
                  Sample ID: {previewPrefix}-9X7K2M4P1Q
                </span>
              </div>

              <div className="mt-4 grid gap-3 sm:grid-cols-3">
                <div>
                  <label className="block text-[11px] font-semibold uppercase tracking-wider text-[#5E5044]">
                    Certificate Course Name
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={140}
                    value={defaultTitle}
                    onChange={(e) => setDefaultTitle(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-[#E2D8C8] bg-[#FFFDF9] px-3 py-2 text-xs text-[#231B15] outline-none focus:border-[#8C6239]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold uppercase tracking-wider text-[#5E5044]">
                    Certificate Category
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={80}
                    list="owner-cert-category-options"
                    value={defaultCategory}
                    onChange={(e) => setDefaultCategory(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-[#E2D8C8] bg-[#FFFDF9] px-3 py-2 text-xs text-[#231B15] outline-none focus:border-[#8C6239]"
                  />
                  <datalist id="owner-cert-category-options">
                    {categories.map((cat) => (
                      <option key={cat.id} value={cat.name} />
                    ))}
                  </datalist>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold uppercase tracking-wider text-[#5E5044]">
                    Certificate ID Prefix (2–16 chars)
                  </label>
                  <input
                    type="text"
                    maxLength={16}
                    value={defaultPrefix}
                    onChange={(e) => setDefaultPrefix(e.target.value.replace(/[^a-zA-Z0-9_-]/g, ''))}
                    placeholder="KB"
                    className="font-mono-tabular mt-1 w-full rounded-lg border border-[#E2D8C8] bg-[#FFFDF9] px-3 py-2 text-xs uppercase text-[#231B15] outline-none focus:border-[#8C6239]"
                  />
                </div>
              </div>

              <div className="mt-3 flex justify-end">
                <button
                  type="submit"
                  disabled={savingDefaults}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#231B15] px-4 py-2 text-xs font-semibold text-[#FFFDF9] hover:bg-[#3A2E25] disabled:opacity-50"
                >
                  <Check className="h-3.5 w-3.5" />
                  {savingDefaults ? 'Saving...' : 'Save Course Certificate Defaults'}
                </button>
              </div>
            </form>

            {/* Section 2: Issued Certificates */}
            <div>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="font-serif-display text-lg font-semibold text-[#231B15]">
                    Issued Certificates ({issuedCerts.length})
                  </h3>
                  <p className="text-xs text-[#5E5044]">
                    Update Course Name, Category, or Certificate ID on individual learner credentials. Changes sync automatically to GitHub Releases.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <div className="flex items-center gap-1">
                    <input
                      type="text"
                      value={lookupId}
                      onChange={(e) => setLookupId(e.target.value)}
                      placeholder="Lookup by Certificate ID..."
                      className="font-mono-tabular w-48 rounded-lg border border-[#E2D8C8] bg-[#FFFDF9] px-2.5 py-1.5 text-xs text-[#231B15] outline-none focus:border-[#8C6239]"
                    />
                    <button
                      type="button"
                      disabled={lookingUp || !lookupId.trim()}
                      onClick={() => void handleLookupById()}
                      className="inline-flex items-center gap-1 rounded-lg border border-[#E2D8C8] bg-[#FAF7F2] px-2.5 py-1.5 text-xs font-medium text-[#231B15] hover:bg-[#F3EDE2] disabled:opacity-50"
                    >
                      <Search className="h-3.5 w-3.5" />
                      Find
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() => void loadData()}
                    className="inline-flex items-center gap-1 rounded-lg border border-[#E2D8C8] bg-[#FFFDF9] px-2.5 py-1.5 text-xs font-medium text-[#5E5044] hover:text-[#231B15]"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    Refresh
                  </button>
                </div>
              </div>

              {issuedCerts.length === 0 ? (
                <div className="mt-3 rounded-xl border border-dashed border-[#E2D8C8] bg-[#FAF7F2]/60 p-6 text-center text-xs text-[#5E5044]">
                  No issued certificates found for this course yet. Once a learner completes all lessons, their certificate will appear here automatically. You can also load an older certificate by entering its Certificate ID above.
                </div>
              ) : (
                <div className="mt-3 space-y-3">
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
                      <div
                        key={cert.id}
                        className="rounded-xl border border-[#E2D8C8] bg-[#FFFDF9] p-4 shadow-xs"
                      >
                        {/* Locked summary row */}
                        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E2D8C8]/70 pb-2.5 text-xs">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-semibold text-[#231B15]">
                              Learner: {cert.studentName}
                            </span>
                            <span className="text-[#847566]">·</span>
                            <span className="text-[#5E5044]">
                              Completed {formatCertificateDate(cert.completionDate)}
                            </span>
                            <span className="text-[#847566]">·</span>
                            <span className="text-[#847566]">Template: {cert.templateName}</span>
                            {cert.revoked && (
                              <span className="rounded-full bg-[#FDF3EF] px-2 py-0.5 text-[10px] font-semibold text-[#A1452C]">
                                Revoked by Admin
                              </span>
                            )}
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => setPreviewCert(cert)}
                              className="inline-flex items-center gap-1 rounded-lg border border-[#E2D8C8] bg-[#FAF7F2] px-2.5 py-1 text-[11px] font-medium text-[#231B15] hover:bg-[#F3EDE2]"
                            >
                              <Eye className="h-3 w-3" /> Preview
                            </button>
                            <button
                              type="button"
                              disabled={downloadingId === cert.id}
                              onClick={() => void handleDownload(cert)}
                              className="inline-flex items-center gap-1 rounded-lg border border-[#E2D8C8] bg-[#FAF7F2] px-2.5 py-1 text-[11px] font-medium text-[#231B15] hover:bg-[#F3EDE2] disabled:opacity-50"
                            >
                              <Download className="h-3 w-3" />
                              {downloadingId === cert.id ? 'PDF...' : 'PDF'}
                            </button>
                            <button
                              type="button"
                              disabled={syncingCertId === cert.id}
                              onClick={() => void handleManualSyncRelease(cert)}
                              title="Sync this certificate to Supabase via Edge Function"
                              className="inline-flex items-center gap-1 rounded-lg border border-[#E2D8C8] bg-[#FFFDF9] px-2.5 py-1 text-[11px] font-medium text-[#5E5044] hover:text-[#231B15] disabled:opacity-50"
                            >
                              <Database className="h-3 w-3" />
                              {syncingCertId === cert.id ? 'Syncing...' : 'Sync Supabase'}
                            </button>
                          </div>
                        </div>

                        {/* Editable 3 fields ONLY */}
                        <div className="mt-3 grid gap-3 sm:grid-cols-3">
                          <div>
                            <label className="block text-[10px] font-semibold uppercase tracking-wider text-[#5E5044]">
                              Course Name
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
                              className="mt-1 w-full rounded-lg border border-[#E2D8C8] bg-[#FAF7F2] px-2.5 py-1.5 text-xs text-[#231B15] outline-none focus:border-[#8C6239]"
                            />
                          </div>
                          <div>
                            <label className="block text-[10px] font-semibold uppercase tracking-wider text-[#5E5044]">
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
                              className="mt-1 w-full rounded-lg border border-[#E2D8C8] bg-[#FAF7F2] px-2.5 py-1.5 text-xs text-[#231B15] outline-none focus:border-[#8C6239]"
                            />
                          </div>
                          <div>
                            <label className="block text-[10px] font-semibold uppercase tracking-wider text-[#5E5044]">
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
                              className="font-mono-tabular mt-1 w-full rounded-lg border border-[#E2D8C8] bg-[#FAF7F2] px-2.5 py-1.5 text-xs text-[#231B15] outline-none focus:border-[#8C6239]"
                            />
                          </div>
                        </div>

                        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                          <span className="text-[11px] text-[#847566]">
                            Verification link: /verify/{draft.certificateCode || cert.certificateCode}
                          </span>
                          <button
                            type="button"
                            disabled={!isDirty || busy}
                            onClick={() => void handleSaveIssuedCert(cert)}
                            className="inline-flex items-center gap-1.5 rounded-lg bg-[#8C6239] px-3.5 py-1.5 text-xs font-semibold text-[#FFFDF9] hover:bg-[#734E2B] disabled:opacity-45"
                          >
                            <Check className="h-3.5 w-3.5" />
                            {busy ? 'Saving...' : 'Save Certificate Edits'}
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

      {previewCert && (
        <CertificatePreviewModal
          certificate={previewCert}
          onClose={() => setPreviewCert(null)}
        />
      )}
    </div>
  );
}
