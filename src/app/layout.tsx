import type { Metadata, Viewport } from "next";
import { Inter } from "next/font/google";
import Script from "next/script";
import { Toaster } from "sonner";
import "./globals.css";
import { ThemeProvider } from "@/hooks/use-theme";
import { DEFAULT_THEME, STORAGE_KEY, THEME_IDS } from "@/lib/themes";
import { BRAND, IS_VELAR } from "@/lib/brand";

const inter = Inter({
  variable: "--font-sans",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: {
    default: BRAND.name,
    template: `%s · ${BRAND.name}`,
  },
  description: "Self-hostable CRM template for WhatsApp.",
  robots: {
    index: false,
    follow: false,
  },
  icons: {
    icon: [{ url: "/icon" }],
  },
  formatDetection: {
    email: false,
    address: false,
    telephone: false,
  },
};

export const viewport: Viewport = {
  themeColor: BRAND.themeColor,
  colorScheme: BRAND.colorScheme,
};

// Inline boot script — runs before React hydrates so the user's
// chosen theme is on the <html> element before first paint. Without
// this every page load flashes the default Violet for a frame before
// the React tree mounts and applies the picked theme.
//
// Kept dependency-free (no imports, no JSX) — must be a string the
// browser can run as a single <script>. Knowledge of valid theme IDs
// is sourced from the THEME_IDS constant so adding a theme doesn't
// silently break the boot path.
const THEME_BOOT_SCRIPT = `
(function(){
  try {
    var STORAGE_KEY = ${JSON.stringify(STORAGE_KEY)};
    var DEFAULT = ${JSON.stringify(DEFAULT_THEME)};
    var ALLOWED = ${JSON.stringify(THEME_IDS)};
    var saved = localStorage.getItem(STORAGE_KEY);
    var theme = ALLOWED.indexOf(saved) !== -1 ? saved : DEFAULT;
    document.documentElement.dataset.theme = theme;
  } catch (_e) {
    document.documentElement.dataset.theme = ${JSON.stringify(DEFAULT_THEME)};
  }
})();
`;

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="pt-BR"
      // Chrome's built-in translator rewrites text nodes behind React's
      // back; the next re-render that swaps text (e.g. "Save" →
      // "Saving...") then throws removeChild/insertBefore and the whole
      // page falls into "This page couldn't load". With lang="en" and a
      // half-English UI, pt-BR users were always offered translation.
      translate="no"
      data-theme={DEFAULT_THEME}
      data-brand={BRAND.id}
      className={`${inter.variable} h-full antialiased`}
      // The `theme-boot` script below rewrites `data-theme` on <html>
      // from localStorage before React hydrates, so for any non-default
      // theme the client DOM intentionally differs from the server-
      // rendered `DEFAULT_THEME`. suppressHydrationWarning silences the
      // expected mismatch — it only applies to this element's own
      // attributes, so genuine mismatches in children still surface.
      suppressHydrationWarning
    >
      <head>
        <meta name="google" content="notranslate" />
        <Script
          id="theme-boot"
          strategy="beforeInteractive"
          dangerouslySetInnerHTML={{ __html: THEME_BOOT_SCRIPT }}
        />
      </head>
      <body
        translate="no"
        className="notranslate min-h-full bg-background text-foreground font-sans"
        // Browser extensions (e.g. ColorZilla) inject attributes like
        // `cz-shortcut-listen` into <body> before React hydrates. That's
        // a real DOM difference from the server-rendered HTML, but it's
        // not something our code caused or can prevent — suppress just
        // this element's attribute-mismatch warning rather than the
        // whole tree.
        suppressHydrationWarning
      >
        <ThemeProvider>
          {children}
          <Toaster
            theme={IS_VELAR ? "light" : "dark"}
            position="top-right"
            toastOptions={{
              style: IS_VELAR
                ? { background: "#FFFFFF", border: "1px solid #E2E4E6", color: "#26282B", borderRadius: 4 }
                : {
                    background: "rgb(30 41 59)",
                    border: "1px solid rgb(51 65 85)",
                    color: "white",
                  },
            }}
          />
        </ThemeProvider>
      </body>
    </html>
  );
}
