import { Navigate } from "react-router-dom";
import { useAuth } from "@/contexts/AppProviders";
import { allowedSections } from "@/nav/adminSections";

/** /admin : renvoie vers la première rubrique que ce compte peut ouvrir. */
export function AdminHome() {
  const { user } = useAuth();
  const first = user ? allowedSections(user)[0] : undefined;
  return first ? <Navigate to={first.to} replace /> : null;
}
