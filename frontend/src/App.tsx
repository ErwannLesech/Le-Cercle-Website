import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { AppProviders } from "@/contexts/AppProviders";
import { ToastProvider } from "@/components/feedback/Toast";
import { SiteLayout } from "@/components/layout/SiteLayout";
import { Home } from "@/pages/Home";
import { ComingSoon } from "@/pages/ComingSoon";
import { NotFound } from "@/pages/NotFound";
import { News } from "@/pages/News";
import { NewsDetail } from "@/pages/NewsDetail";
import { Login } from "@/pages/Login";
import { Recruitment } from "@/pages/Recruitment";
import { AdminLayout } from "@/pages/admin/AdminLayout";
import { AdminPosts } from "@/pages/admin/AdminPosts";
import { AdminPostEditor } from "@/pages/admin/AdminPostEditor";

function App() {
  return (
    <AppProviders>
      <ToastProvider>
        <BrowserRouter>
          <SiteLayout>
            <Routes>
              <Route path="/" element={<Home />} />
              <Route path="/actualites" element={<News />} />
              <Route path="/actualites/:slug" element={<NewsDetail />} />
              <Route path="/connexion" element={<Login />} />
              <Route path="/admin" element={<AdminLayout />}>
                <Route index element={<Navigate to="actualites" replace />} />
                <Route path="actualites" element={<AdminPosts />} />
                <Route path="actualites/nouveau" element={<AdminPostEditor />} />
                <Route path="actualites/:id" element={<AdminPostEditor />} />
              </Route>
              <Route path="/events" element={<ComingSoon page="events" />} />
              <Route path="/classement" element={<ComingSoon page="ladder" />} />
              <Route path="/createurs" element={<ComingSoon page="creators" />} />
              <Route path="/partenaires" element={<ComingSoon page="partners" />} />
              <Route path="/recrutement" element={<Recruitment />} />
              <Route path="*" element={<NotFound />} />
            </Routes>
          </SiteLayout>
        </BrowserRouter>
      </ToastProvider>
    </AppProviders>
  );
}

export default App;
