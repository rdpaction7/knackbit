import React, { useEffect, useState } from 'react';
import { Award, Download, ExternalLink, Eye, ShieldCheck } from 'lucide-react';
import { useAuth } from '@/src/contexts/AuthContext';
import { useToast } from '@/src/components/ui/Toast';
import { CertificatePreviewModal } from '@/src/components/certificates/CertificatePreviewCard';
import { formatCertificateDate } from '@/src/lib/certificates';
import { downloadCertificatePdf } from '@/src/lib/certificatePdf';
import { listUserCertificates, listUserCourseProgress } from '@/src/services/firestoreService';
import type { AppPage } from '@/src/components/layout/TopNav';
import type { Certificate, CourseProgress } from '@/src/types';

interface CertificatesPageProps {
  onNavigate: (page: AppPage) => void;
  onOpenAuth: () => void;
}

export function CertificatesPage({ onNavigate, onOpenAuth }: CertificatesPageProps) {
  const { user, isDemo } = useAuth();
  const { showToast } = useToast();

  const [certificates, setCertificates] = useState<Certificate[]>([]);
  const [courseProgressList, setCourseProgressList] = useState<CourseProgress[]>([]);
  const [loading, setLoading] = useState(false);
  const [previewCert, setPreviewCert] = useState<Certificate | null>(null);
  const [downloadingCertId, setDownloadingCertId] = useState<string | null>(null);

  useEffect(() => {
    if (!user || isDemo) {
      setCertificates([]);
      setCourseProgressList([]);
      return;
    }
    let cancelled = false;
    setLoading(true);
    Promise.all([
      listUserCertificates(user.uid).catch(() => []),
      listUserCourseProgress(user.uid).catch(() => []),
    ])
      .then(([certs, progressRows]) => {
        if (cancelled) return;
        setCertificates(certs);
        setCourseProgressList(progressRows);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [user?.uid, isDemo]);

  const openVerifyRoute = (certCode?: string) => {
    const targetPath = certCode ? `/verify/${encodeURIComponent(certCode)}` : '/verify';
    try {
      window.history.pushState(null, '', targetPath);
      window.dispatchEvent(new PopStateEvent('popstate'));
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch {
      onNavigate('verify');
    }
  };

  const handleDownloadCertificate = async (cert: Certificate) => {
    setDownloadingCertId(cert.id);
    try {
      await downloadCertificatePdf(cert);
      showToast('Certificate PDF downloaded.', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to generate certificate PDF.', 'error');
    } finally {
      setDownloadingCertId(null);
    }
  };

  if (!user || isDemo) {
    return (
      <div className="mx-auto w-full max-w-3xl min-w-0 px-4 py-14 pb-24 sm:px-6 sm:py-20 md:pb-16">
        <div className="border-b border-[var(--lg-border)] pb-12 text-center">
          <div className="mx-auto mb-5 flex h-12 w-12 items-center justify-center rounded-2xl border border-[var(--lg-border)] bg-[var(--lg-surface-subtle)] text-[var(--brand-pine)]">
            <Award className="h-5 w-5" />
          </div>
          <h1 className="text-3xl font-semibold tracking-[-0.03em] text-[var(--text-espresso)] sm:text-4xl">
            My Certificates
          </h1>
          <p className="mx-auto mt-3 max-w-md text-sm leading-relaxed text-[var(--text-umber)]">
            Sign in to view, download, and verify certificates earned from SkillSwap courses.
          </p>
          <div className="mt-7 flex flex-wrap items-center justify-center gap-2.5">
            <button
              type="button"
              onClick={onOpenAuth}
              className="rounded-full bg-[var(--lg-cta-bg)] px-7 py-2.5 text-sm font-medium text-[var(--lg-cta-text)] transition-opacity hover:opacity-90"
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => openVerifyRoute()}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-full border border-[var(--lg-border)] px-5 py-2 text-xs font-medium text-[var(--text-espresso)] transition-colors hover:bg-[var(--lg-surface-hover)]"
            >
              <ShieldCheck className="h-3.5 w-3.5 text-[var(--brand-pine)]" />
              Verify ID
            </button>
          </div>
        </div>
      </div>
    );
  }

  const completedWithoutCert = courseProgressList.filter((p) => p.completed && !p.certificateId).length;

  return (
    <div className="mx-auto w-full max-w-4xl min-w-0 px-4 py-10 pb-28 sm:px-6 sm:py-14 md:pb-16">
      <div className="flex flex-col justify-between gap-4 border-b border-[var(--lg-border)] pb-6 sm:flex-row sm:items-end">
        <div>
          <h1 className="flex items-center gap-2.5 text-3xl font-semibold tracking-[-0.03em] text-[var(--text-espresso)] sm:text-4xl">
            <span>My Certificates</span>
            <span className="font-mono-tabular text-base font-normal text-[var(--text-muted)]">
              ({certificates.length})
            </span>
          </h1>
          <p className="mt-1.5 text-sm text-[var(--text-umber)]">
            Issued automatically upon 100% completion of certificate-enabled courses.
          </p>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => openVerifyRoute()}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-full border border-[var(--lg-border)] bg-[var(--lg-surface)] px-4 py-1.5 text-xs font-medium text-[var(--text-espresso)] transition-colors hover:bg-[var(--lg-surface-hover)]"
          >
            <ShieldCheck className="h-3.5 w-3.5 text-[#4E5D42]" />
            Verify ID
          </button>
          <button
            type="button"
            onClick={() => onNavigate('courses')}
            className="inline-flex min-h-[38px] items-center rounded-full bg-[var(--lg-cta-bg)] px-4 py-1.5 text-xs font-medium text-[var(--lg-cta-text)] transition-opacity hover:opacity-90"
          >
            Browse Courses
          </button>
        </div>
      </div>

      {loading ? (
        <p className="py-14 text-center text-sm text-[var(--text-muted)]">Loading your certificates...</p>
      ) : certificates.length === 0 ? (
        <div className="mt-8 rounded-2xl border border-[var(--lg-border)] bg-[var(--lg-surface-subtle)]/70 px-6 py-14 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl border border-[var(--lg-border)] bg-[var(--lg-surface)] text-[#8C6239]">
            <Award className="h-5 w-5" />
          </div>
          <p className="mt-4 text-base font-semibold text-[var(--text-espresso)]">
            No certificates earned yet
          </p>
          <p className="mx-auto mt-1 max-w-md text-xs leading-relaxed text-[var(--text-umber)]">
            Complete all lessons in any certificate-enabled course to earn a verified credential.
          </p>
          {completedWithoutCert > 0 && (
            <p className="mt-3 text-xs font-medium text-[#8C6239]">
              You have completed {completedWithoutCert} course(s) where certificates are currently disabled.
            </p>
          )}
        </div>
      ) : (
        <div className="divide-y divide-[var(--lg-border)]">
          {certificates.map((cert) => (
            <article
              key={cert.id}
              className="flex flex-col justify-between gap-4 py-6 sm:flex-row sm:items-center"
            >
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="font-medium text-[#8C6239]">
                    {cert.courseCategory || 'Course Certificate'}
                  </span>
                  <span className="text-[var(--text-muted)]" aria-hidden="true">·</span>
                  {cert.revoked ? (
                    <span className="font-medium text-[#A1452C]">Revoked</span>
                  ) : (
                    <span className="font-medium text-[#4E5D42]">Verified</span>
                  )}
                </div>
                <h2 className="mt-1 text-lg font-semibold tracking-[-0.02em] text-[var(--text-espresso)]">
                  {cert.courseTitle}
                </h2>
                <p className="mt-1 font-mono-tabular text-xs text-[var(--text-muted)]">
                  {formatCertificateDate(cert.completionDate)} · Instructor: {cert.creatorName} · {cert.certificateCode}
                </p>
              </div>

              <div className="flex shrink-0 flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setPreviewCert(cert)}
                  className="inline-flex min-h-[36px] items-center gap-1.5 rounded-full border border-[var(--lg-border)] bg-[var(--lg-surface)] px-3.5 py-1.5 text-xs font-medium text-[var(--text-espresso)] transition-colors hover:bg-[var(--lg-surface-hover)]"
                >
                  <Eye className="h-3.5 w-3.5 text-[#8C6239]" />
                  Preview
                </button>
                <button
                  type="button"
                  disabled={downloadingCertId === cert.id}
                  onClick={() => void handleDownloadCertificate(cert)}
                  className="inline-flex min-h-[36px] items-center gap-1.5 rounded-full bg-[var(--lg-cta-bg)] px-3.5 py-1.5 text-xs font-medium text-[var(--lg-cta-text)] transition-opacity hover:opacity-90 disabled:opacity-50"
                >
                  <Download className="h-3.5 w-3.5" />
                  {downloadingCertId === cert.id ? 'Generating...' : 'PDF'}
                </button>
                <button
                  type="button"
                  onClick={() => openVerifyRoute(cert.certificateCode)}
                  className="inline-flex min-h-[36px] items-center gap-1 rounded-full border border-[var(--lg-border)] px-3.5 py-1.5 text-xs font-medium text-[var(--text-umber)] transition-colors hover:bg-[var(--lg-surface-hover)] hover:text-[var(--text-espresso)]"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  Verify
                </button>
              </div>
            </article>
          ))}
        </div>
      )}

      <CertificatePreviewModal
        certificate={previewCert}
        onClose={() => setPreviewCert(null)}
        onOpenVerifyPage={(code) => {
          setPreviewCert(null);
          openVerifyRoute(code);
        }}
      />
    </div>
  );
}
