import React, { useEffect, useState } from 'react';
import { MessageSquare, Plus, Repeat, Search, Trash2, X } from 'lucide-react';
import { useAuth } from '@/src/contexts/AuthContext';
import { navigateSpaLink } from '@/src/lib/appRoutes';
import { useToast } from '@/src/components/ui/Toast';
import {
  DEFAULT_CATEGORIES,
  GENERATED_IMAGES,
  SHOWCASE_PROFILES,
  SHOWCASE_SKILLS,
} from '@/src/lib/constants';
import {
  createSkillListing,
  createSwapRequest,
  deleteSkillListing,
  getOrCreateConversation,
  listApprovedSkills,
  listCategories,
  listPublicProfiles,
} from '@/src/services/firestoreService';
import type { PublicProfile, SkillCategory, SkillLevel, SkillListing } from '@/src/types';

interface DiscoverPageProps {
  onOpenAuth: () => void;
  onOpenConversation: (convId: string) => void;
}

export function DiscoverPage({ onOpenAuth, onOpenConversation }: DiscoverPageProps) {
  const { user, profile, isDemo, isAdmin } = useAuth();
  const { showToast } = useToast();

  const [skills, setSkills] = useState<SkillListing[]>([]);
  const [profiles, setProfiles] = useState<PublicProfile[]>([]);
  const [categories, setCategories] = useState<SkillCategory[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('All');
  const [viewMode, setViewMode] = useState<'skills' | 'mentors'>('skills');

  // Add Skill Modal
  const [showAddSkill, setShowAddSkill] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newCat, setNewCat] = useState(DEFAULT_CATEGORIES[0].name);
  const [newLevel, setNewLevel] = useState<SkillLevel>('Intermediate');
  const [newDesc, setNewDesc] = useState('');
  const [submittingSkill, setSubmittingSkill] = useState(false);

  // Swap Request Modal
  const [swapTarget, setSwapTarget] = useState<{ uid: string; name: string; skill: string } | null>(null);
  const [offeredSkill, setOfferedSkill] = useState('');
  const [swapNote, setSwapNote] = useState('');
  const [submittingSwap, setSubmittingSwap] = useState(false);

  const loadData = async () => {
    setLoading(true);
    try {
      const [sList, pList, cList] = await Promise.all([
        listApprovedSkills(user?.uid),
        listPublicProfiles(),
        listCategories(),
      ]);
      setSkills(sList);
      setProfiles(pList);
      setCategories(cList);
    } catch {
      // Fallback to showcase catalog if Firestore is temporarily unreachable
      setSkills([]);
      setProfiles([]);
      setCategories(DEFAULT_CATEGORIES.map((c) => ({ ...c, createdAt: null, updatedAt: null })));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadData();
  }, [user?.uid]);

  const combinedSkills = [...skills, ...SHOWCASE_SKILLS.filter((s) => !skills.some((r) => r.id === s.id))];
  const combinedProfiles = [
    ...profiles,
    ...SHOWCASE_PROFILES.filter((p) => !profiles.some((r) => r.uid === p.uid)),
  ];

  const filteredSkills = combinedSkills.filter((s) => {
    const matchesCat = categoryFilter === 'All' || s.category === categoryFilter;
    const q = search.trim().toLowerCase();
    const matchesSearch =
      !q ||
      s.title.toLowerCase().includes(q) ||
      s.description.toLowerCase().includes(q) ||
      s.ownerName.toLowerCase().includes(q) ||
      s.category.toLowerCase().includes(q);
    return matchesCat && matchesSearch;
  });

  const filteredProfiles = combinedProfiles.filter((p) => {
    const q = search.trim().toLowerCase();
    return (
      !q ||
      p.displayName.toLowerCase().includes(q) ||
      p.bio.toLowerCase().includes(q) ||
      p.skillsOffered.some((sk) => sk.toLowerCase().includes(q)) ||
      p.skillsWanted.some((sk) => sk.toLowerCase().includes(q))
    );
  });

  const handleAddSkill = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) {
      onOpenAuth();
      return;
    }
    if (isDemo) {
      showToast('Demo Explorer cannot publish skill listings. Sign in to contribute.', 'error');
      return;
    }
    setSubmittingSkill(true);
    try {
      await createSkillListing({
        ownerId: user.uid,
        ownerName: profile?.displayName || user.displayName || 'Member',
        title: newTitle,
        category: newCat,
        description: newDesc,
        level: newLevel,
        isAdmin,
      });
      showToast(
        isAdmin
          ? 'Skill listing published and approved.'
          : 'Skill listing submitted for moderation review.',
        'success'
      );
      setNewTitle('');
      setNewDesc('');
      setShowAddSkill(false);
      await loadData();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to submit skill.', 'error');
    } finally {
      setSubmittingSkill(false);
    }
  };

  const handleSendSwap = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) {
      onOpenAuth();
      return;
    }
    if (isDemo) {
      showToast('Demo Explorer cannot send swap requests.', 'error');
      return;
    }
    if (!swapTarget) return;
    if (swapTarget.uid.startsWith('showcase-')) {
      showToast('Showcase mentors are read-only examples. Try proposing a swap with a live registered member.', 'info');
      return;
    }
    setSubmittingSwap(true);
    try {
      await createSwapRequest({
        fromUserId: user.uid,
        fromUserName: profile?.displayName || user.displayName || 'Member',
        toUserId: swapTarget.uid,
        toUserName: swapTarget.name,
        offeredSkill,
        requestedSkill: swapTarget.skill,
        note: swapNote,
      });
      showToast('Free skill swap request sent.', 'success');
      setSwapTarget(null);
      setOfferedSkill('');
      setSwapNote('');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to create swap request.', 'error');
    } finally {
      setSubmittingSwap(false);
    }
  };

  const handleMessageUser = async (targetUid: string, targetName: string) => {
    if (!user) {
      onOpenAuth();
      return;
    }
    if (isDemo) {
      showToast('Demo Explorer cannot send direct messages.', 'error');
      return;
    }
    if (targetUid === user.uid) {
      showToast('That is your own listing.', 'info');
      return;
    }
    if (targetUid.startsWith('showcase-')) {
      showToast('Showcase mentors are read-only examples. Message any live registered member!', 'info');
      return;
    }
    try {
      const conv = await getOrCreateConversation({
        myUid: user.uid,
        myName: profile?.displayName || user.displayName || 'Member',
        otherUid: targetUid,
        otherName: targetName,
      });
      onOpenConversation(conv.id);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not open conversation.', 'error');
    }
  };

  return (
    <div className="mx-auto w-full max-w-7xl min-w-0 px-4 py-8 pb-24 sm:px-6 sm:pb-12 lg:px-8">
      <div className="flex flex-col justify-between gap-4 border-b border-[#E2D8C8] pb-6 md:flex-row md:items-end">
        <div>
          <h1 className="font-serif-display text-3xl font-semibold text-[#231B15]">
            Discover Skills &amp; Mentors
          </h1>
          <p className="mt-1 text-sm text-[#5E5044]">
            Propose free peer-to-peer skill swaps on SkillSwap—no SkillCoins required—or{' '}
            <a
              href="/courses"
              onClick={(e) => navigateSpaLink(e, '/courses')}
              className="font-medium text-[#8C6239] underline decoration-[#8C6239]/40 underline-offset-4 hover:text-[#231B15]"
            >
              browse open courses
            </a>
            .
          </p>
        </div>

        <div className="flex w-full flex-col gap-3 sm:w-auto sm:flex-row sm:flex-wrap sm:items-center">
          <div className="grid w-full grid-cols-2 gap-1 rounded-lg bg-[#F3EDE2] p-1 sm:inline-flex sm:w-auto">
            <button
              type="button"
              onClick={() => setViewMode('skills')}
              className={`min-h-[38px] whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                viewMode === 'skills' ? 'bg-[#FFFDF9] text-[#231B15] shadow-xs' : 'text-[#5E5044]'
              }`}
            >
              Skill Listings
            </button>
            <button
              type="button"
              onClick={() => setViewMode('mentors')}
              className={`min-h-[38px] whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                viewMode === 'mentors' ? 'bg-[#FFFDF9] text-[#231B15] shadow-xs' : 'text-[#5E5044]'
              }`}
            >
              People &amp; Profiles
            </button>
          </div>

          <button
            type="button"
            onClick={() => (user && !isDemo ? setShowAddSkill(true) : onOpenAuth())}
            className="inline-flex min-h-[42px] w-full items-center justify-center gap-1.5 whitespace-nowrap rounded-lg bg-[#231B15] px-4 py-2 text-xs font-medium text-[#FAF7F2] hover:bg-[#3A2E25] sm:w-auto"
          >
            <Plus className="h-3.5 w-3.5" />
            Offer a Skill
          </button>
        </div>
      </div>

      {/* Search & Category Filters */}
      <div className="mt-6 flex flex-col gap-3.5 md:flex-row md:items-center md:justify-between md:gap-4">
        <div className="relative w-full md:max-w-md md:flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#847566]" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search skills, crafts, or mentors..."
            aria-label="Search skills and mentors"
            className="min-h-[42px] w-full rounded-lg border border-[#E2D8C8] bg-[#FFFDF9] py-2 pl-9 pr-3 text-sm text-[#231B15] focus:border-[#8C6239] focus:outline-none"
          />
        </div>

        {viewMode === 'skills' && (
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1 md:flex-wrap md:overflow-visible md:pb-0">
            {['All', ...categories.map((c) => c.name)].map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setCategoryFilter(cat)}
                className={`min-h-[36px] shrink-0 whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                  categoryFilter === cat
                    ? 'bg-[#231B15] text-[#FAF7F2]'
                    : 'border border-[#E2D8C8] bg-[#FFFDF9] text-[#5E5044] hover:text-[#231B15]'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Content Grid */}
      {loading ? (
        <div className="mt-8 grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {[1, 2, 3].map((n) => (
            <div key={n} className="h-48 animate-pulse rounded-xl border border-[#E2D8C8] bg-[#F3EDE2]/60" />
          ))}
        </div>
      ) : viewMode === 'skills' ? (
        filteredSkills.length === 0 ? (
          <div className="mt-10 rounded-2xl border border-[#E2D8C8] bg-[#FFFDF9] p-10 text-center">
            <p className="font-serif-display text-xl text-[#231B15]">No matching skills found</p>
            <p className="mt-1 text-sm text-[#5E5044]">Try clearing your search or offer the first skill in this category.</p>
          </div>
        ) : (
          <div className="mt-6 grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {filteredSkills.map((skill) => {
              const isOwn = user?.uid === skill.ownerId;
              return (
                <article
                  key={skill.id}
                  className="flex flex-col justify-between rounded-xl border border-[#E2D8C8] bg-[#FFFDF9] p-5"
                >
                  <div>
                    <p className="text-xs text-[#847566]">
                      <span>{skill.category}</span>
                      <span aria-hidden="true"> · </span>
                      <span>{skill.level}</span>
                      {skill.status !== 'approved' && (
                        <>
                          <span aria-hidden="true"> · </span>
                          <span className="font-medium text-[#8C6239]">Moderation: {skill.status}</span>
                        </>
                      )}
                    </p>
                    <h2 className="mt-2 font-serif-display text-xl font-semibold text-[#231B15]">
                      {skill.title}
                    </h2>
                    <p className="mt-2 text-sm leading-relaxed text-[#5E5044]">{skill.description}</p>
                  </div>

                  <div className="mt-5 flex items-center justify-between border-t border-[#E2D8C8]/70 pt-3.5">
                    <span className="text-xs font-medium text-[#231B15]">{skill.ownerName}</span>
                    <div className="flex items-center gap-2">
                      {isOwn ? (
                        <button
                          type="button"
                          onClick={async () => {
                            await deleteSkillListing(skill.id);
                            showToast('Skill listing removed.', 'success');
                            await loadData();
                          }}
                          className="inline-flex items-center gap-1 rounded-lg border border-[#E2D8C8] px-2.5 py-1.5 text-xs text-[#A1452C] hover:bg-[#FDF3EF]"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          Remove
                        </button>
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={() => handleMessageUser(skill.ownerId, skill.ownerName)}
                            className="inline-flex items-center gap-1 rounded-lg border border-[#E2D8C8] bg-[#FAF7F2] px-2.5 py-1.5 text-xs font-medium text-[#231B15] hover:bg-[#F3EDE2]"
                          >
                            <MessageSquare className="h-3.5 w-3.5" />
                            Message
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setSwapTarget({ uid: skill.ownerId, name: skill.ownerName, skill: skill.title })
                            }
                            className="inline-flex items-center gap-1 rounded-lg bg-[#231B15] px-3 py-1.5 text-xs font-medium text-[#FAF7F2] hover:bg-[#3A2E25]"
                          >
                            <Repeat className="h-3.5 w-3.5" />
                            Swap
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )
      ) : (
        <div className="mt-6 grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {filteredProfiles.map((member) => (
            <article
              key={member.uid}
              className="flex flex-col justify-between rounded-xl border border-[#E2D8C8] bg-[#FFFDF9] p-5"
            >
              <div>
                <div className="flex items-center gap-3.5">
                  <img
                    src={member.avatarUrl || GENERATED_IMAGES.designCraft}
                    alt={`${member.displayName} profile photo`}
                    width={48}
                    height={48}
                    loading="lazy"
                    decoding="async"
                    referrerPolicy="no-referrer"
                    className="h-12 w-12 shrink-0 rounded-full border border-[#E2D8C8] object-cover"
                  />
                  <div className="min-w-0">
                    <h2 className="truncate font-serif-display text-lg font-semibold text-[#231B15]">
                      {member.displayName}
                    </h2>
                    <p className="truncate text-xs text-[#847566]">
                      @{member.username}
                      {member.location ? ` · ${member.location}` : ''}
                    </p>
                  </div>
                </div>
                <p className="mt-3 text-sm leading-relaxed text-[#5E5044]">{member.bio}</p>
                <div className="mt-3 space-y-1 text-xs">
                  <p className="text-[#231B15]">
                    <span className="font-medium text-[#8C6239]">Offers: </span>
                    {member.skillsOffered.length > 0 ? member.skillsOffered.join(', ') : 'Exploring offerings'}
                  </p>
                  <p className="text-[#5E5044]">
                    <span className="font-medium">Wants to learn: </span>
                    {member.skillsWanted.length > 0 ? member.skillsWanted.join(', ') : 'Open to ideas'}
                  </p>
                </div>
              </div>

              <div className="mt-5 flex items-center justify-between border-t border-[#E2D8C8]/70 pt-3.5">
                <span className="font-mono-tabular text-xs text-[#847566]">
                  {member.league} · {member.swapsCompleted} swaps
                </span>
                {user?.uid !== member.uid && (
                  <button
                    type="button"
                    onClick={() => handleMessageUser(member.uid, member.displayName)}
                    className="inline-flex items-center gap-1 rounded-lg border border-[#E2D8C8] bg-[#FAF7F2] px-3 py-1.5 text-xs font-medium text-[#231B15] hover:bg-[#F3EDE2]"
                  >
                    <MessageSquare className="h-3.5 w-3.5" />
                    Message Free
                  </button>
                )}
              </div>
            </article>
          ))}
        </div>
      )}

      {/* Add Skill Modal */}
      {showAddSkill && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-[60] flex items-end justify-center bg-[#231B15]/50 sm:items-center sm:p-4">
          <div className="lg-modal relative max-h-[92dvh] w-full max-w-lg overflow-y-auto rounded-t-[28px] p-5 sm:max-h-[90vh] sm:rounded-[28px] sm:p-6">
            <button
              type="button"
              onClick={() => setShowAddSkill(false)}
              aria-label="Close skill dialog"
              className="absolute right-4 top-4 rounded-full p-2 text-[#5E5044] hover:bg-[#F3EDE2]"
            >
              <X className="h-4 w-4" />
            </button>
            <h2 className="font-serif-display text-2xl font-semibold text-[#231B15]">Offer a Skill</h2>
            <p className="mt-1 text-xs text-[#5E5044]">
              Skills are reviewed by moderators before appearing in the public directory.
            </p>
            <form onSubmit={handleAddSkill} className="mt-4 space-y-3.5">
              <div>
                <label className="block text-xs font-medium text-[#5E5044]">Skill Title</label>
                <input
                  type="text"
                  required
                  minLength={2}
                  maxLength={100}
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  placeholder="e.g. Portfolio Critique & Layout Coaching"
                  className="mt-1 w-full rounded-lg border border-[#E2D8C8] bg-[#FAF7F2] px-3 py-2 text-sm"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[#5E5044]">Category</label>
                  <select
                    value={newCat}
                    onChange={(e) => setNewCat(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-[#E2D8C8] bg-[#FAF7F2] px-3 py-2 text-sm"
                  >
                    {categories.map((c) => (
                      <option key={c.id} value={c.name}>{c.name}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#5E5044]">Proficiency</label>
                  <select
                    value={newLevel}
                    onChange={(e) => setNewLevel(e.target.value as SkillLevel)}
                    className="mt-1 w-full rounded-lg border border-[#E2D8C8] bg-[#FAF7F2] px-3 py-2 text-sm"
                  >
                    <option value="Beginner">Beginner</option>
                    <option value="Intermediate">Intermediate</option>
                    <option value="Advanced">Advanced</option>
                    <option value="Master">Master</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-[#5E5044]">Description &amp; What You Want to Trade</label>
                <textarea
                  required
                  minLength={5}
                  maxLength={800}
                  rows={3}
                  value={newDesc}
                  onChange={(e) => setNewDesc(e.target.value)}
                  placeholder="Describe how you teach and what skills you'd enjoy learning in return."
                  className="mt-1 w-full rounded-lg border border-[#E2D8C8] bg-[#FAF7F2] px-3 py-2 text-sm"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowAddSkill(false)}
                  className="rounded-lg border border-[#E2D8C8] px-4 py-2 text-sm"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submittingSkill}
                  className="rounded-lg bg-[#231B15] px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
                >
                  {submittingSkill ? 'Submitting...' : 'Submit Skill'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Propose Swap Modal */}
      {swapTarget && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-[60] flex items-end justify-center bg-[#231B15]/50 sm:items-center sm:p-4">
          <div className="lg-modal relative max-h-[92dvh] w-full max-w-md overflow-y-auto rounded-t-[28px] p-5 sm:max-h-[90vh] sm:rounded-[28px] sm:p-6">
            <button
              type="button"
              onClick={() => setSwapTarget(null)}
              aria-label="Close swap dialog"
              className="absolute right-4 top-4 rounded-full p-2 text-[#5E5044] hover:bg-[#F3EDE2]"
            >
              <X className="h-4 w-4" />
            </button>
            <h2 className="font-serif-display text-2xl font-semibold text-[#231B15]">Propose Free Skill Swap</h2>
            <p className="mt-1 text-xs text-[#5E5044]">
              Requesting <span className="font-medium text-[#231B15]">{swapTarget.skill}</span> from {swapTarget.name} (0 SkillCoins).
            </p>
            <form onSubmit={handleSendSwap} className="mt-4 space-y-3.5">
              <div>
                <label className="block text-xs font-medium text-[#5E5044]">Skill You Offer in Exchange</label>
                <input
                  type="text"
                  required
                  minLength={2}
                  maxLength={100}
                  value={offeredSkill}
                  onChange={(e) => setOfferedSkill(e.target.value)}
                  placeholder="e.g. React Architecture or Conversational Spanish"
                  className="mt-1 w-full rounded-lg border border-[#E2D8C8] bg-[#FAF7F2] px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#5E5044]">Note / Proposed Schedule</label>
                <textarea
                  rows={3}
                  maxLength={500}
                  value={swapNote}
                  onChange={(e) => setSwapNote(e.target.value)}
                  placeholder="Share your availability or learning goal..."
                  className="mt-1 w-full rounded-lg border border-[#E2D8C8] bg-[#FAF7F2] px-3 py-2 text-sm"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setSwapTarget(null)}
                  className="rounded-lg border border-[#E2D8C8] px-4 py-2 text-sm"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submittingSwap}
                  className="rounded-lg bg-[#231B15] px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
                >
                  {submittingSwap ? 'Sending...' : 'Send Free Swap Request'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
