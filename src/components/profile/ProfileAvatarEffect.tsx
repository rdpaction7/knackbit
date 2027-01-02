import React, { useEffect, useState } from 'react';
import { getProfileAnimationDef, type ProfileAnimationId } from '@/src/lib/profileAnimations';
import { useUiSettings } from '@/src/contexts/UiSettingsContext';

interface ProfileAvatarEffectProps {
  animationId?: string | null;
  /** Increment to trigger an interactive rebound + shockwave burst from the avatar */
  playKey?: number;
  size: number;
  className?: string;
  children: React.ReactNode;
}

interface OrbitSpec {
  ringGradient: string;
  outerRingColor: string;
  glowColor: string;
  particleColor: string;
  secondaryColor: string;
  spinSec: number;
  orbitCount: number;
}

function getOrbitSpec(id: ProfileAnimationId): OrbitSpec {
  switch (id) {
    case 'sakura_drift':
      return {
        ringGradient: 'conic-gradient(from 0deg, #FF8FB1, #FFE4EE, #FF5C93, transparent, #FF8FB1)',
        outerRingColor: 'rgba(255,143,177,0.72)',
        glowColor: 'rgba(255,112,166,0.72)',
        particleColor: '#FFC2D6',
        secondaryColor: '#FF4D8A',
        spinSec: 6.2,
        orbitCount: 7,
      };
    case 'emerald_aurora':
      return {
        ringGradient: 'conic-gradient(from 0deg, #00D68F, #38BDF8, #A7F3D0, transparent 78%, #00D68F)',
        outerRingColor: 'rgba(52,211,153,0.78)',
        glowColor: 'rgba(0,214,143,0.76)',
        particleColor: '#6EE7B7',
        secondaryColor: '#38BDF8',
        spinSec: 5.0,
        orbitCount: 6,
      };
    case 'ember_sparks':
      return {
        ringGradient: 'conic-gradient(from 0deg, #FF3D00, #FEF08A, #FF6B35, transparent 80%, #FF3D00)',
        outerRingColor: 'rgba(255,90,54,0.88)',
        glowColor: 'rgba(255,69,0,0.84)',
        particleColor: '#FEF08A',
        secondaryColor: '#FF4500',
        spinSec: 3.4,
        orbitCount: 8,
      };
    case 'cyber_matrix':
      return {
        ringGradient: 'conic-gradient(from 0deg, #00D68F, #FFFFFF 12%, transparent 42%, #2EE4A6, transparent 80%, #00D68F)',
        outerRingColor: 'rgba(46,228,166,0.9)',
        glowColor: 'rgba(0,214,143,0.82)',
        particleColor: '#A7F3D0',
        secondaryColor: '#00D68F',
        spinSec: 2.9,
        orbitCount: 8,
      };
    case 'lightning_pulse':
      return {
        ringGradient: 'conic-gradient(from 0deg, #FFFFFF, #22D3EE, #818CF8, transparent 54%, #E0F2FE, #FFFFFF)',
        outerRingColor: 'rgba(103,232,249,0.95)',
        glowColor: 'rgba(56,189,248,0.92)',
        particleColor: '#FFFFFF',
        secondaryColor: '#818CF8',
        spinSec: 2.1,
        orbitCount: 6,
      };
    case 'frost_crystals':
      return {
        ringGradient: 'conic-gradient(from 0deg, #FFFFFF, #7DD3FC, #E0F2FE, transparent 78%, #93C5FD, #FFFFFF)',
        outerRingColor: 'rgba(186,230,253,0.88)',
        glowColor: 'rgba(125,211,252,0.82)',
        particleColor: '#FFFFFF',
        secondaryColor: '#7DD3FC',
        spinSec: 6.4,
        orbitCount: 6,
      };
    case 'golden_confetti':
      return {
        ringGradient: 'conic-gradient(from 0deg, #F5C451, #FFFFFF, #00D68F, #FBBF24, #FFF0B3, #F5C451)',
        outerRingColor: 'rgba(245,196,81,0.9)',
        glowColor: 'rgba(251,191,36,0.85)',
        particleColor: '#FFF7D6',
        secondaryColor: '#00D68F',
        spinSec: 4.1,
        orbitCount: 8,
      };
    case 'neon_plasma':
      return {
        ringGradient: 'conic-gradient(from 0deg, #F0ABFC, #22D3EE, #818CF8, #E879F9, #F0ABFC)',
        outerRingColor: 'rgba(232,121,249,0.95)',
        glowColor: 'rgba(217,70,239,0.88)',
        particleColor: '#F5D0FE',
        secondaryColor: '#22D3EE',
        spinSec: 2.7,
        orbitCount: 8,
      };
    case 'bioluminescence':
      return {
        ringGradient: 'conic-gradient(from 0deg, #22D3EE, #34D399, transparent 40%, #A5F3FC, transparent 78%, #22D3EE)',
        outerRingColor: 'rgba(34,211,238,0.88)',
        glowColor: 'rgba(6,182,212,0.84)',
        particleColor: '#CFFAFE',
        secondaryColor: '#34D399',
        spinSec: 5.4,
        orbitCount: 7,
      };
    case 'water_vortex':
      return {
        ringGradient: 'conic-gradient(from 0deg, #FFFFFF, #38BDF8, #0EA5E9, transparent 28%, #E0F2FE, #0284C7, #FFFFFF)',
        outerRingColor: 'rgba(125,211,252,0.95)',
        glowColor: 'rgba(14,165,233,0.9)',
        particleColor: '#FFFFFF',
        secondaryColor: '#38BDF8',
        spinSec: 2.4,
        orbitCount: 8,
      };
    case 'meteor_shower':
      return {
        ringGradient: 'conic-gradient(from 0deg, #FFFFFF, #C4B5FD, transparent 32%, #818CF8, transparent 74%, #FFFFFF)',
        outerRingColor: 'rgba(196,181,253,0.9)',
        glowColor: 'rgba(139,92,246,0.85)',
        particleColor: '#FFFFFF',
        secondaryColor: '#A78BFA',
        spinSec: 3.1,
        orbitCount: 6,
      };
    case 'solar_eclipse':
      return {
        ringGradient: 'conic-gradient(from 0deg, #FBBF24, #FFFFFF, #F59E0B, #B45309, #FEF3C7, #FBBF24)',
        outerRingColor: 'rgba(251,191,36,0.96)',
        glowColor: 'rgba(245,158,11,0.92)',
        particleColor: '#FEF9C3',
        secondaryColor: '#F59E0B',
        spinSec: 3.4,
        orbitCount: 8,
      };
    case 'sentinel_aegis':
      return {
        ringGradient: 'conic-gradient(from 0deg, #E0F2FE, #38BDF8, #1D4ED8 30%, #7DD3FC, #0EA5E9 72%, #FFFFFF, #E0F2FE)',
        outerRingColor: 'rgba(56,189,248,0.96)',
        glowColor: 'rgba(14,165,233,0.92)',
        particleColor: '#E0F2FE',
        secondaryColor: '#38BDF8',
        spinSec: 3.6,
        orbitCount: 6,
      };
    case 'sovereign_rift':
      return {
        ringGradient: 'conic-gradient(from 0deg, #FFFFFF, #FDE047, #09090B 24%, #F59E0B, #FEF08A, #09090B 72%, #FBBF24, #FFFFFF)',
        outerRingColor: 'rgba(251,191,36,0.98)',
        glowColor: 'rgba(245,158,11,0.96)',
        particleColor: '#FFFFFF',
        secondaryColor: '#FBBF24',
        spinSec: 3.0,
        orbitCount: 8,
      };
    default:
      return {
        ringGradient: 'none',
        outerRingColor: 'transparent',
        glowColor: 'transparent',
        particleColor: 'transparent',
        secondaryColor: 'transparent',
        spinSec: 6,
        orbitCount: 0,
      };
  }
}

export function AegisShieldSvg({ sizePx, gradId = 'ss-av-aegis' }: { sizePx: number; gradId?: string }) {
  return (
    <svg
      viewBox="0 0 112 128"
      width={sizePx}
      height={Math.round(sizePx * 1.14)}
      className="overflow-visible"
    >
      <defs>
        <linearGradient id={`${gradId}-metal`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#F0F9FF" />
          <stop offset="32%" stopColor="#BAE6FD" />
          <stop offset="70%" stopColor="#38BDF8" />
          <stop offset="100%" stopColor="#E0F2FE" />
        </linearGradient>
        <linearGradient id={`${gradId}-core`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#0284C7" />
          <stop offset="50%" stopColor="#0F172A" />
          <stop offset="100%" stopColor="#1E3A8A" />
        </linearGradient>
        <linearGradient id={`${gradId}-facet`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#38BDF8" stopOpacity="0.65" />
          <stop offset="100%" stopColor="#0C4A6E" stopOpacity="0.2" />
        </linearGradient>
      </defs>
      {/* Winged shoulder fins */}
      <path
        d="M16 32 L3 24 L10 46 L18 52 Z M96 32 L109 24 L102 46 L94 52 Z"
        fill={`url(#${gradId}-metal)`}
        stroke="#FFFFFF"
        strokeWidth="2.4"
        strokeLinejoin="round"
      />
      {/* Outer sculpted shield rim */}
      <path
        d="M56 6 L98 22 L92 70 C88 94 74 111 56 122 C38 111 24 94 20 70 L14 22 Z"
        fill={`url(#${gradId}-core)`}
        stroke={`url(#${gradId}-metal)`}
        strokeWidth="7"
        strokeLinejoin="round"
      />
      {/* Inner crisp white bevel */}
      <path
        d="M56 14 L89 27 L84 68 C80.5 88.5 69.5 103 56 112 C42.5 103 31.5 88.5 28 68 L23 27 Z"
        fill="none"
        stroke="#E0F2FE"
        strokeWidth="1.8"
        strokeOpacity="0.85"
      />
      {/* Asymmetric sapphire facet sheen */}
      <path
        d="M56 14 L89 27 L84 68 C80.5 88.5 69.5 103 56 112 Z"
        fill={`url(#${gradId}-facet)`}
      />
      {/* Central cross-bar chevron */}
      <path
        d="M34 52 L56 68 L78 52 L74 44 L56 57 L38 44 Z"
        fill="#BAE6FD"
        opacity="0.9"
      />
      {/* Glowing diamond guardian core */}
      <polygon
        points="56,28 70,48 56,82 42,48"
        fill="#38BDF8"
        stroke="#FFFFFF"
        strokeWidth="2.5"
        strokeLinejoin="round"
      />
      <polygon
        points="56,36 63,48 56,66 49,48"
        fill="#FFFFFF"
        opacity="0.92"
      />
      {/* Top keystone star */}
      <circle cx="56" cy="8" r="5" fill="#FFFFFF" />
    </svg>
  );
}

export function SovereignCrownSvg({ sizePx, gradId = 'ss-av-crown' }: { sizePx: number; gradId?: string }) {
  return (
    <svg
      viewBox="0 0 120 92"
      width={sizePx}
      height={Math.round(sizePx * 0.77)}
      className="overflow-visible"
    >
      <defs>
        <linearGradient id={`${gradId}-gold`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#FFFBEB" />
          <stop offset="28%" stopColor="#FDE047" />
          <stop offset="62%" stopColor="#D97706" />
          <stop offset="100%" stopColor="#FEF08A" />
        </linearGradient>
        <linearGradient id={`${gradId}-shade`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.48" />
          <stop offset="100%" stopColor="#92400E" stopOpacity="0.32" />
        </linearGradient>
      </defs>
      {/* Back inner arch depth */}
      <path d="M18 70 L28 38 L60 54 L92 38 L102 70 Z" fill="#92400E" opacity="0.65" />
      {/* Main sculpted crown body */}
      <path
        d="M12 72 L4 24 L36 48 L60 8 L84 48 L116 24 L108 72 Z"
        fill={`url(#${gradId}-gold)`}
        stroke="#FFFBEB"
        strokeWidth="3.6"
        strokeLinejoin="round"
      />
      {/* Right-half bevel highlight */}
      <path
        d="M60 8 L84 48 L116 24 L108 72 L60 72 Z"
        fill={`url(#${gradId}-shade)`}
      />
      {/* Base band */}
      <rect
        x="12"
        y="72"
        width="96"
        height="13.5"
        rx="4"
        fill={`url(#${gradId}-gold)`}
        stroke="#FFFBEB"
        strokeWidth="2.8"
      />
      {/* Band filigree studs */}
      {[28, 44, 60, 76, 92].map((cx) => (
        <circle key={cx} cx={cx} cy="78.8" r="2.2" fill="#FFFBEB" opacity="0.9" />
      ))}
      {/* Peak pearls */}
      <circle cx="60" cy="8" r="6.8" fill="#FFFFFF" />
      <circle cx="4" cy="24" r="5.2" fill="#FEF08A" />
      <circle cx="116" cy="24" r="5.2" fill="#FEF08A" />
      {/* Royal gems with specular highlights */}
      <circle cx="60" cy="54" r="8.2" fill="#EF4444" stroke="#FFFBEB" strokeWidth="2" />
      <circle cx="57.4" cy="51.4" r="2.4" fill="#FFFFFF" opacity="0.9" />
      <circle cx="34" cy="59" r="5.2" fill="#38BDF8" stroke="#FFFBEB" strokeWidth="1.6" />
      <circle cx="32.4" cy="57.4" r="1.5" fill="#FFFFFF" opacity="0.88" />
      <circle cx="86" cy="59" r="5.2" fill="#38BDF8" stroke="#FFFBEB" strokeWidth="1.6" />
      <circle cx="84.4" cy="57.4" r="1.5" fill="#FFFFFF" opacity="0.88" />
    </svg>
  );
}

export function ProfileAvatarEffect({
  animationId,
  playKey = 0,
  size,
  className = '',
  children,
}: ProfileAvatarEffectProps) {
  const { lowAnimations } = useUiSettings();
  const def = getProfileAnimationDef(animationId);
  const [hideCrownForIntro, setHideCrownForIntro] = useState(() =>
    typeof window !== 'undefined'
      ? Boolean((window as unknown as { __ssSovereignIntroActive?: boolean }).__ssSovereignIntroActive)
      : false
  );
  const [hideAegisForIntro, setHideAegisForIntro] = useState(() =>
    typeof window !== 'undefined'
      ? Boolean((window as unknown as { __ssAegisIntroActive?: boolean }).__ssAegisIntroActive)
      : false
  );
  const [justLanded, setJustLanded] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    if ((window as unknown as { __ssSovereignIntroActive?: boolean }).__ssSovereignIntroActive) {
      setHideCrownForIntro(true);
    }
    if ((window as unknown as { __ssAegisIntroActive?: boolean }).__ssAegisIntroActive) {
      setHideAegisForIntro(true);
    }
    let landedTimer: number | null = null;
    const onCrown = (evt: Event) => {
      const detail = (evt as CustomEvent<{ active?: boolean; landed?: boolean }>).detail;
      if (landedTimer) {
        window.clearTimeout(landedTimer);
        landedTimer = null;
      }
      if (detail?.active) {
        setHideCrownForIntro(true);
        setJustLanded(false);
      } else {
        setHideCrownForIntro(false);
        if (detail?.landed) {
          setJustLanded(true);
          landedTimer = window.setTimeout(() => setJustLanded(false), 680);
        }
      }
    };
    const onAegis = (evt: Event) => {
      const detail = (evt as CustomEvent<{ active?: boolean; landed?: boolean }>).detail;
      if (landedTimer) {
        window.clearTimeout(landedTimer);
        landedTimer = null;
      }
      if (detail?.active) {
        setHideAegisForIntro(true);
        setJustLanded(false);
      } else {
        setHideAegisForIntro(false);
        if (detail?.landed) {
          setJustLanded(true);
          landedTimer = window.setTimeout(() => setJustLanded(false), 680);
        }
      }
    };
    window.addEventListener('ss-sovereign-intro', onCrown);
    window.addEventListener('ss-aegis-intro', onAegis);
    return () => {
      if (landedTimer) window.clearTimeout(landedTimer);
      window.removeEventListener('ss-sovereign-intro', onCrown);
      window.removeEventListener('ss-aegis-intro', onAegis);
    };
  }, []);

  if (def.id === 'none' || (lowAnimations && playKey === 0)) {
    return (
      <div
        data-ss-profile-avatar="true"
        className={`relative inline-flex shrink-0 items-center justify-center ${className}`}
        style={{ width: size, height: size }}
      >
        {children}
      </div>
    );
  }

  const spec = getOrbitSpec(def.id);
  const ringInset = Math.round(size * 0.08) + 3;
  const outerInset = ringInset + 8;
  const orbitRadius = size / 2 + outerInset - 1;
  const isWater = def.id === 'water_vortex';
  const isLightning = def.id === 'lightning_pulse';
  const isSakura = def.id === 'sakura_drift';
  const isFrost = def.id === 'frost_crystals';
  const isCyber = def.id === 'cyber_matrix';
  const isSolar = def.id === 'solar_eclipse';
  const isAegis = def.id === 'sentinel_aegis';
  const isSovereign = def.id === 'sovereign_rift';
  const isDiamondSatellite = isAegis || isSovereign || isSolar;

  return (
    <div
      data-ss-profile-avatar="true"
      className={`ss-fx-allow ss-fx-avatar-stage relative inline-flex shrink-0 items-center justify-center ${className}`}
      style={{ width: size, height: size }}
    >
      {/* Breathing ambient theme aura behind avatar */}
      <div
        aria-hidden="true"
        className="ss-fx-aura-flare pointer-events-none absolute rounded-full transition-all duration-300"
        style={{
          inset: -outerInset - 8,
          background: `radial-gradient(circle, ${spec.glowColor} 0%, transparent 68%)`,
          filter: 'blur(13px)',
          animation: `ss-fx-avatar-breathe ${Math.max(2.1, spec.spinSec * 0.55)}s ease-in-out infinite`,
        }}
      />

      {/* Entrance / Replay outward shockwave ring */}
      <div
        key={`shock-${def.id}-${playKey}`}
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 rounded-full"
        style={{
          border: `3px solid ${spec.outerRingColor}`,
          boxShadow: `0 0 24px ${spec.glowColor}`,
          animation: 'ss-fx-avatar-shockwave 1.15s cubic-bezier(0.22, 1, 0.36, 1) 1 forwards',
        }}
      />

      {/* Primary rotating conic energy ring right around the avatar */}
      <div
        aria-hidden="true"
        className="ss-fx-orbit-fast pointer-events-none absolute rounded-full"
        style={{
          inset: -ringInset,
          padding: isWater || isSolar || isSovereign || isAegis ? '3.5px' : '2.8px',
          background: spec.ringGradient,
          WebkitMask: 'linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)',
          WebkitMaskComposite: 'xor',
          maskComposite: 'exclude',
          filter: `drop-shadow(0 0 9px ${spec.glowColor})`,
          animation: `ss-fx-orbit-cw ${spec.spinSec}s linear infinite`,
        }}
      />

      {/* Secondary counter-rotating custom ornament per tier */}
      {isWater ? (
        <svg
          aria-hidden="true"
          viewBox="0 0 120 120"
          className="ss-fx-orbit-fast pointer-events-none absolute"
          style={{
            inset: -outerInset - 6,
            width: size + (outerInset + 6) * 2,
            height: size + (outerInset + 6) * 2,
            filter: 'drop-shadow(0 0 9px rgba(56,189,248,0.95))',
            animation: 'ss-fx-orbit-ccw 2.9s linear infinite',
          }}
        >
          <g fill="none" strokeLinecap="round">
            {[0, 90, 180, 270].map((rot, idx) => (
              <path
                key={rot}
                transform={`rotate(${rot} 60 60)`}
                d="M60 11 C88 11, 109 32, 109 59"
                stroke={idx % 2 === 0 ? '#FFFFFF' : '#38BDF8'}
                strokeWidth={idx % 2 === 0 ? '3.4' : '4.8'}
                strokeOpacity="0.94"
              />
            ))}
          </g>
        </svg>
      ) : isAegis ? (
        <svg
          aria-hidden="true"
          viewBox="0 0 120 120"
          className="ss-fx-orbit-fast pointer-events-none absolute"
          style={{
            inset: -outerInset - 6,
            width: size + (outerInset + 6) * 2,
            height: size + (outerInset + 6) * 2,
            filter: 'drop-shadow(0 0 8px rgba(56,189,248,0.95))',
            animation: 'ss-fx-orbit-ccw 6.8s linear infinite',
          }}
        >
          <polygon
            points="60,5 108,32.5 108,87.5 60,115 12,87.5 12,32.5"
            fill="none"
            stroke="#7DD3FC"
            strokeWidth="2.2"
            strokeDasharray="18 8"
            strokeOpacity="0.92"
          />
          <circle
            cx="60"
            cy="60"
            r="52"
            fill="none"
            stroke="#E0F2FE"
            strokeWidth="1.2"
            strokeDasharray="4 10"
            strokeOpacity="0.65"
          />
        </svg>
      ) : (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute rounded-full"
          style={{
            inset: -outerInset,
            border: `1.6px dashed ${spec.outerRingColor}`,
            opacity: 0.78,
            animation: `ss-fx-orbit-ccw ${spec.spinSec * 1.4}s linear infinite`,
          }}
        />
      )}

      {/* Lightning crackling rim arcs */}
      {isLightning && (
        <svg
          aria-hidden="true"
          viewBox="0 0 120 120"
          className="pointer-events-none absolute"
          style={{
            inset: -outerInset - 5,
            width: size + (outerInset + 5) * 2,
            height: size + (outerInset + 5) * 2,
            filter: 'drop-shadow(0 0 6px #FFFFFF) drop-shadow(0 0 13px #22D3EE)',
            animation: 'ss-fx-lightning-flash 1.8s ease-in-out infinite',
          }}
        >
          <polyline points="14,34 6,52 16,60 8,78" fill="none" stroke="#FFFFFF" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
          <polyline points="106,28 114,48 104,58 112,80" fill="none" stroke="#A5F3FC" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
          <polyline points="44,8 56,2 66,10 78,4" fill="none" stroke="#E0F2FE" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      )}

      {/* Orbiting elemental satellites circling around the avatar */}
      <div
        aria-hidden="true"
        className="ss-fx-orbit-fast pointer-events-none absolute inset-0"
        style={{
          animation: `ss-fx-orbit-cw ${spec.spinSec * 1.12}s linear infinite`,
        }}
      >
        {Array.from({ length: spec.orbitCount }, (_, idx) => {
          const angleDeg = (idx / spec.orbitCount) * 360;
          const isAlt = idx % 2 === 1;
          const dotSize = isDiamondSatellite ? (isAlt ? 6 : 8) : isSakura || isFrost ? 9.5 : isAlt ? 5.5 : 7.5;
          return (
            <span
              key={idx}
              className="absolute left-1/2 top-1/2"
              style={{
                width: dotSize,
                height: dotSize,
                marginLeft: -dotSize / 2,
                marginTop: -dotSize / 2,
                transform: `rotate(${angleDeg}deg) translateY(-${orbitRadius}px)${
                  isDiamondSatellite || isFrost ? ' rotate(45deg)' : isSakura ? ' rotate(28deg)' : ''
                }`,
                borderRadius: isSakura ? '90% 0 90% 0' : isDiamondSatellite || isFrost ? '1.5px' : '9999px',
                backgroundColor: isAlt ? spec.secondaryColor : spec.particleColor,
                boxShadow: `0 0 11px ${isAlt ? spec.secondaryColor : spec.particleColor}, 0 0 20px ${spec.glowColor}`,
              }}
            />
          );
        })}
      </div>

      {/* Cyber neon scan sweep across the avatar */}
      {isCyber && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 z-10 overflow-hidden rounded-full"
        >
          <div
            className="h-6 w-full"
            style={{
              background: 'linear-gradient(180deg, transparent 0%, rgba(46,228,166,0.52) 50%, transparent 100%)',
              animation: 'ss-fx-avatar-scan 2.2s ease-in-out infinite',
            }}
          />
        </div>
      )}

      {/* Tilted sculpted Aegis Shield perched on avatar for Moderator tier (Sentinel Aegis) */}
      {isAegis && !hideAegisForIntro && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute z-20"
          style={{
            top: -Math.round(size * 0.24),
            right: -Math.round(size * 0.14),
            filter:
              'drop-shadow(0 0 11px rgba(56,189,248,0.96)) drop-shadow(0 2px 6px rgba(0,0,0,0.6))',
            animation: justLanded
              ? 'ss-fx-aegis-land 0.62s cubic-bezier(0.22, 1, 0.36, 1) 1 forwards'
              : 'ss-fx-aegis-perch 2.8s ease-in-out infinite',
          }}
        >
          <AegisShieldSvg sizePx={Math.round(size * 0.44)} gradId="ss-av-aegis-badge" />
        </div>
      )}

      {/* Slightly tilted royal crown perched on avatar for Sovereign Rift (hidden while the flying crown travels from the crack) */}
      {isSovereign && !hideCrownForIntro && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute z-20"
          style={{
            top: -Math.round(size * 0.35),
            right: -Math.round(size * 0.08),
            filter:
              'drop-shadow(0 0 12px rgba(251,191,36,0.96)) drop-shadow(0 2px 6px rgba(0,0,0,0.65))',
            animation: justLanded
              ? 'ss-fx-crown-land 0.62s cubic-bezier(0.22, 1, 0.36, 1) 1 forwards'
              : 'ss-fx-crown-perch 2.8s ease-in-out infinite',
          }}
        >
          <SovereignCrownSvg sizePx={Math.round(size * 0.57)} gradId="ss-av-crown-badge" />
        </div>
      )}

      {/* Actual Avatar (subtle rebound bounce on open/replay) */}
      <div
        key={`av-${def.id}-${playKey}`}
        className="relative z-[2] inline-flex rounded-full"
        style={{
          animation: 'ss-fx-avatar-rebound 0.72s cubic-bezier(0.22, 1, 0.36, 1) 1',
        }}
      >
        {children}
      </div>
    </div>
  );
}
