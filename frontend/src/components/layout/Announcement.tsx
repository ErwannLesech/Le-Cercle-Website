import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useI18n } from "@/contexts/AppProviders";

/** Bandeau d'annonce (kit : `.topbar`) : fermé pour la session une fois écarté. */
export function Announcement() {
  const { t } = useI18n();
  const [visible, setVisible] = useState(false);
  useEffect(() => setVisible(sessionStorage.getItem("le-cercle-announcement") !== "dismissed"), []);
  if (!visible) return null;
  return (
    <div className="topbar">
      <div className="wrap">
        <Link to="/recrutement">
          <i aria-hidden="true" />
          {t.announcement}
        </Link>
        <button
          type="button"
          aria-label={t.dismiss}
          onClick={() => {
            sessionStorage.setItem("le-cercle-announcement", "dismissed");
            setVisible(false);
          }}
        >
          ×
        </button>
      </div>
    </div>
  );
}
