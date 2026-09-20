import { STATUS_LABEL, type PostStatus } from "@/data/posts";
import { cn } from "@/lib/utils";

export function StatusChip({ status }: { status: PostStatus }) {
  return <span className={cn("status-chip", status === "published" && "status-open")}>{STATUS_LABEL[status]}</span>;
}
