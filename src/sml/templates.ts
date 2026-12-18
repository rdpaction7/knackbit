export interface SmlStarterTemplate {
  id: string;
  name: string;
  slotHint: 'header' | 'popup' | 'both';
  title: string;
  description: string;
  source: string;
}

export const SML_STARTER_TEMPLATES: SmlStarterTemplate[] = [
  {
    id: 'header_release',
    name: 'Compact Header Notice',
    slotHint: 'header',
    title: 'New Courses Live',
    description: 'Clean single-line header banner with status badge and direct route CTA.',
    source: `row(gap=10, align="center") {
  badge("LIVE", color="#4E5D42")
  text("Fresh creator courses and peer swap workshops are open for enrollment.", bold=true)
  button("Browse Courses", url="/courses", variant="primary")
}`,
  },
  {
    id: 'popup_launch',
    name: 'SkillSwap Release Spotlight (Popup)',
    slotHint: 'popup',
    title: 'SkillSwap 2.0 Announcement',
    description: 'Rich structured modal popup with accent badge, headline, prose, and action buttons.',
    source: `container(padding=16, radius=12) {
  badge("NEW", color="#4E5D42")
  spacer(size=8)
  heading("SkillSwap Atelier Season Is Live", level=2)
  paragraph("Swap design, coding, craft, and language mentorship with verified community creators — and claim daily SkillCoin streaks.")
  divider()
  row(gap=10) {
    button("Explore Courses", url="/courses", variant="primary")
    button("Open Discover", url="/discover", variant="secondary")
  }
}`,
  },
  {
    id: 'media_banner_image',
    name: 'Banner With Official Artwork',
    slotHint: 'popup',
    title: 'SkillSwap Community Workshop',
    description: 'Showcases an HTTPS or static app image safely with fallback protection.',
    source: `container(padding=14, radius=12) {
  badge("WORKSHOP", color="#8C6239")
  spacer(size=8)
  heading("Learn Together Across Disciplines", level=2)
  image("/favicon.png", width="120px", alt="SkillSwap Official Logo", caption="SkillSwap · Learn Together")
  paragraph("Pair with peers in live 1-on-1 swaps or browse curated studio lessons.")
  button("Start a Skill Swap", url="/swaps", variant="primary")
}`,
  },
  {
    id: 'video_announcement',
    name: 'Video Spotlight (Autoplay Safe)',
    slotHint: 'popup',
    title: 'Creator Walkthrough',
    description: 'Safe HTTPS video announcement with user controls enabled and autoplay disabled.',
    source: `container(padding=14, radius=12) {
  alertBadge("VIDEO PREVIEW", color="#8C6239")
  spacer(size=8)
  heading("Platform Tour & Course Highlights", level=3)
  video("https://interactive-examples.mdn.mozilla.net/media/cc0-videos/flower.mp4", controls=true, autoplay=false, title="SkillSwap Feature Walkthrough")
  paragraph("Watch the quick showcase above, then jump directly into any approved workshop.")
  button("Explore Courses", url="/courses")
}`,
  },
  {
    id: 'catalogue_showcase',
    name: 'Module Catalogue Cards & Metrics',
    slotHint: 'popup',
    title: 'Community Activity Highlights',
    description: 'Uses canonical 2,000-catalogue functions (alertCard, metricStats, timelineList, linkLink).',
    source: `container(padding=14) {
  alertCard(title="Community Milestone", description="Creators receive bonus SkillCoins for every 50 unique verified views.", color="#4E5D42")
  spacer(size=10)
  metricStats(total=42, active=18, label="Active Weekly Workshops")
  spacer(size=10)
  timelineList(["Publish your skill listing", "Pair in direct messages", "Complete swap & earn Atelier XP"])
  spacer(size=10)
  linkLink("Check Wallet & Streaks", url="/wallet")
}`,
  },
];
