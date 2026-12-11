import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Building2,
  Check,
  ChevronLeft,
  Crown,
  Receipt,
  RefreshCw,
  ShieldCheck,
  X,
  Zap,
} from 'lucide-react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Capacitor } from '@capacitor/core';
import { SabiAppChrome } from '../components/common/SabiAppChrome';
import { SabiBrandEmblem } from '../components/common/SabiBrandEmblem';
import { getWonderlandDashboardState } from '../utils/wonderlandStudentState';
import { getEconomySnapshot } from '../utils/userProgressStore';
import {
  fetchBillingCatalog,
  fetchBillingSummary,
  fetchBillingTransactions,
  resolvePlanDisplayName,
  startBillingCheckout,
  verifyBillingReference,
  type BillingAccountSummary,
  type BillingPlanItem,
  type BillingReadiness,
  type BillingTransactionItem,
} from '../utils/billingClient';
import { sound } from '../utils/soundEffects';
import { readScopedItem } from '../utils/accountStorage';

interface PlanCardItem {
  id: string;
  name: string;
  priceNgn: string;
  cadence: string;
  tagline: string;
  badge?: string;
  highlighted?: boolean;
  features: string[];
}

interface CreditPackItem {
  id: string;
  credits: number;
  price: string;
  label: string;
}

const DEFAULT_SABI_PLANS: PlanCardItem[] = [
  {
    id: 'free',
    name: 'Free Scholar',
    priceNgn: '₦0',
    cadence: 'Forever free',
    tagline: 'Zero ads · Daily Practice Hub fundamentals & limited XP assistance bonus.',
    features: [
      'Zero ads across Practice & CBT views',
      'Practice Hub (Smart Practice feed)',
      'Real subject mastery estimate rings',
      'Daily streak & League promotion ladders',
    ],
  },
  {
    id: 'basic_pass',
    name: 'Basic Pass',
    priceNgn: '₦4,500',
    cadence: 'Per 3 months',
    tagline: 'Focused 3-month sprint with full CBT mocks & weak-topic coaching.',
    features: [
      'Full 180-Q UTME & 40-Q Quick CBT Simulator',
      'SABI AI Practice Studio & Study Blueprint',
      'Step-by-step & Pidgin AI explanations',
      'Saved Questions & Mistake Vault',
    ],
  },
  {
    id: 'standard_pass',
    name: 'Standard Pass',
    priceNgn: '₦9,500',
    cadence: 'Per 6 months',
    tagline: 'Most popular 6-month coverage for thorough JAMB preparation.',
    badge: 'MOST POPULAR',
    highlighted: true,
    features: [
      'Everything in Basic Pass for 6 months',
      'Unlimited CBT Simulator & topic drills',
      'Priority SABI AI Coach walkthroughs',
      'Offline-ready study vault & analytics',
    ],
  },
  {
    id: 'premium_jambite',
    name: 'Premium / Jambite Pass',
    priceNgn: '₦19,500',
    cadence: 'Full access until JAMB ends',
    tagline: 'Complete unrestricted access until your entire JAMB sitting ends.',
    features: [
      'Full access until JAMB ends',
      'All CBT mocks, twins & past questions',
      'Expanded SABI AI Coach credit allowance',
      'Priority support & full exam-day toolkit',
    ],
  },
];

const DEFAULT_AI_CREDIT_PACKS: CreditPackItem[] = [
  { id: 'pack_2500', credits: 250, price: '₦2,500', label: 'Quick Top-Up' },
  { id: 'pack_4500', credits: 500, price: '₦4,500', label: 'Power Scholar' },
];

function formatNaira(amount: number): string {
  const safe = Number.isFinite(amount) ? Math.max(0, Math.round(amount)) : 0;
  return `₦${safe.toLocaleString('en-NG')}`;
}

function formatShortDate(iso: string | null | undefined): string {
  if (!iso) return '';
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return '';
  return new Date(ts).toLocaleDateString('en-NG', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

function txStatusMeta(status: string): { label: string; className: string } {
  switch (status) {
    case 'successful':
      return { label: 'Verified', className: 'bg-[#DEF7EC] text-[#047857]' };
    case 'pending':
      return { label: 'Pending', className: 'bg-[#FEF3C7] text-[#B45309]' };
    case 'refunded':
    case 'reversed':
      return { label: 'Refunded', className: 'bg-[#E5E7EB] text-[#374151]' };
    default:
      return { label: 'Failed', className: 'bg-[#FEE2E2] text-[#B91C1C]' };
  }
}

/**
 * SCREEN 12 (`/subscriptions`): SUBSCRIPTIONS, ENTITLEMENTS & AI CREDITS
 * Hydrates real server-verified plans, entitlements, AI credit wallet,
 * Paystack/Flutterwave checkout initialization, and callback verification.
 */
export function Screen12SubscriptionsWonderland() {
  const navigate = useNavigate();
  const location = useLocation();
  const data = useMemo(() => getWonderlandDashboardState(), []);

  const [activePlanId, setActivePlanId] = useState<string>(
    () => readScopedItem('sabi_plan_id') || 'free',
  );
  const [billingSummary, setBillingSummary] = useState<BillingAccountSummary | null>(null);
  const [serverPlans, setServerPlans] = useState<BillingPlanItem[]>([]);
  const [readiness, setReadiness] = useState<BillingReadiness | null>(null);
  const [transactions, setTransactions] = useState<BillingTransactionItem[]>([]);
  const [economy, setEconomy] = useState(() => getEconomySnapshot());
  const [selectedCheckout, setSelectedCheckout] = useState<{
    planKey: string;
    title: string;
    price: string;
    detail: string;
  } | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [statusTone, setStatusTone] = useState<'info' | 'success' | 'error'>('info');
  const [checkoutBusy, setCheckoutBusy] = useState(false);
  const [syncingBilling, setSyncingBilling] = useState(false);
  const [verifyingRef, setVerifyingRef] = useState<string | null>(null);
  const callbackHandledRef = useRef<string | null>(null);

  const refreshBillingState = useCallback(async () => {
    setSyncingBilling(true);
    try {
      const [summary, catalog, txList] = await Promise.all([
        fetchBillingSummary(),
        fetchBillingCatalog(),
        fetchBillingTransactions(8),
      ]);
      if (summary) {
        setBillingSummary(summary);
        setActivePlanId(summary.activePlanKey || 'free');
      }
      if (catalog.plans.length > 0) {
        setServerPlans(catalog.plans);
      }
      if (catalog.readiness) {
        setReadiness(catalog.readiness);
      }
      setTransactions(txList);
      setEconomy(getEconomySnapshot());
    } finally {
      setSyncingBilling(false);
    }
  }, []);

  useEffect(() => {
    void refreshBillingState();
  }, [refreshBillingState]);

  const handleVerifyReference = useCallback(
    async (reference: string, providerTransactionId?: string | null) => {
      if (!reference || verifyingRef) return;
      setVerifyingRef(reference);
      setStatusTone('info');
      setStatusMessage('Verifying your payment with the gateway...');
      try {
        const result = await verifyBillingReference(reference, providerTransactionId);
        if (result.ok && result.verified) {
          try {
            sound.playSuccess();
          } catch {
            // ignore
          }
          if (result.summary) {
            setBillingSummary(result.summary);
            setActivePlanId(result.summary.activePlanKey || 'free');
          }
          setEconomy(getEconomySnapshot());
          const txList = await fetchBillingTransactions(8);
          setTransactions(txList);
          setStatusTone('success');
          setStatusMessage(
            result.kind === 'credit_pack' && result.creditsGranted
              ? `Payment verified! +${result.creditsGranted} AI Coach credits have been added to your wallet.`
              : `Payment verified! Your ${resolvePlanDisplayName(result.planKey, result.summary?.activePlanName)} access is now active.`,
          );
          return;
        }
        setStatusTone(result.ok ? 'info' : 'error');
        setStatusMessage(
          result.message ||
            result.error ||
            'Payment is still awaiting confirmation from the payment gateway.',
        );
      } finally {
        setVerifyingRef(null);
      }
    },
    [verifyingRef],
  );

  // Detect Paystack (?reference=... / ?trxref=...) or Flutterwave (?tx_ref=...&transaction_id=...) redirect return
  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const reference = (
      params.get('reference') ||
      params.get('trxref') ||
      params.get('tx_ref') ||
      ''
    ).trim();
    const providerTxId = (params.get('transaction_id') || '').trim() || null;

    if (!/^SABI-[A-F0-9]{32}$/.test(reference)) return;
    if (callbackHandledRef.current === reference) return;
    callbackHandledRef.current = reference;

    void handleVerifyReference(reference, providerTxId).finally(() => {
      navigate('/subscriptions', { replace: true });
    });
  }, [handleVerifyReference, location.search, navigate]);

  const plans = useMemo<PlanCardItem[]>(() => {
    if (serverPlans.length === 0) return DEFAULT_SABI_PLANS;
    const byKey = new Map(serverPlans.map((item) => [item.plan_key, item]));
    return DEFAULT_SABI_PLANS.map((card) => {
      const remote = byKey.get(card.id);
      if (!remote) return card;
      return {
        ...card,
        name: remote.display_name || card.name,
        priceNgn: formatNaira(Number(remote.price_amount)),
        tagline: remote.description || card.tagline,
      };
    });
  }, [serverPlans]);

  const creditPacks = useMemo<CreditPackItem[]>(() => {
    if (serverPlans.length === 0) return DEFAULT_AI_CREDIT_PACKS;
    const byKey = new Map(serverPlans.map((item) => [item.plan_key, item]));
    return DEFAULT_AI_CREDIT_PACKS.map((pack) => {
      const remote = byKey.get(pack.id);
      if (!remote) return pack;
      return {
        ...pack,
        credits: Number(remote.ai_credit_allowance || pack.credits),
        price: formatNaira(Number(remote.price_amount)),
      };
    });
  }, [serverPlans]);

  const activePlanObj = plans.find((p) => p.id === activePlanId) || plans[0];

  const handleConfirmCheckout = async () => {
    if (!selectedCheckout || checkoutBusy) return;
    setCheckoutBusy(true);
    try {
      const result = await startBillingCheckout(selectedCheckout.planKey);
      if (result.ok && result.checkoutUrl) {
        try {
          sound.playSuccess();
        } catch {
          // ignore
        }
        window.location.assign(result.checkoutUrl);
        return;
      }

      setStatusTone('error');
      if (result.code === 'PAYMENTS_NOT_CONFIGURED') {
        setStatusMessage(
          `Online checkout for ${selectedCheckout.title} is almost ready — payment gateway activation is being finalized. Your current access and earned XP Assistance Diamonds remain active.`,
        );
      } else {
        setStatusMessage(
          result.error ||
            `Could not start checkout for ${selectedCheckout.title}. Please try again shortly.`,
        );
      }
      setSelectedCheckout(null);
    } catch {
      setStatusTone('error');
      setStatusMessage(
        `Could not connect to the payment gateway for ${selectedCheckout.title}. Please try again shortly.`,
      );
      setSelectedCheckout(null);
    } finally {
      setCheckoutBusy(false);
    }
  };

  return (
    <SabiAppChrome
      activeTab="subscriptions"
      backdropVariant="home"
      streakDays={data.streakDays}
      xpBalance={data.xpBalance}
    >
      <main className="w-full max-w-[1200px] mx-auto px-3.5 sm:px-5 lg:px-8 pt-3 sm:pt-5 lg:pt-6 pb-8">
        {/* 1. HEADER */}
        <header className="flex items-center justify-between gap-3 mb-4 sm:mb-5">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => navigate('/home')}
              aria-label="Back to Home"
              className="w-[44px] h-[44px] rounded-[14px] bg-white text-[#260559] flex items-center justify-center transition-transform active:translate-y-[1.5px] cursor-pointer shrink-0"
              style={{ boxShadow: '0 3px 0 #E2C700' }}
            >
              <ChevronLeft size={22} strokeWidth={2.8} />
            </button>

            <div className="min-w-0">
              <h1
                className="text-[25px] sm:text-[32px] font-bold text-[#260559] leading-tight truncate"
                style={{ fontFamily: "'Fredoka', 'Plus Jakarta Sans', sans-serif" }}
              >
                Subscriptions & Credits
              </h1>
              <p className="text-[13px] sm:text-[14.5px] font-semibold text-[#3C2263]">
                Plans, CBT access, and AI credit packs.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => void refreshBillingState()}
            disabled={syncingBilling}
            aria-label="Refresh billing status"
            className="px-3.5 py-2.5 rounded-[14px] bg-white text-[#260559] font-extrabold text-[12.5px] flex items-center gap-1.5 transition-transform active:translate-y-[1px] cursor-pointer shrink-0 disabled:opacity-60"
            style={{ boxShadow: '0 3px 0 #E2C700' }}
          >
            <RefreshCw size={15} className={syncingBilling ? 'animate-spin' : ''} />
            <span className="hidden sm:inline">{syncingBilling ? 'Syncing...' : 'Refresh'}</span>
          </button>
        </header>

        {/* Status Toast */}
        {statusMessage && (
          <div
            className={`mb-4 rounded-[18px] px-4 py-3 text-[13.5px] font-bold flex items-center justify-between gap-3 ${
              statusTone === 'success'
                ? 'bg-[#065F46] text-[#ECFDF5]'
                : statusTone === 'error'
                ? 'bg-[#7F1D1D] text-[#FEF2F2]'
                : 'bg-[#2A085E] text-[#FFE824]'
            }`}
          >
            <span>{statusMessage}</span>
            <button
              type="button"
              onClick={() => setStatusMessage(null)}
              aria-label="Dismiss message"
              className="text-white/80 hover:text-white cursor-pointer shrink-0"
            >
              <X size={17} />
            </button>
          </div>
        )}

        {/* 2. CURRENT PLAN & AI CREDITS SUMMARY BANNER */}
        <section
          className="rounded-[24px] bg-[#3B0D91] p-5 sm:p-6 text-white mb-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
          style={{ boxShadow: '0 5px 0 #23055B' }}
        >
          <div className="flex items-center gap-4 min-w-0">
            <div className="w-[54px] h-[54px] rounded-[16px] bg-[#FFE824] text-[#260559] flex items-center justify-center shrink-0">
              <Crown size={27} strokeWidth={2.4} />
            </div>
            <div className="min-w-0">
              <div className="text-[11.5px] font-extrabold uppercase tracking-[0.07em] text-[#FFE824]">
                CURRENT ACCESS
              </div>
              <h2
                className="text-[22px] sm:text-[26px] font-bold text-white leading-tight"
                style={{ fontFamily: "'Fredoka', 'Plus Jakarta Sans', sans-serif" }}
              >
                {billingSummary?.activePlanName || activePlanObj.name}
              </h2>
              <p className="text-[13px] sm:text-[14px] font-medium text-[#DCD0F5] mt-0.5">
                {billingSummary?.activePeriodEnd
                  ? `Active through ${formatShortDate(billingSummary.activePeriodEnd)}`
                  : activePlanObj.tagline}
              </p>
            </div>
          </div>

          <div className="rounded-[18px] bg-white/12 px-4 py-3 flex items-center gap-3 shrink-0">
            <SabiBrandEmblem size={24} className="shrink-0" />
            <div>
              <div className="text-[11px] font-extrabold uppercase tracking-wider text-[#DCD0F5]">
                Diamonds / AI Credits
              </div>
              <div className="text-[20px] font-extrabold text-[#FFE824] tabular-nums leading-tight">
                {economy.aiCreditsAvailable} credits
              </div>
              <div className="text-[11px] font-semibold text-[#E5DAFB] tabular-nums">
                {economy.subscriptionDiamonds} plan · {economy.assistanceDiamonds} XP assist
              </div>
            </div>
          </div>
        </section>

        {/* 3. PLANS GRID (1-Col Mobile, 2-Col Tablet, 4-Col Desktop) */}
        <section className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 lg:gap-5 mb-6 items-stretch">
          {plans.map((plan) => {
            const isCurrent = plan.id === activePlanId;
            const isFreeOnPaidAccount = plan.id === 'free' && activePlanId !== 'free';
            const disabled = isCurrent || isFreeOnPaidAccount;
            return (
              <div
                key={plan.id}
                className={`relative rounded-[24px] bg-white p-5 sm:p-6 flex flex-col justify-between ${
                  plan.highlighted
                    ? 'border-[2.5px] border-[#6C19E5]'
                    : 'border-[2.5px] border-transparent'
                }`}
                style={{ boxShadow: '0 4px 0 #E2C700' }}
              >
                {plan.badge && (
                  <span className="absolute -top-3 right-5 px-3 py-1 rounded-full bg-[#FF7A00] text-white text-[10.5px] font-extrabold uppercase tracking-[0.05em]">
                    {plan.badge}
                  </span>
                )}

                <div>
                  <div className="text-[18px] sm:text-[20px] font-extrabold text-[#260559]">
                    {plan.name}
                  </div>
                  <div className="mt-2 flex items-baseline gap-2">
                    <span
                      className="text-[32px] sm:text-[36px] font-bold text-[#6C19E5] leading-none tabular-nums"
                      style={{ fontFamily: "'Fredoka', 'Plus Jakarta Sans', sans-serif" }}
                    >
                      {plan.priceNgn}
                    </span>
                    <span className="text-[12.5px] font-bold text-[#5A467A]">{plan.cadence}</span>
                  </div>
                  <p className="mt-2 text-[13.5px] font-semibold text-[#4F3B73] leading-snug">
                    {plan.tagline}
                  </p>

                  <ul className="mt-4 space-y-2.5">
                    {plan.features.map((feat) => (
                      <li
                        key={feat}
                        className="flex items-start gap-2.5 text-[13.5px] font-semibold text-[#260559] leading-snug"
                      >
                        <span className="w-5 h-5 rounded-full bg-[#DEF7EC] text-[#059669] flex items-center justify-center shrink-0 mt-0.5">
                          <Check size={13} strokeWidth={3} />
                        </span>
                        <span>{feat}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="mt-6">
                  <button
                    type="button"
                    disabled={disabled}
                    onClick={() =>
                      setSelectedCheckout({
                        planKey: plan.id,
                        title: plan.name,
                        price: `${plan.priceNgn} · ${plan.cadence}`,
                        detail: plan.tagline,
                      })
                    }
                    className={`w-full py-3.5 px-4 rounded-[18px] font-bold text-[15.5px] uppercase tracking-wide transition-transform active:translate-y-[1.5px] ${
                      disabled
                        ? 'bg-[#EFE6FF] text-[#6C19E5] cursor-default'
                        : plan.highlighted
                        ? 'bg-[#6C19E5] hover:brightness-105 text-white cursor-pointer'
                        : 'bg-[#2A085E] hover:brightness-110 text-[#FFE824] cursor-pointer'
                    }`}
                    style={{
                      fontFamily: "'Fredoka', 'Plus Jakarta Sans', sans-serif",
                      boxShadow: disabled
                        ? 'none'
                        : plan.highlighted
                        ? '0 4px 0 #46099E'
                        : '0 4px 0 #170338',
                    }}
                  >
                    {isCurrent
                      ? 'Current Plan'
                      : isFreeOnPaidAccount
                      ? 'Included in Active Plan'
                      : `Choose ${plan.name}`}
                  </button>
                </div>
              </div>
            );
          })}
        </section>

        {/* 4. AI CREDITS TOP-UPS + SCHOOL LICENCES */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 lg:gap-6 items-stretch">
          <section
            className="lg:col-span-7 bg-white rounded-[24px] p-5 sm:p-6"
            style={{ boxShadow: '0 4px 0 #E2C700' }}
          >
            <div className="flex items-center gap-2.5 mb-3.5">
              <div className="w-9 h-9 rounded-[12px] bg-[#FFE824] text-[#260559] flex items-center justify-center">
                <Zap size={19} className="fill-[#6C19E5] text-[#6C19E5]" />
              </div>
              <div>
                <h2 className="text-[17.5px] font-extrabold text-[#260559] leading-tight">
                  AI Credit Packs
                </h2>
                <p className="text-[12.5px] font-semibold text-[#5A467A]">
                  Optional top-ups for extra study sessions.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {creditPacks.map((pack) => (
                <button
                  key={pack.id}
                  type="button"
                  onClick={() =>
                    setSelectedCheckout({
                      planKey: pack.id,
                      title: `+${pack.credits} SABI AI Credits`,
                      price: pack.price,
                      detail: `${pack.label} bundle added to your SABI AI Coach credit wallet.`,
                    })
                  }
                  className="rounded-[18px] bg-[#FAF8FF] hover:bg-[#F3ECFF] border border-[#E5DAF9] p-4 text-left transition-transform active:translate-y-[1px] cursor-pointer"
                >
                  <div className="text-[11.5px] font-extrabold uppercase tracking-wider text-[#6C19E5]">
                    {pack.label}
                  </div>
                  <div
                    className="mt-1 text-[22px] font-bold text-[#260559] tabular-nums"
                    style={{ fontFamily: "'Fredoka', 'Plus Jakarta Sans', sans-serif" }}
                  >
                    +{pack.credits} Credits
                  </div>
                  <div className="mt-1.5 text-[14.5px] font-extrabold text-[#059669] tabular-nums">
                    {pack.price}
                  </div>
                </button>
              ))}
            </div>
          </section>

          {/* SCHOOL / TUTORIAL CENTRE LICENCE */}
          <section
            className="lg:col-span-5 bg-white rounded-[24px] p-5 sm:p-6 flex flex-col justify-between"
            style={{ boxShadow: '0 4px 0 #E2C700' }}
          >
            <div>
              <div className="flex items-center gap-2.5 mb-3">
                <div className="w-9 h-9 rounded-[12px] bg-[#DEF7EC] text-[#047857] flex items-center justify-center">
                  <Building2 size={19} strokeWidth={2.4} />
                </div>
                <h2 className="text-[17.5px] font-extrabold text-[#260559]">
                  Schools & Tutorial Centres
                </h2>
              </div>
              <p className="text-[13.5px] font-semibold text-[#4F3B73] leading-relaxed">
                Bulk licences for SS3 & JAMB tutorial classes with cohort analytics and mock packs.
              </p>
            </div>

            <div className="mt-4 pt-3 border-t border-[#F2ECFC] flex items-center justify-between text-[12.5px] font-bold text-[#5A467A]">
              <span className="flex items-center gap-1.5">
                <ShieldCheck size={16} className="text-[#059669]" />
                <span>Server-verified entitlements</span>
              </span>
              <span className="text-[#6C19E5] font-extrabold">Contact: schools@sabi.ng</span>
            </div>
          </section>
        </div>

        {/* 5. RECENT PAYMENT RECEIPTS (shown once user has any billing history) */}
        {transactions.length > 0 && (
          <section
            className="mt-6 bg-white rounded-[24px] p-5 sm:p-6"
            style={{ boxShadow: '0 4px 0 #E2C700' }}
          >
            <div className="flex items-center justify-between gap-2 mb-4">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-[12px] bg-[#F3ECFF] text-[#6C19E5] flex items-center justify-center">
                  <Receipt size={18} strokeWidth={2.4} />
                </div>
                <div>
                  <h2 className="text-[17px] font-extrabold text-[#260559] leading-tight">
                    Recent Payment History
                  </h2>
                  <p className="text-[12px] font-semibold text-[#5A467A]">
                    Verified receipts synced to your SABI account.
                  </p>
                </div>
              </div>
            </div>

            <div className="divide-y divide-[#F2ECFC]">
              {transactions.map((tx) => {
                const statusBadge = txStatusMeta(tx.status);
                const label = resolvePlanDisplayName(tx.plan_key, tx.plan_name);
                return (
                  <div
                    key={tx.reference}
                    className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <div className="text-[14px] font-extrabold text-[#260559] truncate">
                        {label}
                      </div>
                      <div className="text-[12px] font-semibold text-[#5A467A] tabular-nums">
                        {tx.reference.slice(0, 16)}… · {formatShortDate(tx.verified_at || tx.created_at)}
                      </div>
                    </div>

                    <div className="flex items-center gap-2.5 shrink-0">
                      <span className="text-[14.5px] font-extrabold text-[#260559] tabular-nums">
                        {formatNaira(tx.amount)}
                      </span>
                      <span
                        className={`px-2.5 py-1 rounded-[10px] text-[11.5px] font-extrabold ${statusBadge.className}`}
                      >
                        {statusBadge.label}
                      </span>
                      {tx.status === 'pending' && (
                        <button
                          type="button"
                          disabled={verifyingRef === tx.reference}
                          onClick={() => void handleVerifyReference(tx.reference)}
                          className="px-2.5 py-1 rounded-[10px] bg-[#6C19E5] text-white text-[11.5px] font-extrabold cursor-pointer disabled:opacity-60"
                        >
                          {verifyingRef === tx.reference ? 'Checking...' : 'Verify'}
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        )}
      </main>

      {/* CHECKOUT CONFIRMATION MODAL */}
      {selectedCheckout && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Confirm plan checkout"
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#170338]/65 backdrop-blur-xs px-4"
          onClick={() => setSelectedCheckout(null)}
        >
          <div
            className="w-full max-w-[410px] rounded-[26px] bg-white p-5 sm:p-6 text-[#260559]"
            style={{ boxShadow: '0 6px 0 #E2C700' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3 mb-3">
              <div>
                <div className="text-[11px] font-extrabold uppercase tracking-wider text-[#6C19E5]">
                  PLAN &amp; CREDITS CHECKOUT
                </div>
                <h3
                  className="text-[22px] font-bold text-[#260559] leading-tight mt-0.5"
                  style={{ fontFamily: "'Fredoka', 'Plus Jakarta Sans', sans-serif" }}
                >
                  {selectedCheckout.title}
                </h3>
                <div className="text-[15px] font-extrabold text-[#059669] mt-0.5">
                  {selectedCheckout.price}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedCheckout(null)}
                aria-label="Close modal"
                className="w-9 h-9 rounded-full bg-[#F3EEFD] text-[#260559] flex items-center justify-center cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            <p className="text-[14px] font-semibold text-[#4F3B73] leading-relaxed mb-3">
              {selectedCheckout.detail} Payments are verified through{' '}
              {readiness?.provider === 'flutterwave' ? 'Flutterwave' : 'Paystack'} server webhooks
              before entitlements are applied to your account.
            </p>
            {readiness && !readiness.checkoutConfigured && (
              <p className="text-[12.5px] font-bold text-[#B45309] bg-[#FEF3C7] rounded-[13px] px-3.5 py-2.5 leading-snug mb-3">
                Payment gateway activation is currently finalizing on the server. You can continue
                practicing with your current access while checkout completes setup.
              </p>
            )}
            {typeof Capacitor !== 'undefined' &&
              typeof Capacitor.isNativePlatform === 'function' &&
              Capacitor.isNativePlatform() && (
                <p className="text-[12.5px] font-bold text-[#6C19E5] bg-[#F5F0FF] rounded-[13px] px-3.5 py-2.5 leading-snug mb-4">
                  Android Play Store compliance: your entitlements stay synced to your signed-in
                  SABI account across web and Android once verified on the server.
                </p>
              )}

            <div className="flex gap-2.5">
              <button
                type="button"
                disabled={checkoutBusy}
                onClick={() => void handleConfirmCheckout()}
                className="flex-1 py-3.5 rounded-[16px] bg-[#6C19E5] hover:brightness-105 disabled:opacity-60 text-white font-bold text-[15px] uppercase tracking-wide cursor-pointer"
                style={{
                  fontFamily: "'Fredoka', 'Plus Jakarta Sans', sans-serif",
                  boxShadow: '0 4px 0 #46099E',
                }}
              >
                {checkoutBusy ? 'Connecting...' : 'Proceed to Checkout'}
              </button>
              <button
                type="button"
                onClick={() => setSelectedCheckout(null)}
                className="px-4 py-3.5 rounded-[16px] bg-[#F3EEFD] text-[#260559] font-extrabold text-[14px] cursor-pointer"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}
    </SabiAppChrome>
  );
}
