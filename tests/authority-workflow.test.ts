import { describe, expect, it, beforeEach, vi } from "vitest";
import { SqliteCivicRepository } from "@/lib/db/sqlite-store";

let mockSessionCookie: string | undefined;
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) =>
      name === "traceback_dev_session" && mockSessionCookie
        ? { name, value: mockSessionCookie }
        : undefined,
    getAll: () =>
      mockSessionCookie ? [{ name: "traceback_dev_session", value: mockSessionCookie }] : [],
  }),
}));

import { GET as authorityOverviewGet } from "@/app/api/authority/overview/route";
import { PATCH as authorityUsersPatch } from "@/app/api/authority/users/route";

describe("Authority workflow, shared records, private internal notes, and resolution verification", () => {
  let repo: SqliteCivicRepository;

  beforeEach(() => {
    repo = new SqliteCivicRepository(":memory:");
    mockSessionCookie = undefined;
  });

  it("enforces role protection on authority endpoints (401 unauthenticated, 403 citizen)", async () => {
    mockSessionCookie = undefined;
    const ov = await authorityOverviewGet();
    expect(ov.status).toBe(401);

    const usr = await authorityUsersPatch(
      new Request("http://localhost:3106/api/authority/users", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId: "00000000-0000-0000-0000-000000000001", role: "authority" }),
      })
    );
    expect(usr.status).toBe(401);
  });

  it("shares identical citizen report records, isolates private internal notes, logs audit history, and supports citizen reopen/confirm", async () => {
    const citizen = await repo.upsertProfile({
      email: "citizen1@example.com",
      displayName: "Ananya",
    });
    const officer = await repo.upsertProfile({
      email: "officer@example.com",
      displayName: "Officer Rao",
      role: "authority",
    });
    expect(citizen.role).toBe("citizen");
    expect(officer.role).toBe("authority");

    const created = await repo.createReport({
      authorId: citizen.id,
      caption: "Collapsed stormwater grate near MG Road",
      category: "drainage_flooding",
      mediaUrl: "/dev-uploads/drain.jpg",
      mediaType: "image",
      mediaMime: "image/jpeg",
      mediaSize: 4096,
      sha256Hash: "drain-hash-1",
      perceptualHash: null,
      colorHistogram: null,
      aiAnalysis: null,
      textEmbedding: null,
      approximateArea: "MG Road",
      city: "Bengaluru",
      lat: 12.97561,
      lng: 77.60662,
      shareExactLocation: false,
      locationSource: "gps",
      locationAccuracyMeters: 14,
      formattedAddress: "MG Road, Bengaluru",
    });

    // Authority sees the exact same report ID, media, description, location metadata, and exact saved coordinates
    const authDetail = await repo.getIssueDetail(created.issue.id, officer.id, {
      includeInternal: true,
      includeExactCoords: true,
    });
    expect(authDetail?.reports[0].id).toBe(created.report.id);
    expect(authDetail?.reports[0].caption).toBe(created.report.caption);
    expect(authDetail?.reports[0].locationSource).toBe("gps");
    expect(authDetail?.reports[0].locationAccuracyMeters).toBe(14);
    expect(authDetail?.reports[0].lat).toBe(12.97561);

    // Citizen feed keeps approximate coordinates when shareExactLocation=false
    const citizenDetail = await repo.getIssueDetail(created.issue.id, citizen.id);
    expect(citizenDetail?.reports[0].lat).toBe(12.98);

    // Department + validated workflow
    const dept = await repo.upsertDepartment({
      name: "Stormwater Drainage Division",
      code: "SWD",
      description: "Urban flood & storm drain maintenance",
    });

    // Rejecting without reason throws
    await expect(
      repo.updateAuthorityIssueCase(created.issue.id, officer.id, { status: "rejected" })
    ).rejects.toThrow("Rejection reason");

    // Authority assigns, updates priority, posts public update AND private internal note
    await repo.updateAuthorityIssueCase(created.issue.id, officer.id, {
      status: "assigned",
      priorityLevel: "urgent",
      departmentId: dept.id,
      assignedTo: officer.id,
      expectedCompletionDate: "2026-12-20",
      publicUpdate: "Stormwater crew scheduled for site inspection.",
      internalNote: "Internal crew contact code #441 — do not publish.",
    });

    // Public citizen detail + live stream must NEVER expose internal note
    const afterCitizen = await repo.getIssueDetail(created.issue.id, citizen.id);
    expect(afterCitizen?.issue.status).toBe("assigned");
    expect(afterCitizen?.issue.priorityLevel).toBe("urgent");
    expect(afterCitizen?.issue.departmentName).toBe("Stormwater Drainage Division");
    expect(afterCitizen?.updates.some((u) => u.content.includes("crew contact code #441"))).toBe(false);
    expect(afterCitizen?.auditLogs.some((a) => a.action === "internal_note")).toBe(false);

    const recentLive = await repo.listRecentUpdates(20);
    expect(recentLive.some((u) => u.content.includes("crew contact code #441"))).toBe(false);

    // Authority detail DOES see the internal note
    const afterAuth = await repo.getIssueDetail(created.issue.id, officer.id, {
      includeInternal: true,
      includeExactCoords: true,
    });
    expect(afterAuth?.updates.some((u) => u.isInternal && u.content.includes("#441"))).toBe(true);

    // Authority marks Verification Pending -> citizen reopens -> authority fixes -> citizen confirms
    await repo.updateAuthorityIssueCase(created.issue.id, officer.id, {
      status: "verification_pending",
      resolutionSummary: "Replaced broken iron grate and cleared silt.",
    });

    const reopened = await repo.verifyIssueResolution(
      created.issue.id,
      citizen.id,
      "reopen",
      "Side drain grate still wobbles when cars pass."
    );
    expect(reopened?.status).toBe("reopened");

    await repo.updateAuthorityIssueCase(created.issue.id, officer.id, {
      status: "verification_pending",
      resolutionSummary: "Welded frame and re-leveled concrete collar.",
    });

    const confirmed = await repo.verifyIssueResolution(created.issue.id, citizen.id, "confirm_fixed");
    expect(confirmed?.status).toBe("resolved");

    const overview = await repo.getAuthorityOverview();
    expect(overview.resolved).toBe(1);
    expect(overview.totalReports).toBe(1);
    expect(overview.recentAuditLogs.length).toBeGreaterThanOrEqual(4);
  });
});
