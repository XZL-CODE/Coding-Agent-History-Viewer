import { Navigate, Route, Routes } from "react-router-dom";
import { StoreProvider } from "@/store";
import { UpdaterProvider } from "@/updater";
import { Layout } from "@/components/Layout";
import { TabsProvider } from "@/components/tabs/TabsProvider";
import { Home } from "@/pages/Home";
import { ProjectPrompts } from "@/pages/ProjectPrompts";
import { Export } from "@/pages/Export";
import { SearchResults } from "@/pages/SearchResults";
import { ExternalSessions } from "@/pages/ExternalSessions";
import { Usage } from "@/pages/Usage";

// 路由只管「浏览」标签里的页面；会话在各自的标签里打开，见 components/tabs
export default function App() {
  return (
    <StoreProvider>
      <UpdaterProvider>
        <TabsProvider>
          <Routes>
            <Route element={<Layout />}>
              <Route index element={<Home />} />
              <Route path="usage" element={<Usage />} />
              <Route path="export" element={<Export />} />
              <Route path="search" element={<SearchResults />} />
              <Route path="external" element={<ExternalSessions />} />
              <Route path="project/:encoded" element={<ProjectPrompts />} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Route>
          </Routes>
        </TabsProvider>
      </UpdaterProvider>
    </StoreProvider>
  );
}
