// 📁 safesight/src/Layout.tsx
import { Suspense } from "react";
import { Outlet } from "react-router-dom";
import Navbar from "@/components/Navbar";
import Footer from "@/components/Footer";

const Layout = () => {
  return (
    // Column layout: the footer sits at the bottom even on short pages
    <div className="flex min-h-screen flex-col bg-[#FAF8F3]">
      <Navbar />
      <main className="flex-1 pt-16">
        {/* The menu stays on screen while a page's code downloads the first time */}
        <Suspense fallback={
          <div className="flex min-h-[60vh] items-center justify-center">
            <div className="h-10 w-10 animate-spin rounded-full border-2 border-[#173B2E]/15 border-t-[#173B2E]" aria-label="Loading" />
          </div>
        }>
          <Outlet />
        </Suspense>
      </main>
      <Footer />
    </div>
  );
};

export default Layout;