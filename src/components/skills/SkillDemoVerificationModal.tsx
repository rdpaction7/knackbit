import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { CheckCircle2, Clock, Film, ShieldAlert, Upload, Video, X } from 'lucide-react';
import { useAuth } from '@/src/contexts/AuthContext';
import { useToast } from '@/src/components/ui/Toast';
import { ProtectedVideoPlayer } from '@/src/components/ui/ProtectedVideoPlayer';
import { formatFirestoreErrorMessage } from '@/src/lib/firebase';
import {
  formatUploadStatsLabel,
  getUploadSizeLimitInfo,
  uploadSkillDemoVideo,
  type UploadProgressInfo,
} from '@/src/services/courseFilesService';
import { submitSkillDemoVerification } from '@/src/services/firestoreService';
import { useBodyScrollLock } from '@/src/hooks/useBodyScrollLock';
import type { SkillDemoVerification } from '@/src/types';

interface SkillDemoVerificationModalProps {
  open: boolean;
  existingVerification: SkillDemoVerification | null;
  onClose: () => void;
  onSubmitted?: () => void;
}

export function SkillDemoVerificationModal({
  open,
  existingVerification,
  onClose,
  onSubmitted,
}: SkillDemoVerificationModalProps) {
  const { user, profile } = useAuth();
  const { showToast } = useToast();

  const [skillsText, setSkillsText] = useState('');
  const [demoNotes, setDemoNotes] = useState('');
  const [videoUrl, setVideoUrl] = useState('');
  const [videoFilename, setVideoFilename] = useState('');
  const [videoAssetId, setVideoAssetId] = useState('');
  const [releaseTag, setReleaseTag] = useState('');

  const [uploading, setUploading] = useState(false);
  const [uploadPct, setUploadPct] = useState(0);
  const [uploadStats, setUploadStats] = useState<UploadProgressInfo | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const uploadLimit = getUploadSizeLimitInfo();

  useEffect(() => {
    if (!open) return;
    if (existingVerification) {
      setSkillsText(existingVerification.claimedSkills.join(', '));
      setDemoNotes(existingVerification.demoNotes || '');
      setVideoUrl(existingVerification.videoUrl || '');
      setVideoFilename(existingVerification.videoFilename || '');
      setVideoAssetId(existingVerification.videoAssetId || '');
      setReleaseTag(existingVerification.releaseTag || '');
    } else {
      setSkillsText((profile?.skillsOffered || []).join(', '));
      setDemoNotes('');
      setVideoUrl('');
      setVideoFilename('');
      setVideoAssetId('');
      setReleaseTag('');
    }
  }, [open, existingVerification, profile]);

  useBodyScrollLock(Boolean(open && user), onClose);

  if (!open || !user) return null;

  const handleVideoFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setUploading(true);
    setUploadPct(2);
    setUploadStats(null);
    try {
      const uploaded = await uploadSkillDemoVideo(user.uid, file, setUploadPct, setUploadStats);
      setVideoUrl(uploaded.url);
      setVideoFilename(uploaded.displayName || file.name);
      setVideoAssetId(String(uploaded.id));
      setReleaseTag(uploaded.releaseTag);
      showToast('Demo video saved securely to the server.', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Demo video upload failed.', 'error');
    } finally {
      setUploading(false);
      setUploadPct(0);
      setUploadStats(null);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsedSkills = skillsText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    if (parsedSkills.length === 0) {
      showToast('List at least one skill you demonstrate in the video.', 'error');
      return;
    }
    if (!videoUrl || !videoAssetId || !releaseTag) {
      showToast('Upload your demo video before submitting for moderator review.', 'error');
      return;
    }

    setSubmitting(true);
    try {
      await submitSkillDemoVerification({
        uid: user.uid,
        displayName: profile?.displayName || user.displayName || 'SkillSwap Member',
        username: profile?.username || '',
        claimedSkills: parsedSkills,
        demoNotes,
        videoUrl,
        videoFilename: videoFilename || 'skill_demo.mp4',
        videoAssetId,
        releaseTag,
      });
      showToast('Skill demo submitted for moderator verification.', 'success');
      onSubmitted?.();
      onClose();
    } catch (err) {
      showToast(formatFirestoreErrorMessage(err, 'Unable to submit verification.'), 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const status = existingVerification?.status;

  const modalContent = (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="SkillSwapper Demo Verification"
      onClick={onClose}
      className="ss-modal-overlay"
    >
      <form
        onSubmit={handleSubmit}
        onClick={(e) => e.stopPropagation()}
        className="lg-modal ss-modal-frame max-w-xl rounded-[24px]"
      >
        {/* Sticky Editorial Header */}
        <div className="flex shrink-0 items-start justify-between gap-3 border-b border-[var(--lg-border)] bg-[var(--lg-surface)] px-5 py-4 sm:px-6">
          <div className="min-w-0">
            <p className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--brand-mint-ink)]">
              <Video className="h-3.5 w-3.5 shrink-0" />
              SkillSwapper Verification
            </p>
            <h2 className="mt-1 font-serif-display text-xl font-bold text-[var(--text-espresso)] sm:text-2xl">
              Upload a skill demo video
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-[var(--text-umber)]">
              Record a 30–90 second clip showing your real craft or teaching process. Stored privately and reviewed only by moderators.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close skill verification dialog"
            className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-[var(--lg-border)] bg-[var(--lg-surface)] text-[var(--text-umber)] transition-colors hover:bg-[var(--lg-surface-hover)] hover:text-[var(--text-espresso)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-5 py-5 sm:px-6">
          {status === 'approved' && (
            <div className="flex items-start gap-2.5 border-b border-[var(--lg-success-border)] pb-4 text-xs text-[var(--lg-success-text)]">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
              <p className="leading-relaxed">
                <span className="font-semibold">Verified SkillSwapper.</span> Submitting a new video returns your verification to moderator review until re-approved.
              </p>
            </div>
          )}

          {status === 'pending' && (
            <div className="flex items-start gap-2.5 border-b border-[var(--lg-border)] pb-4 text-xs text-[var(--text-umber)]">
              <Clock className="mt-0.5 h-4 w-4 shrink-0 text-[var(--brand-mint-ink)]" />
              <p className="leading-relaxed">
                <span className="font-semibold text-[var(--text-espresso)]">Under moderator review.</span> You can replace your demo video below while waiting.
              </p>
            </div>
          )}

          {status === 'rejected' && (
            <div className="flex items-start gap-2.5 border-b border-[var(--lg-danger-border)] pb-4 text-xs text-[var(--lg-danger-text)]">
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
              <p className="leading-relaxed">
                <span className="font-semibold">Moderator feedback:</span>{' '}
                {existingVerification?.reviewNote || 'Please upload a clearer live demonstration of your skill.'}
              </p>
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-[var(--text-umber)]">
              Skills demonstrated (comma-separated)
            </label>
            <input
              type="text"
              required
              value={skillsText}
              onChange={(e) => setSkillsText(e.target.value)}
              placeholder="e.g. TypeScript Architecture, UI Critique, Acoustic Fingerstyle"
              className="mt-1.5 min-h-[42px] w-full rounded-xl border border-[var(--lg-input-border)] bg-[var(--lg-input-bg)] px-3.5 py-2 text-sm text-[var(--text-espresso)] outline-none transition-colors placeholder:text-[var(--text-muted)] focus:border-[var(--brand-pine)]"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-[var(--text-umber)]">
              What moderators should look for
            </label>
            <textarea
              rows={2}
              maxLength={600}
              value={demoNotes}
              onChange={(e) => setDemoNotes(e.target.value)}
              placeholder="Briefly describe what you're demonstrating (workflow, project walk-through, live instrument, or craft)."
              className="mt-1.5 w-full rounded-xl border border-[var(--lg-input-border)] bg-[var(--lg-input-bg)] px-3.5 py-2.5 text-sm text-[var(--text-espresso)] outline-none transition-colors placeholder:text-[var(--text-muted)] focus:border-[var(--brand-pine)]"
            />
          </div>

          <div className="border-t border-[var(--lg-border)] pt-5">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <label className="block text-xs font-medium text-[var(--text-umber)]">
                Demo video
              </label>
              <span className="font-mono-tabular text-[11px] text-[var(--text-muted)]">
                Max {uploadLimit.maxLabel} · MP4 / WebM / MOV
              </span>
            </div>

            <div className="mt-2.5 rounded-2xl border border-dashed border-[var(--lg-input-border)] bg-[var(--lg-surface-subtle)] p-4">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex min-w-0 items-center gap-3">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[var(--lg-surface)] text-[var(--brand-pine)]">
                    <Film className="h-4 w-4" />
                  </div>
                  <div className="min-w-0">
                    <p className="truncate text-xs font-semibold text-[var(--text-espresso)]">
                      {videoFilename || 'No demo video uploaded yet'}
                    </p>
                    <p className="truncate text-[11px] text-[var(--text-muted)]">
                      {releaseTag ? 'Stored privately on server' : 'Private upload for moderator review'}
                    </p>
                  </div>
                </div>

                <label className="inline-flex min-h-[40px] w-full shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-full border border-[var(--lg-border)] bg-[var(--lg-surface)] px-4 py-2 text-xs font-semibold text-[var(--text-espresso)] transition-colors hover:bg-[var(--lg-surface-hover)] sm:w-auto">
                  <Upload className="h-3.5 w-3.5 text-[var(--brand-pine)]" />
                  <span>{uploading ? `Uploading ${uploadPct}%` : videoUrl ? 'Replace video' : 'Choose video'}</span>
                  <input
                    type="file"
                    accept="video/mp4,video/webm,video/quicktime,.mp4,.webm,.mov,.m4v,.mkv"
                    disabled={uploading}
                    onChange={handleVideoFile}
                    className="hidden"
                  />
                </label>
              </div>

              {uploading && (
                <div className="mt-3.5 space-y-1.5">
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--lg-border)]">
                    <div
                      className="h-full rounded-full bg-[#00D68F] transition-all duration-150"
                      style={{ width: `${uploadPct}%` }}
                    />
                  </div>
                  {uploadStats && (
                    <p className="font-mono-tabular text-[11px] text-[var(--text-muted)]">
                      {formatUploadStatsLabel(uploadStats)}
                    </p>
                  )}
                </div>
              )}
            </div>
          </div>

          {videoUrl && (
            <div className="space-y-2">
              <p className="flex items-center gap-1.5 text-xs font-medium text-[var(--text-umber)]">
                <Video className="h-3.5 w-3.5 text-[var(--brand-pine)]" />
                Uploaded demo preview
              </p>
              <ProtectedVideoPlayer
                src={videoUrl}
                title={videoFilename || 'Skill Demo'}
                compact
              />
            </div>
          )}
        </div>

        {/* Sticky Footer */}
        <div className="flex shrink-0 flex-col-reverse gap-2 border-t border-[var(--lg-border)] bg-[var(--lg-surface)] px-5 py-3.5 sm:flex-row sm:items-center sm:justify-end sm:px-6">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex min-h-[40px] w-full items-center justify-center rounded-full border border-[var(--lg-border)] bg-[var(--lg-surface)] px-4 py-2 text-xs font-medium text-[var(--text-umber)] transition-colors hover:bg-[var(--lg-surface-hover)] hover:text-[var(--text-espresso)] sm:w-auto"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={uploading || submitting || !videoUrl}
            className="inline-flex min-h-[40px] w-full items-center justify-center rounded-full bg-[var(--lg-cta-bg)] px-5 py-2 text-xs font-semibold text-[var(--lg-cta-text)] transition-colors hover:bg-[var(--lg-cta-hover)] disabled:opacity-50 sm:w-auto"
          >
            {submitting ? 'Submitting...' : 'Submit for review'}
          </button>
        </div>
      </form>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modalContent, document.body) : modalContent;
}
