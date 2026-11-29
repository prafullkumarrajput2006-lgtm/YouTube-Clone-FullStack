"use client";

import React, { useEffect, useState, useCallback, useRef } from "react";
import {
  Sun,
  Moon,
  Clock,
  ShieldCheck,
  KeyRound,
  Trash2,
  MonitorSmartphone,
  Crown,
  Receipt,
  Check,
  Download,
  Play,
  Pause,
  Volume2,
  VolumeX,
  Maximize2,
  PictureInPicture2,
  RotateCcw,
  RotateCw,
} from "lucide-react";

interface UserProfile {
  id: string;
  name: string;
  email: string;
  phone?: string;
  channelName: string;
  preferredTheme?: "auto" | "light" | "dark";
  subscriptionPlan?: "free" | "bronze" | "silver" | "gold";
  subscriptionExpiresAt?: string | null;
}

interface CommentItem {
  _id?: string;
  userId?: string;
  author: string;
  message: string;
  createdAt?: string;
}

interface VideoItem {
  _id: string;
  title: string;
  description: string;
  videoUrl: string;
  thumbnailUrl: string;
  category: string;
  channelName: string;
  owner?: string | null;
  views: number;
  likes: number;
  likedBy?: string[];
  comments: CommentItem[];
  createdAt?: string;
}

interface TrustedDevice {
  deviceId: string;
  label: string;
  userAgent?: string;
  ip?: string;
  city?: string;
  lastUsedAt?: string;
}

interface LoginHistoryEntry {
  timestamp: string;
  ip?: string;
  city?: string;
  device?: string;
  deviceId?: string;
  channel?: string;
  status: string;
  reason?: string;
}

interface SubscriptionPlanMeta {
  id: "free" | "bronze" | "silver" | "gold";
  name: string;
  priceInr: number;
  durationDays: number;
  maxDownloadsPerDay: number;
  maxWatchMinutes: number;
  badge: string;
  features: string[];
}

interface InvoiceItem {
  _id: string;
  plan: string;
  priceInr: number;
  status: string;
  invoiceNumber: string;
  razorpayOrderId?: string;
  razorpayPaymentId?: string;
  startedAt?: string;
  expiresAt?: string;
  createdAt?: string;
}

interface DownloadQuotaInfo {
  plan: string;
  dailyLimit: number | string;
  usedToday: number;
  remaining: number | string;
}

interface DownloadAuditEntry {
  _id: string;
  videoTitle: string;
  planAtDownload: string;
  status: "allowed" | "quota_exceeded";
  ip?: string;
  device?: string;
  createdAt?: string;
}

declare global {
  interface Window {
    Razorpay?: new (options: Record<string, unknown>) => {
      open: () => void;
    };
  }
}

const CATEGORIES = ["All", "Tech", "Education", "Gaming", "Music", "Vlogs", "General"];
const PLAYBACK_RATES = [0.75, 1, 1.25, 1.5, 2];
const COMMENT_LANGUAGES = ["Auto", "English", "Hindi", "Hinglish"] as const;
const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:5000";

const FALLBACK_PLANS: SubscriptionPlanMeta[] = [
  {
    id: "free",
    name: "Free",
    priceInr: 0,
    durationDays: 0,
    maxDownloadsPerDay: 1,
    maxWatchMinutes: 60,
    badge: "Starter",
    features: ["Standard streaming access", "1 video download per day", "60 mins daily watch quota"],
  },
  {
    id: "bronze",
    name: "Bronze",
    priceInr: 99,
    durationDays: 30,
    maxDownloadsPerDay: 5,
    maxWatchMinutes: 240,
    badge: "Creator+",
    features: ["Up to 5 video downloads per day", "240 mins daily watch quota", "Ad-free viewing & email receipt"],
  },
  {
    id: "silver",
    name: "Silver",
    priceInr: 199,
    durationDays: 30,
    maxDownloadsPerDay: 20,
    maxWatchMinutes: 720,
    badge: "Pro",
    features: ["Up to 20 video downloads per day", "720 mins daily watch quota", "HD playback priority & invoices"],
  },
  {
    id: "gold",
    name: "Gold",
    priceInr: 499,
    durationDays: 30,
    maxDownloadsPerDay: 999,
    maxWatchMinutes: 99999,
    badge: "Unlimited",
    features: ["Unlimited video downloads", "Unlimited watch time", "Priority support & full billing history"],
  },
];

function getIstHour(): number {
  try {
    const parts = new Intl.DateTimeFormat("en-GB", {
      timeZone: "Asia/Kolkata",
      hour: "2-digit",
      hour12: false,
    }).formatToParts(new Date());
    const hr = parts.find((p) => p.type === "hour")?.value;
    return hr ? parseInt(hr, 10) : 20;
  } catch {
    return new Date().getHours();
  }
}

function computeResolvedTheme(pref: "auto" | "light" | "dark"): "light" | "dark" {
  if (pref === "light" || pref === "dark") return pref;
  const hour = getIstHour();
  return hour >= 5 && hour < 12 ? "light" : "dark";
}

function getOrCreateDeviceId(): string {
  try {
    let id = localStorage.getItem("vh_device_id");
    if (!id) {
      id = `dev_${Math.random().toString(36).slice(2, 12)}_${Date.now().toString(36)}`;
      localStorage.setItem("vh_device_id", id);
    }
    return id;
  } catch {
    return "dev_fallback_browser";
  }
}

function getEmbedUrl(url: string): { type: "iframe" | "video"; src: string } {
  const trimmed = url.trim();
  const ytMatch = trimmed.match(
    /(?:youtube\.com\/(?:watch\?v=|embed\/|shorts\/)|youtu\.be\/)([A-Za-z0-9_-]{6,})/
  );
  if (ytMatch && ytMatch[1]) {
    return { type: "iframe", src: `https://www.youtube.com/embed/${ytMatch[1]}?autoplay=1` };
  }
  return { type: "video", src: trimmed };
}

function formatTimeAgo(dateStr?: string): string {
  if (!dateStr) return "Recently";
  const diff = Date.now() - new Date(dateStr).getTime();
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return "Just now";
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  return `${days}d ago`;
}

function formatDuration(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return "00:00";
  const total = Math.floor(sec);
  const mins = Math.floor(total / 60);
  const rem = total % 60;
  return `${String(mins).padStart(2, "0")}:${String(rem).padStart(2, "0")}`;
}

async function ensureRazorpayScript(): Promise<boolean> {
  if (typeof window === "undefined") return false;
  if (window.Razorpay) return true;
  return new Promise((resolve) => {
    const existing = document.querySelector('script[src="https://checkout.razorpay.com/v1/checkout.js"]');
    if (existing) {
      existing.addEventListener("load", () => resolve(true));
      existing.addEventListener("error", () => resolve(false));
      return;
    }
    const script = document.createElement("script");
    script.src = "https://checkout.razorpay.com/v1/checkout.js";
    script.async = true;
    script.onload = () => resolve(true);
    script.onerror = () => resolve(false);
    document.body.appendChild(script);
  });
}

export default function VideoHubPage() {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [token, setToken] = useState<string>("");

  const [themePref, setThemePref] = useState<"auto" | "light" | "dark">("auto");
  const [resolvedTheme, setResolvedTheme] = useState<"light" | "dark">("dark");

  const [isAuthOpen, setIsAuthOpen] = useState<boolean>(false);
  const [authMode, setAuthMode] = useState<"login" | "register">("login");
  const [authSubmitting, setAuthSubmitting] = useState<boolean>(false);
  const [authError, setAuthError] = useState<string>("");
  const [authForm, setAuthForm] = useState({
    name: "",
    channelName: "",
    phone: "",
    email: "",
    password: "",
    otpChannel: "email" as "email" | "sms",
    trustDevice: true,
  });

  const [otpChallenge, setOtpChallenge] = useState<{
    challengeId: string;
    channel: "email" | "sms";
    maskedDestination: string;
    devOtp?: string;
  } | null>(null);
  const [otpCode, setOtpCode] = useState<string>("");
  const [otpInfoMsg, setOtpInfoMsg] = useState<string>("");

  const [isSecurityOpen, setIsSecurityOpen] = useState<boolean>(false);
  const [securityLoading, setSecurityLoading] = useState<boolean>(false);
  const [trustedDevices, setTrustedDevices] = useState<TrustedDevice[]>([]);
  const [loginHistory, setLoginHistory] = useState<LoginHistoryEntry[]>([]);
  const [downloadAuditLogs, setDownloadAuditLogs] = useState<DownloadAuditEntry[]>([]);
  const [phoneInput, setPhoneInput] = useState<string>("");
  const [securityMsg, setSecurityMsg] = useState<string>("");

  const [isPlansOpen, setIsPlansOpen] = useState<boolean>(false);
  const [plansTab, setPlansTab] = useState<"plans" | "invoices">("plans");
  const [plans, setPlans] = useState<SubscriptionPlanMeta[]>(FALLBACK_PLANS);
  const [invoices, setInvoices] = useState<InvoiceItem[]>([]);
  const [purchasingPlan, setPurchasingPlan] = useState<string | null>(null);
  const [billingMsg, setBillingMsg] = useState<string>("");

  const [downloadQuota, setDownloadQuota] = useState<DownloadQuotaInfo | null>(null);
  const [downloadingVideo, setDownloadingVideo] = useState<boolean>(false);
  const [downloadBanner, setDownloadBanner] = useState<{
    type: "success" | "error";
    text: string;
    showUpgrade?: boolean;
  } | null>(null);

  const [videos, setVideos] = useState<VideoItem[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string>("");
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [selectedCategory, setSelectedCategory] = useState<string>("All");
  const [activeNav, setActiveNav] = useState<"home" | "trending" | "mine" | "liked">("home");

  const [isFormOpen, setIsFormOpen] = useState<boolean>(false);
  const [editingVideoId, setEditingVideoId] = useState<string | null>(null);
  const [savingVideo, setSavingVideo] = useState<boolean>(false);
  const [formData, setFormData] = useState({
    title: "",
    channelName: "",
    category: "Tech",
    videoUrl: "",
    thumbnailUrl: "",
    description: "",
  });

  const [activeVideo, setActiveVideo] = useState<VideoItem | null>(null);
  const [commentText, setCommentText] = useState<string>("");
  const [commentLang, setCommentLang] = useState<"Auto" | "English" | "Hindi" | "Hinglish">("Auto");
  const [commentError, setCommentError] = useState<string>("");
  const [postingComment, setPostingComment] = useState<boolean>(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const playerContainerRef = useRef<HTMLDivElement | null>(null);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [currentTime, setCurrentTime] = useState<number>(0);
  const [duration, setDuration] = useState<number>(0);
  const [volume, setVolume] = useState<number>(1);
  const [isMuted, setIsMuted] = useState<boolean>(false);
  const [playbackRate, setPlaybackRate] = useState<number>(1);

  const applyTheme = useCallback((pref: "auto" | "light" | "dark") => {
    const active = computeResolvedTheme(pref);
    setThemePref(pref);
    setResolvedTheme(active);
    try {
      localStorage.setItem("vh_theme_pref", pref);
    } catch {}
    const root = document.documentElement;
    if (active === "light") {
      root.classList.remove("dark");
      root.classList.add("light");
      root.setAttribute("data-theme", "light");
    } else {
      root.classList.remove("light");
      root.classList.add("dark");
      root.setAttribute("data-theme", "dark");
    }
  }, []);

  const refreshQuota = useCallback(async (authToken: string) => {
    if (!authToken) {
      setDownloadQuota(null);
      return;
    }
    try {
      const res = await fetch(`${API_BASE}/api/downloads/quota`, {
        headers: { Authorization: `Bearer ${authToken}` },
      });
      if (res.ok) {
        const data = await res.json();
        setDownloadQuota(data);
      }
    } catch {}
  }, []);

  useEffect(() => {
    const savedPref =
      (localStorage.getItem("vh_theme_pref") as "auto" | "light" | "dark" | null) || "auto";
    applyTheme(savedPref);

    const savedToken = localStorage.getItem("vh_token");
    const savedUser = localStorage.getItem("vh_user");
    if (savedToken && savedUser) {
      setToken(savedToken);
      try {
        const parsed: UserProfile = JSON.parse(savedUser);
        setUser(parsed);
        setPhoneInput(parsed.phone || "");
        if (parsed.preferredTheme && !localStorage.getItem("vh_theme_pref")) {
          applyTheme(parsed.preferredTheme);
        }
      } catch {
        localStorage.removeItem("vh_token");
        localStorage.removeItem("vh_user");
      }
    }

    fetch(`${API_BASE}/api/subscriptions/plans`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (Array.isArray(d?.plans) && d.plans.length) setPlans(d.plans);
      })
      .catch(() => {});
  }, [applyTheme]);

  useEffect(() => {
    if (!token) return;
    refreshQuota(token);
    fetch(`${API_BASE}/api/subscriptions/current`, {
      headers: { Authorization: `Bearer ${token}` },
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.plan) {
          setUser((prev) => {
            if (!prev) return prev;
            const nextUser = {
              ...prev,
              subscriptionPlan: d.plan,
              subscriptionExpiresAt: d.subscriptionExpiresAt || null,
            };
            localStorage.setItem("vh_user", JSON.stringify(nextUser));
            return nextUser;
          });
        }
      })
      .catch(() => {});
  }, [token, refreshQuota]);

  useEffect(() => {
    const interval = setInterval(() => {
      if (themePref === "auto") {
        applyTheme("auto");
      }
    }, 60000);
    return () => clearInterval(interval);
  }, [themePref, applyTheme]);

  useEffect(() => {
    setCurrentTime(0);
    setDuration(0);
    setIsPlaying(false);
    setCommentError("");
  }, [activeVideo?._id]);

  const togglePlayPause = useCallback(() => {
    const el = videoRef.current;
    if (!el) return;
    if (el.paused) {
      el.play().catch(() => {});
    } else {
      el.pause();
    }
  }, []);

  const seekBySeconds = useCallback((delta: number) => {
    const el = videoRef.current;
    if (!el || !Number.isFinite(el.duration)) return;
    el.currentTime = Math.max(0, Math.min(el.duration, el.currentTime + delta));
  }, []);

  const toggleMute = useCallback(() => {
    const el = videoRef.current;
    if (!el) return;
    el.muted = !el.muted;
    setIsMuted(el.muted);
  }, []);

  const handleVolumeChange = (val: number) => {
    const el = videoRef.current;
    setVolume(val);
    if (el) {
      el.volume = val;
      el.muted = val === 0;
      setIsMuted(val === 0);
    }
  };

  const handlePlaybackRateChange = (rate: number) => {
    const el = videoRef.current;
    setPlaybackRate(rate);
    if (el) el.playbackRate = rate;
  };

  const handleFullscreen = useCallback(() => {
    const box = playerContainerRef.current;
    if (!box) return;
    if (!document.fullscreenElement) {
      box.requestFullscreen?.().catch(() => {});
    } else {
      document.exitFullscreen?.().catch(() => {});
    }
  }, []);

  const handlePiP = async () => {
    const el = videoRef.current;
    if (!el) return;
    try {
      if (document.pictureInPictureElement) {
        await document.exitPictureInPicture();
      } else if (document.pictureInPictureEnabled && el.requestPictureInPicture) {
        await el.requestPictureInPicture();
      }
    } catch {}
  };

  useEffect(() => {
    if (!activeVideo || getEmbedUrl(activeVideo.videoUrl).type !== "video") return;
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      if (e.code === "Space" || e.key === "k" || e.key === "K") {
        e.preventDefault();
        togglePlayPause();
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        seekBySeconds(10);
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        seekBySeconds(-10);
      } else if (e.key === "m" || e.key === "M") {
        e.preventDefault();
        toggleMute();
      } else if (e.key === "f" || e.key === "F") {
        e.preventDefault();
        handleFullscreen();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [activeVideo, togglePlayPause, seekBySeconds, toggleMute, handleFullscreen]);

  const handleSelectTheme = async (nextPref: "auto" | "light" | "dark") => {
    applyTheme(nextPref);
    if (token) {
      try {
        const res = await fetch(`${API_BASE}/api/auth/preferences`, {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ preferredTheme: nextPref }),
        });
        if (res.ok) {
          const data = await res.json();
          if (data.user) {
            setUser(data.user);
            localStorage.setItem("vh_user", JSON.stringify(data.user));
          }
        }
      } catch {}
    }
  };

  const loadVideos = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const params = new URLSearchParams();
      if (selectedCategory !== "All") params.set("category", selectedCategory);
      if (searchQuery.trim() !== "") params.set("search", searchQuery.trim());
      if (activeNav === "trending") params.set("sort", "views");
      if (activeNav === "mine" && user) params.set("owner", user.id);

      const queryString = params.toString();
      const res = await fetch(`${API_BASE}/api/videos${queryString ? `?${queryString}` : ""}`);
      if (!res.ok) throw new Error("Failed to fetch videos from server");
      let data: VideoItem[] = await res.json();

      if (activeNav === "liked" && user) {
        data = data.filter((v) => v.likedBy?.includes(user.id));
      }

      setVideos(data);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Could not load videos");
    } finally {
      setLoading(false);
    }
  }, [selectedCategory, searchQuery, activeNav, user]);

  useEffect(() => {
    const timer = setTimeout(() => {
      loadVideos();
    }, 200);
    return () => clearTimeout(timer);
  }, [loadVideos]);

  const completeLoginSession = (authToken: string, profile: UserProfile) => {
    setToken(authToken);
    setUser(profile);
    setPhoneInput(profile.phone || "");
    localStorage.setItem("vh_token", authToken);
    localStorage.setItem("vh_user", JSON.stringify(profile));
    if (profile.preferredTheme) {
      applyTheme(profile.preferredTheme);
    }
    setOtpChallenge(null);
    setOtpCode("");
    setOtpInfoMsg("");
    setAuthForm({
      name: "",
      channelName: "",
      phone: "",
      email: "",
      password: "",
      otpChannel: "email",
      trustDevice: true,
    });
    setIsAuthOpen(false);
  };

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthSubmitting(true);
    setAuthError("");
    setOtpInfoMsg("");

    try {
      const endpoint = authMode === "login" ? "/api/auth/login" : "/api/auth/register";
      const payload = {
        ...authForm,
        deviceId: getOrCreateDeviceId(),
      };

      const res = await fetch(`${API_BASE}${endpoint}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const data = await res.json();
      if (!res.ok && res.status !== 202) {
        throw new Error(data.message || "Authentication failed");
      }

      if (res.status === 202 && data.otpRequired) {
        setOtpChallenge({
          challengeId: data.challengeId,
          channel: data.channel || "email",
          maskedDestination: data.maskedDestination || "",
          devOtp: data.devOtp,
        });
        setOtpInfoMsg(data.message || "Enter the 6-digit OTP to complete login.");
        return;
      }

      completeLoginSession(data.token, data.user);
    } catch (err: unknown) {
      setAuthError(err instanceof Error ? err.message : "Authentication failed");
    } finally {
      setAuthSubmitting(false);
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!otpChallenge) return;
    setAuthSubmitting(true);
    setAuthError("");

    try {
      const res = await fetch(`${API_BASE}/api/auth/verify-otp`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          challengeId: otpChallenge.challengeId,
          otp: otpCode.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || "OTP verification failed");

      completeLoginSession(data.token, data.user);
    } catch (err: unknown) {
      setAuthError(err instanceof Error ? err.message : "OTP verification failed");
    } finally {
      setAuthSubmitting(false);
    }
  };

  const handleResendOtp = async (nextChannel?: "email" | "sms") => {
    if (!otpChallenge) return;
    setAuthSubmitting(true);
    setAuthError("");
    try {
      const res = await fetch(`${API_BASE}/api/auth/resend-otp`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          challengeId: otpChallenge.challengeId,
          channel: nextChannel || otpChallenge.channel,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || "Failed to resend OTP");

      setOtpChallenge((prev) =>
        prev
          ? {
              ...prev,
              channel: data.channel || prev.channel,
              devOtp: data.devOtp,
            }
          : null
      );
      setOtpInfoMsg(data.message || "New OTP sent.");
    } catch (err: unknown) {
      setAuthError(err instanceof Error ? err.message : "Failed to resend OTP");
    } finally {
      setAuthSubmitting(false);
    }
  };

  const openSecurityModal = async () => {
    if (!token) {
      setAuthMode("login");
      setAuthError("Please sign in to view login security & trusted devices.");
      setIsAuthOpen(true);
      return;
    }
    setIsSecurityOpen(true);
    setSecurityLoading(true);
    setSecurityMsg("");
    try {
      const [secRes, dlRes] = await Promise.all([
        fetch(`${API_BASE}/api/auth/security-activity`, {
          headers: { Authorization: `Bearer ${token}` },
        }),
        fetch(`${API_BASE}/api/downloads/history`, {
          headers: { Authorization: `Bearer ${token}` },
        }),
      ]);
      const secData = await secRes.json();
      if (secRes.ok) {
        setTrustedDevices(secData.trustedDevices || []);
        setLoginHistory(secData.loginHistory || []);
        setPhoneInput(secData.phone || "");
      }
      if (dlRes.ok) {
        const dlData = await dlRes.json();
        setDownloadAuditLogs(dlData.logs || []);
      }
    } catch {
      setSecurityMsg("Could not load security activity.");
    } finally {
      setSecurityLoading(false);
    }
  };

  const handleSavePhone = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token) return;
    setSecurityMsg("");
    try {
      const res = await fetch(`${API_BASE}/api/auth/preferences`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ phone: phoneInput }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || "Failed to update phone");
      if (data.user) {
        setUser(data.user);
        localStorage.setItem("vh_user", JSON.stringify(data.user));
      }
      setSecurityMsg("Mobile number updated for OTP verification.");
    } catch (err: unknown) {
      setSecurityMsg(err instanceof Error ? err.message : "Failed to update phone");
    }
  };

  const handleRevokeDevice = async (deviceId: string) => {
    if (!token) return;
    try {
      const res = await fetch(`${API_BASE}/api/auth/trusted-devices/${encodeURIComponent(deviceId)}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (res.ok) {
        setTrustedDevices(data.trustedDevices || []);
        setSecurityMsg("Trusted device removed. Next login from that device will require OTP.");
      }
    } catch {}
  };

  const openPlansModal = async (initialTab: "plans" | "invoices" = "plans") => {
    setPlansTab(initialTab);
    setBillingMsg("");
    setIsPlansOpen(true);
    if (token) {
      try {
        const res = await fetch(`${API_BASE}/api/subscriptions/invoices`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        const data = await res.json();
        if (res.ok && Array.isArray(data.invoices)) {
          setInvoices(data.invoices);
        }
      } catch {}
    }
  };

  const handleSelectPlan = async (plan: SubscriptionPlanMeta) => {
    if (plan.id === "free") return;
    if (!token || !user) {
      setIsPlansOpen(false);
      setAuthMode("login");
      setAuthError("Please sign in to upgrade your subscription plan.");
      setIsAuthOpen(true);
      return;
    }

    setPurchasingPlan(plan.id);
    setBillingMsg("");
    try {
      const orderRes = await fetch(`${API_BASE}/api/subscriptions/create-order`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ planId: plan.id }),
      });
      const orderData = await orderRes.json();
      if (!orderRes.ok) throw new Error(orderData.message || "Could not create order");

      const verifyOnBackend = async (verifyPayload: Record<string, unknown>) => {
        const vRes = await fetch(`${API_BASE}/api/subscriptions/verify-payment`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify(verifyPayload),
        });
        const vData = await vRes.json();
        if (!vRes.ok) throw new Error(vData.message || "Payment verification failed");

        if (vData.user) {
          setUser((prev) => {
            const merged = { ...(prev || {}), ...vData.user };
            localStorage.setItem("vh_user", JSON.stringify(merged));
            return merged;
          });
        }
        if (vData.subscription) {
          setInvoices((prev) => [vData.subscription, ...prev]);
        }
        refreshQuota(token);
        setBillingMsg(vData.message || `${plan.name} plan activated!`);
      };

      if (orderData.mode === "razorpay" && orderData.razorpayKeyId) {
        const loaded = await ensureRazorpayScript();
        if (loaded && window.Razorpay) {
          const rzpInstance = new window.Razorpay({
            key: orderData.razorpayKeyId,
            amount: orderData.amountPaise,
            currency: orderData.currency || "INR",
            name: "VideoHub",
            description: `${plan.name} Monthly Subscription`,
            order_id: orderData.orderId,
            prefill: {
              name: user.name,
              email: user.email,
              contact: user.phone || "",
            },
            theme: { color: "#e11d48" },
            handler: async (resp: {
              razorpay_order_id: string;
              razorpay_payment_id: string;
              razorpay_signature: string;
            }) => {
              try {
                await verifyOnBackend({
                  planId: plan.id,
                  razorpayOrderId: resp.razorpay_order_id,
                  razorpayPaymentId: resp.razorpay_payment_id,
                  razorpaySignature: resp.razorpay_signature,
                });
              } catch (e: unknown) {
                setBillingMsg(e instanceof Error ? e.message : "Verification error");
              } finally {
                setPurchasingPlan(null);
              }
            },
            modal: {
              ondismiss: () => setPurchasingPlan(null),
            },
          });
          rzpInstance.open();
          return;
        }
      }

      await verifyOnBackend({
        planId: plan.id,
        razorpayOrderId: orderData.orderId,
        sandboxConfirm: true,
      });
    } catch (err: unknown) {
      setBillingMsg(err instanceof Error ? err.message : "Subscription upgrade failed");
    } finally {
      setPurchasingPlan(null);
    }
  };

  const handleDownloadVideo = async (video: VideoItem) => {
    if (!token || !user) {
      setActiveVideo(null);
      setAuthMode("login");
      setAuthError("Please sign in to download videos under your plan quota.");
      setIsAuthOpen(true);
      return;
    }

    setDownloadingVideo(true);
    setDownloadBanner(null);
    try {
      const res = await fetch(`${API_BASE}/api/downloads/${video._id}`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();

      if (!res.ok) {
        if (data.quota) setDownloadQuota(data.quota);
        setDownloadBanner({
          type: "error",
          text: data.message || "Daily download quota exceeded.",
          showUpgrade: res.status === 403,
        });
        return;
      }

      if (data.quota) setDownloadQuota(data.quota);
      setDownloadBanner({
        type: "success",
        text: `Download authorized (${data.quota?.remaining ?? 0} remaining today). Opening media link...`,
      });

      if (data.downloadUrl) {
        window.open(data.downloadUrl, "_blank", "noopener,noreferrer");
      }
    } catch {
      setDownloadBanner({
        type: "error",
        text: "Could not process download request.",
      });
    } finally {
      setDownloadingVideo(false);
    }
  };

  const handleLogout = () => {
    setToken("");
    setUser(null);
    setDownloadQuota(null);
    setIsSecurityOpen(false);
    setIsPlansOpen(false);
    localStorage.removeItem("vh_token");
    localStorage.removeItem("vh_user");
    if (activeNav === "mine" || activeNav === "liked") {
      setActiveNav("home");
    }
  };

  const openPublishModal = () => {
    if (!user) {
      setAuthMode("login");
      setAuthError("Please login or create an account to publish videos.");
      setIsAuthOpen(true);
      return;
    }
    setEditingVideoId(null);
    setFormData({
      title: "",
      channelName: user.channelName,
      category: "Tech",
      videoUrl: "",
      thumbnailUrl: "",
      description: "",
    });
    setIsFormOpen(true);
  };

  const openEditModal = (video: VideoItem) => {
    setEditingVideoId(video._id);
    setFormData({
      title: video.title,
      channelName: video.channelName,
      category: video.category,
      videoUrl: video.videoUrl,
      thumbnailUrl: video.thumbnailUrl,
      description: video.description || "",
    });
    setIsFormOpen(true);
  };

  const handleSaveVideo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token) {
      setIsAuthOpen(true);
      return;
    }

    setSavingVideo(true);
    setError("");
    try {
      const payload = {
        ...formData,
        thumbnailUrl:
          formData.thumbnailUrl.trim() ||
          "https://images.unsplash.com/photo-1611162617474-5b21e879e113?w=800&q=80",
      };

      const url = editingVideoId
        ? `${API_BASE}/api/videos/${editingVideoId}`
        : `${API_BASE}/api/videos`;
      const method = editingVideoId ? "PUT" : "POST";

      const res = await fetch(url, {
        method,
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(payload),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.message || "Failed to save video");

      if (editingVideoId) {
        setVideos((prev) => prev.map((v) => (v._id === data._id ? data : v)));
        setActiveVideo((prev) => (prev && prev._id === data._id ? data : prev));
      } else {
        setVideos((prev) => [data, ...prev]);
      }

      setIsFormOpen(false);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to save video");
    } finally {
      setSavingVideo(false);
    }
  };

  const handleDeleteVideo = async (videoId: string) => {
    if (!token) {
      setIsAuthOpen(true);
      return;
    }
    setDeletingId(videoId);
    setError("");
    try {
      const res = await fetch(`${API_BASE}/api/videos/${videoId}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.message || "Failed to delete video");
      }
      setVideos((prev) => prev.filter((v) => v._id !== videoId));
      if (activeVideo?._id === videoId) setActiveVideo(null);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to delete video");
    } finally {
      setDeletingId(null);
    }
  };

  const handleOpenVideo = async (video: VideoItem) => {
    setDownloadBanner(null);
    setActiveVideo(video);
    try {
      const res = await fetch(`${API_BASE}/api/videos/${video._id}`);
      if (res.ok) {
        const fresh: VideoItem = await res.json();
        setActiveVideo(fresh);
        setVideos((prev) => prev.map((v) => (v._id === fresh._id ? fresh : v)));
      }
    } catch {}
  };

  const handleLikeVideo = async (videoId: string) => {
    if (!token || !user) {
      setAuthMode("login");
      setAuthError("Please sign in to like videos.");
      setIsAuthOpen(true);
      return;
    }

    try {
      const res = await fetch(`${API_BASE}/api/videos/${videoId}/like`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) return;
      const updated: VideoItem = await res.json();
      setVideos((prev) => prev.map((v) => (v._id === updated._id ? updated : v)));
      if (activeVideo?._id === updated._id) setActiveVideo(updated);
    } catch {}
  };

  const handleAddComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeVideo) return;
    if (!token || !user) {
      setAuthMode("login");
      setAuthError("Please sign in to post a comment.");
      setIsAuthOpen(true);
      return;
    }
    if (!commentText.trim()) return;

    setPostingComment(true);
    setCommentError("");
    try {
      const res = await fetch(`${API_BASE}/api/videos/${activeVideo._id}/comments`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          message: commentText.trim(),
          language: commentLang,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setCommentError(data.message || "Comment blocked by moderation filter.");
        return;
      }
      setActiveVideo(data);
      setVideos((prev) => prev.map((v) => (v._id === data._id ? data : v)));
      setCommentText("");
    } catch {
      setCommentError("Could not post comment.");
    } finally {
      setPostingComment(false);
    }
  };

  const handleDeleteComment = async (commentId?: string) => {
    if (!activeVideo || !commentId || !token) return;
    try {
      const res = await fetch(
        `${API_BASE}/api/videos/${activeVideo._id}/comments/${encodeURIComponent(commentId)}`,
        {
          method: "DELETE",
          headers: { Authorization: `Bearer ${token}` },
        }
      );
      if (!res.ok) return;
      const updated: VideoItem = await res.json();
      setActiveVideo(updated);
      setVideos((prev) => prev.map((v) => (v._id === updated._id ? updated : v)));
    } catch {}
  };

  const isOwnerOf = (video: VideoItem) => Boolean(user && video.owner && video.owner === user.id);
  const canDeleteComment = (video: VideoItem, c: CommentItem) =>
    Boolean(user && ((c.userId && c.userId === user.id) || (video.owner && video.owner === user.id)));
  const hasLiked = (video: VideoItem) => Boolean(user && video.likedBy?.includes(user.id));

  const isLight = resolvedTheme === "light";
  const currentPlan = user?.subscriptionPlan || "free";

  return (
    <div
      className={`min-h-screen transition-colors duration-200 ${
        isLight ? "bg-slate-50 text-slate-900" : "bg-zinc-950 text-zinc-100"
      }`}
    >
      <header
        className={`sticky top-0 z-30 border-b backdrop-blur-md ${
          isLight
            ? "border-slate-200 bg-white/90"
            : "border-zinc-800/90 bg-zinc-950/90"
        }`}
      >
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3">
          <button
            type="button"
            onClick={() => {
              setActiveNav("home");
              setSelectedCategory("All");
              setSearchQuery("");
            }}
            className="flex items-center gap-2.5 text-left"
          >
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-rose-600 to-red-700 text-sm font-black text-white shadow-lg shadow-rose-600/25">
              ▶
            </span>
            <div>
              <span className="text-lg font-extrabold tracking-tight">VideoHub</span>
              <span className="ml-1.5 hidden rounded bg-rose-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-rose-500 sm:inline">
                IST {resolvedTheme.toUpperCase()}
              </span>
            </div>
          </button>

          <div className="order-3 w-full sm:order-2 sm:max-w-md sm:flex-1">
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search videos, channels, topics..."
              className={`w-full rounded-full border px-4 py-2 text-sm focus:border-rose-500 focus:outline-none ${
                isLight
                  ? "border-slate-300 bg-slate-100 text-slate-900 placeholder:text-slate-500"
                  : "border-zinc-800 bg-zinc-900 text-zinc-100 placeholder:text-zinc-500"
              }`}
            />
          </div>

          <div className="order-2 flex flex-wrap items-center gap-2 sm:order-3">
            <div
              title="Auto: Light 5 AM–12 PM IST, Dark otherwise"
              className={`flex items-center rounded-full border p-0.5 text-[11px] font-semibold ${
                isLight ? "border-slate-300 bg-slate-100" : "border-zinc-800 bg-zinc-900"
              }`}
            >
              <button
                type="button"
                onClick={() => handleSelectTheme("auto")}
                className={`flex items-center gap-1 rounded-full px-2 py-1 transition ${
                  themePref === "auto"
                    ? "bg-rose-600 text-white"
                    : isLight
                    ? "text-slate-600 hover:text-slate-900"
                    : "text-zinc-400 hover:text-white"
                }`}
              >
                <Clock className="h-3 w-3" />
                <span>IST Auto</span>
              </button>
              <button
                type="button"
                onClick={() => handleSelectTheme("light")}
                className={`flex items-center gap-1 rounded-full px-2 py-1 transition ${
                  themePref === "light"
                    ? "bg-rose-600 text-white"
                    : isLight
                    ? "text-slate-600 hover:text-slate-900"
                    : "text-zinc-400 hover:text-white"
                }`}
              >
                <Sun className="h-3 w-3" />
                <span className="hidden md:inline">Light</span>
              </button>
              <button
                type="button"
                onClick={() => handleSelectTheme("dark")}
                className={`flex items-center gap-1 rounded-full px-2 py-1 transition ${
                  themePref === "dark"
                    ? "bg-rose-600 text-white"
                    : isLight
                    ? "text-slate-600 hover:text-slate-900"
                    : "text-zinc-400 hover:text-white"
                }`}
              >
                <Moon className="h-3 w-3" />
                <span className="hidden md:inline">Dark</span>
              </button>
            </div>

            <button
              type="button"
              onClick={() => openPlansModal("plans")}
              className={`flex items-center gap-1.5 rounded-full border px-3 py-2 text-xs font-semibold transition ${
                isLight
                  ? "border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100"
                  : "border-amber-500/40 bg-amber-500/10 text-amber-300 hover:bg-amber-500/20"
              }`}
            >
              <Crown className="h-3.5 w-3.5 text-amber-500" />
              <span>{currentPlan.toUpperCase()}</span>
            </button>

            <button
              type="button"
              onClick={openPublishModal}
              className="rounded-full bg-rose-600 px-3.5 py-2 text-xs font-semibold text-white shadow-sm hover:bg-rose-500 sm:text-sm"
            >
              + Publish
            </button>

            {user ? (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={openSecurityModal}
                  className={`flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium ${
                    isLight
                      ? "border-slate-300 bg-white text-slate-700 hover:bg-slate-100"
                      : "border-zinc-700 bg-zinc-900 text-zinc-200 hover:bg-zinc-800"
                  }`}
                >
                  <ShieldCheck className="h-3.5 w-3.5 text-emerald-500" />
                  <span className="hidden md:inline">Security</span>
                </button>
                <span
                  className={`hidden rounded-full border px-3 py-1.5 text-xs font-medium lg:inline-block ${
                    isLight
                      ? "border-slate-200 bg-slate-100 text-slate-700"
                      : "border-zinc-800 bg-zinc-900 text-zinc-300"
                  }`}
                >
                  {user.channelName}
                </span>
                <button
                  type="button"
                  onClick={handleLogout}
                  className={`rounded-full border px-3 py-1.5 text-xs font-medium ${
                    isLight
                      ? "border-slate-300 bg-white text-slate-700 hover:bg-slate-100"
                      : "border-zinc-700 bg-zinc-900 text-zinc-200 hover:bg-zinc-800"
                  }`}
                >
                  Sign Out
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setAuthMode("login");
                  setAuthError("");
                  setOtpChallenge(null);
                  setIsAuthOpen(true);
                }}
                className={`rounded-full border px-3.5 py-2 text-xs font-semibold sm:text-sm ${
                  isLight
                    ? "border-slate-300 bg-white text-slate-800 hover:bg-slate-100"
                    : "border-zinc-700 bg-zinc-900 text-white hover:bg-zinc-800"
                }`}
              >
                Sign In
              </button>
            )}
          </div>
        </div>

        <div
          className={`border-t ${
            isLight ? "border-slate-200 bg-slate-50/90" : "border-zinc-900 bg-zinc-950/70"
          }`}
        >
          <div className="mx-auto flex max-w-7xl items-center gap-2 overflow-x-auto px-4 py-2.5">
            {(
              [
                { id: "home", label: "Home" },
                { id: "trending", label: "Trending" },
                ...(user
                  ? [
                      { id: "mine", label: "My Channel" },
                      { id: "liked", label: "Liked" },
                    ]
                  : []),
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveNav(tab.id as "home" | "trending" | "mine" | "liked")}
                className={`shrink-0 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                  activeNav === tab.id
                    ? isLight
                      ? "bg-slate-900 text-white"
                      : "bg-white text-zinc-950"
                    : isLight
                    ? "bg-slate-200/70 text-slate-700 hover:bg-slate-200"
                    : "bg-zinc-900 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200"
                }`}
              >
                {tab.label}
              </button>
            ))}

            <span className={`mx-1 h-4 w-px ${isLight ? "bg-slate-300" : "bg-zinc-800"}`} />

            {CATEGORIES.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setSelectedCategory(cat)}
                className={`shrink-0 rounded-full px-3 py-1 text-xs font-medium transition ${
                  selectedCategory === cat
                    ? "bg-rose-600 text-white"
                    : isLight
                    ? "border border-slate-300 bg-white text-slate-600 hover:border-slate-400 hover:text-slate-900"
                    : "border border-zinc-800 bg-zinc-900/70 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200"
                }`}
              >
                {cat}
              </button>
            ))}
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 py-6">
        {error && (
          <div className="mb-5 rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-sm text-rose-500">
            {error}
          </div>
        )}

        {loading ? (
          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {Array.from({ length: 8 }).map((_, i) => (
              <div
                key={i}
                className={`animate-pulse overflow-hidden rounded-2xl border ${
                  isLight ? "border-slate-200 bg-white" : "border-zinc-900 bg-zinc-900/60"
                }`}
              >
                <div className={`aspect-video w-full ${isLight ? "bg-slate-200" : "bg-zinc-800"}`} />
                <div className="space-y-2.5 p-3.5">
                  <div className={`h-4 w-3/4 rounded ${isLight ? "bg-slate-200" : "bg-zinc-800"}`} />
                  <div className={`h-3 w-1/2 rounded ${isLight ? "bg-slate-200" : "bg-zinc-800"}`} />
                </div>
              </div>
            ))}
          </div>
        ) : videos.length === 0 ? (
          <div
            className={`rounded-2xl border p-12 text-center ${
              isLight
                ? "border-slate-200 bg-white text-slate-600"
                : "border-zinc-800/80 bg-zinc-900/40 text-zinc-400"
            }`}
          >
            <p className="text-base font-semibold">No videos found</p>
            <p className="mt-1 text-sm">
              Try clearing your search filter or publish the first video in this category.
            </p>
            <button
              type="button"
              onClick={openPublishModal}
              className="mt-4 rounded-full bg-rose-600 px-5 py-2 text-sm font-semibold text-white hover:bg-rose-500"
            >
              + Publish Video
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {videos.map((video) => (
              <article
                key={video._id}
                onClick={() => handleOpenVideo(video)}
                className={`group cursor-pointer overflow-hidden rounded-2xl border transition hover:-translate-y-0.5 ${
                  isLight
                    ? "border-slate-200 bg-white hover:border-slate-300 hover:shadow-md"
                    : "border-zinc-800/80 bg-zinc-900/50 hover:border-zinc-700 hover:bg-zinc-900"
                }`}
              >
                <div className={`relative aspect-video w-full overflow-hidden ${isLight ? "bg-slate-200" : "bg-zinc-900"}`}>
                  <img
                    src={
                      video.thumbnailUrl ||
                      "https://images.unsplash.com/photo-1611162617474-5b21e879e113?w=800&q=80"
                    }
                    alt={video.title}
                    className="h-full w-full object-cover transition duration-300 group-hover:scale-105"
                  />
                  <span className="absolute bottom-2 right-2 rounded bg-black/80 px-2 py-0.5 text-[11px] font-medium text-zinc-100">
                    {video.category}
                  </span>
                </div>

                <div className="p-3.5">
                  <h2 className="line-clamp-2 text-sm font-bold leading-snug group-hover:text-rose-500">
                    {video.title}
                  </h2>
                  <p className={`mt-1.5 text-xs font-medium ${isLight ? "text-slate-600" : "text-zinc-400"}`}>
                    {video.channelName}
                  </p>
                  <p className={`mt-0.5 text-xs ${isLight ? "text-slate-500" : "text-zinc-500"}`}>
                    {video.views} views • {video.likes} likes • {formatTimeAgo(video.createdAt)}
                  </p>
                </div>
              </article>
            ))}
          </div>
        )}
      </main>

      {isPlansOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-black/80 p-4 backdrop-blur-xs">
          <div
            className={`my-auto max-h-[92vh] w-full max-w-4xl overflow-y-auto rounded-2xl border p-6 shadow-2xl ${
              isLight
                ? "border-slate-200 bg-white text-slate-900"
                : "border-zinc-800 bg-zinc-900 text-zinc-100"
            }`}
          >
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="flex items-center gap-2 text-lg font-bold">
                  <Crown className="h-5 w-5 text-amber-500" />
                  <span>VideoHub Membership & Billing</span>
                </h2>
                <p className="text-xs text-zinc-400">
                  Current Plan: <strong className="uppercase text-amber-400">{currentPlan}</strong>
                  {user?.subscriptionExpiresAt
                    ? ` • Valid till ${new Date(user.subscriptionExpiresAt).toLocaleDateString("en-IN")}`
                    : ""}
                </p>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setPlansTab("plans")}
                  className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${
                    plansTab === "plans" ? "bg-rose-600 text-white" : "bg-zinc-800 text-zinc-300"
                  }`}
                >
                  Plans
                </button>
                {token && (
                  <button
                    type="button"
                    onClick={() => setPlansTab("invoices")}
                    className={`flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-semibold ${
                      plansTab === "invoices" ? "bg-rose-600 text-white" : "bg-zinc-800 text-zinc-300"
                    }`}
                  >
                    <Receipt className="h-3.5 w-3.5" />
                    <span>Invoices ({invoices.length})</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setIsPlansOpen(false)}
                  className="rounded-lg px-2.5 py-1 text-xs text-zinc-400 hover:bg-zinc-800 hover:text-white"
                >
                  Close
                </button>
              </div>
            </div>

            {billingMsg && (
              <div className="mb-4 rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-4 py-2.5 text-xs font-medium text-emerald-400">
                {billingMsg}
              </div>
            )}

            {plansTab === "plans" ? (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                {plans.map((p) => {
                  const isCurrent = currentPlan === p.id;
                  return (
                    <div
                      key={p.id}
                      className={`flex flex-col justify-between rounded-2xl border p-4 ${
                        isCurrent
                          ? "border-rose-500 ring-1 ring-rose-500/40"
                          : isLight
                          ? "border-slate-200 bg-slate-50"
                          : "border-zinc-800 bg-zinc-950/70"
                      }`}
                    >
                      <div>
                        <div className="flex items-center justify-between">
                          <span className="text-sm font-bold">{p.name}</span>
                          <span className="rounded bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-400">
                            {p.badge}
                          </span>
                        </div>
                        <p className="mt-2 text-2xl font-extrabold">
                          ₹{p.priceInr}
                          <span className="text-xs font-normal text-zinc-500">
                            {p.priceInr === 0 ? " / forever" : " / 30 days"}
                          </span>
                        </p>
                        <ul className="mt-3 space-y-1.5 text-xs text-zinc-400">
                          {p.features.map((f, idx) => (
                            <li key={idx} className="flex items-start gap-1.5">
                              <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-500" />
                              <span>{f}</span>
                            </li>
                          ))}
                        </ul>
                      </div>

                      <button
                        type="button"
                        disabled={isCurrent || p.id === "free" || purchasingPlan === p.id}
                        onClick={() => handleSelectPlan(p)}
                        className={`mt-4 w-full rounded-xl py-2 text-xs font-semibold transition ${
                          isCurrent
                            ? "bg-emerald-600/20 text-emerald-400 cursor-default"
                            : p.id === "free"
                            ? "bg-zinc-800 text-zinc-500 cursor-default"
                            : "bg-rose-600 text-white hover:bg-rose-500 disabled:opacity-50"
                        }`}
                      >
                        {isCurrent
                          ? "Active Plan"
                          : purchasingPlan === p.id
                          ? "Processing..."
                          : p.id === "free"
                          ? "Base Tier"
                          : `Upgrade — ₹${p.priceInr}`}
                      </button>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="space-y-2.5">
                {invoices.length === 0 ? (
                  <p className="text-xs text-zinc-500">No subscription invoices yet.</p>
                ) : (
                  invoices.map((inv) => (
                    <div
                      key={inv._id}
                      className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border p-3 text-xs ${
                        isLight ? "border-slate-200 bg-slate-50" : "border-zinc-800 bg-zinc-950/70"
                      }`}
                    >
                      <div>
                        <p className="font-bold">
                          {inv.invoiceNumber} • <span className="uppercase text-amber-400">{inv.plan}</span> (₹{inv.priceInr})
                        </p>
                        <p className="text-zinc-500">
                          Status: {inv.status.toUpperCase()}
                          {inv.razorpayPaymentId ? ` • Payment: ${inv.razorpayPaymentId}` : ""}
                          {inv.expiresAt ? ` • Expires: ${new Date(inv.expiresAt).toLocaleDateString("en-IN")}` : ""}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => window.print()}
                        className="rounded-lg border border-zinc-700 px-3 py-1 text-[11px] hover:bg-zinc-800"
                      >
                        Print / Save PDF
                      </button>
                    </div>
                  ))
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {isAuthOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs">
          <div
            className={`w-full max-w-md rounded-2xl border p-6 shadow-2xl ${
              isLight ? "border-slate-200 bg-white text-slate-900" : "border-zinc-800 bg-zinc-900 text-zinc-100"
            }`}
          >
            <div className="mb-4 flex items-center justify-between">
              <h2 className="flex items-center gap-2 text-lg font-bold">
                {otpChallenge ? (
                  <>
                    <KeyRound className="h-5 w-5 text-rose-500" />
                    <span>Verify Login OTP</span>
                  </>
                ) : authMode === "login" ? (
                  "Sign In to VideoHub"
                ) : (
                  "Create Creator Account"
                )}
              </h2>
              <button
                type="button"
                onClick={() => {
                  setIsAuthOpen(false);
                  setOtpChallenge(null);
                  setOtpCode("");
                }}
                className="rounded-lg px-2 py-1 text-xs text-zinc-400 hover:bg-zinc-800 hover:text-white"
              >
                Close
              </button>
            </div>

            {authError && (
              <div className="mb-3 rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-500">
                {authError}
              </div>
            )}

            {otpInfoMsg && (
              <div className="mb-3 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-500">
                {otpInfoMsg}
              </div>
            )}

            {otpChallenge ? (
              <form onSubmit={handleVerifyOtp} className="space-y-3.5">
                <p className="text-xs text-zinc-400">
                  Unrecognized device detected. A 6-digit code was sent via{" "}
                  <strong className="uppercase">{otpChallenge.channel}</strong> to{" "}
                  <strong>{otpChallenge.maskedDestination}</strong>.
                </p>

                {otpChallenge.devOtp && (
                  <div className="flex items-center justify-between rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-400">
                    <span>
                      Dev OTP: <strong className="tracking-widest">{otpChallenge.devOtp}</strong>
                    </span>
                    <button
                      type="button"
                      onClick={() => setOtpCode(otpChallenge.devOtp || "")}
                      className="rounded bg-amber-500/20 px-2 py-0.5 font-semibold hover:bg-amber-500/30"
                    >
                      Auto-Fill
                    </button>
                  </div>
                )}

                <div>
                  <label className="mb-1 block text-xs font-medium text-zinc-400">
                    6-Digit Verification Code *
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    required
                    value={otpCode}
                    onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, ""))}
                    placeholder="123456"
                    className={`w-full rounded-lg border px-3 py-2.5 text-center text-lg font-bold tracking-[0.35em] focus:border-rose-500 focus:outline-none ${
                      isLight ? "border-slate-300 bg-slate-50" : "border-zinc-700 bg-zinc-950"
                    }`}
                  />
                </div>

                <button
                  type="submit"
                  disabled={authSubmitting}
                  className="w-full rounded-lg bg-gradient-to-r from-rose-600 to-red-600 py-2.5 text-sm font-semibold text-white hover:from-rose-500 hover:to-red-500 disabled:opacity-50"
                >
                  {authSubmitting ? "Verifying..." : "Verify & Sign In"}
                </button>

                <div className="flex items-center justify-between pt-1 text-xs text-zinc-400">
                  <button
                    type="button"
                    disabled={authSubmitting}
                    onClick={() => handleResendOtp()}
                    className="font-semibold text-rose-400 hover:underline disabled:opacity-50"
                  >
                    Resend OTP
                  </button>
                  <button
                    type="button"
                    disabled={authSubmitting}
                    onClick={() =>
                      handleResendOtp(otpChallenge.channel === "email" ? "sms" : "email")
                    }
                    className="hover:underline disabled:opacity-50"
                  >
                    Switch to {otpChallenge.channel === "email" ? "Mobile SMS" : "Email"}
                  </button>
                </div>
              </form>
            ) : (
              <>
                <form onSubmit={handleAuthSubmit} className="space-y-3.5">
                  {authMode === "register" && (
                    <>
                      <div>
                        <label className="mb-1 block text-xs font-medium text-zinc-400">
                          Full Name *
                        </label>
                        <input
                          type="text"
                          required
                          value={authForm.name}
                          onChange={(e) => setAuthForm({ ...authForm, name: e.target.value })}
                          placeholder="Prafull Kumar"
                          className={`w-full rounded-lg border px-3 py-2 text-sm focus:border-rose-500 focus:outline-none ${
                            isLight ? "border-slate-300 bg-slate-50" : "border-zinc-700 bg-zinc-950"
                          }`}
                        />
                      </div>

                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <div>
                          <label className="mb-1 block text-xs font-medium text-zinc-400">
                            Channel Name
                          </label>
                          <input
                            type="text"
                            value={authForm.channelName}
                            onChange={(e) =>
                              setAuthForm({ ...authForm, channelName: e.target.value })
                            }
                            placeholder="Prafull Tech"
                            className={`w-full rounded-lg border px-3 py-2 text-sm focus:border-rose-500 focus:outline-none ${
                              isLight ? "border-slate-300 bg-slate-50" : "border-zinc-700 bg-zinc-950"
                            }`}
                          />
                        </div>
                        <div>
                          <label className="mb-1 block text-xs font-medium text-zinc-400">
                            Mobile (for SMS OTP)
                          </label>
                          <input
                            type="tel"
                            value={authForm.phone}
                            onChange={(e) => setAuthForm({ ...authForm, phone: e.target.value })}
                            placeholder="+91 9876543210"
                            className={`w-full rounded-lg border px-3 py-2 text-sm focus:border-rose-500 focus:outline-none ${
                              isLight ? "border-slate-300 bg-slate-50" : "border-zinc-700 bg-zinc-950"
                            }`}
                          />
                        </div>
                      </div>
                    </>
                  )}

                  <div>
                    <label className="mb-1 block text-xs font-medium text-zinc-400">Email *</label>
                    <input
                      type="email"
                      required
                      value={authForm.email}
                      onChange={(e) => setAuthForm({ ...authForm, email: e.target.value })}
                      placeholder="you@example.com"
                      className={`w-full rounded-lg border px-3 py-2 text-sm focus:border-rose-500 focus:outline-none ${
                        isLight ? "border-slate-300 bg-slate-50" : "border-zinc-700 bg-zinc-950"
                      }`}
                    />
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-medium text-zinc-400">
                      Password *
                    </label>
                    <input
                      type="password"
                      required
                      minLength={6}
                      value={authForm.password}
                      onChange={(e) => setAuthForm({ ...authForm, password: e.target.value })}
                      placeholder="••••••••"
                      className={`w-full rounded-lg border px-3 py-2 text-sm focus:border-rose-500 focus:outline-none ${
                        isLight ? "border-slate-300 bg-slate-50" : "border-zinc-700 bg-zinc-950"
                      }`}
                    />
                  </div>

                  {authMode === "login" && (
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-400">
                      <label className="flex cursor-pointer items-center gap-1.5">
                        <input
                          type="checkbox"
                          checked={authForm.trustDevice}
                          onChange={(e) =>
                            setAuthForm({ ...authForm, trustDevice: e.target.checked })
                          }
                          className="rounded accent-rose-600"
                        />
                        <span>Trust this device after OTP</span>
                      </label>

                      <div className="flex items-center gap-1.5">
                        <span>OTP via:</span>
                        <select
                          value={authForm.otpChannel}
                          onChange={(e) =>
                            setAuthForm({
                              ...authForm,
                              otpChannel: e.target.value as "email" | "sms",
                            })
                          }
                          className={`rounded border px-2 py-0.5 text-xs ${
                            isLight ? "border-slate-300 bg-slate-50" : "border-zinc-700 bg-zinc-950"
                          }`}
                        >
                          <option value="email">Email</option>
                          <option value="sms">Mobile SMS</option>
                        </select>
                      </div>
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={authSubmitting}
                    className="w-full rounded-lg bg-gradient-to-r from-rose-600 to-red-600 py-2.5 text-sm font-semibold text-white hover:from-rose-500 hover:to-red-500 disabled:opacity-50"
                  >
                    {authSubmitting
                      ? "Please wait..."
                      : authMode === "login"
                      ? "Sign In"
                      : "Create Account"}
                  </button>
                </form>

                <p className="mt-4 text-center text-xs text-zinc-400">
                  {authMode === "login" ? "New to VideoHub? " : "Already have an account? "}
                  <button
                    type="button"
                    onClick={() => {
                      setAuthMode(authMode === "login" ? "register" : "login");
                      setAuthError("");
                    }}
                    className="font-semibold text-rose-400 hover:underline"
                  >
                    {authMode === "login" ? "Create an account" : "Sign in"}
                  </button>
                </p>
              </>
            )}
          </div>
        </div>
      )}

      {isSecurityOpen && user && (
        <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-black/80 p-4 backdrop-blur-xs">
          <div
            className={`my-auto max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl border p-6 shadow-2xl ${
              isLight
                ? "border-slate-200 bg-white text-slate-900"
                : "border-zinc-800 bg-zinc-900 text-zinc-100"
            }`}
          >
            <div className="mb-4 flex items-center justify-between">
              <h2 className="flex items-center gap-2 text-lg font-bold">
                <ShieldCheck className="h-5 w-5 text-emerald-500" />
                <span>Security, Devices & Download Audit</span>
              </h2>
              <button
                type="button"
                onClick={() => setIsSecurityOpen(false)}
                className="rounded-lg px-2.5 py-1 text-xs text-zinc-400 hover:bg-zinc-800 hover:text-white"
              >
                Close
              </button>
            </div>

            {securityMsg && (
              <div className="mb-4 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-500">
                {securityMsg}
              </div>
            )}

            <form onSubmit={handleSavePhone} className="mb-6 flex flex-col gap-2 sm:flex-row sm:items-end">
              <div className="flex-1">
                <label className="mb-1 block text-xs font-medium text-zinc-400">
                  Registered Mobile Number (for SMS OTP fallback)
                </label>
                <input
                  type="tel"
                  value={phoneInput}
                  onChange={(e) => setPhoneInput(e.target.value)}
                  placeholder="+91 9876543210"
                  className={`w-full rounded-lg border px-3 py-2 text-sm focus:border-rose-500 focus:outline-none ${
                    isLight ? "border-slate-300 bg-slate-50" : "border-zinc-700 bg-zinc-950"
                  }`}
                />
              </div>
              <button
                type="submit"
                className="rounded-lg bg-rose-600 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-500"
              >
                Save Number
              </button>
            </form>

            {securityLoading ? (
              <p className="text-xs text-zinc-400">Loading security & audit logs...</p>
            ) : (
              <div className="space-y-6">
                <div>
                  <h3 className="mb-2.5 flex items-center gap-1.5 text-sm font-semibold">
                    <MonitorSmartphone className="h-4 w-4 text-rose-500" />
                    <span>Trusted Devices ({trustedDevices.length})</span>
                  </h3>
                  {trustedDevices.length === 0 ? (
                    <p className="text-xs text-zinc-500">No trusted devices saved yet.</p>
                  ) : (
                    <div className="space-y-2">
                      {trustedDevices.map((dev) => (
                        <div
                          key={dev.deviceId}
                          className={`flex items-center justify-between gap-3 rounded-xl border p-3 text-xs ${
                            isLight ? "border-slate-200 bg-slate-50" : "border-zinc-800 bg-zinc-950/70"
                          }`}
                        >
                          <div>
                            <p className="font-semibold">{dev.label}</p>
                            <p className="text-zinc-500">
                              IP: {dev.ip || "N/A"} • Location: {dev.city || "IST"} • Last:{" "}
                              {formatTimeAgo(dev.lastUsedAt)}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleRevokeDevice(dev.deviceId)}
                            className="flex items-center gap-1 rounded-lg border border-rose-500/40 bg-rose-500/10 px-2.5 py-1 text-rose-400 hover:bg-rose-500/20"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            <span>Revoke</span>
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div>
                  <h3 className="mb-2.5 text-sm font-semibold">
                    Recent Login Audit ({loginHistory.length})
                  </h3>
                  {loginHistory.length === 0 ? (
                    <p className="text-xs text-zinc-500">No login events recorded yet.</p>
                  ) : (
                    <div className="max-h-44 space-y-2 overflow-y-auto pr-1">
                      {loginHistory.map((item, i) => (
                        <div
                          key={i}
                          className={`rounded-xl border p-2.5 text-xs ${
                            isLight ? "border-slate-200 bg-slate-50" : "border-zinc-800 bg-zinc-950/70"
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold">
                              {item.device || "Browser"} •{" "}
                              <span className="uppercase text-rose-400">{item.status}</span>
                            </span>
                            <span className="text-[11px] text-zinc-500">
                              {formatTimeAgo(item.timestamp)}
                            </span>
                          </div>
                          <p className="mt-0.5 text-zinc-500">
                            IP: {item.ip || "N/A"} • City: {item.city || "IST"}
                            {item.reason ? ` • ${item.reason}` : ""}
                          </p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div>
                  <h3 className="mb-2.5 text-sm font-semibold">
                    Download Quota Audit ({downloadAuditLogs.length})
                  </h3>
                  {downloadAuditLogs.length === 0 ? (
                    <p className="text-xs text-zinc-500">No download attempts logged yet.</p>
                  ) : (
                    <div className="max-h-44 space-y-2 overflow-y-auto pr-1">
                      {downloadAuditLogs.map((log) => (
                        <div
                          key={log._id}
                          className={`rounded-xl border p-2.5 text-xs ${
                            isLight ? "border-slate-200 bg-slate-50" : "border-zinc-800 bg-zinc-950/70"
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold">
                              {log.videoTitle} •{" "}
                              <span
                                className={
                                  log.status === "allowed"
                                    ? "uppercase text-emerald-400"
                                    : "uppercase text-rose-400"
                                }
                              >
                                {log.status}
                              </span>
                            </span>
                            <span className="text-[11px] text-zinc-500">
                              {formatTimeAgo(log.createdAt)}
                            </span>
                          </div>
                          <p className="mt-0.5 text-zinc-500">
                            Plan: {log.planAtDownload.toUpperCase()} • IP: {log.ip || "N/A"}
                          </p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {isFormOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-xs">
          <div className="w-full max-w-lg rounded-2xl border border-zinc-800 bg-zinc-900 p-6 text-zinc-100 shadow-2xl">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-lg font-bold">
                {editingVideoId ? "Edit Video Details" : "Publish a New Video"}
              </h2>
              <button
                type="button"
                onClick={() => setIsFormOpen(false)}
                className="rounded-lg px-2 py-1 text-xs text-zinc-400 hover:bg-zinc-800 hover:text-white"
              >
                Close
              </button>
            </div>

            <form onSubmit={handleSaveVideo} className="space-y-3.5">
              <div>
                <label className="mb-1 block text-xs font-medium text-zinc-400">Title *</label>
                <input
                  type="text"
                  required
                  value={formData.title}
                  onChange={(e) => setFormData({ ...formData, title: e.target.value })}
                  placeholder="e.g., Full-Stack Next.js & Express Architecture"
                  className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm focus:border-rose-500 focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-zinc-400">
                    Channel Name *
                  </label>
                  <input
                    type="text"
                    required
                    value={formData.channelName}
                    onChange={(e) => setFormData({ ...formData, channelName: e.target.value })}
                    className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm focus:border-rose-500 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-medium text-zinc-400">Category</label>
                  <select
                    value={formData.category}
                    onChange={(e) => setFormData({ ...formData, category: e.target.value })}
                    className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm focus:border-rose-500 focus:outline-none"
                  >
                    {CATEGORIES.filter((c) => c !== "All").map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-zinc-400">
                  Video URL (YouTube link or direct .mp4 URL) *
                </label>
                <input
                  type="url"
                  required
                  value={formData.videoUrl}
                  onChange={(e) => setFormData({ ...formData, videoUrl: e.target.value })}
                  placeholder="https://www.youtube.com/watch?v=..."
                  className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm focus:border-rose-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-zinc-400">
                  Thumbnail Image URL (optional)
                </label>
                <input
                  type="url"
                  value={formData.thumbnailUrl}
                  onChange={(e) => setFormData({ ...formData, thumbnailUrl: e.target.value })}
                  placeholder="https://.../thumbnail.jpg"
                  className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm focus:border-rose-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-zinc-400">Description</label>
                <textarea
                  rows={3}
                  value={formData.description}
                  onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                  placeholder="Describe your video..."
                  className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm focus:border-rose-500 focus:outline-none"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setIsFormOpen(false)}
                  className="rounded-lg border border-zinc-700 px-4 py-2 text-sm text-zinc-300 hover:bg-zinc-800"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingVideo}
                  className="rounded-lg bg-rose-600 px-5 py-2 text-sm font-semibold text-white hover:bg-rose-500 disabled:opacity-50"
                >
                  {savingVideo ? "Saving..." : editingVideoId ? "Save Changes" : "Publish Video"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {activeVideo && (
        <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-black/85 p-4 backdrop-blur-xs">
          <div className="my-auto max-h-[92vh] w-full max-w-3xl overflow-y-auto rounded-2xl border border-zinc-800 bg-zinc-900 p-5 text-zinc-100 shadow-2xl">
            <div className="mb-3 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <span className="rounded-md bg-zinc-800 px-2.5 py-1 text-xs font-medium text-zinc-300">
                  {activeVideo.category}
                </span>
                <span className="text-xs text-zinc-500">
                  {formatTimeAgo(activeVideo.createdAt)}
                </span>
              </div>

              <div className="flex items-center gap-2">
                {isOwnerOf(activeVideo) && (
                  <>
                    <button
                      type="button"
                      onClick={() => openEditModal(activeVideo)}
                      className="rounded-lg border border-zinc-700 bg-zinc-800 px-3 py-1 text-xs font-medium text-zinc-200 hover:bg-zinc-700"
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      disabled={deletingId === activeVideo._id}
                      onClick={() => handleDeleteVideo(activeVideo._id)}
                      className="rounded-lg border border-rose-800/70 bg-rose-950/60 px-3 py-1 text-xs font-medium text-rose-300 hover:bg-rose-900/60 disabled:opacity-50"
                    >
                      {deletingId === activeVideo._id ? "Deleting..." : "Delete"}
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={() => setActiveVideo(null)}
                  className="rounded-lg px-2.5 py-1 text-xs text-zinc-400 hover:bg-zinc-800 hover:text-white"
                >
                  Close
                </button>
              </div>
            </div>

            {getEmbedUrl(activeVideo.videoUrl).type === "iframe" ? (
              <div className="aspect-video w-full overflow-hidden rounded-xl bg-black ring-1 ring-zinc-800">
                <iframe
                  src={getEmbedUrl(activeVideo.videoUrl).src}
                  title={activeVideo.title}
                  className="h-full w-full"
                  allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                  allowFullScreen
                />
              </div>
            ) : (
              <div
                ref={playerContainerRef}
                className="group relative overflow-hidden rounded-xl bg-black ring-1 ring-zinc-800"
              >
                <video
                  ref={videoRef}
                  src={getEmbedUrl(activeVideo.videoUrl).src}
                  autoPlay
                  playsInline
                  onClick={togglePlayPause}
                  onPlay={() => setIsPlaying(true)}
                  onPause={() => setIsPlaying(false)}
                  onLoadedMetadata={(e) => {
                    const el = e.currentTarget;
                    setDuration(el.duration || 0);
                    el.playbackRate = playbackRate;
                  }}
                  onTimeUpdate={(e) => {
                    setCurrentTime(e.currentTarget.currentTime || 0);
                  }}
                  className="aspect-video max-h-[65vh] w-full cursor-pointer object-contain bg-black"
                />

                <div className="border-t border-zinc-800/90 bg-zinc-950/95 px-3.5 py-2.5 text-xs text-zinc-200">
                  <input
                    type="range"
                    min={0}
                    max={duration || 100}
                    step={0.5}
                    value={Math.min(currentTime, duration || 100)}
                    onChange={(e) => {
                      const next = Number(e.target.value);
                      setCurrentTime(next);
                      if (videoRef.current) videoRef.current.currentTime = next;
                    }}
                    className="h-1.5 w-full cursor-pointer accent-rose-600"
                  />

                  <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={togglePlayPause}
                        className="rounded-lg bg-rose-600 p-1.5 text-white hover:bg-rose-500"
                        title="Play / Pause (Space / K)"
                      >
                        {isPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                      </button>

                      <button
                        type="button"
                        onClick={() => seekBySeconds(-10)}
                        className="flex items-center gap-0.5 rounded-lg border border-zinc-800 bg-zinc-900 px-2 py-1 text-[11px] hover:bg-zinc-800"
                        title="Back 10s (Left Arrow)"
                      >
                        <RotateCcw className="h-3 w-3" />
                        <span>10s</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => seekBySeconds(10)}
                        className="flex items-center gap-0.5 rounded-lg border border-zinc-800 bg-zinc-900 px-2 py-1 text-[11px] hover:bg-zinc-800"
                        title="Forward 10s (Right Arrow)"
                      >
                        <RotateCw className="h-3 w-3" />
                        <span>10s</span>
                      </button>

                      <span className="ml-1 font-mono text-[11px] text-zinc-400">
                        {formatDuration(currentTime)} / {formatDuration(duration)}
                      </span>
                    </div>

                    <div className="flex items-center gap-2.5">
                      <button
                        type="button"
                        onClick={toggleMute}
                        className="rounded-lg p-1 text-zinc-300 hover:bg-zinc-800"
                        title="Mute / Unmute (M)"
                      >
                        {isMuted || volume === 0 ? (
                          <VolumeX className="h-4 w-4 text-rose-400" />
                        ) : (
                          <Volume2 className="h-4 w-4" />
                        )}
                      </button>

                      <input
                        type="range"
                        min={0}
                        max={1}
                        step={0.05}
                        value={isMuted ? 0 : volume}
                        onChange={(e) => handleVolumeChange(Number(e.target.value))}
                        className="h-1.5 w-16 cursor-pointer accent-rose-600"
                        title="Volume"
                      />

                      <select
                        value={playbackRate}
                        onChange={(e) => handlePlaybackRateChange(Number(e.target.value))}
                        className="rounded border border-zinc-800 bg-zinc-900 px-1.5 py-0.5 text-[11px] text-zinc-200"
                        title="Playback Speed"
                      >
                        {PLAYBACK_RATES.map((r) => (
                          <option key={r} value={r}>
                            {r}x
                          </option>
                        ))}
                      </select>

                      <button
                        type="button"
                        onClick={handlePiP}
                        className="rounded-lg p-1 text-zinc-300 hover:bg-zinc-800"
                        title="Picture-in-Picture"
                      >
                        <PictureInPicture2 className="h-4 w-4" />
                      </button>

                      <button
                        type="button"
                        onClick={handleFullscreen}
                        className="rounded-lg p-1 text-zinc-300 hover:bg-zinc-800"
                        title="Fullscreen (F)"
                      >
                        <Maximize2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            )}

            <div className="mt-4 flex flex-wrap items-start justify-between gap-4 border-b border-zinc-800 pb-4">
              <div>
                <h2 className="text-lg font-bold text-white">{activeVideo.title}</h2>
                <p className="mt-1 text-sm text-zinc-400">
                  {activeVideo.channelName} • {activeVideo.views} views
                  {downloadQuota
                    ? ` • Quota left: ${downloadQuota.remaining}/${downloadQuota.dailyLimit}`
                    : ""}
                </p>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={downloadingVideo}
                  onClick={() => handleDownloadVideo(activeVideo)}
                  className="flex items-center gap-1.5 rounded-full border border-zinc-700 bg-zinc-800 px-3.5 py-2 text-sm font-semibold text-zinc-100 hover:bg-zinc-700 disabled:opacity-50"
                >
                  <Download className="h-4 w-4 text-rose-400" />
                  <span>{downloadingVideo ? "Checking..." : "Download"}</span>
                </button>

                <button
                  type="button"
                  onClick={() => handleLikeVideo(activeVideo._id)}
                  className={`rounded-full px-4 py-2 text-sm font-semibold transition ${
                    hasLiked(activeVideo)
                      ? "bg-rose-600 text-white shadow-md shadow-rose-600/20"
                      : "border border-zinc-700 bg-zinc-800 text-zinc-100 hover:bg-zinc-700"
                  }`}
                >
                  {hasLiked(activeVideo) ? "Liked" : "Like"} ({activeVideo.likes})
                </button>
              </div>
            </div>

            {downloadBanner && (
              <div
                className={`mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-xs ${
                  downloadBanner.type === "success"
                    ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-400"
                    : "border-rose-500/40 bg-rose-500/10 text-rose-400"
                }`}
              >
                <span>{downloadBanner.text}</span>
                {downloadBanner.showUpgrade && (
                  <button
                    type="button"
                    onClick={() => {
                      setActiveVideo(null);
                      openPlansModal("plans");
                    }}
                    className="rounded-lg bg-rose-600 px-3 py-1 font-semibold text-white hover:bg-rose-500"
                  >
                    Upgrade Plan
                  </button>
                )}
              </div>
            )}

            {activeVideo.description && (
              <p className="mt-3 whitespace-pre-line rounded-xl bg-zinc-950/70 p-3.5 text-sm text-zinc-300">
                {activeVideo.description}
              </p>
            )}

            {/* Task 1: Multilingual & Moderated Comments */}
            <div className="mt-6">
              <h3 className="text-sm font-semibold text-zinc-200">
                Comments ({activeVideo.comments?.length || 0})
              </h3>

              {commentError && (
                <div className="mt-2.5 rounded-xl border border-rose-500/40 bg-rose-500/10 px-3.5 py-2 text-xs text-rose-400">
                  {commentError}
                </div>
              )}

              <form onSubmit={handleAddComment} className="mt-3 flex flex-wrap gap-2">
                <select
                  value={commentLang}
                  onChange={(e) =>
                    setCommentLang(e.target.value as "Auto" | "English" | "Hindi" | "Hinglish")
                  }
                  className="rounded-xl border border-zinc-700 bg-zinc-950 px-2.5 py-2 text-xs text-zinc-200 focus:border-rose-500 focus:outline-none"
                  title="Comment Language"
                >
                  {COMMENT_LANGUAGES.map((lang) => (
                    <option key={lang} value={lang}>
                      {lang}
                    </option>
                  ))}
                </select>

                <input
                  type="text"
                  required
                  value={commentText}
                  onChange={(e) => setCommentText(e.target.value)}
                  placeholder={
                    user
                      ? `Comment in English / Hindi / Hinglish as ${user.name}...`
                      : "Sign in to add a comment..."
                  }
                  className="min-w-[180px] flex-1 rounded-xl border border-zinc-700 bg-zinc-950 px-3.5 py-2 text-sm focus:border-rose-500 focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={postingComment}
                  className="rounded-xl bg-white px-4 py-2 text-sm font-semibold text-zinc-950 hover:bg-zinc-200 disabled:opacity-50"
                >
                  {postingComment ? "Posting..." : "Post"}
                </button>
              </form>

              <div className="mt-4 space-y-2.5">
                {activeVideo.comments?.length ? (
                  activeVideo.comments.map((c, idx) => (
                    <div
                      key={c._id || idx}
                      className="rounded-xl border border-zinc-800/80 bg-zinc-950/70 p-3"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-xs font-semibold text-zinc-300">{c.author}</p>
                        <div className="flex items-center gap-2">
                          <span className="text-[11px] text-zinc-500">
                            {formatTimeAgo(c.createdAt)}
                          </span>
                          {canDeleteComment(activeVideo, c) && c._id && (
                            <button
                              type="button"
                              onClick={() => handleDeleteComment(c._id)}
                              className="text-[11px] text-rose-400 hover:underline"
                            >
                              Delete
                            </button>
                          )}
                        </div>
                      </div>
                      <p className="mt-1 text-sm text-zinc-400">{c.message}</p>
                    </div>
                  ))
                ) : (
                  <p className="text-xs text-zinc-500">No comments yet. Start the conversation.</p>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
