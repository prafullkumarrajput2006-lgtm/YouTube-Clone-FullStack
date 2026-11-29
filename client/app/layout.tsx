import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "VideoHub — Stream, Share & Discover Videos",
  description: "Full-stack video streaming and creator platform built with Next.js, Express, and MongoDB",
};

const themeInitScript = `
(function () {
  try {
    var pref = localStorage.getItem("vh_theme_pref") || "auto";
    var mode = pref;
    if (pref === "auto") {
      var istParts = new Intl.DateTimeFormat("en-GB", {
        timeZone: "Asia/Kolkata",
        hour: "2-digit",
        hour12: false
      }).formatToParts(new Date());
      var hourStr = (istParts.find(function (p) { return p.type === "hour"; }) || {}).value || "20";
      var hour = parseInt(hourStr, 10);
      mode = (hour >= 5 && hour < 12) ? "light" : "dark";
    }
    var root = document.documentElement;
    if (mode === "light") {
      root.classList.remove("dark");
      root.classList.add("light");
      root.setAttribute("data-theme", "light");
    } else {
      root.classList.remove("light");
      root.classList.add("dark");
      root.setAttribute("data-theme", "dark");
    }
  } catch (e) {}
})();
`;

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="dark" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeInitScript }} />
      </head>
      <body className="antialiased selection:bg-rose-500/30 selection:text-rose-200">
        {children}
      </body>
    </html>
  );
}
