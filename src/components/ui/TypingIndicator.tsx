import type { ActiveTyper } from '@/src/hooks/useChatTyping';

function formatTypingLabel(users: ActiveTyper[]): string {
  if (users.length === 0) return '';
  if (users.length === 1) {
    return `${users[0].displayName} is typing`;
  }
  if (users.length === 2) {
    return `${users[0].displayName} and ${users[1].displayName} are typing`;
  }
  const rest = users.length - 2;
  return `${users[0].displayName}, ${users[1].displayName}, and ${rest} ${
    rest === 1 ? 'other' : 'others'
  } are typing`;
}

export function TypingIndicator({ users }: { users: ActiveTyper[] }) {
  if (users.length === 0) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="flex items-center gap-2 px-4 pt-2 pb-0.5 text-[11px] font-medium text-[var(--text-muted)] sm:px-5"
    >
      <span className="inline-flex items-center gap-0.5" aria-hidden="true">
        <span
          className="h-1.5 w-1.5 animate-bounce rounded-full bg-[var(--brand-mint-ink)]"
          style={{ animationDelay: '0ms', animationDuration: '900ms' }}
        />
        <span
          className="h-1.5 w-1.5 animate-bounce rounded-full bg-[var(--brand-mint-ink)]"
          style={{ animationDelay: '150ms', animationDuration: '900ms' }}
        />
        <span
          className="h-1.5 w-1.5 animate-bounce rounded-full bg-[var(--brand-mint-ink)]"
          style={{ animationDelay: '300ms', animationDuration: '900ms' }}
        />
      </span>
      <span className="truncate">{formatTypingLabel(users)}…</span>
    </div>
  );
}
