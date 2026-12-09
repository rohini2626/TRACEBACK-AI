"use client";

import React, { useState } from "react";
import Link from "next/link";
import {
  Bookmark,
  Check,
  Clock,
  Flag,
  GitMerge,
  Heart,
  MapPin,
  MessageSquare,
  Pencil,
  Share2,
  Trash2,
  Users,
} from "lucide-react";
import {
  CATEGORY_META,
  CIVIC_CATEGORIES,
  STATUS_META,
  type CivicCategory,
  type CivicReport,
  type ReportComment,
} from "@/types/civic";
import { useApp } from "@/components/AppProvider";
import { AddressAutocomplete } from "@/components/AddressAutocomplete";
import { InteractiveCivicMap } from "@/components/InteractiveCivicMap";

function formatRelativeTime(iso: string): string {
  const diffSec = Math.max(1, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
  if (diffSec < 60) return "Just now";
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  if (diffSec < 604800) return `${Math.floor(diffSec / 86400)}d ago`;
  return new Date(iso).toLocaleDateString();
}

export function ReportCard({
  report,
  onMutated,
}: {
  report: CivicReport;
  onMutated?: () => void;
}) {
  const { user } = useApp();
  const [liked, setLiked] = useState(Boolean(report.viewerHasLiked));
  const [likeCount, setLikeCount] = useState(report.likeCount);
  const [bookmarked, setBookmarked] = useState(Boolean(report.viewerHasBookmarked));
  const [commentCount, setCommentCount] = useState(report.commentCount);
  const [showComments, setShowComments] = useState(false);
  const [comments, setComments] = useState<ReportComment[]>([]);
  const [loadingComments, setLoadingComments] = useState(false);
  const [commentDraft, setCommentDraft] = useState("");
  const [replyTo, setReplyTo] = useState<ReportComment | null>(null);
  const [copied, setCopied] = useState(false);
  const [editing, setEditing] = useState(false);
  const [editCaption, setEditCaption] = useState(report.caption);
  const [editCategory, setEditCategory] = useState<CivicCategory>(report.category);
  const [editArea, setEditArea] = useState(report.approximateArea);
  const [editCity, setEditCity] = useState(report.city);
  const [editLat, setEditLat] = useState<number | null>(report.lat);
  const [editLng, setEditLng] = useState<number | null>(report.lng);
  const [editShareExact, setEditShareExact] = useState(report.shareExactLocation);
  const [flagOpen, setFlagOpen] = useState(false);
  const [flagReason, setFlagReason] = useState("Incorrect duplicate link");
  const [actionMsg, setActionMsg] = useState<string | null>(null);

  const catMeta = CATEGORY_META[report.category] ?? CATEGORY_META.other;
  const issueStatus = report.issue?.status ?? "reported";
  const statusMeta = STATUS_META[issueStatus];
  const uniqueReporters = report.issue?.uniqueReporterCount ?? 1;
  const isOwner = user?.id === report.authorId;
  const isMod = user?.role === "authority" || user?.role === "moderator" || user?.role === "admin";

  const handleLike = async () => {
    if (!user) {
      setActionMsg("Sign in to support this report.");
      return;
    }
    const res = await fetch(`/api/reports/${report.id}/like`, { method: "POST" });
    if (res.ok) {
      const data = (await res.json()) as { liked: boolean; likeCount: number };
      setLiked(data.liked);
      setLikeCount(data.likeCount);
      setActionMsg(data.liked ? "Marked as supported." : "Support removed.");
    } else {
      setActionMsg("Could not update support vote.");
    }
  };

  const handleBookmark = async () => {
    if (!user) {
      setActionMsg("Sign in to bookmark reports.");
      return;
    }
    const res = await fetch(`/api/reports/${report.id}/bookmark`, { method: "POST" });
    if (res.ok) {
      const data = (await res.json()) as { bookmarked: boolean };
      setBookmarked(data.bookmarked);
      setActionMsg(data.bookmarked ? "Saved to your bookmarks." : "Removed from bookmarks.");
    } else {
      setActionMsg("Could not update bookmark.");
    }
  };

  const loadComments = async () => {
    setLoadingComments(true);
    try {
      const res = await fetch(`/api/reports/${report.id}/comments`);
      if (res.ok) {
        const data = (await res.json()) as { comments: ReportComment[] };
        setComments(data.comments);
      }
    } finally {
      setLoadingComments(false);
    }
  };

  const handleToggleComments = () => {
    const next = !showComments;
    setShowComments(next);
    if (next) loadComments();
  };

  const handlePostComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) {
      setActionMsg("Sign in to comment.");
      return;
    }
    if (!commentDraft.trim()) return;
    const res = await fetch(`/api/reports/${report.id}/comments`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        content: commentDraft.trim(),
        parentId: replyTo?.id ?? null,
      }),
    });
    if (res.ok) {
      setCommentDraft("");
      setReplyTo(null);
      setCommentCount((c) => c + 1);
      setActionMsg("Comment posted.");
      await loadComments();
    } else {
      const err = (await res.json()) as { error?: string };
      setActionMsg(err.error ?? "Failed to post comment.");
    }
  };

  const handleShare = async () => {
    const url = `${window.location.origin}/issues/${report.issueId}`;
    if (navigator.share) {
      try {
        await navigator.share({
          title: report.issue?.title ?? "Civic Issue on Traceback AI",
          text: report.caption,
          url,
        });
        return;
      } catch {
        // Fallback to clipboard
      }
    }
    await navigator.clipboard.writeText(url);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch(`/api/reports/${report.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        caption: editCaption,
        category: editCategory,
        approximateArea: editArea,
        city: editCity,
        lat: editLat,
        lng: editLng,
        shareExactLocation: editShareExact,
      }),
    });
    if (res.ok) {
      setEditing(false);
      setActionMsg("Report changes saved.");
      onMutated?.();
    } else {
      const err = (await res.json()) as { error?: string };
      setActionMsg(err.error ?? "Failed to save changes.");
    }
  };

  const handleDelete = async () => {
    if (!confirm("Delete this report? This action cannot be undone.")) return;
    const res = await fetch(`/api/reports/${report.id}`, { method: "DELETE" });
    if (res.ok) {
      setActionMsg("Report deleted.");
      onMutated?.();
    } else {
      const err = (await res.json()) as { error?: string };
      setActionMsg(err.error ?? "Could not delete report.");
    }
  };

  const handleFlagSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) {
      setActionMsg("Sign in to submit a report flag.");
      return;
    }
    const res = await fetch("/api/flags", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        targetType: flagReason === "Incorrect duplicate link" ? "duplicate_match" : "report",
        targetId: report.id,
        reason: flagReason,
      }),
    });
    if (res.ok) {
      setFlagOpen(false);
      setActionMsg("Flag submitted for moderator review.");
    }
  };

  return (
    <article className="civic-card overflow-hidden">
      {/* Header */}
      <div className="flex items-start justify-between gap-3 p-4 sm:p-5 pb-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-slate-100 dark:bg-slate-800 text-sm font-semibold text-slate-700 dark:text-slate-200 border border-[var(--border-subtle)]">
            {report.author.displayName.slice(0, 2).toUpperCase()}
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="font-semibold text-sm text-slate-900 dark:text-slate-100 truncate">
                {report.author.displayName}
              </span>
              {report.author.role !== "citizen" && (
                <span className="rounded-md bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide text-slate-600 dark:text-slate-300">
                  {report.author.role}
                </span>
              )}
              {report.matchType !== "original" && (
                <span className="inline-flex items-center gap-1 rounded-full bg-blue-50 dark:bg-blue-950/50 border border-blue-200 dark:border-blue-800 px-2 py-0.5 text-[11px] font-medium text-blue-700 dark:text-blue-300">
                  <GitMerge className="h-3 w-3" />
                  {report.matchType === "exact_duplicate"
                    ? "Exact image match"
                    : report.matchType === "visual_similar"
                    ? "Similar photo"
                    : "Linked issue"}
                </span>
              )}
            </div>
            <div className="mt-0.5 flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 flex-wrap">
              <span className="inline-flex items-center gap-1">
                <MapPin className="h-3.5 w-3.5 shrink-0" />
                {report.approximateArea}
                {report.city ? `, ${report.city}` : ""}
              </span>
              {report.approximateDistance && (
                <>
                  <span>•</span>
                  <span className="font-medium text-[#0F52BA] dark:text-[#4D8DFF]">
                    {report.approximateDistance}
                  </span>
                </>
              )}
              <span>•</span>
              <span className="inline-flex items-center gap-1" title={new Date(report.createdAt).toLocaleString()}>
                <Clock className="h-3 w-3" />
                {formatRelativeTime(report.createdAt)}
              </span>
            </div>
          </div>
        </div>

        <span
          className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium ${statusMeta.badgeClass}`}
        >
          <span className={`h-1.5 w-1.5 rounded-full ${statusMeta.dotClass}`} />
          {statusMeta.label}
        </span>
      </div>

      {/* Media */}
      <Link href={`/issues/${report.issueId}`} className="block bg-slate-100 dark:bg-slate-900">
        {report.mediaType === "video" ? (
          <video
            src={report.mediaUrl}
            controls
            preload="metadata"
            className="max-h-[420px] w-full object-cover"
          />
        ) : (
          <img
            src={report.mediaUrl}
            alt={report.caption.slice(0, 100)}
            loading="lazy"
            className="max-h-[420px] w-full object-cover"
          />
        )}
      </Link>

      {/* Body */}
      <div className="p-4 sm:p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 flex-wrap">
            <span className={`inline-flex items-center rounded-lg border px-2.5 py-0.5 text-xs font-medium ${catMeta.badgeClass}`}>
              {catMeta.shortLabel}
            </span>
            <Link
              href={`/issues/${report.issueId}`}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--bg-subtle)] px-2.5 py-1 text-xs font-medium text-slate-700 dark:text-slate-200 hover:underline"
            >
              <Users className="h-3.5 w-3.5 text-[#0F52BA] dark:text-[#4D8DFF]" />
              {uniqueReporters === 1
                ? "1 user reported this issue"
                : `${uniqueReporters} users have reported this issue`}
            </Link>
          </div>

          {(isOwner || isMod) && (
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setEditing((v) => !v)}
                aria-label="Edit report"
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <Pencil className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={handleDelete}
                aria-label="Delete report"
                className="rounded-lg p-1.5 text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
        </div>

        {editing ? (
          <form onSubmit={handleSaveEdit} className="space-y-3 rounded-xl border border-[var(--border-subtle)] p-3.5">
            <select
              value={editCategory}
              onChange={(e) => setEditCategory(e.target.value as CivicCategory)}
              className="w-full rounded-lg border border-[var(--border-subtle)] bg-transparent px-3 py-1.5 text-sm"
            >
              {CIVIC_CATEGORIES.map((cat) => (
                <option key={cat} value={cat} className="bg-white dark:bg-slate-900">
                  {CATEGORY_META[cat].label}
                </option>
              ))}
            </select>
            <textarea
              value={editCaption}
              onChange={(e) => setEditCaption(e.target.value)}
              rows={2}
              className="w-full rounded-lg border border-[var(--border-subtle)] bg-transparent px-3 py-1.5 text-sm"
            />
            <div className="space-y-2 rounded-xl bg-[var(--bg-subtle)] p-2.5">
              <p className="text-[11px] font-medium text-slate-600 dark:text-slate-300">
                Edit Report Location
              </p>
              <AddressAutocomplete
                placeholder="Search updated address or area..."
                onSelect={(s) => {
                  setEditArea(s.neighbourhood);
                  if (s.city) setEditCity(s.city);
                  setEditLat(s.lat);
                  setEditLng(s.lng);
                }}
              />
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  value={editArea}
                  onChange={(e) => setEditArea(e.target.value)}
                  placeholder="Area / Neighbourhood"
                  className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] px-2.5 py-1.5 text-xs"
                />
                <input
                  type="text"
                  value={editCity}
                  onChange={(e) => setEditCity(e.target.value)}
                  placeholder="City"
                  className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] px-2.5 py-1.5 text-xs"
                />
              </div>
              {editLat !== null && editLng !== null ? (
                <InteractiveCivicMap
                  center={{ lat: editLat, lng: editLng }}
                  zoom={14}
                  editablePin
                  pinPosition={{ lat: editLat, lng: editLng }}
                  onPinChange={(pos) => {
                    setEditLat(pos.lat);
                    setEditLng(pos.lng);
                  }}
                  heightClass="h-44"
                />
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setEditLat(37.7749);
                    setEditLng(-122.4194);
                  }}
                  className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] px-2.5 py-1.5 text-[11px] font-medium"
                >
                  Place Pin on Map
                </button>
              )}
              <label className="flex items-center gap-2 text-[11px] text-slate-600 dark:text-slate-300">
                <input
                  type="checkbox"
                  checked={!editShareExact}
                  onChange={(e) => setEditShareExact(!e.target.checked)}
                />
                Use approximate public location (~1 km)
              </label>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditing(false)}
                className="rounded-lg px-3 py-1 text-xs font-medium text-slate-600 dark:text-slate-300"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-lg bg-[#0F52BA] px-3 py-1 text-xs font-medium text-white"
              >
                Save changes
              </button>
            </div>
          </form>
        ) : (
          <div>
            {report.issue?.title && (
              <Link
                href={`/issues/${report.issueId}`}
                className="block text-[15px] font-semibold text-slate-900 dark:text-slate-100 hover:text-[#0F52BA] dark:hover:text-[#4D8DFF] transition-colors"
              >
                {report.issue.title}
              </Link>
            )}
            <p className="mt-1 text-sm leading-relaxed text-slate-700 dark:text-slate-300">
              {report.caption}
            </p>
          </div>
        )}

        {actionMsg && (
          <p className="rounded-lg bg-slate-100 dark:bg-slate-800 px-3 py-1.5 text-xs text-slate-700 dark:text-slate-300">
            {actionMsg}
          </p>
        )}

        {/* Action bar */}
        <div className="flex items-center justify-between border-t border-[var(--border-subtle)] pt-3">
          <div className="flex items-center gap-1 sm:gap-2">
            <button
              type="button"
              onClick={handleLike}
              className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors ${
                liked
                  ? "bg-rose-50 text-rose-600 dark:bg-rose-950/40 dark:text-rose-400"
                  : "text-slate-600 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
              }`}
            >
              <Heart className={`h-4 w-4 ${liked ? "fill-current" : ""}`} />
              <span>{likeCount}</span>
            </button>

            <button
              type="button"
              onClick={handleToggleComments}
              className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800 transition-colors"
            >
              <MessageSquare className="h-4 w-4" />
              <span>{commentCount}</span>
            </button>

            <button
              type="button"
              onClick={handleShare}
              className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800 transition-colors"
            >
              {copied ? <Check className="h-4 w-4 text-emerald-600" /> : <Share2 className="h-4 w-4" />}
              <span className="hidden sm:inline">{copied ? "Copied" : "Share"}</span>
            </button>
          </div>

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={handleBookmark}
              aria-label="Bookmark report"
              className={`rounded-lg p-1.5 transition-colors ${
                bookmarked
                  ? "text-[#0F52BA] dark:text-[#4D8DFF] bg-blue-50 dark:bg-blue-950/40"
                  : "text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
              }`}
            >
              <Bookmark className={`h-4 w-4 ${bookmarked ? "fill-current" : ""}`} />
            </button>
            <button
              type="button"
              onClick={() => setFlagOpen((v) => !v)}
              aria-label="Flag report or match"
              className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800 transition-colors"
            >
              <Flag className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Flag dialog */}
        {flagOpen && (
          <form onSubmit={handleFlagSubmit} className="rounded-xl bg-[var(--bg-subtle)] p-3 space-y-2">
            <p className="text-xs font-medium text-slate-700 dark:text-slate-200">
              Flag report or incorrect duplicate link
            </p>
            <select
              value={flagReason}
              onChange={(e) => setFlagReason(e.target.value)}
              className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] px-2.5 py-1.5 text-xs"
            >
              <option>Incorrect duplicate link</option>
              <option>Spam or irrelevant content</option>
              <option>Private or sensitive information</option>
              <option>Abusive or misleading report</option>
            </select>
            <div className="flex flex-wrap items-center justify-between gap-2">
              {user && user.id !== report.authorId ? (
                <button
                  type="button"
                  onClick={async () => {
                    const res = await fetch("/api/users/block", {
                      method: "POST",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({ blockedId: report.authorId, mode: "mute" }),
                    });
                    if (res.ok) {
                      setFlagOpen(false);
                      setActionMsg(`Muted reports from ${report.author.displayName}.`);
                      onMutated?.();
                    }
                  }}
                  className="text-xs text-rose-700 dark:text-rose-400 underline"
                >
                  Mute {report.author.displayName}
                </button>
              ) : (
                <span />
              )}
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setFlagOpen(false)}
                  className="text-xs text-slate-500 px-2 py-1"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 px-3 py-1 text-xs font-medium"
                >
                  Submit flag
                </button>
              </div>
            </div>
          </form>
        )}

        {/* Comments drawer */}
        {showComments && (
          <div className="border-t border-[var(--border-subtle)] pt-3 space-y-3">
            {loadingComments ? (
              <p className="text-xs text-slate-500">Loading comments...</p>
            ) : comments.length === 0 ? (
              <p className="text-xs text-slate-500">No comments yet. Share a helpful observation.</p>
            ) : (
              <div className="space-y-2.5 max-h-64 overflow-y-auto pr-1">
                {comments.map((c) => (
                  <div
                    key={c.id}
                    className={`rounded-xl bg-[var(--bg-subtle)] px-3 py-2 text-xs ${
                      c.parentId ? "ml-5 border-l-2 border-[#0F52BA]" : ""
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-slate-800 dark:text-slate-200">
                        {c.author.displayName}
                      </span>
                      <div className="flex items-center gap-2 text-[11px] text-slate-500">
                        <span>{formatRelativeTime(c.createdAt)}</span>
                        {user && (
                          <button
                            type="button"
                            onClick={() => setReplyTo(c)}
                            className="font-medium text-[#0F52BA] dark:text-[#4D8DFF] hover:underline"
                          >
                            Reply
                          </button>
                        )}
                      </div>
                    </div>
                    <p className="mt-1 text-slate-700 dark:text-slate-300">{c.content}</p>
                  </div>
                ))}
              </div>
            )}

            <form onSubmit={handlePostComment} className="space-y-1.5">
              {replyTo && (
                <div className="flex items-center justify-between text-[11px] text-slate-500 bg-[var(--bg-subtle)] px-2.5 py-1 rounded-lg">
                  <span>Replying to {replyTo.author.displayName}</span>
                  <button type="button" onClick={() => setReplyTo(null)} className="underline">
                    Cancel
                  </button>
                </div>
              )}
              <div className="flex gap-2">
                <input
                  type="text"
                  value={commentDraft}
                  onChange={(e) => setCommentDraft(e.target.value)}
                  placeholder={user ? "Add a civic update or comment..." : "Sign in to comment"}
                  disabled={!user}
                  className="flex-1 rounded-xl border border-[var(--border-subtle)] bg-transparent px-3 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-[#0F52BA]/30"
                />
                <button
                  type="submit"
                  disabled={!user || !commentDraft.trim()}
                  className="rounded-xl bg-[#0F52BA] px-3.5 py-1.5 text-xs font-medium text-white disabled:opacity-50"
                >
                  Post
                </button>
              </div>
            </form>
          </div>
        )}
      </div>
    </article>
  );
}
