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
  const rootRef = React.useRef<HTMLDivElement | null>(null);

  const isCard = mode === 'card';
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
          setOrigin({
            x: `${Math.round(rect.left + rect.width / 2)}px`,
            y: `${Math.round(rect.top + rect.height / 2)}px`,
          });
        } else {
          setOrigin({ x: '50%', y: '44%' });
        }
      } else {
        setOrigin({ x: '50%', y: '44%' });
      }
    }
    setVisible(true);
    if (loop) return;
    const timer = window.setTimeout(() => setVisible(false), 3950);
    return () => window.clearTimeout(timer);
  }, [def.id, playKey, loop, disabledByMotion, isCard]);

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

  const wrapperClass = isCard
    ? `ss-fx-allow pointer-events-none absolute inset-0 overflow-hidden rounded-[inherit] ${className}`
    : `ss-fx-allow pointer-events-none fixed inset-0 z-[9999] overflow-hidden ${loop ? '' : 'ss-fx-envelope'} ${forcePlay ? 'ss-fx-force-play' : ''} ${className}`;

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

      default:
        return null;
    }
  };

  const overlayNode = (
    <div ref={rootRef} aria-hidden="true" className={wrapperClass}>
      <div className={isCard ? 'absolute inset-0' : 'ss-fx-parallax absolute inset-0'}>
        {renderEffect(def.id)}
      </div>
    </div>
  );

  if (!isCard && typeof document !== 'undefined') {
    return createPortal(overlayNode, document.body);
  }
  return overlayNode;
}
