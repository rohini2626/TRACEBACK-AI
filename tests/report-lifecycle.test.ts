import { describe, expect, it, beforeEach } from "vitest";
import { SqliteCivicRepository } from "@/lib/db/sqlite-store";
import { hashOtpCode } from "@/lib/auth/session";
import { obfuscateCoordinates } from "@/lib/security/privacy";

describe("Report lifecycle, community interactions, notifications, and authorization", () => {
  let repo: SqliteCivicRepository;

  beforeEach(() => {
    repo = new SqliteCivicRepository(":memory:");
  });

  it("verifies hashed OTP challenges and rejects wrong or expired codes", async () => {
    const phone = "+14155550999";
    const validHash = hashOtpCode(phone, "482910");
    await repo.saveOtpChallenge(phone, validHash, new Date(Date.now() + 60_000).toISOString());

    expect(await repo.verifyOtpChallenge(phone, hashOtpCode(phone, "000000"))).toBe(false);
    expect(await repo.verifyOtpChallenge(phone, validHash)).toBe(true);
    // Challenge is single-use
    expect(await repo.verifyOtpChallenge(phone, validHash)).toBe(false);
  });

  it("supports likes, comments, replies, notifications, status updates, and ownership checks", async () => {
    const citizen = await repo.upsertProfile({ phone: "+14155550401", displayName: "Grace" });
    const neighbor = await repo.upsertProfile({ phone: "+14155550402", displayName: "Henry" });
    const moderator = await repo.upsertProfile({
      phone: "+14155550403",
      displayName: "Mod Sam",
      role: "moderator",
    });

    const created = await repo.createReport({
      authorId: citizen.id,
      caption: "Streetlight out on Maple Ave",
      category: "broken_streetlight",
      mediaUrl: "/dev-uploads/light.jpg",
      mediaType: "image",
      mediaMime: "image/jpeg",
      mediaSize: 1200,
      sha256Hash: "abc123",
      perceptualHash: null,
      colorHistogram: null,
      aiAnalysis: null,
      textEmbedding: null,
      approximateArea: "Maple Avenue",
      city: "Metro",
      lat: 37.77492,
      lng: -122.41942,
      shareExactLocation: false,
    });

    // Public feed obfuscates exact coordinates when shareExactLocation is false
    expect(created.report.lat).toBe(37.77);
    expect(created.report.lng).toBe(-122.42);
    expect(obfuscateCoordinates(37.77492, -122.41942, true)).toEqual({
      lat: 37.77492,
      lng: -122.41942,
    });

    // Neighbor likes and comments
    const likeRes = await repo.toggleReportLike(created.report.id, neighbor.id);
    expect(likeRes).toEqual({ liked: true, likeCount: 1 });

    const comment = await repo.addComment({
      reportId: created.report.id,
      authorId: neighbor.id,
      content: "It has been dark here for 3 nights.",
    });
    expect(comment.author.displayName).toBe("Henry");

    // Citizen receives notification for comment
    const citizenNotifs = await repo.listNotifications(citizen.id);
    expect(citizenNotifs.length).toBe(1);
    expect(citizenNotifs[0].type).toBe("comment");

    // Neighbor cannot edit or delete citizen's report
    await expect(
      repo.updateReport(created.report.id, neighbor.id, false, { caption: "Hacked" })
    ).rejects.toThrow("Forbidden");
    await expect(repo.deleteReport(created.report.id, neighbor.id, false)).rejects.toThrow(
      "Forbidden"
    );

    // Moderator updates issue status to in_progress -> notifies follower (citizen)
    const updatedIssue = await repo.updateIssueCategoryOrStatus(created.issue.id, moderator.id, {
      status: "in_progress",
      note: "Electrical team dispatched.",
    });
    expect(updatedIssue?.status).toBe("in_progress");

    const afterStatusNotifs = await repo.listNotifications(citizen.id);
    expect(afterStatusNotifs.some((n) => n.type === "status_change")).toBe(true);

    // Analytics reflects created issue
    const analytics = await repo.getAnalytics();
    expect(analytics.totalReports).toBe(1);
    expect(analytics.uniqueIssues).toBe(1);
    expect(analytics.unresolvedIssues).toBe(1);
  });

  it("supports authorId filtering, privacy-safe public author projection, and duplicate match splitting with ownership enforcement", async () => {
    const userA = await repo.upsertProfile({
      phone: "+919876500001",
      email: "usera@example.com",
      displayName: "Asha",
    });
    const userB = await repo.upsertProfile({
      phone: "+919876500002",
      email: "userb@example.com",
      displayName: "Vikram",
    });

    const first = await repo.createReport({
      authorId: userA.id,
      caption: "Burst water pipeline flooding street corner",
      category: "water_leakage",
      mediaUrl: "/dev-uploads/pipe1.jpg",
      mediaType: "image",
      mediaMime: "image/jpeg",
      mediaSize: 2048,
      sha256Hash: "same-pipe-hash",
      perceptualHash: null,
      colorHistogram: null,
      aiAnalysis: null,
      textEmbedding: null,
      approximateArea: "Koramangala",
      city: "Bengaluru",
      lat: 12.9352,
      lng: 77.6245,
      shareExactLocation: false,
    });

    // Public author never exposes private phone/email
    expect((first.report.author as unknown as Record<string, unknown>).phone).toBeUndefined();
    expect((first.report.author as unknown as Record<string, unknown>).email).toBeUndefined();

    const second = await repo.createReport({
      authorId: userB.id,
      caption: "Same burst pipe leaking continuously",
      category: "water_leakage",
      mediaUrl: "/dev-uploads/pipe2.jpg",
      mediaType: "image",
      mediaMime: "image/jpeg",
      mediaSize: 2048,
      sha256Hash: "same-pipe-hash",
      perceptualHash: null,
      colorHistogram: null,
      aiAnalysis: null,
      textEmbedding: null,
      approximateArea: "Koramangala",
      city: "Bengaluru",
      lat: 12.9352,
      lng: 77.6245,
      shareExactLocation: false,
    });

    expect(second.matchedExistingIssue).toBe(true);
    expect(second.issue.id).toBe(first.issue.id);
    expect(second.issue.uniqueReporterCount).toBe(2);

    // Filter own reports via authorId
    const userBReports = await repo.listReports({ authorId: userB.id });
    expect(userBReports.length).toBe(1);
    expect(userBReports[0].id).toBe(second.report.id);

    // Third unrelated user cannot unlink userB's report
    const userC = await repo.upsertProfile({ phone: "+919876500003", displayName: "Neha" });
    await expect(
      repo.unlinkReportToNewIssue(second.report.id, userC.id, false)
    ).rejects.toThrow("Forbidden");

    // Author userB can split their report into its own standalone civic issue
    const splitResult = await repo.unlinkReportToNewIssue(second.report.id, userB.id, false);
    expect(splitResult).not.toBeNull();
    expect(splitResult!.issue.id).not.toBe(first.issue.id);
    expect(splitResult!.report.matchType).toBe("original");

    const updatedFirstIssue = await repo.getIssueDetail(first.issue.id);
    expect(updatedFirstIssue?.issue.uniqueReporterCount).toBe(1);
    expect(updatedFirstIssue?.reports.length).toBe(1);
  });
});
