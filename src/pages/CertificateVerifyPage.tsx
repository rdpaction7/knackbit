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
    <div className="mx-auto w-full max-w-5xl min-w-0 px-4 py-8 pb-24 sm:px-6 sm:pb-14 lg:px-8">
      <div className="border-b border-[#E2D8C8] pb-6">
        <div className="inline-flex items-center gap-2 rounded-full border border-[#E2D8C8] bg-[#F3EDE2] px-3 py-1 text-xs font-medium text-[#8C6239]">
          <ShieldCheck className="h-3.5 w-3.5" />
          <span>Public Credential Verification</span>
        </div>
        <h1 className="mt-3 font-serif-display text-3xl font-semibold text-[#231B15] sm:text-4xl">
          Verify a SkillSwap Certificate
        </h1>
        <p className="mt-1.5 max-w-2xl text-sm text-[#5E5044]">
          Enter a unique SkillSwap Certificate ID (for example <span className="font-mono-tabular font-semibold text-[#231B15]">SS-7K4M9P2Q8X</span>) or paste a verification URL to confirm authenticity.
        </p>

        <form onSubmit={handleSubmit} className="mt-5 flex flex-col gap-2.5 sm:flex-row">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#847566]" />
            <input
              type="text"
              value={inputCode}
              onChange={(e) => setInputCode(e.target.value)}
              placeholder="Enter Certificate ID (e.g. SS-7K4M9P2Q8X) or paste verify link"
              aria-label="Certificate ID"
              className="font-mono-tabular min-h-[46px] w-full rounded-xl border border-[#E2D8C8] bg-[#FFFDF9] pl-10 pr-4 text-sm text-[#231B15] placeholder:text-[#847566] focus:border-[#8C6239] focus:outline-none"
            />
          </div>
          <button
            type="submit"
            disabled={loading || !inputCode.trim()}
            className="min-h-[46px] shrink-0 rounded-xl bg-[#231B15] px-6 py-2.5 text-sm font-medium text-[#FAF7F2] hover:bg-[#3A2E25] disabled:opacity-50"
          >
            {loading ? 'Verifying...' : 'Verify Certificate'}
          </button>
        </form>
      </div>

      {/* Results Area */}
      {loading ? (
        <div className="mt-8 rounded-2xl border border-[#E2D8C8] bg-[#FFFDF9] p-10 text-center text-sm text-[#5E5044]">
          Checking SkillSwap credential registry...
        </div>
      ) : errorMsg ? (
        <div className="mt-8 rounded-2xl border border-[#C86D51]/40 bg-[#FDF3EF] p-6 text-center">
          <XCircle className="mx-auto h-8 w-8 text-[#A1452C]" />
          <h2 className="mt-2 font-serif-display text-xl font-semibold text-[#7B321C]">
            Invalid Certificate ID
          </h2>
          <p className="mt-1 text-sm text-[#7B321C]/85">{errorMsg}</p>
        </div>
      ) : notFound && searchedCode ? (
        <div className="mt-8 rounded-2xl border border-[#C86D51]/40 bg-[#FDF3EF] p-8 text-center">
          <XCircle className="mx-auto h-9 w-9 text-[#A1452C]" />
          <h2 className="mt-3 font-serif-display text-2xl font-semibold text-[#7B321C]">
            Certificate Not Found
          </h2>
          <p className="mx-auto mt-1.5 max-w-md text-sm text-[#7B321C]/85">
            No certificate matching <span className="font-mono-tabular font-semibold">{searchedCode}</span> exists in the SkillSwap ledger. Double-check the ID for typos.
          </p>
        </div>
      ) : certificate ? (
        <div className="mt-8 space-y-6">
          <div
            className={`flex flex-col justify-between gap-4 rounded-2xl border p-5 sm:flex-row sm:items-center ${
              certificate.revoked
                ? 'border-[#C86D51]/45 bg-[#FDF3EF]'
                : 'border-[#4E5D42]/40 bg-[#F4F7F1]'
            }`}
          >
            <div className="flex items-start gap-3">
              {certificate.revoked ? (
                <ShieldAlert className="mt-0.5 h-6 w-6 shrink-0 text-[#A1452C]" />
              ) : (
                <ShieldCheck className="mt-0.5 h-6 w-6 shrink-0 text-[#4E5D42]" />
              )}
              <div>
                <h2
                  className={`font-serif-display text-xl font-semibold ${
                    certificate.revoked ? 'text-[#7B321C]' : 'text-[#2D3B23]'
                  }`}
                >
                  {certificate.revoked
                    ? 'This Certificate Has Been Revoked'
                    : 'Verified Authentic SkillSwap Certificate'}
                </h2>
                <p
                  className={`mt-1 text-xs ${
                    certificate.revoked ? 'text-[#7B321C]/85' : 'text-[#3F4D34]'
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
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-[#E2D8C8] bg-[#FFFDF9] px-3.5 py-2 text-xs font-medium text-[#231B15] hover:bg-[#F3EDE2]"
              >
                {copiedUrl ? <Check className="h-3.5 w-3.5 text-[#4E5D42]" /> : <Copy className="h-3.5 w-3.5 text-[#8C6239]" />}
                Copy Link
              </button>
              <button
                type="button"
                disabled={downloading !== null}
                onClick={() => void handleDownloadPng()}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-[#E2D8C8] bg-[#FFFDF9] px-3.5 py-2 text-xs font-medium text-[#231B15] hover:bg-[#F3EDE2] disabled:opacity-50"
              >
                <Download className="h-3.5 w-3.5 text-[#8C6239]" />
                {downloading === 'png' ? 'Preparing PNG...' : 'Download PNG'}
              </button>
              <button
                type="button"
                disabled={downloading !== null}
                onClick={() => void handleDownload()}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-[#231B15] px-4 py-2 text-xs font-medium text-[#FAF7F2] hover:bg-[#3A2E25] disabled:opacity-50"
              >
                <Download className="h-3.5 w-3.5" />
                {downloading === 'pdf' ? 'Preparing PDF...' : 'Download PDF'}
              </button>
            </div>
          </div>

          <CertificatePreviewCard certificate={certificate} />
        </div>
      ) : (
        <div className="mt-8 rounded-2xl border border-[#E2D8C8] bg-[#FFFDF9] p-8 text-center">
          <Award className="mx-auto h-9 w-9 text-[#8C6239]" />
          <h2 className="mt-3 font-serif-display text-xl font-semibold text-[#231B15]">
            Ready to Verify Any Credential
          </h2>
          <p className="mx-auto mt-1.5 max-w-md text-sm text-[#5E5044]">
            Completed a course on SkillSwap? Open your Profile dashboard to view your earned certificates or browse courses to earn one.
          </p>
          <div className="mt-5 flex flex-wrap justify-center gap-2.5">
            <button
              type="button"
              onClick={() => onNavigate('courses')}
              className="rounded-lg bg-[#231B15] px-4 py-2 text-xs font-medium text-[#FAF7F2] hover:bg-[#3A2E25]"
            >
              Browse Courses
            </button>
            <button
              type="button"
              onClick={() => onNavigate('profile')}
              className="rounded-lg border border-[#E2D8C8] bg-[#FAF7F2] px-4 py-2 text-xs font-medium text-[#231B15] hover:bg-[#F3EDE2]"
            >
              My Certificates
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
