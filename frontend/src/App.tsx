import { BrowserRouter, Route, Routes } from "react-router-dom";
import { AppProviders } from "@/contexts/AppProviders";
import { ToastProvider } from "@/components/feedback/Toast";
import { SiteLayout } from "@/components/layout/SiteLayout";
import { ScrollToTop } from "@/components/layout/ScrollToTop";
import { Home } from "@/pages/Home";
import { Ladder } from "@/pages/Ladder";
import { NotFound } from "@/pages/NotFound";
import { News } from "@/pages/News";
import { NewsDetail } from "@/pages/NewsDetail";
import { Contribute } from "@/pages/Contribute";
import { ContributeEditor } from "@/pages/ContributeEditor";
import { Partners } from "@/pages/Partners";
import { Creators } from "@/pages/Creators";
import { Teams } from "@/pages/Teams";
import { TeamDetail } from "@/pages/TeamDetail";
import { Events } from "@/pages/Events";
import { EventDetail } from "@/pages/EventDetail";
import { Login } from "@/pages/Login";
import { Account } from "@/pages/Account";
import { Legal } from "@/pages/Legal";
import { Recruitment } from "@/pages/Recruitment";
import { Coaching } from "@/pages/Coaching";
import { CoachProfile } from "@/pages/CoachProfile";
import { CoachingBooking } from "@/pages/CoachingBooking";
import { MySessions } from "@/pages/MySessions";
import { ParentConsent } from "@/pages/ParentConsent";
import { CoachSpace } from "@/pages/CoachSpace";
import { AdminLayout } from "@/pages/admin/AdminLayout";
import { AdminPosts } from "@/pages/admin/AdminPosts";
import { AdminPostEditor } from "@/pages/admin/AdminPostEditor";
import { AdminPartners } from "@/pages/admin/AdminPartners";
import { AdminPartnerEditor } from "@/pages/admin/AdminPartnerEditor";
import { AdminCreators } from "@/pages/admin/AdminCreators";
import { AdminTeams } from "@/pages/admin/AdminTeams";
import { AdminVisuals } from "@/pages/admin/AdminVisuals";
import { AdminTeamEditor } from "@/pages/admin/AdminTeamEditor";
import { AdminPlayers } from "@/pages/admin/AdminPlayers";
import { AdminPlayerEditor } from "@/pages/admin/AdminPlayerEditor";
import { AdminCreatorEditor } from "@/pages/admin/AdminCreatorEditor";
import { AdminEvents } from "@/pages/admin/AdminEvents";
import { AdminEventEditor } from "@/pages/admin/AdminEventEditor";
import { AdminHome } from "@/pages/admin/AdminHome";
import { AdminPermissions } from "@/pages/admin/AdminPermissions";
import { AdminAudit } from "@/pages/admin/AdminAudit";
import { AdminCoaching } from "@/pages/admin/AdminCoaching";
import { AdminCoachDetail } from "@/pages/admin/AdminCoachDetail";

function App() {
  return (
    <AppProviders>
      <ToastProvider>
        <BrowserRouter>
          <ScrollToTop />
          <SiteLayout>
            <Routes>
              <Route path="/" element={<Home />} />
              <Route path="/actualites" element={<News />} />
              <Route path="/actualites/:slug" element={<NewsDetail />} />
              <Route path="/contribuer" element={<Contribute />} />
              <Route path="/contribuer/nouveau" element={<ContributeEditor />} />
              <Route path="/contribuer/:id" element={<ContributeEditor />} />
              <Route path="/connexion" element={<Login />} />
              <Route path="/compte" element={<Account />} />
              <Route path="/admin" element={<AdminLayout />}>
                <Route index element={<AdminHome />} />
                <Route path="permissions" element={<AdminPermissions />} />
                <Route path="journal" element={<AdminAudit />} />
                <Route path="visuels" element={<AdminVisuals />} />
                <Route path="actualites" element={<AdminPosts />} />
                <Route path="actualites/nouveau" element={<AdminPostEditor />} />
                <Route path="actualites/:id" element={<AdminPostEditor />} />
                <Route path="partenaires" element={<AdminPartners />} />
                <Route path="partenaires/nouveau" element={<AdminPartnerEditor />} />
                <Route path="partenaires/:id" element={<AdminPartnerEditor />} />
                <Route path="evenements" element={<AdminEvents />} />
                <Route path="evenements/nouveau" element={<AdminEventEditor />} />
                <Route path="evenements/:id" element={<AdminEventEditor />} />
                <Route path="equipes" element={<AdminTeams />} />
                <Route path="equipes/nouveau" element={<AdminTeamEditor />} />
                <Route path="equipes/:id" element={<AdminTeamEditor />} />
                <Route path="joueurs" element={<AdminPlayers />} />
                <Route path="joueurs/nouveau" element={<AdminPlayerEditor />} />
                <Route path="joueurs/:id" element={<AdminPlayerEditor />} />
                <Route path="createurs" element={<AdminCreators />} />
                <Route path="createurs/nouveau" element={<AdminCreatorEditor />} />
                <Route path="createurs/:id" element={<AdminCreatorEditor />} />
                <Route path="coaching" element={<AdminCoaching />} />
                <Route path="coaching/coachs/:id" element={<AdminCoachDetail />} />
              </Route>
              <Route path="/equipes" element={<Teams />} />
              <Route path="/equipes/:slug" element={<TeamDetail />} />
              <Route path="/events" element={<Events />} />
              <Route path="/events/:slug" element={<EventDetail />} />
              <Route path="/classement" element={<Ladder />} />
              <Route path="/createurs" element={<Creators />} />
              <Route path="/partenaires" element={<Partners />} />
              <Route path="/recrutement" element={<Recruitment />} />
              <Route path="/coaching" element={<Coaching />} />
              <Route path="/coaching/mes-seances" element={<MySessions />} />
              <Route path="/coaching/espace" element={<CoachSpace />} />
              <Route path="/coaching/reservation/:id" element={<CoachingBooking />} />
              <Route path="/coaching/accord/:token" element={<ParentConsent />} />
              <Route path="/coaching/:slug" element={<CoachProfile />} />
              <Route path="/mentions-legales" element={<Legal kind="notice" />} />
              <Route path="/cgu" element={<Legal kind="terms" />} />
              <Route path="/confidentialite" element={<Legal kind="privacy" />} />
              <Route path="/cookies" element={<Legal kind="cookies" />} />
              <Route path="/cgv-coaching" element={<Legal kind="coaching_terms" />} />
              <Route path="/charte-coach" element={<Legal kind="coach_charter" />} />
              <Route path="*" element={<NotFound />} />
            </Routes>
          </SiteLayout>
        </BrowserRouter>
      </ToastProvider>
    </AppProviders>
  );
}

export default App;
