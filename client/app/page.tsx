"use client";

import React, { useEffect, useState, useCallback, useRef, useMemo } from "react";
import { io, Socket } from "socket.io-client";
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
  Video,
  VideoOff,
  Mic,
  MicOff,
  ScreenShare,
  PhoneOff,
  Hand,
  Lock,
  Unlock,
  UserMinus,
  SwitchCamera,
  Disc,
  Send,
  Copy,
  Users,
  ThumbsUp,
  ThumbsDown,
  Flag,
  Languages,
  Tv,
  Subtitles,
  Wifi,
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

interface ReplyItem {
  _id?: string;
  userId?: string;
  author: string;
  avatar?: string;
  location?: string;
  message: string;
  createdAt?: string;
}

interface CommentItem {
  _id?: string;
  userId?: string;
  author: string;
  avatar?: string;
  location?: string;
  language?: string;
  message: string;
  likes?: string[];
  dislikes?: string[];
  replies?: ReplyItem[];
  flagged?: boolean;
  editedAt?: string | null;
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
  isPremium?: boolean;
  fileSizeMb?: number;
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
  fileSizeMb?: number;
  videoId?: {
    thumbnailUrl?: string;
    videoUrl?: string;
    category?: string;
    channelName?: string;
  } | null;
  planAtDownload: string;
  status: "allowed" | "quota_exceeded";
  ip?: string;
  device?: string;
  createdAt?: string;
}

interface FlaggedCommentItem {
  videoId: string;
  videoTitle: string;
  commentId: string;
  author: string;
  message: string;
  language?: string;
  reports: { reportedBy: string; reason: string }[];
  createdAt?: string;
}

interface CallParticipant {
  socketId: string;
  name: string;
  isHost: boolean;
  isCoHost: boolean;
  audioEnabled: boolean;
  videoEnabled: boolean;
  handRaised: boolean;
  screenSharing: boolean;
}

interface CallRoomState {
  roomId: string;
  hostSocketId: string;
  locked: boolean;
  permissions: {
    allowScreenShare: boolean;
    allowChat: boolean;
  };
  participants: CallParticipant[];
}

interface CallChatMessage {
  id: string;
  senderName: string;
  senderSocketId: string;
  message: string;
  fileMeta?: { name: string; sizeKb: number; dataUrl?: string } | null;
  timestamp: string;
}

declare global {
  interface Window {
    Razorpay?: new (options: Record<string, unknown>) => {
      open: () => void;
    };
  }
}

const CATEGORIES = ["All", "Tech", "Education", "Gaming", "Music", "Vlogs", "General"];
const PLAYBACK_RATES = [0.5, 0.75, 1, 1.25, 1.5, 2];
const QUALITY_TIERS = ["1080p HD", "720p HD", "480p SD"] as const;
const COMMENT_LANGUAGES = ["Auto", "English", "Hindi", "Hinglish"] as const;
const REPORT_REASONS = ["Spam", "Harassment", "Offensive"] as const;
const CALL_EMOJIS = ["👍", "👏", "❤️", "😂", "🔥", "✋"];
const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:5000";

const WATCH_LIMIT_MINUTES: Record<string, number> = {
  free: 60,
  bronze: 240,
  silver: 720,
  gold: 999999,
};

const RTC_CONFIG: RTCConfiguration = {
  iceServers: [{ urls: "stun:stun.l.google.com:19302" }],
};

const FALLBACK_PLANS: SubscriptionPlanMeta[] = [
  {
    id: "free",
    name: "Free",
    priceInr: 0,
    durationDays: 0,
    maxDownloadsPerDay: 1,
    maxWatchMinutes: 60,
    badge: "Starter",
    features: ["Standard streaming access (480p)", "1 video download per day", "60 mins daily watch quota"],
  },
  {
    id: "bronze",
    name: "Bronze",
    priceInr: 99,
    durationDays: 30,
    maxDownloadsPerDay: 5,
    maxWatchMinutes: 240,
    badge: "Creator+",
    features: ["Up to 5 video downloads per day", "240 mins daily watch quota", "720p HD & email receipt"],
  },
  {
    id: "silver",
    name: "Silver",
    priceInr: 199,
    durationDays: 30,
    maxDownloadsPerDay: 20,
    maxWatchMinutes: 720,
    badge: "Pro",
    features: ["Up to 20 video downloads per day", "720 mins daily watch quota", "1080p Full HD & invoices"],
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

function RemotePeerTile({
  peerId,
  name,
  stream,
  meta,
}: {
  peerId: string;
  name: string;
  stream?: MediaStream;
  meta?: CallParticipant;
}) {
  const ref = useRef<HTMLVideoElement | null>(null);
  useEffect(() => {
    if (ref.current && stream) {
      ref.current.srcObject = stream;
    }
  }, [stream, peerId]);

  return (
    <div className="relative overflow-hidden rounded-xl border border-zinc-800 bg-zinc-950">
      <video ref={ref} autoPlay playsInline className="aspect-video w-full object-cover bg-black" />
      <div className="absolute bottom-2 left-2 flex flex-wrap items-center gap-1.5 rounded-lg bg-black/75 px-2.5 py-1 text-[11px] font-medium text-white">
        <span>{name}</span>
        {meta?.isHost && <span className="rounded bg-amber-500/20 px-1 text-amber-300">Host</span>}
        {meta?.isCoHost && <span className="rounded bg-sky-500/20 px-1 text-sky-300">Co-Host</span>}
        {meta?.handRaised && <span>✋</span>}
        {meta && !meta.audioEnabled && <span className="text-rose-400">Muted</span>}
      </div>
    </div>
  );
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
  const [flaggedComments, setFlaggedComments] = useState<FlaggedCommentItem[]>([]);
  const [phoneInput, setPhoneInput] = useState<string>("");
  const [trustedDaysInput, setTrustedDaysInput] = useState<number>(30);
  const [restrictDownloadsToTrusted, setRestrictDownloadsToTrusted] = useState<boolean>(false);
  const [securityMsg, setSecurityMsg] = useState<string>("");

  const [isPlansOpen, setIsPlansOpen] = useState<boolean>(false);
  const [plansTab, setPlansTab] = useState<"plans" | "invoices">("plans");
  const [billingCycle, setBillingCycle] = useState<"monthly" | "quarterly" | "yearly">("monthly");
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
  const [activeNav, setActiveNav] = useState<
    "home" | "trending" | "mine" | "liked" | "downloads" | "moderation"
  >("home");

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
    isPremium: false,
    fileSizeMb: 48,
  });

  const [activeVideo, setActiveVideo] = useState<VideoItem | null>(null);
  const [commentText, setCommentText] = useState<string>("");
  const [commentLang, setCommentLang] = useState<"Auto" | "English" | "Hindi" | "Hinglish">("Auto");
  const [commentSort, setCommentSort] = useState<"newest" | "oldest" | "liked" | "relevant">("newest");
  const [commentLocation, setCommentLocation] = useState<string>("Greater Noida, UP, India");
  const [commentError, setCommentError] = useState<string>("");
  const [postingComment, setPostingComment] = useState<boolean>(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [translatedMap, setTranslatedMap] = useState<Record<string, string>>({});
  const [translatingId, setTranslatingId] = useState<string | null>(null);
  const [reportReasonMap, setReportReasonMap] = useState<Record<string, string>>({});
  const [replyTargetId, setReplyTargetId] = useState<string | null>(null);
  const [replyText, setReplyText] = useState<string>("");
  const [editingCommentId, setEditingCommentId] = useState<string | null>(null);
  const [editingCommentText, setEditingCommentText] = useState<string>("");
  const [editingCommentBaseTs, setEditingCommentBaseTs] = useState<string | null>(null);
  const [captchaPrompt, setCaptchaPrompt] = useState<{ q: string; ans: string } | null>(null);
  const [captchaInput, setCaptchaInput] = useState<string>("");

  // Task 5: Custom HTML5 Video Player state
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const playerContainerRef = useRef<HTMLDivElement | null>(null);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [isBuffering, setIsBuffering] = useState<boolean>(false);
  const [currentTime, setCurrentTime] = useState<number>(0);
  const [duration, setDuration] = useState<number>(0);
  const [bufferedEnd, setBufferedEnd] = useState<number>(0);
  const [hoverSeekSec, setHoverSeekSec] = useState<number | null>(null);
  const [volume, setVolume] = useState<number>(1);
  const [isMuted, setIsMuted] = useState<boolean>(false);
  const [playbackRate, setPlaybackRate] = useState<number>(1);
  const [selectedQuality, setSelectedQuality] = useState<(typeof QUALITY_TIERS)[number]>("720p HD");
  const [theaterMode, setTheaterMode] = useState<boolean>(false);
  const [captionsEnabled, setCaptionsEnabled] = useState<boolean>(false);
  const [controlsVisible, setControlsVisible] = useState<boolean>(true);
  const [autoplayCountdown, setAutoplayCountdown] = useState<number | null>(null);
  const [completedVideoIds, setCompletedVideoIds] = useState<string[]>([]);
  const [watchedSecondsToday, setWatchedSecondsToday] = useState<number>(0);
  const hideControlsTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Task 6: Real-Time Video Call Room states
  const [isCallOpen, setIsCallOpen] = useState<boolean>(false);
  const [roomInput, setRoomInput] = useState<string>("videohub-room-101");
  const [inCall, setInCall] = useState<boolean>(false);
  const [callError, setCallError] = useState<string>("");
  const [roomState, setRoomState] = useState<CallRoomState | null>(null);
  const [selfSocketId, setSelfSocketId] = useState<string>("");
  const [audioEnabled, setAudioEnabled] = useState<boolean>(true);
  const [videoEnabled, setVideoEnabled] = useState<boolean>(true);
  const [isSpeaking, setIsSpeaking] = useState<boolean>(false);
  const [connectionQuality, setConnectionQuality] = useState<"Good" | "Fair" | "Reconnecting">("Good");
  const [cameraFacing, setCameraFacing] = useState<"user" | "environment">("user");
  const [screenSharing, setScreenSharing] = useState<boolean>(false);
  const [handRaised, setHandRaised] = useState<boolean>(false);
  const [callSeconds, setCallSeconds] = useState<number>(0);
  const [remoteStreams, setRemoteStreams] = useState<Record<string, MediaStream>>({});
  const [callChatList, setCallChatList] = useState<CallChatMessage[]>([]);
  const [callChatInput, setCallChatInput] = useState<string>("");
  const [isRecording, setIsRecording] = useState<boolean>(false);
  const [copiedLink, setCopiedLink] = useState<boolean>(false);

  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const screenStreamRef = useRef<MediaStream | null>(null);
  const socketRef = useRef<Socket | null>(null);
  const peerConnectionsRef = useRef<Record<string, RTCPeerConnection>>({});
  const recorderRef = useRef<MediaRecorder | null>(null);
  const recordedChunksRef = useRef<Blob[]>([]);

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

  const refreshQuotaAndDownloads = useCallback(async (authToken: string) => {
    if (!authToken) {
      setDownloadQuota(null);
      setDownloadAuditLogs([]);
      return;
    }
    try {
      const [qRes, hRes, fRes] = await Promise.all([
        fetch(`${API_BASE}/api/downloads/quota`, { headers: { Authorization: `Bearer ${authToken}` } }),
        fetch(`${API_BASE}/api/downloads/history`, { headers: { Authorization: `Bearer ${authToken}` } }),
        fetch(`${API_BASE}/api/videos/moderation/flagged`, {
          headers: { Authorization: `Bearer ${authToken}` },
        }),
      ]);
      if (qRes.ok) setDownloadQuota(await qRes.json());
      if (hRes.ok) {
        const hData = await hRes.json();
        setDownloadAuditLogs(hData.logs || []);
      }
      if (fRes.ok) {
        const fData = await fRes.json();
        setFlaggedComments(fData.flagged || []);
      }
    } catch {}
  }, []);

  useEffect(() => {
    if (typeof window !== "undefined") {
      const sp = new URLSearchParams(window.location.search);
      const qRoom = sp.get("room");
      if (qRoom) {
        setRoomInput(qRoom);
        setIsCallOpen(true);
      }
      try {
        const savedDone = JSON.parse(localStorage.getItem("vh_completed_videos") || "[]");
        if (Array.isArray(savedDone)) setCompletedVideoIds(savedDone);
        const savedWatch = Number(localStorage.getItem("vh_watch_sec") || "0");
        if (savedWatch > 0) setWatchedSecondsToday(savedWatch);
      } catch {}
    }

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
    refreshQuotaAndDownloads(token);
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
  }, [token, refreshQuotaAndDownloads]);

  useEffect(() => {
    const interval = setInterval(() => {
      if (themePref === "auto") applyTheme("auto");
    }, 60000);
    return () => clearInterval(interval);
  }, [themePref, applyTheme]);

  // Ensure simultaneous videos never play when modal opens
  useEffect(() => {
    if (activeVideo && typeof document !== "undefined") {
      document.querySelectorAll("video").forEach((v) => {
        if (v !== videoRef.current) v.pause();
      });
    }
    setCurrentTime(0);
    setDuration(0);
    setBufferedEnd(0);
    setIsPlaying(false);
    setIsBuffering(false);
    setCommentError("");
    setAutoplayCountdown(null);
    setReplyTargetId(null);
    setEditingCommentId(null);
  }, [activeVideo?._id]);

  useEffect(() => {
    if (autoplayCountdown === null) return;
    if (autoplayCountdown <= 0) {
      setAutoplayCountdown(null);
      if (activeVideo && videos.length > 1) {
        const idx = videos.findIndex((v) => v._id === activeVideo._id);
        const nextVid = videos[(idx + 1) % videos.length];
        if (nextVid) setActiveVideo(nextVid);
      }
      return;
    }
    const t = setTimeout(() => setAutoplayCountdown((c) => (c !== null ? c - 1 : null)), 1000);
    return () => clearTimeout(t);
  }, [autoplayCountdown, activeVideo, videos]);

  const bumpControlsActivity = useCallback(() => {
    setControlsVisible(true);
    if (hideControlsTimerRef.current) clearTimeout(hideControlsTimerRef.current);
    hideControlsTimerRef.current = setTimeout(() => {
      if (isPlaying) setControlsVisible(false);
    }, 3000);
  }, [isPlaying]);

  const togglePlayPause = useCallback(() => {
    const el = videoRef.current;
    if (!el) return;
    if (el.paused) el.play().catch(() => {});
    else el.pause();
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
    const clamped = Math.max(0, Math.min(1, val));
    const el = videoRef.current;
    setVolume(clamped);
    if (el) {
      el.volume = clamped;
      el.muted = clamped === 0;
      setIsMuted(clamped === 0);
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
    if (!document.fullscreenElement) box.requestFullscreen?.().catch(() => {});
    else document.exitFullscreen?.().catch(() => {});
  }, []);

  const handlePiP = async () => {
    const el = videoRef.current;
    if (!el) return;
    try {
      if (document.pictureInPictureElement) await document.exitPictureInPicture();
      else if (document.pictureInPictureEnabled && el.requestPictureInPicture) {
        await el.requestPictureInPicture();
      }
    } catch {}
  };

  useEffect(() => {
    if (!activeVideo || getEmbedUrl(activeVideo.videoUrl).type !== "video") return;
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      bumpControlsActivity();
      if (e.code === "Space" || e.key === "k" || e.key === "K") {
        e.preventDefault();
        togglePlayPause();
      } else if (e.shiftKey && e.key === "ArrowRight") {
        e.preventDefault();
        seekBySeconds(25);
      } else if (e.shiftKey && e.key === "ArrowLeft") {
        e.preventDefault();
        seekBySeconds(-25);
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        seekBySeconds(10);
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        seekBySeconds(-10);
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        handleVolumeChange(volume + 0.1);
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        handleVolumeChange(volume - 0.1);
      } else if (e.key === "m" || e.key === "M") {
        e.preventDefault();
        toggleMute();
      } else if (e.key === "t" || e.key === "T") {
        e.preventDefault();
        setTheaterMode((v) => !v);
      } else if (e.key === "c" || e.key === "C") {
        e.preventDefault();
        setCaptionsEnabled((v) => !v);
      } else if (e.key === "f" || e.key === "F") {
        e.preventDefault();
        handleFullscreen();
      } else if (e.key === "n" || e.key === "N") {
        e.preventDefault();
        setAutoplayCountdown(3);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    activeVideo,
    bumpControlsActivity,
    togglePlayPause,
    seekBySeconds,
    toggleMute,
    handleFullscreen,
    volume,
  ]);

  // Task 6: Call timer, speaking indicator & connection quality
  useEffect(() => {
    if (!inCall) {
      setCallSeconds(0);
      setIsSpeaking(false);
      return;
    }
    const timer = setInterval(() => setCallSeconds((s) => s + 1), 1000);

    let audioCtx: AudioContext | null = null;
    let levelTimer: ReturnType<typeof setInterval> | null = null;
    if (localStreamRef.current && localStreamRef.current.getAudioTracks().length > 0) {
      try {
        audioCtx = new AudioContext();
        const src = audioCtx.createMediaStreamSource(localStreamRef.current);
        const analyser = audioCtx.createAnalyser();
        analyser.fftSize = 256;
        src.connect(analyser);
        const buf = new Uint8Array(analyser.frequencyBinCount);
        levelTimer = setInterval(() => {
          analyser.getByteFrequencyData(buf);
          const avg = buf.reduce((a, b) => a + b, 0) / buf.length;
          setIsSpeaking(audioEnabled && avg > 18);
        }, 300);
      } catch {}
    }

    return () => {
      clearInterval(timer);
      if (levelTimer) clearInterval(levelTimer);
      audioCtx?.close().catch(() => {});
    };
  }, [inCall, audioEnabled]);

  useEffect(() => {
    if (localVideoRef.current && localStreamRef.current) {
      localVideoRef.current.srcObject = localStreamRef.current;
    }
  }, [inCall, videoEnabled, screenSharing]);

  const createPeerConnection = useCallback((peerSocketId: string, initiator: boolean) => {
    if (peerConnectionsRef.current[peerSocketId]) {
      return peerConnectionsRef.current[peerSocketId];
    }
    const pc = new RTCPeerConnection(RTC_CONFIG);
    peerConnectionsRef.current[peerSocketId] = pc;

    const activeStream = screenStreamRef.current || localStreamRef.current;
    if (activeStream) {
      activeStream.getTracks().forEach((track) => pc.addTrack(track, activeStream));
    }

    pc.oniceconnectionstatechange = () => {
      const st = pc.iceConnectionState;
      if (st === "connected" || st === "completed") setConnectionQuality("Good");
      else if (st === "checking") setConnectionQuality("Fair");
      else if (st === "disconnected" || st === "failed") {
        setConnectionQuality("Reconnecting");
        pc.restartIce?.();
      }
    };

    pc.onicecandidate = (ev) => {
      if (ev.candidate && socketRef.current) {
        socketRef.current.emit("call:signal", {
          targetSocketId: peerSocketId,
          signal: { type: "candidate", candidate: ev.candidate },
        });
      }
    };

    pc.ontrack = (ev) => {
      const stream = ev.streams[0];
      if (stream) setRemoteStreams((prev) => ({ ...prev, [peerSocketId]: stream }));
    };

    if (initiator) {
      pc.createOffer()
        .then((offer) => pc.setLocalDescription(offer))
        .then(() => {
          socketRef.current?.emit("call:signal", {
            targetSocketId: peerSocketId,
            signal: { type: "offer", sdp: pc.localDescription },
          });
        })
        .catch(() => {});
    }

    return pc;
  }, []);

  const cleanupCall = useCallback(() => {
    if (recorderRef.current && recorderRef.current.state !== "inactive") recorderRef.current.stop();
    Object.values(peerConnectionsRef.current).forEach((pc) => pc.close());
    peerConnectionsRef.current = {};
    setRemoteStreams({});
    localStreamRef.current?.getTracks().forEach((t) => t.stop());
    localStreamRef.current = null;
    screenStreamRef.current?.getTracks().forEach((t) => t.stop());
    screenStreamRef.current = null;
    if (socketRef.current) {
      socketRef.current.emit("call:leave");
      socketRef.current.disconnect();
      socketRef.current = null;
    }
    setInCall(false);
    setRoomState(null);
    setSelfSocketId("");
    setScreenSharing(false);
    setHandRaised(false);
    setIsRecording(false);
  }, []);

  useEffect(() => () => cleanupCall(), [cleanupCall]);

  const joinVideoCall = async (overrideRoomId?: string) => {
    const targetRoom = String(overrideRoomId ?? roomInput).trim();
    if (!targetRoom) {
      setCallError("Enter a valid Room ID or Meeting Link.");
      return;
    }
    setCallError("");
    setCallChatList([]);

    let mediaStream: MediaStream | null = null;
    try {
      mediaStream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true },
        video: { facingMode: cameraFacing },
      });
      localStreamRef.current = mediaStream;
      setAudioEnabled(true);
      setVideoEnabled(true);
    } catch {
      setAudioEnabled(false);
      setVideoEnabled(false);
    }

    const sock = io(API_BASE, { transports: ["websocket", "polling"], reconnection: true });
    socketRef.current = sock;

    sock.on("disconnect", () => setConnectionQuality("Reconnecting"));
    sock.on("connect", () => setConnectionQuality("Good"));

    sock.on(
      "call:joined",
      (data: {
        selfSocketId: string;
        existingPeers: CallParticipant[];
        roomState: CallRoomState;
      }) => {
        setSelfSocketId(data.selfSocketId);
        setRoomState(data.roomState);
        setInCall(true);
        data.existingPeers.forEach((peer) => createPeerConnection(peer.socketId, true));
      }
    );

    sock.on("call:peer-joined", (data: { peer: CallParticipant; roomState: CallRoomState }) => {
      setRoomState(data.roomState);
      createPeerConnection(data.peer.socketId, false);
    });

    sock.on("call:signal", async ({ fromSocketId, signal }) => {
      const pc = createPeerConnection(fromSocketId, false);
      if (signal.type === "offer") {
        await pc.setRemoteDescription(new RTCSessionDescription(signal.sdp));
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        sock.emit("call:signal", {
          targetSocketId: fromSocketId,
          signal: { type: "answer", sdp: pc.localDescription },
        });
      } else if (signal.type === "answer") {
        await pc.setRemoteDescription(new RTCSessionDescription(signal.sdp));
      } else if (signal.type === "candidate" && signal.candidate) {
        try {
          await pc.addIceCandidate(new RTCIceCandidate(signal.candidate));
        } catch {}
      }
    });

    sock.on("call:peer-left", ({ socketId: leftId }: { socketId: string }) => {
      if (peerConnectionsRef.current[leftId]) {
        peerConnectionsRef.current[leftId].close();
        delete peerConnectionsRef.current[leftId];
      }
      setRemoteStreams((prev) => {
        const copy = { ...prev };
        delete copy[leftId];
        return copy;
      });
    });

    sock.on("call:room-updated", (st: CallRoomState) => setRoomState(st));
    sock.on("call:chat", (msg: CallChatMessage) => setCallChatList((prev) => [...prev, msg]));
    sock.on("call:force-mute", () => {
      localStreamRef.current?.getAudioTracks().forEach((t) => {
        t.enabled = false;
      });
      setAudioEnabled(false);
    });
    sock.on("call:kicked", () => {
      setCallError("You were removed from the meeting by the host.");
      cleanupCall();
    });
    sock.on("call:error", ({ message }: { message: string }) => setCallError(message));

    sock.emit("call:join", {
      roomId: targetRoom,
      userName: user?.name || user?.channelName || "Guest",
      audioEnabled: Boolean(mediaStream),
      videoEnabled: Boolean(mediaStream),
    });
  };

  const toggleCallAudio = () => {
    const next = !audioEnabled;
    localStreamRef.current?.getAudioTracks().forEach((t) => {
      t.enabled = next;
    });
    setAudioEnabled(next);
    socketRef.current?.emit("call:media-state", { audioEnabled: next });
  };

  const toggleCallVideo = () => {
    const next = !videoEnabled;
    localStreamRef.current?.getVideoTracks().forEach((t) => {
      t.enabled = next;
    });
    setVideoEnabled(next);
    socketRef.current?.emit("call:media-state", { videoEnabled: next });
  };

  const switchCameraFacing = async () => {
    const nextFacing = cameraFacing === "user" ? "environment" : "user";
    setCameraFacing(nextFacing);
    try {
      const nextCam = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: nextFacing },
        audio: false,
      });
      const newTrack = nextCam.getVideoTracks()[0];
      if (newTrack && localStreamRef.current) {
        const oldTrack = localStreamRef.current.getVideoTracks()[0];
        if (oldTrack) {
          localStreamRef.current.removeTrack(oldTrack);
          oldTrack.stop();
        }
        localStreamRef.current.addTrack(newTrack);
        Object.values(peerConnectionsRef.current).forEach((pc) => {
          const sender = pc.getSenders().find((s) => s.track?.kind === "video");
          sender?.replaceTrack(newTrack).catch(() => {});
        });
        if (localVideoRef.current) localVideoRef.current.srcObject = localStreamRef.current;
      }
    } catch {}
  };

  const stopScreenShare = () => {
    screenStreamRef.current?.getTracks().forEach((t) => t.stop());
    screenStreamRef.current = null;
    const camTrack = localStreamRef.current?.getVideoTracks()[0] || null;
    Object.values(peerConnectionsRef.current).forEach((pc) => {
      const sender = pc.getSenders().find((s) => s.track?.kind === "video");
      sender?.replaceTrack(camTrack).catch(() => {});
    });
    if (localVideoRef.current && localStreamRef.current) {
      localVideoRef.current.srcObject = localStreamRef.current;
    }
    setScreenSharing(false);
    socketRef.current?.emit("call:media-state", { screenSharing: false });
  };

  const toggleScreenShare = async () => {
    if (!screenSharing) {
      try {
        const disp = await navigator.mediaDevices.getDisplayMedia({ video: true });
        screenStreamRef.current = disp;
        const track = disp.getVideoTracks()[0];
        Object.values(peerConnectionsRef.current).forEach((pc) => {
          const sender = pc.getSenders().find((s) => s.track?.kind === "video");
          sender?.replaceTrack(track).catch(() => {});
        });
        if (localVideoRef.current) localVideoRef.current.srcObject = disp;
        setScreenSharing(true);
        socketRef.current?.emit("call:media-state", { screenSharing: true });
        track.onended = () => stopScreenShare();
      } catch {}
    } else {
      stopScreenShare();
    }
  };

  const toggleRaiseHand = () => {
    const next = !handRaised;
    setHandRaised(next);
    socketRef.current?.emit("call:media-state", { handRaised: next });
  };

  const toggleLocalRecording = () => {
    if (!isRecording) {
      const stream = screenStreamRef.current || localStreamRef.current;
      if (!stream || typeof MediaRecorder === "undefined") return;
      recordedChunksRef.current = [];
      const mr = new MediaRecorder(stream);
      mr.ondataavailable = (e) => {
        if (e.data.size > 0) recordedChunksRef.current.push(e.data);
      };
      mr.onstop = () => {
        const blob = new Blob(recordedChunksRef.current, { type: "video/webm" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `videohub-call-${Date.now()}.webm`;
        a.click();
        URL.revokeObjectURL(url);
      };
      mr.start();
      recorderRef.current = mr;
      setIsRecording(true);
    } else {
      recorderRef.current?.stop();
      setIsRecording(false);
    }
  };

  const sendCallChat = (textToSend?: string, fileMeta?: CallChatMessage["fileMeta"]) => {
    const finalMsg = (textToSend ?? callChatInput).trim();
    if (!finalMsg && !fileMeta) return;
    socketRef.current?.emit("call:chat", { message: finalMsg, fileMeta: fileMeta || null });
    if (!textToSend) setCallChatInput("");
  };

  const handleCallFilePick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 1024 * 1024) {
      setCallError("Max file size for in-call share is 1 MB.");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      sendCallChat(`Shared file: ${file.name}`, {
        name: file.name,
        sizeKb: Math.max(1, Math.round(file.size / 1024)),
        dataUrl: typeof reader.result === "string" ? reader.result : undefined,
      });
    };
    reader.readAsDataURL(file);
  };

  const copyMeetingLink = () => {
    if (typeof window === "undefined") return;
    const url = `${window.location.origin}${window.location.pathname}?room=${encodeURIComponent(
      roomInput.trim()
    )}`;
    navigator.clipboard?.writeText(url).catch(() => {});
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 2000);
  };

  // Auth, Theme, Videos, Subscriptions, Downloads & Comments handlers
  const handleSelectTheme = async (nextPref: "auto" | "light" | "dark") => {
    applyTheme(nextPref);
    if (token) {
      try {
        const res = await fetch(`${API_BASE}/api/auth/preferences`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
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

      const qs = params.toString();
      const res = await fetch(`${API_BASE}/api/videos${qs ? `?${qs}` : ""}`);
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
    const timer = setTimeout(() => loadVideos(), 200);
    return () => clearTimeout(timer);
  }, [loadVideos]);

  const completeLoginSession = (authToken: string, profile: UserProfile) => {
    setToken(authToken);
    setUser(profile);
    setPhoneInput(profile.phone || "");
    localStorage.setItem("vh_token", authToken);
    localStorage.setItem("vh_user", JSON.stringify(profile));
    if (profile.preferredTheme) applyTheme(profile.preferredTheme);
    setOtpChallenge(null);
    setOtpCode("");
    setOtpInfoMsg("");
    setIsAuthOpen(false);
  };

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthSubmitting(true);
    setAuthError("");
    setOtpInfoMsg("");
    try {
      const endpoint = authMode === "login" ? "/api/auth/login" : "/api/auth/register";
      const res = await fetch(`${API_BASE}${endpoint}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...authForm, deviceId: getOrCreateDeviceId() }),
      });
      const data = await res.json();
      if (!res.ok && res.status !== 202) throw new Error(data.message || "Authentication failed");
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
        body: JSON.stringify({ challengeId: otpChallenge.challengeId, otp: otpCode.trim() }),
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
        prev ? { ...prev, channel: data.channel || prev.channel, devOtp: data.devOtp } : null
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
        fetch(`${API_BASE}/api/auth/security-activity`, { headers: { Authorization: `Bearer ${token}` } }),
        fetch(`${API_BASE}/api/downloads/history`, { headers: { Authorization: `Bearer ${token}` } }),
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
    try {
      const res = await fetch(`${API_BASE}/api/auth/preferences`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ phone: phoneInput, trustedDeviceDays: trustedDaysInput }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || "Failed to update security settings");
      if (data.user) {
        setUser(data.user);
        localStorage.setItem("vh_user", JSON.stringify(data.user));
      }
      setSecurityMsg(`Updated mobile number & trusted device window (${trustedDaysInput} days).`);
    } catch (err: unknown) {
      setSecurityMsg(err instanceof Error ? err.message : "Failed to update security settings");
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
        setSecurityMsg("Trusted device revoked.");
      }
    } catch {}
  };

  const getCyclePrice = (basePrice: number) => {
    if (basePrice === 0) return 0;
    if (billingCycle === "quarterly") return Math.round(basePrice * 3 * 0.9);
    if (billingCycle === "yearly") return Math.round(basePrice * 12 * 0.8);
    return basePrice;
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
        if (res.ok && Array.isArray(data.invoices)) setInvoices(data.invoices);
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
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ planId: plan.id, billingCycle }),
      });
      const orderData = await orderRes.json();
      if (!orderRes.ok) throw new Error(orderData.message || "Could not create order");

      const verifyOnBackend = async (verifyPayload: Record<string, unknown>) => {
        const vRes = await fetch(`${API_BASE}/api/subscriptions/verify-payment`, {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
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
        if (vData.subscription) setInvoices((prev) => [vData.subscription, ...prev]);
        refreshQuotaAndDownloads(token);
        setBillingMsg(vData.message || `${plan.name} (${billingCycle}) plan activated!`);
      };

      if (orderData.mode === "razorpay" && orderData.razorpayKeyId) {
        const loaded = await ensureRazorpayScript();
        if (loaded && window.Razorpay) {
          const rzpInstance = new window.Razorpay({
            key: orderData.razorpayKeyId,
            amount: orderData.amountPaise,
            currency: orderData.currency || "INR",
            name: "VideoHub",
            description: `${plan.name} (${billingCycle}) Subscription`,
            order_id: orderData.orderId,
            prefill: { name: user.name, email: user.email, contact: user.phone || "" },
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
                  razorpay_payment_id: resp.razorpay_payment_id,
                  razorpayPaymentId: resp.razorpay_payment_id,
                  razorpaySignature: resp.razorpay_signature,
                });
              } catch (e: unknown) {
                setBillingMsg(e instanceof Error ? e.message : "Verification error");
              } finally {
                setPurchasingPlan(null);
              }
            },
            modal: { ondismiss: () => setPurchasingPlan(null) },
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

  const handleCancelSubscription = async () => {
    if (!user || !token) return;
    try {
      const res = await fetch(`${API_BASE}/api/subscriptions/cancel`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (res.ok && data.user) {
        setUser(data.user);
        localStorage.setItem("vh_user", JSON.stringify(data.user));
        setBillingMsg(data.message || "Subscription cancelled; reverted to Free plan.");
        refreshQuotaAndDownloads(token);
      }
    } catch {
      setBillingMsg("Could not cancel subscription.");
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
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          deviceId: getOrCreateDeviceId(),
          requireTrustedDevice: restrictDownloadsToTrusted,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        if (data.quota) setDownloadQuota(data.quota);
        setDownloadBanner({
          type: "error",
          text: data.message || "Daily download quota exceeded.",
          showUpgrade: res.status === 403 && data.code !== "UNTRUSTED_DEVICE",
        });
        return;
      }
      if (data.quota) setDownloadQuota(data.quota);
      refreshQuotaAndDownloads(token);
      setDownloadBanner({
        type: "success",
        text: `Download authorized (${data.quota?.remaining ?? 0} remaining today).`,
      });
      if (data.downloadUrl) window.open(data.downloadUrl, "_blank", "noopener,noreferrer");
    } catch {
      setDownloadBanner({ type: "error", text: "Could not process download request." });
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
    if (
      activeNav === "mine" ||
      activeNav === "liked" ||
      activeNav === "downloads" ||
      activeNav === "moderation"
    ) {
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
      isPremium: false,
      fileSizeMb: 48,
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
      isPremium: Boolean(video.isPremium),
      fileSizeMb: video.fileSizeMb || 48,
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
      const url = editingVideoId ? `${API_BASE}/api/videos/${editingVideoId}` : `${API_BASE}/api/videos`;
      const method = editingVideoId ? "PUT" : "POST";
      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify(formData),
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
    const plan = user?.subscriptionPlan || "free";
    const maxMins = WATCH_LIMIT_MINUTES[plan] ?? 60;
    if (watchedSecondsToday >= maxMins * 60) {
      openPlansModal("plans");
      setBillingMsg(`Daily watch-time limit (${maxMins} mins) reached for ${plan.toUpperCase()} plan.`);
      return;
    }
    if (video.isPremium && (!user || plan === "free")) {
      openPlansModal("plans");
      setBillingMsg("This is a Premium video. Upgrade to Bronze, Silver, or Gold to unlock.");
      return;
    }
    setSelectedQuality(plan === "free" ? "480p SD" : plan === "bronze" ? "720p HD" : "1080p HD");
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

  const handleTranslateComment = async (keyId: string, text: string, currentLang?: string) => {
    if (translatedMap[keyId]) {
      setTranslatedMap((prev) => {
        const copy = { ...prev };
        delete copy[keyId];
        return copy;
      });
      return;
    }
    setTranslatingId(keyId);
    try {
      const targetLang = currentLang === "Hindi" ? "English" : "Hindi";
      const res = await fetch(`${API_BASE}/api/videos/translate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text, targetLang }),
      });
      const data = await res.json();
      if (res.ok && data.translatedText) {
        setTranslatedMap((prev) => ({ ...prev, [keyId]: data.translatedText }));
      }
    } catch {
      setTranslatedMap((prev) => ({ ...prev, [keyId]: `[Translated] ${text}` }));
    } finally {
      setTranslatingId(null);
    }
  };

  const handleResolveFlagged = async (
    videoId: string,
    commentId: string,
    action: "dismiss" | "remove"
  ) => {
    if (!token) return;
    try {
      const res = await fetch(`${API_BASE}/api/videos/moderation/${videoId}/${commentId}/resolve`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ action }),
      });
      if (res.ok) {
        setFlaggedComments((prev) => prev.filter((item) => item.commentId !== commentId));
      }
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
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          message: commentText.trim(),
          language: commentLang,
          location: commentLocation,
          captchaToken: captchaInput,
          captchaExpected: captchaPrompt?.ans || "",
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        if (data.requireCaptcha) {
          const a = Math.floor(2 + Math.random() * 8);
          const b = Math.floor(2 + Math.random() * 8);
          setCaptchaPrompt({ q: `${a} + ${b} = ?`, ans: String(a + b) });
          setCaptchaInput("");
        }
        setCommentError(data.message || "Comment blocked by moderation filter.");
        return;
      }
      setActiveVideo(data);
      setVideos((prev) => prev.map((v) => (v._id === data._id ? data : v)));
      setCommentText("");
      setCaptchaPrompt(null);
      setCaptchaInput("");
    } catch {
      setCommentError("Could not post comment.");
    } finally {
      setPostingComment(false);
    }
  };

  const handleReactComment = async (commentId: string | undefined, reaction: "like" | "dislike") => {
    if (!activeVideo || !commentId || !token) return;
    try {
      const res = await fetch(
        `${API_BASE}/api/videos/${activeVideo._id}/comments/${encodeURIComponent(commentId)}/react`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
          body: JSON.stringify({ reaction }),
        }
      );
      if (!res.ok) return;
      const updated: VideoItem = await res.json();
      setActiveVideo(updated);
      setVideos((prev) => prev.map((v) => (v._id === updated._id ? updated : v)));
    } catch {}
  };

  const handleReplyComment = async (e: React.FormEvent, commentId: string | undefined) => {
    e.preventDefault();
    if (!activeVideo || !commentId || !token || !replyText.trim()) return;
    try {
      const res = await fetch(
        `${API_BASE}/api/videos/${activeVideo._id}/comments/${encodeURIComponent(commentId)}/replies`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
          body: JSON.stringify({ message: replyText.trim(), location: commentLocation }),
        }
      );
      if (!res.ok) return;
      const updated: VideoItem = await res.json();
      setActiveVideo(updated);
      setVideos((prev) => prev.map((v) => (v._id === updated._id ? updated : v)));
      setReplyText("");
      setReplyTargetId(null);
    } catch {}
  };

  const handleEditCommentSave = async (e: React.FormEvent, commentId: string | undefined) => {
    e.preventDefault();
    if (!activeVideo || !commentId || !token || !editingCommentText.trim()) return;
    try {
      const res = await fetch(
        `${API_BASE}/api/videos/${activeVideo._id}/comments/${encodeURIComponent(commentId)}`,
        {
          method: "PUT",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
          body: JSON.stringify({
            message: editingCommentText.trim(),
            expectedEditedAt: editingCommentBaseTs,
          }),
        }
      );
      const data = await res.json();
      if (!res.ok) {
        setCommentError(data.message || "Could not edit comment.");
        return;
      }
      setActiveVideo(data);
      setVideos((prev) => prev.map((v) => (v._id === data._id ? data : v)));
      setEditingCommentId(null);
      setEditingCommentText("");
      setEditingCommentBaseTs(null);
    } catch {}
  };

  const handleReportComment = async (commentId: string | undefined, reason: string) => {
    if (!activeVideo || !commentId || !token) return;
    try {
      const res = await fetch(
        `${API_BASE}/api/videos/${activeVideo._id}/comments/${encodeURIComponent(commentId)}/report`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
          body: JSON.stringify({ reason }),
        }
      );
      const data = await res.json();
      if (res.ok && data.video) {
        setActiveVideo(data.video);
        setCommentError(data.message || "Flagged for review.");
        refreshQuotaAndDownloads(token);
      } else if (data.message) {
        setCommentError(data.message);
      }
    } catch {}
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

  const sortedComments = useMemo(() => {
    const list = [...(activeVideo?.comments || [])];
    if (commentSort === "oldest") return list.reverse();
    if (commentSort === "liked") {
      return list.sort((a, b) => (b.likes?.length || 0) - (a.likes?.length || 0));
    }
    if (commentSort === "relevant") {
      return list.sort(
        (a, b) =>
          (b.likes?.length || 0) +
          (b.replies?.length || 0) -
          ((a.likes?.length || 0) + (a.replies?.length || 0))
      );
    }
    return list;
  }, [activeVideo?.comments, commentSort]);

  const isOwnerOf = (video: VideoItem) => Boolean(user && video.owner && video.owner === user.id);
  const canDeleteComment = (video: VideoItem, c: CommentItem) =>
    Boolean(user && ((c.userId && c.userId === user.id) || (video.owner && video.owner === user.id)));
  const hasLiked = (video: VideoItem) => Boolean(user && video.likedBy?.includes(user.id));

  const isLight = resolvedTheme === "light";
  const currentPlan = user?.subscriptionPlan || "free";
  const selfParticipant = roomState?.participants.find((p) => p.socketId === selfSocketId);
  const canModerateCall = Boolean(selfParticipant?.isHost || selfParticipant?.isCoHost);
  const resumeStorageKey = activeVideo ? `vh_pos_${activeVideo._id}` : "";

  return (
    <div
      className={`min-h-screen transition-colors duration-200 ${
        isLight ? "bg-slate-50 text-slate-900" : "bg-zinc-950 text-zinc-100"
      }`}
    >
      <header
        className={`sticky top-0 z-30 border-b backdrop-blur-md ${
          isLight ? "border-slate-200 bg-white/90" : "border-zinc-800/90 bg-zinc-950/90"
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
              onClick={() => setIsCallOpen(true)}
              className={`flex items-center gap-1.5 rounded-full border px-3 py-2 text-xs font-semibold transition ${
                isLight
                  ? "border-sky-300 bg-sky-50 text-sky-800 hover:bg-sky-100"
                  : "border-sky-500/40 bg-sky-500/10 text-sky-300 hover:bg-sky-500/20"
              }`}
            >
              <Video className="h-3.5 w-3.5 text-sky-400" />
              <span className="hidden sm:inline">Video Call</span>
            </button>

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
                      { id: "downloads", label: `Downloads (${downloadAuditLogs.length})` },
                      { id: "moderation", label: `Moderation Queue (${flaggedComments.length})` },
                    ]
                  : []),
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() =>
                  setActiveNav(
                    tab.id as
                      | "home"
                      | "trending"
                      | "mine"
                      | "liked"
                      | "downloads"
                      | "moderation"
                  )
                }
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

        {activeNav === "moderation" && user ? (
          <div
            className={`rounded-2xl border p-5 ${
              isLight ? "border-slate-200 bg-white" : "border-zinc-800 bg-zinc-900/60"
            }`}
          >
            <h2 className="mb-1 text-lg font-bold">Administrator Comment Moderation Queue</h2>
            <p className="mb-4 text-xs text-zinc-500">
              Flagged comments are held here for review rather than auto-deleted on dislikes.
            </p>
            {flaggedComments.length === 0 ? (
              <p className="text-xs text-zinc-500">No flagged comments pending review.</p>
            ) : (
              <div className="space-y-3">
                {flaggedComments.map((item) => (
                  <div
                    key={item.commentId}
                    className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border p-3.5 text-xs ${
                      isLight ? "border-slate-200 bg-slate-50" : "border-zinc-800 bg-zinc-950/70"
                    }`}
                  >
                    <div>
                      <p className="font-bold">
                        {item.author} on <span className="text-rose-400">{item.videoTitle}</span>
                      </p>
                      <p className="mt-1 text-sm">{item.message}</p>
                      <p className="mt-1 text-zinc-500">
                        Reports: {item.reports.map((r) => r.reason).join(", ") || "Flagged"} •{" "}
                        {formatTimeAgo(item.createdAt)}
                      </p>
                    </div>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => handleResolveFlagged(item.videoId, item.commentId, "dismiss")}
                        className="rounded-lg bg-emerald-600 px-3 py-1.5 font-semibold text-white hover:bg-emerald-500"
                      >
                        Approve / Dismiss
                      </button>
                      <button
                        type="button"
                        onClick={() => handleResolveFlagged(item.videoId, item.commentId, "remove")}
                        className="rounded-lg bg-rose-600 px-3 py-1.5 font-semibold text-white hover:bg-rose-500"
                      >
                        Remove Comment
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        ) : activeNav === "downloads" && user ? (
          <div
            className={`rounded-2xl border p-5 ${
              isLight ? "border-slate-200 bg-white" : "border-zinc-800 bg-zinc-900/60"
            }`}
          >
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-lg font-bold">My Controlled Downloads & Quota</h2>
                <p className="text-xs text-zinc-500">
                  Plan: <strong className="uppercase text-amber-400">{currentPlan}</strong> • Remaining
                  Today:{" "}
                  <strong>
                    {downloadQuota ? `${downloadQuota.remaining}/${downloadQuota.dailyLimit}` : "Loading..."}
                  </strong>
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <label className="flex cursor-pointer items-center gap-1.5 text-xs">
                  <input
                    type="checkbox"
                    checked={restrictDownloadsToTrusted}
                    onChange={(e) => setRestrictDownloadsToTrusted(e.target.checked)}
                    className="rounded accent-rose-600"
                  />
                  <span>Trusted Devices Only</span>
                </label>
                <button
                  type="button"
                  onClick={() => openPlansModal("plans")}
                  className="rounded-xl bg-rose-600 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-500"
                >
                  Manage Plan
                </button>
              </div>
            </div>

            {downloadAuditLogs.length === 0 ? (
              <p className="text-xs text-zinc-500">No video downloads recorded yet.</p>
            ) : (
              <div className="space-y-2.5">
                {downloadAuditLogs.map((log) => (
                  <div
                    key={log._id}
                    className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border p-3 text-xs ${
                      isLight ? "border-slate-200 bg-slate-50" : "border-zinc-800 bg-zinc-950/70"
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <img
                        src={
                          log.videoId?.thumbnailUrl ||
                          "https://images.unsplash.com/photo-1611162617474-5b21e879e113?w=400&q=80"
                        }
                        alt={log.videoTitle}
                        className="h-12 w-20 rounded-lg object-cover bg-zinc-800"
                      />
                      <div>
                        <p className="font-bold">
                          {log.videoTitle}{" "}
                          <span
                            className={
                              log.status === "allowed"
                                ? "ml-1 rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] text-emerald-400"
                                : "ml-1 rounded bg-rose-500/15 px-1.5 py-0.5 text-[10px] text-rose-400"
                            }
                          >
                            {log.status.toUpperCase()}
                          </span>
                        </p>
                        <p className="mt-0.5 text-zinc-500">
                          Size: {log.fileSizeMb || 48} MB • Plan: {log.planAtDownload.toUpperCase()} •
                          Device: {log.device || "Browser"} • IP: {log.ip || "N/A"} •{" "}
                          {formatTimeAgo(log.createdAt)}
                        </p>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        ) : loading ? (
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
            {videos.map((video) => {
              const isDone = completedVideoIds.includes(video._id);
              return (
                <article
                  key={video._id}
                  onClick={() => handleOpenVideo(video)}
                  className={`group cursor-pointer overflow-hidden rounded-2xl border transition hover:-translate-y-0.5 ${
                    isLight
                      ? "border-slate-200 bg-white hover:border-slate-300 hover:shadow-md"
                      : "border-zinc-800/80 bg-zinc-900/50 hover:border-zinc-700 hover:bg-zinc-900"
                  }`}
                >
                  <div
                    className={`relative aspect-video w-full overflow-hidden ${
                      isLight ? "bg-slate-200" : "bg-zinc-900"
                    }`}
                  >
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
                    {video.isPremium && (
                      <span className="absolute left-2 top-2 rounded bg-amber-500 px-2 py-0.5 text-[10px] font-bold text-zinc-950">
                        PRO
                      </span>
                    )}
                    {isDone && (
                      <span className="absolute right-2 top-2 rounded bg-emerald-600 px-2 py-0.5 text-[10px] font-bold text-white">
                        Watched
                      </span>
                    )}
                  </div>

                  <div className="p-3.5">
                    <h2 className="line-clamp-2 text-sm font-bold leading-snug group-hover:text-rose-500">
                      {video.title}
                    </h2>
                    <p
                      className={`mt-1.5 text-xs font-medium ${
                        isLight ? "text-slate-600" : "text-zinc-400"
                      }`}
                    >
                      {video.channelName}
                    </p>
                    <p className={`mt-0.5 text-xs ${isLight ? "text-slate-500" : "text-zinc-500"}`}>
                      {video.views} views • {video.likes} likes • {formatTimeAgo(video.createdAt)}
                    </p>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </main>

      {/* Task 6: Real-Time Video Call Studio Modal */}
      {isCallOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-black/85 p-4 backdrop-blur-xs">
          <div className="my-auto max-h-[94vh] w-full max-w-5xl overflow-y-auto rounded-2xl border border-zinc-800 bg-zinc-900 p-5 text-zinc-100 shadow-2xl">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="flex items-center gap-2 text-lg font-bold">
                  <Video className="h-5 w-5 text-sky-400" />
                  <span>VideoHub Real-Time Video Call Room</span>
                </h2>
                <p className="flex flex-wrap items-center gap-2 text-xs text-zinc-400">
                  {inCall ? (
                    <>
                      <span>
                        Room: {roomState?.roomId} • Duration: {formatDuration(callSeconds)} •
                        Participants: {roomState?.participants.length || 1}
                      </span>
                      <span
                        className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                          connectionQuality === "Good"
                            ? "bg-emerald-500/20 text-emerald-300"
                            : "bg-amber-500/20 text-amber-300"
                        }`}
                      >
                        <Wifi className="h-3 w-3" />
                        {connectionQuality}
                      </span>
                    </>
                  ) : (
                    "Create or join a 1-to-1 or group WebRTC meeting room"
                  )}
                </p>
              </div>

              <div className="flex items-center gap-2">
                {inCall && (
                  <button
                    type="button"
                    onClick={copyMeetingLink}
                    className="flex items-center gap-1 rounded-lg border border-zinc-700 bg-zinc-800 px-3 py-1.5 text-xs font-medium hover:bg-zinc-700"
                  >
                    <Copy className="h-3.5 w-3.5" />
                    <span>{copiedLink ? "Copied Link" : "Copy Link"}</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    if (inCall) cleanupCall();
                    setIsCallOpen(false);
                  }}
                  className="rounded-lg px-2.5 py-1 text-xs text-zinc-400 hover:bg-zinc-800 hover:text-white"
                >
                  Close
                </button>
              </div>
            </div>

            {callError && (
              <div className="mb-3 rounded-xl border border-rose-500/40 bg-rose-500/10 px-3.5 py-2 text-xs text-rose-400">
                {callError}
              </div>
            )}

            {!inCall ? (
              <div className="rounded-2xl border border-zinc-800 bg-zinc-950/70 p-6">
                <label className="mb-1.5 block text-xs font-semibold text-zinc-400">
                  Meeting Room ID
                </label>
                <div className="flex flex-col gap-3 sm:flex-row">
                  <input
                    type="text"
                    value={roomInput}
                    onChange={(e) => setRoomInput(e.target.value)}
                    placeholder="e.g., team-sync-room"
                    className="flex-1 rounded-xl border border-zinc-700 bg-zinc-900 px-4 py-2.5 text-sm focus:border-sky-500 focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setRoomInput(`room-${Math.random().toString(36).slice(2, 8)}`)}
                    className="rounded-xl border border-zinc-700 bg-zinc-800 px-4 py-2.5 text-xs font-semibold hover:bg-zinc-700"
                  >
                    Generate ID
                  </button>
                  <button
                    type="button"
                    onClick={() => joinVideoCall()}
                    className="rounded-xl bg-sky-600 px-6 py-2.5 text-sm font-semibold text-white hover:bg-sky-500"
                  >
                    Join Call
                  </button>
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
                <div className="space-y-3 lg:col-span-2">
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div
                      className={`relative overflow-hidden rounded-xl border bg-zinc-950 ${
                        isSpeaking
                          ? "border-emerald-400 ring-2 ring-emerald-400/40"
                          : "border-sky-500/40"
                      }`}
                    >
                      <video
                        ref={localVideoRef}
                        autoPlay
                        playsInline
                        muted
                        className="aspect-video w-full object-cover bg-black"
                      />
                      <div className="absolute bottom-2 left-2 flex items-center gap-1.5 rounded-lg bg-black/75 px-2.5 py-1 text-[11px] font-medium text-white">
                        <span>{user?.name || "You"} (You)</span>
                        {isSpeaking && (
                          <span className="rounded bg-emerald-500/30 px-1 text-emerald-300">
                            Speaking
                          </span>
                        )}
                        {selfParticipant?.isHost && (
                          <span className="rounded bg-amber-500/20 px-1 text-amber-300">Host</span>
                        )}
                        {selfParticipant?.isCoHost && (
                          <span className="rounded bg-sky-500/20 px-1 text-sky-300">Co-Host</span>
                        )}
                        {handRaised && <span>✋</span>}
                      </div>
                    </div>

                    {Object.entries(remoteStreams).map(([peerId, stream]) => {
                      const meta = roomState?.participants.find((p) => p.socketId === peerId);
                      return (
                        <RemotePeerTile
                          key={peerId}
                          peerId={peerId}
                          name={meta?.name || "Participant"}
                          stream={stream}
                          meta={meta}
                        />
                      );
                    })}
                  </div>

                  <div className="flex flex-wrap items-center justify-center gap-2 rounded-2xl border border-zinc-800 bg-zinc-950/90 p-3">
                    <button
                      type="button"
                      onClick={toggleCallAudio}
                      className={`flex items-center gap-1 rounded-xl px-3 py-2 text-xs font-semibold ${
                        audioEnabled ? "bg-zinc-800 text-white hover:bg-zinc-700" : "bg-rose-600 text-white"
                      }`}
                    >
                      {audioEnabled ? <Mic className="h-4 w-4" /> : <MicOff className="h-4 w-4" />}
                      <span>{audioEnabled ? "Mute" : "Unmute"}</span>
                    </button>

                    <button
                      type="button"
                      onClick={toggleCallVideo}
                      className={`flex items-center gap-1 rounded-xl px-3 py-2 text-xs font-semibold ${
                        videoEnabled ? "bg-zinc-800 text-white hover:bg-zinc-700" : "bg-rose-600 text-white"
                      }`}
                    >
                      {videoEnabled ? <Video className="h-4 w-4" /> : <VideoOff className="h-4 w-4" />}
                      <span>{videoEnabled ? "Cam Off" : "Cam On"}</span>
                    </button>

                    <button
                      type="button"
                      onClick={switchCameraFacing}
                      className="flex items-center gap-1 rounded-xl bg-zinc-800 px-3 py-2 text-xs font-semibold hover:bg-zinc-700"
                    >
                      <SwitchCamera className="h-4 w-4 text-sky-400" />
                      <span>Flip</span>
                    </button>

                    <button
                      type="button"
                      onClick={toggleScreenShare}
                      className={`flex items-center gap-1 rounded-xl px-3 py-2 text-xs font-semibold ${
                        screenSharing ? "bg-emerald-600 text-white" : "bg-zinc-800 hover:bg-zinc-700"
                      }`}
                    >
                      <ScreenShare className="h-4 w-4" />
                      <span>{screenSharing ? "Stop Share" : "Share Screen"}</span>
                    </button>

                    <button
                      type="button"
                      onClick={toggleRaiseHand}
                      className={`flex items-center gap-1 rounded-xl px-3 py-2 text-xs font-semibold ${
                        handRaised ? "bg-amber-500 text-zinc-950" : "bg-zinc-800 hover:bg-zinc-700"
                      }`}
                    >
                      <Hand className="h-4 w-4" />
                      <span>{handRaised ? "Lower" : "Raise"}</span>
                    </button>

                    <button
                      type="button"
                      onClick={toggleLocalRecording}
                      className={`flex items-center gap-1 rounded-xl px-3 py-2 text-xs font-semibold ${
                        isRecording ? "bg-rose-600 text-white animate-pulse" : "bg-zinc-800 hover:bg-zinc-700"
                      }`}
                    >
                      <Disc className="h-4 w-4" />
                      <span>{isRecording ? "Stop Rec" : "Record"}</span>
                    </button>

                    <button
                      type="button"
                      onClick={cleanupCall}
                      className="flex items-center gap-1 rounded-xl bg-rose-600 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-500"
                    >
                      <PhoneOff className="h-4 w-4" />
                      <span>Leave</span>
                    </button>
                  </div>

                  {canModerateCall && roomState && (
                    <div className="rounded-xl border border-amber-500/30 bg-amber-500/5 p-3 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-semibold text-amber-300">Host Moderation Controls</span>
                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            onClick={() => socketRef.current?.emit("call:moderate", { action: "toggle-lock" })}
                            className="flex items-center gap-1 rounded-lg border border-zinc-700 bg-zinc-900 px-2.5 py-1 hover:bg-zinc-800"
                          >
                            {roomState.locked ? (
                              <Lock className="h-3.5 w-3.5 text-rose-400" />
                            ) : (
                              <Unlock className="h-3.5 w-3.5 text-emerald-400" />
                            )}
                            <span>{roomState.locked ? "Unlock Room" : "Lock Room"}</span>
                          </button>

                          <button
                            type="button"
                            onClick={() =>
                              socketRef.current?.emit("call:moderate", {
                                action: "update-permissions",
                                permissions: { allowScreenShare: !roomState.permissions.allowScreenShare },
                              })
                            }
                            className="rounded-lg border border-zinc-700 bg-zinc-900 px-2.5 py-1 hover:bg-zinc-800"
                          >
                            Screen Share: {roomState.permissions.allowScreenShare ? "ON" : "OFF"}
                          </button>

                          <button
                            type="button"
                            onClick={() =>
                              socketRef.current?.emit("call:moderate", {
                                action: "update-permissions",
                                permissions: { allowChat: !roomState.permissions.allowChat },
                              })
                            }
                            className="rounded-lg border border-zinc-700 bg-zinc-900 px-2.5 py-1 hover:bg-zinc-800"
                          >
                            Chat: {roomState.permissions.allowChat ? "ON" : "OFF"}
                          </button>
                        </div>
                      </div>
                    </div>
                  )}
                </div>

                <div className="flex flex-col justify-between rounded-xl border border-zinc-800 bg-zinc-950/80 p-3.5">
                  <div>
                    <h3 className="mb-2 flex items-center gap-1.5 text-xs font-bold uppercase text-zinc-400">
                      <Users className="h-3.5 w-3.5 text-sky-400" />
                      <span>Participants ({roomState?.participants.length || 1})</span>
                    </h3>
                    <div className="max-h-36 space-y-1.5 overflow-y-auto text-xs">
                      {(roomState?.participants || []).map((p) => (
                        <div
                          key={p.socketId}
                          className="flex items-center justify-between gap-2 rounded-lg bg-zinc-900 px-2.5 py-1.5"
                        >
                          <span className="truncate font-medium">
                            {p.name} {p.handRaised ? "✋" : ""}
                          </span>
                          {canModerateCall && p.socketId !== selfSocketId && (
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() =>
                                  socketRef.current?.emit("call:moderate", {
                                    action: "mute-user",
                                    targetSocketId: p.socketId,
                                  })
                                }
                                className="rounded bg-zinc-800 px-1.5 py-0.5 text-[10px] hover:bg-zinc-700"
                              >
                                Mute
                              </button>
                              {selfParticipant?.isHost && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    socketRef.current?.emit("call:moderate", {
                                      action: "toggle-cohost",
                                      targetSocketId: p.socketId,
                                    })
                                  }
                                  className="rounded bg-zinc-800 px-1.5 py-0.5 text-[10px] hover:bg-zinc-700"
                                >
                                  {p.isCoHost ? "Un-CoHost" : "Co-Host"}
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() =>
                                  socketRef.current?.emit("call:moderate", {
                                    action: "kick-user",
                                    targetSocketId: p.socketId,
                                  })
                                }
                                className="rounded bg-rose-950 px-1.5 py-0.5 text-[10px] text-rose-300 hover:bg-rose-900"
                              >
                                <UserMinus className="h-3 w-3" />
                              </button>
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="mt-4 flex flex-1 flex-col border-t border-zinc-800 pt-3">
                    <h3 className="mb-2 text-xs font-bold uppercase text-zinc-400">In-Call Chat</h3>
                    <div className="mb-2 flex gap-1">
                      {CALL_EMOJIS.map((em) => (
                        <button
                          key={em}
                          type="button"
                          onClick={() => sendCallChat(em)}
                          className="rounded bg-zinc-900 px-1.5 py-0.5 text-xs hover:bg-zinc-800"
                        >
                          {em}
                        </button>
                      ))}
                      <label className="ml-auto cursor-pointer rounded bg-zinc-800 px-2 py-0.5 text-[10px] hover:bg-zinc-700">
                        File
                        <input type="file" onChange={handleCallFilePick} className="hidden" />
                      </label>
                    </div>

                    <div className="mb-2.5 max-h-40 flex-1 space-y-1.5 overflow-y-auto pr-1 text-xs">
                      {callChatList.map((m) => (
                        <div key={m.id} className="rounded-lg bg-zinc-900/90 px-2.5 py-1.5">
                          <span className="font-semibold text-sky-400">{m.senderName}: </span>
                          <span className="text-zinc-200">{m.message}</span>
                          {m.fileMeta?.dataUrl && (
                            <div className="mt-1">
                              <a
                                href={m.fileMeta.dataUrl}
                                download={m.fileMeta.name}
                                className="text-[11px] text-emerald-400 underline"
                              >
                                Download {m.fileMeta.name} ({m.fileMeta.sizeKb} KB)
                              </a>
                            </div>
                          )}
                        </div>
                      ))}
                    </div>

                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        sendCallChat();
                      }}
                      className="flex gap-1.5"
                    >
                      <input
                        type="text"
                        value={callChatInput}
                        onChange={(e) => setCallChatInput(e.target.value)}
                        placeholder="Message room..."
                        className="flex-1 rounded-lg border border-zinc-700 bg-zinc-900 px-2.5 py-1.5 text-xs focus:border-sky-500 focus:outline-none"
                      />
                      <button
                        type="submit"
                        className="rounded-lg bg-sky-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-sky-500"
                      >
                        <Send className="h-3.5 w-3.5" />
                      </button>
                    </form>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Task 3: Subscription Plans, Billing Cycle & Cancel Modal */}
      {isPlansOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-black/80 p-4 backdrop-blur-xs">
          <div
            className={`my-auto max-h-[92vh] w-full max-w-4xl overflow-y-auto rounded-2xl border p-6 shadow-2xl ${
              isLight ? "border-slate-200 bg-white text-slate-900" : "border-zinc-800 bg-zinc-900 text-zinc-100"
            }`}
          >
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="flex items-center gap-2 text-lg font-bold">
                  <Crown className="h-5 w-5 text-amber-500" />
                  <span>VideoHub Membership & Billing</span>
                </h2>
                <p className="text-xs text-zinc-400">
                  Current Plan: <strong className="uppercase text-amber-400">{currentPlan}</strong> •
                  Watched Today: {Math.floor(watchedSecondsToday / 60)}m /{" "}
                  {(WATCH_LIMIT_MINUTES[currentPlan] ?? 60) >= 999999
                    ? "Unlimited"
                    : `${WATCH_LIMIT_MINUTES[currentPlan] ?? 60}m`}
                  {user?.subscriptionExpiresAt
                    ? ` • Valid till ${new Date(user.subscriptionExpiresAt).toLocaleDateString("en-IN")}`
                    : ""}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {(["monthly", "quarterly", "yearly"] as const).map((cyc) => (
                  <button
                    key={cyc}
                    type="button"
                    onClick={() => setBillingCycle(cyc)}
                    className={`rounded-lg px-2.5 py-1 text-xs font-semibold capitalize ${
                      billingCycle === cyc ? "bg-amber-500 text-zinc-950" : "bg-zinc-800 text-zinc-300"
                    }`}
                  >
                    {cyc}
                  </button>
                ))}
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
                {user && currentPlan !== "free" && (
                  <button
                    type="button"
                    onClick={handleCancelSubscription}
                    className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-2.5 py-1 text-xs font-semibold text-rose-400 hover:bg-rose-500/20"
                  >
                    Cancel Plan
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
                  const displayPrice = getCyclePrice(p.priceInr);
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
                          ₹{displayPrice}
                          <span className="text-xs font-normal text-zinc-500">
                            {p.priceInr === 0 ? " / forever" : ` / ${billingCycle}`}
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
                          : `Upgrade — ₹${displayPrice}`}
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
                          {inv.invoiceNumber} • <span className="uppercase text-amber-400">{inv.plan}</span> (₹
                          {inv.priceInr})
                        </p>
                        <p className="text-zinc-500">
                          Status: {inv.status.toUpperCase()}
                          {inv.razorpayPaymentId ? ` • Payment: ${inv.razorpayPaymentId}` : ""}
                          {inv.expiresAt
                            ? ` • Expires: ${new Date(inv.expiresAt).toLocaleDateString("en-IN")}`
                            : ""}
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

      {/* Auth + OTP Modal */}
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

      {/* Security & Audit Modal */}
      {isSecurityOpen && user && (
        <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-black/80 p-4 backdrop-blur-xs">
          <div
            className={`my-auto max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl border p-6 shadow-2xl ${
              isLight ? "border-slate-200 bg-white text-slate-900" : "border-zinc-800 bg-zinc-900 text-zinc-100"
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

            <form
              onSubmit={handleSavePhone}
              className="mb-6 grid grid-cols-1 gap-2 sm:grid-cols-3 sm:items-end"
            >
              <div>
                <label className="mb-1 block text-xs font-medium text-zinc-400">
                  Mobile Number (SMS OTP)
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
              <div>
                <label className="mb-1 block text-xs font-medium text-zinc-400">
                  Trusted Device Expiry (Days)
                </label>
                <input
                  type="number"
                  min={1}
                  max={365}
                  value={trustedDaysInput}
                  onChange={(e) => setTrustedDaysInput(Number(e.target.value) || 30)}
                  className={`w-full rounded-lg border px-3 py-2 text-sm focus:border-rose-500 focus:outline-none ${
                    isLight ? "border-slate-300 bg-slate-50" : "border-zinc-700 bg-zinc-950"
                  }`}
                />
              </div>
              <button
                type="submit"
                className="rounded-lg bg-rose-600 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-500"
              >
                Save Security Policy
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

      {/* Create / Edit Video Modal */}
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

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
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
                <div className="flex items-end pb-1">
                  <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-zinc-300">
                    <input
                      type="checkbox"
                      checked={formData.isPremium}
                      onChange={(e) => setFormData({ ...formData, isPremium: e.target.checked })}
                      className="rounded accent-amber-500"
                    />
                    <span>Mark as Premium (Paid Plans)</span>
                  </label>
                </div>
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

      {/* Video Watch Modal with Task 5 Custom Player & Task 1 Comments */}
      {activeVideo && (
        <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-black/85 p-4 backdrop-blur-xs">
          <div
            className={`my-auto max-h-[94vh] w-full ${
              theaterMode ? "max-w-5xl" : "max-w-3xl"
            } overflow-y-auto rounded-2xl border border-zinc-800 bg-zinc-900 p-5 text-zinc-100 shadow-2xl`}
          >
            <div className="mb-3 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <span className="rounded-md bg-zinc-800 px-2.5 py-1 text-xs font-medium text-zinc-300">
                  {activeVideo.category}
                </span>
                <span className="rounded-md bg-rose-500/15 px-2 py-0.5 text-[11px] font-semibold text-rose-400">
                  {selectedQuality}
                </span>
                <span className="text-xs text-zinc-500">{formatTimeAgo(activeVideo.createdAt)}</span>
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
                onMouseMove={bumpControlsActivity}
                className="group relative overflow-hidden rounded-xl bg-black ring-1 ring-zinc-800"
              >
                <video
                  ref={videoRef}
                  src={getEmbedUrl(activeVideo.videoUrl).src}
                  autoPlay
                  playsInline
                  onClick={togglePlayPause}
                  onWaiting={() => setIsBuffering(true)}
                  onCanPlay={() => setIsBuffering(false)}
                  onPlaying={() => {
                    setIsBuffering(false);
                    setIsPlaying(true);
                    bumpControlsActivity();
                  }}
                  onPause={() => {
                    setIsPlaying(false);
                    setControlsVisible(true);
                  }}
                  onLoadedMetadata={(e) => {
                    const el = e.currentTarget;
                    setDuration(el.duration || 0);
                    el.playbackRate = playbackRate;
                    try {
                      const savedPos = Number(localStorage.getItem(resumeStorageKey) || "0");
                      if (savedPos > 2 && savedPos < el.duration - 3) {
                        el.currentTime = savedPos;
                      }
                    } catch {}
                  }}
                  onProgress={(e) => {
                    const b = e.currentTarget.buffered;
                    if (b.length > 0) setBufferedEnd(b.end(b.length - 1));
                  }}
                  onTimeUpdate={(e) => {
                    const el = e.currentTarget;
                    setCurrentTime(el.currentTime || 0);
                    setWatchedSecondsToday((prev) => {
                      const next = prev + 0.25;
                      try {
                        localStorage.setItem("vh_watch_sec", String(Math.floor(next)));
                      } catch {}
                      return next;
                    });
                    if (el.duration > 0) {
                      try {
                        localStorage.setItem(resumeStorageKey, String(Math.floor(el.currentTime)));
                      } catch {}
                      if (el.currentTime / el.duration >= 0.85) {
                        setCompletedVideoIds((prev) => {
                          if (prev.includes(activeVideo._id)) return prev;
                          const next = [...prev, activeVideo._id];
                          try {
                            localStorage.setItem("vh_completed_videos", JSON.stringify(next));
                          } catch {}
                          return next;
                        });
                      }
                    }
                  }}
                  onEnded={() => {
                    setIsPlaying(false);
                    setControlsVisible(true);
                    setAutoplayCountdown(5);
                  }}
                  className={`w-full cursor-pointer object-contain bg-black ${
                    theaterMode ? "aspect-video max-h-[75vh]" : "aspect-video max-h-[65vh]"
                  }`}
                />

                {isBuffering && (
                  <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/40">
                    <span className="rounded-full bg-zinc-900/90 px-3 py-1 text-xs font-semibold text-white">
                      Buffering...
                    </span>
                  </div>
                )}

                {captionsEnabled && (
                  <div className="pointer-events-none absolute bottom-16 left-1/2 -translate-x-1/2 rounded bg-black/80 px-3 py-1 text-xs font-medium text-amber-200">
                    [Captions ON] {activeVideo.title}
                  </div>
                )}

                {autoplayCountdown !== null && (
                  <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-black/80 p-4 text-center">
                    <p className="text-sm font-bold text-white">
                      Next video starting in {autoplayCountdown}s...
                    </p>
                    <button
                      type="button"
                      onClick={() => setAutoplayCountdown(null)}
                      className="rounded-lg bg-zinc-800 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-zinc-700"
                    >
                      Cancel Autoplay
                    </button>
                  </div>
                )}

                <div
                  className={`border-t border-zinc-800/90 bg-zinc-950/95 px-3.5 py-2.5 text-xs text-zinc-200 transition-opacity duration-200 ${
                    controlsVisible ? "opacity-100" : "opacity-30 hover:opacity-100"
                  }`}
                >
                  <div className="relative">
                    {hoverSeekSec !== null && (
                      <div className="mb-1 inline-block rounded bg-zinc-800 px-2 py-0.5 font-mono text-[10px] text-amber-300">
                        Preview Jump: {formatDuration(hoverSeekSec)}
                      </div>
                    )}
                    <input
                      type="range"
                      min={0}
                      max={duration || 100}
                      step={0.5}
                      value={Math.min(currentTime, duration || 100)}
                      title={`Buffered: ${formatDuration(bufferedEnd)}`}
                      onMouseMove={(e) => {
                        const rect = e.currentTarget.getBoundingClientRect();
                        const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
                        setHoverSeekSec(ratio * (duration || 100));
                      }}
                      onMouseLeave={() => setHoverSeekSec(null)}
                      onChange={(e) => {
                        const next = Number(e.target.value);
                        setCurrentTime(next);
                        if (videoRef.current) videoRef.current.currentTime = next;
                      }}
                      className="h-1.5 w-full cursor-pointer accent-rose-600"
                    />
                  </div>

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
                        {formatDuration(currentTime)} / {formatDuration(duration)} (-
                        {formatDuration(Math.max(0, duration - currentTime))})
                      </span>
                    </div>

                    <div className="flex items-center gap-2">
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
                        title="Volume (Up / Down)"
                      />

                      <select
                        value={selectedQuality}
                        onChange={(e) => {
                          const q = e.target.value as (typeof QUALITY_TIERS)[number];
                          if (q === "1080p HD" && (currentPlan === "free" || currentPlan === "bronze")) {
                            openPlansModal("plans");
                            setBillingMsg("1080p Full HD requires Silver or Gold plan.");
                            return;
                          }
                          setSelectedQuality(q);
                        }}
                        className="rounded border border-zinc-800 bg-zinc-900 px-1.5 py-0.5 text-[11px] text-zinc-200"
                        title="Stream Quality"
                      >
                        {QUALITY_TIERS.map((q) => (
                          <option key={q} value={q}>
                            {q}
                          </option>
                        ))}
                      </select>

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
                        onClick={() => setCaptionsEnabled((v) => !v)}
                        className={`rounded-lg p-1 ${
                          captionsEnabled ? "bg-rose-600 text-white" : "text-zinc-300 hover:bg-zinc-800"
                        }`}
                        title="Captions (C)"
                      >
                        <Subtitles className="h-4 w-4" />
                      </button>

                      <button
                        type="button"
                        onClick={() => setTheaterMode((v) => !v)}
                        className={`rounded-lg p-1 ${
                          theaterMode ? "bg-rose-600 text-white" : "text-zinc-300 hover:bg-zinc-800"
                        }`}
                        title="Theater Mode (T)"
                      >
                        <Tv className="h-4 w-4" />
                      </button>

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
                  {activeVideo.channelName} • {activeVideo.views} views •{" "}
                  {activeVideo.fileSizeMb || 48} MB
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

            {/* Task 1: Multilingual, Interactive & Moderated Comments */}
            <div className="mt-6">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-zinc-200">
                  Comments ({activeVideo.comments?.length || 0})
                </h3>
                <div className="flex items-center gap-2 text-xs">
                  <input
                    type="text"
                    value={commentLocation}
                    onChange={(e) => setCommentLocation(e.target.value)}
                    placeholder="Location"
                    className="w-36 rounded-lg border border-zinc-700 bg-zinc-950 px-2 py-1 text-xs text-zinc-200"
                  />
                  <select
                    value={commentSort}
                    onChange={(e) =>
                      setCommentSort(
                        e.target.value as "newest" | "oldest" | "liked" | "relevant"
                      )
                    }
                    className="rounded-lg border border-zinc-700 bg-zinc-950 px-2 py-1 text-xs text-zinc-200"
                  >
                    <option value="newest">Newest</option>
                    <option value="oldest">Oldest</option>
                    <option value="liked">Most Liked</option>
                    <option value="relevant">Most Relevant</option>
                  </select>
                </div>
              </div>

              {commentError && (
                <div className="mt-2.5 rounded-xl border border-rose-500/40 bg-rose-500/10 px-3.5 py-2 text-xs text-rose-400">
                  {commentError}
                </div>
              )}

              {captchaPrompt && (
                <div className="mt-2.5 flex items-center gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3.5 py-2 text-xs text-amber-300">
                  <span>CAPTCHA ({captchaPrompt.q}):</span>
                  <input
                    type="text"
                    value={captchaInput}
                    onChange={(e) => setCaptchaInput(e.target.value)}
                    className="w-20 rounded border border-amber-500/40 bg-zinc-950 px-2 py-1 text-xs text-white"
                  />
                </div>
              )}

              <form onSubmit={handleAddComment} className="mt-3 flex flex-wrap gap-2">
                <select
                  value={commentLang}
                  onChange={(e) =>
                    setCommentLang(e.target.value as "Auto" | "English" | "Hindi" | "Hinglish")
                  }
                  className="rounded-xl border border-zinc-700 bg-zinc-950 px-2.5 py-2 text-xs text-zinc-200 focus:border-rose-500 focus:outline-none"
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
                      ? `Comment (use @username) as ${user.name}...`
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
                {sortedComments.length ? (
                  sortedComments.map((c, idx) => {
                    const keyId = c._id || String(idx);
                    const isEditing = editingCommentId === c._id;
                    const chosenReason = reportReasonMap[keyId] || "Spam";
                    return (
                      <div
                        key={keyId}
                        className="rounded-xl border border-zinc-800/80 bg-zinc-950/70 p-3"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <img
                              src={
                                c.avatar ||
                                `https://api.dicebear.com/7.x/initials/svg?seed=${encodeURIComponent(
                                  c.author
                                )}`
                              }
                              alt={c.author}
                              className="h-6 w-6 rounded-full bg-zinc-800"
                            />
                            <div>
                              <p className="text-xs font-semibold text-zinc-200">
                                {c.author}{" "}
                                {c.language && (
                                  <span className="ml-1 rounded bg-zinc-800 px-1.5 py-0.5 text-[10px] text-zinc-400">
                                    {c.language}
                                  </span>
                                )}
                                {c.editedAt && (
                                  <span className="ml-1 text-[10px] text-amber-400">(edited)</span>
                                )}
                                {c.flagged && (
                                  <span className="ml-1 rounded bg-rose-500/20 px-1.5 py-0.5 text-[10px] text-rose-400">
                                    Flagged
                                  </span>
                                )}
                              </p>
                              <p className="text-[10px] text-zinc-500">
                                {c.location || "India (IST)"} • {formatTimeAgo(c.createdAt)}
                              </p>
                            </div>
                          </div>

                          <div className="flex items-center gap-2">
                            {user && c.userId === user.id && c._id && (
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingCommentId(c._id || null);
                                  setEditingCommentText(c.message);
                                  setEditingCommentBaseTs(
                                    c.editedAt ? new Date(c.editedAt).toISOString() : null
                                  );
                                }}
                                className="text-[11px] text-sky-400 hover:underline"
                              >
                                Edit
                              </button>
                            )}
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

                        {isEditing ? (
                          <form
                            onSubmit={(e) => handleEditCommentSave(e, c._id)}
                            className="mt-2 flex gap-2"
                          >
                            <input
                              type="text"
                              value={editingCommentText}
                              onChange={(e) => setEditingCommentText(e.target.value)}
                              className="flex-1 rounded-lg border border-zinc-700 bg-zinc-900 px-2.5 py-1 text-xs"
                            />
                            <button
                              type="submit"
                              className="rounded-lg bg-sky-600 px-2.5 py-1 text-xs font-semibold text-white"
                            >
                              Save
                            </button>
                          </form>
                        ) : (
                          <p className="mt-2 text-sm text-zinc-300">
                            {translatedMap[keyId] || c.message}
                          </p>
                        )}

                        <div className="mt-2 flex flex-wrap items-center gap-3 text-[11px] text-zinc-400">
                          <button
                            type="button"
                            onClick={() => handleReactComment(c._id, "like")}
                            className="flex items-center gap-1 hover:text-emerald-400"
                          >
                            <ThumbsUp className="h-3 w-3" />
                            <span>{c.likes?.length || 0}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleReactComment(c._id, "dislike")}
                            className="flex items-center gap-1 hover:text-rose-400"
                          >
                            <ThumbsDown className="h-3 w-3" />
                            <span>{c.dislikes?.length || 0}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setReplyTargetId(replyTargetId === keyId ? null : keyId);
                              setReplyText(`@${c.author.replace(/\s+/g, "")} `);
                            }}
                            className="hover:text-white"
                          >
                            Reply
                          </button>
                          <button
                            type="button"
                            disabled={translatingId === keyId}
                            onClick={() => handleTranslateComment(keyId, c.message, c.language)}
                            className="flex items-center gap-1 hover:text-amber-300"
                          >
                            <Languages className="h-3 w-3" />
                            <span>
                              {translatingId === keyId
                                ? "Translating..."
                                : translatedMap[keyId]
                                ? "Original"
                                : "Translate"}
                            </span>
                          </button>
                          {token && c._id && (
                            <div className="flex items-center gap-1">
                              <select
                                value={chosenReason}
                                onChange={(e) =>
                                  setReportReasonMap((prev) => ({
                                    ...prev,
                                    [keyId]: e.target.value,
                                  }))
                                }
                                className="rounded border border-zinc-800 bg-zinc-900 px-1 py-0.5 text-[10px] text-zinc-300"
                              >
                                {REPORT_REASONS.map((r) => (
                                  <option key={r} value={r}>
                                    {r}
                                  </option>
                                ))}
                              </select>
                              <button
                                type="button"
                                onClick={() => handleReportComment(c._id, chosenReason)}
                                className="flex items-center gap-1 hover:text-rose-400"
                              >
                                <Flag className="h-3 w-3" />
                                <span>Report</span>
                              </button>
                            </div>
                          )}
                        </div>

                        {replyTargetId === keyId && c._id && (
                          <form
                            onSubmit={(e) => handleReplyComment(e, c._id)}
                            className="mt-2 flex gap-2"
                          >
                            <input
                              type="text"
                              value={replyText}
                              onChange={(e) => setReplyText(e.target.value)}
                              placeholder="Write a reply..."
                              className="flex-1 rounded-lg border border-zinc-700 bg-zinc-900 px-2.5 py-1 text-xs"
                            />
                            <button
                              type="submit"
                              className="rounded-lg bg-rose-600 px-2.5 py-1 text-xs font-semibold text-white"
                            >
                              Reply
                            </button>
                          </form>
                        )}

                        {c.replies && c.replies.length > 0 && (
                          <div className="mt-2.5 space-y-1.5 border-l-2 border-zinc-800 pl-3">
                            {c.replies.map((r, rIdx) => (
                              <div key={r._id || rIdx} className="rounded-lg bg-zinc-900/70 p-2 text-xs">
                                <span className="font-semibold text-zinc-200">{r.author}</span>{" "}
                                <span className="text-[10px] text-zinc-500">
                                  • {formatTimeAgo(r.createdAt)}
                                </span>
                                <p className="mt-0.5 text-zinc-300">{r.message}</p>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })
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
