import React, { useState } from 'react';
import { CalendarClock } from 'lucide-react';
import studioHeroImg from '@/src/assets/images/community_studio_table_1798800087828.jpg';
import { useAuth } from '@/src/contexts/AuthContext';
import { BountiesPanel } from '@/src/components/community/BountiesPanel';
import { ChallengesPanel } from '@/src/components/community/ChallengesPanel';
import { StudyGroupsPanel } from '@/src/components/community/StudyGroupsPanel';
import { MentorAvailabilityEditorModal } from '@/src/components/community/MentorAvailabilityModal';

export type CommunityTab = 'bounties' | 'challenges' | 'groups';

interface CommunityPageProps {
  onOpenAuth: () => void;
  onOpenConversation: (convId: string) => void;
  onOpenStudyGroup?: (groupId: string) => void;
  initialTab?: CommunityTab;
}

const COMMUNITY_TABS: Array<{ id: CommunityTab; label: string; accent: string }> = [
  { id: 'bounties', label: 'Skill Bounties', accent: '#00D68F' },
  { id: 'challenges', label: 'Weekly Challenges', accent: '#FF5A36' },
  { id: 'groups', label: 'Study Groups', accent: '#004D40' },
];

export function CommunityPage({
  onOpenAuth,
  onOpenConversation,
  onOpenStudyGroup,
  initialTab = 'bounties',
}: CommunityPageProps) {
  const { user, isDemo } = useAuth();
  const [activeTab, setActiveTab] = useState<CommunityTab>(initialTab);
  const [showAvailability, setShowAvailability] = useState(false);

  return (
    <div className="mx-auto w-full max-w-6xl min-w-0 px-5 py-10 pb-28 sm:px-8 sm:py-14">
      {/* Editorial Hero Split */}
      <header className="grid grid-cols-1 items-stretch gap-8 pb-10 lg:grid-cols-12">
        <div className="flex flex-col justify-end lg:col-span-6">
          <p className="text-xs font-semibold text-[var(--brand-mint-ink)]">Community Studio</p>
          <h1
            className="font-brand-display mt-2 font-extrabold leading-[1.03] tracking-[-0.04em] text-[#231B15]"
            style={{ fontSize: 'clamp(2.25rem, 4.4vw, 3.4rem)', textWrap: 'balance' }}
          >
            Learn out loud, together.
          </h1>
          <p className="mt-3 max-w-lg text-[15px] leading-relaxed text-[#5E5044]">
            Post skill bounties with SkillCoin rewards, join weekly creative sprints, and collaborate inside live topic circles.
          </p>

          <div className="mt-6 flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => {
                if (!user || isDemo) {
                  onOpenAuth();
                  return;
                }
                setShowAvailability(true);
              }}
              className="inline-flex min-h-[40px] items-center gap-1.5 whitespace-nowrap rounded-full border border-[#E2D8C8] bg-[#FFFDF9] px-5 py-2 text-xs font-medium text-[#231B15] transition-colors hover:bg-[#F3EDE2]"
            >
              <CalendarClock className="h-3.5 w-3.5 text-[var(--brand-mint-ink)]" />
              My office hours
            </button>
          </div>
        </div>

        <div className="relative min-h-[210px] overflow-hidden rounded-2xl border border-[#E2D8C8] bg-[#F3EDE2] lg:col-span-6 lg:min-h-[240px]">
          <img
            src={studioHeroImg}
            alt="Diverse designers, craftspeople, and developers collaborating around a sunlit studio table"
            referrerPolicy="no-referrer"
            className="h-full w-full object-cover"
          />
        </div>
      </header>

      {/* Clean Underline Section Tabs */}
      <nav
        aria-label="Community sections"
        className="flex items-center gap-7 overflow-x-auto border-b border-[#E2D8C8]"
      >
        {COMMUNITY_TABS.map((tab) => {
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              aria-current={active ? 'page' : undefined}
              onClick={() => setActiveTab(tab.id)}
              className={`relative shrink-0 whitespace-nowrap pb-3.5 text-sm font-medium transition-colors ${
                active ? 'text-[#231B15]' : 'text-[#847566] hover:text-[#231B15]'
              }`}
            >
              {tab.label}
              {active && (
                <span
                  className="absolute inset-x-0 bottom-0 h-[2.5px] rounded-full"
                  style={{ backgroundColor: tab.accent }}
                />
              )}
            </button>
          );
        })}
      </nav>

      {/* Active Community View */}
      <div className="mt-9">
        {activeTab === 'bounties' && (
          <BountiesPanel
            onOpenAuth={onOpenAuth}
            onOpenConversation={onOpenConversation}
          />
        )}
        {activeTab === 'challenges' && (
          <ChallengesPanel onOpenAuth={onOpenAuth} />
        )}
        {activeTab === 'groups' && (
          <StudyGroupsPanel onOpenAuth={onOpenAuth} onOpenInMessages={onOpenStudyGroup} />
        )}
      </div>

      <MentorAvailabilityEditorModal
        open={showAvailability}
        onClose={() => setShowAvailability(false)}
        onOpenConversation={onOpenConversation}
      />
    </div>
  );
}
