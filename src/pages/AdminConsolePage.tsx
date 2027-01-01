import React, { useEffect, useRef, useState } from 'react';
import { sendEmailVerification } from 'firebase/auth';
import { Check, Clock, Coins, Copy, Eye, List, Minus, Plus, RefreshCw, Server, ShieldAlert, Terminal, Trash2, X } from 'lucide-react';
import { useAuth } from '@/src/contexts/AuthContext';
import { OWNER_EMAIL } from '@/src/lib/constants';
import { useToast } from '@/src/components/ui/Toast';
import { ConfirmDialog } from '@/src/components/ui/ConfirmDialog';
import { CourseClassroomModal } from '@/src/components/courses/CourseClassroomModal';
import { AnnouncementStudio } from '@/src/components/admin/AnnouncementStudio';
import { CertificateManager } from '@/src/components/admin/CertificateManager';
import { executeAdminCommand, getAdminStatus } from '@/src/services/apiService';
import { ADMIN_COMMAND_REFERENCE, type AdminCommandCategory } from '@/src/lib/adminCommands';
import {
  adminDeleteCategory,
  adminListAllCourses,
  adminListAllSkills,
  adminListAuditLogs,
  adminListPendingCourseChanges,
  adminListReports,
  adminResolveReport,
  adminReviewCourseChangeRequest,
  adminSetCourseStatus,
  adminSetSkillStatus,
  adminSetUserAccountStatus,
  adminSubscribePendingCourseChanges,
  adminSubscribePendingCourses,
  adminSyncSuspendedUsersToSupabase,
  adminUpsertCategory,
  deleteCourse,
  invalidateCatalogCache,
  listCategories,
  subscribeToBroadcasts,
  subscribeToVideoServerSetting,
} from '@/src/services/firestoreService';
import { resolveVideoServerLabel } from '@/src/lib/videoServer';
import {
  adminModerateStudyGroupChat,
  getStudyGroupById,
} from '@/src/services/communityService';
import type { AdminAuditLog, Course, CourseChangeRequest, PlatformBroadcast, Report, SkillCategory, SkillListing, StudyGroup, VideoServerSetting } from '@/src/types';

interface ConsoleEntry {
  id: string;
  input: string;
  ok: boolean;
  output: string;
  users?: Array<{
    uid: string;
    email: string;
    displayName: string;
    username: string;
    role: string;
    status: string;
    balance: number;
  }>;
  table?: {
    headers: string[];
    rows: string[][];
  };
  lines?: string[];
}

function formatAdminError(err: unknown, fallback = 'Command error.'): string {
  const raw = err instanceof Error ? err.message : fallback;
  if (raw.startsWith('{') && raw.includes('"error":')) {
    try {
      const parsed = JSON.parse(raw) as { error?: string; path?: string };
      if (parsed.error) {
        return parsed.path ? `${parsed.error} (${parsed.path})` : parsed.error;
      }
    } catch {
      // ignore non-JSON
    }
  }
  return raw;
}

export function AdminConsolePage() {
  const { user, isAdmin, isOwner, refreshUserData } = useAuth();
  const { showToast } = useToast();

  const [serverVerified, setServerVerified] = useState<boolean | null>(null);
  const [serverIsOwner, setServerIsOwner] = useState(false);
  const [tab, setTab] = useState<'console' | 'users' | 'courses' | 'certificates' | 'skills' | 'reports' | 'audit'>('console');

  // Terminal State
  const [commandInput, setCommandInput] = useState('');
  const [history, setHistory] = useState<string[]>([]);
  const [historyIdx, setHistoryIdx] = useState(-1);
  const [consoleLog, setConsoleLog] = useState<ConsoleEntry[]>([]);
  const [runningCmd, setRunningCmd] = useState(false);
  const [refCategory, setRefCategory] = useState<'All' | AdminCommandCategory>('All');
  const [refSearch, setRefSearch] = useState('');

  // Quick Coin Command Form State
  const [quickTarget, setQuickTarget] = useState('#me');
  const [quickAmount, setQuickAmount] = useState('10');
  const [sendingVerify, setSendingVerify] = useState(false);

  // Broadcast Studio State (/broadcast 1.header 2.popup)
  const [broadcastSlots, setBroadcastSlots] = useState<{
    header: PlatformBroadcast | null;
    popup: PlatformBroadcast | null;
  }>({ header: null, popup: null });

  // Storage Backend Switcher State (/serverswitch archive | b2)
  const [videoServer, setVideoServer] = useState<VideoServerSetting | null>(null);
  const [cfWorkerUrlDraft, setCfWorkerUrlDraft] = useState('');

  // Data Tabs State
  const [users, setUsers] = useState<
    Array<{ uid: string; email: string; displayName: string; username: string; role: string; status: string; balance: number }>
  >([]);
  const [userSearch, setUserSearch] = useState('');
  const [syncingSuspended, setSyncingSuspended] = useState(false);
  const [courses, setCourses] = useState<Course[]>([]);
  const [pendingCourses, setPendingCourses] = useState<Course[]>([]);
  const [pendingChanges, setPendingChanges] = useState<CourseChangeRequest[]>([]);
  const [previewModal, setPreviewModal] = useState<{
    course: Course;
    source: 'courses' | 'courseChangeRequests';
    banner: string;
  } | null>(null);
  const prevPendingCountRef = useRef<number | null>(null);
  const prevPendingChangesCountRef = useRef<number | null>(null);
  const [skills, setSkills] = useState<SkillListing[]>([]);
  const [categories, setCategories] = useState<SkillCategory[]>([]);
  const [reports, setReports] = useState<Report[]>([]);
  const [reportedGroups, setReportedGroups] = useState<Record<string, StudyGroup>>({});
  const [busyGroupModId, setBusyGroupModId] = useState<string | null>(null);
  const [auditLogs, setAuditLogs] = useState<AdminAuditLog[]>([]);

  // Category Form
  const [newCatName, setNewCatName] = useState('');
  const [newCatDesc, setNewCatDesc] = useState('');

  // Confirmations
  const [confirmAction, setConfirmAction] = useState<{
    title: string;
    description: string;
    confirmLabel: string;
    run: () => Promise<void>;
  } | null>(null);

  useEffect(() => {
    if (!user) {
      setServerVerified(false);
      setServerIsOwner(false);
      return;
    }
    const ownerEmailMatch = Boolean(user.email && user.email.toLowerCase() === OWNER_EMAIL);
    getAdminStatus()
      .then((res) => {
        setServerVerified(res.isAdmin);
        setServerIsOwner(res.isOwner || ownerEmailMatch);
      })
      .catch(() => {
        setServerVerified(ownerEmailMatch || isAdmin);
        setServerIsOwner(ownerEmailMatch);
      });
  }, [user?.uid, user?.email, isAdmin]);

  const loadModerationData = async () => {
    if (!serverVerified || !user) return;
    if (!user.emailVerified) return;

    try {
      const tokenRes = await user.getIdTokenResult();
      if (!tokenRes.claims.email_verified) {
        await user.getIdToken(true);
      }
    } catch {
      // Proceed cleanly
    }

    const results = await Promise.allSettled([
      executeAdminCommand('/List'),
      adminListAllCourses(),
      adminListPendingCourseChanges(),
      adminListAllSkills(),
      listCategories(),
      adminListReports(),
      adminListAuditLogs(),
    ]);

    const [cmdRes, cListRes, cChangesRes, sListRes, catListRes, rListRes, aListRes] = results;

    if (cmdRes.status === 'fulfilled' && cmdRes.value.users) {
      setUsers(cmdRes.value.users);
    }
    if (cListRes.status === 'fulfilled') setCourses(cListRes.value);
    if (cChangesRes.status === 'fulfilled') setPendingChanges(cChangesRes.value);
    if (sListRes.status === 'fulfilled') setSkills(sListRes.value);
    if (catListRes.status === 'fulfilled') setCategories(catListRes.value);
    if (rListRes.status === 'fulfilled') {
      setReports(rListRes.value);
      const sgIds = Array.from(
        new Set(
          rListRes.value
            .filter((r) => r.targetType === 'study_group')
            .map((r) => r.targetId)
        )
      );
      if (sgIds.length > 0) {
        const fetched = await Promise.all(sgIds.map((gid) => getStudyGroupById(gid)));
        const nextMap: Record<string, StudyGroup> = {};
        fetched.forEach((g) => {
          if (g) nextMap[g.id] = g;
        });
        setReportedGroups(nextMap);
      } else {
        setReportedGroups({});
      }
    }
    if (aListRes.status === 'fulfilled') setAuditLogs(aListRes.value);

    const firstRejected = results.find((r): r is PromiseRejectedResult => r.status === 'rejected');
    if (firstRejected) {
      showToast(formatAdminError(firstRejected.reason, 'Unable to load some admin datasets.'), 'error');
    }
  };

  useEffect(() => {
    if (serverVerified && user?.emailVerified) {
      void loadModerationData();
    }
  }, [serverVerified, user?.emailVerified]);

  useEffect(() => {
    if (!serverVerified) return;
    const unsubPending = adminSubscribePendingCourses((list) => {
      setPendingCourses(list);
      if (prevPendingCountRef.current !== null && list.length > prevPendingCountRef.current) {
        showToast(`New course approval request (${list.length} pending review).`, 'info');
        void adminListAllCourses().then(setCourses).catch(() => {});
      }
      prevPendingCountRef.current = list.length;
    });
    const unsubChanges = adminSubscribePendingCourseChanges((list) => {
      setPendingChanges(list);
      if (prevPendingChangesCountRef.current !== null && list.length > prevPendingChangesCountRef.current) {
        showToast(`New course edit request (${list.length} pending review).`, 'info');
      }
      prevPendingChangesCountRef.current = list.length;
    });
    const unsubBroadcasts = subscribeToBroadcasts((slots) => {
      setBroadcastSlots(slots);
    });
    const unsubVideoServer = subscribeToVideoServerSetting((setting) => {
      setVideoServer(setting);
      if (setting?.cfWorkerBaseUrl) {
        setCfWorkerUrlDraft((prev) => prev || setting.cfWorkerBaseUrl);
      }
    });
    return () => {
      unsubPending();
      unsubChanges();
      unsubBroadcasts();
      unsubVideoServer();
    };
  }, [serverVerified]);

  if (serverVerified === null) {
    return (
      <div className="mx-auto max-w-4xl px-4 py-14 text-center text-sm text-[#5E5044]">
        Verifying administrator authorization...
      </div>
    );
  }

  const effectiveIsOwner = Boolean(
    isOwner || serverIsOwner || (user?.email && user.email.toLowerCase() === OWNER_EMAIL)
  );

  if (!user || !isAdmin || !serverVerified) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-14 text-center sm:px-6">
        <div className="rounded-2xl border border-[#C86D51]/40 bg-[#FDF3EF] p-10">
          <ShieldAlert className="mx-auto h-8 w-8 text-[#A1452C]" />
          <h1 className="mt-3 font-serif-display text-2xl font-semibold text-[#7B321C]">
            Administrator Access Required
          </h1>
          <p className="mt-2 text-sm text-[#7B321C]/85">
            This console is restricted to the Owner ({OWNER_EMAIL}) and promoted Administrators.
          </p>
        </div>
      </div>
    );
  }

  const runParsedCommand = async (rawCmd: string) => {
    const cmd = rawCmd.trim();
    if (!cmd || runningCmd) return;
    setRunningCmd(true);
    setHistory((prev) => [cmd, ...prev.slice(0, 29)]);
    setHistoryIdx(-1);

    try {
      const res = await executeAdminCommand(cmd);
      setConsoleLog((prev) => [
        ...prev,
        {
          id: `${Date.now()}`,
          input: cmd,
          ok: true,
          output: res.message,
          users: res.users,
          table: res.table,
          lines: res.lines,
        },
      ]);
      if (res.users) setUsers(res.users);

      const scopes = res.refreshScopes || [];
      const didMutate = scopes.length > 0 || Boolean(res.auditId) || res.action === 'givem' || res.action === 'takem';
      if (scopes.includes('wallet') || res.action === 'givem' || res.action === 'takem') {
        await refreshUserData();
      }
      if (didMutate) {
        showToast(res.message, 'success');
        const tasks: Promise<unknown>[] = [];
        if ((scopes.includes('users') || res.action === 'givem' || res.action === 'takem') && !res.users) {
          tasks.push(
            executeAdminCommand('/List')
              .then((r) => {
                if (r.users) setUsers(r.users);
              })
              .catch(() => {})
          );
        }
        if (scopes.includes('courses')) {
          invalidateCatalogCache('courses');
          tasks.push(adminListAllCourses().then(setCourses).catch(() => {}));
        }
        if (scopes.includes('skills')) {
          invalidateCatalogCache('skills');
          tasks.push(adminListAllSkills().then(setSkills).catch(() => {}));
        }
        if (scopes.includes('reports')) {
          tasks.push(adminListReports().then(setReports).catch(() => {}));
        }
        if (scopes.includes('categories')) {
          tasks.push(listCategories().then(setCategories).catch(() => {}));
        }
        if (scopes.includes('audit') || res.auditId || res.action === 'givem' || res.action === 'takem') {
          tasks.push(adminListAuditLogs().then(setAuditLogs).catch(() => {}));
        }
        await Promise.all(tasks);
      }
    } catch (err) {
      const msg = formatAdminError(err, 'Command error.');
      showToast(msg, 'error');
      setConsoleLog((prev) => [
        ...prev,
        {
          id: `${Date.now()}`,
          input: cmd,
          ok: false,
          output: msg,
        },
      ]);
    } finally {
      setRunningCmd(false);
    }
  };

  const handleRunCommand = async (e: React.FormEvent) => {
    e.preventDefault();
    const cmd = commandInput.trim();
    if (!cmd || runningCmd) return;
    setCommandInput('');
    await runParsedCommand(cmd);
  };

  const handleQuickCoinAction = async (mode: 'givem' | 'takem') => {
    const targetClean = quickTarget.trim().replace(/^[#@]+/, '');
    const amt = Number(quickAmount.trim());
    if (!targetClean) {
      showToast('Enter a target (#me, username, email, or UID).', 'error');
      return;
    }
    if (!Number.isInteger(amt) || amt <= 0 || amt > 100000) {
      showToast('Amount must be a whole number between 1 and 100,000.', 'error');
      return;
    }
    const cmd = mode === 'givem' ? `/Givem #${targetClean} #${amt}` : `/Takem #${targetClean} #${amt}`;
    await runParsedCommand(cmd);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowUp' && history.length > 0) {
      e.preventDefault();
      const nextIdx = Math.min(historyIdx + 1, history.length - 1);
      setHistoryIdx(nextIdx);
      setCommandInput(history[nextIdx]);
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (historyIdx <= 0) {
        setHistoryIdx(-1);
        setCommandInput('');
      } else {
        const nextIdx = historyIdx - 1;
        setHistoryIdx(nextIdx);
        setCommandInput(history[nextIdx]);
      }
    }
  };

  const filteredUsers = users.filter((u) => {
    const q = userSearch.trim().toLowerCase();
    return (
      !q ||
      u.email.toLowerCase().includes(q) ||
      u.displayName.toLowerCase().includes(q) ||
      u.username.toLowerCase().includes(q) ||
      u.uid.toLowerCase().includes(q)
    );
  });

  const commandCategories: Array<'All' | AdminCommandCategory> = [
    'All',
    'Users & Profiles',
    'SkillCoins & Wallets',
    'Streaks',
    'Courses & Skills',
    'Platform & Moderation',
  ];

  const visibleCommands = ADMIN_COMMAND_REFERENCE.filter(
    (docItem) => effectiveIsOwner || !docItem.ownerOnly
  );

  const filteredCommandDocs = visibleCommands.filter((docItem) => {
    const matchesCat = refCategory === 'All' || docItem.category === refCategory;
    const q = refSearch.trim().toLowerCase();
    const matchesQ =
      !q ||
      docItem.command.toLowerCase().includes(q) ||
      docItem.usage.toLowerCase().includes(q) ||
      docItem.description.toLowerCase().includes(q);
    return matchesCat && matchesQ;
  });

  return (
    <div className="mx-auto w-full max-w-7xl min-w-0 px-4 py-8 pb-24 sm:px-6 md:pb-12 lg:px-8">
      <header className="border-b border-[var(--lg-border)]">
        <div className="pb-5">
          <p className="text-xs font-medium text-[var(--brand-mint-ink)]">
            {effectiveIsOwner ? 'Owner' : 'Admin'} · {user.email}
          </p>
          <h1
            className="mt-1.5 font-serif-display font-semibold leading-[1.06] tracking-[-0.035em] text-[var(--text-espresso)]"
            style={{ fontSize: 'clamp(2rem, 4vw, 2.75rem)' }}
          >
            {effectiveIsOwner ? 'Owner & Admin Console' : 'Admin Console'}
          </h1>
        </div>

        <nav
          aria-label="Admin sections"
          className="flex items-center gap-6 overflow-x-auto"
        >
          {(
            [
              { id: 'console', label: 'Console' },
              { id: 'users', label: `Users (${users.length})` },
              {
                id: 'courses',
                label: `Courses (${courses.length}${
                  pendingCourses.length + pendingChanges.length > 0
                    ? ` · ${pendingCourses.length + pendingChanges.length} pending`
                    : ''
                })`,
              },
              { id: 'certificates', label: 'Certificates' },
              { id: 'skills', label: 'Skills & Categories' },
              { id: 'reports', label: `Reports (${reports.filter((r) => r.status === 'open').length})` },
              { id: 'audit', label: 'Audit Logs' },
            ] as const
          ).map((t) => {
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={`relative shrink-0 whitespace-nowrap pb-3 text-sm font-medium transition-colors ${
                  active
                    ? 'text-[var(--text-espresso)]'
                    : 'text-[var(--text-muted)] hover:text-[var(--text-espresso)]'
                }`}
              >
                {t.label}
                {active && (
                  <span className="absolute bottom-0 left-0 right-0 h-[2.5px] rounded-full bg-[#00D68F]" />
                )}
              </button>
            );
          })}
        </nav>
      </header>

      {!user.emailVerified && (
        <div className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#C86D51]/40 bg-[#FDF3EF] px-4 py-3 text-xs text-[#7B321C]">
          <div>
            <p className="font-semibold">Email Verification Needed for Firestore Admin Rules</p>
            <p className="mt-0.5 text-[#7B321C]/85">
              You signed in with Email/Password. Verify your email or sign in via Google ({user.email}) so Firestore rules accept admin writes.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={sendingVerify}
              onClick={async () => {
                setSendingVerify(true);
                try {
                  await sendEmailVerification(user);
                  showToast('Verification email sent. Check your inbox.', 'success');
                } catch (err) {
                  showToast(err instanceof Error ? err.message : 'Could not send verification email.', 'error');
                } finally {
                  setSendingVerify(false);
                }
              }}
              className="rounded-full bg-[var(--lg-cta-bg)] px-4 py-1.5 text-xs font-semibold text-[var(--lg-cta-text)] hover:bg-[var(--lg-cta-hover)] disabled:opacity-50"
            >
              {sendingVerify ? 'Sending...' : 'Send Verification Email'}
            </button>
            <button
              type="button"
              onClick={async () => {
                await user.reload();
                await user.getIdToken(true);
                await refreshUserData();
                await loadModerationData();
                showToast(
                  user.emailVerified ? 'Email verified! Admin rules active.' : 'Still awaiting verification.',
                  user.emailVerified ? 'success' : 'info'
                );
              }}
              className="inline-flex items-center gap-1 rounded-full border border-[var(--lg-danger-border)] bg-[var(--lg-surface)] px-4 py-1.5 text-xs font-medium text-[var(--lg-danger-text)]"
            >
              <RefreshCw className="h-3.5 w-3.5" /> Refresh Status
            </button>
          </div>
        </div>
      )}

      {/* Live Pending Course & Edit Approval Requests Alert */}
      {(pendingCourses.length > 0 || pendingChanges.length > 0) && (
        <div className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#8C6239]/40 bg-[#F3EDE2] px-4 py-3 text-xs text-[#231B15]">
          <div className="flex min-w-0 items-start gap-2.5 sm:items-center">
            <Clock className="mt-0.5 h-4 w-4 shrink-0 text-[#8C6239] sm:mt-0" />
            <div className="min-w-0">
              <p className="font-semibold text-[#231B15]">
                {pendingCourses.length + pendingChanges.length} Course Request{pendingCourses.length + pendingChanges.length === 1 ? '' : 's'} Waiting Review
                {pendingCourses.length > 0 && pendingChanges.length > 0
                  ? ` (${pendingCourses.length} new · ${pendingChanges.length} change${pendingChanges.length === 1 ? '' : 's'})`
                  : ''}
              </p>
              <p className="mt-0.5 truncate text-[#5E5044]">
                {[
                  ...pendingCourses.map((pc) => `New: "${pc.title}" by ${pc.creatorName}`),
                  ...pendingChanges.map((ch) => `Edit: "${ch.title}" by ${ch.creatorName}`),
                ].join(' · ')}
              </p>
            </div>
          </div>
          {tab !== 'courses' && (
            <button
              type="button"
              onClick={() => setTab('courses')}
              className="shrink-0 whitespace-nowrap rounded-full bg-[var(--lg-cta-bg)] px-4 py-1.5 text-xs font-semibold text-[var(--lg-cta-text)] hover:bg-[var(--lg-cta-hover)]"
            >
              Review Requests
            </button>
          )}
        </div>
      )}

      {/* Command Console Tab */}
      {tab === 'console' && (
        <div className="mt-6 grid min-w-0 w-full gap-6 lg:grid-cols-12">
          <div className="min-w-0 w-full space-y-4 lg:col-span-8">
            {/* Quick Give / Take / List Bar */}
            <div className="w-full min-w-0 rounded-2xl border border-[#E2D8C8] bg-[#FFFDF9] p-4">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E2D8C8]/70 pb-3">
                <div className="flex min-w-0 items-center gap-2 text-sm font-semibold text-[#231B15]">
                  <Coins className="h-4 w-4 shrink-0 text-[#8C6239]" />
                  <span className="truncate">Quick Coin &amp; Admin Shortcuts</span>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    disabled={runningCmd}
                    onClick={() => void runParsedCommand('/List')}
                    className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-[#E2D8C8] bg-[#FAF7F2] px-2.5 py-1.5 text-xs font-medium text-[#231B15] hover:bg-[#F3EDE2] disabled:opacity-50"
                  >
                    <List className="h-3.5 w-3.5 text-[#8C6239]" /> /List
                  </button>
                  <button
                    type="button"
                    disabled={runningCmd}
                    onClick={() => void runParsedCommand('/stats')}
                    className="inline-flex shrink-0 items-center rounded-lg border border-[#E2D8C8] bg-[#FAF7F2] px-2.5 py-1.5 text-xs font-medium text-[#231B15] hover:bg-[#F3EDE2] disabled:opacity-50"
                  >
                    /Stats
                  </button>
                  <button
                    type="button"
                    disabled={runningCmd}
                    onClick={() => void runParsedCommand('/courses')}
                    className="inline-flex shrink-0 items-center rounded-lg border border-[#E2D8C8] bg-[#FAF7F2] px-2.5 py-1.5 text-xs font-medium text-[#231B15] hover:bg-[#F3EDE2] disabled:opacity-50"
                  >
                    /Courses
                  </button>
                  <button
                    type="button"
                    disabled={runningCmd}
                    onClick={() => void runParsedCommand('/help')}
                    className="inline-flex shrink-0 items-center rounded-lg border border-[#E2D8C8] bg-[#FAF7F2] px-2.5 py-1.5 text-xs font-medium text-[#231B15] hover:bg-[#F3EDE2] disabled:opacity-50"
                  >
                    /Help
                  </button>
                </div>
              </div>

              <div className="mt-3 grid min-w-0 gap-2.5 sm:grid-cols-12">
                <div className="min-w-0 sm:col-span-5">
                  <label className="block text-[11px] font-medium text-[#5E5044]">
                    Target (#me, username, email, or UID)
                  </label>
                  <input
                    type="text"
                    list="admin-user-targets"
                    value={quickTarget}
                    onChange={(e) => setQuickTarget(e.target.value)}
                    placeholder="#me or user@example.com"
                    className="mt-1 w-full min-w-0 rounded-lg border border-[#E2D8C8] bg-[#FAF7F2] px-3 py-1.5 text-xs text-[#231B15] focus:border-[#8C6239] focus:outline-none"
                  />
                  <datalist id="admin-user-targets">
                    <option value="#me">Current Admin (#me)</option>
                    {users.map((u) => (
                      <option key={u.uid} value={`#${u.email}`}>
                        {u.displayName} (@{u.username}) · {u.balance} SC
                      </option>
                    ))}
                  </datalist>
                </div>

                <div className="min-w-0 sm:col-span-3">
                  <label className="block text-[11px] font-medium text-[#5E5044]">SkillCoins Amount</label>
                  <input
                    type="number"
                    min={1}
                    max={100000}
                    value={quickAmount}
                    onChange={(e) => setQuickAmount(e.target.value)}
                    className="font-mono-tabular mt-1 w-full min-w-0 rounded-lg border border-[#E2D8C8] bg-[#FAF7F2] px-3 py-1.5 text-xs text-[#231B15] focus:border-[#8C6239] focus:outline-none"
                  />
                </div>

                <div className="flex min-w-0 items-end gap-2 sm:col-span-4">
                  <button
                    type="button"
                    disabled={runningCmd}
                    onClick={() => void handleQuickCoinAction('givem')}
                    className="inline-flex min-h-[38px] flex-1 items-center justify-center gap-1 rounded-lg bg-[#4E5D42] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#3F4D34] disabled:opacity-50"
                  >
                    <Plus className="h-3.5 w-3.5" /> Give Coins
                  </button>
                  <button
                    type="button"
                    disabled={runningCmd}
                    onClick={() => void handleQuickCoinAction('takem')}
                    className="inline-flex min-h-[38px] flex-1 items-center justify-center gap-1 rounded-lg bg-[#A1452C] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#863621] disabled:opacity-50"
                  >
                    <Minus className="h-3.5 w-3.5" /> Take Coins
                  </button>
                </div>
              </div>
            </div>

            {/* Storage Backend Switcher (/serverswitch archive | b2 & /servertest) */}
            <div className="w-full min-w-0 rounded-2xl border border-[#E2D8C8] bg-[#FFFDF9] p-4">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E2D8C8]/70 pb-3">
                <div className="flex min-w-0 items-center gap-2 text-sm font-semibold text-[#231B15]">
                  <Server className="h-4 w-4 shrink-0 text-[#8C6239]" />
                  <span className="truncate">Storage Backend (All Files &amp; Videos)</span>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={`rounded-md px-2 py-0.5 text-[11px] font-semibold ${
                      videoServer?.provider === 'b2'
                        ? 'bg-[#F3EDE2] text-[#6B4A2B]'
                        : 'bg-[#EEF2EB] text-[#3F4D34]'
                    }`}
                  >
                    Active: {resolveVideoServerLabel(videoServer)}
                  </span>
                  <button
                    type="button"
                    disabled={runningCmd}
                    onClick={() => void runParsedCommand('/servertest')}
                    className="inline-flex shrink-0 items-center rounded-lg border border-[#8C6239]/35 bg-[#F6EFE4] px-2.5 py-1 text-xs font-medium text-[#6B4A2B] hover:bg-[#EFE5D6] disabled:opacity-50"
                  >
                    /servertest
                  </button>
                  <button
                    type="button"
                    disabled={runningCmd}
                    onClick={() => void runParsedCommand('/serverswitch status')}
                    className="inline-flex shrink-0 items-center rounded-lg border border-[#E2D8C8] bg-[#FAF7F2] px-2.5 py-1 text-xs font-medium text-[#231B15] hover:bg-[#F3EDE2] disabled:opacity-50"
                  >
                    Status
                  </button>
                </div>
              </div>

              <div className="mt-3 grid min-w-0 gap-2.5 sm:grid-cols-12">
                <div className="min-w-0 sm:col-span-8">
                  <label className="block text-[11px] font-medium text-[#5E5044]">
                    Cloudflare Worker Proxy URL (HTTPS)
                  </label>
                  <input
                    type="url"
                    value={cfWorkerUrlDraft}
                    onChange={(e) => setCfWorkerUrlDraft(e.target.value)}
                    placeholder="https://nameless-bar-9553.tanishqlalwani1.workers.dev"
                    className="mt-1 w-full min-w-0 rounded-lg border border-[#E2D8C8] bg-[#FAF7F2] px-3 py-1.5 text-xs text-[#231B15] focus:border-[#8C6239] focus:outline-none"
                  />
                </div>
                <div className="flex min-w-0 items-end gap-2 sm:col-span-4">
                  <button
                    type="button"
                    disabled={runningCmd || !cfWorkerUrlDraft.trim()}
                    onClick={() => {
                      const cleanUrl = cfWorkerUrlDraft.trim().replace(/\/+$/, '');
                      void runParsedCommand(`/serverswitch archive ${cleanUrl}`);
                    }}
                    className="inline-flex min-h-[38px] flex-1 items-center justify-center rounded-lg bg-[#4E5D42] px-2.5 py-1.5 text-xs font-medium text-white hover:bg-[#3F4D34] disabled:opacity-50"
                  >
                    Use Archive
                  </button>
                  <button
                    type="button"
                    disabled={runningCmd}
                    onClick={() => void runParsedCommand('/serverswitch b2')}
                    className="inline-flex min-h-[38px] flex-1 items-center justify-center rounded-lg border border-[#D8CBB8] bg-[#FAF7F2] px-2.5 py-1.5 text-xs font-medium text-[#231B15] hover:bg-[#F3EDE2] disabled:opacity-50"
                  >
                    Use B2
                  </button>
                </div>
              </div>
              <p className="mt-2 font-mono-tabular text-[11px] text-[#7A6B5C]">
                CLI: /serverswitch archive https://your-worker.workers.dev · /serverswitch b2 · /servertest
              </p>
            </div>

            {/* SML & Text Broadcast Studio (/broadcast with 1. Header Top Box & 2. Popup After Credits) */}
            <AnnouncementStudio
              broadcastSlots={broadcastSlots}
              onRunCommand={runParsedCommand}
              runningCmd={runningCmd}
              onRefreshAudit={() => void adminListAuditLogs().then(setAuditLogs).catch(() => {})}
            />

            <div className="w-full max-w-full min-w-0 rounded-2xl border border-[#231B15] bg-[#1E1813] p-3.5 sm:p-5 text-[#FAF7F2] overflow-hidden">
              <div className="flex items-center justify-between border-b border-white/10 pb-3">
                <div className="flex min-w-0 items-center gap-2 text-xs font-medium text-[#D8CBB8]">
                  <Terminal className="h-4 w-4 shrink-0 text-[#C69C6D]" />
                  <span className="truncate">SkillSwap Admin Terminal</span>
                </div>
                <button
                  type="button"
                  onClick={() => setConsoleLog([])}
                  className="shrink-0 text-[11px] text-[#D8CBB8]/70 hover:text-white"
                >
                  Clear Output
                </button>
              </div>

              <div className="mt-4 h-80 w-full max-w-full min-w-0 overflow-y-auto overflow-x-hidden space-y-3 font-mono-tabular text-xs">
                {consoleLog.length === 0 ? (
                  <p className="text-[#D8CBB8]/65">
                    Ready — {visibleCommands.length} commands active ({effectiveIsOwner ? 'Owner rank: includes /rankup & /rankdown' : 'Admin rank'}). Try /help, /stats, /List, or /Givem #me #10. Use Up/Down arrows for history.
                  </p>
                ) : (
                  consoleLog.map((entry) => (
                    <div key={entry.id} className="w-full max-w-full min-w-0 space-y-1.5 border-b border-white/5 pb-3">
                      <div className="text-[#C69C6D] break-all">&gt; {entry.input}</div>
                      <div className={`break-words ${entry.ok ? 'text-[#E5DEC9]' : 'text-[#F29D87]'}`}>{entry.output}</div>

                      {entry.lines && entry.lines.length > 0 && (
                        <div className="mt-2 w-full max-w-full min-w-0 space-y-1 rounded-lg border border-white/10 bg-black/35 p-2.5 text-[11px] text-[#E5DEC9]/90">
                          {entry.lines.map((line, idx) => (
                            <p key={idx} className="break-words leading-relaxed">
                              {line}
                            </p>
                          ))}
                        </div>
                      )}

                      {entry.table && entry.table.rows.length > 0 && (
                        <div className="mt-2 w-full max-w-full min-w-0">
                          {/* Mobile stacked rows for generic admin tables */}
                          <div className="space-y-2 sm:hidden w-full max-w-full">
                            {entry.table.rows.map((row, rIdx) => (
                              <div
                                key={rIdx}
                                className="w-full max-w-full rounded-lg border border-white/10 bg-black/40 p-2.5 text-[11px] space-y-1"
                              >
                                {row.map((cell, cIdx) => (
                                  <div key={cIdx} className="flex items-start justify-between gap-2">
                                    <span className="shrink-0 text-[#C69C6D]">
                                      {entry.table!.headers[cIdx] || `Col ${cIdx + 1}`}:
                                    </span>
                                    <span className="min-w-0 break-words text-right text-[#E5DEC9]">{cell}</span>
                                  </div>
                                ))}
                              </div>
                            ))}
                          </div>

                          {/* Desktop Table */}
                          <div className="hidden sm:block w-full max-w-full overflow-x-auto rounded border border-white/10 bg-black/25 p-2">
                            <table className="w-full text-left text-[11px]">
                              <thead>
                                <tr className="border-b border-white/10 text-[#C69C6D]">
                                  {entry.table.headers.map((h, i) => (
                                    <th key={i} className="py-1 pr-3 whitespace-nowrap">
                                      {h}
                                    </th>
                                  ))}
                                </tr>
                              </thead>
                              <tbody>
                                {entry.table.rows.map((row, rIdx) => (
                                  <tr key={rIdx} className="border-b border-white/5">
                                    {row.map((cell, cIdx) => (
                                      <td key={cIdx} className="py-1 pr-3 align-top break-words">
                                        {cell}
                                      </td>
                                    ))}
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        </div>
                      )}

                      {entry.users && entry.users.length > 0 && (
                        <div className="mt-2 w-full max-w-full min-w-0">
                          {/* Mobile Stacked Responsive Cards for /List (zero horizontal blowout) */}
                          <div className="space-y-2 sm:hidden w-full max-w-full">
                            {entry.users.map((u) => (
                              <div
                                key={u.uid}
                                className="w-full max-w-full rounded-lg border border-white/10 bg-black/40 p-2.5 text-[11px] font-mono"
                              >
                                <div className="flex items-center justify-between gap-2">
                                  <span className="truncate font-semibold text-white">@{u.username}</span>
                                  <span className="shrink-0 font-bold text-[#8ED9A4]">{u.balance} SC</span>
                                </div>
                                <p className="mt-1 truncate text-[10px] text-[#D8CBB8]">{u.email}</p>
                                <div className="mt-1.5 flex items-center justify-between text-[10px] text-white/50">
                                  <span>UID: {u.uid.slice(0, 10)}…</span>
                                  <div className="flex items-center gap-1">
                                    <span className="rounded bg-[#8C6239]/40 px-1.5 py-0.5 capitalize text-[#E5DEC9]">
                                      {u.role}
                                    </span>
                                    <span className="rounded bg-white/10 px-1.5 py-0.5 capitalize text-[#E5DEC9]">
                                      {u.status}
                                    </span>
                                  </div>
                                </div>
                                <div className="mt-2 flex flex-wrap items-center gap-1.5 border-t border-white/5 pt-1.5">
                                  <button
                                    type="button"
                                    disabled={runningCmd}
                                    onClick={() => void runParsedCommand(`/Givem #${u.uid} #10`)}
                                    className="flex-1 rounded bg-[#4E5D42]/80 py-1 text-center text-[10px] font-medium text-white hover:bg-[#4E5D42] disabled:opacity-50"
                                  >
                                    +10 SC
                                  </button>
                                  <button
                                    type="button"
                                    disabled={runningCmd}
                                    onClick={() => void runParsedCommand(`/Takem #${u.uid} #10`)}
                                    className="flex-1 rounded bg-[#A1452C]/80 py-1 text-center text-[10px] font-medium text-white hover:bg-[#A1452C] disabled:opacity-50"
                                  >
                                    -10 SC
                                  </button>
                                  {effectiveIsOwner && u.role !== 'owner' && (
                                    <button
                                      type="button"
                                      disabled={runningCmd}
                                      onClick={() =>
                                        void runParsedCommand(
                                          u.role === 'admin' ? `/rankdown #${u.uid}` : `/rankup #${u.uid}`
                                        )
                                      }
                                      className="flex-1 rounded bg-[#8C6239]/90 py-1 text-center text-[10px] font-medium text-white hover:bg-[#8C6239] disabled:opacity-50"
                                    >
                                      {u.role === 'admin' ? 'Rank Down' : 'Rank Up'}
                                    </button>
                                  )}
                                </div>
                              </div>
                            ))}
                          </div>

                          {/* Desktop Table View */}
                          <div className="hidden sm:block w-full max-w-full overflow-x-auto rounded border border-white/10 bg-black/25 p-2">
                            <table className="w-full text-left text-[11px]">
                              <thead>
                                <tr className="border-b border-white/10 text-[#C69C6D]">
                                  <th className="py-1 pr-3">UID</th>
                                  <th className="py-1 pr-3">Email</th>
                                  <th className="py-1 pr-3">Username</th>
                                  <th className="py-1 pr-3">Rank</th>
                                  <th className="py-1 pr-3">Status</th>
                                  <th className="py-1 text-right">Balance</th>
                                </tr>
                              </thead>
                              <tbody>
                                {entry.users.map((u) => (
                                  <tr key={u.uid} className="border-b border-white/5">
                                    <td className="py-1 pr-3 font-mono">{u.uid.slice(0, 12)}…</td>
                                    <td className="py-1 pr-3">{u.email}</td>
                                    <td className="py-1 pr-3">@{u.username}</td>
                                    <td className="py-1 pr-3 capitalize text-[#C69C6D]">{u.role}</td>
                                    <td className="py-1 pr-3 capitalize">{u.status}</td>
                                    <td className="py-1 text-right font-semibold text-[#8ED9A4]">{u.balance} SC</td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        </div>
                      )}
                    </div>
                  ))
                )}
              </div>

              <form onSubmit={handleRunCommand} className="mt-4 flex w-full max-w-full min-w-0 gap-2 border-t border-white/10 pt-3">
                <input
                  type="text"
                  value={commandInput}
                  onChange={(e) => setCommandInput(e.target.value)}
                  onKeyDown={handleKeyDown}
                  placeholder="Command (e.g. /help, /list, /stats, /givem #me 10)"
                  className="font-mono-tabular min-w-0 flex-1 rounded-lg border border-white/15 bg-black/30 px-3 py-2 text-xs text-white placeholder:text-white/35 focus:border-[#C69C6D] focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={runningCmd}
                  className="shrink-0 min-h-[38px] rounded-lg bg-[#8C6239] px-3.5 sm:px-4 py-2 text-xs font-medium text-white hover:bg-[#A07244] disabled:opacity-50"
                >
                  {runningCmd ? 'Running...' : 'Execute'}
                </button>
              </form>
            </div>
          </div>

          <aside className="w-full max-w-full min-w-0 rounded-2xl border border-[#E2D8C8] bg-[#FFFDF9] p-5 sm:p-6 lg:col-span-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-serif-display text-xl font-semibold text-[#231B15]">Command Reference</h2>
              <span className="font-mono-tabular rounded-md bg-[#F3EDE2] px-2 py-0.5 text-[11px] font-semibold text-[#8C6239]">
                {visibleCommands.length} commands
              </span>
            </div>
            <p className="mt-1 text-xs text-[#5E5044]">
              Verified as{' '}
              <span className="font-medium text-[#231B15]">
                {effectiveIsOwner ? 'Owner' : 'Admin'} ({user.email})
              </span>
              . Tap any command below to load its example into the terminal.
            </p>

            <input
              type="search"
              value={refSearch}
              onChange={(e) => setRefSearch(e.target.value)}
              placeholder="Search commands (e.g. rankup, broadcast, xp)..."
              className="mt-3 w-full rounded-lg border border-[#E2D8C8] bg-[#FAF7F2] px-3 py-1.5 text-xs text-[#231B15] focus:border-[#8C6239] focus:outline-none"
            />

            <div className="mt-2.5 flex flex-wrap gap-1.5">
              {commandCategories.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setRefCategory(cat)}
                  className={`rounded-md px-2 py-1 text-[11px] font-medium transition-colors ${
                    refCategory === cat
                      ? 'bg-[#231B15] text-white'
                      : 'border border-[#E2D8C8] bg-[#FAF7F2] text-[#5E5044] hover:text-[#231B15]'
                  }`}
                >
                  {cat === 'All' ? `All (${visibleCommands.length})` : cat.split(' & ')[0]}
                </button>
              ))}
            </div>

            <div className="mt-3 max-h-[460px] space-y-2 overflow-y-auto pr-1 font-mono-tabular text-xs">
              {filteredCommandDocs.map((docItem) => (
                <button
                  key={docItem.command}
                  type="button"
                  onClick={() => setCommandInput(docItem.example)}
                  className="block w-full rounded-lg border border-[#E2D8C8]/70 bg-[#FAF7F2] p-2.5 text-left transition-colors hover:border-[#8C6239]/50 hover:bg-[#F3EDE2]"
                >
                  <div className="flex items-start justify-between gap-2">
                    <p className="font-semibold text-[#231B15] break-all">{docItem.usage}</p>
                    <span className="shrink-0 font-sans text-[10px] text-[#8C6239]">
                      {docItem.ownerOnly ? 'Owner' : docItem.category.split(' ')[0]}
                    </span>
                  </div>
                  <p className="mt-0.5 font-sans text-[11px] text-[#5E5044]">{docItem.description}</p>
                </button>
              ))}
              {filteredCommandDocs.length === 0 && (
                <p className="py-4 text-center font-sans text-xs text-[#847566]">No commands matched your filter.</p>
              )}
            </div>
          </aside>
        </div>
      )}

      {/* Users Tab */}
      {tab === 'users' && (
        <div className="mt-6 rounded-2xl border border-[#E2D8C8] bg-[#FFFDF9] p-5 sm:p-6">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="font-serif-display text-xl font-semibold text-[#231B15]">Registered Users</h2>
              <p className="mt-0.5 text-xs text-[#847566]">
                {users.filter((u) => u.status === 'suspended').length} suspended ·{' '}
                {users.length} total
              </p>
            </div>
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <button
                type="button"
                disabled={syncingSuspended}
                onClick={() => {
                  setSyncingSuspended(true);
                  void adminSyncSuspendedUsersToSupabase()
                    .then((res) => {
                      if (res.synced) {
                        showToast(
                          `Saved ${res.count} suspended user(s) to Supabase.`,
                          'success'
                        );
                      } else {
                        showToast(res.error || res.reason || 'Supabase sync skipped.', 'error');
                      }
                    })
                    .catch((err) => {
                      showToast(
                        err instanceof Error ? err.message : 'Unable to sync suspended users list.',
                        'error'
                      );
                    })
                    .finally(() => setSyncingSuspended(false));
                }}
                className="inline-flex min-h-[38px] items-center justify-center rounded-lg border border-[#E2D8C8] bg-[#FAF7F2] px-3 py-1.5 text-xs font-medium text-[#231B15] transition-colors hover:bg-[#F3EDE2] disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                {syncingSuspended ? 'Syncing Supabase...' : 'Sync Suspended to Supabase'}
              </button>
              <input
                type="search"
                value={userSearch}
                onChange={(e) => setUserSearch(e.target.value)}
                placeholder="Search email, name, or UID..."
                className="min-h-[38px] w-full rounded-lg border border-[#E2D8C8] bg-[#FAF7F2] px-3 py-1.5 text-xs sm:w-64"
              />
            </div>
          </div>

          {/* Mobile Stacked Cards */}
          <div className="mt-4 divide-y divide-[#E2D8C8]/70 sm:hidden">
            {filteredUsers.map((u) => (
              <div key={u.uid} className="space-y-2.5 py-3.5 first:pt-1 last:pb-1">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-[#231B15]">{u.displayName}</p>
                    <p className="truncate text-xs text-[#5E5044]">{u.email}</p>
                    <p className="font-mono-tabular text-[11px] text-[#847566]">
                      @{u.username} · <span className="capitalize font-semibold text-[#231B15]">{u.role}</span> ·{' '}
                      <span className="capitalize text-[#8C6239]">{u.status}</span>
                    </p>
                  </div>
                  <span className="font-mono-tabular shrink-0 text-sm font-semibold text-[#231B15]">
                    {u.balance} SC
                  </span>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={runningCmd}
                    onClick={() => void runParsedCommand(`/Givem #${u.uid} #10`)}
                    className="rounded-lg border border-[#4E5D42]/40 bg-[#F4F7F1] px-3 py-1.5 text-xs font-medium text-[#3F4D34] hover:bg-[#E7EFE0] disabled:opacity-50"
                  >
                    +10 SC
                  </button>
                  <button
                    type="button"
                    disabled={runningCmd}
                    onClick={() => void runParsedCommand(`/Takem #${u.uid} #10`)}
                    className="rounded-lg border border-[#C86D51]/40 bg-[#FDF3EF] px-3 py-1.5 text-xs font-medium text-[#A1452C] hover:bg-[#F9E3DA] disabled:opacity-50"
                  >
                    -10 SC
                  </button>
                  {effectiveIsOwner && u.role !== 'owner' && (
                    <button
                      type="button"
                      disabled={runningCmd}
                      onClick={() =>
                        void runParsedCommand(u.role === 'admin' ? `/rankdown #${u.uid}` : `/rankup #${u.uid}`)
                      }
                      className={`rounded-lg border px-3 py-1.5 text-xs font-medium disabled:opacity-50 ${
                        u.role === 'admin'
                          ? 'border-[#C86D51]/40 bg-[#FDF3EF] text-[#A1452C] hover:bg-[#F9E3DA]'
                          : 'border-[#8C6239]/40 bg-[#F3EDE2] text-[#8C6239] hover:bg-[#EAE1D2]'
                      }`}
                    >
                      {u.role === 'admin' ? 'Rank Down' : 'Rank Up'}
                    </button>
                  )}
                  {u.role !== 'owner' && (
                    <button
                      type="button"
                      onClick={() => {
                        const next = u.status === 'active' ? 'suspended' : 'active';
                        setConfirmAction({
                          title: `${next === 'suspended' ? 'Suspend' : 'Restore'} User`,
                          description: `Set ${u.email} status to "${next}"?`,
                          confirmLabel: next === 'suspended' ? 'Suspend Account' : 'Restore Account',
                          run: async () => {
                            const res = await adminSetUserAccountStatus(u.uid, next);
                            const syncNote = res.supabaseSync?.synced
                              ? ` · Supabase list updated (${res.supabaseSync.count})`
                              : '';
                            showToast(`User ${u.email} is now ${next}${syncNote}.`, 'success');
                            await loadModerationData();
                          },
                        });
                      }}
                      className="rounded-lg border border-[#E2D8C8] px-3 py-1.5 text-xs hover:bg-[#F3EDE2]"
                    >
                      {u.status === 'active' ? 'Suspend' : 'Restore'}
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>

          {/* Desktop Table */}
          <div className="mt-4 hidden overflow-x-auto sm:block">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-[#E2D8C8] text-xs text-[#847566]">
                  <th className="py-2 pr-4">User</th>
                  <th className="py-2 pr-4">Email</th>
                  <th className="py-2 pr-4">Rank</th>
                  <th className="py-2 pr-4">Status</th>
                  <th className="py-2 pr-4 text-right">Balance</th>
                  <th className="py-2 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2D8C8]/60">
                {filteredUsers.map((u) => (
                  <tr key={u.uid}>
                    <td className="py-3 pr-4">
                      <p className="font-medium text-[#231B15]">{u.displayName}</p>
                      <p className="font-mono-tabular text-[11px] text-[#847566]">@{u.username} · {u.uid.slice(0, 10)}…</p>
                    </td>
                    <td className="py-3 pr-4 text-xs text-[#5E5044]">{u.email}</td>
                    <td className="py-3 pr-4 text-xs font-semibold capitalize text-[#231B15]">{u.role}</td>
                    <td className="py-3 pr-4 text-xs font-medium capitalize text-[#8C6239]">{u.status}</td>
                    <td className="font-mono-tabular py-3 pr-4 text-right font-semibold">{u.balance} SC</td>
                    <td className="py-3 text-right">
                      <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                        <button
                          type="button"
                          disabled={runningCmd}
                          onClick={() => void runParsedCommand(`/Givem #${u.uid} #10`)}
                          className="rounded-lg border border-[#4E5D42]/40 bg-[#F4F7F1] px-2.5 py-1 text-xs font-medium text-[#3F4D34] hover:bg-[#E7EFE0] disabled:opacity-50"
                        >
                          +10 SC
                        </button>
                        <button
                          type="button"
                          disabled={runningCmd}
                          onClick={() => void runParsedCommand(`/Takem #${u.uid} #10`)}
                          className="rounded-lg border border-[#C86D51]/40 bg-[#FDF3EF] px-2.5 py-1 text-xs font-medium text-[#A1452C] hover:bg-[#F9E3DA] disabled:opacity-50"
                        >
                          -10 SC
                        </button>
                        {effectiveIsOwner && u.role !== 'owner' && (
                          <button
                            type="button"
                            disabled={runningCmd}
                            onClick={() =>
                              void runParsedCommand(u.role === 'admin' ? `/rankdown #${u.uid}` : `/rankup #${u.uid}`)
                            }
                            className={`rounded-lg border px-2.5 py-1 text-xs font-medium disabled:opacity-50 ${
                              u.role === 'admin'
                                ? 'border-[#C86D51]/40 bg-[#FDF3EF] text-[#A1452C] hover:bg-[#F9E3DA]'
                                : 'border-[#8C6239]/40 bg-[#F3EDE2] text-[#8C6239] hover:bg-[#EAE1D2]'
                            }`}
                          >
                            {u.role === 'admin' ? 'Rank Down' : 'Rank Up'}
                          </button>
                        )}
                        {u.role !== 'owner' && (
                          <button
                            type="button"
                            onClick={() => {
                              const next = u.status === 'active' ? 'suspended' : 'active';
                              setConfirmAction({
                                title: `${next === 'suspended' ? 'Suspend' : 'Restore'} User`,
                                description: `Set ${u.email} status to "${next}"?`,
                                confirmLabel: next === 'suspended' ? 'Suspend Account' : 'Restore Account',
                                run: async () => {
                                  const res = await adminSetUserAccountStatus(u.uid, next);
                                  const syncNote = res.supabaseSync?.synced
                                    ? ` · Supabase list updated (${res.supabaseSync.count})`
                                    : '';
                                  showToast(`User ${u.email} is now ${next}${syncNote}.`, 'success');
                                  await loadModerationData();
                                },
                              });
                            }}
                            className="rounded-lg border border-[#E2D8C8] px-3 py-1 text-xs hover:bg-[#F3EDE2]"
                          >
                            {u.status === 'active' ? 'Suspend' : 'Restore'}
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Courses Tab */}
      {tab === 'courses' && (
        <div className="mt-6 space-y-6">
          {/* Pending Course Change Requests (Edits to Approved Courses) */}
          <section className="space-y-3 rounded-2xl border border-[#8C6239]/35 bg-[#F3EDE2]/65 p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Clock className="h-4 w-4 text-[#8C6239]" />
                <h2 className="font-serif-display text-xl font-semibold text-[#231B15]">
                  Pending Course Change Requests ({pendingChanges.length})
                </h2>
              </div>
              <p className="text-xs text-[#5E5044]">
                Learners continue seeing the unchanged live course until you approve these edits.
              </p>
            </div>

            {pendingChanges.length === 0 ? (
              <p className="rounded-xl border border-[#E2D8C8] bg-[#FFFDF9] p-5 text-center text-xs text-[#5E5044]">
                No pending edit requests for live courses right now.
              </p>
            ) : (
              pendingChanges.map((req) => {
                const liveCourse = courses.find((c) => c.id === req.courseId);
                const changedFields: string[] = [];
                if (liveCourse) {
                  if (liveCourse.title !== req.title) changedFields.push(`Title: "${liveCourse.title}" → "${req.title}"`);
                  if (liveCourse.price !== req.price) changedFields.push(`Price: ${liveCourse.price} SC → ${req.price} SC`);
                  if (liveCourse.category !== req.category) changedFields.push(`Category: ${liveCourse.category} → ${req.category}`);
                  if (liveCourse.level !== req.level) changedFields.push(`Level: ${liveCourse.level} → ${req.level}`);
                  if (liveCourse.description !== req.description) changedFields.push('Description updated');
                  if (liveCourse.syllabusSummary !== req.syllabusSummary) changedFields.push('Lessons / Syllabus updated');
                }
                return (
                  <div
                    key={req.id}
                    className="flex flex-col justify-between gap-4 rounded-xl border border-[#8C6239]/35 bg-[#FFFDF9] p-5 md:flex-row md:items-center"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="text-xs text-[#847566]">
                        <span className="font-semibold text-[#8C6239]">Pending Edit Request</span> · {req.category} · {req.level} ·{' '}
                        {req.price === 0 ? 'Free' : `${req.price} SC`} · {req.lessonsCount} lesson{req.lessonsCount === 1 ? '' : 's'} · By {req.creatorName}
                      </p>
                      <h3 className="mt-1 font-serif-display text-lg font-semibold text-[#231B15]">{req.title}</h3>
                      <p className="mt-1 line-clamp-2 text-xs text-[#5E5044]">{req.description}</p>
                      {changedFields.length > 0 && (
                        <p className="mt-2 rounded-lg bg-[#FAF7F2] px-2.5 py-1.5 text-[11px] text-[#5E5044]">
                          <span className="font-semibold text-[#231B15]">Changes: </span>
                          {changedFields.join(' · ')}
                        </p>
                      )}
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          setPreviewModal({
                            course: {
                              ...(liveCourse || {
                                id: req.courseId,
                                creatorId: req.creatorId,
                                creatorName: req.creatorName,
                                uniqueViewsCount: 0,
                                enrollmentsCount: 0,
                                rewardedMilestones: 0,
                                createdAt: req.createdAt,
                                updatedAt: req.updatedAt,
                                status: 'approved',
                              }),
                              title: req.title,
                              description: req.description,
                              category: req.category,
                              level: req.level,
                              price: req.price,
                              thumbnailUrl: req.thumbnailUrl,
                              previewVideoUrl: req.previewVideoUrl,
                              assetUrl: req.assetUrl,
                              assetFilename: req.assetFilename,
                              syllabusSummary: req.syllabusSummary,
                              status: 'approved',
                            },
                            source: 'courseChangeRequests',
                            banner: `Admin/Owner Preview of requested changes by ${req.creatorName}. Other users still see the unchanged version until you approve.`,
                          })
                        }
                        className="inline-flex items-center gap-1 rounded-lg border border-[#E2D8C8] bg-[#FAF7F2] px-3 py-2 text-xs font-medium text-[#231B15] hover:bg-[#F3EDE2]"
                      >
                        <Eye className="h-3.5 w-3.5" /> Preview Changes
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          await adminReviewCourseChangeRequest(req.courseId, 'approved');
                          showToast(`Approved and published updates for "${req.title}".`, 'success');
                          await loadModerationData();
                        }}
                        className="inline-flex items-center gap-1 rounded-lg bg-[#4E5D42] px-3.5 py-2 text-xs font-medium text-white hover:bg-[#3F4D34]"
                      >
                        <Check className="h-3.5 w-3.5" /> Approve &amp; Apply
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          await adminReviewCourseChangeRequest(req.courseId, 'rejected');
                          showToast(`Declined edits for "${req.title}". Live course stays unchanged.`, 'info');
                          await loadModerationData();
                        }}
                        className="inline-flex items-center gap-1 rounded-lg border border-[#C86D51]/40 bg-[#FDF3EF] px-3.5 py-2 text-xs font-medium text-[#A1452C]"
                      >
                        <X className="h-3.5 w-3.5" /> Reject
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </section>

          {/* Pending New Course Approval Requests Queue */}
          <section className="space-y-3 rounded-2xl border border-[#8C6239]/35 bg-[#F3EDE2]/65 p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Clock className="h-4 w-4 text-[#8C6239]" />
                <h2 className="font-serif-display text-xl font-semibold text-[#231B15]">
                  Pending New Course Requests ({pendingCourses.length})
                </h2>
              </div>
              <button
                type="button"
                onClick={() => void loadModerationData()}
                className="inline-flex items-center gap-1 rounded-lg border border-[#E2D8C8] bg-[#FFFDF9] px-3 py-1.5 text-xs font-medium text-[#5E5044] hover:text-[#231B15]"
              >
                <RefreshCw className="h-3.5 w-3.5" /> Refresh
              </button>
            </div>

            {pendingCourses.length === 0 ? (
              <p className="rounded-xl border border-[#E2D8C8] bg-[#FFFDF9] p-5 text-center text-xs text-[#5E5044]">
                All new course submissions have been reviewed. No pending requests right now.
              </p>
            ) : (
              pendingCourses.map((c) => (
                <div
                  key={c.id}
                  className="flex flex-col justify-between gap-4 rounded-xl border border-[#8C6239]/35 bg-[#FFFDF9] p-5 md:flex-row md:items-center"
                >
                  <div className="min-w-0 flex-1">
                    <p className="text-xs text-[#847566]">
                      <span className="font-semibold text-[#8C6239]">Pending New Course</span> · {c.category} · {c.level} ·{' '}
                      {c.price === 0 ? 'Free' : `${c.price} SC`} · By {c.creatorName}
                    </p>
                    <h3 className="mt-1 font-serif-display text-lg font-semibold text-[#231B15]">{c.title}</h3>
                    <p className="mt-1 line-clamp-2 text-xs text-[#5E5044]">{c.description}</p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        setPreviewModal({
                          course: c,
                          source: 'courses',
                          banner: `Admin/Owner Preview of new course submitted by ${c.creatorName}. Nobody else can see this course until approved.`,
                        })
                      }
                      className="inline-flex items-center gap-1 rounded-lg border border-[#E2D8C8] bg-[#FAF7F2] px-3 py-2 text-xs font-medium text-[#231B15] hover:bg-[#F3EDE2]"
                    >
                      <Eye className="h-3.5 w-3.5" /> Preview Lessons
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        await adminSetCourseStatus(c.id, 'approved');
                        showToast(`Approved "${c.title}". Course is now live!`, 'success');
                        await loadModerationData();
                      }}
                      className="inline-flex items-center gap-1 rounded-lg bg-[#4E5D42] px-3.5 py-2 text-xs font-medium text-white hover:bg-[#3F4D34]"
                    >
                      <Check className="h-3.5 w-3.5" /> Approve &amp; Publish
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        await adminSetCourseStatus(c.id, 'rejected');
                        showToast(`Declined "${c.title}".`, 'info');
                        await loadModerationData();
                      }}
                      className="inline-flex items-center gap-1 rounded-lg border border-[#C86D51]/40 bg-[#FDF3EF] px-3.5 py-2 text-xs font-medium text-[#A1452C]"
                    >
                      <X className="h-3.5 w-3.5" /> Reject
                    </button>
                  </div>
                </div>
              ))
            )}
          </section>

          {/* All Courses */}
          <div className="space-y-3">
            <h2 className="font-serif-display text-xl font-semibold text-[#231B15]">
              All Courses ({courses.length})
            </h2>
            {courses.length === 0 ? (
              <p className="rounded-xl border border-[#E2D8C8] bg-[#FFFDF9] p-8 text-center text-sm text-[#5E5044]">
                No courses stored in Firestore yet.
              </p>
            ) : (
              courses.map((c) => (
                <div
                  key={c.id}
                  className="flex flex-col justify-between gap-4 rounded-xl border border-[#E2D8C8] bg-[#FFFDF9] p-5 md:flex-row md:items-center"
                >
                  <div>
                    <p className="text-xs text-[#847566]">
                      Status: <span className="font-semibold text-[#8C6239]">{c.status}</span> · {c.price === 0 ? 'Free' : `${c.price} SC`} · By {c.creatorName}
                    </p>
                    <h3 className="mt-1 font-serif-display text-lg font-semibold text-[#231B15]">{c.title}</h3>
                    <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                      <span className="font-mono-tabular inline-flex items-center gap-1 rounded border border-[#8C6239]/40 bg-[#F3EDE2] px-2 py-0.5 text-[10px] font-semibold text-[#8C6239]">
                        ID: {c.id}
                        <button
                          type="button"
                          onClick={() => {
                            void navigator.clipboard.writeText(c.id);
                            showToast(`Copied Course ID: ${c.id}`, 'info');
                          }}
                          className="p-0.5 text-[#8C6239] hover:text-[#231B15]"
                          title="Copy Course ID"
                        >
                          <Copy className="h-2.5 w-2.5" />
                        </button>
                      </span>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={async () => {
                        await adminSetCourseStatus(c.id, 'approved');
                        showToast('Course approved.', 'success');
                        await loadModerationData();
                      }}
                      className="inline-flex items-center gap-1 rounded-lg bg-[#4E5D42] px-3 py-1.5 text-xs font-medium text-white"
                    >
                      <Check className="h-3.5 w-3.5" /> Approve
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        await adminSetCourseStatus(c.id, 'rejected');
                        showToast('Course rejected.', 'info');
                        await loadModerationData();
                      }}
                      className="inline-flex items-center gap-1 rounded-lg border border-[#E2D8C8] px-3 py-1.5 text-xs"
                    >
                      <X className="h-3.5 w-3.5" /> Reject
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        await adminSetCourseStatus(c.id, 'suspended');
                        showToast('Course suspended.', 'info');
                        await loadModerationData();
                      }}
                      className="rounded-lg border border-[#E2D8C8] px-3 py-1.5 text-xs text-[#A1452C]"
                    >
                      Suspend
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setConfirmAction({
                          title: 'Delete Course',
                          description: `Permanently delete "${c.title}"?`,
                          confirmLabel: 'Delete',
                          run: async () => {
                            await deleteCourse(c.id);
                            showToast('Course deleted.', 'success');
                            await loadModerationData();
                          },
                        })
                      }
                      className="rounded-lg border border-[#C86D51]/40 px-2.5 py-1.5 text-xs text-[#A1452C]"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* Certificates Tab */}
      {tab === 'certificates' && <CertificateManager adminUid={user.uid} liveCourses={courses} />}

      {/* Skills & Categories Tab */}
      {tab === 'skills' && (
        <div className="mt-6 grid gap-6 lg:grid-cols-12">
          <section className="space-y-3 rounded-2xl border border-[#E2D8C8] bg-[#FFFDF9] p-6 lg:col-span-7">
            <h2 className="font-serif-display text-xl font-semibold text-[#231B15]">Skill Moderation Queue</h2>
            {skills.length === 0 ? (
              <p className="text-sm text-[#5E5044]">No skill listings submitted yet.</p>
            ) : (
              skills.map((s) => (
                <div key={s.id} className="flex items-center justify-between gap-3 border-b border-[#E2D8C8]/60 pb-3">
                  <div>
                    <p className="text-xs text-[#847566]">
                      {s.category} · <span className="font-semibold text-[#8C6239]">{s.status}</span> · {s.ownerName}
                    </p>
                    <p className="text-sm font-semibold text-[#231B15]">{s.title}</p>
                  </div>
                  <div className="flex gap-1.5">
                    <button
                      type="button"
                      onClick={async () => {
                        await adminSetSkillStatus(s.id, 'approved');
                        showToast('Skill approved.', 'success');
                        await loadModerationData();
                      }}
                      className="rounded-lg bg-[#4E5D42] px-2.5 py-1 text-xs text-white"
                    >
                      Approve
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        await adminSetSkillStatus(s.id, 'rejected');
                        showToast('Skill rejected.', 'info');
                        await loadModerationData();
                      }}
                      className="rounded-lg border border-[#E2D8C8] px-2.5 py-1 text-xs text-[#A1452C]"
                    >
                      Reject
                    </button>
                  </div>
                </div>
              ))
            )}
          </section>

          <section className="space-y-4 rounded-2xl border border-[#E2D8C8] bg-[#FFFDF9] p-6 lg:col-span-5">
            <h2 className="font-serif-display text-xl font-semibold text-[#231B15]">Categories</h2>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                await adminUpsertCategory({
                  name: newCatName,
                  description: newCatDesc,
                  sortOrder: categories.length + 1,
                });
                setNewCatName('');
                setNewCatDesc('');
                showToast('Category added.', 'success');
                await loadModerationData();
              }}
              className="space-y-2.5 border-b border-[#E2D8C8] pb-4"
            >
              <input
                type="text"
                required
                minLength={2}
                maxLength={60}
                value={newCatName}
                onChange={(e) => setNewCatName(e.target.value)}
                placeholder="Category name"
                className="w-full rounded-lg border border-[#E2D8C8] bg-[#FAF7F2] px-3 py-1.5 text-xs"
              />
              <input
                type="text"
                maxLength={240}
                value={newCatDesc}
                onChange={(e) => setNewCatDesc(e.target.value)}
                placeholder="Short description"
                className="w-full rounded-lg border border-[#E2D8C8] bg-[#FAF7F2] px-3 py-1.5 text-xs"
              />
              <button
                type="submit"
                className="inline-flex items-center gap-1 rounded-lg bg-[#231B15] px-3 py-1.5 text-xs font-medium text-white"
              >
                <Plus className="h-3.5 w-3.5" /> Add Category
              </button>
            </form>

            <div className="space-y-2">
              {categories.map((cat) => (
                <div key={cat.id} className="flex items-center justify-between text-xs">
                  <div>
                    <p className="font-medium text-[#231B15]">{cat.name}</p>
                    <p className="text-[#847566]">{cat.description}</p>
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      await adminDeleteCategory(cat.id);
                      showToast('Category deleted.', 'info');
                      await loadModerationData();
                    }}
                    className="text-[#A1452C] hover:underline"
                  >
                    Delete
                  </button>
                </div>
              ))}
            </div>
          </section>
        </div>
      )}

      {/* Reports Tab */}
      {tab === 'reports' && (
        <div className="mt-6 space-y-3">
          {reports.length === 0 ? (
            <p className="rounded-xl border border-[#E2D8C8] bg-[#FFFDF9] p-8 text-center text-sm text-[#5E5044]">
              No safety reports in queue.
            </p>
          ) : (
            reports.map((rep) => {
              const targetGroup =
                rep.targetType === 'study_group' ? reportedGroups[rep.targetId] : undefined;
              const groupMutedMs = (() => {
                const ts = targetGroup?.chatMutedUntil;
                if (!ts) return 0;
                if (typeof ts === 'object' && ts !== null && 'toMillis' in ts) {
                  return (ts as { toMillis: () => number }).toMillis();
                }
                if (typeof ts === 'object' && ts !== null && 'seconds' in ts) {
                  return ((ts as { seconds: number }).seconds || 0) * 1000;
                }
                return typeof ts === 'number' ? ts : 0;
              })();
              const isGroupMutedNow = groupMutedMs > Date.now();
              const isGroupDisabledNow = Boolean(targetGroup?.chatDisabled);
              const isGroupBusy = busyGroupModId === rep.targetId;

              return (
                <div key={rep.id} className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-[#E2D8C8] bg-[#FFFDF9] p-5">
                  <div className="min-w-0 flex-1">
                    <p className="text-xs text-[#847566]">
                      {rep.targetType === 'study_group' && targetGroup ? `study_group · #${targetGroup.name}` : `${rep.targetType} · ${rep.targetId}`} ·{' '}
                      <span className="font-semibold text-[#8C6239]">{rep.status}</span>
                      {rep.targetType === 'study_group' && isGroupDisabledNow && (
                        <span className="ml-2 font-semibold text-red-700">· All messages disabled</span>
                      )}
                      {rep.targetType === 'study_group' && !isGroupDisabledNow && isGroupMutedNow && (
                        <span className="ml-2 font-semibold text-[#8C6239]">· Group muted</span>
                      )}
                    </p>
                    <p className="mt-1 text-sm font-semibold text-[#231B15]">{rep.reason}</p>
                    <p className="text-xs text-[#5E5044]">{rep.details}</p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {rep.targetType === 'study_group' && (
                      <>
                        <button
                          type="button"
                          disabled={isGroupBusy}
                          onClick={async () => {
                            setBusyGroupModId(rep.targetId);
                            try {
                              await adminModerateStudyGroupChat({
                                groupId: rep.targetId,
                                chatDisabled: !isGroupDisabledNow,
                                note: !isGroupDisabledNow ? rep.reason : '',
                              });
                              showToast(
                                isGroupDisabledNow
                                  ? 'Re-enabled messages for this study circle.'
                                  : 'Disabled all messages for this study circle.',
                                'success'
                              );
                              await loadModerationData();
                            } finally {
                              setBusyGroupModId(null);
                            }
                          }}
                          className="rounded-lg border border-red-300 bg-red-50 px-3 py-1.5 text-xs font-medium text-red-800 hover:bg-red-100 disabled:opacity-50"
                        >
                          {isGroupDisabledNow ? 'Re-enable Chat' : 'Disable Whole Messages'}
                        </button>
                        {isGroupMutedNow ? (
                          <button
                            type="button"
                            disabled={isGroupBusy}
                            onClick={async () => {
                              setBusyGroupModId(rep.targetId);
                              try {
                                await adminModerateStudyGroupChat({
                                  groupId: rep.targetId,
                                  muteMinutes: null,
                                });
                                showToast('Unmuted study circle.', 'success');
                                await loadModerationData();
                              } finally {
                                setBusyGroupModId(null);
                              }
                            }}
                            className="rounded-lg border border-[#E2D8C8] px-3 py-1.5 text-xs font-medium text-[#231B15] hover:bg-[#F3ECE1] disabled:opacity-50"
                          >
                            Unmute Group
                          </button>
                        ) : (
                          <>
                            <button
                              type="button"
                              disabled={isGroupBusy}
                              onClick={async () => {
                                setBusyGroupModId(rep.targetId);
                                try {
                                  await adminModerateStudyGroupChat({
                                    groupId: rep.targetId,
                                    muteMinutes: 60,
                                    note: rep.reason,
                                  });
                                  showToast('Muted study circle for 1 hour.', 'info');
                                  await loadModerationData();
                                } finally {
                                  setBusyGroupModId(null);
                                }
                              }}
                              className="rounded-lg border border-[#E2D8C8] px-3 py-1.5 text-xs font-medium text-[#231B15] hover:bg-[#F3ECE1] disabled:opacity-50"
                            >
                              Mute Group 1h
                            </button>
                            <button
                              type="button"
                              disabled={isGroupBusy}
                              onClick={async () => {
                                setBusyGroupModId(rep.targetId);
                                try {
                                  await adminModerateStudyGroupChat({
                                    groupId: rep.targetId,
                                    muteMinutes: 24 * 60,
                                    note: rep.reason,
                                  });
                                  showToast('Muted study circle for 24 hours.', 'info');
                                  await loadModerationData();
                                } finally {
                                  setBusyGroupModId(null);
                                }
                              }}
                              className="rounded-lg border border-[#E2D8C8] px-3 py-1.5 text-xs font-medium text-[#231B15] hover:bg-[#F3ECE1] disabled:opacity-50"
                            >
                              Mute Group 24h
                            </button>
                          </>
                        )}
                      </>
                    )}
                    {rep.status === 'open' && (
                      <>
                        <button
                          type="button"
                          onClick={async () => {
                            await adminResolveReport(rep.id, 'resolved');
                            showToast('Report resolved.', 'success');
                            await loadModerationData();
                          }}
                          className="rounded-lg bg-[#4E5D42] px-3 py-1.5 text-xs text-white"
                        >
                          Resolve
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            await adminResolveReport(rep.id, 'dismissed');
                            showToast('Report dismissed.', 'info');
                            await loadModerationData();
                          }}
                          className="rounded-lg border border-[#E2D8C8] px-3 py-1.5 text-xs"
                        >
                          Dismiss
                        </button>
                      </>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}

      {/* Audit Logs Tab */}
      {tab === 'audit' && (
        <div className="mt-6 rounded-2xl border border-[#E2D8C8] bg-[#FFFDF9] p-5 sm:p-6">
          <h2 className="font-serif-display text-xl font-semibold text-[#231B15]">Immutable Admin Audit Trail</h2>
          {auditLogs.length === 0 ? (
            <p className="mt-4 text-sm text-[#5E5044]">No admin balance mutations recorded yet.</p>
          ) : (
            <>
              <div className="mt-4 divide-y divide-[#E2D8C8]/70 sm:hidden">
                {auditLogs.map((log) => (
                  <div key={log.id} className="space-y-1 py-3 first:pt-1 last:pb-1 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono-tabular font-semibold text-[#231B15]">{log.command}</span>
                      <span className="font-mono-tabular whitespace-nowrap font-semibold text-[#8C6239]">
                        {log.beforeBalance} → {log.afterBalance} SC
                      </span>
                    </div>
                    <p className="text-[#5E5044]">Target: {log.targetLabel}</p>
                    <p className="text-[#847566]">Admin: {log.adminEmail}</p>
                  </div>
                ))}
              </div>

              <div className="mt-4 hidden overflow-x-auto sm:block">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-[#E2D8C8] text-[#847566]">
                      <th className="py-2 pr-4">Command</th>
                      <th className="py-2 pr-4">Admin</th>
                      <th className="py-2 pr-4">Target</th>
                      <th className="whitespace-nowrap py-2 pr-4 text-right">Before → After</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E2D8C8]/60">
                    {auditLogs.map((log) => (
                      <tr key={log.id}>
                        <td className="font-mono-tabular py-2.5 pr-4 font-semibold text-[#231B15]">{log.command}</td>
                        <td className="py-2.5 pr-4 text-[#5E5044]">{log.adminEmail}</td>
                        <td className="py-2.5 pr-4 text-[#5E5044]">{log.targetLabel}</td>
                        <td className="font-mono-tabular whitespace-nowrap py-2.5 text-right text-[#231B15]">
                          {log.beforeBalance} → {log.afterBalance} SC
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      )}

      <ConfirmDialog
        open={Boolean(confirmAction)}
        title={confirmAction?.title || ''}
        description={confirmAction?.description || ''}
        confirmLabel={confirmAction?.confirmLabel || 'Confirm'}
        tone="danger"
        onConfirm={async () => {
          if (confirmAction) await confirmAction.run();
          setConfirmAction(null);
        }}
        onCancel={() => setConfirmAction(null)}
      />

      {previewModal && (
        <CourseClassroomModal
          course={previewModal.course}
          isEnrolled={true}
          isOwner={false}
          isAdmin={true}
          isPlatformOwner={effectiveIsOwner}
          isDemo={false}
          viewerLabel={effectiveIsOwner ? 'owner' : 'admin'}
          walletBalance={0}
          lessonsSource={previewModal.source}
          previewBanner={previewModal.banner}
          onClose={() => setPreviewModal(null)}
          onEnroll={() => {}}
          onManage={() => setPreviewModal(null)}
          onReport={async () => {}}
        />
      )}
    </div>
  );
}
