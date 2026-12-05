import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { SabiIronManAssemble } from '../components/common/SabiIronManAssemble';
import { useAuth } from '../context/AuthContext';

/**
 * SCREEN 1 (`/`): FULL-SCREEN SABI ASSEMBLY SPLASH
 * Assembles the SABI emblem and routes authenticated candidates straight into
 * `/home` (or `/onboarding/1`), and new visitors into `/welcome`.
 */
export function Screen1AssembleSplash() {
  const navigate = useNavigate();
  const { status, onboardingCompleted } = useAuth();
  const [readyToProceed, setReadyToProceed] = useState(false);

  const routeNow = () => {
    if (status === 'authenticated') {
      navigate(onboardingCompleted ? '/home' : '/onboarding/1', { replace: true });
    } else if (status === 'unauthenticated') {
      navigate('/welcome', { replace: true });
    }
  };

  useEffect(() => {
    if (!readyToProceed || status === 'loading') return;
    routeNow();
  }, [readyToProceed, status, onboardingCompleted]);

  const handleTriggerProceed = () => {
    if (status !== 'loading') {
      routeNow();
      return;
    }
    setReadyToProceed(true);
  };

  return (
    <main
      onClick={handleTriggerProceed}
      className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-[#1B0340] text-white px-4 overflow-hidden select-none cursor-pointer"
      title="Tap anywhere to continue"
    >
      <div className="absolute w-[600px] h-[600px] rounded-full bg-[#6C19E5]/25 blur-3xl pointer-events-none" />
      <div className="absolute w-[300px] h-[300px] rounded-full bg-[#FFE824]/15 blur-2xl pointer-events-none" />

      <div className="relative z-10 w-full flex flex-col items-center justify-center animate-fade-in">
        <SabiIronManAssemble onComplete={handleTriggerProceed} autoCompleteDelay={4000} />
      </div>

      <button
        type="button"
        onClick={e => {
          e.stopPropagation();
          handleTriggerProceed();
        }}
        className="absolute bottom-6 text-[12px] font-bold tracking-wide text-[#D6C7EE] hover:text-[#FFE824] transition-colors py-1.5 px-4 rounded-full cursor-pointer"
      >
        {readyToProceed && status === 'loading' ? 'Loading your account...' : 'Tap to continue →'}
      </button>
    </main>
  );
}
