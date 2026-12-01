"use client";

import { useEffect, useState } from "react";
import {
  X,
  Loader2,
  ExternalLink,
  Wallet,
  ArrowLeft,
  Copy,
  Check,
} from "lucide-react";
import QRCode from "qrcode";
import {
  listSupportedStellarWallets,
  connectStellarWalletById,
  type StellarWalletOption,
} from "@/lib/stellarWallets";
import { STELLAR_NETWORK } from "@/lib/stellar";

interface StellarWalletModalProps {
  isOpen: boolean;
  onClose: () => void;
  onConnected: (result: {
    address: string;
    walletId: string;
    walletName: string;
  }) => void;
}

interface DeepLinkViewState {
  walletName: string;
  walletIcon: string;
  deepLinkUrl: string;
  qrDataUrl: string;
}

export default function StellarWalletModal({
  isOpen,
  onClose,
  onConnected,
}: StellarWalletModalProps) {
  const [wallets, setWallets] = useState<StellarWalletOption[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [connectingId, setConnectingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [deepLinkView, setDeepLinkView] = useState<DeepLinkViewState | null>(null);
  const [copiedUri, setCopiedUri] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    let active = true;
    setIsLoading(true);
    setError(null);
    setDeepLinkView(null);
    setConnectingId(null);

    listSupportedStellarWallets()
      .then((list) => {
        if (active) {
          setWallets(list);
          setIsLoading(false);
        }
      })
      .catch(() => {
        if (active) {
          setError("Could not load Stellar wallets. Please refresh and try again.");
          setIsLoading(false);
        }
      });

    return () => {
      active = false;
    };
  }, [isOpen]);

  if (!isOpen) return null;

  const handleSelectWallet = async (wallet: StellarWalletOption) => {
    if (!wallet.isAvailable) {
      window.open(wallet.url, "_blank", "noopener,noreferrer");
      return;
    }

    setError(null);
    setConnectingId(wallet.id);
    try {
      const res = await connectStellarWalletById(
        wallet.id,
        async (deepLinkUrl) => {
          try {
            const qrDataUrl = await QRCode.toDataURL(deepLinkUrl, {
              width: 240,
              margin: 2,
              color: { dark: "#0f172a", light: "#ffffff" },
            });
            setDeepLinkView({
              walletName: wallet.name,
              walletIcon: wallet.icon,
              deepLinkUrl,
              qrDataUrl,
            });
          } catch {
            // fallback if QR generation fails
          }
        }
      );
      setDeepLinkView(null);
      onConnected(res);
    } catch (err: unknown) {
      setDeepLinkView(null);
      const msg =
        err instanceof Error
          ? err.message
          : typeof err === "object" && err && "message" in err
            ? String((err as { message: unknown }).message)
            : `Could not connect ${wallet.name}.`;
      setError(msg);
    } finally {
      setConnectingId(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/65 backdrop-blur-xs"
      onClick={() => {
        setConnectingId(null);
        setDeepLinkView(null);
        onClose();
      }}
      role="dialog"
      aria-modal="true"
      aria-label="Connect Stellar Wallet"
    >
      <div
        className="w-full max-w-md bg-white rounded-2xl shadow-2xl border border-slate-200 overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100">
          <div className="flex items-center gap-2.5">
            {deepLinkView ? (
              <button
                type="button"
                onClick={() => {
                  setDeepLinkView(null);
                  setConnectingId(null);
                }}
                className="w-8 h-8 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 flex items-center justify-center transition-colors cursor-pointer"
                aria-label="Back to wallet list"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
            ) : (
              <div className="w-8 h-8 rounded-lg bg-slate-900 text-white flex items-center justify-center">
                <Wallet className="w-4 h-4" />
              </div>
            )}
            <div>
              <h3 className="text-base font-extrabold text-slate-900 leading-tight">
                {deepLinkView
                  ? `Connect ${deepLinkView.walletName}`
                  : "Connect a Stellar Wallet"}
              </h3>
              <p className="text-[11px] font-medium text-slate-500">
                Network: Stellar {STELLAR_NETWORK === "public" ? "Mainnet" : "Testnet"}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              setConnectingId(null);
              setDeepLinkView(null);
              onClose();
            }}
            className="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-500 hover:text-slate-800 flex items-center justify-center transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Error banner */}
        {error && (
          <div className="mx-5 mt-4 p-3 bg-amber-50 border border-amber-200 rounded-xl text-xs font-semibold text-amber-900">
            {error}
          </div>
        )}

        {/* Wallet-specific Deep-Link QR View (e.g. Trust Wallet) */}
        {deepLinkView ? (
          <div className="p-6 flex flex-col items-center text-center space-y-4">
            <div className="flex items-center gap-2 px-3 py-1.5 rounded-full bg-slate-100 text-xs font-bold text-slate-800">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={deepLinkView.walletIcon}
                alt={deepLinkView.walletName}
                className="w-4 h-4 rounded-sm object-contain"
              />
              <span>Scan with your phone or {deepLinkView.walletName}</span>
            </div>

            <div className="p-3 bg-white border-2 border-slate-200 rounded-2xl shadow-xs">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={deepLinkView.qrDataUrl}
                alt={`${deepLinkView.walletName} QR Code`}
                className="w-56 h-56"
              />
            </div>

            <p className="text-xs text-slate-500 max-w-xs leading-relaxed">
              Scanning this QR code opens <strong className="text-slate-800">{deepLinkView.walletName}</strong> directly on your mobile device.
            </p>

            <div className="w-full flex items-center gap-2">
              <a
                href={deepLinkView.deepLinkUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="flex-1 py-2.5 px-4 bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold rounded-xl transition-colors flex items-center justify-center gap-1.5"
              >
                <span>Open {deepLinkView.walletName}</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard.writeText(deepLinkView.deepLinkUrl);
                  setCopiedUri(true);
                  setTimeout(() => setCopiedUri(false), 2000);
                }}
                className="py-2.5 px-3 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold rounded-xl transition-colors flex items-center gap-1 cursor-pointer"
              >
                {copiedUri ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-600" />
                    <span>Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    <span>Copy</span>
                  </>
                )}
              </button>
            </div>
          </div>
        ) : (
          /* Wallet list */
          <div className="p-4 max-h-[380px] overflow-y-auto space-y-2">
            {isLoading ? (
              <div className="py-10 flex flex-col items-center justify-center gap-2 text-slate-500">
                <Loader2 className="w-6 h-6 animate-spin text-slate-800" />
                <span className="text-xs font-semibold">Detecting Stellar wallets...</span>
              </div>
            ) : (
              wallets.map((wallet) => {
                const isConnecting = connectingId === wallet.id;
                return (
                  <button
                    key={`${wallet.id}-${wallet.name}`}
                    type="button"
                    disabled={!!connectingId}
                    onClick={() => handleSelectWallet(wallet)}
                    className="w-full flex items-center justify-between px-3.5 py-3 rounded-xl border border-slate-200 hover:border-slate-900 hover:bg-slate-50 transition-all text-left cursor-pointer disabled:opacity-60"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={wallet.icon}
                        alt={wallet.name}
                        className="w-8 h-8 rounded-lg object-contain shrink-0 bg-slate-100 p-0.5"
                      />
                      <div className="min-w-0">
                        <div className="text-sm font-bold text-slate-900 truncate">
                          {wallet.name}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {wallet.subtitle ||
                            (wallet.isAvailable
                              ? "Ready to connect"
                              : "Not detected — click to install")}
                        </div>
                      </div>
                    </div>

                    {isConnecting ? (
                      <Loader2 className="w-4 h-4 animate-spin text-slate-700 shrink-0" />
                    ) : wallet.isAvailable ? (
                      <span className="text-[11px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2.5 py-1 rounded-full shrink-0">
                        Connect
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500 bg-slate-100 px-2.5 py-1 rounded-full shrink-0">
                        Install
                        <ExternalLink className="w-3 h-3" />
                      </span>
                    )}
                  </button>
                );
              })
            )}
          </div>
        )}

        {/* Footer */}
        <div className="px-5 py-3 bg-slate-50 border-t border-slate-100 text-center text-[11px] text-slate-500">
          Powered by <span className="font-semibold text-slate-700">Stellar Wallets Kit</span>
        </div>
      </div>
    </div>
  );
}
