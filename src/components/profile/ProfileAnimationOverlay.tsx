import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { getProfileAnimationDef, type ProfileAnimationId } from '@/src/lib/profileAnimations';
import { useUiSettings } from '@/src/contexts/UiSettingsContext';
import { AegisShieldSvg, SovereignCrownSvg } from '@/src/components/profile/ProfileAvatarEffect';

interface ProfileAnimationOverlayProps {
  animationId?: string | null;
  /** Increment to replay the entrance animation on demand */
  playKey?: number;
  /** "viewport" covers the screen briefly like Discord; "card" fits inside a preview tile or modal */
  mode?: 'viewport' | 'card';
  /** Keep looping smoothly inside preview cards or hover tiles */
  loop?: boolean;
  /** Force playback even when Reduced Motion is turned on (for explicit Preview button clicks) */
  forcePlay?: boolean;
  className?: string;
}

function seededRand(seed: number): number {
  const x = Math.sin(seed * 9301 + 49297) * 233280;
  return x - Math.floor(x);
}

export function ProfileAnimationOverlay({
  animationId,
  playKey = 0,
  mode = 'viewport',
  loop = false,
  forcePlay = false,
  className = '',
}: ProfileAnimationOverlayProps) {
  const { lowAnimations } = useUiSettings();
  const def = getProfileAnimationDef(animationId);
  const [visible, setVisible] = useState(() => def.id !== 'none');
  const [flightTarget, setFlightTarget] = useState<{ dx: number; dy: number; scale: number }>({
    dx: 0,
    dy: -40,
    scale: 0.34,
  });
  const rootRef = React.useRef<HTMLDivElement | null>(null);

  const isCard = mode === 'card';
  const durationMs = def.durationMs ?? 4100;
  const disabledByMotion = lowAnimations && !forcePlay && !loop;

  useEffect(() => {
    if (def.id === 'none' || disabledByMotion) {
      setVisible(false);
      return;
    }

    const isSovereignViewport = !isCard && def.id === 'sovereign_rift';
    const isAegisViewport = !isCard && def.id === 'sentinel_aegis';

    if (!isCard && typeof document !== 'undefined') {
      const avatarEl = document.querySelector('[data-ss-profile-avatar="true"]') as HTMLElement | null;
      if (avatarEl) {
        const rect = avatarEl.getBoundingClientRect();
        const isInView =
          rect.width > 0 &&
          rect.height > 0 &&
          rect.bottom > 0 &&
          rect.top < window.innerHeight;
        if (isInView) {
          const cx = window.innerWidth * 0.5;
          const cy = window.innerHeight * 0.5;
          const perchX = isAegisViewport
            ? rect.left + rect.width * 0.88
            : rect.left + rect.width * 0.68;
          const perchY = isAegisViewport
            ? rect.top + rect.height * 0.08
            : rect.top - rect.height * 0.08;
          const basePx = isAegisViewport ? 124 : 140;
          const targetPx = isAegisViewport ? rect.width * 0.44 : rect.width * 0.57;
          setFlightTarget({
            dx: Math.round(perchX - cx),
            dy: Math.round(perchY - cy),
            scale: Number(Math.max(0.24, Math.min(0.46, targetPx / basePx)).toFixed(3)),
          });
        } else {
          setFlightTarget({ dx: 0, dy: -40, scale: 0.34 });
        }
      } else {
        setFlightTarget({ dx: 0, dy: -40, scale: 0.34 });
      }
    }

    setVisible(true);
    if (loop) return;

    let handoffTimer: number | null = null;
    const win = window as unknown as {
      __ssSovereignIntroActive?: boolean;
      __ssAegisIntroActive?: boolean;
    };

    if (isSovereignViewport && typeof window !== 'undefined') {
      win.__ssSovereignIntroActive = true;
      window.dispatchEvent(new CustomEvent('ss-sovereign-intro', { detail: { active: true } }));
      handoffTimer = window.setTimeout(() => {
        win.__ssSovereignIntroActive = false;
        window.dispatchEvent(new CustomEvent('ss-sovereign-intro', { detail: { active: false, landed: true } }));
      }, Math.round(durationMs * 0.8));
    } else if (isAegisViewport && typeof window !== 'undefined') {
      win.__ssAegisIntroActive = true;
      window.dispatchEvent(new CustomEvent('ss-aegis-intro', { detail: { active: true } }));
      handoffTimer = window.setTimeout(() => {
        win.__ssAegisIntroActive = false;
        window.dispatchEvent(new CustomEvent('ss-aegis-intro', { detail: { active: false, landed: true } }));
      }, Math.round(durationMs * 0.8));
    }

    const timer = window.setTimeout(() => setVisible(false), durationMs + 80);
    return () => {
      window.clearTimeout(timer);
      if (handoffTimer) window.clearTimeout(handoffTimer);
      if (isSovereignViewport && typeof window !== 'undefined') {
        win.__ssSovereignIntroActive = false;
        window.dispatchEvent(new CustomEvent('ss-sovereign-intro', { detail: { active: false } }));
      }
      if (isAegisViewport && typeof window !== 'undefined') {
        win.__ssAegisIntroActive = false;
        window.dispatchEvent(new CustomEvent('ss-aegis-intro', { detail: { active: false } }));
      }
    };
  }, [def.id, playKey, loop, disabledByMotion, isCard, durationMs]);

  useEffect(() => {
    if (!visible || isCard || typeof window === 'undefined') return;
    const onMove = (e: PointerEvent) => {
      const el = rootRef.current;
      if (!el) return;
      const nx = (e.clientX / Math.max(1, window.innerWidth)) * 2 - 1;
      const ny = (e.clientY / Math.max(1, window.innerHeight)) * 2 - 1;
      el.style.setProperty('--ss-mx', nx.toFixed(3));
      el.style.setProperty('--ss-my', ny.toFixed(3));
    };
    window.addEventListener('pointermove', onMove, { passive: true });
    return () => window.removeEventListener('pointermove', onMove);
  }, [visible, isCard]);

  const particles = useMemo(() => {
    const count = isCard ? 18 : 48;
    return Array.from({ length: count }, (_, i) => ({
      id: i,
      left: seededRand(i * 3 + 1) * 100,
      top: seededRand(i * 3 + 2) * 100,
      delay: seededRand(i * 5 + 3) * (loop ? 2.1 : 0.92),
      duration: (isCard ? 1.85 : 2.15) + seededRand(i * 7 + 4) * 1.35,
      size: (isCard ? 8 : 13) + seededRand(i * 11 + 5) * (isCard ? 9 : 22),
      driftX: (seededRand(i * 13 + 6) - 0.5) * (isCard ? 48 : 140),
      huePick: i % 4,
      angle: Math.round((i / count) * 360 + seededRand(i * 17 + 7) * 18),
    }));
  }, [isCard, loop]);

  if (!visible || def.id === 'none' || disabledByMotion) return null;

  const isSovereign = def.id === 'sovereign_rift';
  const isAegis = def.id === 'sentinel_aegis';
  const envelopeClass = loop
    ? ''
    : isSovereign
      ? 'ss-fx-envelope-sovereign'
      : isAegis
        ? 'ss-fx-envelope-aegis'
        : 'ss-fx-envelope';
  const wrapperClass = isCard
    ? `ss-fx-allow pointer-events-none absolute inset-0 overflow-hidden rounded-[inherit] ${className}`
    : `ss-fx-allow pointer-events-none fixed inset-0 z-[9999] overflow-hidden ${envelopeClass} ${forcePlay ? 'ss-fx-force-play' : ''} ${className}`;

  const iter = loop ? 'infinite' : '1';
  const fillMode = loop ? 'both' : 'forwards';

  const auraStyle = (gradient: string): React.CSSProperties => ({
    background: gradient,
    animation: loop ? undefined : 'ss-fx-aura-pulse 3.85s ease-out 1 forwards',
  });

  const renderEffect = (id: ProfileAnimationId) => {
    switch (id) {
      case 'sakura_drift':
        return (
          <>
            <div
              className="absolute inset-0"
              style={auraStyle(
                'radial-gradient(circle at 20% 15%, rgba(255,112,166,0.52) 0%, transparent 52%), radial-gradient(circle at 82% 10%, rgba(255,196,221,0.46) 0%, transparent 48%), radial-gradient(circle at 50% 100%, rgba(190,24,93,0.28) 0%, transparent 55%)'
              )}
            />
            {/* Soft warm blossom bokeh orbs */}
            {particles.slice(0, isCard ? 5 : 10).map((p) => (
              <span
                key={`bk-${p.id}`}
                className="absolute rounded-full"
                style={{
                  left: `${p.left}%`,
                  top: `${p.top}%`,
                  width: isCard ? '26px' : '90px',
                  height: isCard ? '26px' : '90px',
                  background: 'radial-gradient(circle, rgba(255,214,231,0.28) 0%, transparent 72%)',
                  animation: `ss-fx-twinkle ${2.1 + p.delay}s ease-in-out ${p.delay * 0.4}s infinite`,
                }}
              />
            ))}
            {particles.map((p) => (
              <svg
                key={p.id}
                viewBox="0 0 28 28"
                className="absolute"
                style={{
                  left: `${p.left}%`,
                  top: isCard ? '-20px' : '-32px',
                  width: `${p.size * 1.1}px`,
                  height: `${p.size * 1.1}px`,
                  animation: `${isCard ? 'ss-fx-sakura-fall-card' : 'ss-fx-sakura-fall'} ${p.duration}s ease-in-out ${p.delay}s ${iter} ${fillMode}`,
                  filter: 'drop-shadow(0 0 10px rgba(255,112,166,0.92))',
                }}
              >
                <path
                  d="M14 2 C8 7, 3.5 13, 7.5 19.5 C9.5 22.5, 12 24.5, 14 26 C16 24.5, 18.5 22.5, 20.5 19.5 C24.5 13, 20 7, 14 2 Z"
                  fill={p.huePick === 0 ? '#FFE9F2' : p.huePick % 2 === 0 ? '#FF8FB1' : '#FF5C93'}
                />
                <path
                  d="M14 2 L12.5 5.8 L14 4.2 L15.5 5.8 Z"
                  fill="#FFF5F9"
                  opacity="0.9"
                />
                <path
                  d="M14 6 Q13.2 14 14 23"
                  fill="none"
                  stroke="#FFF0F6"
                  strokeWidth="1"
                  strokeOpacity="0.65"
                />
              </svg>
            ))}
          </>
        );

      case 'emerald_aurora':
        return (
          <>
            <div
              className="absolute inset-0"
              style={auraStyle(
                'linear-gradient(180deg, rgba(2,44,34,0.52) 0%, rgba(0,214,143,0.22) 48%, rgba(14,165,233,0.12) 78%, transparent 100%)'
              )}
            />
            {[0, 1, 2, 3, 4].map((band) => (
              <div
                key={band}
                className="absolute inset-x-[-30%] rounded-full"
                style={{
                  top: `${band * (isCard ? 19 : 13) - 10}%`,
                  height: isCard ? '48%' : '36%',
                  background:
                    band % 3 === 0
                      ? 'linear-gradient(90deg, transparent 0%, rgba(0,214,143,0.68) 28%, rgba(46,228,166,0.78) 52%, rgba(14,165,233,0.54) 76%, transparent 100%)'
                      : band % 3 === 1
                        ? 'linear-gradient(90deg, transparent 0%, rgba(16,185,129,0.6) 24%, rgba(110,231,183,0.76) 54%, rgba(45,212,191,0.48) 80%, transparent 100%)'
                        : 'linear-gradient(90deg, transparent 0%, rgba(56,189,248,0.54) 32%, rgba(167,243,208,0.7) 66%, transparent 100%)',
                  filter: `blur(${isCard ? 7 : 24}px)`,
                  animation: `ss-fx-aurora-sweep ${2.5 + band * 0.34}s ease-in-out ${band * 0.16}s ${iter} ${fillMode}`,
                }}
              />
            ))}
            {particles.slice(0, isCard ? 12 : 30).map((p) => (
              <span
                key={p.id}
                className="absolute rounded-full bg-[#A7F3D0]"
                style={{
                  left: `${p.left}%`,
                  top: `${p.top * 0.78}%`,
                  width: isCard ? '3px' : '5px',
                  height: isCard ? '3px' : '5px',
                  boxShadow: '0 0 14px #00D68F, 0 0 26px #34D399',
                  animation: `ss-fx-twinkle ${0.95 + p.delay * 0.4}s ease-in-out ${p.delay * 0.38}s infinite`,
                }}
              />
            ))}
          </>
        );

      case 'ember_sparks':
        return (
          <>
            <div
              className="absolute inset-x-0 bottom-0"
              style={{
                height: isCard ? '90%' : '74%',
                ...auraStyle(
                  'linear-gradient(to top, rgba(255,58,12,0.72) 0%, rgba(251,146,60,0.34) 42%, rgba(234,88,12,0.1) 72%, transparent 100%)'
                ),
              }}
            />
            {particles.map((p) => {
              const isStreak = p.id % 3 === 0;
              return (
                <span
                  key={p.id}
                  className={isStreak ? 'absolute rounded-full' : 'absolute rotate-45 rounded-[1.5px]'}
                  style={{
                    left: `${p.left}%`,
                    bottom: isCard ? '-8px' : '-16px',
                    width: isStreak
                      ? isCard ? '2.5px' : '3.5px'
                      : `${Math.max(4, p.size * (isCard ? 0.44 : 0.42))}px`,
                    height: isStreak
                      ? isCard ? '14px' : '34px'
                      : `${Math.max(4, p.size * (isCard ? 0.44 : 0.42))}px`,
                    background: isStreak
                      ? 'linear-gradient(to top, transparent, #FF6B35, #FEF08A, #FFFFFF)'
                      : p.huePick === 0 ? '#FFFFFF' : p.huePick % 2 === 0 ? '#FDE047' : '#FF5A36',
                    boxShadow: `0 0 ${isCard ? 12 : 24}px ${p.huePick % 2 === 0 ? '#F59E0B' : '#FF3D00'}, 0 0 ${isCard ? 22 : 36}px rgba(255,90,54,0.72)`,
                    ['--ss-drift-x' as string]: `${p.driftX}px`,
                    animation: `${isCard ? 'ss-fx-ember-rise-card' : 'ss-fx-ember-rise'} ${p.duration * (isStreak ? 0.65 : 0.78)}s ease-out ${p.delay}s ${iter} ${fillMode}`,
                  }}
                />
              );
            })}
          </>
        );

      case 'cyber_matrix':
        return (
          <>
            <div
              className="absolute inset-0"
              style={auraStyle(
                'linear-gradient(180deg, rgba(0,214,143,0.38) 0%, rgba(4,28,22,0.28) 48%, rgba(0,214,143,0.34) 100%)'
              )}
            />
            {/* Dual laser scanlines */}
            <div
              className="absolute inset-x-0 h-[3px]"
              style={{
                background: 'linear-gradient(90deg, transparent 0%, #2EE4A6 28%, #FFFFFF 50%, #2EE4A6 72%, transparent 100%)',
                boxShadow: '0 0 24px #00D68F, 0 0 46px #00D68F',
                animation: `ss-fx-scanline ${isCard ? 1.7 : 2.1}s linear ${iter}`,
              }}
            />
            {!isCard && (
              <>
                <div className="absolute left-5 top-5 h-10 w-10 rounded-tl-md border-l-2 border-t-2 border-[#2EE4A6]/80 shadow-[0_0_16px_rgba(46,228,166,0.75)]" />
                <div className="absolute right-5 top-5 h-10 w-10 rounded-tr-md border-r-2 border-t-2 border-[#2EE4A6]/80 shadow-[0_0_16px_rgba(46,228,166,0.75)]" />
                <div className="absolute bottom-5 left-5 h-10 w-10 rounded-bl-md border-b-2 border-l-2 border-[#2EE4A6]/80 shadow-[0_0_16px_rgba(46,228,166,0.75)]" />
                <div className="absolute bottom-5 right-5 h-10 w-10 rounded-br-md border-b-2 border-r-2 border-[#2EE4A6]/80 shadow-[0_0_16px_rgba(46,228,166,0.75)]" />
              </>
            )}
            {particles.map((p) => {
              const isFront = p.id % 2 === 0;
              return (
                <span
                  key={p.id}
                  className="absolute rounded-full"
                  style={{
                    left: `${(p.id / particles.length) * 98 + 1}%`,
                    top: '-30%',
                    width: isCard ? (isFront ? '2.8px' : '1.6px') : isFront ? '3.8px' : '2px',
                    height: isCard ? `${26 + (p.id % 3) * 18}px` : `${95 + (p.id % 5) * 48}px`,
                    opacity: isFront ? 1 : 0.48,
                    background:
                      'linear-gradient(to bottom, transparent 0%, rgba(0,214,143,0.58) 34%, #A7F3D0 84%, #FFFFFF 100%)',
                    boxShadow: isFront ? '0 0 14px #00D68F, 0 0 24px rgba(46,228,166,0.85)' : undefined,
                    animation: `${isCard ? 'ss-fx-cyber-drop-card' : 'ss-fx-cyber-drop'} ${(isFront ? 0.85 : 1.25) + (p.id % 4) * 0.24}s linear ${p.delay * 0.48}s ${iter} ${fillMode}`,
                  }}
                />
              );
            })}
          </>
        );

      case 'lightning_pulse':
        return (
          <>
            <div
              className="absolute inset-0"
              style={{
                background:
                  'radial-gradient(circle at 50% 25%, rgba(165,243,252,0.72) 0%, rgba(99,102,241,0.48) 40%, rgba(15,23,42,0.58) 100%)',
                animation: `ss-fx-lightning-flash 2.2s ease-in-out ${iter} ${fillMode}`,
              }}
            />
            {[0, 1].map((sr) => (
              <div
                key={`lr-${sr}`}
                className="absolute left-1/2 top-1/2 rounded-full"
                style={{
                  width: isCard ? '54px' : '38vmin',
                  height: isCard ? '54px' : '38vmin',
                  border: `${isCard ? 2 : 4}px solid rgba(165,243,252,0.92)`,
                  boxShadow: '0 0 32px #22D3EE',
                  animation: `ss-fx-vortex-ripple ${1.4 + sr * 0.55}s ease-out ${sr * 0.35}s ${iter} ${fillMode}`,
                }}
              />
            ))}
            <svg
              viewBox="0 0 400 240"
              preserveAspectRatio="none"
              className="absolute inset-0 h-full w-full"
              style={{
                animation: `ss-fx-lightning-flash 2.0s ease-in-out 0.05s ${iter} ${fillMode}`,
                filter: 'drop-shadow(0 0 11px #FFFFFF) drop-shadow(0 0 26px #22D3EE) drop-shadow(0 0 46px #818CF8)',
              }}
            >
              <polyline points="68,0 96,52 62,68 118,142 84,154 134,240" fill="none" stroke="#FFFFFF" strokeWidth={isCard ? '4.2' : '4'} strokeLinecap="round" strokeLinejoin="round" />
              <polyline points="324,0 294,48 332,64 276,136 308,148 258,240" fill="none" stroke="#E0F2FE" strokeWidth={isCard ? '3.6' : '3.6'} strokeLinecap="round" strokeLinejoin="round" />
              <polyline points="198,0 218,46 184,58 228,128 192,144 214,240" fill="none" stroke="#A5F3FC" strokeWidth={isCard ? '3.4' : '3.2'} strokeLinecap="round" strokeLinejoin="round" />
              <polyline points="96,52 138,84 126,110 156,128" fill="none" stroke="#C4B5FD" strokeWidth="2.4" strokeLinecap="round" />
              <polyline points="294,48 248,86 264,114 236,134" fill="none" stroke="#C4B5FD" strokeWidth="2.4" strokeLinecap="round" />
              <polyline points="184,58 148,74 162,98" fill="none" stroke="#FFFFFF" strokeWidth="1.9" strokeLinecap="round" />
              <polyline points="228,128 264,154 252,186" fill="none" stroke="#A5F3FC" strokeWidth="1.9" strokeLinecap="round" />
            </svg>
          </>
        );

      case 'frost_crystals':
        return (
          <>
            <div
              className="absolute inset-0"
              style={auraStyle(
                'radial-gradient(circle at 50% 0%, rgba(147,197,253,0.58) 0%, transparent 56%), radial-gradient(circle at 0% 100%, rgba(186,230,253,0.48) 0%, transparent 52%), radial-gradient(circle at 100% 100%, rgba(125,211,252,0.48) 0%, transparent 52%)'
              )}
            />
            {particles.map((p) => (
              <svg
                key={p.id}
                viewBox="0 0 28 28"
                className="absolute"
                style={{
                  left: `${p.left}%`,
                  top: isCard ? '-20px' : '-28px',
                  width: `${p.size * 1.25}px`,
                  height: `${p.size * 1.25}px`,
                  ['--ss-drift-x' as string]: `${p.driftX * 0.78}px`,
                  animation: `${isCard ? 'ss-fx-frost-fall-card' : 'ss-fx-frost-fall'} ${p.duration * 0.92}s linear ${p.delay}s ${iter} ${fillMode}`,
                  filter: 'drop-shadow(0 0 11px rgba(186,230,253,0.96))',
                }}
              >
                <g stroke={p.huePick === 0 ? '#FFFFFF' : '#BAE6FD'} strokeWidth="1.8" strokeLinecap="round" fill="none">
                  {[0, 60, 120].map((rot) => (
                    <g key={rot} transform={`rotate(${rot} 14 14)`}>
                      <line x1="14" y1="2" x2="14" y2="26" />
                      <polyline points="10.8,5.8 14,8.6 17.2,5.8" />
                      <polyline points="10.8,22.2 14,19.4 17.2,22.2" />
                    </g>
                  ))}
                  <circle cx="14" cy="14" r="2.2" fill="#FFFFFF" stroke="none" />
                </g>
              </svg>
            ))}
          </>
        );

      case 'golden_confetti': {
        const colors = ['#F5C451', '#FFF7D6', '#00D68F', '#FFFFFF'];
        return (
          <>
            <div
              className="absolute inset-0"
              style={auraStyle(
                'linear-gradient(125deg, rgba(251,191,36,0.34) 0%, transparent 42%), linear-gradient(235deg, rgba(255,247,214,0.3) 0%, transparent 42%), radial-gradient(circle at 50% 8%, rgba(251,191,36,0.48) 0%, rgba(245,158,11,0.18) 44%, transparent 74%)'
              )}
            />
            {particles.map((p) =>
              p.id % 5 === 0 ? (
                <svg
                  key={`star-${p.id}`}
                  viewBox="0 0 24 24"
                  className="absolute"
                  style={{
                    left: `${p.left}%`,
                    top: `${p.top * 0.85}%`,
                    width: isCard ? '12px' : '22px',
                    height: isCard ? '12px' : '22px',
                    animation: `ss-fx-twinkle ${0.9 + p.delay * 0.45}s ease-in-out ${p.delay * 0.3}s infinite`,
                    filter: 'drop-shadow(0 0 10px #FDE047)',
                  }}
                >
                  <path d="M12 1 L14.8 9.2 L23 12 L14.8 14.8 L12 23 L9.2 14.8 L1 12 L9.2 9.2 Z" fill="#FFF7D6" />
                </svg>
              ) : (
                <span
                  key={p.id}
                  className="absolute rounded-[2px]"
                  style={{
                    left: `${p.left}%`,
                    top: isCard ? '-18px' : '-26px',
                    width: `${isCard ? 6 : 12}px`,
                    height: `${isCard ? 13 : 24}px`,
                    backgroundColor: colors[p.huePick],
                    boxShadow: `0 0 ${isCard ? 9 : 18}px ${colors[p.huePick]}`,
                    ['--ss-drift-x' as string]: `${p.driftX}px`,
                    animation: `${isCard ? 'ss-fx-confetti-pop-card' : 'ss-fx-confetti-pop'} ${p.duration * 0.86}s cubic-bezier(0.25, 0.85, 0.35, 1) ${p.delay * 0.65}s ${iter} ${fillMode}`,
                  }}
                />
              )
            )}
          </>
        );
      }

      case 'neon_plasma':
        return (
          <>
            <div
              className="absolute inset-0"
              style={auraStyle(
                'radial-gradient(circle at 50% 50%, rgba(232,121,249,0.58) 0%, rgba(34,211,238,0.38) 34%, rgba(88,28,135,0.44) 70%, transparent 100%)'
              )}
            />
            {/* Glowing plasma singularity core */}
            <div
              className="absolute left-1/2 top-1/2 rounded-full"
              style={{
                width: isCard ? '34px' : '18vmin',
                height: isCard ? '34px' : '18vmin',
                background: 'radial-gradient(circle, #FFFFFF 0%, #F0ABFC 36%, #22D3EE 68%, transparent 100%)',
                boxShadow: '0 0 42px #E879F9, 0 0 76px #22D3EE',
                animation: `ss-fx-plasma-core 2.1s ease-in-out ${iter} ${fillMode}`,
              }}
            />
            {[0, 1, 2, 3].map((ring) => (
              <div
                key={ring}
                className="absolute left-1/2 top-1/2 rounded-full"
                style={{
                  width: isCard ? '96px' : '64vmin',
                  height: isCard ? '96px' : '64vmin',
                  border: `${isCard ? 4 : 7.5}px solid transparent`,
                  background:
                    'conic-gradient(from 0deg, #F0ABFC, #22D3EE, #818CF8, #E879F9, #F0ABFC) border-box',
                  WebkitMask: 'linear-gradient(#fff 0 0) padding-box, linear-gradient(#fff 0 0)',
                  WebkitMaskComposite: 'xor',
                  maskComposite: 'exclude',
                  filter: `drop-shadow(0 0 ${isCard ? 12 : 30}px rgba(232,121,249,0.96))`,
                  animation: `ss-fx-plasma-ring ${2.05 + ring * 0.34}s ease-out ${ring * 0.22}s ${iter} ${fillMode}`,
                }}
              />
            ))}
          </>
        );

      case 'bioluminescence':
        return (
          <>
            <div
              className="absolute inset-0"
              style={auraStyle(
                'radial-gradient(circle at 22% 76%, rgba(6,182,212,0.58) 0%, transparent 56%), radial-gradient(circle at 80% 24%, rgba(16,185,129,0.5) 0%, transparent 52%), radial-gradient(circle at 50% 50%, rgba(2,20,36,0.44) 0%, transparent 80%)'
              )}
            />
            {particles.slice(0, isCard ? 14 : 32).map((p) => {
              const isBubble = p.id % 3 === 0;
              return (
                <span
                  key={p.id}
                  className="absolute rounded-full"
                  style={{
                    left: `${p.left}%`,
                    top: `${14 + p.top * 0.8}%`,
                    width: isBubble
                      ? `${isCard ? 6 : 12}px`
                      : `${isCard ? 16 + (p.id % 3) * 8 : 30 + (p.id % 4) * 26}px`,
                    height: isBubble
                      ? `${isCard ? 6 : 12}px`
                      : `${isCard ? 16 + (p.id % 3) * 8 : 30 + (p.id % 4) * 26}px`,
                    border: isBubble ? '1.5px solid rgba(165,243,252,0.85)' : undefined,
                    background: isBubble
                      ? 'radial-gradient(circle at 32% 30%, rgba(255,255,255,0.72), transparent 60%)'
                      : p.huePick % 2 === 0
                        ? 'radial-gradient(circle, rgba(255,255,255,0.96) 0%, rgba(34,211,238,0.82) 38%, rgba(6,182,212,0.22) 68%, transparent 82%)'
                        : 'radial-gradient(circle, rgba(236,253,245,0.96) 0%, rgba(52,211,153,0.8) 40%, rgba(16,185,129,0.2) 68%, transparent 82%)',
                    ['--ss-drift-x' as string]: `${p.driftX * 0.65}px`,
                    animation: `ss-fx-bio-float ${p.duration}s ease-in-out ${p.delay * 0.5}s ${iter} ${fillMode}`,
                  }}
                />
              );
            })}
          </>
        );

      case 'water_vortex':
        return (
          <>
            <div
              className="absolute inset-0"
              style={auraStyle(
                'radial-gradient(circle at 50% 50%, rgba(2,12,24,0.24) 0%, rgba(7,89,133,0.62) 44%, rgba(2,22,38,0.82) 100%)'
              )}
            />
            {[0, 1, 2].map((r) => (
              <div
                key={`wr-${r}`}
                className="absolute left-1/2 top-1/2 rounded-full"
                style={{
                  width: isCard ? '68px' : '46vmin',
                  height: isCard ? '68px' : '46vmin',
                  border: `${isCard ? 3 : 5.5}px solid rgba(186,230,253,0.9)`,
                  boxShadow: isCard
                    ? '0 0 12px rgba(56,189,248,0.9)'
                    : '0 0 32px rgba(56,189,248,0.96), inset 0 0 22px rgba(14,165,233,0.75)',
                  animation: `ss-fx-vortex-ripple ${1.8 + r * 0.38}s ease-out ${r * 0.32}s ${iter} ${fillMode}`,
                }}
              />
            ))}
            <svg
              viewBox="0 0 400 400"
              className="absolute left-1/2 top-1/2"
              style={{
                width: isCard ? '150px' : '122vmin',
                height: isCard ? '150px' : '122vmin',
                filter: isCard
                  ? 'drop-shadow(0 0 10px rgba(56,189,248,0.95))'
                  : 'drop-shadow(0 0 24px rgba(14,165,233,0.96)) drop-shadow(0 0 48px rgba(186,230,253,0.8))',
                animation: `ss-fx-vortex-spin 3.5s cubic-bezier(0.22, 1, 0.36, 1) ${iter} ${fillMode}`,
              }}
            >
              <g fill="none" strokeLinecap="round">
                {[0, 60, 120, 180, 240, 300].map((rot, idx) => (
                  <path
                    key={rot}
                    transform={`rotate(${rot} 200 200)`}
                    d="M200 124 C260 114, 310 166, 288 234 C268 300, 180 330, 114 288 C52 248, 38 148, 90 82"
                    stroke={idx % 2 === 0 ? '#E0F2FE' : '#38BDF8'}
                    strokeWidth={idx % 2 === 0 ? '15' : '24'}
                    strokeOpacity={idx % 2 === 0 ? '0.94' : '0.82'}
                  />
                ))}
                {[30, 150, 270].map((rot) => (
                  <path
                    key={`foam-${rot}`}
                    transform={`rotate(${rot} 200 200)`}
                    d="M200 140 C244 136, 276 178, 258 228 C244 268, 188 290, 142 262"
                    stroke="#FFFFFF"
                    strokeWidth="8"
                    strokeOpacity="0.96"
                  />
                ))}
              </g>
            </svg>
            <svg
              viewBox="0 0 400 400"
              className="absolute left-1/2 top-1/2"
              style={{
                width: isCard ? '96px' : '78vmin',
                height: isCard ? '96px' : '78vmin',
                filter: 'drop-shadow(0 0 20px #7DD3FC)',
                animation: `ss-fx-vortex-spin-rev 3.5s cubic-bezier(0.22, 1, 0.36, 1) ${iter} ${fillMode}`,
              }}
            >
              <g fill="none" strokeLinecap="round">
                {[0, 90, 180, 270].map((rot, idx) => (
                  <path
                    key={rot}
                    transform={`rotate(${rot} 200 200)`}
                    d="M200 128 C248 126, 282 174, 258 224 C236 272, 168 286, 132 244"
                    stroke={idx % 2 === 0 ? '#FFFFFF' : '#0EA5E9'}
                    strokeWidth={idx % 2 === 0 ? '10' : '16'}
                    strokeOpacity="0.92"
                  />
                ))}
              </g>
            </svg>
            {particles.slice(0, isCard ? 14 : 34).map((p) => (
              <span
                key={`drop-${p.id}`}
                className="absolute left-1/2 top-1/2 rounded-full"
                style={{
                  width: `${isCard ? 8 + (p.id % 3) * 4 : 18 + (p.id % 4) * 8}px`,
                  height: `${isCard ? 3.5 : 5 + (p.id % 2) * 3}px`,
                  background: p.huePick === 0
                    ? 'linear-gradient(90deg, transparent, #FFFFFF)'
                    : 'linear-gradient(90deg, transparent, #7DD3FC, #E0F2FE)',
                  boxShadow: '0 0 14px #38BDF8, 0 0 24px #E0F2FE',
                  ['--ss-angle' as string]: `${p.angle}deg`,
                  animation: `${isCard ? 'ss-fx-water-spray-card' : 'ss-fx-water-spray'} ${1.5 + (p.id % 4) * 0.25}s ease-out ${p.delay * 0.56}s ${iter} ${fillMode}`,
                }}
              />
            ))}
          </>
        );

      case 'meteor_shower':
        return (
          <>
            <div
              className="absolute inset-0"
              style={auraStyle(
                'radial-gradient(circle at 80% 14%, rgba(167,139,250,0.54) 0%, rgba(56,189,248,0.22) 32%, rgba(30,27,75,0.5) 56%, rgba(9,7,20,0.58) 100%)'
              )}
            />
            {particles.slice(0, isCard ? 10 : 22).map((p) => (
              <div
                key={p.id}
                className="absolute flex items-center"
                style={{
                  left: `${isCard ? 58 + p.left * 0.55 : 44 + p.left * 0.68}%`,
                  top: `${p.top * 0.66 - 8}%`,
                  animation: `${isCard ? 'ss-fx-meteor-card' : 'ss-fx-meteor'} ${1.05 + (p.id % 4) * 0.26}s ease-out ${p.delay * 0.72}s ${iter} ${fillMode}`,
                }}
              >
                <span
                  className="shrink-0 rounded-full bg-white"
                  style={{
                    width: isCard ? '5px' : '9px',
                    height: isCard ? '5px' : '9px',
                    boxShadow: '0 0 12px #FFFFFF, 0 0 24px #C4B5FD, 0 0 38px #38BDF8',
                  }}
                />
                <span
                  className="-ml-1 rounded-r-full"
                  style={{
                    width: isCard ? '62px' : '180px',
                    height: isCard ? '3px' : '4.5px',
                    background:
                      'linear-gradient(90deg, #FFFFFF 0%, #DDD6FE 22%, rgba(167,139,250,0.78) 52%, transparent 100%)',
                    boxShadow: '0 0 18px #C4B5FD',
                  }}
                />
              </div>
            ))}
            {particles.slice(0, isCard ? 12 : 34).map((p) => (
              <span
                key={`s-${p.id}`}
                className="absolute rounded-full bg-white"
                style={{
                  left: `${p.left}%`,
                  top: `${p.top}%`,
                  width: isCard ? '2.5px' : '4px',
                  height: isCard ? '2.5px' : '4px',
                  boxShadow: '0 0 12px #EDE9FE, 0 0 22px #A78BFA',
                  animation: `ss-fx-twinkle ${0.9 + p.delay * 0.42}s ease-in-out ${p.delay * 0.32}s infinite`,
                }}
              />
            ))}
          </>
        );

      case 'solar_eclipse':
        return (
          <>
            <div
              className="absolute inset-0"
              style={auraStyle(
                'radial-gradient(circle at 50% 50%, rgba(251,191,36,0.64) 0%, rgba(217,119,6,0.4) 28%, rgba(9,7,12,0.76) 66%, rgba(9,7,12,0.86) 100%)'
              )}
            />
            {[0, 1, 2].map((f) => (
              <div
                key={`fl-${f}`}
                className="absolute left-1/2 top-1/2 rounded-full"
                style={{
                  width: isCard ? '72px' : '54vmin',
                  height: isCard ? '72px' : '54vmin',
                  border: `${isCard ? 2 : 4}px solid rgba(254,243,199,0.82)`,
                  boxShadow: '0 0 40px rgba(251,191,36,0.9)',
                  animation: `ss-fx-vortex-ripple ${2.2 + f * 0.58}s ease-out ${f * 0.38}s ${iter} ${fillMode}`,
                }}
              />
            ))}
            <div
              className="absolute left-1/2 top-1/2 rounded-full"
              style={{
                width: isCard ? '68px' : '52vmin',
                height: isCard ? '68px' : '52vmin',
                background:
                  'conic-gradient(from 0deg, #FBBF24 0deg, rgba(251,146,60,0.5) 70deg, #FFFFFF 135deg, rgba(217,119,6,0.34) 220deg, #FEF3C7 300deg, #FBBF24 360deg)',
                boxShadow: isCard
                  ? '0 0 28px rgba(251,191,36,0.96), 0 0 56px rgba(245,158,11,0.75)'
                  : '0 0 74px rgba(251,191,36,0.96), 0 0 140px rgba(245,158,11,0.75)',
                animation: `ss-fx-eclipse-spin 3.5s ease-in-out ${iter} ${fillMode}`,
              }}
            >
              <div
                className="absolute rounded-full bg-[#07050A]"
                style={{
                  inset: isCard ? '5px' : '14px',
                }}
              />
              {/* Diamond-ring limb flare */}
              <span
                className="absolute -top-1 left-1/2 -translate-x-1/2 rounded-full bg-white"
                style={{
                  width: isCard ? '10px' : '22px',
                  height: isCard ? '10px' : '22px',
                  boxShadow: '0 0 18px #FFFFFF, 0 0 38px #FDE047, 0 0 64px #F59E0B',
                }}
              />
            </div>
            {particles.slice(0, isCard ? 14 : 34).map((p) => (
              <span
                key={p.id}
                className="absolute rounded-full bg-[#FEF3C7]"
                style={{
                  left: `${p.left}%`,
                  top: `${p.top}%`,
                  width: isCard ? '2.5px' : '5px',
                  height: isCard ? '2.5px' : '5px',
                  boxShadow: '0 0 14px #FBBF24, 0 0 28px #F59E0B',
                  animation: `ss-fx-twinkle ${0.8 + p.delay * 0.38}s ease-in-out ${p.delay * 0.28}s infinite`,
                }}
              />
            ))}
          </>
        );

      case 'sentinel_aegis': {
        if (isCard) {
          return (
            <>
              <svg
                viewBox="0 0 120 120"
                className="absolute left-1/2 top-1/2 h-[74px] w-[74px]"
                style={{
                  animation: 'ss-fx-aegis-hex-card 3.1s linear infinite',
                  filter: 'drop-shadow(0 0 10px rgba(56,189,248,0.95))',
                }}
              >
                <polygon
                  points="60,6 108,33 108,87 60,114 12,87 12,33"
                  fill="rgba(14,165,233,0.12)"
                  stroke="#7DD3FC"
                  strokeWidth="3"
                  strokeDasharray="18 7"
                />
              </svg>
              <div
                className="absolute left-1/2 top-1/2"
                style={{
                  animation: 'ss-fx-crown-card 3.1s ease-in-out infinite',
                  filter: 'drop-shadow(0 0 10px #38BDF8)',
                }}
              >
                <AegisShieldSvg sizePx={30} gradId="ss-card-aegis" />
              </div>
            </>
          );
        }

        return (
          <div className="absolute inset-0">
            {/* Deep sapphire atmospheric burst */}
            <div
              className="absolute inset-0"
              style={{
                background:
                  'radial-gradient(circle at 50% 50%, rgba(186,230,253,0.78) 0%, rgba(14,165,233,0.48) 28%, rgba(15,23,42,0.72) 66%, rgba(2,6,23,0.88) 100%)',
                animation: 'ss-fx-aegis-flash 4.7s ease-out 1 forwards',
              }}
            />

            {/* Diagonal guardian light lances */}
            {[35, -35].map((deg) => (
              <div
                key={deg}
                className="absolute left-1/2 top-1/2 h-[3px] w-[130vmax]"
                style={{
                  background: 'linear-gradient(90deg, transparent 0%, rgba(125,211,252,0.85) 35%, #FFFFFF 50%, rgba(125,211,252,0.85) 65%, transparent 100%)',
                  boxShadow: '0 0 28px #38BDF8, 0 0 54px #0EA5E9',
                  ['--ss-lance-rot' as string]: `${deg}deg`,
                  animation: 'ss-fx-aegis-lance 4.7s cubic-bezier(0.22, 1, 0.36, 1) 1 forwards',
                }}
              />
            ))}

            {/* Expanding hexagonal prism barrier waves */}
            {[0, 1, 2].map((h) => (
              <svg
                key={`hex-${h}`}
                viewBox="0 0 200 200"
                className="absolute left-1/2 top-1/2"
                style={{
                  width: '48vmin',
                  height: '48vmin',
                  filter: 'drop-shadow(0 0 18px #38BDF8) drop-shadow(0 0 36px #0EA5E9)',
                  animation: `ss-fx-aegis-hex-wave ${1.7 + h * 0.4}s cubic-bezier(0.22, 1, 0.36, 1) ${h * 0.16}s 1 forwards`,
                }}
              >
                <polygon
                  points="100,10 180,55 180,145 100,190 20,145 20,55"
                  fill="rgba(14,165,233,0.06)"
                  stroke={h === 0 ? '#FFFFFF' : '#7DD3FC'}
                  strokeWidth={h === 0 ? '4.5' : '3'}
                  strokeLinejoin="round"
                />
              </svg>
            ))}

            {/* Primary rotating hexagonal ward reticle */}
            <svg
              viewBox="0 0 260 260"
              className="absolute left-1/2 top-1/2"
              style={{
                width: '54vmin',
                height: '54vmin',
                filter: 'drop-shadow(0 0 14px rgba(125,211,252,0.95))',
                animation: 'ss-fx-aegis-prism 4.7s cubic-bezier(0.22, 1, 0.36, 1) 1 forwards',
              }}
            >
              <polygon
                points="130,14 234,72 234,188 130,246 26,188 26,72"
                fill="none"
                stroke="#38BDF8"
                strokeWidth="3.5"
                strokeDasharray="28 10"
              />
              <polygon
                points="130,36 212,83 212,177 130,224 48,177 48,83"
                fill="none"
                stroke="#E0F2FE"
                strokeWidth="1.8"
                strokeOpacity="0.82"
              />
              <circle
                cx="130"
                cy="130"
                r="118"
                fill="none"
                stroke="#7DD3FC"
                strokeWidth="1.5"
                strokeDasharray="6 14"
              />
            </svg>

            {/* Outward radiating crystalline sapphire shards */}
            {particles.slice(0, 26).map((p) => {
              const rad = (p.angle * Math.PI) / 180;
              const dist = 190 + seededRand(p.id * 9 + 1) * 320;
              const sx = Math.round(Math.cos(rad) * dist);
              const sy = Math.round(Math.sin(rad) * dist);
              return (
                <span
                  key={`ashard-${p.id}`}
                  className="absolute left-1/2 top-1/2"
                  style={{
                    width: `${7 + (p.id % 3) * 5}px`,
                    height: `${7 + (p.id % 3) * 5}px`,
                    background: p.huePick === 0 ? '#FFFFFF' : p.huePick === 1 ? '#7DD3FC' : '#0284C7',
                    boxShadow: '0 0 14px #38BDF8',
                    clipPath: 'polygon(50% 0%, 100% 50%, 50% 100%, 0% 50%)',
                    ['--ss-sx' as string]: `${sx}px`,
                    ['--ss-sy' as string]: `${sy}px`,
                    ['--ss-rot' as string]: `${(p.id % 2 === 0 ? 1 : -1) * (120 + (p.id % 4) * 55)}deg`,
                    animation: `ss-fx-rift-shard ${1.25 + (p.id % 4) * 0.22}s cubic-bezier(0.22, 1, 0.36, 1) ${0.08 + (p.id % 5) * 0.04}s 1 forwards`,
                  }}
                />
              );
            })}

            {/* Sculpted Aegis Shield Crest materializes center then floats tilted to avatar */}
            <div
              className="absolute left-1/2 top-1/2"
              style={{
                ['--ss-crown-dx' as string]: `${flightTarget.dx}px`,
                ['--ss-crown-dy' as string]: `${flightTarget.dy}px`,
                ['--ss-crown-scale' as string]: `${flightTarget.scale}`,
                animation: 'ss-fx-aegis-emerge 4.7s cubic-bezier(0.22, 1, 0.36, 1) 1 forwards',
              }}
            >
              <AegisShieldSvg sizePx={116} gradId="ss-intro-aegis" />
            </div>
          </div>
        );
      }

      case 'sovereign_rift': {
        if (isCard) {
          return (
            <>
              <svg
                viewBox="0 0 120 120"
                preserveAspectRatio="none"
                className="absolute left-1/2 top-1/2 h-full w-24"
                style={{
                  animation: 'ss-fx-rift-void-card 3.2s ease-in-out infinite',
                  filter: 'drop-shadow(0 0 9px rgba(251,191,36,0.95))',
                }}
              >
                <path
                  d="M61 0 L66 15 L62 24 L74 37 L70 46 L82 61 L75 74 L79 86 L68 102 L63 120 L57 120 L53 105 L44 92 L48 79 L37 64 L44 50 L40 38 L52 25 L50 13 L56 0 Z"
                  fill="#000000"
                  stroke="#FDE68A"
                  strokeWidth="2.4"
                  strokeLinejoin="round"
                />
              </svg>
              <div
                className="absolute left-1/2 top-1/2"
                style={{
                  animation: 'ss-fx-crown-card 3.2s ease-in-out infinite',
                  filter: 'drop-shadow(0 0 11px #FBBF24)',
                }}
              >
                <SovereignCrownSvg sizePx={36} gradId="ss-card-crown" />
              </div>
            </>
          );
        }

        const mainCrackPath =
          'M256 0 L269 44 L258 68 L286 112 L274 134 L318 192 L302 224 L352 288 L334 316 L388 392 L368 424 L406 488 L382 522 L396 566 L360 622 L374 658 L328 730 L338 764 L296 832 L304 868 L272 932 L264 968 L252 1000 L240 1000 L232 958 L216 916 L224 882 L188 814 L198 780 L154 712 L166 678 L120 604 L134 570 L96 508 L118 474 L106 432 L144 372 L130 338 L178 272 L164 238 L208 178 L196 146 L232 92 L222 62 L242 26 L246 0 Z';

        return (
          <div
            className="absolute inset-0"
            style={{
              animation: 'ss-fx-screen-shake 1.4s ease-out 1',
            }}
          >
            {/* Initial explosive flash — fades completely away so the void crack stays pitch black */}
            <div
              className="absolute inset-0"
              style={{
                background:
                  'radial-gradient(circle at 50% 48%, #FFFFFF 0%, #FEF08A 22%, #F59E0B 48%, rgba(16,8,2,0.84) 100%)',
                animation: 'ss-fx-rift-flash 5.6s ease-out 1 forwards',
              }}
            />

            {/* Expanding shockwave rings from the center explosion */}
            {[0, 1].map((r) => (
              <div
                key={`sr-ring-${r}`}
                className="absolute left-1/2 top-1/2 rounded-full"
                style={{
                  width: '44vmin',
                  height: '44vmin',
                  border: '5px solid #FEF08A',
                  boxShadow: '0 0 38px #F59E0B, inset 0 0 22px #FFFFFF',
                  animation: `ss-fx-vortex-ripple ${1.55 + r * 0.36}s ease-out ${r * 0.14}s 1 forwards`,
                }}
              />
            ))}

            {/* Branching hairline glass/ground fractures spreading far across the viewport */}
            <svg
              viewBox="0 0 500 1000"
              preserveAspectRatio="none"
              className="pointer-events-none absolute left-1/2 top-1/2 h-[104vh] w-[96vw] max-w-[820px]"
              style={{
                animation: 'ss-fx-rift-branches 5.6s ease-out 1 forwards',
                filter: 'drop-shadow(0 0 6px rgba(251,191,36,0.9))',
              }}
            >
              <g fill="none" strokeLinecap="round" strokeLinejoin="round">
                <polyline points="208,178 164,154 138,166 96,142 54,156" stroke="#FDE68A" strokeWidth="2.4" strokeOpacity="0.9" />
                <polyline points="178,272 132,248 104,264 62,238 20,254" stroke="#F59E0B" strokeWidth="2.2" strokeOpacity="0.82" />
                <polyline points="120,604 72,588 46,612 14,598" stroke="#FDE68A" strokeWidth="2.6" strokeOpacity="0.88" />
                <polyline points="154,712 110,736 86,724 44,758 10,746" stroke="#F59E0B" strokeWidth="2" strokeOpacity="0.78" />
                <polyline points="188,814 148,842 122,836 82,866" stroke="#FEF08A" strokeWidth="1.8" strokeOpacity="0.72" />
                <polyline points="318,192 362,168 388,184 434,158 476,174" stroke="#FDE68A" strokeWidth="2.4" strokeOpacity="0.9" />
                <polyline points="352,288 398,266 426,282 472,254" stroke="#F59E0B" strokeWidth="2.2" strokeOpacity="0.84" />
                <polyline points="406,488 446,472 474,496 498,484" stroke="#FEF08A" strokeWidth="2.6" strokeOpacity="0.92" />
                <polyline points="360,622 406,648 432,636 474,668" stroke="#FDE68A" strokeWidth="2.4" strokeOpacity="0.84" />
                <polyline points="328,730 374,756 398,744 438,772 478,760" stroke="#F59E0B" strokeWidth="2" strokeOpacity="0.76" />
                <polyline points="296,832 338,856 364,848 408,878" stroke="#FEF08A" strokeWidth="1.8" strokeOpacity="0.7" />
              </g>
            </svg>

            {/* Primary natural vertical void crack — pure opaque #000000 nothingness inside */}
            <svg
              viewBox="0 0 500 1000"
              preserveAspectRatio="none"
              className="absolute left-1/2 top-1/2 h-[106vh] w-[68vw] max-w-[600px]"
              style={{
                transformOrigin: '50% 50%',
                animation: 'ss-fx-rift-void 5.6s cubic-bezier(0.22, 1, 0.36, 1) 1 forwards',
                filter:
                  'drop-shadow(0 0 14px rgba(251,191,36,0.94)) drop-shadow(0 0 36px rgba(245,158,11,0.62))',
              }}
            >
              <path
                d={mainCrackPath}
                fill="#000000"
                stroke="#F59E0B"
                strokeWidth="7.5"
                strokeLinejoin="miter"
              />
              <path
                d={mainCrackPath}
                fill="#000000"
                stroke="#FFFBEB"
                strokeWidth="2.5"
                strokeLinejoin="miter"
              />
            </svg>

            {/* Brief initial vertical strike bolt — vanishes by 13% so nothing sits inside the void */}
            <svg
              viewBox="0 0 120 1000"
              preserveAspectRatio="none"
              className="pointer-events-none absolute inset-y-0 left-1/2 h-full w-24"
              style={{
                animation: 'ss-fx-rift-seam 5.6s cubic-bezier(0.22, 1, 0.36, 1) 1 forwards',
                filter: 'drop-shadow(0 0 14px #FFFFFF) drop-shadow(0 0 28px #F59E0B)',
              }}
            >
              <polyline
                points="60,0 66,95 54,190 68,310 50,435 67,560 52,695 66,830 58,925 60,1000"
                fill="none"
                stroke="#FFFFFF"
                strokeWidth="4"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>

            {/* Explosive rock/gold shards blasting sideways from the vertical tear */}
            {particles.slice(0, 30).map((p) => {
              const side = p.id % 2 === 0 ? 1 : -1;
              const sx = side * (160 + seededRand(p.id * 9 + 1) * 440);
              const sy = (seededRand(p.id * 11 + 2) - 0.5) * 500;
              return (
                <span
                  key={`shard-${p.id}`}
                  className="absolute left-1/2"
                  style={{
                    top: `${10 + seededRand(p.id * 7 + 3) * 80}%`,
                    width: `${8 + (p.id % 4) * 6}px`,
                    height: `${4 + (p.id % 3) * 4}px`,
                    background: p.huePick === 0 ? '#FFFFFF' : p.huePick === 1 ? '#FDE047' : '#0B0B0D',
                    border: p.huePick >= 2 ? '1px solid #FBBF24' : undefined,
                    boxShadow: '0 0 12px rgba(251,191,36,0.9)',
                    clipPath: 'polygon(0 50%, 40% 0, 100% 35%, 72% 100%)',
                    ['--ss-sx' as string]: `${Math.round(sx)}px`,
                    ['--ss-sy' as string]: `${Math.round(sy)}px`,
                    ['--ss-rot' as string]: `${side * (160 + (p.id % 5) * 60)}deg`,
                    animation: `ss-fx-rift-shard ${1.2 + (p.id % 4) * 0.25}s cubic-bezier(0.22, 1, 0.36, 1) ${0.06 + (p.id % 5) * 0.04}s 1 forwards`,
                  }}
                />
              );
            })}

            {/* Subtle golden aura halo strictly around the emerging crown */}
            <div
              className="absolute left-1/2 top-1/2 rounded-full"
              style={{
                width: '46vmin',
                height: '46vmin',
                background:
                  'conic-gradient(from 0deg, rgba(254,240,138,0.62) 0deg 14deg, transparent 14deg 45deg, rgba(251,191,36,0.5) 45deg 60deg, transparent 60deg 90deg, rgba(254,240,138,0.62) 90deg 105deg, transparent 105deg 135deg, rgba(251,191,36,0.5) 135deg 150deg, transparent 150deg 180deg, rgba(254,240,138,0.62) 180deg 195deg, transparent 195deg 225deg, rgba(251,191,36,0.5) 225deg 240deg, transparent 240deg 270deg, rgba(254,240,138,0.62) 270deg 285deg, transparent 285deg 315deg, rgba(251,191,36,0.5) 315deg 330deg, transparent 330deg 360deg)',
                WebkitMask: 'radial-gradient(circle, #fff 0%, rgba(255,255,255,0.42) 40%, transparent 68%)',
                mask: 'radial-gradient(circle, #fff 0%, rgba(255,255,255,0.42) 40%, transparent 68%)',
                animation: 'ss-fx-rift-rays 5.6s ease-out 1 forwards',
              }}
            />

            {/* Single royal crown emerges from the void crack and floats onto the avatar */}
            <div
              className="absolute left-1/2 top-1/2"
              style={{
                ['--ss-crown-dx' as string]: `${flightTarget.dx}px`,
                ['--ss-crown-dy' as string]: `${flightTarget.dy}px`,
                ['--ss-crown-scale' as string]: `${flightTarget.scale}`,
                animation: 'ss-fx-crown-emerge 5.6s cubic-bezier(0.22, 1, 0.36, 1) 1 forwards',
              }}
            >
              <SovereignCrownSvg sizePx={126} gradId="ss-intro-crown" />
            </div>
          </div>
        );
      }

      default:
        return null;
    }
  };

  const overlayNode = (
    <div key={`${def.id}-${playKey}`} ref={rootRef} aria-hidden="true" className={wrapperClass}>
      <div className={isCard || isSovereign || isAegis ? 'absolute inset-0' : 'ss-fx-parallax absolute inset-0'}>
        {renderEffect(def.id)}
      </div>
    </div>
  );

  if (!isCard && typeof document !== 'undefined') {
    return createPortal(overlayNode, document.body);
  }
  return overlayNode;
}
