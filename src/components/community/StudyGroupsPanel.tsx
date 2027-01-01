import React, { useEffect, useMemo, useState } from 'react';
import { Hash, Plus, Search, Users } from 'lucide-react';
import { useAuth } from '@/src/contexts/AuthContext';
import { useToast } from '@/src/components/ui/Toast';
import {
  CreateStudyGroupModal,
  StudyGroupRoom,
} from '@/src/components/community/StudyGroupRoom';
import { listStudyGroups } from '@/src/services/communityService';
import type { StudyGroup } from '@/src/types';

interface StudyGroupsPanelProps {
  onOpenAuth: () => void;
  onOpenInMessages?: (groupId: string) => void;
}

export function StudyGroupsPanel({ onOpenAuth, onOpenInMessages }: StudyGroupsPanelProps) {
  const { user, isDemo } = useAuth();
  const { showToast } = useToast();

  const [groups, setGroups] = useState<StudyGroup[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [mobileShowRoom, setMobileShowRoom] = useState(false);
  const [showCreate, setShowCreate] = useState(false);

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

  const handleOpenCreate = () => {
    if (!user || isDemo) {
      onOpenAuth();
      return;
    }
    setShowCreate(true);
  };

  return (
    <section aria-label="Study groups and topic circles">
      <div className="flex flex-col justify-between gap-4 border-b border-[var(--lg-border)] pb-6 md:flex-row md:items-end">
        <div>
          <h2 className="font-brand-display text-2xl font-bold tracking-tight text-[var(--text-espresso)] sm:text-3xl">
            Study groups &amp; topic circles.
          </h2>
          <p className="mt-1.5 max-w-xl text-sm leading-relaxed text-[var(--text-umber)]">
            Join live peer discussion circles around design, engineering, craft, and languages to ask quick questions and find swap partners.
          </p>
        </div>
        <button
          type="button"
          onClick={handleOpenCreate}
          className="inline-flex min-h-[42px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full bg-[var(--lg-cta-bg)] px-6 py-2 text-xs font-semibold text-[var(--lg-cta-text)] transition-colors hover:bg-[var(--lg-cta-hover)]"
        >
          <Plus className="h-3.5 w-3.5" />
          Start a Circle
        </button>
      </div>

      {/* Two-Pane Directory + Real-time Room */}
      <div className="mt-8 grid h-[600px] min-h-[520px] grid-cols-1 overflow-hidden rounded-2xl border border-[var(--lg-border)] bg-[var(--lg-surface)] lg:grid-cols-12">
        {/* Left Directory */}
        <aside
          className={`min-h-0 flex-col overflow-hidden border-b border-[var(--lg-border)] lg:col-span-4 lg:border-b-0 lg:border-r ${
            mobileShowRoom ? 'hidden lg:flex' : 'flex'
          }`}
        >
          <div className="shrink-0 border-b border-[var(--lg-border)] p-4">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Filter circles"
                aria-label="Filter study groups"
                className="min-h-[38px] w-full rounded-full border border-[var(--lg-border)] bg-[var(--lg-surface-subtle)] py-1.5 pl-9 pr-4 text-sm text-[var(--text-espresso)] placeholder:text-[var(--text-muted)] focus:outline-none focus:ring-1 focus:ring-[var(--brand-mint)]"
              />
            </div>
          </div>

          <div className="min-h-0 flex-1 divide-y divide-[var(--lg-border)] overflow-y-auto overscroll-contain">
            {loading ? (
              <div className="p-6 text-center text-sm text-[var(--text-muted)]">Loading circles...</div>
            ) : filteredGroups.length === 0 ? (
              <div className="p-8 text-center">
                <Hash className="mx-auto h-6 w-6 text-[var(--brand-mint-ink)]" />
                <p className="mt-2 text-sm font-medium text-[var(--text-espresso)]">No study circles yet.</p>
                <p className="mt-1 text-xs text-[var(--text-muted)]">Create the first topic circle to start chatting.</p>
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
                      setMobileShowRoom(true);
                    }}
                    className={`w-full p-4 text-left transition-colors ${
                      selected
                        ? 'bg-[var(--lg-surface-subtle)]'
                        : 'hover:bg-[var(--lg-surface-hover)]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex min-w-0 items-center gap-1.5 text-sm font-semibold text-[var(--text-espresso)]">
                        <Hash className="h-3.5 w-3.5 shrink-0 text-[var(--brand-mint-ink)]" />
                        <span className="truncate">{group.name}</span>
                      </span>
                      <span className="font-mono-tabular shrink-0 text-[11px] text-[var(--text-muted)]">
                        {group.membersCount}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-[var(--text-muted)]">{group.topic}</p>
                    <p className="mt-1.5 line-clamp-1 text-xs text-[var(--text-umber)]">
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
          className={`min-h-0 min-w-0 flex-col overflow-hidden lg:col-span-8 ${
            mobileShowRoom ? 'flex' : 'hidden lg:flex'
          }`}
        >
          {!activeGroup ? (
            <div className="flex flex-1 flex-col items-center justify-center p-10 text-center">
              <Users className="h-8 w-8 text-[var(--brand-mint-ink)]" />
              <h3 className="mt-3 text-lg font-semibold text-[var(--text-espresso)]">Pick a topic circle</h3>
              <p className="mt-1 max-w-sm text-sm text-[var(--text-umber)]">
                Select any study group on the left or start a new one to learn together in real time.
              </p>
            </div>
          ) : (
            <StudyGroupRoom
              group={activeGroup}
              onOpenAuth={onOpenAuth}
              onBack={() => setMobileShowRoom(false)}
              backButtonClassName="lg:hidden"
              onOpenInMessages={onOpenInMessages}
              onGroupUpdated={async (groupId) => {
                await loadGroups(groupId);
              }}
              onGroupDeleted={async () => {
                setSelectedId(null);
                setMobileShowRoom(false);
                await loadGroups();
              }}
            />
          )}
        </div>
      </div>

      <CreateStudyGroupModal
        open={showCreate}
        onClose={() => setShowCreate(false)}
        onCreated={async (created) => {
          await loadGroups(created.id);
          setMobileShowRoom(true);
        }}
      />
    </section>
  );
}
