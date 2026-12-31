import React, { useEffect, useState } from 'react';
import { Check, ChevronDown, Copy, Plus, Trash2 } from 'lucide-react';
import { useToast } from '@/src/components/ui/Toast';
import {
  computeDiscountedPrice,
  createCourseBundle,
  createPromoCode,
  deleteCourseBundle,
  deletePromoCode,
  listCreatorCourseBundles,
  listCreatorPromoCodes,
  normalizePromoCode,
  toggleCourseBundleActive,
  togglePromoCodeActive,
} from '@/src/services/growthService';
import type { Course, CourseBundle, CoursePromoCode } from '@/src/types';

interface CreatorBundlesPromosPanelProps {
  creatorId: string;
  creatorName: string;
  creatorCourses: Course[];
}

export function CreatorBundlesPromosPanel({
  creatorId,
  creatorName,
  creatorCourses,
}: CreatorBundlesPromosPanelProps) {
  const { showToast } = useToast();
  const approvedCourses = creatorCourses.filter((c) => c.status === 'approved');

  const [bundles, setBundles] = useState<CourseBundle[]>([]);
  const [promos, setPromos] = useState<CoursePromoCode[]>([]);
  const [loading, setLoading] = useState(true);

  // Bundle form
  const [bundleTitle, setBundleTitle] = useState('');
  const [bundleDesc, setBundleDesc] = useState('');
  const [selectedBundleIds, setSelectedBundleIds] = useState<string[]>([]);
  const [bundleDiscount, setBundleDiscount] = useState(20);
  const [creatingBundle, setCreatingBundle] = useState(false);

  // Promo form
  const [promoCourseId, setPromoCourseId] = useState('');
  const [promoCodeInput, setPromoCodeInput] = useState('');
  const [promoDiscount, setPromoDiscount] = useState(25);
  const [promoMaxUses, setPromoMaxUses] = useState(25);
  const [promoExpiry, setPromoExpiry] = useState('');
  const [creatingPromo, setCreatingPromo] = useState(false);
  const [copiedCode, setCopiedCode] = useState<string | null>(null);

  const loadData = async () => {
    setLoading(true);
    try {
      const [bList, pList] = await Promise.all([
        listCreatorCourseBundles(creatorId),
        listCreatorPromoCodes(creatorId),
      ]);
      setBundles(bList);
      setPromos(pList);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to load bundles & promo codes.', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadData();
    if (approvedCourses.length > 0 && !promoCourseId) {
      setPromoCourseId(approvedCourses[0].id);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [creatorId, creatorCourses.length]);

  const toggleBundleCourse = (courseId: string) => {
    setSelectedBundleIds((prev) => {
      if (prev.includes(courseId)) return prev.filter((id) => id !== courseId);
      if (prev.length >= 6) {
        showToast('Bundles support up to 6 courses.', 'info');
        return prev;
      }
      return [...prev, courseId];
    });
  };

  const pickedCourses = approvedCourses.filter((c) => selectedBundleIds.includes(c.id));
  const rawBundleTotal = pickedCourses.reduce((acc, c) => acc + Math.max(0, c.price), 0);
  const previewBundlePrice = computeDiscountedPrice(rawBundleTotal, bundleDiscount);

  const handleCreateBundle = async (e: React.FormEvent) => {
    e.preventDefault();
    if (pickedCourses.length < 2) {
      showToast('Select at least 2 approved courses.', 'error');
      return;
    }
    if (!bundleTitle.trim()) {
      showToast('Enter a bundle title.', 'error');
      return;
    }
    setCreatingBundle(true);
    try {
      await createCourseBundle({
        creatorId,
        creatorName,
        title: bundleTitle.trim(),
        description: bundleDesc.trim(),
        courses: pickedCourses,
        discountPercent: bundleDiscount,
      });
      setBundleTitle('');
      setBundleDesc('');
      setSelectedBundleIds([]);
      showToast('Course bundle published.', 'success');
      await loadData();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to create bundle.', 'error');
    } finally {
      setCreatingBundle(false);
    }
  };

  const handleCreatePromo = async (e: React.FormEvent) => {
    e.preventDefault();
    const course = approvedCourses.find((c) => c.id === promoCourseId);
    if (!course) {
      showToast('Select an approved course.', 'error');
      return;
    }
    if (course.price <= 0) {
      showToast('Promo codes apply to paid courses.', 'error');
      return;
    }
    const cleanCode = normalizePromoCode(promoCodeInput);
    if (cleanCode.length < 3) {
      showToast('Code must be at least 3 letters or numbers.', 'error');
      return;
    }
    setCreatingPromo(true);
    try {
      await createPromoCode({
        course,
        creatorId,
        code: cleanCode,
        discountPercent: promoDiscount,
        maxUses: promoMaxUses,
        expiresAt: promoExpiry,
      });
      setPromoCodeInput('');
      setPromoExpiry('');
      showToast(`Promo code ${cleanCode} created.`, 'success');
      await loadData();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to create promo code.', 'error');
    } finally {
      setCreatingPromo(false);
    }
  };

  const copyCode = async (code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      setCopiedCode(code);
      showToast(`Copied code: ${code}`, 'info');
      setTimeout(() => setCopiedCode(null), 1800);
    } catch {
      showToast(`Code: ${code}`, 'info');
    }
  };

  if (loading) {
    return (
      <div className="mt-8 space-y-6">
        <div className="h-36 animate-pulse rounded-2xl bg-[var(--lg-surface-subtle)]" />
        <div className="h-36 animate-pulse rounded-2xl bg-[var(--lg-surface-subtle)]" />
      </div>
    );
  }

  const paidCourses = approvedCourses.filter((c) => c.price > 0);

  return (
    <div className="mt-8 divide-y divide-[var(--lg-border)]">
      {/* Section 1: Course Bundles */}
      <section className="pb-12">
        <div className="max-w-2xl">
          <h2 className="font-serif-display text-2xl font-semibold tracking-tight text-[var(--text-espresso)]">
            Course bundles
          </h2>
          <p className="mt-1 text-sm text-[var(--text-umber)]">
            Package 2 to 6 approved courses together at a single discounted SkillCoins price.
          </p>
        </div>

        {approvedCourses.length < 2 ? (
          <p className="mt-6 text-sm text-[var(--text-muted)]">
            Publish at least 2 approved courses (with at least one paid course) to create a bundle.
          </p>
        ) : (
          <form onSubmit={(e) => void handleCreateBundle(e)} className="mt-7 space-y-6">
            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-medium text-[var(--text-umber)]">
                  Bundle title
                </label>
                <input
                  type="text"
                  maxLength={100}
                  value={bundleTitle}
                  onChange={(e) => setBundleTitle(e.target.value)}
                  placeholder="Complete Design Foundations"
                  className="mt-1.5 min-h-[42px] w-full rounded-xl border border-[var(--lg-input-border)] bg-[var(--lg-input-bg)] px-3.5 py-2 text-sm text-[var(--text-espresso)] focus:outline-none"
                />
              </div>
              <div>
                <div className="flex items-center justify-between text-xs">
                  <label className="font-medium text-[var(--text-umber)]">Discount</label>
                  <span className="font-mono-tabular font-semibold text-[var(--brand-mint-ink)]">
                    {bundleDiscount}% off
                  </span>
                </div>
                <input
                  type="range"
                  min={5}
                  max={70}
                  step={5}
                  value={bundleDiscount}
                  onChange={(e) => setBundleDiscount(Number(e.target.value))}
                  className="mt-4 w-full cursor-pointer accent-[#00D68F]"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-[var(--text-umber)]">
                Short description (optional)
              </label>
              <input
                type="text"
                maxLength={400}
                value={bundleDesc}
                onChange={(e) => setBundleDesc(e.target.value)}
                placeholder="What learners gain by taking these courses together"
                className="mt-1.5 min-h-[42px] w-full rounded-xl border border-[var(--lg-input-border)] bg-[var(--lg-input-bg)] px-3.5 py-2 text-sm text-[var(--text-espresso)] focus:outline-none"
              />
            </div>

            <div>
              <div className="flex items-baseline justify-between">
                <p className="text-xs font-medium text-[var(--text-umber)]">
                  Include courses
                </p>
                <span className="font-mono-tabular text-xs text-[var(--text-muted)]">
                  {selectedBundleIds.length} of 6 selected
                </span>
              </div>
              <div className="mt-2 divide-y divide-[var(--lg-border)] border-y border-[var(--lg-border)]">
                {approvedCourses.map((c) => {
                  const picked = selectedBundleIds.includes(c.id);
                  return (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => toggleBundleCourse(c.id)}
                      className={`flex w-full items-center justify-between gap-4 px-2 py-3 text-left transition-colors hover:bg-[var(--lg-surface-hover)] ${
                        picked ? 'text-[var(--text-espresso)]' : 'text-[var(--text-umber)]'
                      }`}
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <span
                          className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-md border transition-colors ${
                            picked
                              ? 'border-[var(--brand-pine)] bg-[var(--lg-cta-bg)] text-[var(--lg-cta-text)]'
                              : 'border-[var(--lg-input-border)] bg-transparent'
                          }`}
                        >
                          {picked && <Check className="h-3.5 w-3.5" />}
                        </span>
                        <span className="truncate text-sm font-medium">{c.title}</span>
                      </div>
                      <span className="font-mono-tabular shrink-0 text-sm text-[var(--text-muted)]">
                        {c.price === 0 ? 'Free' : `${c.price} SC`}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
              <div className="font-mono-tabular flex items-baseline gap-2.5 text-sm">
                <span className="text-[var(--text-muted)]">Bundle price</span>
                {rawBundleTotal > 0 && (
                  <span className="text-[var(--text-muted)] line-through">{rawBundleTotal} SC</span>
                )}
                <span className="text-2xl font-semibold text-[var(--text-espresso)]">
                  {previewBundlePrice} SC
                </span>
              </div>
              <button
                type="submit"
                disabled={creatingBundle || pickedCourses.length < 2 || rawBundleTotal < 1}
                className="inline-flex min-h-[42px] shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-full bg-[var(--lg-cta-bg)] px-6 py-2 text-xs font-semibold text-[var(--lg-cta-text)] transition-colors hover:bg-[var(--lg-cta-hover)] disabled:opacity-45"
              >
                <Plus className="h-3.5 w-3.5" />
                {creatingBundle ? 'Publishing...' : 'Publish bundle'}
              </button>
            </div>
          </form>
        )}

        {bundles.length > 0 && (
          <div className="mt-10">
            <p className="text-xs font-medium text-[var(--text-muted)]">Published bundles</p>
            <div className="mt-2 divide-y divide-[var(--lg-border)] border-t border-[var(--lg-border)]">
              {bundles.map((b) => (
                <div
                  key={b.id}
                  className="flex flex-col justify-between gap-4 py-5 sm:flex-row sm:items-center"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-xs text-[var(--text-muted)]">
                      <span className={b.active ? 'font-medium text-[var(--brand-mint-ink)]' : ''}>
                        {b.active ? 'Active' : 'Paused'}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono-tabular">{b.discountPercent}% off</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono-tabular">{b.enrollmentsCount} sold</span>
                    </div>
                    <p className="mt-1 truncate font-serif-display text-lg font-semibold text-[var(--text-espresso)]">
                      {b.title}
                    </p>
                    <p className="mt-0.5 truncate text-xs text-[var(--text-umber)]">
                      {b.courseTitles.join(' · ')}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-3">
                    <span className="font-mono-tabular text-sm font-semibold text-[var(--text-espresso)]">
                      {b.bundlePrice} SC
                    </span>
                    <button
                      type="button"
                      onClick={async () => {
                        await toggleCourseBundleActive(b.id, !b.active);
                        await loadData();
                      }}
                      className="min-h-[36px] whitespace-nowrap rounded-full border border-[var(--lg-border)] px-4 py-1.5 text-xs font-medium text-[var(--text-espresso)] hover:bg-[var(--lg-surface-hover)]"
                    >
                      {b.active ? 'Pause' : 'Resume'}
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        await deleteCourseBundle(b.id);
                        showToast('Bundle deleted.', 'info');
                        await loadData();
                      }}
                      aria-label={`Delete bundle ${b.title}`}
                      className="inline-flex h-[36px] w-[36px] items-center justify-center rounded-full border border-[var(--lg-border)] text-[var(--text-muted)] transition-colors hover:border-[var(--lg-danger-border)] hover:bg-[var(--lg-danger-bg)] hover:text-[var(--lg-danger-text)]"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* Section 2: Promo Codes */}
      <section className="pt-12">
        <div className="max-w-2xl">
          <h2 className="font-serif-display text-2xl font-semibold tracking-tight text-[var(--text-espresso)]">
            Promo codes
          </h2>
          <p className="mt-1 text-sm text-[var(--text-umber)]">
            Share limited-use SkillCoins discount codes for any paid course.
          </p>
        </div>

        {paidCourses.length === 0 ? (
          <p className="mt-6 text-sm text-[var(--text-muted)]">
            Publish at least one paid approved course to create promo codes.
          </p>
        ) : (
          <form onSubmit={(e) => void handleCreatePromo(e)} className="mt-7 space-y-5">
            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-medium text-[var(--text-umber)]">Course</label>
                <div className="relative mt-1.5">
                  <select
                    value={promoCourseId}
                    onChange={(e) => setPromoCourseId(e.target.value)}
                    className="min-h-[42px] w-full appearance-none rounded-xl border border-[var(--lg-input-border)] bg-[var(--lg-input-bg)] py-2 pl-3.5 pr-9 text-sm text-[var(--text-espresso)] focus:outline-none"
                  >
                    {paidCourses.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.title} ({c.price} SC)
                      </option>
                    ))}
                  </select>
                  <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]" />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-[var(--text-umber)]">
                  Code name
                </label>
                <input
                  type="text"
                  maxLength={24}
                  value={promoCodeInput}
                  onChange={(e) => setPromoCodeInput(normalizePromoCode(e.target.value))}
                  placeholder="LAUNCH25"
                  className="font-mono-tabular mt-1.5 min-h-[42px] w-full rounded-xl border border-[var(--lg-input-border)] bg-[var(--lg-input-bg)] px-3.5 py-2 text-sm uppercase text-[var(--text-espresso)] focus:outline-none"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-5 sm:grid-cols-3">
              <div>
                <label className="block text-xs font-medium text-[var(--text-umber)]">
                  Discount %
                </label>
                <input
                  type="number"
                  min={5}
                  max={90}
                  value={promoDiscount}
                  onChange={(e) => setPromoDiscount(Number(e.target.value))}
                  className="font-mono-tabular mt-1.5 min-h-[42px] w-full rounded-xl border border-[var(--lg-input-border)] bg-[var(--lg-input-bg)] px-3.5 py-2 text-sm text-[var(--text-espresso)] focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[var(--text-umber)]">
                  Max uses
                </label>
                <input
                  type="number"
                  min={1}
                  max={1000}
                  value={promoMaxUses}
                  onChange={(e) => setPromoMaxUses(Number(e.target.value))}
                  className="font-mono-tabular mt-1.5 min-h-[42px] w-full rounded-xl border border-[var(--lg-input-border)] bg-[var(--lg-input-bg)] px-3.5 py-2 text-sm text-[var(--text-espresso)] focus:outline-none"
                />
              </div>
              <div className="col-span-2 sm:col-span-1">
                <label className="block text-xs font-medium text-[var(--text-umber)]">
                  Expiry (optional)
                </label>
                <input
                  type="date"
                  value={promoExpiry}
                  onChange={(e) => setPromoExpiry(e.target.value)}
                  className="mt-1.5 min-h-[42px] w-full rounded-xl border border-[var(--lg-input-border)] bg-[var(--lg-input-bg)] px-3.5 py-2 text-sm text-[var(--text-espresso)] focus:outline-none"
                />
              </div>
            </div>

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={creatingPromo}
                className="inline-flex min-h-[42px] shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-full bg-[var(--lg-cta-bg)] px-6 py-2 text-xs font-semibold text-[var(--lg-cta-text)] transition-colors hover:bg-[var(--lg-cta-hover)] disabled:opacity-45"
              >
                <Plus className="h-3.5 w-3.5" />
                {creatingPromo ? 'Creating...' : 'Create promo code'}
              </button>
            </div>
          </form>
        )}

        {promos.length > 0 && (
          <div className="mt-10">
            <p className="text-xs font-medium text-[var(--text-muted)]">Active &amp; paused codes</p>
            <div className="mt-2 divide-y divide-[var(--lg-border)] border-t border-[var(--lg-border)]">
              {promos.map((p) => (
                <div
                  key={p.id}
                  className="flex flex-col justify-between gap-4 py-4 sm:flex-row sm:items-center"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5">
                      <button
                        type="button"
                        onClick={() => void copyCode(p.code)}
                        className="font-mono-tabular inline-flex items-center gap-1.5 text-sm font-semibold text-[var(--brand-pine)] hover:underline"
                      >
                        {copiedCode === p.code ? (
                          <Check className="h-3.5 w-3.5 text-[var(--brand-mint-ink)]" />
                        ) : (
                          <Copy className="h-3.5 w-3.5" />
                        )}
                        {p.code}
                      </button>
                      <span aria-hidden="true" className="text-[var(--text-muted)]">·</span>
                      <span className="font-mono-tabular text-xs font-medium text-[var(--brand-mint-ink)]">
                        {p.discountPercent}% off
                      </span>
                      <span aria-hidden="true" className="text-[var(--text-muted)]">·</span>
                      <span className="font-mono-tabular text-xs text-[var(--text-muted)]">
                        {p.usedCount}/{p.maxUses} used
                        {p.expiresAt ? ` · ends ${p.expiresAt}` : ''}
                        {!p.active ? ' · paused' : ''}
                      </span>
                    </div>
                    <p className="mt-1 truncate text-xs text-[var(--text-umber)]">{p.courseTitle}</p>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <button
                      type="button"
                      onClick={async () => {
                        await togglePromoCodeActive(p.id, !p.active);
                        await loadData();
                      }}
                      className="min-h-[36px] whitespace-nowrap rounded-full border border-[var(--lg-border)] px-4 py-1.5 text-xs font-medium text-[var(--text-espresso)] hover:bg-[var(--lg-surface-hover)]"
                    >
                      {p.active ? 'Pause' : 'Resume'}
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        await deletePromoCode(p.id);
                        showToast('Promo code deleted.', 'info');
                        await loadData();
                      }}
                      aria-label={`Delete promo code ${p.code}`}
                      className="inline-flex h-[36px] w-[36px] items-center justify-center rounded-full border border-[var(--lg-border)] text-[var(--text-muted)] transition-colors hover:border-[var(--lg-danger-border)] hover:bg-[var(--lg-danger-bg)] hover:text-[var(--lg-danger-text)]"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
