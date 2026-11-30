"use client";

// The form sidebar of the old site (Frappe 14 form/sidebar; owner, 30-11-2026: every form's left column),
// top to bottom:
//   Assigned To   each assignee (a click opens nothing; × removes the assignment), + opens "Add to ToDo";
//   Attachments   "Attach File", then each file (a lock when private; × removes it after a confirm);
//   Tags          each tag (× removes it), "Add a tag ..." adds one on Enter;
//   ♥ likes · 💬 comments;  who last edited it, and who created it.
// "Shared With" and "Follow" are not drawn: sharing gave access the module grants by role, and following
// sent change e-mails this module does not send.
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Lock, MessageSquare, Paperclip, Plus, Tag, Unlock, UserPlus, X } from "lucide-react";
import { toast } from "sonner";
import { addTagsAction, endAssignmentAction, removeTagAction } from "@/app/purchase/collab-actions";
import { removeAttachmentAction } from "@/app/purchase/orders/activity-actions";
import type { LikeInfo, LikeKind } from "@/lib/purchase/like-rules";
import { AttachDialog } from "../activity/AttachDialog";
import { When } from "../activity/bits";
import { ConfirmDialog } from "../form/Grid";
import { LikeButton } from "../likes/LikeButton";
import { AssignToDialog } from "./CollabDialogs";

type Person = { email: string; name: string; at: string } | null;
const HEAD = "mb-2 flex items-center gap-1.5 text-xs font-medium text-gray-500";

/** Assigned To: the record's open assignments, + to assign. */
export function AssignedToSection({ doctype, recordId, people, viewer, canEdit }: { doctype: string; recordId: string; people: { email: string; name: string }[]; viewer: string; canEdit: boolean }) {
  const router = useRouter();
  const [adding, setAdding] = useState(false);
  const remove = async (email: string) => {
    const r = await endAssignmentAction(doctype, recordId, email, false);
    if (!r.ok) return void toast.error(r.error);
    router.refresh();
  };
  return (
    <section>
      <h3 className={HEAD}>
        <UserPlus className="h-3.5 w-3.5" aria-hidden /> Assigned To
      </h3>
      <ul className="space-y-1.5">
        {people.map((p) => (
          <li key={p.email} className="flex items-center gap-1.5 rounded-md bg-gray-100 px-2 py-1 text-[13px] text-gray-800">
            <span className="min-w-0 flex-1 truncate" title={p.email}>{p.name || p.email}</span>
            {canEdit && (
              <button type="button" className="shrink-0 rounded p-0.5 text-gray-500 hover:bg-gray-200" aria-label={`Remove ${p.name}`} onClick={() => void remove(p.email)}>
                <X className="h-3.5 w-3.5" aria-hidden />
              </button>
            )}
          </li>
        ))}
        {canEdit && (
          <li>
            <button type="button" className="flex h-7 w-7 items-center justify-center rounded-full bg-gray-100 text-gray-600 hover:bg-gray-200" aria-label="Assign" title="Assign" onClick={() => setAdding(true)}>
              <Plus className="h-3.5 w-3.5" aria-hidden />
            </button>
          </li>
        )}
      </ul>
      {adding && (
        <AssignToDialog
          doctype={doctype}
          ids={[recordId]}
          viewer={viewer}
          onClose={() => setAdding(false)}
          onDone={() => {
            setAdding(false);
            router.refresh();
          }}
        />
      )}
    </section>
  );
}

/** Tags: each with ×, and "Add a tag ...". */
export function TagsSection({ doctype, recordId, tags, canEdit }: { doctype: string; recordId: string; tags: string[]; canEdit: boolean }) {
  const router = useRouter();
  const [text, setText] = useState("");
  const add = async () => {
    const t = text.trim();
    if (!t) return;
    const r = await addTagsAction(doctype, [recordId], [t]);
    if (!r.ok) return void toast.error(r.error);
    setText("");
    router.refresh();
  };
  const remove = async (tag: string) => {
    const r = await removeTagAction(doctype, recordId, tag);
    if (!r.ok) return void toast.error(r.error);
    router.refresh();
  };
  return (
    <section>
      <h3 className={HEAD}>
        <Tag className="h-3.5 w-3.5" aria-hidden /> Tags
      </h3>
      <div className="flex flex-wrap gap-1.5">
        {tags.map((t) => (
          <span key={t} className="inline-flex max-w-full items-center gap-1 rounded-full bg-gray-100 px-2 py-0.5 text-xs text-gray-700">
            <span className="truncate">{t}</span>
            {canEdit && (
              <button type="button" className="text-gray-400 hover:text-gray-700" aria-label={`Remove tag ${t}`} onClick={() => void remove(t)}>
                <X className="h-3 w-3" aria-hidden />
              </button>
            )}
          </span>
        ))}
      </div>
      {canEdit && (
        <input
          type="text"
          value={text}
          placeholder="Add a tag ..."
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              void add();
            }
          }}
          className="mt-1.5 w-full rounded-md border border-transparent bg-transparent px-1 py-1 text-[13px] text-gray-700 placeholder:text-gray-400 hover:border-gray-200 focus:border-gray-300 focus:bg-white"
          maxLength={140}
        />
      )}
    </section>
  );
}

export interface RecordAttachment {
  id: string;
  fileName: string;
  isPrivate: boolean;
  href: string;
}

/** A Stock or master record's sidebar. */
export function RecordSidebar(p: {
  doctype: string;
  recordId: string;
  /** The record's list segment (its attachments are posted there). */
  segment: string;
  likeKind: LikeKind;
  likes: LikeInfo;
  canLike: boolean;
  viewer: string;
  canEdit: boolean;
  canAttach: boolean;
  assignees: { email: string; name: string }[];
  tags: string[];
  attachments: RecordAttachment[];
  commentCount: number;
  created: Person;
  edited: Person;
}) {
  const router = useRouter();
  const [attaching, setAttaching] = useState(false);
  const [removing, setRemoving] = useState<RecordAttachment | null>(null);
  const [showAll, setShowAll] = useState(false);
  const newestFirst = [...p.attachments].reverse();
  const shown = showAll ? newestFirst : newestFirst.slice(0, 10);
  return (
    <div className="space-y-5 text-[13px] text-gray-600">
      <AssignedToSection doctype={p.doctype} recordId={p.recordId} people={p.assignees} viewer={p.viewer} canEdit={p.canEdit} />
      <section>
        <h3 className={HEAD}>
          <Paperclip className="h-3.5 w-3.5" aria-hidden /> Attachments
        </h3>
        <ul className="space-y-1.5">
          {p.canAttach && (
            <li>
              <button type="button" className="flex w-full items-center justify-between rounded-md bg-gray-100 px-2.5 py-1.5 text-left text-[13px] text-gray-700 hover:bg-gray-200" onClick={() => setAttaching(true)}>
                Attach File <Plus className="h-3.5 w-3.5" aria-hidden />
              </button>
            </li>
          )}
          {shown.map((a) => (
            <li key={a.id} className="flex items-center gap-1.5 rounded-md bg-gray-100 px-2 py-1.5">
              {a.isPrivate ? <Lock className="h-3.5 w-3.5 shrink-0 text-gray-500" aria-label="Private" /> : <Unlock className="h-3.5 w-3.5 shrink-0 text-gray-500" aria-label="Public" />}
              <a href={a.href} target="_blank" rel="noopener noreferrer" title={a.fileName} className="min-w-0 flex-1 truncate text-gray-800 hover:underline">{a.fileName}</a>
              {p.canAttach && (
                <button type="button" className="shrink-0 rounded p-0.5 text-gray-500 hover:bg-gray-200" aria-label={`Remove ${a.fileName}`} onClick={() => setRemoving(a)}>
                  <X className="h-3.5 w-3.5" aria-hidden />
                </button>
              )}
            </li>
          ))}
          {!showAll && newestFirst.length > 10 && (
            <li>
              <button type="button" className="text-xs text-gray-600 hover:underline" onClick={() => setShowAll(true)}>Show All</button>
            </li>
          )}
        </ul>
      </section>
      <TagsSection doctype={p.doctype} recordId={p.recordId} tags={p.tags} canEdit={p.canEdit} />
      <div className="flex items-center gap-1.5 text-gray-500">
        <LikeButton kind={p.likeKind} id={p.recordId} likes={p.likes} canLike={p.canLike} showZero onChange={() => router.refresh()} />
        <span aria-hidden>·</span>
        <span className="inline-flex items-center gap-1" title="Comments">
          <MessageSquare className="h-3.5 w-3.5" aria-hidden /> {p.commentCount}
        </span>
      </div>
      <hr className="border-gray-200" />
      <ul className="space-y-2 text-xs text-gray-500">
        {p.edited && (
          <li>
            <b className="font-semibold text-gray-700">{p.edited.email === p.viewer ? "You" : p.edited.name}</b> edited this · <When at={p.edited.at} />
          </li>
        )}
        {p.created && (
          <li>
            <b className="font-semibold text-gray-700">{p.created.email === p.viewer ? "You" : p.created.name}</b> created this · <When at={p.created.at} />
          </li>
        )}
      </ul>
      {attaching && (
        <AttachDialog
          uploadUrl={`/api/purchase/doc-attachments/${p.segment}/${encodeURIComponent(p.recordId)}`}
          onClose={() => setAttaching(false)}
          onUploaded={() => {
            setAttaching(false);
            router.refresh();
          }}
        />
      )}
      {removing && (
        <ConfirmDialog
          message="Are you sure you want to delete the attachment?"
          onNo={() => setRemoving(null)}
          onYes={async () => {
            const a = removing;
            setRemoving(null);
            const r = await removeAttachmentAction(a.id);
            if (!r.ok) toast.error(r.error);
            else router.refresh();
          }}
        />
      )}
    </div>
  );
}
