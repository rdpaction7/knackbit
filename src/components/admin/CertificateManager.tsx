import React, { useEffect, useMemo, useState } from 'react';
import {
  Award,
  Check,
  Download,
  Eye,
  Plus,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { useToast } from '@/src/components/ui/Toast';
import { ConfirmDialog } from '@/src/components/ui/ConfirmDialog';
import {
  CertificatePreviewCard,
  CertificatePreviewModal,
} from '@/src/components/certificates/CertificatePreviewCard';
import {
  BUILTIN_CERTIFICATE_TEMPLATES,
  CERTIFICATE_LAYOUT_OPTIONS,
  formatCertificateDate,
  templatePreviewToCertificate,
  validateHexColor,
} from '@/src/lib/certificates';
import { downloadCertificatePdf } from '@/src/lib/certificatePdf';
import { EMBEDDED_COURSES } from '@/src/lib/embeddedCourses';
import {
  adminDeleteCertificateTemplate,
  adminListCertificates,
  adminSaveCertificateTemplate,
  adminSetCertificateRevoked,
  adminSetCourseCertificateSetting,
  adminSetDefaultCertificateTemplate,
  listCertificateTemplates,
  listCourseCertificateSettings,
} from '@/src/services/firestoreService';
import type {
  Certificate,
  CertificateLayoutStyle,
  CertificateTemplate,
  Course,
  CourseCertificateSetting,
} from '@/src/types';

interface CertificateManagerProps {
  adminUid: string;
  liveCourses: Course[];
}

interface TemplateDraft {
  id: string;
  name: string;
  layoutStyle: CertificateLayoutStyle;
  title: string;
  subtitle: string;
  bodyText: string;
  issuerName: string;
  issuerTitle: string;
  accentColor: string;
  secondaryColor: string;
  showSeal: boolean;
  showBorder: boolean;
  isDefault: boolean;
  active: boolean;
}

function makeDraftFromTemplate(tpl: CertificateTemplate): TemplateDraft {
  return {
    id: tpl.id,
    name: tpl.name,
    layoutStyle: tpl.layoutStyle,
    title: tpl.title,
    subtitle: tpl.subtitle,
    bodyText: tpl.bodyText,
    issuerName: tpl.issuerName,
    issuerTitle: tpl.issuerTitle,
    accentColor: tpl.accentColor,
    secondaryColor: tpl.secondaryColor,
    showSeal: tpl.showSeal,
    showBorder: tpl.showBorder,
    isDefault: tpl.isDefault,
    active: tpl.active,
  };
}

function makeBlankDraft(): TemplateDraft {
  return {
    id: '',
    name: 'New SkillSwap Template',
    layoutStyle: 'classic-editorial',
    title: 'Certificate of Completion',
    subtitle: 'Official SkillSwap Credential',
    bodyText:
      'This certifies that the learner named below has successfully completed all required lessons and studio coursework in',
    issuerName: 'SkillSwap Academy',
    issuerTitle: 'Peer-to-Peer Skill & Course Studio',
    accentColor: '#8C6239',
    secondaryColor: '#231B15',
    showSeal: true,
    showBorder: true,
    isDefault: false,
    active: true,
  };
}

export function CertificateManager({ adminUid, liveCourses }: CertificateManagerProps) {
  const { showToast } = useToast();
  const [subTab, setSubTab] = useState<'templates' | 'courses' | 'issued'>('templates');
  const [loading, setLoading] = useState(true);

  const [templates, setTemplates] = useState<CertificateTemplate[]>([]);
  const [courseSettings, setCourseSettings] = useState<CourseCertificateSetting[]>([]);
  const [issuedCerts, setIssuedCerts] = useState<Certificate[]>([]);

  const [draft, setDraft] = useState<TemplateDraft>(() =>
    makeDraftFromTemplate(BUILTIN_CERTIFICATE_TEMPLATES[0])
  );
  const [savingTemplate, setSavingTemplate] = useState(false);

  const [courseSearch, setCourseSearch] = useState('');
  const [courseFilter, setCourseFilter] = useState<'all' | 'enabled' | 'disabled'>('all');
  const [updatingCourseId, setUpdatingCourseId] = useState<string | null>(null);

  const [certSearch, setCertSearch] = useState('');
  const [previewCert, setPreviewCert] = useState<Certificate | null>(null);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);

  const [confirmState, setConfirmState] = useState<{
    title: string;
    description: string;
    confirmLabel: string;
    run: () => Promise<void>;
  } | null>(null);

  const loadCertificateData = async () => {
    setLoading(true);
    try {
      const [tplList, settingsList, certList] = await Promise.all([
        listCertificateTemplates().catch(() => []),
        listCourseCertificateSettings().catch(() => []),
        adminListCertificates().catch(() => []),
      ]);
      setTemplates(tplList);
      setCourseSettings(settingsList);
      setIssuedCerts(certList);
      if (tplList.length > 0 && !draft.id) {
        const defaultOrFirst = tplList.find((t) => t.isDefault) || tplList[0];
        setDraft(makeDraftFromTemplate(defaultOrFirst));
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadCertificateData();
  }, []);

  const settingsMap = useMemo(() => {
    const map = new Map<string, CourseCertificateSetting>();
    for (const s of courseSettings) {
      map.set(s.courseId, s);
    }
    return map;
  }, [courseSettings]);

  const allManageableCourses = useMemo(() => {
    const map = new Map<string, { course: Course; origin: 'live' | 'studio' }>();
    for (const c of liveCourses) {
      map.set(c.id, { course: c, origin: 'live' });
    }
    for (const c of EMBEDDED_COURSES) {
      if (!map.has(c.id)) {
        map.set(c.id, { course: c, origin: 'studio' });
      }
    }
    return Array.from(map.values());
  }, [liveCourses]);

  const filteredCourses = useMemo(() => {
    const q = courseSearch.trim().toLowerCase();
    return allManageableCourses.filter(({ course }) => {
      const setting = settingsMap.get(course.id);
      const enabled = setting ? setting.certificateEnabled !== false : true;
      if (courseFilter === 'enabled' && !enabled) return false;
      if (courseFilter === 'disabled' && enabled) return false;
      if (!q) return true;
      return (
        course.title.toLowerCase().includes(q) ||
        course.category.toLowerCase().includes(q) ||
        course.creatorName.toLowerCase().includes(q) ||
        course.id.toLowerCase().includes(q)
      );
    });
  }, [allManageableCourses, settingsMap, courseSearch, courseFilter]);

  const filteredIssuedCerts = useMemo(() => {
    const q = certSearch.trim().toLowerCase();
    if (!q) return issuedCerts;
    return issuedCerts.filter(
      (c) =>
        c.certificateCode.toLowerCase().includes(q) ||
        c.studentName.toLowerCase().includes(q) ||
        c.courseTitle.toLowerCase().includes(q) ||
        c.userId.toLowerCase().includes(q)
    );
  }, [issuedCerts, certSearch]);

  const previewCertificateObject = useMemo(() => {
    const asTpl: CertificateTemplate = {
      id: draft.id || 'draft-preview',
      name: draft.name,
      layoutStyle: draft.layoutStyle,
      title: draft.title,
      subtitle: draft.subtitle,
      bodyText: draft.bodyText,
      issuerName: draft.issuerName,
      issuerTitle: draft.issuerTitle,
      accentColor: validateHexColor(draft.accentColor, '#8C6239'),
      secondaryColor: validateHexColor(draft.secondaryColor, '#231B15'),
      showSeal: draft.showSeal,
      showBorder: draft.showBorder,
      isDefault: draft.isDefault,
      active: draft.active,
      updatedBy: adminUid,
      createdAt: null,
      updatedAt: null,
    };
    return templatePreviewToCertificate(asTpl);
  }, [draft, adminUid]);

  const handleSaveTemplate = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingTemplate(true);
    try {
      const saved = await adminSaveCertificateTemplate(adminUid, {
        id: draft.id || undefined,
        name: draft.name,
        layoutStyle: draft.layoutStyle,
        title: draft.title,
        subtitle: draft.subtitle,
        bodyText: draft.bodyText,
        issuerName: draft.issuerName,
        issuerTitle: draft.issuerTitle,
        accentColor: validateHexColor(draft.accentColor, '#8C6239'),
        secondaryColor: validateHexColor(draft.secondaryColor, '#231B15'),
        showSeal: draft.showSeal,
        showBorder: draft.showBorder,
        isDefault: draft.isDefault,
        active: draft.active,
      });
      setDraft(makeDraftFromTemplate(saved));
      showToast(`Saved template "${saved.name}".`, 'success');
      await loadCertificateData();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to save template.', 'error');
    } finally {
      setSavingTemplate(false);
    }
  };

  const handleToggleCourseCertificate = async (course: Course, nextEnabled: boolean, templateId?: string) => {
    setUpdatingCourseId(course.id);
    try {
      await adminSetCourseCertificateSetting(adminUid, {
        courseId: course.id,
        courseTitle: course.title,
        certificateEnabled: nextEnabled,
        templateId: templateId ?? settingsMap.get(course.id)?.templateId ?? '',
      });
      showToast(
        `${nextEnabled ? 'Enabled' : 'Disabled'} certificates for "${course.title}".`,
        nextEnabled ? 'success' : 'info'
      );
      await loadCertificateData();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to update course certificate setting.', 'error');
    } finally {
      setUpdatingCourseId(null);
    }
  };

  const handleCourseTemplateChange = async (course: Course, templateId: string) => {
    setUpdatingCourseId(course.id);
    const currentEnabled = settingsMap.get(course.id)?.certificateEnabled !== false;
    try {
      await adminSetCourseCertificateSetting(adminUid, {
        courseId: course.id,
        courseTitle: course.title,
        certificateEnabled: currentEnabled,
        templateId,
      });
      showToast(`Updated certificate template for "${course.title}".`, 'success');
      await loadCertificateData();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to assign template.', 'error');
    } finally {
      setUpdatingCourseId(null);
    }
  };

  const enabledCount = allManageableCourses.filter(({ course }) => {
    const setting = settingsMap.get(course.id);
    return setting ? setting.certificateEnabled !== false : true;
  }).length;

  return (
    <div className="mt-6 space-y-6">
      {/* Sub-navigation & Summary Header */}
      <div className="flex flex-col justify-between gap-4 rounded-2xl border border-[#E2D8C8] bg-[#FFFDF9] p-5 sm:flex-row sm:items-center">
        <div>
          <div className="flex items-center gap-2">
            <Award className="h-5 w-5 text-[#8C6239]" />
            <h2 className="font-serif-display text-xl font-semibold text-[#231B15]">
              Certificate Templates, Course Controls &amp; Registry
            </h2>
          </div>
          <p className="mt-1 text-xs text-[#5E5044]">
            {templates.length} saved template{templates.length === 1 ? '' : 's'} · {enabledCount}/
            {allManageableCourses.length} courses enabled · {issuedCerts.length} issued certificate
            {issuedCerts.length === 1 ? '' : 's'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex flex-wrap gap-1 rounded-lg bg-[#F3EDE2] p-1">
            {(
              [
                { id: 'templates', label: `Templates (${templates.length})` },
                { id: 'courses', label: `Course Controls (${allManageableCourses.length})` },
                { id: 'issued', label: `Issued (${issuedCerts.length})` },
              ] as const
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setSubTab(item.id)}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                  subTab === item.id
                    ? 'bg-[#FFFDF9] text-[#231B15] shadow-xs'
                    : 'text-[#5E5044] hover:text-[#231B15]'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => void loadCertificateData()}
            disabled={loading}
            className="inline-flex items-center gap-1 rounded-lg border border-[#E2D8C8] bg-[#FAF7F2] px-3 py-1.5 text-xs font-medium text-[#5E5044] hover:text-[#231B15] disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </div>

      {/* Sub-tab 1: Templates Editor + Live Preview */}
      {subTab === 'templates' && (
        <div className="grid gap-6 lg:grid-cols-12">
          {/* Left: Saved Templates & Built-in Presets */}
          <div className="space-y-4 lg:col-span-5">
            <section className="rounded-2xl border border-[#E2D8C8] bg-[#FFFDF9] p-5">
              <div className="flex items-center justify-between gap-2 border-b border-[#E2D8C8] pb-3">
                <h3 className="font-serif-display text-lg font-semibold text-[#231B15]">
                  Saved Templates
                </h3>
                <button
                  type="button"
                  onClick={() => setDraft(makeBlankDraft())}
                  className="inline-flex items-center gap-1 rounded-lg bg-[#231B15] px-3 py-1.5 text-xs font-medium text-[#FAF7F2] hover:bg-[#3A2E25]"
                >
                  <Plus className="h-3.5 w-3.5" />
                  New Template
                </button>
              </div>

              {templates.length === 0 ? (
                <p className="py-5 text-xs text-[#5E5044]">
                  No custom templates saved to Firestore yet. SkillSwap uses the built-in studio templates automatically until you save one below.
                </p>
              ) : (
                <div className="mt-3 space-y-2.5">
                  {templates.map((tpl) => {
                    const selected = draft.id === tpl.id;
                    return (
                      <div
                        key={tpl.id}
                        className={`rounded-xl border p-3.5 transition-colors ${
                          selected
                            ? 'border-[#8C6239] bg-[#F3EDE2]/65'
                            : 'border-[#E2D8C8] bg-[#FAF7F2]/50'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <p className="truncate text-sm font-semibold text-[#231B15]">
                                {tpl.name}
                              </p>
                              {tpl.isDefault && (
                                <span className="rounded-full bg-[#EEF3EA] px-2 py-0.5 text-[10px] font-semibold text-[#4E5D42]">
                                  Default
                                </span>
                              )}
                              {!tpl.active && (
                                <span className="rounded-full bg-[#FDF3EF] px-2 py-0.5 text-[10px] font-semibold text-[#A1452C]">
                                  Inactive
                                </span>
                              )}
                            </div>
                            <p className="mt-0.5 text-[11px] text-[#5E5044]">
                              {tpl.layoutStyle} · {tpl.title}
                            </p>
                          </div>

                          <div className="flex shrink-0 items-center gap-1">
                            <button
                              type="button"
                              onClick={() => setDraft(makeDraftFromTemplate(tpl))}
                              className="rounded-md border border-[#E2D8C8] bg-[#FFFDF9] px-2.5 py-1 text-[11px] font-medium text-[#231B15] hover:bg-[#F3EDE2]"
                            >
                              Edit
                            </button>
                            {!tpl.isDefault && (
                              <button
                                type="button"
                                onClick={async () => {
                                  await adminSetDefaultCertificateTemplate(adminUid, tpl.id);
                                  showToast(`"${tpl.name}" set as default template.`, 'success');
                                  await loadCertificateData();
                                }}
                                className="rounded-md border border-[#E2D8C8] bg-[#FFFDF9] px-2 py-1 text-[11px] font-medium text-[#4E5D42] hover:bg-[#EEF3EA]"
                              >
                                Set Default
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() =>
                                setConfirmState({
                                  title: 'Delete Certificate Template',
                                  description: `Delete "${tpl.name}"? Previously issued certificates keep their embedded styling.`,
                                  confirmLabel: 'Delete Template',
                                  run: async () => {
                                    await adminDeleteCertificateTemplate(tpl.id);
                                    if (draft.id === tpl.id) setDraft(makeBlankDraft());
                                    showToast(`Deleted "${tpl.name}".`, 'info');
                                    await loadCertificateData();
                                  },
                                })
                              }
                              aria-label={`Delete ${tpl.name}`}
                              className="rounded-md border border-[#C86D51]/40 p-1 text-[#A1452C] hover:bg-[#FDF3EF]"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Quick-Load Built-in Presets */}
              <div className="mt-5 border-t border-[#E2D8C8] pt-4">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-[#5E5044]">
                  <Sparkles className="h-3.5 w-3.5 text-[#8C6239]" />
                  <span>Quick-Load Built-in Presets</span>
                </div>
                <div className="mt-2.5 grid grid-cols-1 gap-2 sm:grid-cols-3 lg:grid-cols-1">
                  {BUILTIN_CERTIFICATE_TEMPLATES.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => setDraft(makeDraftFromTemplate(preset))}
                      className="flex items-center justify-between rounded-lg border border-[#E2D8C8] bg-[#FAF7F2] px-3 py-2 text-left text-xs hover:bg-[#F3EDE2]"
                    >
                      <span className="font-medium text-[#231B15]">{preset.name}</span>
                      <span className="text-[11px] text-[#8C6239]">Load into editor</span>
                    </button>
                  ))}
                </div>
              </div>
            </section>
          </div>

          {/* Right: Live Editor Form + Live Preview */}
          <div className="space-y-6 lg:col-span-7">
            <form
              onSubmit={handleSaveTemplate}
              className="space-y-4 rounded-2xl border border-[#E2D8C8] bg-[#FFFDF9] p-5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E2D8C8] pb-3">
                <h3 className="font-serif-display text-lg font-semibold text-[#231B15]">
                  {draft.id ? `Editing: ${draft.name}` : 'Create Certificate Template'}
                </h3>
                {draft.id && (
                  <span className="font-mono-tabular text-[11px] text-[#847566]">ID: {draft.id}</span>
                )}
              </div>

              <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-medium text-[#5E5044]">Template Name</label>
                  <input
                    type="text"
                    required
                    maxLength={80}
                    value={draft.name}
                    onChange={(e) => setDraft((prev) => ({ ...prev, name: e.target.value }))}
                    className="mt-1 w-full rounded-lg border border-[#E2D8C8] bg-[#FAF7F2] px-3 py-2 text-xs text-[#231B15]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#5E5044]">Layout Style</label>
                  <select
                    value={draft.layoutStyle}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        layoutStyle: e.target.value as CertificateLayoutStyle,
                      }))
                    }
                    className="mt-1 w-full rounded-lg border border-[#E2D8C8] bg-[#FAF7F2] px-3 py-2 text-xs text-[#231B15]"
                  >
                    {CERTIFICATE_LAYOUT_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-medium text-[#5E5044]">Certificate Heading</label>
                  <input
                    type="text"
                    required
                    maxLength={100}
                    value={draft.title}
                    onChange={(e) => setDraft((prev) => ({ ...prev, title: e.target.value }))}
                    className="mt-1 w-full rounded-lg border border-[#E2D8C8] bg-[#FAF7F2] px-3 py-2 text-xs text-[#231B15]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#5E5044]">Subtitle / Eyebrow</label>
                  <input
                    type="text"
                    maxLength={140}
                    value={draft.subtitle}
                    onChange={(e) => setDraft((prev) => ({ ...prev, subtitle: e.target.value }))}
                    className="mt-1 w-full rounded-lg border border-[#E2D8C8] bg-[#FAF7F2] px-3 py-2 text-xs text-[#231B15]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-[#5E5044]">Body Statement</label>
                <textarea
                  rows={2}
                  required
                  maxLength={320}
                  value={draft.bodyText}
                  onChange={(e) => setDraft((prev) => ({ ...prev, bodyText: e.target.value }))}
                  className="mt-1 w-full rounded-lg border border-[#E2D8C8] bg-[#FAF7F2] px-3 py-2 text-xs text-[#231B15]"
                />
              </div>

              <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-medium text-[#5E5044]">Issuer Signature Name</label>
                  <input
                    type="text"
                    required
                    maxLength={80}
                    value={draft.issuerName}
                    onChange={(e) => setDraft((prev) => ({ ...prev, issuerName: e.target.value }))}
                    className="mt-1 w-full rounded-lg border border-[#E2D8C8] bg-[#FAF7F2] px-3 py-2 text-xs text-[#231B15]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#5E5044]">Issuer Role / Subtitle</label>
                  <input
                    type="text"
                    required
                    maxLength={80}
                    value={draft.issuerTitle}
                    onChange={(e) => setDraft((prev) => ({ ...prev, issuerTitle: e.target.value }))}
                    className="mt-1 w-full rounded-lg border border-[#E2D8C8] bg-[#FAF7F2] px-3 py-2 text-xs text-[#231B15]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-medium text-[#5E5044]">Accent Color</label>
                  <div className="mt-1 flex items-center gap-2">
                    <input
                      type="color"
                      value={validateHexColor(draft.accentColor, '#8C6239')}
                      onChange={(e) => setDraft((prev) => ({ ...prev, accentColor: e.target.value }))}
                      className="h-9 w-11 cursor-pointer rounded border border-[#E2D8C8] bg-transparent p-0.5"
                    />
                    <input
                      type="text"
                      maxLength={7}
                      value={draft.accentColor}
                      onChange={(e) => setDraft((prev) => ({ ...prev, accentColor: e.target.value }))}
                      className="font-mono-tabular flex-1 rounded-lg border border-[#E2D8C8] bg-[#FAF7F2] px-3 py-2 text-xs text-[#231B15]"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#5E5044]">Primary / Ink Color</label>
                  <div className="mt-1 flex items-center gap-2">
                    <input
                      type="color"
                      value={validateHexColor(draft.secondaryColor, '#231B15')}
                      onChange={(e) =>
                        setDraft((prev) => ({ ...prev, secondaryColor: e.target.value }))
                      }
                      className="h-9 w-11 cursor-pointer rounded border border-[#E2D8C8] bg-transparent p-0.5"
                    />
                    <input
                      type="text"
                      maxLength={7}
                      value={draft.secondaryColor}
                      onChange={(e) =>
                        setDraft((prev) => ({ ...prev, secondaryColor: e.target.value }))
                      }
                      className="font-mono-tabular flex-1 rounded-lg border border-[#E2D8C8] bg-[#FAF7F2] px-3 py-2 text-xs text-[#231B15]"
                    />
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap gap-4 pt-1 text-xs text-[#231B15]">
                <label className="inline-flex cursor-pointer items-center gap-2">
                  <input
                    type="checkbox"
                    checked={draft.showBorder}
                    onChange={(e) => setDraft((prev) => ({ ...prev, showBorder: e.target.checked }))}
                  />
                  <span>Show Ornamental Border</span>
                </label>
                <label className="inline-flex cursor-pointer items-center gap-2">
                  <input
                    type="checkbox"
                    checked={draft.showSeal}
                    onChange={(e) => setDraft((prev) => ({ ...prev, showSeal: e.target.checked }))}
                  />
                  <span>Show Verified Seal</span>
                </label>
                <label className="inline-flex cursor-pointer items-center gap-2">
                  <input
                    type="checkbox"
                    checked={draft.active}
                    onChange={(e) => setDraft((prev) => ({ ...prev, active: e.target.checked }))}
                  />
                  <span>Template Active</span>
                </label>
                <label className="inline-flex cursor-pointer items-center gap-2">
                  <input
                    type="checkbox"
                    checked={draft.isDefault}
                    onChange={(e) => setDraft((prev) => ({ ...prev, isDefault: e.target.checked }))}
                  />
                  <span>Set as Default Template</span>
                </label>
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2 border-t border-[#E2D8C8] pt-3">
                <button
                  type="submit"
                  disabled={savingTemplate}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#231B15] px-4 py-2 text-xs font-medium text-[#FAF7F2] hover:bg-[#3A2E25] disabled:opacity-50"
                >
                  <Check className="h-3.5 w-3.5" />
                  {savingTemplate ? 'Saving Template...' : 'Save Certificate Template'}
                </button>
              </div>
            </form>

            {/* Live Template Preview */}
            <section className="rounded-2xl border border-[#E2D8C8] bg-[#F3EDE2]/60 p-4">
              <p className="mb-3 text-xs font-semibold uppercase tracking-wider text-[#5E5044]">
                Live Template Preview
              </p>
              <CertificatePreviewCard certificate={previewCertificateObject} compact />
            </section>
          </div>
        </div>
      )}

      {/* Sub-tab 2: Per-Course Certificate Enablement & Template Assignment */}
      {subTab === 'courses' && (
        <section className="space-y-4 rounded-2xl border border-[#E2D8C8] bg-[#FFFDF9] p-5">
          <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#847566]" />
              <input
                type="text"
                value={courseSearch}
                onChange={(e) => setCourseSearch(e.target.value)}
                placeholder="Search courses by title, category, instructor, or ID..."
                className="w-full rounded-lg border border-[#E2D8C8] bg-[#FAF7F2] py-2 pl-9 pr-3 text-xs text-[#231B15]"
              />
            </div>

            <div className="flex flex-wrap gap-1 rounded-lg bg-[#F3EDE2] p-1">
              {(
                [
                  { id: 'all', label: 'All' },
                  { id: 'enabled', label: 'Enabled' },
                  { id: 'disabled', label: 'Disabled' },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setCourseFilter(f.id)}
                  className={`rounded-md px-3 py-1 text-xs font-medium ${
                    courseFilter === f.id
                      ? 'bg-[#FFFDF9] text-[#231B15] shadow-xs'
                      : 'text-[#5E5044] hover:text-[#231B15]'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>

          {filteredCourses.length === 0 ? (
            <p className="py-8 text-center text-sm text-[#5E5044]">
              No courses match your current search or filter.
            </p>
          ) : (
            <div className="divide-y divide-[#E2D8C8]/70">
              {filteredCourses.map(({ course, origin }) => {
                const setting = settingsMap.get(course.id);
                const enabled = setting ? setting.certificateEnabled !== false : true;
                const assignedTemplateId = setting?.templateId || '';
                const isBusy = updatingCourseId === course.id;

                return (
                  <div
                    key={course.id}
                    className="flex flex-col justify-between gap-3 py-3.5 md:flex-row md:items-center"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                            origin === 'live'
                              ? 'bg-[#EEF3EA] text-[#4E5D42]'
                              : 'bg-[#F3EDE2] text-[#8C6239]'
                          }`}
                        >
                          {origin === 'live' ? 'Live Course' : 'Open Studio'}
                        </span>
                        <span className="text-[11px] text-[#847566]">
                          {course.category} · {course.creatorName}
                        </span>
                      </div>
                      <p className="mt-1 truncate text-sm font-semibold text-[#231B15]">
                        {course.title}
                      </p>
                      <p className="font-mono-tabular text-[10px] text-[#847566]">{course.id}</p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2.5">
                      <select
                        disabled={isBusy}
                        value={assignedTemplateId}
                        aria-label={`Certificate template for ${course.title}`}
                        onChange={(e) => void handleCourseTemplateChange(course, e.target.value)}
                        className="rounded-lg border border-[#E2D8C8] bg-[#FAF7F2] px-2.5 py-1.5 text-xs text-[#231B15] disabled:opacity-50"
                      >
                        <option value="">Default Active Template</option>
                        {templates.map((tpl) => (
                          <option key={tpl.id} value={tpl.id}>
                            {tpl.name}
                          </option>
                        ))}
                      </select>

                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleToggleCourseCertificate(course, !enabled)}
                        className={`inline-flex min-w-[148px] items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors disabled:opacity-50 ${
                          enabled
                            ? 'bg-[#4E5D42] text-white hover:bg-[#3F4D34]'
                            : 'border border-[#C86D51]/40 bg-[#FDF3EF] text-[#A1452C] hover:bg-[#FAE6DF]'
                        }`}
                      >
                        {enabled ? (
                          <>
                            <ShieldCheck className="h-3.5 w-3.5" />
                            Certificates On
                          </>
                        ) : (
                          <>
                            <ShieldAlert className="h-3.5 w-3.5" />
                            Certificates Off
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* Sub-tab 3: Issued Certificates Registry */}
      {subTab === 'issued' && (
        <section className="space-y-4 rounded-2xl border border-[#E2D8C8] bg-[#FFFDF9] p-5">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#847566]" />
            <input
              type="text"
              value={certSearch}
              onChange={(e) => setCertSearch(e.target.value)}
              placeholder="Search issued certificates by ID (KB-...), learner name, or course title..."
              className="w-full rounded-lg border border-[#E2D8C8] bg-[#FAF7F2] py-2 pl-9 pr-3 text-xs text-[#231B15]"
            />
          </div>

          {filteredIssuedCerts.length === 0 ? (
            <p className="py-8 text-center text-sm text-[#5E5044]">
              {issuedCerts.length === 0
                ? 'No certificates have been issued yet.'
                : 'No issued certificates match your search.'}
            </p>
          ) : (
            <div className="divide-y divide-[#E2D8C8]/70">
              {filteredIssuedCerts.map((cert) => (
                <div
                  key={cert.id}
                  className="flex flex-col justify-between gap-3 py-3.5 md:flex-row md:items-center"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono-tabular rounded bg-[#F3EDE2] px-2 py-0.5 text-[11px] font-semibold text-[#8C6239]">
                        {cert.certificateCode}
                      </span>
                      {cert.revoked ? (
                        <span className="rounded-full bg-[#FDF3EF] px-2 py-0.5 text-[10px] font-semibold text-[#A1452C]">
                          Revoked
                        </span>
                      ) : (
                        <span className="rounded-full bg-[#EEF3EA] px-2 py-0.5 text-[10px] font-semibold text-[#4E5D42]">
                          Active
                        </span>
                      )}
                      <span className="text-[11px] text-[#847566]">
                        {formatCertificateDate(cert.completionDate)}
                      </span>
                    </div>
                    <p className="mt-1 text-sm font-semibold text-[#231B15]">
                      {cert.studentName} · <span className="font-normal text-[#5E5044]">{cert.courseTitle}</span>
                    </p>
                    <p className="text-[11px] text-[#847566]">
                      Template: {cert.templateName} · Instructor: {cert.creatorName}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setPreviewCert(cert)}
                      className="inline-flex items-center gap-1 rounded-lg border border-[#E2D8C8] bg-[#FAF7F2] px-2.5 py-1.5 text-xs font-medium text-[#231B15] hover:bg-[#F3EDE2]"
                    >
                      <Eye className="h-3.5 w-3.5 text-[#8C6239]" />
                      Preview
                    </button>
                    <button
                      type="button"
                      disabled={downloadingId === cert.id}
                      onClick={async () => {
                        setDownloadingId(cert.id);
                        try {
                          await downloadCertificatePdf(cert);
                          showToast('Certificate PDF downloaded.', 'success');
                        } catch (err) {
                          showToast(err instanceof Error ? err.message : 'PDF download failed.', 'error');
                        } finally {
                          setDownloadingId(null);
                        }
                      }}
                      className="inline-flex items-center gap-1 rounded-lg border border-[#E2D8C8] bg-[#FAF7F2] px-2.5 py-1.5 text-xs font-medium text-[#231B15] hover:bg-[#F3EDE2] disabled:opacity-50"
                    >
                      <Download className="h-3.5 w-3.5 text-[#8C6239]" />
                      PDF
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setConfirmState({
                          title: cert.revoked ? 'Reinstate Certificate' : 'Revoke Certificate',
                          description: cert.revoked
                            ? `Reinstate certificate ${cert.certificateCode} for ${cert.studentName}? Public verification will show it as authentic again.`
                            : `Revoke certificate ${cert.certificateCode} for ${cert.studentName}? Public verification will flag it as revoked.`,
                          confirmLabel: cert.revoked ? 'Reinstate' : 'Revoke',
                          run: async () => {
                            await adminSetCertificateRevoked(cert.id, !cert.revoked);
                            showToast(
                              cert.revoked ? 'Certificate reinstated.' : 'Certificate revoked.',
                              'info'
                            );
                            await loadCertificateData();
                          },
                        })
                      }
                      className={`rounded-lg px-3 py-1.5 text-xs font-medium ${
                        cert.revoked
                          ? 'bg-[#4E5D42] text-white hover:bg-[#3F4D34]'
                          : 'border border-[#C86D51]/40 bg-[#FDF3EF] text-[#A1452C] hover:bg-[#FAE6DF]'
                      }`}
                    >
                      {cert.revoked ? 'Reinstate' : 'Revoke'}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      <ConfirmDialog
        open={Boolean(confirmState)}
        title={confirmState?.title || ''}
        description={confirmState?.description || ''}
        confirmLabel={confirmState?.confirmLabel || 'Confirm'}
        tone="danger"
        onConfirm={async () => {
          if (confirmState) await confirmState.run();
          setConfirmState(null);
        }}
        onCancel={() => setConfirmState(null)}
      />

      <CertificatePreviewModal
        certificate={previewCert}
        onClose={() => setPreviewCert(null)}
        onOpenVerifyPage={(code) => {
          setPreviewCert(null);
          try {
            window.history.pushState(null, '', `/verify/${encodeURIComponent(code)}`);
            window.dispatchEvent(new PopStateEvent('popstate'));
            window.scrollTo({ top: 0, behavior: 'smooth' });
          } catch {
            // ignore navigation error
          }
        }}
      />
    </div>
  );
}
