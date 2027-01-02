import React, { useEffect, useMemo, useState } from 'react';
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

  const isCard = mode === 'card';
  const disabledByMotion = lowAnimations && !forcePlay && !loop;

  useEffect(() => {
    if (def.id === 'none' || disabledByMotion) {
      setVisible(false);
      return;
    }
    setVisible(true);
    if (loop) return;
    const timer = window.setTimeout(() => setVisible(false), 3900);
    return () => window.clearTimeout(timer);
  }, [def.id, playKey, loop, disabledByMotion]);

  const particles = useMemo(() => {
    const count = isCard ? 10 : 26;
    return Array.from({ length: count }, (_, i) => ({
      id: i,
      left: seededRand(i * 3 + 1) * 100,
      top: seededRand(i * 3 + 2) * 100,
      delay: seededRand(i * 5 + 3) * (loop ? 2.4 : 1.15),
      duration: (isCard ? 2.2 : 2.6) + seededRand(i * 7 + 4) * 1.4,
      size: (isCard ? 6 : 10) + seededRand(i * 11 + 5) * (isCard ? 7 : 16),
      driftX: (seededRand(i * 13 + 6) - 0.5) * (isCard ? 36 : 95),
      huePick: i % 4,
    }));
  }, [isCard, loop]);

  if (!visible || def.id === 'none' || disabledByMotion) return null;

  const wrapperClass = isCard
    ? `pointer-events-none absolute inset-0 overflow-hidden rounded-[inherit] ${className}`
    : `pointer-events-none fixed inset-0 z-[70] overflow-hidden ${loop ? '' : 'ss-fx-envelope'} ${forcePlay ? 'ss-fx-force-play' : ''} ${className}`;

  const iter = loop ? 'infinite' : '1';
  const fillMode = loop ? 'both' : 'forwards';

  const renderEffect = (id: ProfileAnimationId) => {
    switch (id) {
      case 'sakura_drift':
        return (
          <>
            <div
              className="absolute inset-0"
              style={{
                background:
                  'radial-gradient(circle at 22% 18%, rgba(255,143,177,0.22) 0%, transparent 55%), radial-gradient(circle at 82% 8%, rgba(255,192,213,0.18) 0%, transparent 48%)',
              }}
            />
            {particles.map((p) => (
              <svg
                key={p.id}
                viewBox="0 0 24 24"
                className="absolute"
                style={{
                  left: `${p.left}%`,
                  top: isCard ? '-16px' : '-24px',
                  width: `${p.size}px`,
                  height: `${p.size}px`,
                  animation: `${isCard ? 'ss-fx-sakura-fall-card' : 'ss-fx-sakura-fall'} ${p.duration}s ease-in-out ${p.delay}s ${iter} ${fillMode}`,
                  filter: 'drop-shadow(0 0 6px rgba(255,143,177,0.55))',
                }}
              >
                <path
                  d="M12 2C7.5 6 4 10.5 7 15.5C8.5 18 11 20 12 22C13 20 15.5 18 17 15.5C20 10.5 16.5 6 12 2Z"
                  fill={p.huePick % 2 === 0 ? '#FFB7CE' : '#FF85AC'}
                  fillOpacity="0.9"
                />
              </svg>
            ))}
          </>
        );

      case 'emerald_aurora':
        return (
          <>
            {[0, 1, 2].map((band) => (
              <div
                key={band}
                className="absolute inset-x-[-20%] rounded-full"
                style={{
                  top: `${band * (isCard ? 26 : 16) - 6}%`,
                  height: isCard ? '44%' : '32%',
                  background:
                    band === 0
                      ? 'linear-gradient(90deg, transparent 0%, rgba(0,214,143,0.34) 32%, rgba(46,228,166,0.42) 55%, rgba(14,165,233,0.22) 78%, transparent 100%)'
                      : band === 1
                        ? 'linear-gradient(90deg, transparent 0%, rgba(16,185,129,0.28) 28%, rgba(52,211,153,0.4) 58%, transparent 100%)'
                        : 'linear-gradient(90deg, transparent 0%, rgba(45,212,191,0.32) 38%, rgba(0,214,143,0.28) 70%, transparent 100%)',
                  filter: `blur(${isCard ? 10 : 28}px)`,
                  animation: `ss-fx-aurora-sweep ${3.1 + band * 0.5}s ease-in-out ${band * 0.25}s ${iter} ${fillMode}`,
                }}
              />
            ))}
            {particles.slice(0, isCard ? 6 : 14).map((p) => (
              <span
                key={p.id}
                className="absolute rounded-full bg-[#7DFAD0]"
                style={{
                  left: `${p.left}%`,
                  top: `${p.top * 0.65}%`,
                  width: isCard ? '2px' : '4px',
                  height: isCard ? '2px' : '4px',
                  boxShadow: '0 0 10px rgba(0,214,143,0.9)',
                  animation: `ss-fx-twinkle ${1.4 + p.delay * 0.4}s ease-in-out ${p.delay * 0.5}s infinite`,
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
                height: isCard ? '65%' : '45%',
                background:
                  'linear-gradient(to top, rgba(255,90,54,0.32) 0%, rgba(251,146,60,0.12) 48%, transparent 100%)',
              }}
            />
            {particles.map((p) => (
              <span
                key={p.id}
                className="absolute rounded-full"
                style={{
                  left: `${p.left}%`,
                  bottom: isCard ? '-4px' : '-10px',
                  width: `${Math.max(3, p.size * (isCard ? 0.45 : 0.42))}px`,
                  height: `${Math.max(3, p.size * (isCard ? 0.45 : 0.42))}px`,
                  background: p.huePick % 2 === 0 ? '#FFD166' : '#FF5A36',
                  boxShadow: `0 0 ${isCard ? 8 : 14}px ${p.huePick % 2 === 0 ? '#FBBF24' : '#FF5A36'}`,
                  ['--ss-drift-x' as string]: `${p.driftX}px`,
                  animation: `${isCard ? 'ss-fx-ember-rise-card' : 'ss-fx-ember-rise'} ${p.duration * 0.85}s ease-out ${p.delay}s ${iter} ${fillMode}`,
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
              style={{
                background:
                  'linear-gradient(180deg, rgba(0,214,143,0.16) 0%, transparent 45%, rgba(0,214,143,0.08) 100%)',
              }}
            />
            {particles.map((p) => (
              <span
                key={p.id}
                className="absolute rounded-full"
                style={{
                  left: `${(p.id / particles.length) * 96 + 2}%`,
                  top: '-25%',
                  width: isCard ? '2px' : '2.5px',
                  height: isCard ? `${22 + (p.id % 3) * 14}px` : `${65 + (p.id % 5) * 32}px`,
                  background:
                    'linear-gradient(to bottom, transparent 0%, rgba(0,214,143,0.35) 35%, #7DFAD0 100%)',
                  boxShadow: '0 0 8px rgba(0,214,143,0.85)',
                  animation: `${isCard ? 'ss-fx-cyber-drop-card' : 'ss-fx-cyber-drop'} ${1.2 + (p.id % 4) * 0.32}s linear ${p.delay * 0.6}s ${iter} ${fillMode}`,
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
                  'radial-gradient(circle at 50% 25%, rgba(92,225,230,0.28) 0%, rgba(129,140,248,0.18) 38%, transparent 72%)',
                animation: `ss-fx-lightning-flash 2.8s ease-in-out ${iter} ${fillMode}`,
              }}
            />
            <svg
              viewBox="0 0 400 220"
              preserveAspectRatio="none"
              className="absolute inset-0 h-full w-full"
              style={{
                animation: `ss-fx-lightning-flash 2.4s ease-in-out 0.1s ${iter} ${fillMode}`,
                filter: 'drop-shadow(0 0 12px #5CE1E6) drop-shadow(0 0 24px #818CF8)',
              }}
            >
              <polyline
                points="82,0 104,56 76,68 122,138 96,144 138,220"
                fill="none"
                stroke="#E0F2FE"
                strokeWidth={isCard ? '3' : '2.8'}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <polyline
                points="305,0 282,48 310,60 270,126 294,132 252,220"
                fill="none"
                stroke="#A5F3FC"
                strokeWidth={isCard ? '2.5' : '2.4'}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <polyline
                points="196,0 212,42 192,50 214,98"
                fill="none"
                stroke="#C4B5FD"
                strokeWidth={isCard ? '2' : '1.8'}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </>
        );

      case 'frost_crystals':
        return (
          <>
            <div
              className="absolute inset-0"
              style={{
                background:
                  'radial-gradient(circle at 50% 0%, rgba(147,197,253,0.28) 0%, transparent 58%), radial-gradient(circle at 10% 100%, rgba(186,230,253,0.18) 0%, transparent 50%)',
              }}
            />
            {particles.map((p) => (
              <svg
                key={p.id}
                viewBox="0 0 24 24"
                className="absolute"
                style={{
                  left: `${p.left}%`,
                  top: isCard ? '-14px' : '-20px',
                  width: `${p.size}px`,
                  height: `${p.size}px`,
                  ['--ss-drift-x' as string]: `${p.driftX * 0.6}px`,
                  animation: `${isCard ? 'ss-fx-frost-fall-card' : 'ss-fx-frost-fall'} ${p.duration * 1.05}s linear ${p.delay}s ${iter} ${fillMode}`,
                  filter: 'drop-shadow(0 0 6px rgba(147,197,253,0.85))',
                }}
              >
                <g stroke="#E0F2FE" strokeWidth="1.8" strokeLinecap="round">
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
        const colors = ['#F5C451', '#FFE8A3', '#00D68F', '#FFFFFF'];
        return (
          <>
            {particles.map((p) => (
              <span
                key={p.id}
                className="absolute rounded-[2px]"
                style={{
                  left: `${p.left}%`,
                  top: isCard ? '-14px' : '-20px',
                  width: `${isCard ? 5 : 9}px`,
                  height: `${isCard ? 9 : 16}px`,
                  backgroundColor: colors[p.huePick],
                  boxShadow: p.huePick === 0 ? '0 0 8px rgba(245,196,81,0.75)' : 'none',
                  ['--ss-drift-x' as string]: `${p.driftX}px`,
                  animation: `${isCard ? 'ss-fx-confetti-pop-card' : 'ss-fx-confetti-pop'} ${p.duration * 0.95}s cubic-bezier(0.25, 0.85, 0.35, 1) ${p.delay * 0.8}s ${iter} ${fillMode}`,
                }}
              />
            ))}
          </>
        );
      }

      case 'neon_plasma':
        return (
          <>
            {[0, 1, 2].map((ring) => (
              <div
                key={ring}
                className="absolute left-1/2 top-1/2 rounded-full"
                style={{
                  width: isCard ? '84px' : '56vmin',
                  height: isCard ? '84px' : '56vmin',
                  border: `${isCard ? 3 : 4}px solid transparent`,
                  background:
                    'conic-gradient(from 0deg, rgba(232,121,249,0.85), rgba(34,211,238,0.85), rgba(129,140,248,0.85), rgba(232,121,249,0.85)) border-box',
                  WebkitMask: 'linear-gradient(#fff 0 0) padding-box, linear-gradient(#fff 0 0)',
                  WebkitMaskComposite: 'xor',
                  maskComposite: 'exclude',
                  filter: `drop-shadow(0 0 ${isCard ? 8 : 18}px rgba(232,121,249,0.75))`,
                  animation: `ss-fx-plasma-ring ${2.6 + ring * 0.45}s ease-out ${ring * 0.35}s ${iter} ${fillMode}`,
                }}
              />
            ))}
            <div
              className="absolute inset-0"
              style={{
                background:
                  'radial-gradient(circle at 50% 50%, rgba(232,121,249,0.22) 0%, rgba(34,211,238,0.12) 40%, transparent 72%)',
              }}
            />
          </>
        );

      case 'bioluminescence':
        return (
          <>
            <div
              className="absolute inset-0"
              style={{
                background:
                  'radial-gradient(circle at 20% 80%, rgba(34,211,238,0.24) 0%, transparent 52%), radial-gradient(circle at 82% 28%, rgba(56,189,248,0.2) 0%, transparent 48%)',
              }}
            />
            {particles.slice(0, isCard ? 8 : 18).map((p) => (
              <span
                key={p.id}
                className="absolute rounded-full"
                style={{
                  left: `${p.left}%`,
                  top: `${30 + p.top * 0.68}%`,
                  width: `${isCard ? 10 + (p.id % 3) * 6 : 18 + (p.id % 4) * 16}px`,
                  height: `${isCard ? 10 + (p.id % 3) * 6 : 18 + (p.id % 4) * 16}px`,
                  background:
                    p.huePick % 2 === 0
                      ? 'radial-gradient(circle, rgba(165,243,252,0.92) 0%, rgba(34,211,238,0.4) 55%, transparent 75%)'
                      : 'radial-gradient(circle, rgba(110,231,183,0.9) 0%, rgba(16,185,129,0.35) 55%, transparent 75%)',
                  ['--ss-drift-x' as string]: `${p.driftX * 0.45}px`,
                  animation: `ss-fx-bio-float ${p.duration * 1.1}s ease-in-out ${p.delay * 0.6}s ${iter} ${fillMode}`,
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
              style={{
                background:
                  'radial-gradient(circle at 78% 18%, rgba(196,181,253,0.2) 0%, transparent 45%)',
              }}
            />
            {particles.slice(0, isCard ? 6 : 12).map((p) => (
              <span
                key={p.id}
                className="absolute rounded-full"
                style={{
                  left: `${isCard ? 55 + p.left * 0.55 : 42 + p.left * 0.65}%`,
                  top: `${(p.top * 0.55) - 6}%`,
                  width: isCard ? '44px' : '118px',
                  height: isCard ? '2px' : '3px',
                  background:
                    'linear-gradient(90deg, #FFFFFF 0%, rgba(196,181,253,0.85) 28%, transparent 100%)',
                  boxShadow: '0 0 12px rgba(196,181,253,0.85)',
                  animation: `${isCard ? 'ss-fx-meteor-card' : 'ss-fx-meteor'} ${1.35 + (p.id % 4) * 0.35}s ease-out ${p.delay * 0.9}s ${iter} ${fillMode}`,
                }}
              />
            ))}
            {particles.slice(0, isCard ? 6 : 18).map((p) => (
              <span
                key={`s-${p.id}`}
                className="absolute rounded-full bg-white"
                style={{
                  left: `${p.left}%`,
                  top: `${p.top}%`,
                  width: isCard ? '2px' : '3px',
                  height: isCard ? '2px' : '3px',
                  boxShadow: '0 0 8px #EDE9FE',
                  animation: `ss-fx-twinkle ${1.2 + p.delay * 0.5}s ease-in-out ${p.delay * 0.4}s infinite`,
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
              style={{
                background:
                  'radial-gradient(circle at 50% 42%, rgba(251,191,36,0.28) 0%, rgba(180,83,9,0.16) 28%, rgba(7,5,10,0.45) 68%, transparent 100%)',
              }}
            />
            <div
              className="absolute left-1/2 top-[44%] rounded-full"
              style={{
                width: isCard ? '58px' : '44vmin',
                height: isCard ? '58px' : '44vmin',
                background:
                  'conic-gradient(from 0deg, #FBBF24 0deg, rgba(251,146,60,0.3) 75deg, #FEF3C7 145deg, rgba(217,119,6,0.2) 225deg, #FBBF24 360deg)',
                boxShadow: isCard
                  ? '0 0 18px rgba(251,191,36,0.8), 0 0 36px rgba(245,158,11,0.45)'
                  : '0 0 48px rgba(251,191,36,0.75), 0 0 96px rgba(245,158,11,0.45)',
                animation: `ss-fx-eclipse-spin 3.4s ease-in-out ${iter} ${fillMode}`,
              }}
            >
              <div
                className="absolute rounded-full bg-[#09070C]"
                style={{
                  inset: isCard ? '4px' : '10px',
                }}
              />
            </div>
            {particles.slice(0, isCard ? 8 : 20).map((p) => (
              <span
                key={p.id}
                className="absolute rounded-full bg-[#FDE68A]"
                style={{
                  left: `${p.left}%`,
                  top: `${p.top}%`,
                  width: isCard ? '2px' : '3.5px',
                  height: isCard ? '2px' : '3.5px',
                  boxShadow: '0 0 10px #FBBF24',
                  animation: `ss-fx-twinkle ${1.1 + p.delay * 0.45}s ease-in-out ${p.delay * 0.35}s infinite`,
                }}
              />
            ))}
          </>
        );

      default:
        return null;
    }
  };

  return (
    <div aria-hidden="true" className={wrapperClass}>
      {renderEffect(def.id)}
    </div>
  );
}
