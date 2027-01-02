import React, { useEffect, useState } from 'react';
import { Award, Check, Copy, Download, Search, ShieldAlert, ShieldCheck, XCircle } from 'lucide-react';
import { CertificatePreviewCard } from '@/src/components/certificates/CertificatePreviewCard';
import { useToast } from '@/src/components/ui/Toast';
import {
  buildCertificateVerifyUrl,
  formatCertificateDate,
  isValidCertificateIdFormat,
  normalizeCertificateCodeInput,
} from '@/src/lib/certificates';
import { downloadCertificatePdf, downloadCertificatePng } from '@/src/lib/certificatePdf';
import { getVerifyCodeFromPath } from '@/src/lib/appRoutes';
import { getCertificateById } from '@/src/services/firestoreService';
import type { Certificate } from '@/src/types';
import type { AppPage } from '@/src/components/layout/TopNav';

interface CertificateVerifyPageProps {
  onNavigate: (page: AppPage) => void;
}

export function CertificateVerifyPage({ onNavigate }: CertificateVerifyPageProps) {
  const { showToast } = useToast();
  const [inputCode, setInputCode] = useState(() =>
    typeof window !== 'undefined'
      ? getVerifyCodeFromPath(window.location.pathname, window.location.search)
      : ''
  );
  const [searchedCode, setSearchedCode] = useState('');
  const [certificate, setCertificate] = useState<Certificate | null>(null);
  const [loading, setLoading] = useState(false);
  const [notFound, setNotFound] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [downloading, setDownloading] = useState<'pdf' | 'png' | null>(null);
  const [copiedUrl, setCopiedUrl] = useState(false);

  const runLookup = async (rawCode: string, syncHistory = true) => {
    const clean = normalizeCertificateCodeInput(rawCode);
    setInputCode(clean);
    setSearchedCode(clean);
    setErrorMsg('');
    setNotFound(false);

    if (!clean) {
      setCertificate(null);
      return;
    }

    if (!isValidCertificateIdFormat(clean)) {
      setCertificate(null);
      setNotFound(true);
      setErrorMsg('Certificate IDs must be 6–64 alphanumeric characters (e.g. KB-7K4M9P2Q8X).');
      return;
    }

    if (syncHistory && typeof window !== 'undefined') {
      const targetUrl = `/verify/${encodeURIComponent(clean)}`;
      if (window.location.pathname !== targetUrl) {
        try {
          window.history.replaceState(null, '', targetUrl);
        } catch {
          // ignore restricted history environments
        }
      }
    }

    setLoading(true);
    try {
      const found = await getCertificateById(clean);
      if (!found) {
        setCertificate(null);
        setNotFound(true);
      } else {
        setCertificate(found);
        setNotFound(false);
      }
    } catch (err) {
      setCertificate(null);
      setErrorMsg(err instanceof Error ? err.message : 'Unable to verify certificate right now.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const initial = getVerifyCodeFromPath(window.location.pathname, window.location.search);
    if (initial) {
      void runLookup(initial, false);
    }

    const onPop = () => {
      const code = getVerifyCodeFromPath(window.location.pathname, window.location.search);
      if (code) {
        void runLookup(code, false);
      } else {
        setInputCode('');
        setSearchedCode('');
        setCertificate(null);
        setNotFound(false);
      }
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void runLookup(inputCode, true);
  };

  const handleDownload = async () => {
    if (!certificate) return;
    setDownloading('pdf');
    try {
      await downloadCertificatePdf(certificate);
      showToast('Certificate PDF downloaded.', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not generate PDF.', 'error');
    } finally {
      setDownloading(null);
    }
  };

  const handleDownloadPng = async () => {
    if (!certificate) return;
    setDownloading('png');
    try {
      await downloadCertificatePng(certificate);
      showToast('Certificate PNG downloaded.', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not generate PNG.', 'error');
    } finally {
      setDownloading(null);
    }
  };

  const handleCopyVerifyUrl = async () => {
    if (!certificate) return;
    const url = buildCertificateVerifyUrl(certificate.certificateCode);
    try {
      await navigator.clipboard.writeText(url);
      setCopiedUrl(true);
      showToast('Verification link copied.', 'info');
      window.setTimeout(() => setCopiedUrl(false), 2000);
    } catch {
      showToast(url, 'info');
    }
  };

  return (
    <div className="mx-auto w-full max-w-5xl min-w-0 px-5 py-12 pb-28 sm:px-8 sm:py-16">
      <header className="border-b border-[var(--lg-border)] pb-8">
        <p className="text-xs font-medium text-[var(--brand-mint-ink)]">
          Public credential verification
        </p>
        <h1
          className="mt-2 font-serif-display font-semibold leading-[1.06] tracking-[-0.035em] text-[var(--text-espresso)]"
          style={{ fontSize: 'clamp(2.1rem, 4.4vw, 3.1rem)' }}
        >
          Verify a certificate.
        </h1>
        <p className="mt-2 max-w-2xl text-[15px] leading-relaxed text-[var(--text-umber)]">
          Enter a unique SkillSwap Certificate ID (for example <span className="font-mono-tabular font-semibold text-[var(--text-espresso)]">SS-7K4M9P2Q8X</span>) or paste a verification URL to confirm authenticity.
        </p>

        <form onSubmit={handleSubmit} className="mt-6 flex flex-col gap-3 sm:flex-row">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]" />
            <input
              type="text"
              value={inputCode}
              onChange={(e) => setInputCode(e.target.value)}
              placeholder="Enter Certificate ID (e.g. SS-7K4M9P2Q8X) or paste verify link"
              aria-label="Certificate ID"
              className="font-mono-tabular min-h-[46px] w-full rounded-full border border-[var(--lg-input-border)] bg-[var(--lg-input-bg)] pl-11 pr-5 text-sm text-[var(--text-espresso)] focus:outline-none"
            />
          </div>
          <button
            type="submit"
            disabled={loading || !inputCode.trim()}
            className="min-h-[46px] shrink-0 whitespace-nowrap rounded-full bg-[var(--lg-cta-bg)] px-7 py-2.5 text-sm font-semibold text-[var(--lg-cta-text)] transition-colors hover:bg-[var(--lg-cta-hover)] disabled:opacity-50"
          >
            {loading ? 'Verifying...' : 'Verify certificate'}
          </button>
        </form>
      </header>

      {/* Results Area */}
      {loading ? (
        <div className="py-16 text-center text-sm text-[var(--text-muted)]">
          Checking SkillSwap credential registry...
        </div>
      ) : errorMsg ? (
        <div className="mt-8 rounded-2xl border border-[var(--lg-danger-border)] bg-[var(--lg-danger-bg)] p-8 text-center">
          <XCircle className="mx-auto h-8 w-8 text-[var(--lg-danger-text)]" />
          <h2 className="mt-2.5 font-serif-display text-xl font-semibold text-[var(--lg-danger-text)]">
            Invalid Certificate ID
          </h2>
          <p className="mt-1 text-sm text-[var(--lg-danger-text)]/90">{errorMsg}</p>
        </div>
      ) : notFound && searchedCode ? (
        <div className="mt-8 rounded-2xl border border-[var(--lg-danger-border)] bg-[var(--lg-danger-bg)] p-8 text-center">
          <XCircle className="mx-auto h-9 w-9 text-[var(--lg-danger-text)]" />
          <h2 className="mt-3 font-serif-display text-2xl font-semibold text-[var(--lg-danger-text)]">
            Certificate Not Found
          </h2>
          <p className="mx-auto mt-1.5 max-w-md text-sm text-[var(--lg-danger-text)]/90">
            No certificate matching <span className="font-mono-tabular font-semibold">{searchedCode}</span> exists in the SkillSwap ledger. Double-check the ID for typos.
          </p>
        </div>
      ) : certificate ? (
        <div className="mt-8 space-y-6">
          <div
            className={`flex flex-col justify-between gap-4 rounded-2xl border p-5 sm:flex-row sm:items-center ${
              certificate.revoked
                ? 'border-[var(--lg-danger-border)] bg-[var(--lg-danger-bg)]'
                : 'border-[var(--lg-success-border)] bg-[var(--lg-success-bg)]'
            }`}
          >
            <div className="flex items-start gap-3">
              {certificate.revoked ? (
                <ShieldAlert className="mt-0.5 h-6 w-6 shrink-0 text-[var(--lg-danger-text)]" />
              ) : (
                <ShieldCheck className="mt-0.5 h-6 w-6 shrink-0 text-[var(--lg-success-text)]" />
              )}
              <div>
                <h2
                  className={`font-serif-display text-xl font-semibold ${
                    certificate.revoked ? 'text-[var(--lg-danger-text)]' : 'text-[var(--lg-success-text)]'
                  }`}
                >
                  {certificate.revoked
                    ? 'This Certificate Has Been Revoked'
                    : 'Verified Authentic SkillSwap Certificate'}
                </h2>
                <p
                  className={`mt-1 text-xs ${
                    certificate.revoked ? 'text-[var(--lg-danger-text)]/90' : 'text-[var(--lg-success-text)]/90'
                  }`}
                >
                  Awarded to <span className="font-semibold">{certificate.studentName}</span> for completing{' '}
                  <span className="font-semibold">{certificate.courseTitle}</span> on{' '}
                  {formatCertificateDate(certificate.completionDate)}.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void handleCopyVerifyUrl()}
                className="inline-flex min-h-[38px] items-center gap-1.5 whitespace-nowrap rounded-full border border-[var(--lg-border)] bg-[var(--lg-surface)] px-4 py-1.5 text-xs font-medium text-[var(--text-espresso)] transition-colors hover:bg-[var(--lg-surface-hover)]"
              >
                {copiedUrl ? <Check className="h-3.5 w-3.5 text-[var(--brand-mint-ink)]" /> : <Copy className="h-3.5 w-3.5 text-[var(--brand-pine)]" />}
                {copiedUrl ? 'Copied' : 'Copy Link'}
              </button>
              <button
                type="button"
                disabled={downloading !== null}
                onClick={() => void handleDownloadPng()}
                className="inline-flex min-h-[38px] items-center gap-1.5 whitespace-nowrap rounded-full border border-[var(--lg-border)] bg-[var(--lg-surface)] px-4 py-1.5 text-xs font-medium text-[var(--text-espresso)] transition-colors hover:bg-[var(--lg-surface-hover)] disabled:opacity-50"
              >
                <Download className="h-3.5 w-3.5 text-[var(--brand-pine)]" />
                {downloading === 'png' ? 'Preparing...' : 'PNG'}
              </button>
              <button
                type="button"
                disabled={downloading !== null}
                onClick={() => void handleDownload()}
                className="inline-flex min-h-[38px] items-center gap-1.5 whitespace-nowrap rounded-full bg-[var(--lg-cta-bg)] px-4 py-1.5 text-xs font-semibold text-[var(--lg-cta-text)] transition-colors hover:bg-[var(--lg-cta-hover)] disabled:opacity-50"
              >
                <Download className="h-3.5 w-3.5" />
                {downloading === 'pdf' ? 'Preparing...' : 'PDF'}
              </button>
            </div>
          </div>

          <CertificatePreviewCard certificate={certificate} />
        </div>
      ) : (
        <div className="py-20 text-center">
          <Award className="mx-auto h-8 w-8 text-[var(--brand-pine)] opacity-85" />
          <h2 className="mt-3 font-serif-display text-2xl font-semibold text-[var(--text-espresso)]">
            Ready to verify any credential
          </h2>
          <p className="mx-auto mt-1.5 max-w-md text-sm text-[var(--text-umber)]">
            Completed a course on SkillSwap? Open your Certificates page to view your earned certificates or browse courses to earn one.
          </p>
          <div className="mt-6 flex flex-wrap justify-center gap-2.5">
            <button
              type="button"
              onClick={() => onNavigate('courses')}
              className="min-h-[40px] rounded-full bg-[var(--lg-cta-bg)] px-5 py-2 text-xs font-semibold text-[var(--lg-cta-text)] transition-colors hover:bg-[var(--lg-cta-hover)]"
            >
              Browse Courses
            </button>
            <button
              type="button"
              onClick={() => onNavigate('profile')}
              className="min-h-[40px] rounded-full border border-[var(--lg-border)] px-5 py-2 text-xs font-medium text-[var(--text-espresso)] transition-colors hover:bg-[var(--lg-surface-hover)]"
            >
              My Certificates
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
