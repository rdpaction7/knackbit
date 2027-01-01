import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowLeft,
  Hash,
  LogOut,
  Plus,
  Search,
  Send,
  Sparkles,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from '@/src/contexts/AuthContext';
import { useToast } from '@/src/components/ui/Toast';
import { MemberAvatar } from '@/src/components/ui/MemberAvatar';
import { useBodyScrollLock } from '@/src/hooks/useBodyScrollLock';
import { DEFAULT_CATEGORIES } from '@/src/lib/constants';
import {
  askEduhelpAi,
  createStudyGroup,
  deleteStudyGroup,
  getStudyGroupMembership,
  joinStudyGroup,
  leaveStudyGroup,
  listStudyGroupMembers,
  listStudyGroups,
  parseEduhelpQuestion,
  sendStudyGroupMessage,
  subscribeToStudyGroupMessages,
} from '@/src/services/communityService';
import type { StudyGroup, StudyGroupMember, StudyGroupMessage } from '@/src/types';

interface StudyGroupsPanelProps {
  onOpenAuth: () => void;
}

function formatMessageTime(ts: unknown): string {
  if (!ts) return '';
  let ms = 0;
  if (typeof ts === 'object' && ts !== null && 'toMillis' in ts) {
    ms = (ts as { toMillis: () => number }).toMillis();
  } else if (typeof ts === 'object' && ts !== null && 'seconds' in ts) {
    ms = ((ts as { seconds: number }).seconds || 0) * 1000;
  } else if (typeof ts === 'number') {
    ms = ts;
  }
  if (!ms) return '';
  return new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function renderMessageWithMentions(text: string): React.ReactNode {
  const parts = text.split(/(@eduhelp\b)/gi);
  if (parts.length === 1) return text;
  return parts.map((part, idx) =>
    /^@eduhelp$/i.test(part) ? (
      <span key={idx} className="font-semibold text-[var(--brand-mint-ink)]">
        {part}
      </span>
    ) : (
      <React.Fragment key={idx}>{part}</React.Fragment>
    )
  );
}

export function StudyGroupsPanel({ onOpenAuth }: StudyGroupsPanelProps) {
  const { user, profile, isDemo, isAdmin } = useAuth();
  const { showToast } = useToast();

  const [groups, setGroups] = useState<StudyGroup[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [membership, setMembership] = useState<StudyGroupMember | null>(null);
  const [members, setMembers] = useState<StudyGroupMember[]>([]);
  const [messages, setMessages] = useState<StudyGroupMessage[]>([]);
  const [loading, setLoading] = useState(true);
  const [joining, setJoining] = useState(false);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [aiThinkingGroupId, setAiThinkingGroupId] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [mobileShowRoom, setMobileShowRoom] = useState(false);
  const [showMembers, setShowMembers] = useState(false);

  // Create circle modal
  const [showCreate, setShowCreate] = useState(false);
  const [name, setName] = useState('');
  const [topic, setTopic] = useState(DEFAULT_CATEGORIES[0].name);
  const [description, setDescription] = useState('');
  const [creating, setCreating] = useState(false);

  const bottomRef = useRef<HTMLDivElement | null>(null);
  const composerRef = useRef<HTMLInputElement | null>(null);

  useBodyScrollLock(showCreate, () => setShowCreate(false));

  const activeGroup = useMemo(
    () => groups.find((g) => g.id === selectedId) || null,
    [groups, selectedId]
  );

  const filteredGroups = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return groups;
    return groups.filter(
      (g) =>
        g.name.toLowerCase().includes(q) ||
        g.topic.toLowerCase().includes(q) ||
        g.description.toLowerCase().includes(q)
    );
  }, [groups, search]);

  const loadGroups = async (preferredId?: string) => {
    setLoading(true);
    try {
      const list = await listStudyGroups(user?.uid);
      setGroups(list);
      const nextId = preferredId || selectedId || list[0]?.id || null;
      setSelectedId(nextId);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to load study groups.', 'error');
      setGroups([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadGroups();
  }, [user?.uid]);

  useEffect(() => {
    if (!activeGroup || !user || isDemo) {
      setMembership(null);
      setMembers([]);
      return;
    }
    let cancelled = false;
    void (async () => {
      const [mine, memList] = await Promise.all([
        getStudyGroupMembership(activeGroup.id, user.uid),
        listStudyGroupMembers(activeGroup.id).catch(() => []),
      ]);
      if (!cancelled) {
        setMembership(mine);
        setMembers(memList);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [activeGroup?.id, user?.uid, isDemo]);

  // Real-time chat stream — strictly gated on active membership or admin
  useEffect(() => {
    if (!activeGroup || !user || isDemo || (!membership && !isAdmin)) {
      setMessages([]);
      return;
    }
    return subscribeToStudyGroupMessages(
      activeGroup.id,
      (list) => {
        setMessages(list);
        requestAnimationFrame(() => bottomRef.current?.scrollIntoView({ behavior: 'smooth' }));
      },
      () => {
        setMessages([]);
      }
    );
  }, [activeGroup?.id, user?.uid, isDemo, membership?.userId, isAdmin]);

  const handleOpenCreate = () => {
    if (!user || isDemo) {
      onOpenAuth();
      return;
    }
    setShowCreate(true);
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || isDemo) return;
    setCreating(true);
    try {
      const created = await createStudyGroup({
        name,
        topic,
        description,
        creatorId: user.uid,
        creatorName: profile?.displayName || user.displayName || 'Member',
        creatorAvatarUrl: profile?.avatarUrl || '',
      });
      showToast(`${created.name} circle created.`, 'success');
      setName('');
      setDescription('');
      setShowCreate(false);
      await loadGroups(created.id);
      setMobileShowRoom(true);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to create study group.', 'error');
    } finally {
      setCreating(false);
    }
  };

  const handleJoin = async () => {
    if (!user || isDemo) {
      onOpenAuth();
      return;
    }
    if (!activeGroup) return;
    setJoining(true);
    try {
      await joinStudyGroup({
        groupId: activeGroup.id,
        userId: user.uid,
        displayName: profile?.displayName || user.displayName || 'Member',
        avatarUrl: profile?.avatarUrl || '',
      });
      const [mine, memList] = await Promise.all([
        getStudyGroupMembership(activeGroup.id, user.uid),
        listStudyGroupMembers(activeGroup.id).catch(() => []),
      ]);
      setMembership(mine);
      setMembers(memList);
      await loadGroups(activeGroup.id);
      showToast(`Joined ${activeGroup.name}.`, 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not join circle.', 'error');
    } finally {
      setJoining(false);
    }
  };

  const handleLeave = async () => {
    if (!user || !activeGroup) return;
    setJoining(true);
    try {
      await leaveStudyGroup(activeGroup.id, user.uid);
      setMembership(null);
      setMessages([]);
      await loadGroups(activeGroup.id);
      showToast(`Left ${activeGroup.name}.`, 'info');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not leave circle.', 'error');
    } finally {
      setJoining(false);
    }
  };

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || isDemo || !activeGroup || !draft.trim()) return;
    setSending(true);
    const groupId = activeGroup.id;
    const senderName = profile?.displayName || user.displayName || 'Member';
    const text = draft.trim();
    const recentContext = messages.slice(-6).map((m) => ({
      senderName: m.senderName,
      text: m.text,
    }));
    setDraft('');
    try {
      await sendStudyGroupMessage({
        groupId,
        senderId: user.uid,
        senderName,
        senderAvatarUrl: profile?.avatarUrl || '',
        text,
      });

      const eduQuestion = parseEduhelpQuestion(text);
      if (eduQuestion !== null) {
        if (eduQuestion.length < 2) {
          showToast('Add a question after @Eduhelp so the AI tutor can answer.', 'info');
        } else {
          setAiThinkingGroupId(groupId);
          requestAnimationFrame(() => bottomRef.current?.scrollIntoView({ behavior: 'smooth' }));
          void (async () => {
            try {
              const idToken = await user.getIdToken();
              const aiRes = await askEduhelpAi({
                idToken,
                groupId,
                question: eduQuestion,
                context: recentContext,
              });
              await sendStudyGroupMessage({
                groupId,
                senderId: user.uid,
                senderName: 'EduHelp AI',
                senderAvatarUrl: '',
                text: aiRes.reply,
                isAi: true,
                aiModel: aiRes.model,
                replyToSender: senderName,
              });
            } catch (aiErr) {
              showToast(
                aiErr instanceof Error ? aiErr.message : 'EduHelp AI could not reply right now.',
                'error'
              );
            } finally {
              setAiThinkingGroupId((prev) => (prev === groupId ? null : prev));
            }
          })();
        }
      }
    } catch (err) {
      setDraft(text);
      showToast(err instanceof Error ? err.message : 'Failed to send message.', 'error');
    } finally {
      setSending(false);
    }
  };

  const handleInsertEduhelp = () => {
    setDraft((prev) => {
      if (/@eduhelp\b/i.test(prev)) return prev;
      return prev.trim() ? `@Eduhelp ${prev}` : '@Eduhelp ';
    });
    composerRef.current?.focus();
  };

  const handleDeleteGroup = async (group: StudyGroup) => {
    try {
      await deleteStudyGroup(group.id);
      showToast(`${group.name} removed.`, 'info');
      setSelectedId(null);
      setMobileShowRoom(false);
      await loadGroups();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to delete circle.', 'error');
    }
  };

  return (
    <section aria-label="Study groups and topic circles">
      <div className="flex flex-col justify-between gap-4 border-b border-[#E2D8C8] pb-6 md:flex-row md:items-end">
        <div>
          <h2 className="font-brand-display text-2xl font-bold tracking-tight text-[#231B15] sm:text-3xl">
            Study groups &amp; topic circles.
          </h2>
          <p className="mt-1.5 max-w-xl text-sm leading-relaxed text-[#5E5044]">
            Join live peer discussion circles around design, engineering, craft, and languages to ask quick questions and find swap partners.
          </p>
        </div>
        <button
          type="button"
          onClick={handleOpenCreate}
          className="inline-flex min-h-[42px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full bg-[#231B15] px-6 py-2 text-xs font-medium text-[#FAF7F2] hover:opacity-90"
        >
          <Plus className="h-3.5 w-3.5" />
          Start a Circle
        </button>
      </div>

      {/* Two-Pane Directory + Real-time Room */}
      <div className="mt-8 grid min-h-[540px] grid-cols-1 overflow-hidden rounded-2xl border border-[#E2D8C8] bg-[#FFFDF9] lg:grid-cols-12">
        {/* Left Directory */}
        <aside
          className={`flex flex-col border-b border-[#E2D8C8] lg:col-span-4 lg:border-b-0 lg:border-r ${
            mobileShowRoom ? 'hidden lg:flex' : 'flex'
          }`}
        >
          <div className="border-b border-[#E2D8C8] p-4">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#847566]" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Filter circles"
                aria-label="Filter study groups"
                className="min-h-[38px] w-full rounded-full border border-[#E2D8C8] bg-[#FAF7F2] py-1.5 pl-9 pr-4 text-sm text-[#231B15] focus:outline-none"
              />
            </div>
          </div>

          <div className="flex-1 divide-y divide-[#E2D8C8] overflow-y-auto">
            {loading ? (
              <div className="p-6 text-center text-sm text-[#847566]">Loading circles...</div>
            ) : filteredGroups.length === 0 ? (
              <div className="p-8 text-center">
                <Hash className="mx-auto h-6 w-6 text-[var(--brand-mint-ink)]" />
                <p className="mt-2 text-sm font-medium text-[#231B15]">No study circles yet.</p>
                <p className="mt-1 text-xs text-[#847566]">Create the first topic circle to start chatting.</p>
              </div>
            ) : (
              filteredGroups.map((group) => {
                const selected = group.id === activeGroup?.id;
                return (
                  <button
                    key={group.id}
                    type="button"
                    onClick={() => {
                      setSelectedId(group.id);
                      setShowMembers(false);
                      setMobileShowRoom(true);
                    }}
                    className={`w-full p-4 text-left transition-colors ${
                      selected ? 'bg-[#F3EDE2]' : 'hover:bg-[#FAF7F2]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex min-w-0 items-center gap-1.5 text-sm font-semibold text-[#231B15]">
                        <Hash className="h-3.5 w-3.5 shrink-0 text-[var(--brand-mint-ink)]" />
                        <span className="truncate">{group.name}</span>
                      </span>
                      <span className="font-mono-tabular shrink-0 text-[11px] text-[#847566]">
                        {group.membersCount}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-[#847566]">{group.topic}</p>
                    <p className="mt-1.5 line-clamp-1 text-xs text-[#5E5044]">
                      {group.lastMessage
                        ? `${group.lastSenderName}: ${group.lastMessage}`
                        : group.description}
                    </p>
                  </button>
                );
              })
            )}
          </div>
        </aside>

        {/* Right Live Chat Room */}
        <div
          className={`flex flex-col lg:col-span-8 ${
            mobileShowRoom ? 'flex' : 'hidden lg:flex'
          }`}
        >
          {!activeGroup ? (
            <div className="flex flex-1 flex-col items-center justify-center p-10 text-center">
              <Users className="h-8 w-8 text-[var(--brand-mint-ink)]" />
              <h3 className="mt-3 text-lg font-semibold text-[#231B15]">Pick a topic circle</h3>
              <p className="mt-1 max-w-sm text-sm text-[#5E5044]">
                Select any study group on the left or start a new one to learn together in real time.
              </p>
            </div>
          ) : (
            <>
              {/* Room Header */}
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E2D8C8] px-5 py-4">
                <div className="flex min-w-0 items-center gap-3">
                  <button
                    type="button"
                    aria-label="Back to study groups"
                    onClick={() => setMobileShowRoom(false)}
                    className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-[#E2D8C8] text-[#231B15] lg:hidden"
                  >
                    <ArrowLeft className="h-4 w-4" />
                  </button>
                  <div className="min-w-0">
                    <h3 className="flex items-center gap-1.5 truncate text-base font-semibold text-[#231B15]">
                      <Hash className="h-4 w-4 shrink-0 text-[var(--brand-mint-ink)]" />
                      <span className="truncate">{activeGroup.name}</span>
                    </h3>
                    <p className="truncate text-xs text-[#847566]">
                      {activeGroup.topic} · <span className="font-mono-tabular">{activeGroup.membersCount}</span> members
                    </p>
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-2">
                  {user && !isDemo && (membership || isAdmin) && (
                    <button
                      type="button"
                      onClick={() => setShowMembers((v) => !v)}
                      className="inline-flex min-h-[34px] items-center gap-1.5 rounded-full border border-[#E2D8C8] px-3.5 py-1 text-xs font-medium text-[#231B15] hover:bg-[#F3EDE2]"
                    >
                      <Users className="h-3.5 w-3.5" />
                      Members
                    </button>
                  )}
                  {user && !isDemo && membership && membership.role !== 'owner' && (
                    <button
                      type="button"
                      disabled={joining}
                      onClick={() => void handleLeave()}
                      className="inline-flex min-h-[34px] items-center gap-1 rounded-full border border-[#E2D8C8] px-3.5 py-1 text-xs font-medium text-[#5E5044] hover:bg-[#F3EDE2]"
                    >
                      <LogOut className="h-3.5 w-3.5" />
                      Leave
                    </button>
                  )}
                  {(isAdmin || user?.uid === activeGroup.creatorId) && (
                    <button
                      type="button"
                      aria-label={`Delete ${activeGroup.name}`}
                      onClick={() => void handleDeleteGroup(activeGroup)}
                      className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-[#E2D8C8] text-[#A1452C] hover:bg-[#FDF3EF]"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>

              {/* Optional Members Drawer */}
              {showMembers && members.length > 0 && (
                <div className="flex flex-wrap items-center gap-3 border-b border-[#E2D8C8] bg-[#FAF7F2] px-5 py-3 text-xs">
                  {members.map((m) => (
                    <span key={m.userId} className="inline-flex items-center gap-1.5 text-[#231B15]">
                      <MemberAvatar name={m.displayName} seed={m.userId} src={m.avatarUrl} size={20} interactive={false} />
                      <span>{m.displayName}</span>
                    </span>
                  ))}
                </div>
              )}

              {/* Gate: Join Circle to view & participate in live chat */}
              {!user || isDemo || (!membership && !isAdmin) ? (
                <div className="flex flex-1 flex-col items-center justify-center px-6 py-16 text-center">
                  <Hash className="h-8 w-8 text-[var(--brand-mint-ink)]" />
                  <h4 className="mt-3 font-brand-display text-xl font-bold text-[#231B15]">
                    Join #{activeGroup.name}
                  </h4>
                  <p className="mt-2 max-w-md text-sm leading-relaxed text-[#5E5044]">
                    {activeGroup.description}
                  </p>
                  <p className="mt-3 text-xs text-[#847566]">
                    Hosted by {activeGroup.creatorName} · <span className="font-mono-tabular">{activeGroup.messagesCount}</span> messages exchanged
                  </p>
                  <button
                    type="button"
                    disabled={joining}
                    onClick={() => void handleJoin()}
                    className="mt-6 inline-flex min-h-[42px] items-center gap-1.5 rounded-full bg-[#231B15] px-6 py-2 text-xs font-medium text-[#FAF7F2] hover:opacity-90 disabled:opacity-50"
                  >
                    {joining ? 'Joining...' : user && !isDemo ? 'Join circle' : 'Sign in to join'}
                  </button>
                </div>
              ) : (
                <>
                  {/* Messages Stream */}
                  <div className="flex-1 space-y-5 overflow-y-auto px-5 py-5">
                    <div className="border-b border-[#E2D8C8] pb-4 text-xs text-[#847566]">
                      <span className="font-semibold text-[#231B15]">Circle brief:</span> {activeGroup.description}
                    </div>
                    {messages.length === 0 ? (
                      <p className="py-10 text-center text-sm text-[#847566]">
                        Say hello and kick off the conversation in #{activeGroup.name}.
                      </p>
                    ) : (
                      messages.map((msg) => {
                        const isMine = msg.senderId === user.uid;
                        const isAiMsg = Boolean(msg.isAi);
                        return (
                          <div
                            key={msg.id}
                            className={`flex items-start gap-3 ${
                              isAiMsg
                                ? 'rounded-2xl border px-3.5 py-3'
                                : ''
                            }`}
                            style={
                              isAiMsg
                                ? {
                                    backgroundColor: 'var(--lg-success-bg)',
                                    borderColor: 'var(--lg-success-border)',
                                  }
                                : undefined
                            }
                          >
                            {isAiMsg ? (
                              <span
                                aria-hidden="true"
                                className="mt-0.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border"
                                style={{
                                  backgroundColor: 'var(--lg-surface)',
                                  borderColor: 'var(--lg-success-border)',
                                  color: 'var(--lg-success-text)',
                                }}
                              >
                                <Sparkles className="h-4 w-4" />
                              </span>
                            ) : (
                              <MemberAvatar
                                name={msg.senderName}
                                seed={msg.senderId}
                                src={msg.senderAvatarUrl}
                                size={32}
                                interactive={false}
                                className="mt-0.5 shrink-0"
                              />
                            )}
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-baseline gap-2">
                                <span
                                  className={`text-xs font-semibold ${
                                    isAiMsg
                                      ? ''
                                      : isMine
                                        ? 'text-[var(--brand-mint-ink)]'
                                        : 'text-[#231B15]'
                                  }`}
                                  style={isAiMsg ? { color: 'var(--lg-success-text)' } : undefined}
                                >
                                  {isAiMsg ? 'EduHelp AI' : msg.senderName}
                                </span>
                                {isAiMsg && (
                                  <span className="text-[11px] text-[#5E5044]">
                                    Gemma 4{msg.replyToSender ? ` · for ${msg.replyToSender}` : ''}
                                  </span>
                                )}
                                <span className="font-mono-tabular text-[11px] text-[#847566]">
                                  {formatMessageTime(msg.createdAt)}
                                </span>
                              </div>
                              <p
                                className={`mt-1 whitespace-pre-wrap break-words text-sm leading-relaxed ${
                                  isAiMsg ? 'text-[#231B15]' : 'text-[#5E5044]'
                                }`}
                              >
                                {isAiMsg ? msg.text : renderMessageWithMentions(msg.text)}
                              </p>
                            </div>
                          </div>
                        );
                      })
                    )}
                    {aiThinkingGroupId === activeGroup.id && (
                      <div
                        className="flex items-center gap-3 rounded-2xl border px-3.5 py-2.5 text-xs text-[#5E5044]"
                        style={{
                          backgroundColor: 'var(--lg-surface-subtle)',
                          borderColor: 'var(--lg-border)',
                        }}
                      >
                        <span
                          className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full"
                          style={{
                            backgroundColor: 'var(--lg-success-bg)',
                            color: 'var(--lg-success-text)',
                          }}
                        >
                          <Sparkles className="h-3.5 w-3.5 animate-pulse" />
                        </span>
                        <span>EduHelp AI is thinking with Gemma 4…</span>
                      </div>
                    )}
                    <div ref={bottomRef} />
                  </div>

                  {/* Live Message Composer */}
                  <div className="border-t border-[#E2D8C8] px-4 py-3">
                    <form onSubmit={handleSend} className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={handleInsertEduhelp}
                        title="Tag @Eduhelp AI tutor"
                        className="inline-flex min-h-[38px] shrink-0 items-center gap-1 whitespace-nowrap rounded-full border border-[#E2D8C8] bg-[#FAF7F2] px-3 py-1.5 text-xs font-medium text-[var(--brand-mint-ink)] transition-colors hover:bg-[#F3EDE2]"
                      >
                        <Sparkles className="h-3.5 w-3.5" />
                        <span className="hidden sm:inline">@Eduhelp</span>
                      </button>
                      <input
                        ref={composerRef}
                        type="text"
                        maxLength={1200}
                        value={draft}
                        onChange={(e) => setDraft(e.target.value)}
                        placeholder={`Message #${activeGroup.name} or @Eduhelp your question`}
                        className="min-h-[40px] flex-1 rounded-full border border-[#E2D8C8] bg-[#FAF7F2] px-4 py-2 text-sm text-[#231B15] focus:outline-none"
                      />
                      <button
                        type="submit"
                        disabled={sending || !draft.trim()}
                        aria-label="Send message"
                        className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#231B15] text-[#FAF7F2] transition-opacity hover:opacity-90 disabled:opacity-40"
                      >
                        <Send className="h-4 w-4" />
                      </button>
                    </form>
                    <p className="mt-1.5 pl-1 text-[11px] text-[#847566]">
                      Tag <span className="font-medium text-[#5E5044]">@Eduhelp</span> followed by any question for an AI reply inside this circle.
                    </p>
                  </div>
                </>
              )}
            </>
          )}
        </div>
      </div>

      {/* Create Study Group Modal */}
      {showCreate &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Start a study circle"
            onClick={() => setShowCreate(false)}
            className="ss-modal-overlay"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="lg-modal ss-modal-card max-w-md rounded-[24px] p-5 sm:p-6"
            >
              <button
                type="button"
                onClick={() => setShowCreate(false)}
                aria-label="Close modal"
                className="absolute right-4 top-4 inline-flex h-8 w-8 items-center justify-center rounded-full text-[#5E5044] hover:bg-[#F3EDE2]"
              >
                <X className="h-4 w-4" />
              </button>
              <p className="text-xs font-semibold text-[var(--brand-mint-ink)]">New Circle</p>
              <h3 className="mt-1 font-brand-display text-2xl font-bold text-[#231B15]">
                Start a study group
              </h3>
              <form onSubmit={handleCreate} className="mt-5 space-y-4">
                <div>
                  <label className="block text-xs font-medium text-[#5E5044]">Circle name</label>
                  <input
                    type="text"
                    required
                    minLength={3}
                    maxLength={80}
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="e.g. design-critique or typescript-guild"
                    className="mt-1 w-full rounded-xl border border-[#E2D8C8] px-3.5 py-2.5 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#5E5044]">Topic</label>
                  <select
                    value={topic}
                    onChange={(e) => setTopic(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-[#E2D8C8] px-3 py-2.5 text-sm"
                  >
                    {DEFAULT_CATEGORIES.map((c) => (
                      <option key={c.id} value={c.name}>{c.name}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#5E5044]">What this group explores</label>
                  <textarea
                    required
                    minLength={10}
                    maxLength={400}
                    rows={3}
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="Share what learners discuss, review, or practice together here."
                    className="mt-1 w-full rounded-xl border border-[#E2D8C8] px-3.5 py-2.5 text-sm"
                  />
                </div>
                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setShowCreate(false)}
                    className="rounded-full border border-[#E2D8C8] px-4 py-2 text-xs font-medium text-[#5E5044]"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={creating}
                    className="rounded-full bg-[#231B15] px-5 py-2 text-xs font-medium text-[#FAF7F2] disabled:opacity-50"
                  >
                    {creating ? 'Creating...' : 'Create circle'}
                  </button>
                </div>
              </form>
            </div>
          </div>,
          document.body
        )}
    </section>
  );
}
