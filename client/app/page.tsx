"use client";

import React, { useEffect, useState, useCallback } from "react";

interface UserProfile {
  id: string;
  name: string;
  email: string;
  channelName: string;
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

const CATEGORIES = ["All", "Tech", "Education", "Gaming", "Music", "Vlogs", "General"];
const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:5000";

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

export default function VideoHubPage() {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [token, setToken] = useState<string>("");
  const [isAuthOpen, setIsAuthOpen] = useState<boolean>(false);
  const [authMode, setAuthMode] = useState<"login" | "register">("login");
  const [authSubmitting, setAuthSubmitting] = useState<boolean>(false);
  const [authError, setAuthError] = useState<string>("");
  const [authForm, setAuthForm] = useState({
    name: "",
    channelName: "",
    email: "",
    password: "",
  });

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
  const [postingComment, setPostingComment] = useState<boolean>(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  useEffect(() => {
    const savedToken = localStorage.getItem("vh_token");
    const savedUser = localStorage.getItem("vh_user");
    if (savedToken && savedUser) {
      setToken(savedToken);
      try {
        setUser(JSON.parse(savedUser));
      } catch {
        localStorage.removeItem("vh_token");
        localStorage.removeItem("vh_user");
      }
    }
  }, []);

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

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthSubmitting(true);
    setAuthError("");

    try {
      const endpoint = authMode === "login" ? "/api/auth/login" : "/api/auth/register";
      const res = await fetch(`${API_BASE}${endpoint}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(authForm),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.message || "Authentication failed");

      setToken(data.token);
      setUser(data.user);
      localStorage.setItem("vh_token", data.token);
      localStorage.setItem("vh_user", JSON.stringify(data.user));
      setAuthForm({ name: "", channelName: "", email: "", password: "" });
      setIsAuthOpen(false);
    } catch (err: unknown) {
      setAuthError(err instanceof Error ? err.message : "Authentication failed");
    } finally {
      setAuthSubmitting(false);
    }
  };

  const handleLogout = () => {
    setToken("");
    setUser(null);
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
      setEditingVideoId(null);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Could not save video");
    } finally {
      setSavingVideo(false);
    }
  };

  const handleDeleteVideo = async (videoId: string) => {
    if (!token) return;
    setDeletingId(videoId);
    try {
      const res = await fetch(`${API_BASE}/api/videos/${videoId}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || "Delete failed");

      setVideos((prev) => prev.filter((v) => v._id !== videoId));
      if (activeVideo && activeVideo._id === videoId) {
        setActiveVideo(null);
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to delete video");
    } finally {
      setDeletingId(null);
    }
  };

  const handleOpenVideo = async (video: VideoItem) => {
    setActiveVideo(video);
    try {
      const res = await fetch(`${API_BASE}/api/videos/${video._id}/view`, {
        method: "PATCH",
      });
      if (res.ok) {
        const updated: VideoItem = await res.json();
        setActiveVideo(updated);
        setVideos((prev) => prev.map((item) => (item._id === updated._id ? updated : item)));
      }
    } catch {
      // Ignore view increment failure
    }
  };

  const handleLikeVideo = async (videoId: string) => {
    if (!user || !token) {
      setAuthMode("login");
      setAuthError("Please login to like videos.");
      setIsAuthOpen(true);
      return;
    }
    try {
      const res = await fetch(`${API_BASE}/api/videos/${videoId}/like`, {
        method: "PATCH",
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        const updated: VideoItem = await res.json();
        setActiveVideo((prev) => (prev && prev._id === updated._id ? updated : prev));
        setVideos((prev) => prev.map((item) => (item._id === updated._id ? updated : item)));
      }
    } catch {
      // Ignore transient error
    }
  };

  const handleAddComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeVideo || !commentText.trim()) return;
    if (!user || !token) {
      setAuthMode("login");
      setAuthError("Please login to post comments.");
      setIsAuthOpen(true);
      return;
    }

    setPostingComment(true);
    try {
      const res = await fetch(`${API_BASE}/api/videos/${activeVideo._id}/comments`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ message: commentText.trim() }),
      });
      if (res.ok) {
        const updated: VideoItem = await res.json();
        setActiveVideo(updated);
        setVideos((prev) => prev.map((item) => (item._id === updated._id ? updated : item)));
        setCommentText("");
      }
    } finally {
      setPostingComment(false);
    }
  };

  const isOwnerOf = (video: VideoItem) => {
    if (!user) return false;
    return !video.owner || video.owner === user.id;
  };

  const hasLiked = (video: VideoItem) => {
    if (!user) return false;
    return Boolean(video.likedBy?.includes(user.id));
  };

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100">
      <header className="sticky top-0 z-30 border-b border-zinc-800/80 bg-zinc-950/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-4 py-3">
          <button
            type="button"
            onClick={() => {
              setActiveNav("home");
              setSelectedCategory("All");
              setSearchQuery("");
            }}
            className="group flex items-center gap-3 text-left"
          >
            <div className="relative flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-rose-500 via-red-600 to-orange-500 shadow-lg shadow-red-600/25 transition group-hover:scale-105">
              <svg
                viewBox="0 0 24 24"
                fill="currentColor"
                className="h-5 w-5 translate-x-0.5 text-white"
              >
                <path d="M8 5.14v13.72a1 1 0 0 0 1.52.85l11-6.86a1 1 0 0 0 0-1.7l-11-6.86A1 1 0 0 0 8 5.14z" />
              </svg>
            </div>
            <div>
              <div className="flex items-center gap-1.5">
                <span className="bg-gradient-to-r from-white via-zinc-100 to-zinc-400 bg-clip-text text-xl font-extrabold tracking-tight text-transparent">
                  VideoHub
                </span>
                <span className="rounded bg-rose-500/15 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-rose-400 ring-1 ring-rose-500/30">
                  Studio
                </span>
              </div>
              <p className="hidden text-[11px] text-zinc-500 sm:block">
                Stream • Create • Community
              </p>
            </div>
          </button>

          <div className="order-3 w-full md:order-2 md:max-w-md lg:max-w-xl md:flex-1">
            <div className="relative">
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search videos, creators, or topics..."
                className="w-full rounded-full border border-zinc-800 bg-zinc-900/90 py-2 pl-4 pr-10 text-sm text-zinc-100 placeholder-zinc-500 transition focus:border-rose-500/60 focus:bg-zinc-900 focus:outline-none"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery("")}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-zinc-400 hover:text-white"
                >
                  Clear
                </button>
              )}
            </div>
          </div>

          <div className="order-2 flex items-center gap-2.5 md:order-3">
            <button
              type="button"
              onClick={openPublishModal}
              className="rounded-full bg-gradient-to-r from-rose-600 to-red-600 px-4 py-2 text-xs font-semibold text-white shadow-md shadow-red-600/20 transition hover:from-rose-500 hover:to-red-500 sm:text-sm"
            >
              + Publish
            </button>

            {user ? (
              <div className="flex items-center gap-2 rounded-full border border-zinc-800 bg-zinc-900/90 py-1 pl-2.5 pr-1.5">
                <div className="flex h-7 w-7 items-center justify-center rounded-full bg-gradient-to-br from-rose-500 to-amber-500 text-xs font-bold text-white">
                  {user.name.charAt(0).toUpperCase()}
                </div>
                <span className="hidden max-w-[100px] truncate text-xs font-medium text-zinc-200 sm:inline">
                  {user.name}
                </span>
                <button
                  type="button"
                  onClick={handleLogout}
                  className="rounded-full bg-zinc-800 px-2.5 py-1 text-[11px] font-medium text-zinc-300 transition hover:bg-zinc-700 hover:text-white"
                >
                  Logout
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setAuthMode("login");
                  setAuthError("");
                  setIsAuthOpen(true);
                }}
                className="rounded-full border border-zinc-700 bg-zinc-900 px-4 py-2 text-xs font-semibold text-zinc-100 transition hover:border-zinc-600 hover:bg-zinc-800 sm:text-sm"
              >
                Sign In
              </button>
            )}
          </div>
        </div>
      </header>

      <div className="mx-auto flex max-w-7xl flex-col gap-6 px-4 py-5 md:flex-row">
        <aside className="flex shrink-0 gap-2 overflow-x-auto md:w-52 md:flex-col md:overflow-visible">
          {[
            { id: "home", label: "Home Feed" },
            { id: "trending", label: "Trending" },
            { id: "mine", label: "My Videos" },
            { id: "liked", label: "Liked Videos" },
          ].map((item) => {
            const active = activeNav === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  if ((item.id === "mine" || item.id === "liked") && !user) {
                    setAuthMode("login");
                    setAuthError("Sign in to view your personal library.");
                    setIsAuthOpen(true);
                    return;
                  }
                  setActiveNav(item.id as "home" | "trending" | "mine" | "liked");
                }}
                className={`shrink-0 rounded-xl px-4 py-2.5 text-left text-sm font-medium transition ${
                  active
                    ? "bg-zinc-800/90 text-white shadow-xs ring-1 ring-zinc-700"
                    : "text-zinc-400 hover:bg-zinc-900 hover:text-zinc-200"
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </aside>

        <main className="min-w-0 flex-1">
          <div className="mb-5 flex gap-2 overflow-x-auto pb-1">
            {CATEGORIES.map((category) => {
              const active = selectedCategory === category;
              return (
                <button
                  key={category}
                  type="button"
                  onClick={() => setSelectedCategory(category)}
                  className={`shrink-0 rounded-full px-4 py-1.5 text-xs font-semibold transition ${
                    active
                      ? "bg-white text-zinc-950 shadow-xs"
                      : "bg-zinc-900 text-zinc-300 ring-1 ring-zinc-800 hover:bg-zinc-800"
                  }`}
                >
                  {category}
                </button>
              );
            })}
          </div>

          {error && (
            <div className="mb-5 rounded-xl border border-rose-800/70 bg-rose-950/50 px-4 py-3 text-sm text-rose-200">
              {error}
            </div>
          )}

          {loading ? (
            <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
              {[1, 2, 3, 4, 5, 6].map((n) => (
                <div key={n} className="animate-pulse space-y-3">
                  <div className="aspect-video w-full rounded-2xl bg-zinc-900" />
                  <div className="h-4 w-3/4 rounded bg-zinc-900" />
                  <div className="h-3 w-1/2 rounded bg-zinc-900" />
                </div>
              ))}
            </div>
          ) : videos.length === 0 ? (
            <div className="rounded-2xl border border-zinc-800/80 bg-zinc-900/40 py-16 text-center">
              <p className="text-base font-semibold text-zinc-200">No videos to show here</p>
              <p className="mt-1 text-sm text-zinc-500">
                Publish a new video or switch category/tab filters.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
              {videos.map((video) => (
                <article
                  key={video._id}
                  onClick={() => handleOpenVideo(video)}
                  className="group cursor-pointer rounded-2xl border border-zinc-900 bg-zinc-900/40 p-2.5 transition hover:border-zinc-800 hover:bg-zinc-900/80"
                >
                  <div className="relative aspect-video overflow-hidden rounded-xl bg-zinc-950">
                    <img
                      src={video.thumbnailUrl}
                      alt={video.title}
                      className="h-full w-full object-cover transition duration-300 group-hover:scale-105"
                    />
                    <span className="absolute bottom-2 right-2 rounded-md bg-black/80 px-2 py-0.5 text-[11px] font-medium text-zinc-200 backdrop-blur-xs">
                      {video.category}
                    </span>
                  </div>

                  <div className="mt-3 flex gap-3 px-1">
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-zinc-700 to-zinc-800 text-xs font-bold text-white ring-1 ring-zinc-700">
                      {video.channelName.charAt(0).toUpperCase()}
                    </div>
                    <div className="min-w-0 flex-1">
                      <h2 className="line-clamp-2 text-sm font-semibold leading-snug text-zinc-100 group-hover:text-white">
                        {video.title}
                      </h2>
                      <p className="mt-1 truncate text-xs text-zinc-400">{video.channelName}</p>
                      <p className="mt-0.5 text-xs text-zinc-500">
                        {video.views} views • {video.likes} likes • {formatTimeAgo(video.createdAt)}
                      </p>
                    </div>
                  </div>
                </article>
              ))}
            </div>
          )}
        </main>
      </div>

      {isAuthOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-2xl border border-zinc-800 bg-zinc-900 p-6 shadow-2xl">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-lg font-bold">
                {authMode === "login" ? "Welcome Back to VideoHub" : "Create Creator Account"}
              </h2>
              <button
                type="button"
                onClick={() => setIsAuthOpen(false)}
                className="rounded-lg px-2 py-1 text-xs text-zinc-400 hover:bg-zinc-800 hover:text-white"
              >
                Close
              </button>
            </div>

            {authError && (
              <div className="mb-4 rounded-lg border border-rose-800/70 bg-rose-950/60 px-3 py-2 text-xs text-rose-200">
                {authError}
              </div>
            )}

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
                      className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm focus:border-rose-500 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-zinc-400">
                      Channel Name
                    </label>
                    <input
                      type="text"
                      value={authForm.channelName}
                      onChange={(e) => setAuthForm({ ...authForm, channelName: e.target.value })}
                      placeholder="e.g., CodeWithPrafull"
                      className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm focus:border-rose-500 focus:outline-none"
                    />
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
                  className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm focus:border-rose-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-zinc-400">
                  Password (min 6 chars) *
                </label>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={authForm.password}
                  onChange={(e) => setAuthForm({ ...authForm, password: e.target.value })}
                  placeholder="••••••••"
                  className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm focus:border-rose-500 focus:outline-none"
                />
              </div>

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
          </div>
        </div>
      )}

      {isFormOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-xs">
          <div className="w-full max-w-lg rounded-2xl border border-zinc-800 bg-zinc-900 p-6 shadow-2xl">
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
          <div className="my-auto max-h-[92vh] w-full max-w-3xl overflow-y-auto rounded-2xl border border-zinc-800 bg-zinc-900 p-5 shadow-2xl">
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

            <div className="aspect-video w-full overflow-hidden rounded-xl bg-black ring-1 ring-zinc-800">
              {getEmbedUrl(activeVideo.videoUrl).type === "iframe" ? (
                <iframe
                  src={getEmbedUrl(activeVideo.videoUrl).src}
                  title={activeVideo.title}
                  className="h-full w-full"
                  allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                  allowFullScreen
                />
              ) : (
                <video
                  src={getEmbedUrl(activeVideo.videoUrl).src}
                  controls
                  autoPlay
                  className="h-full w-full"
                />
              )}
            </div>

            <div className="mt-4 flex flex-wrap items-start justify-between gap-4 border-b border-zinc-800 pb-4">
              <div>
                <h2 className="text-lg font-bold text-white">{activeVideo.title}</h2>
                <p className="mt-1 text-sm text-zinc-400">
                  {activeVideo.channelName} • {activeVideo.views} views
                </p>
              </div>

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

            {activeVideo.description && (
              <p className="mt-3 whitespace-pre-line rounded-xl bg-zinc-950/70 p-3.5 text-sm text-zinc-300">
                {activeVideo.description}
              </p>
            )}

            <div className="mt-6">
              <h3 className="text-sm font-semibold text-zinc-200">
                Comments ({activeVideo.comments?.length || 0})
              </h3>

              <form onSubmit={handleAddComment} className="mt-3 flex gap-2">
                <input
                  type="text"
                  required
                  value={commentText}
                  onChange={(e) => setCommentText(e.target.value)}
                  placeholder={
                    user ? `Comment as ${user.name}...` : "Sign in to add a comment..."
                  }
                  className="flex-1 rounded-xl border border-zinc-700 bg-zinc-950 px-3.5 py-2 text-sm focus:border-rose-500 focus:outline-none"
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
                      <div className="flex items-center justify-between">
                        <p className="text-xs font-semibold text-zinc-300">{c.author}</p>
                        <span className="text-[11px] text-zinc-500">
                          {formatTimeAgo(c.createdAt)}
                        </span>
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
