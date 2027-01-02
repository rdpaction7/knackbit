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
        outerRingColor: 'rgba(255,143,177,0.65)',
        glowColor: 'rgba(255,112,166,0.65)',
        particleColor: '#FFB7CE',
        secondaryColor: '#FF5C93',
        spinSec: 6.5,
        orbitCount: 6,
      };
    case 'emerald_aurora':
      return {
        ringGradient: 'conic-gradient(from 0deg, #00D68F, #38BDF8, #A7F3D0, transparent, #00D68F)',
        outerRingColor: 'rgba(52,211,153,0.72)',
        glowColor: 'rgba(0,214,143,0.68)',
        particleColor: '#6EE7B7',
        secondaryColor: '#38BDF8',
        spinSec: 5.4,
        orbitCount: 6,
      };
    case 'ember_sparks':
      return {
        ringGradient: 'conic-gradient(from 0deg, #FF3D00, #FDE047, #FF6B35, transparent, #FF3D00)',
        outerRingColor: 'rgba(255,90,54,0.8)',
        glowColor: 'rgba(255,69,0,0.75)',
        particleColor: '#FDE047',
        secondaryColor: '#FF5A36',
        spinSec: 3.8,
        orbitCount: 8,
      };
    case 'cyber_matrix':
      return {
        ringGradient: 'conic-gradient(from 0deg, #00D68F, #A7F3D0, transparent 45%, #2EE4A6, transparent 85%, #00D68F)',
        outerRingColor: 'rgba(46,228,166,0.85)',
        glowColor: 'rgba(0,214,143,0.75)',
        particleColor: '#A7F3D0',
        secondaryColor: '#00D68F',
        spinSec: 3.2,
        orbitCount: 6,
      };
    case 'lightning_pulse':
      return {
        ringGradient: 'conic-gradient(from 0deg, #FFFFFF, #22D3EE, #818CF8, transparent 58%, #E0F2FE, #FFFFFF)',
        outerRingColor: 'rgba(103,232,249,0.9)',
        glowColor: 'rgba(56,189,248,0.85)',
        particleColor: '#FFFFFF',
        secondaryColor: '#818CF8',
        spinSec: 2.3,
        orbitCount: 6,
      };
    case 'frost_crystals':
      return {
        ringGradient: 'conic-gradient(from 0deg, #E0F2FE, #7DD3FC, #FFFFFF, transparent, #93C5FD, #E0F2FE)',
        outerRingColor: 'rgba(186,230,253,0.82)',
        glowColor: 'rgba(125,211,252,0.72)',
        particleColor: '#FFFFFF',
        secondaryColor: '#93C5FD',
        spinSec: 7.2,
        orbitCount: 6,
      };
    case 'golden_confetti':
      return {
        ringGradient: 'conic-gradient(from 0deg, #F5C451, #FFFFFF, #00D68F, #FBBF24, #FFF0B3, #F5C451)',
        outerRingColor: 'rgba(245,196,81,0.86)',
        glowColor: 'rgba(251,191,36,0.78)',
        particleColor: '#FFF0B3',
        secondaryColor: '#00D68F',
        spinSec: 4.4,
        orbitCount: 8,
      };
    case 'neon_plasma':
      return {
        ringGradient: 'conic-gradient(from 0deg, #F0ABFC, #22D3EE, #818CF8, #E879F9, #F0ABFC)',
        outerRingColor: 'rgba(232,121,249,0.9)',
        glowColor: 'rgba(217,70,239,0.8)',
        particleColor: '#F0ABFC',
        secondaryColor: '#22D3EE',
        spinSec: 3.1,
        orbitCount: 8,
      };
    case 'bioluminescence':
      return {
        ringGradient: 'conic-gradient(from 0deg, #22D3EE, #34D399, transparent 42%, #A5F3FC, transparent 82%, #22D3EE)',
        outerRingColor: 'rgba(34,211,238,0.8)',
        glowColor: 'rgba(6,182,212,0.76)',
        particleColor: '#A5F3FC',
        secondaryColor: '#6EE7B7',
        spinSec: 6.2,
        orbitCount: 7,
      };
    case 'water_vortex':
      return {
        ringGradient: 'conic-gradient(from 0deg, #FFFFFF, #38BDF8, #0EA5E9, transparent 32%, #E0F2FE, #0284C7, #FFFFFF)',
        outerRingColor: 'rgba(125,211,252,0.92)',
        glowColor: 'rgba(14,165,233,0.86)',
        particleColor: '#FFFFFF',
        secondaryColor: '#38BDF8',
        spinSec: 2.6,
        orbitCount: 8,
      };
    case 'meteor_shower':
      return {
        ringGradient: 'conic-gradient(from 0deg, #FFFFFF, #C4B5FD, transparent 35%, #818CF8, transparent 78%, #FFFFFF)',
        outerRingColor: 'rgba(196,181,253,0.85)',
        glowColor: 'rgba(139,92,246,0.78)',
        particleColor: '#FFFFFF',
        secondaryColor: '#C4B5FD',
        spinSec: 3.4,
        orbitCount: 6,
      };
    case 'solar_eclipse':
      return {
        ringGradient: 'conic-gradient(from 0deg, #FBBF24, #FFFFFF, #F59E0B, #B45309, #FEF3C7, #FBBF24)',
        outerRingColor: 'rgba(251,191,36,0.95)',
        glowColor: 'rgba(245,158,11,0.88)',
        particleColor: '#FEF3C7',
        secondaryColor: '#F59E0B',
        spinSec: 3.6,
        orbitCount: 8,
      };
    case 'sovereign_rift':
      return {
        ringGradient: 'conic-gradient(from 0deg, #FFFFFF, #FDE047, #09090B 26%, #F59E0B, #FEF08A, #09090B 72%, #FBBF24, #FFFFFF)',
        outerRingColor: 'rgba(251,191,36,0.98)',
        glowColor: 'rgba(245,158,11,0.95)',
        particleColor: '#FFFFFF',
        secondaryColor: '#FBBF24',
        spinSec: 3.2,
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
  const [justLanded, setJustLanded] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    if ((window as unknown as { __ssSovereignIntroActive?: boolean }).__ssSovereignIntroActive) {
      setHideCrownForIntro(true);
    }
    let landedTimer: number | null = null;
    const handler = (evt: Event) => {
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
    window.addEventListener('ss-sovereign-intro', handler);
    return () => {
      if (landedTimer) window.clearTimeout(landedTimer);
      window.removeEventListener('ss-sovereign-intro', handler);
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
  const isSovereign = def.id === 'sovereign_rift';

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
          inset: -outerInset - 6,
          background: `radial-gradient(circle, ${spec.glowColor} 0%, transparent 68%)`,
          filter: 'blur(12px)',
          animation: `ss-fx-avatar-breathe ${Math.max(2.2, spec.spinSec * 0.55)}s ease-in-out infinite`,
        }}
      />

      {/* Entrance / Replay outward shockwave ring */}
      <div
        key={`shock-${def.id}-${playKey}`}
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 rounded-full"
        style={{
          border: `3px solid ${spec.outerRingColor}`,
          boxShadow: `0 0 22px ${spec.glowColor}`,
          animation: 'ss-fx-avatar-shockwave 1.15s cubic-bezier(0.22, 1, 0.36, 1) 1 forwards',
        }}
      />

      {/* Primary rotating conic energy ring right around the avatar */}
      <div
        aria-hidden="true"
        className="ss-fx-orbit-fast pointer-events-none absolute rounded-full"
        style={{
          inset: -ringInset,
          padding: isWater || def.id === 'solar_eclipse' ? '3.5px' : '2.8px',
          background: spec.ringGradient,
          WebkitMask: 'linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)',
          WebkitMaskComposite: 'xor',
          maskComposite: 'exclude',
          filter: `drop-shadow(0 0 8px ${spec.glowColor})`,
          animation: `ss-fx-orbit-cw ${spec.spinSec}s linear infinite`,
        }}
      />

      {/* Secondary counter-rotating dashed arc / swirling water spiral around avatar */}
      {isWater ? (
        <svg
          aria-hidden="true"
          viewBox="0 0 120 120"
          className="ss-fx-orbit-fast pointer-events-none absolute"
          style={{
            inset: -outerInset - 6,
            width: size + (outerInset + 6) * 2,
            height: size + (outerInset + 6) * 2,
            filter: 'drop-shadow(0 0 8px rgba(56,189,248,0.95))',
            animation: 'ss-fx-orbit-ccw 3.1s linear infinite',
          }}
        >
          <g fill="none" strokeLinecap="round">
            {[0, 90, 180, 270].map((rot, idx) => (
              <path
                key={rot}
                transform={`rotate(${rot} 60 60)`}
                d="M60 12 C86 12, 108 32, 108 58"
                stroke={idx % 2 === 0 ? '#FFFFFF' : '#38BDF8'}
                strokeWidth={idx % 2 === 0 ? '3.2' : '4.5'}
                strokeOpacity="0.92"
              />
            ))}
          </g>
        </svg>
      ) : (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute rounded-full"
          style={{
            inset: -outerInset,
            border: `1.5px dashed ${spec.outerRingColor}`,
            opacity: 0.72,
            animation: `ss-fx-orbit-ccw ${spec.spinSec * 1.45}s linear infinite`,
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
            inset: -outerInset - 4,
            width: size + (outerInset + 4) * 2,
            height: size + (outerInset + 4) * 2,
            filter: 'drop-shadow(0 0 6px #FFFFFF) drop-shadow(0 0 12px #22D3EE)',
            animation: 'ss-fx-lightning-flash 1.9s ease-in-out infinite',
          }}
        >
          <polyline points="14,34 6,52 16,60 8,78" fill="none" stroke="#FFFFFF" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
          <polyline points="106,28 114,48 104,58 112,80" fill="none" stroke="#A5F3FC" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
          <polyline points="44,8 56,2 66,10 78,4" fill="none" stroke="#E0F2FE" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      )}

      {/* Orbiting elemental satellites circling around the avatar */}
      <div
        aria-hidden="true"
        className="ss-fx-orbit-fast pointer-events-none absolute inset-0"
        style={{
          animation: `ss-fx-orbit-cw ${spec.spinSec * 1.15}s linear infinite`,
        }}
      >
        {Array.from({ length: spec.orbitCount }, (_, idx) => {
          const angleDeg = (idx / spec.orbitCount) * 360;
          const isAlt = idx % 2 === 1;
          const dotSize = isAlt ? 5 : 7;
          return (
            <span
              key={idx}
              className="absolute left-1/2 top-1/2"
              style={{
                width: isSakura || isFrost ? 9 : dotSize,
                height: isSakura || isFrost ? 9 : dotSize,
                marginLeft: -(isSakura || isFrost ? 4.5 : dotSize / 2),
                marginTop: -(isSakura || isFrost ? 4.5 : dotSize / 2),
                transform: `rotate(${angleDeg}deg) translateY(-${orbitRadius}px)`,
                borderRadius: isSakura ? '90% 0 90% 0' : isFrost ? '2px' : '9999px',
                backgroundColor: isAlt ? spec.secondaryColor : spec.particleColor,
                boxShadow: `0 0 10px ${isAlt ? spec.secondaryColor : spec.particleColor}, 0 0 18px ${spec.glowColor}`,
                rotate: isFrost ? '45deg' : isSakura ? '28deg' : undefined,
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
              background: 'linear-gradient(180deg, transparent 0%, rgba(46,228,166,0.48) 50%, transparent 100%)',
              animation: 'ss-fx-avatar-scan 2.4s ease-in-out infinite',
            }}
          />
        </div>
      )}

      {/* Slightly tilted royal crown perched on top of the avatar for Sovereign Rift (hidden while the flying crown travels from the crack) */}
      {isSovereign && !hideCrownForIntro && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute z-20"
          style={{
            top: -Math.round(size * 0.34),
            right: -Math.round(size * 0.08),
            filter:
              'drop-shadow(0 0 10px rgba(251,191,36,0.95)) drop-shadow(0 2px 6px rgba(0,0,0,0.6))',
            animation: justLanded
              ? 'ss-fx-crown-land 0.62s cubic-bezier(0.22, 1, 0.36, 1) 1 forwards'
              : 'ss-fx-crown-perch 2.8s ease-in-out infinite',
          }}
        >
          <svg
            viewBox="0 0 120 92"
            width={Math.round(size * 0.56)}
            height={Math.round(size * 0.43)}
          >
            <defs>
              <linearGradient id="ss-av-crown-gold" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0%" stopColor="#FFF7D6" />
                <stop offset="38%" stopColor="#FBBF24" />
                <stop offset="75%" stopColor="#D97706" />
                <stop offset="100%" stopColor="#FEF08A" />
              </linearGradient>
            </defs>
            <path
              d="M12 72 L4 24 L36 48 L60 8 L84 48 L116 24 L108 72 Z"
              fill="url(#ss-av-crown-gold)"
              stroke="#FFFBEB"
              strokeWidth="4"
              strokeLinejoin="round"
            />
            <rect
              x="12"
              y="72"
              width="96"
              height="13"
              rx="4"
              fill="url(#ss-av-crown-gold)"
              stroke="#FFFBEB"
              strokeWidth="3"
            />
            <circle cx="60" cy="8" r="6.5" fill="#FFFFFF" />
            <circle cx="4" cy="24" r="5" fill="#FEF08A" />
            <circle cx="116" cy="24" r="5" fill="#FEF08A" />
            <circle cx="60" cy="56" r="8" fill="#EF4444" stroke="#FFFBEB" strokeWidth="2" />
            <circle cx="34" cy="60" r="5" fill="#38BDF8" stroke="#FFFBEB" strokeWidth="1.5" />
            <circle cx="86" cy="60" r="5" fill="#38BDF8" stroke="#FFFBEB" strokeWidth="1.5" />
          </svg>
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
