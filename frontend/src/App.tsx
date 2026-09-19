import { BrowserRouter, Route, Routes } from "react-router-dom";
import { AppProviders } from "@/contexts/AppProviders";
import { SiteLayout } from "@/components/layout/SiteLayout";
import { Home } from "@/pages/Home";
import { ComingSoon } from "@/pages/ComingSoon";
import { NotFound } from "@/pages/NotFound";

function App() {
  return (
    <AppProviders>
      <BrowserRouter>
        <SiteLayout>
          <Routes>
            <Route path="/" element={<Home />} />
            <Route path="/actualites" element={<ComingSoon page="news" />} />
            <Route path="/events" element={<ComingSoon page="events" />} />
            <Route path="/classement" element={<ComingSoon page="ladder" />} />
            <Route path="/createurs" element={<ComingSoon page="creators" />} />
            <Route path="/partenaires" element={<ComingSoon page="partners" />} />
            <Route path="/recrutement" element={<ComingSoon page="recruitment" />} />
            <Route path="*" element={<NotFound />} />
          </Routes>
        </SiteLayout>
      </BrowserRouter>
    </AppProviders>
  );
}

export default App;
