import { STATUS_LABEL, type PostStatus } from "@/data/posts";
import { cn } from "@/lib/utils";

/** Puce d'état d'une actualité ; « publié » et « à confirmer » ressortent (accent), le reste est discret. */
export function StatusChip({ status }: { status: PostStatus }) {
  return <span className={cn("status-chip", (status === "published" || status === "pending") && "status-open")}>{STATUS_LABEL[status]}</span>;
}
