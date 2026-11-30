"use client";

import { useState, useEffect } from "react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import {
  X,
  CheckCircle,
  CheckCircle2,
  Wallet,
  ArrowRight,
  ArrowLeft,
  Loader2,
  Copy,
  Check,
  Gift,
  Shield,
  Mail,
  Share2,
  HelpCircle,
  Sparkles,
  ChevronDown,
  Check as CheckIcon,
} from "lucide-react";
import { useCart } from "@/contexts/CartContext";
import { useAuth } from "@/contexts/AuthContext";
import {
  STELLAR_NETWORK,
  STELLAR_TREASURY_ADDRESS,
  StellarPaymentAsset,
  fetchXlmUsdRate,
  isStellarTreasuryConfigured,
  sendStellarPayment,
} from "@/lib/stellar";

interface CheckoutModalProps {
  isOpen: boolean;
  onClose: () => void;
}

type CheckoutStep =
  | "email" // Step 1: Where should we send your order?
  | "gift_personalise" // Step 1.5: Personalise your gifts (if send as gift is toggled)
  | "payment_method" // Step 2: Payment method
  | "pay" // Step 3: Pay with ETH / USDT
  | "pending" // Step 4: Payment Pending
  | "completed"; // Step 5: Order completed

export default function CheckoutModal({ isOpen, onClose }: CheckoutModalProps) {
  const router = useRouter();
  const { items, totalUsd, totalNgn, clearCart, removeItem } = useCart();
  const { stellarAddress, isStellarConnected, connectStellar, disconnectStellar } = useAuth();

  // Multi-step state
  const [step, setStep] = useState<CheckoutStep>("email");

  // Stellar payment state
  const [stellarAsset, setStellarAsset] = useState<StellarPaymentAsset>("USDC");
  const [xlmUsdRate, setXlmUsdRate] = useState<number>(0.25);
  const [showManualPay, setShowManualPay] = useState(false);
  const [manualTxHash, setManualTxHash] = useState("");
  const [copiedTreasury, setCopiedTreasury] = useState(false);

  // Step 1: Customer details
  const [email, setEmail] = useState("");
  const [sendDeals, setSendDeals] = useState(false);
  const [isSendAsGift, setIsSendAsGift] = useState(false);

  // Step 1.5: Gift personalisation
  const [giftRecipientEmail, setGiftRecipientEmail] = useState("");
  const [giftRecipientName, setGiftRecipientName] = useState("");
  const [giftMessage, setGiftMessage] = useState("");
  const [giftSenderName, setGiftSenderName] = useState("");

  // Transaction state
  const [isPaying, setIsPaying] = useState(false);
  const [paymentError, setPaymentError] = useState<string | null>(null);
  const [invoiceId, setInvoiceId] = useState("");
  const [orderRef, setOrderRef] = useState("");
  const [purchaseDate, setPurchaseDate] = useState("");
  const [copiedLink, setCopiedLink] = useState(false);

  // Sync gift state if an item in cart was marked as gift
  useEffect(() => {
    const hasGift = items.some((it) => it.isGift);
    if (hasGift) {
      setIsSendAsGift(true);
      const firstGift = items.find((it) => it.isGift)?.giftDetails;
      if (firstGift) {
        setGiftRecipientEmail(firstGift.recipientEmail || "");
        setGiftRecipientName(firstGift.recipientName || "");
        setGiftMessage(firstGift.message || "");
        setGiftSenderName(firstGift.senderName || "");
      }
    }
  }, [items]);

  // Generate unique invoice ID on mount
  useEffect(() => {
    if (!invoiceId) {
      setInvoiceId(`${Math.random().toString(36).substring(2, 10)}-${Math.random().toString(36).substring(2, 6)}-4192-b901-${Math.random().toString(36).substring(2, 14)}`);
    }
  }, [invoiceId]);

  // Fetch live XLM/USD rate when modal opens
  useEffect(() => {
    if (isOpen) {
      fetchXlmUsdRate().then(setXlmUsdRate).catch(() => {});
    }
  }, [isOpen]);

  // Lock body scroll when modal is open so page stays completely static
  useEffect(() => {
    if (isOpen) {
      const originalOverflow = document.body.style.overflow;
      document.body.style.overflow = "hidden";
      return () => {
        document.body.style.overflow = originalOverflow;
      };
    }
  }, [isOpen]);

  if (!isOpen) return null;

  // First item preview helper
  const primaryItem = items[0] || {
    networkId: "mtn",
    networkName: "MTN Nigeria",
    phoneNumber: "08062268255",
    amountNgn: 200,
    amountUsd: 0.15,
  };

  const handleContinueFromEmail = () => {
    if (!email.trim() || !email.includes("@")) return;
    if (isSendAsGift) {
      setStep("gift_personalise");
    } else {
      setStep("payment_method");
    }
  };

  const handleContinueFromGift = () => {
    setStep("payment_method");
  };

  const handleSelectPaymentMethod = () => {
    setStep("pay");
  };

  const xlmAmount = totalUsd / (xlmUsdRate || 0.25);
  const displayCryptoAmount =
    stellarAsset === "XLM"
      ? `${xlmAmount.toFixed(2)} XLM`
      : `$${totalUsd.toFixed(2)} USDC`;

  const submitTopupOrders = async (txHash: string) => {
    const orderRefs = await Promise.all(
      items.map(async (item, i) => {
        const itemTxHash = items.length > 1 ? `${txHash}-${i}` : txHash;
        const res = await fetch("/api/topup", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            network: item?.networkId || "mtn",
            phoneNumber: item?.phoneNumber?.replace(/\D/g, "") || "2348000000000",
            amountNgn: item.amountNgn,
            amountUsdt: Number(item.amountUsd.toFixed(4)),
            txHash: itemTxHash,
            email: email.trim() || undefined,
            topupType: item.topupType || "airtime",
            dataPlanName: item.dataPlan?.name,
          }),
        });
        if (!res.ok) {
          const errData = (await res.json().catch(() => ({}))) as { error?: string };
          throw new Error(errData.error || "Order verification failed");
        }
        const data = await res.json();
        return data.orderId || itemTxHash.slice(0, 10).toUpperCase();
      })
    );
    return orderRefs.filter(Boolean).join(", ") || txHash.slice(0, 10).toUpperCase();
  };

  const handleConnectFreighter = async () => {
    setPaymentError(null);
    try {
      await connectStellar();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Could not connect Freighter wallet.";
      setPaymentError(msg);
    }
  };

  // Perform Stellar payment via Freighter (or simulated test if treasury isn't configured)
  const handleExecutePayment = async () => {
    setIsPaying(true);
    setPaymentError(null);
    setPurchaseDate(
      new Date().toLocaleDateString("en-US", {
        month: "2-digit",
        day: "2-digit",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        hour12: true,
      })
    );

    try {
      if (isStellarConnected && stellarAddress && isStellarTreasuryConfigured()) {
        const result = await sendStellarPayment({
          sourceAddress: stellarAddress,
          amountUsd: totalUsd,
          asset: stellarAsset,
          memo: `BB-${invoiceId.slice(0, 8)}`,
          xlmUsdRate,
        });

        setStep("pending");
        const refs = await submitTopupOrders(result.hash);
        setOrderRef(refs);
      } else if (showManualPay && manualTxHash.trim()) {
        setStep("pending");
        const refs = await submitTopupOrders(manualTxHash.trim());
        setOrderRef(refs);
      } else {
        // Simulated test fulfillment when treasury isn't set or demo mode
        const simHash = `SIM-${Date.now().toString(16)}`;
        setStep("pending");
        const refs = await submitTopupOrders(simHash).catch(
          () => `BB-${Math.random().toString(36).substring(2, 8).toUpperCase()}`
        );
        await new Promise((resolve) => setTimeout(resolve, 1500));
        setOrderRef(refs);
      }

      setStep("completed");
      clearCart();
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err || "");
      const isUserRejected =
        message.includes("User declined") ||
        message.includes("rejected") ||
        message.includes("cancelled");

      setStep("payment_method");
      if (isUserRejected) {
        setPaymentError("Transaction cancelled in Freighter wallet. You can try again whenever you're ready.");
      } else {
        console.error(err);
        setPaymentError(
          message.length > 140
            ? "Stellar payment could not be completed. Please check your wallet balance and trustline."
            : message
        );
      }
    } finally {
      setIsPaying(false);
    }
  };

  const handleCopyLink = () => {
    navigator.clipboard.writeText(`https://bitbundle.io/order/${invoiceId}`);
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 2000);
  };

  const handleClose = () => {
    if (isPaying || step === "pending") return;
    if (step === "completed") {
      setStep("email");
      router.push("/products");
    }
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 md:p-6 bg-black/60 backdrop-blur-xs select-none"
      onClick={handleClose}
      role="dialog"
      aria-modal="true"
    >
      <div
        className="relative w-full max-w-5xl h-[92vh] md:h-[620px] bg-white rounded-2xl sm:rounded-3xl shadow-2xl border border-slate-200 overflow-hidden flex flex-col text-slate-900"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Navbar in Modal */}
        <div className="flex items-center justify-between px-4 sm:px-6 py-3.5 sm:py-4 border-b border-slate-100 bg-slate-50/40 shrink-0">
          <div className="flex items-center gap-3">
            {step !== "email" && step !== "completed" ? (
              <button
                type="button"
                onClick={() => {
                  if (step === "gift_personalise") setStep("email");
                  else if (step === "payment_method") setStep(isSendAsGift ? "gift_personalise" : "email");
                  else if (step === "pay") setStep("payment_method");
                }}
                className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-600 hover:text-slate-900 cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Back</span>
              </button>
            ) : (
              <div className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
                <span className="w-2 h-2 rounded-full bg-[#00F0A0]" />
                <span>Bitbundle Checkout</span>
              </div>
            )}
          </div>

          <div className="flex items-center gap-3">
            {/* Wallet Address chip if connected */}
            {isStellarConnected && stellarAddress && (
              <div className="px-3 py-1 bg-white border border-slate-200 rounded-full text-xs font-mono font-semibold text-slate-700 shadow-2xs flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-emerald-500" />
                <span>
                  {stellarAddress.slice(0, 6)}••••{stellarAddress.slice(-4)}
                </span>
              </div>
            )}
            <button
              type="button"
              onClick={handleClose}
              className="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-500 hover:text-slate-800 flex items-center justify-center transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Main Content */}
        <div className="p-4 sm:p-6 lg:p-10 flex-1 min-h-0 overflow-y-auto flex flex-col justify-center">
          {step === "completed" ? (
            <div className="py-12 sm:py-16 text-center flex flex-col items-center justify-center space-y-4 animate-in fade-in zoom-in-95 duration-200">
              <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-full bg-emerald-100 text-emerald-600 flex items-center justify-center mb-1 shadow-xs">
                <CheckCircle2 className="w-9 h-9 sm:w-11 sm:h-11 stroke-[2.2]" />
              </div>
              <h2 className="text-2xl sm:text-4xl font-extrabold text-slate-900 tracking-tight">
                Order completed
              </h2>
              <p className="text-sm sm:text-base text-slate-500 font-medium max-w-sm">
                Thank you for your purchase
              </p>
            </div>
          ) : (
            <>
              {step === "payment_method" && (
                <h2 className="text-xl sm:text-2xl lg:text-3xl font-extrabold text-[#0B1527] tracking-tight mb-4 sm:mb-6">
                  Payment
                </h2>
              )}

              {step === "pay" && (
                <div className="flex items-center gap-2.5 mb-4 sm:mb-6">
                  <div className="w-8 h-8 rounded-full bg-[#26A17B] text-white flex items-center justify-center font-bold text-sm">
                    ₮
                  </div>
                  <h2 className="text-xl sm:text-2xl lg:text-3xl font-extrabold text-slate-900 tracking-tight">
                    Pay with USDT on Base
                  </h2>
                </div>
              )}

              <div className="flex flex-col min-h-full">
                {/* ── STEP 1: WHERE SHOULD WE SEND YOUR ORDER? ── */}
                {step === "email" && (
                  <div className="space-y-6 animate-in fade-in duration-150">
                    <h2 className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight">
                      Where should we send your order?
                    </h2>

                    <div>
                      <label className="block text-xs font-bold text-slate-800 mb-2">
                        Email
                      </label>
                      <input
                        type="email"
                        required
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            e.preventDefault();
                            handleContinueFromEmail();
                          }
                        }}
                        placeholder="you@example.com"
                        className="w-full px-4 py-3 bg-white border border-slate-200 rounded-xl text-sm sm:text-base text-slate-900 font-medium placeholder-slate-400 focus:outline-none focus:border-slate-800 transition-colors"
                      />

                      {/* Send deals checkbox */}
                      <label className="mt-3 flex items-center gap-2.5 text-xs text-slate-600 font-medium cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={sendDeals}
                          onChange={(e) => setSendDeals(e.target.checked)}
                          className="w-4 h-4 rounded border-slate-300 text-slate-900 focus:ring-slate-800 cursor-pointer"
                        />
                        <span>Send me deals and updates</span>
                      </label>

                      {/* Micro trust points with red icons */}
                      <div className="mt-4 space-y-2 text-xs font-semibold text-slate-700">
                        <div className="flex items-center gap-2">
                          <Mail className="w-4 h-4 text-[#DE1D35] shrink-0 stroke-[1.75]" />
                          <span>We&apos;ll send your order and receipt here</span>
                        </div>
                        <div className="flex items-center gap-2">
                          <Shield className="w-4 h-4 text-[#DE1D35] stroke-[1.75] shrink-0" />
                          <span>No account needed</span>
                        </div>
                      </div>
                    </div>

                    {/* Send as gift toggle card */}
                    <div className="p-4 bg-white border border-slate-200 rounded-2xl flex items-center justify-between">
                      <div>
                        <div className="flex items-center gap-1.5 font-bold text-sm text-slate-900">
                          <Gift className="w-4 h-4 text-slate-700" />
                          <span>Send as gift</span>
                        </div>
                        <p className="text-xs text-slate-500 mt-0.5">
                          Personalise your gift in the next steps.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setIsSendAsGift(!isSendAsGift)}
                        className={`w-11 h-6 rounded-full transition-colors p-0.5 flex items-center cursor-pointer ${isSendAsGift ? "bg-slate-900 justify-end" : "bg-slate-200 justify-start"
                          }`}
                      >
                        <div className="w-5 h-5 rounded-full bg-white shadow-xs" />
                      </button>
                    </div>

                    {/* Continue button */}
                    <div className="space-y-2.5 flex flex-col">
                      <button
                        type="button"
                        onClick={handleContinueFromEmail}
                        disabled={!email.trim() || !email.includes("@")}
                        className="w-full py-3 px-8 bg-[#DE1D35] hover:bg-[#c21429] text-white font-bold text-sm rounded-none transition-all cursor-pointer shadow-xs disabled:opacity-40 disabled:cursor-not-allowed active:scale-95"
                      >
                        Continue
                      </button>
                      <p className="text-[11px] text-slate-500 leading-relaxed text-center">
                        By clicking &apos;Continue&apos;, you agree to our{" "}
                        <span className="underline cursor-pointer">Terms &amp; Conditions</span> and{" "}
                        <span className="underline cursor-pointer">Privacy Policy</span>.
                      </p>
                    </div>
                  </div>
                )}

                {/* ── STEP 1.5: PERSONALISE YOUR GIFTS ── */}
                {step === "gift_personalise" && (
                  <div className="space-y-6 animate-in fade-in duration-150">
                    <h2 className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight">
                      Personalise your gifts
                    </h2>

                    {/* Gift Item row preview with Clear */}
                    <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-2xl flex items-center justify-between">
                      <div className="flex items-center gap-2.5">
                        {primaryItem.networkId === "vodacom" ? (
                          <div className="w-9 h-7 rounded-md relative overflow-hidden shrink-0 shadow-xs border border-gray-100">
                            <Image
                              src="/assets/telecom-card/vodacom-new.png"
                              alt="Vodacom"
                              fill
                              className="object-cover"
                            />
                          </div>
                        ) : (
                          <div className="w-9 h-7 rounded-md bg-[#FFCC00] flex items-center justify-center p-0.5 border border-black/10 shrink-0">
                            <span className="text-[8px] font-black tracking-tight text-black">MTN</span>
                          </div>
                        )}
                        <div>
                          <div className="font-bold text-xs text-slate-900">{primaryItem.networkName}</div>
                          <div className="text-[11px] text-slate-500">{primaryItem.amountNgn.toFixed(2)} NGN value</div>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setGiftRecipientEmail("");
                          setGiftRecipientName("");
                          setGiftMessage("");
                        }}
                        className="text-xs font-bold text-slate-700 hover:text-slate-900 underline cursor-pointer"
                      >
                        Clear
                      </button>
                    </div>

                    <div className="space-y-4">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div>
                          <label className="block text-xs font-bold text-slate-800 mb-1.5">
                            Recipient Email
                          </label>
                          <input
                            type="email"
                            required
                            value={giftRecipientEmail}
                            onChange={(e) => setGiftRecipientEmail(e.target.value)}
                            placeholder="phweb3connect@gmail.com"
                            className="w-full px-3.5 py-2.5 bg-white border border-slate-200 rounded-xl text-xs font-medium text-slate-900 focus:outline-none focus:border-slate-800"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-bold text-slate-800 mb-1.5">
                            Recipient Name
                          </label>
                          <input
                            type="text"
                            required
                            value={giftRecipientName}
                            onChange={(e) => setGiftRecipientName(e.target.value)}
                            placeholder="inemesit"
                            className="w-full px-3.5 py-2.5 bg-white border border-slate-200 rounded-xl text-xs font-medium text-slate-900 focus:outline-none focus:border-slate-800"
                          />
                        </div>
                      </div>

                      <div>
                        <label className="block text-xs font-bold text-slate-800 mb-1.5">
                          Message (optional)
                        </label>
                        <textarea
                          rows={2}
                          value={giftMessage}
                          onChange={(e) => setGiftMessage(e.target.value)}
                          placeholder="i sent you airtime"
                          className="w-full px-3.5 py-2.5 bg-white border border-slate-200 rounded-xl text-xs font-medium text-slate-900 focus:outline-none focus:border-slate-800"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-bold text-slate-800 mb-1.5">
                          From:
                        </label>
                        <input
                          type="text"
                          value={giftSenderName}
                          onChange={(e) => setGiftSenderName(e.target.value)}
                          placeholder="Emmanuel"
                          className="w-full px-3.5 py-2.5 bg-white border border-slate-200 rounded-xl text-xs font-medium text-slate-900 focus:outline-none focus:border-slate-800"
                        />
                      </div>
                    </div>

                    {/* Continue button */}
                    <button
                      type="button"
                      onClick={handleContinueFromGift}
                      className="w-full py-3 px-8 bg-[#DE1D35] hover:bg-[#c21429] text-white font-bold text-sm rounded-none transition-all cursor-pointer shadow-xs active:scale-95"
                    >
                      Continue
                    </button>
                  </div>
                )}

                {/* ── STEP 2: STELLAR PAYMENT & WALLET CONNECTION ── */}
                {step === "payment_method" && (
                  <div className="animate-in fade-in duration-150 space-y-4">
                    {/* Asset selector: USDC on Stellar vs XLM */}
                    <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-xs">
                      <div className="text-[11px] font-bold text-slate-400 uppercase tracking-wider mb-2.5">
                        Pay with Stellar ({STELLAR_NETWORK === "public" ? "Mainnet" : "Testnet"})
                      </div>
                      <div className="grid grid-cols-2 gap-2.5">
                        {(["USDC", "XLM"] as StellarPaymentAsset[]).map((assetOption) => {
                          const selected = stellarAsset === assetOption;
                          const subLabel =
                            assetOption === "USDC"
                              ? `$${totalUsd.toFixed(2)} USDC`
                              : `${xlmAmount.toFixed(2)} XLM`;
                          return (
                            <button
                              key={assetOption}
                              type="button"
                              onClick={() => setStellarAsset(assetOption)}
                              className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
                                selected
                                  ? "border-slate-900 bg-slate-900 text-white shadow-xs"
                                  : "border-slate-200 bg-slate-50 hover:border-slate-300 text-slate-900"
                              }`}
                            >
                              <div className="flex items-center justify-between">
                                <span className="text-sm font-extrabold">{assetOption}</span>
                                <span
                                  className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                                    selected ? "bg-white/15 text-white" : "bg-slate-200 text-slate-600"
                                  }`}
                                >
                                  Stellar
                                </span>
                              </div>
                              <div
                                className={`text-xs mt-1 font-mono ${
                                  selected ? "text-emerald-300" : "text-slate-600"
                                }`}
                              >
                                {subLabel}
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* Wallet Connection / Pay Action */}
                    {!isStellarConnected ? (
                      <div className="p-6 sm:p-7 bg-white border border-slate-200 rounded-2xl text-center space-y-4 shadow-xs">
                        <div className="w-14 h-14 mx-auto rounded-full bg-slate-50 border border-slate-200 flex items-center justify-center text-slate-700 shadow-xs">
                          <Wallet className="w-7 h-7 stroke-[1.75]" />
                        </div>
                        <div>
                          <h3 className="text-base font-bold text-slate-900">
                            Connect your Stellar wallet
                          </h3>
                          <p className="text-xs text-slate-500 mt-1">
                            Connect Freighter for 1-click settlement (~5s finality, near-zero fees)
                          </p>
                        </div>

                        {paymentError && (
                          <div className="p-3 bg-amber-50 border border-amber-200/80 rounded-xl text-xs font-semibold text-amber-900 leading-relaxed text-center animate-in fade-in">
                            {paymentError}
                          </div>
                        )}

                        <div className="pt-1 flex flex-col items-center gap-2.5">
                          <button
                            type="button"
                            onClick={handleConnectFreighter}
                            className="w-full sm:w-auto min-w-[240px] py-3.5 px-8 bg-[#DE1D35] hover:bg-[#c21429] text-white font-bold text-sm rounded-none transition-all cursor-pointer shadow-xs active:scale-95 flex items-center justify-center gap-2"
                          >
                            <Wallet className="w-4 h-4" />
                            <span>Connect Freighter Wallet</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => setShowManualPay((v) => !v)}
                            className="text-xs font-semibold text-slate-500 hover:text-slate-900 underline underline-offset-2 cursor-pointer"
                          >
                            {showManualPay
                              ? "Hide manual Stellar transfer"
                              : "Or pay manually from Lobstr / mobile wallet"}
                          </button>
                        </div>

                        {showManualPay && (
                          <div className="mt-3 pt-4 border-t border-slate-100 text-left space-y-3">
                            {isStellarTreasuryConfigured() ? (
                              <>
                                <div className="text-xs text-slate-600">
                                  Send exactly <strong className="text-slate-900">{displayCryptoAmount}</strong> on Stellar ({STELLAR_NETWORK}) to:
                                </div>
                                <div className="flex items-center justify-between gap-2 p-2.5 bg-slate-50 border border-slate-200 rounded-xl">
                                  <span className="font-mono text-[11px] text-slate-800 break-all">
                                    {STELLAR_TREASURY_ADDRESS}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      navigator.clipboard.writeText(STELLAR_TREASURY_ADDRESS);
                                      setCopiedTreasury(true);
                                      setTimeout(() => setCopiedTreasury(false), 2000);
                                    }}
                                    className="p-1.5 rounded-lg bg-white border border-slate-200 hover:bg-slate-100 shrink-0 cursor-pointer"
                                  >
                                    {copiedTreasury ? (
                                      <Check className="w-3.5 h-3.5 text-emerald-600" />
                                    ) : (
                                      <Copy className="w-3.5 h-3.5 text-slate-600" />
                                    )}
                                  </button>
                                </div>
                                <div className="text-[11px] text-slate-500">
                                  Memo: <span className="font-mono font-bold text-slate-800">BB-{invoiceId.slice(0, 8)}</span>
                                </div>
                                <div>
                                  <label className="block text-xs font-bold text-slate-800 mb-1">
                                    Paste Stellar Transaction Hash
                                  </label>
                                  <input
                                    type="text"
                                    value={manualTxHash}
                                    onChange={(e) => setManualTxHash(e.target.value)}
                                    placeholder="64-character Stellar tx hash..."
                                    className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-mono text-slate-900 focus:outline-none focus:border-slate-800"
                                  />
                                </div>
                                <button
                                  type="button"
                                  disabled={isPaying || !manualTxHash.trim()}
                                  onClick={handleExecutePayment}
                                  className="w-full py-3 bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs rounded-xl transition-all cursor-pointer disabled:opacity-50"
                                >
                                  {isPaying ? "Verifying on Stellar..." : `Verify & Pay ${displayCryptoAmount}`}
                                </button>
                              </>
                            ) : (
                              <div className="space-y-3">
                                <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-xl p-3">
                                  Stellar treasury address (`NEXT_PUBLIC_STELLAR_TREASURY`) is not set yet. You can run a simulated test checkout below.
                                </p>
                                <button
                                  type="button"
                                  disabled={isPaying}
                                  onClick={handleExecutePayment}
                                  className="w-full py-3 bg-[#DE1D35] hover:bg-[#c21429] text-white font-bold text-xs rounded-none transition-all cursor-pointer disabled:opacity-50"
                                >
                                  {isPaying ? "Processing..." : `Simulate Pay ${displayCryptoAmount}`}
                                </button>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    ) : (
                      <div className="p-5 sm:p-6 bg-white border border-slate-200 rounded-2xl shadow-xs space-y-5">
                        <div className="flex items-center justify-between pb-4 border-b border-slate-100">
                          <div>
                            <div className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                              Connected Stellar Wallet
                            </div>
                            <div className="flex items-center gap-2 mt-1">
                              <span className="text-base">✦</span>
                              <span className="font-mono text-sm font-bold text-slate-900">
                                {stellarAddress
                                  ? `${stellarAddress.slice(0, 6)}••••${stellarAddress.slice(-4)}`
                                  : ""}
                              </span>
                            </div>
                          </div>
                          <div className="flex items-center gap-2">
                            <span className="text-xs font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2.5 py-1 rounded-full">
                              Stellar {STELLAR_NETWORK === "public" ? "Mainnet" : "Testnet"}
                            </span>
                            <button
                              type="button"
                              onClick={disconnectStellar}
                              className="text-xs font-bold text-slate-500 hover:text-rose-600 transition-colors cursor-pointer px-2 py-1"
                            >
                              Disconnect
                            </button>
                          </div>
                        </div>

                        {paymentError && (
                          <div className="p-3 bg-amber-50 border border-amber-200/80 rounded-xl text-xs font-semibold text-amber-900 leading-relaxed text-center animate-in fade-in">
                            {paymentError}
                          </div>
                        )}

                        <div>
                          <button
                            type="button"
                            disabled={isPaying}
                            onClick={handleExecutePayment}
                            className="w-full py-4 bg-[#DE1D35] hover:bg-[#c21429] text-white font-extrabold text-sm sm:text-base rounded-none shadow-md transition-all flex items-center justify-center gap-2 cursor-pointer active:scale-98 disabled:opacity-50"
                          >
                            {isPaying ? (
                              <>
                                <Loader2 className="w-5 h-5 animate-spin" />
                                <span>Confirming in Freighter...</span>
                              </>
                            ) : (
                              <>
                                <span>Pay {displayCryptoAmount}</span>
                                <ArrowRight className="w-4 h-4" />
                              </>
                            )}
                          </button>
                          <p className="text-xs text-center text-slate-500 mt-2.5 font-medium">
                            Click to open Freighter and confirm the Stellar payment
                          </p>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* ── STEP 4: PAYMENT PENDING ── */}
                {step === "pending" && (
                  <div className="py-12 text-center flex flex-col items-center space-y-4 animate-in fade-in duration-200">
                    <div className="w-16 h-16 rounded-full border-4 border-slate-200 border-t-[#00F0A0] animate-spin mb-2" />
                    <h2 className="text-2xl sm:text-3xl font-extrabold text-slate-900">
                      Confirming on Stellar
                    </h2>
                    <p className="text-sm text-slate-600 max-w-md leading-relaxed">
                      We have submitted your payment of <strong className="text-slate-900">{displayCryptoAmount}</strong> on Stellar and are fulfilling your order. We will send you an email once confirmed.
                    </p>
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
