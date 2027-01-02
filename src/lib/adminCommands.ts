export type AdminCommandCategory =
  | 'Users & Profiles'
  | 'SkillCoins & Wallets'
  | 'Streaks'
  | 'Courses & Skills'
  | 'Platform & Moderation';

export interface AdminCommandDoc {
  command: string;
  usage: string;
  example: string;
  category: AdminCommandCategory;
  description: string;
  ownerOnly?: boolean;
}

export const ADMIN_COMMAND_REFERENCE: AdminCommandDoc[] = [
  // Users & Profiles (9)
  {
    command: '/list',
    usage: '/List [filter]',
    example: '/List',
    category: 'Users & Profiles',
    description: 'Lists registered users, emails, usernames, statuses, and SkillCoin balances.',
  },
  {
    command: '/user',
    usage: '/user <target>',
    example: '/user #me',
    category: 'Users & Profiles',
    description: 'Shows full account, profile, wallet, XP, league, and streak details.',
  },
  {
    command: '/ban',
    usage: '/ban <target>',
    example: '/ban @username',
    category: 'Users & Profiles',
    description: 'Suspends a user account (sets status to suspended).',
  },
  {
    command: '/unban',
    usage: '/unban <target>',
    example: '/unban @username',
    category: 'Users & Profiles',
    description: 'Restores a suspended user account back to active status.',
  },
  {
    command: '/rename',
    usage: '/rename <target> <newName>',
    example: '/rename #me "Tanishq Atelier"',
    category: 'Users & Profiles',
    description: 'Updates a user displayName across users and publicProfiles.',
  },
  {
    command: '/setxp',
    usage: '/setxp <target> <xp>',
    example: '/setxp #me 500',
    category: 'Users & Profiles',
    description: 'Sets exact experience points (0–1,000,000) on a user profile.',
  },
  {
    command: '/addxp',
    usage: '/addxp <target> <amount>',
    example: '/addxp #me 100',
    category: 'Users & Profiles',
    description: 'Adds XP (1–100,000) to a user public profile.',
  },
  {
    command: '/setleague',
    usage: '/setleague <target> <tier>',
    example: '/setleague #me Atelier',
    category: 'Users & Profiles',
    description: 'Assigns league standing: Bronze, Silver, Gold, or Atelier.',
  },
  {
    command: '/giveani',
    usage: '/giveani <target> <0-14|id>',
    example: '/giveani user@example.com 13',
    category: 'Users & Profiles',
    description: 'Grants and equips a profile entrance animation (1–14, with 13 = Sentinel Aegis [Mod], 14 = Sovereign Rift [Crown], or 0/none to clear). Run "/giveani list" to view numbers.',
  },
  {
    command: '/setrole',
    usage: '/setrole <target> <member|admin>',
    example: '/setrole #me admin',
    category: 'Users & Profiles',
    description: 'Updates stored account role label (member or admin).',
    ownerOnly: true,
  },
  {
    command: '/rankup',
    usage: '/rankup <target>',
    example: '/rankup @username',
    category: 'Users & Profiles',
    description: 'Owner-only: Promotes any user to Admin rank with full admin console access.',
    ownerOnly: true,
  },
  {
    command: '/rankdown',
    usage: '/rankdown <target>',
    example: '/rankdown @username',
    category: 'Users & Profiles',
    description: 'Owner-only: Removes Admin rank from a user and restores regular member access.',
    ownerOnly: true,
  },

  // SkillCoins & Wallets (7)
  {
    command: '/givem',
    usage: '/Givem #user #amount',
    example: '/Givem #me #10',
    category: 'SkillCoins & Wallets',
    description: 'Grants SkillCoins by UID, email, username, or #me (alias: /give).',
  },
  {
    command: '/takem',
    usage: '/Takem #user #amount',
    example: '/Takem #user #5',
    category: 'SkillCoins & Wallets',
    description: 'Deducts SkillCoins (alias: /take; prevents negative balance).',
  },
  {
    command: '/mint',
    usage: '/mint <amount>',
    example: '/mint 25',
    category: 'SkillCoins & Wallets',
    description: 'Shortcut to grant SkillCoins directly to your own admin wallet (#me).',
  },
  {
    command: '/setcoins',
    usage: '/setcoins <target> <amount>',
    example: '/setcoins #me 50',
    category: 'SkillCoins & Wallets',
    description: 'Sets a user wallet balance to an exact amount (0–100,000) and logs delta.',
  },
  {
    command: '/giveall',
    usage: '/giveall <amount>',
    example: '/giveall 5',
    category: 'SkillCoins & Wallets',
    description: 'Grants SkillCoins (1–1,000) to every active registered member.',
  },
  {
    command: '/resetwallet',
    usage: '/resetwallet <target>',
    example: '/resetwallet @username',
    category: 'SkillCoins & Wallets',
    description: 'Resets a user SkillCoin balance to 0 with an audit transaction.',
  },
  {
    command: '/tx',
    usage: '/tx <target> [limit]',
    example: '/tx #me 10',
    category: 'SkillCoins & Wallets',
    description: 'Displays recent SkillCoin ledger transactions for a target user.',
  },

  // Streaks (3)
  {
    command: '/streak',
    usage: '/streak <target>',
    example: '/streak #me',
    category: 'Streaks',
    description: 'Inspects current streak, longest streak, and last UTC claim date.',
  },
  {
    command: '/setstreak',
    usage: '/setstreak <target> <days>',
    example: '/setstreak #me 7',
    category: 'Streaks',
    description: 'Sets current streak days (0–3,650) and updates longest streak.',
  },
  {
    command: '/resetstreak',
    usage: '/resetstreak <target>',
    example: '/resetstreak #me',
    category: 'Streaks',
    description: 'Resets a user current streak to 0 and clears last claim date.',
  },

  // Courses & Skills (10)
  {
    command: '/courses',
    usage: '/courses [filter]',
    example: '/courses approved',
    category: 'Courses & Skills',
    description: 'Lists courses (filter by status or title/creator keyword).',
  },
  {
    command: '/approvecourse',
    usage: '/approvecourse <courseId>',
    example: '/approvecourse course_123',
    category: 'Courses & Skills',
    description: 'Approves a course so it appears publicly in the marketplace.',
  },
  {
    command: '/rejectcourse',
    usage: '/rejectcourse <courseId>',
    example: '/rejectcourse course_123',
    category: 'Courses & Skills',
    description: 'Marks a submitted course as rejected.',
  },
  {
    command: '/denycourse',
    usage: '/denycourse <courseId>',
    example: '/denycourse course_123',
    category: 'Courses & Skills',
    description: 'Marks a submitted or live course as denied/rejected (alias for /rejectcourse).',
  },
  {
    command: '/approvechange',
    usage: '/approvechange <courseId>',
    example: '/approvechange course_123',
    category: 'Courses & Skills',
    description: 'Approves and applies a pending course update request to the live course.',
  },
  {
    command: '/rejectchange',
    usage: '/rejectchange <courseId> [reason]',
    example: '/rejectchange course_123 Please clarify lesson notes.',
    category: 'Courses & Skills',
    description: 'Declines a pending course update request while keeping the unchanged course live.',
  },
  {
    command: '/suspendcourse',
    usage: '/suspendcourse <courseId>',
    example: '/suspendcourse course_123',
    category: 'Courses & Skills',
    description: 'Suspends a live course from marketplace enrollment.',
  },
  {
    command: '/setcourseprice',
    usage: '/setcourseprice <courseId> <0..50>',
    example: '/setcourseprice course_123 15',
    category: 'Courses & Skills',
    description: 'Changes a course price to 0 (Free) or 1–50 SkillCoins.',
  },
  {
    command: '/deletecourse',
    usage: '/deletecourse <courseId>',
    example: '/deletecourse course_123',
    category: 'Courses & Skills',
    description: 'Permanently deletes a course record from Firestore.',
  },
  {
    command: '/deletelesson',
    usage: '/deletelesson <courseId> <lessonId>',
    example: '/deletelesson course_123 lesson_456',
    category: 'Courses & Skills',
    description: 'Permanently deletes a specific lesson by its Lesson ID from a course.',
  },
  {
    command: '/skills',
    usage: '/skills [filter]',
    example: '/skills pending',
    category: 'Courses & Skills',
    description: 'Lists skill exchange listings by status or keyword.',
  },
  {
    command: '/approveskill',
    usage: '/approveskill <skillId>',
    example: '/approveskill skill_123',
    category: 'Courses & Skills',
    description: 'Approves a community skill listing for Discover.',
  },
  {
    command: '/rejectskill',
    usage: '/rejectskill <skillId>',
    example: '/rejectskill skill_123',
    category: 'Courses & Skills',
    description: 'Rejects a pending or published skill listing.',
  },
  {
    command: '/deleteskill',
    usage: '/deleteskill <skillId>',
    example: '/deleteskill skill_123',
    category: 'Courses & Skills',
    description: 'Permanently removes a skill listing.',
  },

  // Platform & Moderation (10)
  {
    command: '/swaps',
    usage: '/swaps [status]',
    example: '/swaps pending',
    category: 'Platform & Moderation',
    description: 'Lists peer-to-peer skill swap requests across the platform.',
  },
  {
    command: '/reports',
    usage: '/reports [status]',
    example: '/reports open',
    category: 'Platform & Moderation',
    description: 'Lists safety & moderation reports (open, resolved, or dismissed).',
  },
  {
    command: '/resolvereport',
    usage: '/resolvereport <id> [resolved|dismissed]',
    example: '/resolvereport rep_123 resolved',
    category: 'Platform & Moderation',
    description: 'Resolves or dismisses an open safety moderation report.',
  },
  {
    command: '/categories',
    usage: '/categories',
    example: '/categories',
    category: 'Platform & Moderation',
    description: 'Lists all SkillSwap skill and course categories.',
  },
  {
    command: '/addcategory',
    usage: '/addcategory <name>',
    example: '/addcategory "Digital Illustration"',
    category: 'Platform & Moderation',
    description: 'Creates a new SkillSwap category with auto-generated slug.',
  },
  {
    command: '/delcategory',
    usage: '/delcategory <idOrName>',
    example: '/delcategory cat_123',
    category: 'Platform & Moderation',
    description: 'Deletes a category matching the specified ID or exact name.',
  },
  {
    command: '/notify',
    usage: '/notify <target|all> <message>',
    example: '/notify #all Scheduled studio maintenance tonight.',
    category: 'Platform & Moderation',
    description: 'Sends a system notification to one user or broadcasts to all users.',
  },
  {
    command: '/broadcast',
    usage: '/broadcast <header|popup|both|off|status> <message>',
    example: '/broadcast header New curated courses open for enrollment!',
    category: 'Platform & Moderation',
    description: 'Publishes a site-wide header banner (1 / header) or post-credits popup (2 / popup). Use off to clear.',
  },
  {
    command: '/server',
    usage: '/server <status|set> [b2|archive] [https://your-worker.workers.dev]',
    example: '/server set archive https://skillswap-archive.you.workers.dev',
    category: 'Platform & Moderation',
    description: 'Switches the active storage backend between Backblaze B2 (b2) and Internet Archive via Cloudflare Worker proxy (archive).',
  },
  {
    command: '/serverswitch',
    usage: '/serverswitch <archive|b2|status> [https://your-worker.workers.dev]',
    example: '/serverswitch archive https://skillswap-archive.you.workers.dev',
    category: 'Platform & Moderation',
    description: 'Switches all storage (videos, docs, zips, thumbnails, avatars, certificates) between Internet Archive (CF Proxy) and Backblaze B2.',
  },
  {
    command: '/servertest',
    usage: '/servertest [archive|b2|all]',
    example: '/servertest',
    category: 'Platform & Moderation',
    description: 'Runs live server-side connectivity, auth, and CF Worker proxy diagnostics for Backblaze B2 and Internet Archive.',
  },
  {
    command: '/audit',
    usage: '/audit [limit]',
    example: '/audit 15',
    category: 'Platform & Moderation',
    description: 'Lists recent entries recorded in immutable adminAuditLogs.',
  },
  {
    command: '/stats',
    usage: '/stats',
    example: '/stats',
    category: 'Platform & Moderation',
    description: 'Displays live platform metrics (users, SC supply, courses, swaps, reports).',
  },
  {
    command: '/help',
    usage: '/help [category]',
    example: '/help',
    category: 'Platform & Moderation',
    description: 'Prints all admin & owner console commands and usage examples.',
  },
];

export function tokenizeAdminCommand(input: string): string[] {
  const tokens: string[] = [];
  let current = '';
  let quote: '"' | "'" | null = null;

  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i];
    if (quote) {
      if (ch === quote) {
        quote = null;
      } else {
        current += ch;
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (/\s/.test(ch)) {
      if (current.length > 0) {
        tokens.push(current);
        current = '';
      }
      continue;
    }
    current += ch;
  }

  if (current.length > 0) {
    tokens.push(current);
  }
  return tokens;
}
