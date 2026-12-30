import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { Award, Check, Copy, Download, ExternalLink, ShieldAlert, ShieldCheck, X } from 'lucide-react';
import { useToast } from '@/src/components/ui/Toast';
import { buildCertificateVerifyUrl, formatCertificateDate } from '@/src/lib/certificates';
import { downloadCertificatePdf, downloadCertificatePng } from '@/src/lib/certificatePdf';
import type { Certificate } from '@/src/types';

interface CertificatePreviewCardProps {
  certificate: Certificate;
  compact?: boolean;
}

export function CertificatePreviewCard({ certificate, compact = false }: CertificatePreviewCardProps) {
  const accent = certificate.accentColor || '#8C6239';
  const secondary = certificate.secondaryColor || '#231B15';

  const surfaceStyle: React.CSSProperties =
    certificate.layoutStyle === 'royal-crest'
      ? {
          background: 'linear-gradient(155deg, #FDFBF7 0%, #F4EDE0 100%)',
        }
      : certificate.layoutStyle === 'modern-glass'
      ? {
          background: 'linear-gradient(145deg, #FFFFFF 0%, #F2F7FD 60%, #EBF2FB 100%)',
        }
      : {
          background: 'linear-gradient(155deg, #FFFDF9 0%, #F7F1E6 100%)',
        };

  return (
    <div
      style={surfaceStyle}
      className={`relative overflow-hidden rounded-2xl text-center shadow-sm ${
        compact ? 'p-4 sm:p-6' : 'p-5 sm:p-10'
      }`}
    >
      {/* Royal Crest Top & Bottom Ribbon Bars */}
      {certificate.layoutStyle === 'royal-crest' && (
        <>
          <div
            aria-hidden="true"
            style={{ backgroundColor: secondary }}
            className="absolute inset-x-0 top-0 h-2.5"
          />
          <div
            aria-hidden="true"
            style={{ backgroundColor: secondary }}
            className="absolute inset-x-0 bottom-0 h-2.5"
          />
        </>
      )}

      {/* Modern Studio Soft Accent Orbs */}
      {certificate.layoutStyle === 'modern-glass' && (
        <>
          <div
            aria-hidden="true"
            style={{ backgroundColor: accent }}
            className="pointer-events-none absolute -right-14 -top-14 h-44 w-44 rounded-full opacity-[0.09]"
          />
          <div
            aria-hidden="true"
            style={{ backgroundColor: accent }}
            className="pointer-events-none absolute -bottom-14 -left-14 h-36 w-36 rounded-full opacity-[0.08]"
          />
        </>
      )}

      {/* Outer & Inner Framing Borders */}
      {certificate.showBorder && (
        <div
          style={{ borderColor: secondary }}
          className={`relative rounded-xl border-2 ${compact ? 'p-3 sm:p-4' : 'p-4 sm:p-7'}`}
        >
          <div
            style={{ borderColor: accent }}
            className={`relative rounded-lg border ${compact ? 'px-3 py-4 sm:px-5 sm:py-5' : 'px-4 py-6 sm:px-8 sm:py-8'}`}
          >
            <CertificateInnerContent
              certificate={certificate}
              accent={accent}
              secondary={secondary}
              compact={compact}
            />
          </div>
        </div>
      )}

      {!certificate.showBorder && (
        <div className={compact ? 'px-2 py-3' : 'px-3 py-5 sm:px-6 sm:py-6'}>
          <CertificateInnerContent
            certificate={certificate}
            accent={accent}
            secondary={secondary}
            compact={compact}
          />
        </div>
      )}

      {certificate.revoked && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-[#231B15]/10">
          <div className="-rotate-12 rounded-xl border-4 border-[#A1452C] bg-[#FFFDF9]/90 px-6 py-2 text-xl font-bold tracking-widest text-[#A1452C] shadow-md sm:text-3xl">
            REVOKED
          </div>
        </div>
      )}
    </div>
  );
}

function CertificateInnerContent({
  certificate,
  accent,
  secondary,
  compact,
}: {
  certificate: Certificate;
  accent: string;
  secondary: string;
  compact: boolean;
}) {
  return (
    <div className="relative z-10 flex flex-col items-center">
      {/* SkillSwap Branding Header */}
      <div className="inline-flex items-center gap-2.5">
        <img
          src="/favicon.png"
          alt="SkillSwap crest"
          width={compact ? 26 : 34}
          height={compact ? 26 : 34}
          style={{ borderColor: accent }}
          className={`${compact ? 'h-6 w-6' : 'h-8 w-8 sm:h-9 sm:w-9'} rounded-full border-2 object-cover`}
        />
        <span
          style={{ color: secondary }}
          className={`font-serif-display font-bold tracking-tight ${
            compact ? 'text-base sm:text-lg' : 'text-lg sm:text-2xl'
          }`}
        >
          SkillSwap
        </span>
      </div>

      {/* Subtitle & Main Heading */}
      {certificate.subtitle && (
        <p
          style={{ color: accent }}
          className={`mt-3 font-semibold uppercase tracking-[0.2em] ${
            compact ? 'text-[10px]' : 'text-[11px] sm:text-xs'
          }`}
        >
          {certificate.subtitle}
        </p>
      )}

      <h3
        style={{ color: secondary }}
        className={`mt-1.5 font-bold leading-tight ${
          certificate.layoutStyle === 'modern-glass' ? 'tracking-tight' : 'font-serif-display'
        } ${compact ? 'text-xl sm:text-2xl' : 'text-2xl sm:text-4xl'}`}
      >
        {certificate.title}
      </h3>

      <div
        aria-hidden="true"
        style={{ backgroundColor: accent }}
        className="mt-3 h-0.5 w-24 rounded-full opacity-80"
      />

      {/* Certifies Copy */}
      <p
        className={`mx-auto mt-4 max-w-xl leading-relaxed text-[#5E5044] ${
          compact ? 'text-xs' : 'text-xs sm:text-sm'
        }`}
      >
        {certificate.bodyText}
      </p>

      {/* Recipient Name */}
      <div className="mt-4 w-full max-w-md">
        <p
          style={{ color: secondary }}
          className={`break-words font-serif-display font-bold ${
            compact ? 'text-2xl sm:text-3xl' : 'text-3xl sm:text-4xl'
          }`}
        >
          {certificate.studentName}
        </p>
        <div
          aria-hidden="true"
          style={{ backgroundColor: accent }}
          className="mx-auto mt-2 h-px w-3/4 opacity-60"
        />
      </div>

      {/* Course Title & Instructor */}
      <p className="mt-4 text-[10px] font-semibold uppercase tracking-[0.16em] text-[#847566]">
        For Successfully Completing
      </p>
      <p
        style={{ color: accent }}
        className={`mt-1 max-w-xl break-words font-serif-display font-semibold ${
          compact ? 'text-base sm:text-lg' : 'text-lg sm:text-2xl'
        }`}
      >
        {certificate.courseTitle}
      </p>
      <p className="mt-1 text-xs text-[#5E5044]">
        {certificate.courseCategory} · Instructed by {certificate.creatorName}
      </p>

      {/* Bottom Metadata Grid: Date, Seal, Issuer */}
      <div
        className={`mt-6 grid w-full items-end gap-4 border-t border-[#E2D8C8]/80 pt-4 ${
          certificate.showSeal ? 'grid-cols-1 sm:grid-cols-3' : 'grid-cols-1 sm:grid-cols-2'
        }`}
      >
        <div className="text-center sm:text-left">
          <p style={{ color: secondary }} className="font-serif-display text-sm font-semibold">
            {formatCertificateDate(certificate.completionDate)}
          </p>
          <p className="mt-0.5 text-[10px] font-semibold uppercase tracking-wider text-[#847566]">
            Completion Date
          </p>
          <p className="font-mono-tabular mt-1 text-[11px] font-semibold text-[#5E5044]">
            ID: {certificate.certificateCode}
          </p>
        </div>

        {certificate.showSeal && (
          <div className="flex justify-center">
            <div
              style={{
                borderColor: certificate.revoked ? '#A1452C' : accent,
                backgroundColor: secondary,
              }}
              className="flex h-16 w-16 flex-col items-center justify-center rounded-full border-4 text-[#FFFDF9] shadow-sm"
            >
              <Award className="h-5 w-5" style={{ color: certificate.revoked ? '#F29D87' : '#F3D299' }} />
              <span className="mt-0.5 text-[8px] font-bold tracking-widest">
                {certificate.revoked ? 'REVOKED' : 'VERIFIED'}
              </span>
            </div>
          </div>
        )}

        <div className="text-center sm:text-right">
          <p style={{ color: secondary }} className="font-serif-display text-sm font-semibold italic">
            {certificate.issuerName}
          </p>
          <p className="mt-0.5 text-[10px] font-semibold uppercase tracking-wider text-[#847566]">
            {certificate.issuerTitle}
          </p>
          <p className="mt-1 truncate text-[10px] text-[#847566]">
            Verify: skillswap.is-a.dev/verify/{certificate.certificateCode}
          </p>
        </div>
      </div>
    </div>
  );
}

interface CertificatePreviewModalProps {
  certificate: Certificate | null;
  onClose: () => void;
  onOpenVerifyPage?: (certificateCode: string) => void;
}

export function CertificatePreviewModal({
  certificate,
  onClose,
  onOpenVerifyPage,
}: CertificatePreviewModalProps) {
  const { showToast } = useToast();
  const [downloading, setDownloading] = useState<'pdf' | 'png' | null>(null);
  const [copiedKey, setCopiedKey] = useState<'id' | 'url' | null>(null);

  if (!certificate) return null;

  const verifyUrl = buildCertificateVerifyUrl(certificate.certificateCode);

  const handleDownload = async () => {
    setDownloading('pdf');
    try {
      await downloadCertificatePdf(certificate);
      showToast('Certificate PDF downloaded.', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to generate PDF.', 'error');
    } finally {
      setDownloading(null);
    }
  };

  const handleDownloadPng = async () => {
    setDownloading('png');
    try {
      await downloadCertificatePng(certificate);
      showToast('Certificate PNG downloaded.', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to generate PNG.', 'error');
    } finally {
      setDownloading(null);
    }
  };

  const handleCopy = async (value: string, key: 'id' | 'url', label: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      showToast(`Copied ${label}.`, 'info');
      window.setTimeout(() => setCopiedKey(null), 2000);
    } catch {
      showToast(`${label}: ${value}`, 'info');
    }
  };

  const modalContent = (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Certificate preview: ${certificate.courseTitle}`}
      className="fixed inset-0 z-[70] flex items-end justify-center bg-[#231B15]/60 sm:items-center sm:p-4 lg:p-6"
    >
      <div className="lg-modal relative flex max-h-[94dvh] w-full max-w-4xl flex-col overflow-hidden rounded-t-[28px] sm:max-h-[92vh] sm:rounded-[28px]">
        <div className="flex items-center justify-between gap-3 border-b border-[#E2D8C8] bg-[#FAF7F2] px-4 py-3.5 sm:px-6">
          <div className="flex min-w-0 items-center gap-2.5">
            {certificate.revoked ? (
              <ShieldAlert className="h-5 w-5 shrink-0 text-[#A1452C]" />
            ) : (
              <ShieldCheck className="h-5 w-5 shrink-0 text-[#4E5D42]" />
            )}
            <div className="min-w-0">
              <h2 className="truncate font-serif-display text-lg font-semibold text-[#231B15]">
                Course Completion Certificate
              </h2>
              <p className="font-mono-tabular truncate text-xs text-[#5E5044]">
                ID: {certificate.certificateCode} · Issued {formatCertificateDate(certificate.completionDate)}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close certificate preview"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#E2D8C8] bg-[#FFFDF9] text-[#231B15] hover:bg-[#F3EDE2]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto bg-[#F3EDE2]/55 p-3.5 sm:p-6">
          <CertificatePreviewCard certificate={certificate} />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2.5 border-t border-[#E2D8C8] bg-[#FAF7F2] px-4 py-3.5 sm:px-6">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void handleCopy(certificate.certificateCode, 'id', 'Certificate ID')}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-[#E2D8C8] bg-[#FFFDF9] px-3 py-1.5 text-xs font-medium text-[#231B15] hover:bg-[#F3EDE2]"
            >
              {copiedKey === 'id' ? <Check className="h-3.5 w-3.5 text-[#4E5D42]" /> : <Copy className="h-3.5 w-3.5 text-[#8C6239]" />}
              Copy ID
            </button>
            <button
              type="button"
              onClick={() => void handleCopy(verifyUrl, 'url', 'verification link')}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-[#E2D8C8] bg-[#FFFDF9] px-3 py-1.5 text-xs font-medium text-[#231B15] hover:bg-[#F3EDE2]"
            >
              {copiedKey === 'url' ? <Check className="h-3.5 w-3.5 text-[#4E5D42]" /> : <Copy className="h-3.5 w-3.5 text-[#8C6239]" />}
              Copy Verify Link
            </button>
            {onOpenVerifyPage && (
              <button
                type="button"
                onClick={() => onOpenVerifyPage(certificate.certificateCode)}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-[#E2D8C8] bg-[#FFFDF9] px-3 py-1.5 text-xs font-medium text-[#231B15] hover:bg-[#F3EDE2]"
              >
                <ExternalLink className="h-3.5 w-3.5 text-[#8C6239]" />
                Verify Page
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={downloading !== null}
              onClick={() => void handleDownloadPng()}
              className="inline-flex min-h-[42px] items-center gap-2 rounded-lg border border-[#E2D8C8] bg-[#FFFDF9] px-4 py-2 text-sm font-medium text-[#231B15] hover:bg-[#F3EDE2] disabled:opacity-50"
            >
              <Download className="h-4 w-4 text-[#8C6239]" />
              {downloading === 'png' ? 'Preparing PNG...' : 'Download PNG'}
            </button>
            <button
              type="button"
              disabled={downloading !== null}
              onClick={() => void handleDownload()}
              className="inline-flex min-h-[42px] items-center gap-2 rounded-lg bg-[#231B15] px-5 py-2 text-sm font-medium text-[#FAF7F2] hover:bg-[#3A2E25] disabled:opacity-50"
            >
              <Download className="h-4 w-4" />
              {downloading === 'pdf' ? 'Preparing PDF...' : 'Download PDF'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modalContent, document.body) : modalContent;
}
