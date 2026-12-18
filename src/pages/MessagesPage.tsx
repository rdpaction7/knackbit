import React, { useEffect, useRef, useState } from 'react';
import { Ban, Flag, Search, Send, ShieldCheck } from 'lucide-react';
import { useAuth } from '@/src/contexts/AuthContext';
import { useToast } from '@/src/components/ui/Toast';
import {
  createSafetyReport,
  sendMessage,
  subscribeToConversations,
  subscribeToMessages,
  toggleBlockConversation,
} from '@/src/services/firestoreService';
import type { ChatMessage, Conversation } from '@/src/types';

interface MessagesPageProps {
  initialConversationId?: string | null;
  onOpenAuth: () => void;
}

export function MessagesPage({ initialConversationId, onOpenAuth }: MessagesPageProps) {
  const { user, profile, isDemo } = useAuth();
  const { showToast } = useToast();

  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(initialConversationId || null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [search, setSearch] = useState('');
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [loadingThreads, setLoadingThreads] = useState(true);

  const bottomRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (initialConversationId) {
      setSelectedId(initialConversationId);
    }
  }, [initialConversationId]);

  useEffect(() => {
    if (!user) {
      setConversations([]);
      setLoadingThreads(false);
      return;
    }
    setLoadingThreads(true);
    const unsub = subscribeToConversations(
      user.uid,
      (list) => {
        setConversations(list);
        setLoadingThreads(false);
        if (!selectedId && list.length > 0) {
          setSelectedId(list[0].id);
        }
      },
      () => setLoadingThreads(false)
    );
    return () => unsub();
  }, [user?.uid]);

  useEffect(() => {
    if (!user || !selectedId) {
      setMessages([]);
      return;
    }
    const unsub = subscribeToMessages(selectedId, (list) => {
      setMessages(list);
      setTimeout(() => bottomRef.current?.scrollIntoView({ behavior: 'smooth' }), 60);
    });
    return () => unsub();
  }, [user?.uid, selectedId]);

  if (!user || isDemo) {
    return (
      <div className="mx-auto max-w-4xl px-4 py-14 text-center sm:px-6">
        <div className="rounded-2xl border border-[#E2D8C8] bg-[#FFFDF9] p-10">
          <h1 className="font-serif-display text-3xl font-semibold text-[#231B15]">Direct Messages</h1>
          <p className="mt-2 text-sm text-[#5E5044]">
            Sign in with your SkillSwap account for private, real-time, participant-only messaging (always 0 SkillCoins).
          </p>
          <button
            type="button"
            onClick={onOpenAuth}
            className="mt-6 rounded-lg bg-[#231B15] px-5 py-2.5 text-sm font-medium text-white hover:bg-[#3A2E25]"
          >
            Sign In to Open Messages
          </button>
        </div>
      </div>
    );
  }

  const activeConv = conversations.find((c) => c.id === selectedId) || null;
  const getOtherInfo = (c: Conversation) => {
    const isA = c.participantA === user.uid;
    return {
      uid: isA ? c.participantB : c.participantA,
      name: isA ? c.participantBName : c.participantAName,
    };
  };

  const filteredConvs = conversations.filter((c) => {
    const other = getOtherInfo(c);
    return !search.trim() || other.name.toLowerCase().includes(search.trim().toLowerCase());
  });

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeConv || !draft.trim() || sending) return;
    if (activeConv.blockedBy) {
      showToast('This conversation is currently blocked.', 'error');
      return;
    }
    const other = getOtherInfo(activeConv);
    setSending(true);
    const textToSend = draft;
    setDraft('');
    try {
      await sendMessage({
        conversationId: activeConv.id,
        senderId: user.uid,
        senderName: profile?.displayName || user.displayName || 'Member',
        recipientId: other.uid,
        text: textToSend,
      });
    } catch (err) {
      setDraft(textToSend);
      showToast(err instanceof Error ? err.message : 'Failed to send message.', 'error');
    } finally {
      setSending(false);
    }
  };

  const [mobileShowChat, setMobileShowChat] = useState(Boolean(initialConversationId));

  return (
    <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6 lg:px-8">
      <div className="grid h-[74dvh] min-h-[500px] overflow-hidden rounded-2xl border border-[#E2D8C8] bg-[#FFFDF9] md:grid-cols-12">
        {/* Left Thread List */}
        <aside
          className={`${
            mobileShowChat && activeConv ? 'hidden md:flex' : 'flex'
          } flex-col border-b border-[#E2D8C8] bg-[#FAF7F2]/60 md:col-span-4 md:border-b-0 md:border-r`}
        >
          <div className="border-b border-[#E2D8C8] p-4">
            <div className="flex items-center justify-between">
              <h1 className="font-serif-display text-xl font-semibold text-[#231B15]">Messages</h1>
              <span className="text-[11px] font-medium text-[#4E5D42]">Free · Private</span>
            </div>
            <div className="relative mt-3">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#847566]" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Filter conversations..."
                className="w-full rounded-lg border border-[#E2D8C8] bg-[#FFFDF9] py-1.5 pl-8 pr-3 text-xs"
              />
            </div>
          </div>

          <div className="flex-1 divide-y divide-[#E2D8C8]/60 overflow-y-auto">
            {loadingThreads ? (
              <div className="p-4 text-xs text-[#847566]">Loading conversations...</div>
            ) : filteredConvs.length === 0 ? (
              <div className="p-6 text-center text-xs text-[#5E5044]">
                No conversations yet. Message any creator or mentor from Discover!
              </div>
            ) : (
              filteredConvs.map((conv) => {
                const other = getOtherInfo(conv);
                const selected = conv.id === selectedId;
                return (
                  <button
                    key={conv.id}
                    type="button"
                    onClick={() => {
                      setSelectedId(conv.id);
                      setMobileShowChat(true);
                    }}
                    className={`flex w-full items-start gap-3 px-4 py-3.5 text-left transition-colors ${
                      selected ? 'bg-[#F3EDE2]' : 'hover:bg-[#F3EDE2]/45'
                    }`}
                  >
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-[#E2D8C8] bg-[#FFFDF9] font-serif-display text-sm font-semibold text-[#8C6239]">
                      {other.name.slice(0, 1).toUpperCase()}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold text-[#231B15]">{other.name}</p>
                      <p className="mt-0.5 truncate text-xs text-[#5E5044]">
                        {conv.lastMessage || 'Start your conversation'}
                      </p>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </aside>

        {/* Right Conversation Stream */}
        <section
          className={`${
            mobileShowChat && activeConv ? 'flex' : 'hidden md:flex'
          } flex-col md:col-span-8`}
        >
          {activeConv ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E2D8C8] px-4 py-3 sm:px-5 sm:py-3.5">
                <div className="flex min-w-0 items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => setMobileShowChat(false)}
                    className="rounded-lg border border-[#E2D8C8] px-2.5 py-1 text-xs font-medium text-[#5E5044] md:hidden"
                  >
                    Back
                  </button>
                  <div className="min-w-0">
                    <h2 className="truncate text-sm font-semibold text-[#231B15]">{getOtherInfo(activeConv).name}</h2>
                    <p className="text-[11px] text-[#847566]">Participant-only thread · 0 SkillCoins</p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={async () => {
                      const nextBlocked = activeConv.blockedBy === user.uid ? '' : user.uid;
                      await toggleBlockConversation(activeConv.id, nextBlocked);
                      showToast(nextBlocked ? 'Conversation blocked.' : 'Conversation unblocked.', 'info');
                    }}
                    className="inline-flex items-center gap-1 rounded-lg border border-[#E2D8C8] px-2.5 py-1.5 text-xs text-[#5E5044] hover:bg-[#F3EDE2]"
                  >
                    {activeConv.blockedBy ? <ShieldCheck className="h-3.5 w-3.5" /> : <Ban className="h-3.5 w-3.5" />}
                    {activeConv.blockedBy === user.uid ? 'Unblock' : 'Block'}
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      await createSafetyReport({
                        reporterId: user.uid,
                        targetType: 'message',
                        targetId: activeConv.id,
                        reason: 'Reported direct message conversation',
                        details: `Reported thread with ${getOtherInfo(activeConv).name}`,
                      });
                      showToast('Conversation reported to moderators.', 'success');
                    }}
                    className="inline-flex items-center gap-1 rounded-lg border border-[#E2D8C8] px-2.5 py-1.5 text-xs text-[#A1452C] hover:bg-[#FDF3EF]"
                  >
                    <Flag className="h-3.5 w-3.5" />
                    Report
                  </button>
                </div>
              </div>

              <div className="flex-1 space-y-3 overflow-y-auto bg-[#FAF7F2]/35 p-4 sm:p-5">
                {messages.length === 0 ? (
                  <p className="py-12 text-center text-xs text-[#847566]">
                    Send the first message below to coordinate your skill swap.
                  </p>
                ) : (
                  messages.map((m) => {
                    const mine = m.senderId === user.uid;
                    return (
                      <div key={m.id} className={`flex ${mine ? 'justify-end' : 'justify-start'}`}>
                        <div
                          className={`max-w-[82%] rounded-2xl px-4 py-2.5 text-sm leading-relaxed sm:max-w-[78%] ${
                            mine
                              ? 'bg-[#231B15] text-[#FAF7F2]'
                              : 'border border-[#E2D8C8] bg-[#FFFDF9] text-[#231B15]'
                          }`}
                        >
                          {m.text}
                        </div>
                      </div>
                    );
                  })
                )}
                <div ref={bottomRef} />
              </div>

              <form onSubmit={handleSend} className="flex items-center gap-2 border-t border-[#E2D8C8] p-3 sm:gap-2.5 sm:p-3.5">
                <input
                  type="text"
                  maxLength={2000}
                  disabled={Boolean(activeConv.blockedBy)}
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  placeholder={activeConv.blockedBy ? 'Conversation is blocked' : 'Write a message...'}
                  className="min-h-[40px] flex-1 rounded-xl border border-[#E2D8C8] bg-[#FAF7F2] px-3.5 py-2 text-sm text-[#231B15] focus:border-[#8C6239] focus:outline-none disabled:opacity-50 sm:px-4"
                />
                <button
                  type="submit"
                  disabled={sending || !draft.trim() || Boolean(activeConv.blockedBy)}
                  aria-label="Send message"
                  className="inline-flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-xl bg-[#231B15] px-4 py-2 text-sm font-medium text-white hover:bg-[#3A2E25] disabled:opacity-50"
                >
                  <Send className="h-3.5 w-3.5" />
                  Send
                </button>
              </form>
            </>
          ) : (
            <div className="flex flex-1 items-center justify-center p-8 text-center text-sm text-[#5E5044]">
              Select a conversation from the left to read and send messages.
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
