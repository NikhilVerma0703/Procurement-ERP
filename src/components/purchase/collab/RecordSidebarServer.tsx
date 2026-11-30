// The form sidebar (collab/FormSidebar.tsx) with its data, for a page that draws its own form — Gate Entry,
// Purchase Receipt (owner, 30-11-2026: every old form had it). Server component.
import { purchaseCan } from "@/lib/purchase/access";
import { openAssignments } from "@/lib/purchase/collab/assignments";
import { tagsOf } from "@/lib/purchase/collab/tags";
import type { DocActivity } from "@/lib/purchase/doc/activity";
import type { DocScreen } from "@/lib/purchase/doc/screens";
import { likesOf, NO_LIKES } from "@/lib/purchase/likes";
import { recordAttachments } from "@/lib/purchase/orders/attachments";
import type { PurchaseUser } from "@/lib/purchase/server/current-user";
import { RecordSidebar } from "./FormSidebar";

export async function RecordSidebarServer({ screen, recordId, user, activity }: { screen: DocScreen; recordId: string; user: PurchaseUser | null | undefined; activity: DocActivity }) {
  const [assigned, tags, attachments, likes] = await Promise.all([
    openAssignments(screen.doctype, [recordId]),
    tagsOf(screen.doctype, [recordId]),
    recordAttachments(screen.doctype, recordId),
    likesOf(screen.key, [recordId], user?.email ?? ""),
  ]);
  return (
    <RecordSidebar
      doctype={screen.doctype}
      recordId={recordId}
      segment={screen.path.replace(/^\/purchase\//, "")}
      likeKind={screen.key}
      likes={likes[recordId] ?? NO_LIKES}
      canLike={purchaseCan(user ?? null, "like")}
      viewer={user?.email ?? ""}
      canEdit={purchaseCan(user ?? null, screen.gate ?? "stock")}
      canAttach={purchaseCan(user ?? null, "attach")}
      assignees={assigned[recordId] ?? []}
      tags={tags[recordId] ?? []}
      attachments={attachments}
      commentCount={activity.items.filter((i) => i.type === "comment").length}
      created={activity.created}
      edited={activity.edited}
    />
  );
}

/** The page's two columns: the sidebar on the left from a wide window, the form and timeline on the right. */
export function WithFormSidebar({ sidebar, children }: { sidebar: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="flex items-start gap-5">
      <aside className="hidden w-[200px] shrink-0 lg:block" aria-label="Form sidebar">{sidebar}</aside>
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}
