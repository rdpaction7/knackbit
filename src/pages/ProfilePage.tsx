import React, { useEffect, useState } from 'react';
import { Award, Bell, Download, ExternalLink, Eye, LogOut, Shield, ShieldAlert, ShieldCheck, Upload } from 'lucide-react';
import { useAuth } from '@/src/contexts/AuthContext';
import { useToast } from '@/src/components/ui/Toast';
import { DisplaySettingsPanel } from '@/src/components/ui/DisplaySettingsPanel';
import { CertificatePreviewModal } from '@/src/components/certificates/CertificatePreviewCard';
import { GENERATED_IMAGES } from '@/src/lib/constants';
import { formatCertificateDate } from '@/src/lib/certificates';
import { downloadCertificatePdf } from '@/src/lib/certificatePdf';
import { formatFirestoreErrorMessage } from '@/src/lib/firebase';
import { uploadPublicImageToSkillswpa } from '@/src/services/courseFilesService';
import {
  listUserCertificates,
  listUserCourseProgress,
  markNotificationRead,
  updateOwnProfile,
} from '@/src/services/firestoreService';
import type { AppPage } from '@/src/components/layout/TopNav';
import type { Certificate, CourseProgress } from '@/src/types';

interface ProfilePageProps {
  onNavigate: (page: AppPage) => void;
  onOpenAuth: () => void;
}

export function ProfilePage({ onNavigate, onOpenAuth }: ProfilePageProps) {
  const { user, profile, wallet, streak, notifications, isDemo, isAdmin, isOwner, logout, refreshUserData } = useAuth();
  const { showToast } = useToast();

  const [displayName, setDisplayName] = useState('');
  const [username, setUsername] = useState('');
  const [bio, setBio] = useState('');
  const [location, setLocation] = useState('');
  const [avatarUrl, setAvatarUrl] = useState('');
  const [learningGoals, setLearningGoals] = useState('');
  const [interestsText, setInterestsText] = useState('');
  const [skillsOfferedText, setSkillsOfferedText] = useState('');
  const [skillsWantedText, setSkillsWantedText] = useState('');
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [avatarPct, setAvatarPct] = useState(0);
  const [saving, setSaving] = useState(false);

  const [certificates, setCertificates] = useState<Certificate[]>([]);
  const [courseProgressList, setCourseProgressList] = useState<CourseProgress[]>([]);
  const [loadingCerts, setLoadingCerts] = useState(false);
  const [previewCert, setPreviewCert] = useState<Certificate | null>(null);
  const [downloadingCertId, setDownloadingCertId] = useState<string | null>(null);

  useEffect(() => {
    if (profile) {
      setDisplayName(profile.displayName || '');
      setUsername(profile.username || '');
      setBio(profile.bio || '');
      setLocation(profile.location || '');
      setAvatarUrl(profile.avatarUrl || '');
      setLearningGoals(profile.learningGoals || '');
      setInterestsText((profile.interests || []).join(', '));
      setSkillsOfferedText((profile.skillsOffered || []).join(', '));
      setSkillsWantedText((profile.skillsWanted || []).join(', '));
    }
  }, [profile]);

  useEffect(() => {
    if (!user || isDemo) {
      setCertificates([]);
      setCourseProgressList([]);
      return;
    }
    let cancelled = false;
    setLoadingCerts(true);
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
        if (!cancelled) setLoadingCerts(false);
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
      <div className="mx-auto w-full max-w-4xl min-w-0 space-y-6 px-4 py-10 pb-24 sm:px-6 sm:py-14 sm:pb-12">
        <div className="rounded-2xl border border-[#E2D8C8] bg-[#FFFDF9] p-10 text-center">
          <h1 className="font-serif-display text-3xl font-semibold text-[#231B15]">Your SkillSwap Profile</h1>
          <p className="mt-2 text-sm text-[#5E5044]">
            Sign in to customize your profile, persist your offered and wanted skills across devices, and manage notifications.
          </p>
          <button
            type="button"
            onClick={onOpenAuth}
            className="mt-6 rounded-lg bg-[#231B15] px-5 py-2.5 text-sm font-medium text-white hover:bg-[#3A2E25]"
          >
            Sign In
          </button>
        </div>

        <DisplaySettingsPanel onNavigate={onNavigate} />
      </div>
    );
  }

  const splitCommaList = (raw: string) =>
    raw
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await updateOwnProfile(user.uid, {
        username,
        displayName,
        bio,
        location,
        avatarUrl,
        learningGoals,
        interests: splitCommaList(interestsText),
        skillsOffered: splitCommaList(skillsOfferedText),
        skillsWanted: splitCommaList(skillsWantedText),
      });
      await refreshUserData();
      showToast('Profile and skills saved to Firestore.', 'success');
    } catch (err) {
      showToast(formatFirestoreErrorMessage(err, 'Unable to save profile.'), 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="mx-auto w-full max-w-6xl min-w-0 px-4 py-8 pb-24 sm:px-6 sm:pb-12 lg:px-8">
      <div className="flex flex-col justify-between gap-4 border-b border-[#E2D8C8] pb-6 sm:flex-row sm:items-center">
        <div className="flex items-center gap-4">
          <img
            src={avatarUrl || GENERATED_IMAGES.designCraft}
            alt={displayName ? `${displayName} — SkillSwap member avatar` : 'SkillSwap member profile photo'}
            width={64}
            height={64}
            decoding="async"
            referrerPolicy="no-referrer"
            className="h-16 w-16 rounded-full border border-[#E2D8C8] object-cover"
          />
          <div>
            <h1 className="font-serif-display text-3xl font-semibold text-[#231B15]">
              {profile?.displayName || user.displayName || 'Member'}
            </h1>
            <p className="text-xs text-[#5E5044]">
              @{profile?.username || 'member'} · {wallet?.balance ?? 0} SC · {streak?.currentStreak ?? 0}-day streak
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {isAdmin && (
            <button
              type="button"
              onClick={() => onNavigate('admin')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#8C6239]/40 bg-[#F3EDE2] px-3.5 py-2 text-xs font-medium text-[#8C6239] hover:bg-[#EAE1D2]"
            >
              <Shield className="h-3.5 w-3.5" />
              {isOwner ? 'Owner Console' : 'Admin Console'}
            </button>
          )}
          <button
            type="button"
            onClick={() => void logout()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#E2D8C8] px-3.5 py-2 text-xs font-medium text-[#A1452C] hover:bg-[#FDF3EF]"
          >
            <LogOut className="h-3.5 w-3.5" />
            Sign Out
          </button>
        </div>
      </div>

      <div className="mt-8 grid gap-8 lg:grid-cols-12">
        {/* Profile Form */}
        <form
          onSubmit={handleSaveProfile}
          className="space-y-4 rounded-2xl border border-[#E2D8C8] bg-[#FFFDF9] p-6 lg:col-span-7"
        >
          <h2 className="font-serif-display text-xl font-semibold text-[#231B15]">
            Edit Profile &amp; Skills
          </h2>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-medium text-[#5E5044]">Display Name</label>
              <input
                type="text"
                required
                maxLength={80}
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                className="mt-1 w-full rounded-lg border border-[#E2D8C8] bg-[#FAF7F2] px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#5E5044]">Username</label>
              <input
                type="text"
                required
                minLength={2}
                maxLength={40}
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                className="mt-1 w-full rounded-lg border border-[#E2D8C8] bg-[#FAF7F2] px-3 py-2 text-sm"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-medium text-[#5E5044]">Location (optional)</label>
              <input
                type="text"
                maxLength={100}
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                placeholder="e.g. Kyoto, Japan"
                className="mt-1 w-full rounded-lg border border-[#E2D8C8] bg-[#FAF7F2] px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#5E5044]">Profile Photo</label>
              <div className="mt-1 flex items-center gap-3 rounded-lg border border-[#E2D8C8] bg-[#FAF7F2] px-3 py-1.5">
                <img
                  src={avatarUrl || GENERATED_IMAGES.designCraft}
                  alt={displayName ? `${displayName} profile avatar preview` : 'Member profile avatar preview'}
                  referrerPolicy="no-referrer"
                  className="h-7 w-7 shrink-0 rounded-full border border-[#E2D8C8] object-cover"
                />
                <label className="inline-flex flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-md border border-[#E2D8C8] bg-white px-3 py-1 text-xs font-medium text-[#231B15] hover:bg-[#F3EDE2]">
                  <Upload className="h-3.5 w-3.5 text-[#8C6239]" />
                  <span>{uploadingAvatar ? `Uploading ${avatarPct}%` : 'Choose from Gallery'}</span>
                  <input
                    type="file"
                    accept="image/*"
                    disabled={uploadingAvatar}
                    className="hidden"
                    onChange={async (e) => {
                      const file = e.target.files?.[0];
                      e.target.value = '';
                      if (!file) return;
                      setUploadingAvatar(true);
                      setAvatarPct(2);
                      try {
                        const res = await uploadPublicImageToSkillswpa('avatar', file, {
                          onProgress: setAvatarPct,
                        });
                        setAvatarUrl(res.url);
                        showToast('Profile photo uploaded to Skillswpa Releases. Save profile to apply.', 'success');
                      } catch (err) {
                        showToast(err instanceof Error ? err.message : 'Photo upload failed.', 'error');
                      } finally {
                        setUploadingAvatar(false);
                        setAvatarPct(0);
                      }
                    }}
                  />
                </label>
              </div>
              {uploadingAvatar && (
                <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-[#E2D8C8]">
                  <div
                    className="h-full rounded-full bg-[#8C6239] transition-all duration-200"
                    style={{ width: `${avatarPct}%` }}
                  />
                </div>
              )}
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-[#5E5044]">Bio</label>
            <textarea
              rows={3}
              maxLength={600}
              value={bio}
              onChange={(e) => setBio(e.target.value)}
              className="mt-1 w-full rounded-lg border border-[#E2D8C8] bg-[#FAF7F2] px-3 py-2 text-sm"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-[#5E5044]">Learning Goals</label>
            <input
              type="text"
              maxLength={400}
              value={learningGoals}
              onChange={(e) => setLearningGoals(e.target.value)}
              placeholder="What are you working toward over the next few months?"
              className="mt-1 w-full rounded-lg border border-[#E2D8C8] bg-[#FAF7F2] px-3 py-2 text-sm"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-[#5E5044]">
              Skills Offered (comma-separated, up to 15)
            </label>
            <input
              type="text"
              value={skillsOfferedText}
              onChange={(e) => setSkillsOfferedText(e.target.value)}
              placeholder="Typography, TypeScript, Watercolor"
              className="mt-1 w-full rounded-lg border border-[#E2D8C8] bg-[#FAF7F2] px-3 py-2 text-sm"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-[#5E5044]">
              Skills Wanted (comma-separated, up to 15)
            </label>
            <input
              type="text"
              value={skillsWantedText}
              onChange={(e) => setSkillsWantedText(e.target.value)}
              placeholder="Wheel Throwing, Conversational French"
              className="mt-1 w-full rounded-lg border border-[#E2D8C8] bg-[#FAF7F2] px-3 py-2 text-sm"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-[#5E5044]">
              Interests (comma-separated, up to 10)
            </label>
            <input
              type="text"
              value={interestsText}
              onChange={(e) => setInterestsText(e.target.value)}
              placeholder="Bookbinding, Architecture, Acoustic Music"
              className="mt-1 w-full rounded-lg border border-[#E2D8C8] bg-[#FAF7F2] px-3 py-2 text-sm"
            />
          </div>

          <div className="pt-2">
            <button
              type="submit"
              disabled={saving}
              className="rounded-lg bg-[#231B15] px-5 py-2.5 text-sm font-medium text-white hover:bg-[#3A2E25] disabled:opacity-50"
            >
              {saving ? 'Saving...' : 'Save Profile Changes'}
            </button>
          </div>
        </form>

        {/* Right Column: Settings + Notifications */}
        <div className="space-y-6 lg:col-span-5">
          <DisplaySettingsPanel onNavigate={onNavigate} />

          <section className="rounded-2xl border border-[#E2D8C8] bg-[#FFFDF9] p-6">
            <div className="flex items-center justify-between border-b border-[#E2D8C8] pb-4">
              <div className="flex items-center gap-2">
                <Bell className="h-4 w-4 text-[#8C6239]" />
                <h2 className="font-serif-display text-xl font-semibold text-[#231B15]">Notifications</h2>
              </div>
              <span className="font-mono-tabular text-xs text-[#847566]">
                {notifications.filter((n) => !n.read).length} unread
              </span>
            </div>

            <div className="mt-4 space-y-3">
              {notifications.length === 0 ? (
                <p className="py-8 text-center text-sm text-[#5E5044]">No notifications yet.</p>
              ) : (
                notifications.map((n) => (
                  <div
                    key={n.id}
                    className={`rounded-xl border p-3.5 ${
                      n.read ? 'border-[#E2D8C8]/70 bg-[#FAF7F2]/40' : 'border-[#8C6239]/40 bg-[#F3EDE2]/60'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-xs font-semibold text-[#231B15]">{n.title}</p>
                      {!n.read && (
                        <button
                          type="button"
                          onClick={() => void markNotificationRead(n.id)}
                          className="shrink-0 text-[11px] font-medium text-[#8C6239] hover:underline"
                        >
                          Mark read
                        </button>
                      )}
                    </div>
                    <p className="mt-1 text-xs text-[#5E5044]">{n.body}</p>
                  </div>
                ))
              )}
            </div>
          </section>
        </div>
      </div>

      {/* My Certificates Section */}
      <section className="mt-8 rounded-2xl border border-[#E2D8C8] bg-[#FFFDF9] p-6">
        <div className="flex flex-col justify-between gap-3 border-b border-[#E2D8C8] pb-4 sm:flex-row sm:items-center">
          <div>
            <div className="flex items-center gap-2">
              <Award className="h-5 w-5 text-[#8C6239]" />
              <h2 className="font-serif-display text-2xl font-semibold text-[#231B15]">
                My Certificates
              </h2>
              <span className="font-mono-tabular rounded-full bg-[#F3EDE2] px-2.5 py-0.5 text-xs font-semibold text-[#8C6239]">
                {certificates.length}
              </span>
            </div>
            <p className="mt-1 text-xs text-[#5E5044]">
              Automatically issued upon 100% completion of certificate-enabled courses. Preview, download PDF, or share verification links.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => openVerifyRoute()}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-[#E2D8C8] bg-[#FAF7F2] px-3.5 py-2 text-xs font-medium text-[#231B15] hover:bg-[#F3EDE2]"
            >
              <ShieldCheck className="h-3.5 w-3.5 text-[#4E5D42]" />
              Verify a Certificate ID
            </button>
            <button
              type="button"
              onClick={() => onNavigate('courses')}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-[#231B15] px-3.5 py-2 text-xs font-medium text-[#FAF7F2] hover:bg-[#3A2E25]"
            >
              Browse Courses
            </button>
          </div>
        </div>

        {loadingCerts ? (
          <p className="py-10 text-center text-sm text-[#5E5044]">Loading your certificates...</p>
        ) : certificates.length === 0 ? (
          <div className="py-10 text-center">
            <Award className="mx-auto h-9 w-9 text-[#8C6239]/70" />
            <p className="mt-2 font-serif-display text-lg font-semibold text-[#231B15]">
              No certificates earned yet
            </p>
            <p className="mx-auto mt-1 max-w-md text-xs text-[#5E5044]">
              Open any course classroom, complete every lesson in the curriculum, and your verified SkillSwap certificate will appear here automatically.
            </p>
            {courseProgressList.filter((p) => p.completed && !p.certificateId).length > 0 && (
              <p className="mt-3 text-xs font-medium text-[#8C6239]">
                You have completed {courseProgressList.filter((p) => p.completed && !p.certificateId).length} course(s) where certificates are currently disabled by an administrator.
              </p>
            )}
          </div>
        ) : (
          <div className="mt-5 grid grid-cols-1 gap-4 md:grid-cols-2">
            {certificates.map((cert) => (
              <article
                key={cert.id}
                className="flex flex-col justify-between gap-4 rounded-xl border border-[#E2D8C8] bg-[#FAF7F2]/65 p-5"
              >
                <div>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-[#8C6239]">
                      {cert.courseCategory || 'Course Certificate'}
                    </span>
                    {cert.revoked ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-[#FDF3EF] px-2.5 py-0.5 text-[11px] font-semibold text-[#A1452C]">
                        <ShieldAlert className="h-3 w-3" /> Revoked
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 rounded-full bg-[#EEF3EA] px-2.5 py-0.5 text-[11px] font-semibold text-[#4E5D42]">
                        <ShieldCheck className="h-3 w-3" /> Verified
                      </span>
                    )}
                  </div>

                  <h3 className="mt-2 font-serif-display text-xl font-semibold text-[#231B15]">
                    {cert.courseTitle}
                  </h3>
                  <p className="mt-1 text-xs text-[#5E5044]">
                    Awarded to <span className="font-medium text-[#231B15]">{cert.studentName}</span> · Instructor: {cert.creatorName}
                  </p>
                  <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[#5E5044]">
                    <span>Completed: {formatCertificateDate(cert.completionDate)}</span>
                    <span className="font-mono-tabular font-semibold text-[#231B15]">
                      ID: {cert.certificateCode}
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 border-t border-[#E2D8C8]/70 pt-3">
                  <button
                    type="button"
                    onClick={() => setPreviewCert(cert)}
                    className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[#E2D8C8] bg-[#FFFDF9] px-3 py-1.5 text-xs font-medium text-[#231B15] hover:bg-[#F3EDE2]"
                  >
                    <Eye className="h-3.5 w-3.5 text-[#8C6239]" />
                    Preview
                  </button>
                  <button
                    type="button"
                    disabled={downloadingCertId === cert.id}
                    onClick={() => void handleDownloadCertificate(cert)}
                    className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-[#231B15] px-3 py-1.5 text-xs font-medium text-[#FAF7F2] hover:bg-[#3A2E25] disabled:opacity-50"
                  >
                    <Download className="h-3.5 w-3.5" />
                    {downloadingCertId === cert.id ? 'Generating...' : 'Download PDF'}
                  </button>
                  <button
                    type="button"
                    onClick={() => openVerifyRoute(cert.certificateCode)}
                    className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-[#E2D8C8] bg-[#FFFDF9] px-3 py-1.5 text-xs font-medium text-[#5E5044] hover:text-[#231B15]"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    Verify
                  </button>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>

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
