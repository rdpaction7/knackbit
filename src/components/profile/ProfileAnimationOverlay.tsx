import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { getProfileAnimationDef, type ProfileAnimationId } from '@/src/lib/profileAnimations';
import { useUiSettings } from '@/src/contexts/UiSettingsContext';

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
  const [origin, setOrigin] = useState<{ x: string; y: string }>({ x: '50%', y: '44%' });
  const [crownTarget, setCrownTarget] = useState<{ dx: number; dy: number; scale: number }>({
    dx: 0,
    dy: 0,
    scale: 0.34,
  });
  const rootRef = React.useRef<HTMLDivElement | null>(null);

  const isCard = mode === 'card';
  const durationMs = def.durationMs ?? 3950;
  const disabledByMotion = lowAnimations && !forcePlay && !loop;

  useEffect(() => {
    if (def.id === 'none' || disabledByMotion) {
      setVisible(false);
      return;
    }
    if (!isCard && typeof document !== 'undefined') {
      const avatarEl = document.querySelector('[data-ss-profile-avatar="true"]') as HTMLElement | null;
      if (avatarEl) {
        const rect = avatarEl.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) {
          const ax = rect.left + rect.width / 2;
          const ay = rect.top + rect.height / 2;
          setOrigin({
            x: `${Math.round(ax)}px`,
            y: `${Math.round(ay)}px`,
          });
          // Compute delta from screen-center crack (50vw, 46vh) to slightly tilted crown perch on avatar
          const cx = window.innerWidth * 0.5;
          const cy = window.innerHeight * 0.46;
          const perchX = rect.left + rect.width * 0.68;
          const perchY = rect.top - rect.height * 0.08;
          setCrownTarget({
            dx: Math.round(perchX - cx),
            dy: Math.round(perchY - cy),
            scale: Number(Math.max(0.24, Math.min(0.45, (rect.width * 0.56) / 140)).toFixed(3)),
          });
        } else {
          setOrigin({ x: '50%', y: '44%' });
          setCrownTarget({ dx: 0, dy: -40, scale: 0.34 });
        }
      } else {
        setOrigin({ x: '50%', y: '44%' });
        setCrownTarget({ dx: 0, dy: -40, scale: 0.34 });
      }
    }
    setVisible(true);
    if (loop) return;
    let handoffTimer: number | null = null;
    const isSovereignViewport = !isCard && def.id === 'sovereign_rift';
    if (isSovereignViewport && typeof window !== 'undefined') {
      const win = window as unknown as { __ssSovereignIntroActive?: boolean };
      win.__ssSovereignIntroActive = true;
      window.dispatchEvent(new CustomEvent('ss-sovereign-intro', { detail: { active: true } }));
      handoffTimer = window.setTimeout(() => {
        win.__ssSovereignIntroActive = false;
        window.dispatchEvent(new CustomEvent('ss-sovereign-intro', { detail: { active: false, landed: true } }));
      }, Math.round(durationMs * 0.8));
    }
    const timer = window.setTimeout(() => setVisible(false), durationMs + 80);
    return () => {
      window.clearTimeout(timer);
      if (handoffTimer) window.clearTimeout(handoffTimer);
      if (isSovereignViewport && typeof window !== 'undefined') {
        (window as unknown as { __ssSovereignIntroActive?: boolean }).__ssSovereignIntroActive = false;
        window.dispatchEvent(new CustomEvent('ss-sovereign-intro', { detail: { active: false } }));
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
    const count = isCard ? 16 : 42;
    return Array.from({ length: count }, (_, i) => ({
      id: i,
      left: seededRand(i * 3 + 1) * 100,
      top: seededRand(i * 3 + 2) * 100,
      delay: seededRand(i * 5 + 3) * (loop ? 2.1 : 0.95),
      duration: (isCard ? 1.9 : 2.2) + seededRand(i * 7 + 4) * 1.3,
      size: (isCard ? 8 : 13) + seededRand(i * 11 + 5) * (isCard ? 9 : 20),
      driftX: (seededRand(i * 13 + 6) - 0.5) * (isCard ? 46 : 130),
      huePick: i % 4,
      angle: Math.round((i / count) * 360 + seededRand(i * 17 + 7) * 18),
    }));
  }, [isCard, loop]);

  if (!visible || def.id === 'none' || disabledByMotion) return null;

  const isSovereign = def.id === 'sovereign_rift';
  const envelopeClass = loop ? '' : isSovereign ? 'ss-fx-envelope-sovereign' : 'ss-fx-envelope';
  const wrapperClass = isCard
    ? `ss-fx-allow pointer-events-none absolute inset-0 overflow-hidden rounded-[inherit] ${className}`
    : `ss-fx-allow pointer-events-none fixed inset-0 z-[9999] overflow-hidden ${envelopeClass} ${forcePlay ? 'ss-fx-force-play' : ''} ${className}`;

  const iter = loop ? 'infinite' : '1';
  const fillMode = loop ? 'both' : 'forwards';

  const auraStyle = (gradient: string): React.CSSProperties => ({
    background: gradient,
    animation: loop ? undefined : `ss-fx-aura-pulse 3.6s ease-out 1 forwards`,
  });

  const renderEffect = (id: ProfileAnimationId) => {
    switch (id) {
      case 'sakura_drift':
        return (
          <>
            <div
              className="absolute inset-0"
              style={auraStyle(
                'radial-gradient(circle at 20% 15%, rgba(255,112,166,0.48) 0%, transparent 52%), radial-gradient(circle at 82% 8%, rgba(255,182,213,0.42) 0%, transparent 48%), radial-gradient(circle at 50% 100%, rgba(190,24,93,0.22) 0%, transparent 55%)'
              )}
            />
            {particles.map((p) => (
              <svg
                key={p.id}
                viewBox="0 0 24 24"
                className="absolute"
                style={{
                  left: `${p.left}%`,
                  top: isCard ? '-18px' : '-28px',
                  width: `${p.size}px`,
                  height: `${p.size}px`,
                  animation: `${isCard ? 'ss-fx-sakura-fall-card' : 'ss-fx-sakura-fall'} ${p.duration}s ease-in-out ${p.delay}s ${iter} ${fillMode}`,
                  filter: 'drop-shadow(0 0 10px rgba(255,112,166,0.9))',
                }}
              >
                <path
                  d="M12 2C7.2 6 3.5 10.5 6.8 15.8C8.4 18.2 11 20 12 22C13 20 15.6 18.2 17.2 15.8C20.5 10.5 16.8 6 12 2Z"
                  fill={p.huePick === 0 ? '#FFE4EE' : p.huePick % 2 === 0 ? '#FF8FB1' : '#FF5C93'}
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
                'linear-gradient(180deg, rgba(2,44,34,0.46) 0%, rgba(0,214,143,0.18) 45%, transparent 100%)'
              )}
            />
            {[0, 1, 2, 3].map((band) => (
              <div
                key={band}
                className="absolute inset-x-[-28%] rounded-full"
                style={{
                  top: `${band * (isCard ? 22 : 15) - 10}%`,
                  height: isCard ? '52%' : '38%',
                  background:
                    band % 3 === 0
                      ? 'linear-gradient(90deg, transparent 0%, rgba(0,214,143,0.62) 28%, rgba(46,228,166,0.72) 52%, rgba(14,165,233,0.48) 76%, transparent 100%)'
                      : band % 3 === 1
                        ? 'linear-gradient(90deg, transparent 0%, rgba(16,185,129,0.56) 25%, rgba(110,231,183,0.72) 55%, rgba(45,212,191,0.42) 80%, transparent 100%)'
                        : 'linear-gradient(90deg, transparent 0%, rgba(56,189,248,0.48) 32%, rgba(0,214,143,0.65) 66%, transparent 100%)',
                  filter: `blur(${isCard ? 8 : 26}px)`,
                  animation: `ss-fx-aurora-sweep ${2.7 + band * 0.35}s ease-in-out ${band * 0.18}s ${iter} ${fillMode}`,
                }}
              />
            ))}
            {particles.slice(0, isCard ? 10 : 24).map((p) => (
              <span
                key={p.id}
                className="absolute rounded-full bg-[#A7F3D0]"
                style={{
                  left: `${p.left}%`,
                  top: `${p.top * 0.72}%`,
                  width: isCard ? '3px' : '5px',
                  height: isCard ? '3px' : '5px',
                  boxShadow: '0 0 14px #00D68F, 0 0 24px #34D399',
                  animation: `ss-fx-twinkle ${1.0 + p.delay * 0.4}s ease-in-out ${p.delay * 0.4}s infinite`,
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
                height: isCard ? '85%' : '68%',
                ...auraStyle(
                  'linear-gradient(to top, rgba(255,65,20,0.62) 0%, rgba(251,146,60,0.28) 42%, rgba(234,88,12,0.08) 70%, transparent 100%)'
                ),
              }}
            />
            {particles.map((p) => (
              <span
                key={p.id}
                className="absolute rounded-full"
                style={{
                  left: `${p.left}%`,
                  bottom: isCard ? '-6px' : '-14px',
                  width: `${Math.max(4, p.size * (isCard ? 0.5 : 0.48))}px`,
                  height: `${Math.max(4, p.size * (isCard ? 0.5 : 0.48))}px`,
                  background: p.huePick === 0 ? '#FFFFFF' : p.huePick % 2 === 0 ? '#FDE047' : '#FF5A36',
                  boxShadow: `0 0 ${isCard ? 12 : 22}px ${p.huePick % 2 === 0 ? '#F59E0B' : '#FF3D00'}, 0 0 ${isCard ? 20 : 34}px rgba(255,90,54,0.65)`,
                  ['--ss-drift-x' as string]: `${p.driftX}px`,
                  animation: `${isCard ? 'ss-fx-ember-rise-card' : 'ss-fx-ember-rise'} ${p.duration * 0.78}s ease-out ${p.delay}s ${iter} ${fillMode}`,
                }}
              />
            ))}
          </>
        );

      case 'cyber_matrix':
        return (
          <>
            <div
              className="absolute inset-0"
              style={auraStyle(
                'linear-gradient(180deg, rgba(0,214,143,0.34) 0%, rgba(4,28,22,0.24) 48%, rgba(0,214,143,0.28) 100%)'
              )}
            />
            <div
              className="absolute inset-x-0 h-[3px]"
              style={{
                background: 'linear-gradient(90deg, transparent 0%, #2EE4A6 30%, #FFFFFF 50%, #2EE4A6 70%, transparent 100%)',
                boxShadow: '0 0 24px #00D68F, 0 0 42px #00D68F',
                animation: `ss-fx-scanline ${isCard ? 1.8 : 2.2}s linear ${iter}`,
              }}
            />
            {particles.map((p) => (
              <span
                key={p.id}
                className="absolute rounded-full"
                style={{
                  left: `${(p.id / particles.length) * 98 + 1}%`,
                  top: '-30%',
                  width: isCard ? '2.5px' : '3.5px',
                  height: isCard ? `${26 + (p.id % 3) * 18}px` : `${85 + (p.id % 5) * 44}px`,
                  background:
                    'linear-gradient(to bottom, transparent 0%, rgba(0,214,143,0.55) 35%, #A7F3D0 85%, #FFFFFF 100%)',
                  boxShadow: '0 0 12px #00D68F, 0 0 20px rgba(46,228,166,0.75)',
                  animation: `${isCard ? 'ss-fx-cyber-drop-card' : 'ss-fx-cyber-drop'} ${0.95 + (p.id % 4) * 0.28}s linear ${p.delay * 0.5}s ${iter} ${fillMode}`,
                }}
              />
            ))}
          </>
        );

      case 'lightning_pulse':
        return (
          <>
            <div
              className="absolute inset-0"
              style={{
                background:
                  'radial-gradient(circle at 50% 25%, rgba(165,243,252,0.62) 0%, rgba(99,102,241,0.42) 38%, rgba(15,23,42,0.52) 100%)',
                animation: `ss-fx-lightning-flash 2.3s ease-in-out ${iter} ${fillMode}`,
              }}
            />
            <svg
              viewBox="0 0 400 240"
              preserveAspectRatio="none"
              className="absolute inset-0 h-full w-full"
              style={{
                animation: `ss-fx-lightning-flash 2.1s ease-in-out 0.05s ${iter} ${fillMode}`,
                filter: 'drop-shadow(0 0 10px #FFFFFF) drop-shadow(0 0 24px #22D3EE) drop-shadow(0 0 42px #818CF8)',
              }}
            >
              <polyline points="68,0 96,52 62,68 118,142 84,154 134,240" fill="none" stroke="#FFFFFF" strokeWidth={isCard ? '4' : '3.8'} strokeLinecap="round" strokeLinejoin="round" />
              <polyline points="324,0 294,48 332,64 276,136 308,148 258,240" fill="none" stroke="#E0F2FE" strokeWidth={isCard ? '3.5' : '3.4'} strokeLinecap="round" strokeLinejoin="round" />
              <polyline points="198,0 218,46 184,58 228,128 192,144 214,240" fill="none" stroke="#A5F3FC" strokeWidth={isCard ? '3.2' : '3'} strokeLinecap="round" strokeLinejoin="round" />
              <polyline points="96,52 138,84 126,110" fill="none" stroke="#C4B5FD" strokeWidth="2.2" strokeLinecap="round" />
              <polyline points="294,48 248,86 264,114" fill="none" stroke="#C4B5FD" strokeWidth="2.2" strokeLinecap="round" />
            </svg>
          </>
        );

      case 'frost_crystals':
        return (
          <>
            <div
              className="absolute inset-0"
              style={auraStyle(
                'radial-gradient(circle at 50% 0%, rgba(147,197,253,0.52) 0%, transparent 56%), radial-gradient(circle at 0% 100%, rgba(186,230,253,0.42) 0%, transparent 52%), radial-gradient(circle at 100% 100%, rgba(125,211,252,0.42) 0%, transparent 52%)'
              )}
            />
            {particles.map((p) => (
              <svg
                key={p.id}
                viewBox="0 0 24 24"
                className="absolute"
                style={{
                  left: `${p.left}%`,
                  top: isCard ? '-18px' : '-26px',
                  width: `${p.size * 1.15}px`,
                  height: `${p.size * 1.15}px`,
                  ['--ss-drift-x' as string]: `${p.driftX * 0.75}px`,
                  animation: `${isCard ? 'ss-fx-frost-fall-card' : 'ss-fx-frost-fall'} ${p.duration * 0.95}s linear ${p.delay}s ${iter} ${fillMode}`,
                  filter: 'drop-shadow(0 0 10px rgba(186,230,253,0.95))',
                }}
              >
                <g stroke={p.huePick === 0 ? '#FFFFFF' : '#BAE6FD'} strokeWidth="2.1" strokeLinecap="round">
                  <line x1="12" y1="2" x2="12" y2="22" />
                  <line x1="2" y1="12" x2="22" y2="12" />
                  <line x1="5" y1="5" x2="19" y2="19" />
                  <line x1="19" y1="5" x2="5" y2="19" />
                </g>
              </svg>
            ))}
          </>
        );

      case 'golden_confetti': {
        const colors = ['#F5C451', '#FFF0B3', '#00D68F', '#FFFFFF'];
        return (
          <>
            <div
              className="absolute inset-0"
              style={auraStyle(
                'radial-gradient(circle at 50% 10%, rgba(251,191,36,0.42) 0%, rgba(245,158,11,0.16) 44%, transparent 74%)'
              )}
            />
            {particles.map((p) => (
              <span
                key={p.id}
                className="absolute rounded-[2px]"
                style={{
                  left: `${p.left}%`,
                  top: isCard ? '-18px' : '-26px',
                  width: `${isCard ? 6 : 12}px`,
                  height: `${isCard ? 12 : 22}px`,
                  backgroundColor: colors[p.huePick],
                  boxShadow: `0 0 ${isCard ? 8 : 16}px ${colors[p.huePick]}`,
                  ['--ss-drift-x' as string]: `${p.driftX}px`,
                  animation: `${isCard ? 'ss-fx-confetti-pop-card' : 'ss-fx-confetti-pop'} ${p.duration * 0.88}s cubic-bezier(0.25, 0.85, 0.35, 1) ${p.delay * 0.7}s ${iter} ${fillMode}`,
                }}
              />
            ))}
          </>
        );
      }

      case 'neon_plasma':
        return (
          <>
            <div
              className="absolute inset-0"
              style={auraStyle(
                `radial-gradient(circle at ${isCard ? '50% 50%' : `${origin.x} ${origin.y}`}, rgba(232,121,249,0.52) 0%, rgba(34,211,238,0.34) 36%, rgba(88,28,135,0.38) 72%, transparent 100%)`
              )}
            />
            {[0, 1, 2, 3].map((ring) => (
              <div
                key={ring}
                className="absolute rounded-full"
                style={{
                  left: isCard ? '50%' : origin.x,
                  top: isCard ? '50%' : origin.y,
                  width: isCard ? '96px' : '64vmin',
                  height: isCard ? '96px' : '64vmin',
                  border: `${isCard ? 4 : 7}px solid transparent`,
                  background:
                    'conic-gradient(from 0deg, #F0ABFC, #22D3EE, #818CF8, #E879F9, #F0ABFC) border-box',
                  WebkitMask: 'linear-gradient(#fff 0 0) padding-box, linear-gradient(#fff 0 0)',
                  WebkitMaskComposite: 'xor',
                  maskComposite: 'exclude',
                  filter: `drop-shadow(0 0 ${isCard ? 12 : 28}px rgba(232,121,249,0.95))`,
                  animation: `ss-fx-plasma-ring ${2.2 + ring * 0.36}s ease-out ${ring * 0.24}s ${iter} ${fillMode}`,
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
                'radial-gradient(circle at 22% 76%, rgba(6,182,212,0.54) 0%, transparent 56%), radial-gradient(circle at 80% 24%, rgba(16,185,129,0.44) 0%, transparent 52%), radial-gradient(circle at 50% 50%, rgba(3,24,40,0.38) 0%, transparent 80%)'
              )}
            />
            {particles.slice(0, isCard ? 12 : 28).map((p) => (
              <span
                key={p.id}
                className="absolute rounded-full"
                style={{
                  left: `${p.left}%`,
                  top: `${16 + p.top * 0.8}%`,
                  width: `${isCard ? 14 + (p.id % 3) * 8 : 26 + (p.id % 4) * 24}px`,
                  height: `${isCard ? 14 + (p.id % 3) * 8 : 26 + (p.id % 4) * 24}px`,
                  background:
                    p.huePick % 2 === 0
                      ? 'radial-gradient(circle, rgba(255,255,255,0.95) 0%, rgba(34,211,238,0.8) 38%, rgba(6,182,212,0.22) 68%, transparent 80%)'
                      : 'radial-gradient(circle, rgba(236,253,245,0.95) 0%, rgba(52,211,153,0.78) 40%, rgba(16,185,129,0.2) 68%, transparent 80%)',
                  ['--ss-drift-x' as string]: `${p.driftX * 0.6}px`,
                  animation: `ss-fx-bio-float ${p.duration}s ease-in-out ${p.delay * 0.55}s ${iter} ${fillMode}`,
                }}
              />
            ))}
          </>
        );

      case 'water_vortex':
        return (
          <>
            {/* Deep ocean maelstrom backdrop anchored to avatar */}
            <div
              className="absolute inset-0"
              style={auraStyle(
                `radial-gradient(circle at ${isCard ? '50% 50%' : `${origin.x} ${origin.y}`}, rgba(2,12,24,0.22) 0%, rgba(7,89,133,0.58) 44%, rgba(2,22,38,0.78) 100%)`
              )}
            />

            {/* Expanding shockwave water ripples radiating from avatar */}
            {[0, 1, 2].map((r) => (
              <div
                key={`wr-${r}`}
                className="absolute rounded-full"
                style={{
                  left: isCard ? '50%' : origin.x,
                  top: isCard ? '50%' : origin.y,
                  width: isCard ? '68px' : '46vmin',
                  height: isCard ? '68px' : '46vmin',
                  border: `${isCard ? 3 : 5}px solid rgba(186,230,253,0.88)`,
                  boxShadow: isCard
                    ? '0 0 12px rgba(56,189,248,0.9)'
                    : '0 0 28px rgba(56,189,248,0.95), inset 0 0 18px rgba(14,165,233,0.7)',
                  animation: `ss-fx-vortex-ripple ${1.9 + r * 0.4}s ease-out ${r * 0.35}s ${iter} ${fillMode}`,
                }}
              />
            ))}

            {/* Primary spinning ocean spiral SVG swirling around avatar */}
            <svg
              viewBox="0 0 400 400"
              className="absolute"
              style={{
                left: isCard ? '50%' : origin.x,
                top: isCard ? '50%' : origin.y,
                width: isCard ? '145px' : '118vmin',
                height: isCard ? '145px' : '118vmin',
                filter: isCard
                  ? 'drop-shadow(0 0 10px rgba(56,189,248,0.95))'
                  : 'drop-shadow(0 0 22px rgba(14,165,233,0.95)) drop-shadow(0 0 44px rgba(186,230,253,0.75))',
                animation: `ss-fx-vortex-spin 3.5s cubic-bezier(0.22, 1, 0.36, 1) ${iter} ${fillMode}`,
              }}
            >
              <g fill="none" strokeLinecap="round">
                {[0, 60, 120, 180, 240, 300].map((rot, idx) => (
                  <path
                    key={rot}
                    transform={`rotate(${rot} 200 200)`}
                    d="M200 128 C258 118, 306 168, 286 232 C266 296, 182 326, 118 286 C58 248, 42 152, 92 88"
                    stroke={idx % 2 === 0 ? '#E0F2FE' : '#38BDF8'}
                    strokeWidth={idx % 2 === 0 ? '14' : '22'}
                    strokeOpacity={idx % 2 === 0 ? '0.92' : '0.78'}
                  />
                ))}
                {[30, 150, 270].map((rot) => (
                  <path
                    key={`foam-${rot}`}
                    transform={`rotate(${rot} 200 200)`}
                    d="M200 144 C242 140, 272 180, 256 226 C242 266, 188 286, 144 260"
                    stroke="#FFFFFF"
                    strokeWidth="7"
                    strokeOpacity="0.95"
                  />
                ))}
              </g>
            </svg>

            {/* Counter-rotating inner vortex ring */}
            <svg
              viewBox="0 0 400 400"
              className="absolute"
              style={{
                left: isCard ? '50%' : origin.x,
                top: isCard ? '50%' : origin.y,
                width: isCard ? '92px' : '74vmin',
                height: isCard ? '92px' : '74vmin',
                filter: 'drop-shadow(0 0 18px #7DD3FC)',
                animation: `ss-fx-vortex-spin-rev 3.5s cubic-bezier(0.22, 1, 0.36, 1) ${iter} ${fillMode}`,
              }}
            >
              <g fill="none" strokeLinecap="round">
                {[0, 90, 180, 270].map((rot, idx) => (
                  <path
                    key={rot}
                    transform={`rotate(${rot} 200 200)`}
                    d="M200 132 C246 130, 278 176, 256 222 C234 268, 170 282, 134 242"
                    stroke={idx % 2 === 0 ? '#FFFFFF' : '#0EA5E9'}
                    strokeWidth={idx % 2 === 0 ? '9' : '15'}
                    strokeOpacity="0.9"
                  />
                ))}
              </g>
            </svg>

            {/* Outward-flinging water spray droplets from avatar */}
            {particles.slice(0, isCard ? 12 : 28).map((p) => (
              <span
                key={`drop-${p.id}`}
                className="absolute rounded-full"
                style={{
                  left: isCard ? '50%' : origin.x,
                  top: isCard ? '50%' : origin.y,
                  width: `${isCard ? 4 + (p.id % 3) * 2 : 7 + (p.id % 4) * 5}px`,
                  height: `${isCard ? 4 + (p.id % 3) * 2 : 7 + (p.id % 4) * 5}px`,
                  background: p.huePick === 0 ? '#FFFFFF' : p.huePick % 2 === 0 ? '#BAE6FD' : '#38BDF8',
                  boxShadow: '0 0 14px #38BDF8, 0 0 24px #E0F2FE',
                  ['--ss-angle' as string]: `${p.angle}deg`,
                  animation: `${isCard ? 'ss-fx-water-spray-card' : 'ss-fx-water-spray'} ${1.6 + (p.id % 4) * 0.28}s ease-out ${p.delay * 0.6}s ${iter} ${fillMode}`,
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
                'radial-gradient(circle at 80% 14%, rgba(167,139,250,0.48) 0%, rgba(30,27,75,0.45) 48%, rgba(9,7,20,0.52) 100%)'
              )}
            />
            {particles.slice(0, isCard ? 9 : 20).map((p) => (
              <span
                key={p.id}
                className="absolute rounded-full"
                style={{
                  left: `${isCard ? 58 + p.left * 0.55 : 44 + p.left * 0.68}%`,
                  top: `${p.top * 0.62 - 8}%`,
                  width: isCard ? '60px' : '165px',
                  height: isCard ? '3px' : '4.5px',
                  background:
                    'linear-gradient(90deg, #FFFFFF 0%, #DDD6FE 24%, rgba(167,139,250,0.72) 55%, transparent 100%)',
                  boxShadow: '0 0 18px #C4B5FD, 0 0 32px rgba(139,92,246,0.8)',
                  animation: `${isCard ? 'ss-fx-meteor-card' : 'ss-fx-meteor'} ${1.1 + (p.id % 4) * 0.28}s ease-out ${p.delay * 0.78}s ${iter} ${fillMode}`,
                }}
              />
            ))}
            {particles.slice(0, isCard ? 10 : 28).map((p) => (
              <span
                key={`s-${p.id}`}
                className="absolute rounded-full bg-white"
                style={{
                  left: `${p.left}%`,
                  top: `${p.top}%`,
                  width: isCard ? '2.5px' : '4px',
                  height: isCard ? '2.5px' : '4px',
                  boxShadow: '0 0 12px #EDE9FE, 0 0 22px #A78BFA',
                  animation: `ss-fx-twinkle ${0.95 + p.delay * 0.45}s ease-in-out ${p.delay * 0.35}s infinite`,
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
                `radial-gradient(circle at ${isCard ? '50% 44%' : `${origin.x} ${origin.y}`}, rgba(251,191,36,0.58) 0%, rgba(217,119,6,0.36) 28%, rgba(9,7,12,0.72) 66%, rgba(9,7,12,0.82) 100%)`
              )}
            />
            {[0, 1].map((f) => (
              <div
                key={`fl-${f}`}
                className="absolute rounded-full"
                style={{
                  left: isCard ? '50%' : origin.x,
                  top: isCard ? '44%' : origin.y,
                  width: isCard ? '72px' : '54vmin',
                  height: isCard ? '72px' : '54vmin',
                  border: `${isCard ? 2 : 4}px solid rgba(254,243,199,0.75)`,
                  boxShadow: '0 0 36px rgba(251,191,36,0.85)',
                  animation: `ss-fx-vortex-ripple ${2.3 + f * 0.65}s ease-out ${f * 0.45}s ${iter} ${fillMode}`,
                }}
              />
            ))}
            <div
              className="absolute rounded-full"
              style={{
                left: isCard ? '50%' : origin.x,
                top: isCard ? '44%' : origin.y,
                width: isCard ? '68px' : '52vmin',
                height: isCard ? '68px' : '52vmin',
                background:
                  'conic-gradient(from 0deg, #FBBF24 0deg, rgba(251,146,60,0.45) 70deg, #FFFFFF 135deg, rgba(217,119,6,0.32) 220deg, #FEF3C7 300deg, #FBBF24 360deg)',
                boxShadow: isCard
                  ? '0 0 26px rgba(251,191,36,0.95), 0 0 52px rgba(245,158,11,0.7)'
                  : '0 0 68px rgba(251,191,36,0.95), 0 0 130px rgba(245,158,11,0.7)',
                animation: `ss-fx-eclipse-spin 3.5s ease-in-out ${iter} ${fillMode}`,
              }}
            >
              <div
                className="absolute rounded-full bg-[#07050A]"
                style={{
                  inset: isCard ? '5px' : '14px',
                }}
              />
            </div>
            {particles.slice(0, isCard ? 12 : 28).map((p) => (
              <span
                key={p.id}
                className="absolute rounded-full bg-[#FEF3C7]"
                style={{
                  left: `${p.left}%`,
                  top: `${p.top}%`,
                  width: isCard ? '2.5px' : '5px',
                  height: isCard ? '2.5px' : '5px',
                  boxShadow: '0 0 14px #FBBF24, 0 0 26px #F59E0B',
                  animation: `ss-fx-twinkle ${0.85 + p.delay * 0.4}s ease-in-out ${p.delay * 0.3}s infinite`,
                }}
              />
            ))}
          </>
        );

      case 'sovereign_rift': {
        const crownSvg = (sizePx: number) => (
          <svg
            viewBox="0 0 120 92"
            width={sizePx}
            height={Math.round(sizePx * 0.77)}
            className="overflow-visible"
          >
            <defs>
              <linearGradient id="ss-sr-gold" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0%" stopColor="#FFF7D6" />
                <stop offset="35%" stopColor="#FBBF24" />
                <stop offset="72%" stopColor="#D97706" />
                <stop offset="100%" stopColor="#FEF08A" />
              </linearGradient>
            </defs>
            <path
              d="M12 72 L4 24 L36 48 L60 8 L84 48 L116 24 L108 72 Z"
              fill="url(#ss-sr-gold)"
              stroke="#FFFBEB"
              strokeWidth="3.5"
              strokeLinejoin="round"
            />
            <rect
              x="12"
              y="72"
              width="96"
              height="13"
              rx="4"
              fill="url(#ss-sr-gold)"
              stroke="#FFFBEB"
              strokeWidth="2.5"
            />
            <circle cx="60" cy="8" r="6" fill="#FFFFFF" />
            <circle cx="4" cy="24" r="5" fill="#FEF08A" />
            <circle cx="116" cy="24" r="5" fill="#FEF08A" />
            <circle cx="60" cy="56" r="7.5" fill="#EF4444" stroke="#FFFBEB" strokeWidth="2" />
            <circle cx="34" cy="60" r="5" fill="#38BDF8" stroke="#FFFBEB" strokeWidth="1.5" />
            <circle cx="86" cy="60" r="5" fill="#38BDF8" stroke="#FFFBEB" strokeWidth="1.5" />
          </svg>
        );

        if (isCard) {
          return (
            <>
              <svg
                viewBox="0 0 120 120"
                preserveAspectRatio="none"
                className="absolute left-1/2 top-1/2 h-full w-24"
                style={{
                  animation: 'ss-fx-rift-void-card 3.2s ease-in-out infinite',
                  filter: 'drop-shadow(0 0 8px rgba(251,191,36,0.9))',
                }}
              >
                <path
                  d="M61 0 L66 15 L62 24 L74 37 L70 46 L82 61 L75 74 L79 86 L68 102 L63 120 L57 120 L53 105 L44 92 L48 79 L37 64 L44 50 L40 38 L52 25 L50 13 L56 0 Z"
                  fill="#000000"
                  stroke="#FDE68A"
                  strokeWidth="2.2"
                  strokeLinejoin="round"
                />
              </svg>
              <div
                className="absolute left-1/2 top-1/2"
                style={{
                  animation: 'ss-fx-crown-card 3.2s ease-in-out infinite',
                  filter: 'drop-shadow(0 0 10px #FBBF24)',
                }}
              >
                {crownSvg(34)}
              </div>
            </>
          );
        }

        // Organic asymmetric jagged fracture path (pure pitch-black interior, natural rock/glass edges)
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
                  'radial-gradient(circle at 50% 48%, #FFFFFF 0%, #FEF08A 22%, #F59E0B 48%, rgba(16,8,2,0.82) 100%)',
                animation: 'ss-fx-rift-flash 5.6s ease-out 1 forwards',
              }}
            />

            {/* Expanding shockwave rings from the center explosion */}
            {[0, 1].map((r) => (
              <div
                key={`sr-ring-${r}`}
                className="absolute left-1/2 top-[48%] rounded-full"
                style={{
                  width: '44vmin',
                  height: '44vmin',
                  border: '5px solid #FEF08A',
                  boxShadow: '0 0 38px #F59E0B, inset 0 0 22px #FFFFFF',
                  animation: `ss-fx-vortex-ripple ${1.55 + r * 0.36}s ease-out ${r * 0.14}s 1 forwards`,
                }}
              />
            ))}

            {/* Secondary branching hairline glass/ground fractures spreading out from the tear */}
            <svg
              viewBox="0 0 500 1000"
              preserveAspectRatio="none"
              className="pointer-events-none absolute left-1/2 top-1/2 h-[104vh] w-[96vw] max-w-[780px]"
              style={{
                animation: 'ss-fx-rift-branches 5.6s ease-out 1 forwards',
                filter: 'drop-shadow(0 0 6px rgba(251,191,36,0.85))',
              }}
            >
              <g fill="none" strokeLinecap="round" strokeLinejoin="round">
                <polyline points="208,178 164,154 138,166 96,142" stroke="#FDE68A" strokeWidth="2.4" strokeOpacity="0.88" />
                <polyline points="178,272 132,248 104,264 62,238" stroke="#F59E0B" strokeWidth="2.2" strokeOpacity="0.78" />
                <polyline points="120,604 72,588 46,612 14,598" stroke="#FDE68A" strokeWidth="2.6" strokeOpacity="0.85" />
                <polyline points="154,712 110,736 86,724 44,758" stroke="#F59E0B" strokeWidth="2" strokeOpacity="0.75" />
                <polyline points="188,814 148,842 122,836" stroke="#FEF08A" strokeWidth="1.8" strokeOpacity="0.7" />
                <polyline points="318,192 362,168 388,184 434,158" stroke="#FDE68A" strokeWidth="2.4" strokeOpacity="0.88" />
                <polyline points="352,288 398,266 426,282 472,254" stroke="#F59E0B" strokeWidth="2.2" strokeOpacity="0.8" />
                <polyline points="406,488 446,472 474,496 498,484" stroke="#FEF08A" strokeWidth="2.6" strokeOpacity="0.9" />
                <polyline points="360,622 406,648 432,636 474,668" stroke="#FDE68A" strokeWidth="2.4" strokeOpacity="0.82" />
                <polyline points="328,730 374,756 398,744 438,772" stroke="#F59E0B" strokeWidth="2" strokeOpacity="0.74" />
                <polyline points="296,832 338,856 364,848" stroke="#FEF08A" strokeWidth="1.8" strokeOpacity="0.68" />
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
                  'drop-shadow(0 0 12px rgba(251,191,36,0.92)) drop-shadow(0 0 32px rgba(245,158,11,0.58))',
              }}
            >
              {/* Soft molten amber outer fracture edge */}
              <path
                d={mainCrackPath}
                fill="#000000"
                stroke="#F59E0B"
                strokeWidth="7"
                strokeLinejoin="miter"
              />
              {/* Crisp sharp fractured glass inner rim */}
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
              className="pointer-events-none absolute inset-y-0 left-1/2 h-full w-24 -translate-x-1/2"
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
            {particles.slice(0, 28).map((p) => {
              const side = p.id % 2 === 0 ? 1 : -1;
              const sx = side * (160 + seededRand(p.id * 9 + 1) * 420);
              const sy = (seededRand(p.id * 11 + 2) - 0.5) * 480;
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
                    boxShadow: '0 0 10px rgba(251,191,36,0.85)',
                    clipPath: 'polygon(0 50%, 40% 0, 100% 35%, 72% 100%)',
                    ['--ss-sx' as string]: `${Math.round(sx)}px`,
                    ['--ss-sy' as string]: `${Math.round(sy)}px`,
                    ['--ss-rot' as string]: `${side * (160 + (p.id % 5) * 60)}deg`,
                    animation: `ss-fx-rift-shard ${1.2 + (p.id % 4) * 0.25}s cubic-bezier(0.22, 1, 0.36, 1) ${0.06 + (p.id % 5) * 0.04}s 1 forwards`,
                  }}
                />
              );
            })}

            {/* Subtle golden aura halo strictly around the emerging crown (leaves the rest of the crack pure black) */}
            <div
              className="absolute left-1/2 top-[46%] rounded-full"
              style={{
                width: '44vmin',
                height: '44vmin',
                background:
                  'conic-gradient(from 0deg, rgba(254,240,138,0.58) 0deg 14deg, transparent 14deg 45deg, rgba(251,191,36,0.48) 45deg 60deg, transparent 60deg 90deg, rgba(254,240,138,0.58) 90deg 105deg, transparent 105deg 135deg, rgba(251,191,36,0.48) 135deg 150deg, transparent 150deg 180deg, rgba(254,240,138,0.58) 180deg 195deg, transparent 195deg 225deg, rgba(251,191,36,0.48) 225deg 240deg, transparent 240deg 270deg, rgba(254,240,138,0.58) 270deg 285deg, transparent 285deg 315deg, rgba(251,191,36,0.48) 315deg 330deg, transparent 330deg 360deg)',
                WebkitMask: 'radial-gradient(circle, #fff 0%, rgba(255,255,255,0.4) 40%, transparent 68%)',
                mask: 'radial-gradient(circle, #fff 0%, rgba(255,255,255,0.4) 40%, transparent 68%)',
                animation: 'ss-fx-rift-rays 5.6s ease-out 1 forwards',
              }}
            />

            {/* Single royal crown emerges from the void crack and floats onto the avatar */}
            <div
              className="absolute left-1/2 top-[46%]"
              style={{
                ['--ss-crown-dx' as string]: `${crownTarget.dx}px`,
                ['--ss-crown-dy' as string]: `${crownTarget.dy}px`,
                ['--ss-crown-scale' as string]: `${crownTarget.scale}`,
                animation: 'ss-fx-crown-emerge 5.6s cubic-bezier(0.22, 1, 0.36, 1) 1 forwards',
              }}
            >
              {crownSvg(124)}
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
      <div className={isCard || isSovereign ? 'absolute inset-0' : 'ss-fx-parallax absolute inset-0'}>
        {renderEffect(def.id)}
      </div>
    </div>
  );

  if (!isCard && typeof document !== 'undefined') {
    return createPortal(overlayNode, document.body);
  }
  return overlayNode;
}
