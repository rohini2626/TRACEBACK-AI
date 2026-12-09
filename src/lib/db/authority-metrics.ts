import type {
  CivicCategory,
  CivicDepartment,
  CivicIssue,
  IssueAuditLogItem,
  PriorityLevel,
  UserProfile,
} from "@/types/civic";
import type { AuthorityOverviewSummary } from "@/lib/db/types";

/**
 * Computes authority overview metrics directly from database issue/report/audit collections.
 * Never invents hardcoded statistics or fake operational counts.
 */
export function buildAuthorityOverviewSummary(params: {
  issues: CivicIssue[];
  totalReports: number;
  departments: CivicDepartment[];
  officers: UserProfile[];
  recentAuditLogs: IssueAuditLogItem[];
}): AuthorityOverviewSummary {
  const { issues, totalReports, departments, officers, recentAuditLogs } = params;

  const statusCounts = new Map<CivicIssue["status"], number>();
  const catCounts = new Map<CivicCategory, number>();
  const areaCounts = new Map<string, number>();
  const deptCounts = new Map<string, number>();
  const prioCounts = new Map<PriorityLevel, number>([
    ["urgent", 0],
    ["high", 0],
    ["medium", 0],
    ["low", 0],
  ]);

  for (const issue of issues) {
    statusCounts.set(issue.status, (statusCounts.get(issue.status) ?? 0) + 1);
    catCounts.set(issue.category, (catCounts.get(issue.category) ?? 0) + 1);

    const areaKey = issue.approximateArea || "Unspecified area";
    areaCounts.set(areaKey, (areaCounts.get(areaKey) ?? 0) + 1);

    const deptKey = issue.departmentName || "Unassigned";
    deptCounts.set(deptKey, (deptCounts.get(deptKey) ?? 0) + 1);

    const prio = issue.priorityLevel ?? "medium";
    prioCounts.set(prio, (prioCounts.get(prio) ?? 0) + 1);
  }

  return {
    totalReports,
    totalIssues: issues.length,
    newSubmitted: statusCounts.get("reported") ?? 0,
    underReview: statusCounts.get("under_review") ?? 0,
    approved: (statusCounts.get("approved") ?? 0) + (statusCounts.get("acknowledged") ?? 0),
    assigned: statusCounts.get("assigned") ?? 0,
    inProgress: statusCounts.get("in_progress") ?? 0,
    verificationPending: statusCounts.get("verification_pending") ?? 0,
    resolved: statusCounts.get("resolved") ?? 0,
    reopened: statusCounts.get("reopened") ?? 0,
    rejected: statusCounts.get("rejected") ?? 0,
    duplicate: statusCounts.get("duplicate") ?? 0,
    byCategory: Array.from(catCounts.entries())
      .map(([category, count]) => ({ category, count }))
      .sort((a, b) => b.count - a.count),
    byArea: Array.from(areaCounts.entries())
      .map(([area, count]) => ({ area, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 12),
    byDepartment: Array.from(deptCounts.entries())
      .map(([department, count]) => ({ department, count }))
      .sort((a, b) => b.count - a.count),
    byPriority: Array.from(prioCounts.entries()).map(([priority, count]) => ({
      priority,
      count,
    })),
    recentAuditLogs,
    departments,
    officers,
  };
}

export function filterAuthorityIssuesList(
  issues: CivicIssue[],
  filters?: {
    search?: string;
    category?: CivicCategory | "all";
    status?: CivicIssue["status"] | "all";
    priority?: PriorityLevel | "all";
    departmentId?: string | "all";
    area?: string;
    dateFrom?: string;
  }
): CivicIssue[] {
  let list = [...issues];
  if (!filters) return list;

  if (filters.category && filters.category !== "all") {
    list = list.filter((i) => i.category === filters.category);
  }
  if (filters.status && filters.status !== "all") {
    list = list.filter((i) => i.status === filters.status);
  }
  if (filters.priority && filters.priority !== "all") {
    list = list.filter((i) => i.priorityLevel === filters.priority);
  }
  if (filters.departmentId && filters.departmentId !== "all") {
    if (filters.departmentId === "unassigned") {
      list = list.filter((i) => !i.departmentId);
    } else {
      list = list.filter((i) => i.departmentId === filters.departmentId);
    }
  }
  if (filters.area?.trim()) {
    const a = filters.area.trim().toLowerCase();
    list = list.filter(
      (i) =>
        i.approximateArea.toLowerCase().includes(a) || i.city.toLowerCase().includes(a)
    );
  }
  if (filters.dateFrom) {
    const minMs = new Date(filters.dateFrom).getTime();
    if (Number.isFinite(minMs)) {
      list = list.filter((i) => new Date(i.createdAt).getTime() >= minMs);
    }
  }
  if (filters.search?.trim()) {
    const q = filters.search.trim().toLowerCase();
    list = list.filter(
      (i) =>
        i.id.toLowerCase().includes(q) ||
        i.title.toLowerCase().includes(q) ||
        i.summary.toLowerCase().includes(q) ||
        i.approximateArea.toLowerCase().includes(q) ||
        i.city.toLowerCase().includes(q) ||
        (i.departmentName?.toLowerCase().includes(q) ?? false) ||
        (i.assignedToName?.toLowerCase().includes(q) ?? false)
    );
  }
  return list;
}
