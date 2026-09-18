import { useEffect } from "react";

function setMetaDescription(content: string) {
  let tag = document.querySelector('meta[name="description"]');
  if (!tag) {
    tag = document.createElement("meta");
    tag.setAttribute("name", "description");
    document.head.appendChild(tag);
  }
  tag.setAttribute("content", content);
}

// Remplace le head() SSR de TanStack Start, absent en SPA classique : pose
// <title> et la meta description par page au montage.
export function usePageMeta(title: string, description?: string) {
  useEffect(() => {
    document.title = title;
    if (description) setMetaDescription(description);
  }, [title, description]);
}
