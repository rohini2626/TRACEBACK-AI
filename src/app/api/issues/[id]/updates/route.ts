import { NextResponse } from "next/server";
import { requireAuthenticatedUser, isAuthorityRole, AuthError } from "@/lib/auth/session";
import { getRepository } from "@/lib/db";
import { validateUploadedMedia, containsBasicSpam } from "@/lib/security/validation";
import { stripMediaLocationMetadata } from "@/lib/security/media-sanitizer";
import { storeCivicMedia } from "@/lib/storage/media-storage";
import { ISSUE_STATUSES, type IssueStatus } from "@/types/civic";

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = await requireAuthenticatedUser();
    const { id } = await context.params;
    const formData = await req.formData();

    const content = String(formData.get("content") ?? "").trim();
    if (content.length < 3 || content.length > 1500) {
      return NextResponse.json(
        { error: "Update description must be between 3 and 1500 characters." },
        { status: 400 }
      );
    }
    if (containsBasicSpam(content)) {
      return NextResponse.json({ error: "Update rejected by spam filter." }, { status: 400 });
    }

    const rawType = String(formData.get("updateType") ?? "community_update");
    const isMod = isAuthorityRole(user.role);
    const requestedInternal = String(formData.get("isInternal") ?? "false") === "true";
    if (requestedInternal && !isMod) {
      return NextResponse.json(
        { error: "Only authority officers can create internal notes." },
        { status: 403 }
      );
    }

    let updateType: "community_update" | "status_change" | "resolution_evidence" | "moderator_note" =
      rawType === "resolution_evidence"
        ? "resolution_evidence"
        : rawType === "status_change" && isMod
        ? "status_change"
        : rawType === "moderator_note" && isMod
        ? "moderator_note"
        : "community_update";

    let newStatus: IssueStatus | null = null;
    const rawNewStatus = formData.get("newStatus");
    if (rawNewStatus && String(rawNewStatus).trim() !== "") {
      if (!isMod) {
        return NextResponse.json(
          { error: "Only moderators can directly change official issue tracking status. You can submit resolution evidence instead." },
          { status: 403 }
        );
      }
      const candidate = String(rawNewStatus);
      if ((ISSUE_STATUSES as readonly string[]).includes(candidate)) {
        newStatus = candidate as IssueStatus;
        updateType = "status_change";
      }
    }

    let mediaUrl: string | null = null;
    let mediaType: "image" | "video" | null = null;
    const file = formData.get("file");
    if (file instanceof File && file.size > 0) {
      const rawBuffer = Buffer.from(await file.arrayBuffer());
      const validated = validateUploadedMedia(rawBuffer, file.type, file.name);
      if (!validated.ok) {
        return NextResponse.json({ error: validated.error }, { status: 400 });
      }
      const sanitizedBuffer = await stripMediaLocationMetadata(rawBuffer, validated.value);
      const stored = await storeCivicMedia(
        sanitizedBuffer,
        user.id,
        validated.value.extension,
        validated.value.mime
      );
      mediaUrl = stored.url;
      mediaType = validated.value.mediaType;
    }

    const verifiedAuthorityNote = isMod && formData.get("verifiedAuthorityNote")
      ? String(formData.get("verifiedAuthorityNote"))
      : undefined;

    const repo = getRepository();
    const update = await repo.addIssueUpdate({
      issueId: id,
      authorId: user.id,
      updateType,
      content,
      mediaUrl,
      mediaType,
      newStatus,
      verifiedAuthorityNote,
      isInternal: requestedInternal || updateType === "moderator_note",
    });

    return NextResponse.json({ update }, { status: 201 });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Failed to post update." },
      { status: 500 }
    );
  }
}
