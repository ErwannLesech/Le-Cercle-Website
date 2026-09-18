import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { X } from "lucide-react";
import { useI18n } from "@/contexts/AppProviders";

export function Announcement() {
  const { t } = useI18n();
  const [visible, setVisible] = useState(false);
  useEffect(() => setVisible(sessionStorage.getItem("le-cercle-announcement") !== "dismissed"), []);
  if (!visible) return null;
  return (
    <div className="relative z-50 flex min-h-8 items-center justify-center bg-primary px-10 text-center text-xs font-semibold text-primary-foreground">
      <Link to="/recrutement" className="rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-foreground">
        {t.announcement}
      </Link>
      <button
        type="button"
        aria-label={t.dismiss}
        className="absolute right-3 grid size-7 place-items-center rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-foreground"
        onClick={() => {
          sessionStorage.setItem("le-cercle-announcement", "dismissed");
          setVisible(false);
        }}
      >
        <X className="size-3.5" />
      </button>
    </div>
  );
}
