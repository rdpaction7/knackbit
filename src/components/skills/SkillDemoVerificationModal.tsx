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
      <div
        onClick={(e) => e.stopPropagation()}
        className="lg-modal ss-modal-card max-w-xl rounded-[24px] p-5 sm:p-6"
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Close skill verification dialog"
          className="absolute right-4 top-4 inline-flex h-8 w-8 items-center justify-center rounded-full text-[#5E5044] transition-colors hover:bg-[#F3EDE2] hover:text-[#231B15]"
        >
          <X className="h-4 w-4" />
        </button>

        <div className="pr-10">
          <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--brand-mint-ink)]">
            <Video className="h-3.5 w-3.5" />
            <span>SkillSwapper Verification</span>
          </div>
          <h2 className="mt-1.5 font-serif-display text-xl font-semibold text-[#231B15] sm:text-2xl">
            Upload a Skill Demo Video
          </h2>
          <p className="mt-1 text-xs leading-relaxed text-[#5E5044]">
            Record a brief 30–90 second clip showing your real craft or teaching process.
            Stored privately on the server and reviewed only by moderators.
          </p>
        </div>

        {status === 'approved' && (
          <div className="mt-4 flex items-start gap-2.5 rounded-xl border border-[#4E5D42]/30 bg-[#EEF3EA] px-3.5 py-2.5 text-xs text-[#3F4D34]">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
            <div>
              <span className="font-semibold">Verified SkillSwapper.</span> Submitting a new video will put your verification back into moderator review until re-approved.
            </div>
          </div>
        )}

        {status === 'pending' && (
          <div className="mt-4 flex items-start gap-2.5 rounded-xl border border-[#8C6239]/30 bg-[#F3EDE2] px-3.5 py-2.5 text-xs text-[#5E5044]">
            <Clock className="mt-0.5 h-4 w-4 shrink-0 text-[#8C6239]" />
            <div>
              <span className="font-semibold text-[#231B15]">Under moderator review.</span> You can replace your demo video below if needed while waiting.
            </div>
          </div>
        )}

        {status === 'rejected' && (
          <div className="mt-4 flex items-start gap-2.5 rounded-xl border border-[#C86D51]/40 bg-[#FDF3EF] px-3.5 py-2.5 text-xs text-[#7B321C]">
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
            <div>
              <span className="font-semibold">Moderator feedback:</span>{' '}
              {existingVerification?.reviewNote || 'Please upload a clearer live demonstration of your skill.'}
            </div>
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          <div>
            <label className="block text-xs font-medium text-[#5E5044]">
              Skills Demonstrated (comma-separated)
            </label>
            <input
              type="text"
              required
              value={skillsText}
              onChange={(e) => setSkillsText(e.target.value)}
              placeholder="e.g. TypeScript Architecture, UI Critique, Acoustic Fingerstyle"
              className="mt-1.5 w-full rounded-lg border border-[#E2D8C8] bg-[#FAF7F2] px-3 py-2 text-sm text-[#231B15] focus:border-[#8C6239] focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-[#5E5044]">
              What Moderators Should Look For
            </label>
            <textarea
              rows={2}
              maxLength={600}
              value={demoNotes}
              onChange={(e) => setDemoNotes(e.target.value)}
              placeholder="Briefly describe what you're demonstrating (workflow, project walk-through, live instrument, or craft)."
              className="mt-1.5 w-full rounded-lg border border-[#E2D8C8] bg-[#FAF7F2] px-3 py-2 text-sm text-[#231B15] focus:border-[#8C6239] focus:outline-none"
            />
          </div>

          <div>
            <div className="flex items-center justify-between">
              <label className="block text-xs font-medium text-[#5E5044]">
                Demo Video (Private Server)
              </label>
              <span className="font-mono-tabular text-[11px] text-[#847566]">
                Max {uploadLimit.maxMb} MB · MP4 / WebM / MOV
              </span>
            </div>

            <div className="mt-1.5 rounded-xl border border-dashed border-[#E2D8C8] bg-[#FAF7F2] p-4">
              <div className="flex flex-col items-center justify-between gap-3 sm:flex-row">
                <div className="flex min-w-0 items-center gap-2.5">
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#F3EDE2] text-[#8C6239]">
                    <Film className="h-4 w-4" />
                  </div>
                  <div className="min-w-0">
                    <p className="truncate text-xs font-medium text-[#231B15]">
                      {videoFilename || 'No demo video uploaded yet'}
                    </p>
                    <p className="font-mono-tabular truncate text-[11px] text-[#847566]">
                      {releaseTag ? 'Stored securely on server' : 'Uploaded privately to server'}
                    </p>
                  </div>
                </div>

                <label className="inline-flex min-h-[38px] shrink-0 cursor-pointer items-center gap-1.5 rounded-lg border border-[#E2D8C8] bg-[#FFFDF9] px-3.5 py-1.5 text-xs font-medium text-[#231B15] transition-colors hover:bg-[#F3EDE2]">
                  <Upload className="h-3.5 w-3.5 text-[#8C6239]" />
                  <span>{uploading ? `Uploading ${uploadPct}%` : videoUrl ? 'Replace Video' : 'Choose Video'}</span>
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
                <div className="mt-3 space-y-1.5">
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#E2D8C8]">
                    <div
                      className="h-full rounded-full bg-[#8C6239] transition-all duration-150"
                      style={{ width: `${uploadPct}%` }}
                    />
                  </div>
                  {uploadStats && (
                    <p className="font-mono-tabular text-[11px] text-[#847566]">
                      {formatUploadStatsLabel(uploadStats)}
                    </p>
                  )}
                </div>
              )}
            </div>
          </div>

          {videoUrl && (
            <div>
              <p className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-[#5E5044]">
                <Video className="h-3.5 w-3.5 text-[#8C6239]" />
                Uploaded Demo Preview
              </p>
              <ProtectedVideoPlayer
                src={videoUrl}
                title={videoFilename || 'Skill Demo'}
                compact
              />
            </div>
          )}

          <div className="flex items-center justify-end gap-2 border-t border-[#E2D8C8]/70 pt-4">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[40px] rounded-lg border border-[#E2D8C8] px-4 py-2 text-xs font-medium text-[#5E5044] hover:text-[#231B15]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={uploading || submitting || !videoUrl}
              className="min-h-[40px] rounded-lg bg-[#231B15] px-5 py-2 text-xs font-medium text-[#FAF7F2] hover:bg-[#3A2E25] disabled:opacity-50"
            >
              {submitting ? 'Submitting...' : 'Submit for Moderator Review'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modalContent, document.body) : modalContent;
}
