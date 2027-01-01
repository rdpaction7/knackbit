import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  CalendarClock,
  Check,
  Clock,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import { useAuth } from '@/src/contexts/AuthContext';
import { useToast } from '@/src/components/ui/Toast';
import { MemberAvatar } from '@/src/components/ui/MemberAvatar';
import { useBodyScrollLock } from '@/src/hooks/useBodyScrollLock';
import {
  bookMentorSlot,
  getMentorAvailability,
  getNextDateForWeekday,
  listMyBookings,
  saveMentorAvailability,
  updateBookingStatus,
  WEEKDAY_LABELS,
} from '@/src/services/communityService';
import type {
  AvailabilityBooking,
  AvailabilitySlot,
  MentorAvailability,
} from '@/src/types';

interface MentorAvailabilityEditorModalProps {
  open: boolean;
  onClose: () => void;
  onSaved?: (avail: MentorAvailability) => void;
  onOpenConversation?: (convId: string) => void;
}

export function MentorAvailabilityEditorModal({
  open,
  onClose,
  onSaved,
  onOpenConversation,
}: MentorAvailabilityEditorModalProps) {
  const { user, profile } = useAuth();
  const { showToast } = useToast();

  const [tab, setTab] = useState<'schedule' | 'bookings'>('schedule');
  const [enabled, setEnabled] = useState(true);
  const [headline, setHeadline] = useState('');
  const [sessionMinutes, setSessionMinutes] = useState(30);
  const [timezone, setTimezone] = useState(() => {
    try {
      return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
    } catch {
      return 'UTC';
    }
  });
  const [slots, setSlots] = useState<AvailabilitySlot[]>([
    { dayOfWeek: 2, startTime: '16:00', endTime: '18:00' },
    { dayOfWeek: 4, startTime: '16:00', endTime: '18:00' },
  ]);
  const [bookings, setBookings] = useState<AvailabilityBooking[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);

  useBodyScrollLock(open, onClose);

  useEffect(() => {
    if (!open || !user) return;
    setLoading(true);
    void Promise.all([getMentorAvailability(user.uid), listMyBookings(user.uid).catch(() => [])])
      .then(([existing, bList]) => {
        if (existing) {
          setEnabled(existing.enabled);
          setHeadline(existing.headline);
          setSessionMinutes(existing.sessionMinutes);
          setTimezone(existing.timezone);
          setSlots(existing.slots);
        }
        setBookings(bList);
      })
      .finally(() => setLoading(false));
  }, [open, user?.uid]);

  if (!open || !user) return null;

  const addSlot = () => {
    if (slots.length >= 28) return;
    setSlots((prev) => [...prev, { dayOfWeek: 1, startTime: '10:00', endTime: '12:00' }]);
  };

  const updateSlot = (idx: number, patch: Partial<AvailabilitySlot>) => {
    setSlots((prev) => prev.map((s, i) => (i === idx ? { ...s, ...patch } : s)));
  };

  const removeSlot = (idx: number) => {
    setSlots((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const saved = await saveMentorAvailability({
        userId: user.uid,
        displayName: profile?.displayName || user.displayName || 'Mentor',
        avatarUrl: profile?.avatarUrl || '',
        timezone,
        sessionMinutes,
        headline,
        enabled,
        slots,
      });
      showToast('Mentor availability updated.', 'success');
      onSaved?.(saved);
      onClose();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to save availability.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleBookingAction = async (bookingId: string, status: AvailabilityBooking['status']) => {
    try {
      await updateBookingStatus(bookingId, status);
      setBookings((prev) => prev.map((b) => (b.id === bookingId ? { ...b, status } : b)));
      showToast(`Session marked ${status}.`, 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not update booking.', 'error');
    }
  };

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Manage mentor availability"
      onClick={onClose}
      className="ss-modal-overlay"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="lg-modal ss-modal-card max-w-xl rounded-[24px] p-5 sm:p-6"
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Close modal"
          className="absolute right-4 top-4 inline-flex h-8 w-8 items-center justify-center rounded-full text-[#5E5044] hover:bg-[#F3EDE2]"
        >
          <X className="h-4 w-4" />
        </button>

        <p className="text-xs font-semibold text-[var(--brand-mint-ink)]">Mentor Calendar</p>
        <h3 className="mt-1 font-brand-display text-2xl font-bold text-[#231B15]">
          Weekly office hours
        </h3>

        <div className="mt-4 flex items-center gap-5 border-b border-[#E2D8C8] text-xs">
          <button
            type="button"
            onClick={() => setTab('schedule')}
            className={`relative pb-2.5 font-medium ${
              tab === 'schedule' ? 'text-[#231B15]' : 'text-[#847566] hover:text-[#231B15]'
            }`}
          >
            Availability slots
            {tab === 'schedule' && (
              <span className="absolute inset-x-0 bottom-0 h-[2px] rounded-full bg-[#00D68F]" />
            )}
          </button>
          <button
            type="button"
            onClick={() => setTab('bookings')}
            className={`relative pb-2.5 font-medium ${
              tab === 'bookings' ? 'text-[#231B15]' : 'text-[#847566] hover:text-[#231B15]'
            }`}
          >
            Bookings ({bookings.length})
            {tab === 'bookings' && (
              <span className="absolute inset-x-0 bottom-0 h-[2px] rounded-full bg-[#FF5A36]" />
            )}
          </button>
        </div>

        {loading ? (
          <p className="py-12 text-center text-sm text-[#847566]">Loading your calendar...</p>
        ) : tab === 'schedule' ? (
          <form onSubmit={handleSave} className="mt-5 space-y-4">
            <label className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-[#E2D8C8] bg-[#FAF7F2] px-4 py-3 text-sm">
              <div>
                <p className="font-semibold text-[#231B15]">Accept 1-on-1 bookings</p>
                <p className="text-xs text-[#847566]">Learners can request a slot directly from your profile card.</p>
              </div>
              <input
                type="checkbox"
                checked={enabled}
                onChange={(e) => setEnabled(e.target.checked)}
                className="h-4 w-4 accent-[#004D40]"
              />
            </label>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-[#5E5044]">Session focus (optional)</label>
                <input
                  type="text"
                  maxLength={120}
                  value={headline}
                  onChange={(e) => setHeadline(e.target.value)}
                  placeholder="e.g. Portfolio critique & React pairing"
                  className="mt-1 w-full rounded-xl border border-[#E2D8C8] px-3.5 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#5E5044]">Session length</label>
                <select
                  value={sessionMinutes}
                  onChange={(e) => setSessionMinutes(Number(e.target.value))}
                  className="font-mono-tabular mt-1 w-full rounded-xl border border-[#E2D8C8] px-3 py-2 text-sm"
                >
                  <option value={15}>15 min</option>
                  <option value={30}>30 min</option>
                  <option value={45}>45 min</option>
                  <option value={60}>60 min</option>
                </select>
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between">
                <label className="text-xs font-medium text-[#5E5044]">Weekly slots ({timezone})</label>
                <button
                  type="button"
                  onClick={addSlot}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--brand-mint-ink)] hover:underline"
                >
                  <Plus className="h-3.5 w-3.5" /> Add slot
                </button>
              </div>

              <div className="mt-2.5 space-y-2">
                {slots.length === 0 ? (
                  <p className="rounded-xl border border-[#E2D8C8] py-4 text-center text-xs text-[#847566]">
                    No slots added yet.
                  </p>
                ) : (
                  slots.map((slot, idx) => (
                    <div
                      key={idx}
                      className="grid grid-cols-[1fr_1fr_auto] items-center gap-2 rounded-xl border border-[#E2D8C8] p-2 sm:grid-cols-12 sm:border-0 sm:p-0"
                    >
                      <select
                        aria-label="Day of week"
                        value={slot.dayOfWeek}
                        onChange={(e) => updateSlot(idx, { dayOfWeek: Number(e.target.value) })}
                        className="col-span-3 rounded-xl border border-[#E2D8C8] px-2.5 py-2 text-xs sm:col-span-4"
                      >
                        {WEEKDAY_LABELS.map((label, dayIdx) => (
                          <option key={label} value={dayIdx}>{label}</option>
                        ))}
                      </select>
                      <input
                        aria-label="Start time"
                        type="time"
                        value={slot.startTime}
                        onChange={(e) => updateSlot(idx, { startTime: e.target.value })}
                        className="font-mono-tabular min-w-0 rounded-xl border border-[#E2D8C8] px-2 py-2 text-xs sm:col-span-3"
                      />
                      <input
                        aria-label="End time"
                        type="time"
                        value={slot.endTime}
                        onChange={(e) => updateSlot(idx, { endTime: e.target.value })}
                        className="font-mono-tabular min-w-0 rounded-xl border border-[#E2D8C8] px-2 py-2 text-xs sm:col-span-3"
                      />
                      <button
                        type="button"
                        aria-label="Remove slot"
                        onClick={() => removeSlot(idx)}
                        className="inline-flex h-8 w-8 items-center justify-center rounded-full text-[#A1452C] hover:bg-[#FDF3EF] sm:col-span-2 sm:w-full"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))
                )}
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={onClose}
                className="rounded-full border border-[#E2D8C8] px-4 py-2 text-xs font-medium text-[#5E5044]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="rounded-full bg-[#231B15] px-5 py-2 text-xs font-medium text-[#FAF7F2] disabled:opacity-50"
              >
                {saving ? 'Saving...' : 'Save schedule'}
              </button>
            </div>
          </form>
        ) : (
          <div className="mt-5 divide-y divide-[#E2D8C8]">
            {bookings.length === 0 ? (
              <p className="py-10 text-center text-sm text-[#847566]">No session bookings yet.</p>
            ) : (
              bookings.map((b) => {
                const isMentor = b.mentorId === user.uid;
                return (
                  <div key={b.id} className="py-4 first:pt-0 last:pb-0">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <p className="text-sm font-semibold text-[#231B15]">{b.topic}</p>
                        <p className="mt-0.5 text-xs text-[#847566]">
                          {isMentor ? `With ${b.learnerName}` : `Mentor: ${b.mentorName}`} ·{' '}
                          <span className="font-mono-tabular">
                            {b.bookedDate} at {b.startTime} ({b.durationMinutes} min)
                          </span>
                        </p>
                      </div>
                      <span
                        className={`text-xs font-semibold capitalize ${
                          b.status === 'confirmed'
                            ? 'text-[var(--brand-mint-ink)]'
                            : b.status === 'pending'
                              ? 'text-[var(--brand-coral-ink)]'
                              : 'text-[#847566]'
                        }`}
                      >
                        {b.status}
                      </span>
                    </div>
                    {b.note && <p className="mt-1.5 text-xs text-[#5E5044]">{b.note}</p>}
                    <div className="mt-3 flex flex-wrap items-center gap-2">
                      {isMentor && b.status === 'pending' && (
                        <>
                          <button
                            type="button"
                            onClick={() => void handleBookingAction(b.id, 'confirmed')}
                            className="inline-flex items-center gap-1 rounded-full bg-[#231B15] px-3.5 py-1 text-xs font-medium text-[#FAF7F2]"
                          >
                            <Check className="h-3 w-3" /> Confirm
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleBookingAction(b.id, 'declined')}
                            className="rounded-full border border-[#E2D8C8] px-3.5 py-1 text-xs font-medium text-[#A1452C]"
                          >
                            Decline
                          </button>
                        </>
                      )}
                      {b.status === 'pending' && !isMentor && (
                        <button
                          type="button"
                          onClick={() => void handleBookingAction(b.id, 'cancelled')}
                          className="rounded-full border border-[#E2D8C8] px-3.5 py-1 text-xs font-medium text-[#5E5044]"
                        >
                          Cancel
                        </button>
                      )}
                      {onOpenConversation && (
                        <button
                          type="button"
                          onClick={() => {
                            onClose();
                            onOpenConversation(b.conversationId);
                          }}
                          className="rounded-full border border-[#E2D8C8] px-3.5 py-1 text-xs font-medium text-[#231B15] hover:bg-[#F3EDE2]"
                        >
                          Open chat
                        </button>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        )}
      </div>
    </div>,
    document.body
  );
}

interface BookMentorSlotModalProps {
  availability: MentorAvailability | null;
  onClose: () => void;
  onBooked: (convId: string) => void;
  onOpenAuth: () => void;
}

export function BookMentorSlotModal({
  availability,
  onClose,
  onBooked,
  onOpenAuth,
}: BookMentorSlotModalProps) {
  const { user, profile, isDemo } = useAuth();
  const { showToast } = useToast();

  const slotOptions = useMemo(() => {
    if (!availability) return [];
    return availability.slots.map((s, idx) => ({
      key: `${idx}-${s.dayOfWeek}-${s.startTime}`,
      label: `${WEEKDAY_LABELS[s.dayOfWeek]} ${s.startTime}–${s.endTime}`,
      nextDate: getNextDateForWeekday(s.dayOfWeek),
      startTime: s.startTime,
    }));
  }, [availability]);

  const [selectedKey, setSelectedKey] = useState('');
  const [topic, setTopic] = useState('');
  const [note, setNote] = useState('');
  const [booking, setBooking] = useState(false);

  useBodyScrollLock(Boolean(availability), onClose);

  useEffect(() => {
    setSelectedKey(slotOptions[0]?.key || '');
    setTopic('');
    setNote('');
  }, [availability?.userId]);

  if (!availability) return null;

  const chosen = slotOptions.find((o) => o.key === selectedKey) || slotOptions[0];

  const handleBook = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || isDemo) {
      onOpenAuth();
      return;
    }
    if (!chosen) return;
    setBooking(true);
    try {
      const res = await bookMentorSlot({
        mentor: availability,
        learnerId: user.uid,
        learnerName: profile?.displayName || user.displayName || 'Member',
        topic,
        note,
        bookedDate: chosen.nextDate,
        startTime: chosen.startTime,
      });
      showToast(`Slot requested for ${chosen.nextDate} at ${chosen.startTime}. Opening Messages.`, 'success');
      onClose();
      onBooked(res.conversationId);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to book slot.', 'error');
    } finally {
      setBooking(false);
    }
  };

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Book a session with ${availability.displayName}`}
      onClick={onClose}
      className="ss-modal-overlay"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="lg-modal ss-modal-card max-w-md rounded-[24px] p-5 sm:p-6"
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Close modal"
          className="absolute right-4 top-4 inline-flex h-8 w-8 items-center justify-center rounded-full text-[#5E5044] hover:bg-[#F3EDE2]"
        >
          <X className="h-4 w-4" />
        </button>

        <div className="flex items-center gap-3 pr-8">
          <MemberAvatar
            name={availability.displayName}
            seed={availability.userId}
            src={availability.avatarUrl}
            size={44}
            interactive={false}
          />
          <div>
            <p className="text-xs font-semibold text-[var(--brand-mint-ink)]">Book 1-on-1 slot</p>
            <h3 className="font-brand-display text-xl font-bold text-[#231B15]">
              {availability.displayName}
            </h3>
          </div>
        </div>
        <p className="mt-2 flex items-center gap-1.5 text-xs text-[#847566]">
          <Clock className="h-3.5 w-3.5" />
          <span className="font-mono-tabular">{availability.sessionMinutes} min</span> · {availability.timezone}
        </p>
        {availability.headline && (
          <p className="mt-2 text-xs text-[#5E5044]">{availability.headline}</p>
        )}

        <form onSubmit={handleBook} className="mt-5 space-y-4">
          <div>
            <label className="block text-xs font-medium text-[#5E5044]">Pick an upcoming slot</label>
            <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
              {slotOptions.map((opt) => {
                const active = opt.key === chosen?.key;
                return (
                  <button
                    key={opt.key}
                    type="button"
                    onClick={() => setSelectedKey(opt.key)}
                    className={`flex flex-col items-start rounded-xl border px-3 py-2 text-left text-xs transition-colors ${
                      active
                        ? 'border-[#004D40] bg-[#E6F8F1] text-[#231B15]'
                        : 'border-[#E2D8C8] text-[#5E5044] hover:bg-[#F3EDE2]'
                    }`}
                  >
                    <span className="font-mono-tabular font-semibold">{opt.label}</span>
                    <span className="font-mono-tabular text-[11px] opacity-80">Next: {opt.nextDate}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-[#5E5044]">Session topic</label>
            <input
              type="text"
              required
              minLength={2}
              maxLength={120}
              value={topic}
              onChange={(e) => setTopic(e.target.value)}
              placeholder="e.g. Review my portfolio grid"
              className="mt-1 w-full rounded-xl border border-[#E2D8C8] px-3.5 py-2.5 text-sm"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-[#5E5044]">Note (optional)</label>
            <textarea
              rows={2}
              maxLength={400}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Share a quick goal or link for prep."
              className="mt-1 w-full rounded-xl border border-[#E2D8C8] px-3.5 py-2.5 text-sm"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-full border border-[#E2D8C8] px-4 py-2 text-xs font-medium text-[#5E5044]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={booking || !chosen}
              className="inline-flex items-center gap-1.5 rounded-full bg-[#231B15] px-5 py-2 text-xs font-medium text-[#FAF7F2] disabled:opacity-50"
            >
              <CalendarClock className="h-3.5 w-3.5" />
              {booking ? 'Booking...' : 'Book & message'}
            </button>
          </div>
        </form>
      </div>
    </div>,
    document.body
  );
}
