import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react-swc";
import { VitePWA } from "vite-plugin-pwa";
import { fileURLToPath, URL } from "node:url";

const E2E_SUPABASE_URL = "http://127.0.0.1:54321";
const E2E_PUBLISHABLE_KEY =
  "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJyb2xlIjoiYW5vbiJ9.fixture-signature";
const PRODUCTION_PROJECT_REF = "uomhckyqghkcnctbdwvp";

function resolveSupabase(mode: string) {
  if (mode === "e2e") {
    return { url: E2E_SUPABASE_URL, key: E2E_PUBLISHABLE_KEY };
  }
  const env = { ...loadEnv(mode, process.cwd(), "VITE_"), ...process.env };
  const appEnv = env.VITE_APP_ENV;
  const ref = env.VITE_SUPABASE_PROJECT_ID?.trim();
  const url = env.VITE_SUPABASE_URL?.trim();
  const key = env.VITE_SUPABASE_PUBLISHABLE_KEY?.trim();
  if (!ref || !url || !key) {
    throw new Error("Configure explicitamente VITE_SUPABASE_PROJECT_ID, VITE_SUPABASE_URL e VITE_SUPABASE_PUBLISHABLE_KEY; não há fallback para produção.");
  }
  if (appEnv !== "development" && appEnv !== "production") {
    throw new Error("VITE_APP_ENV deve ser development ou production.");
  }
  if (mode !== "production" && appEnv === "production") {
    throw new Error("Um build ou servidor de desenvolvimento não pode usar produção.");
  }
  const expectedUrl = `https://${ref}.supabase.co`;
  const local = ref === "local" && /^http:\/\/(127\.0\.0\.1|localhost):54321\/?$/.test(url);
  if (url.replace(/\/$/, "") !== expectedUrl && !local) {
    throw new Error("URL Supabase incompatível com o projeto configurado.");
  }
  if (appEnv === "production" && (ref !== PRODUCTION_PROJECT_REF || mode !== "production")) {
    throw new Error("Build de produção exige o projeto oficial e modo production.");
  }
  if (appEnv === "development" && ref === PRODUCTION_PROJECT_REF) {
    throw new Error("Conexão ao banco de produção bloqueada no desenvolvimento.");
  }
  if (mode === "production" && appEnv !== "production") {
    throw new Error("Use npm run build:dev para publicar desenvolvimento.");
  }
  if (key.startsWith("sb_secret_")) {
    throw new Error("Chave secreta não pode ser usada no frontend.");
  }
  return { url, key };
}

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => {
  const target = resolveSupabase(mode);
  return {
  server: {
    host: "::",
    port: 8080,
    hmr: {
      overlay: false,
    },
  },
  plugins: [
    react(),
    VitePWA({
      registerType: "autoUpdate",
      injectRegister: "auto",
      includeAssets: ["favicon.ico", "anjolav-pwa-icon.svg"],
      manifest: {
        name: "AnjoLav ERP",
        short_name: "AnjoLav",
        description: "ERP e PDV da AnjoLav com continuidade operacional controlada.",
        lang: "pt-BR",
        start_url: "/pdv",
        scope: "/",
        display: "standalone",
        background_color: "#071c35",
        theme_color: "#123f73",
        orientation: "any",
        icons: [
          {
            src: "/anjolav-pwa-icon.svg",
            sizes: "any",
            type: "image/svg+xml",
            purpose: "any maskable",
          },
        ],
      },
      workbox: {
        cleanupOutdatedCaches: true,
        clientsClaim: true,
        skipWaiting: true,
        // Online navigations must reach the current deployment before using the offline shell.
        navigateFallback: null,
        directoryIndex: null,
        globPatterns: ["**/*.{js,css,html,ico,svg,png,webp,woff,woff2}"],
        // Online vector maps are cached on use. The offline counter remains precached.
        globIgnores: ["**/assets/maplibre-*", "**/assets/vectorMapLayer-*"],
        maximumFileSizeToCacheInBytes: 6 * 1024 * 1024,
        runtimeCaching: [
          {
            // O rótulo do ambiente de acesso não pode vir de um HTML antigo do cache offline.
            urlPattern: ({ request, url }) =>
              request.mode === "navigate" && /^\/login(?:\/|$)/.test(url.pathname),
            handler: "NetworkOnly",
          },
          {
            urlPattern: ({ request }) => request.mode === "navigate",
            handler: "NetworkFirst",
            options: {
              cacheName: "anjolav-navigation-v3",
              networkTimeoutSeconds: 3,
              precacheFallback: { fallbackURL: "/index.html" },
              expiration: { maxEntries: 40, maxAgeSeconds: 24 * 60 * 60 },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
          {
            urlPattern: ({ request }) =>
              ["script", "style"].includes(request.destination),
            handler: "NetworkFirst",
            options: {
              cacheName: "anjolav-code-v2",
              networkTimeoutSeconds: 10,
              expiration: { maxEntries: 120, maxAgeSeconds: 7 * 24 * 60 * 60 },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
          {
            urlPattern: ({ request }) =>
              ["font", "image"].includes(request.destination),
            handler: "StaleWhileRevalidate",
            options: {
              cacheName: "anjolav-media-v2",
              expiration: { maxEntries: 160, maxAgeSeconds: 7 * 24 * 60 * 60 },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
        ],
      },
    }),
  ],
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
    },
  },
  build: {
    manifest: true,
    rollupOptions: {
      output: {
        onlyExplicitManualChunks: true,
        manualChunks(id) {
          if (!id.includes("node_modules")) return undefined;
          if (/\/node_modules\/(react|react-dom|scheduler)\//.test(id)) return "react-vendor";
          if (id.includes("maplibre-gl")) return "maplibre";
          if (id.includes("leaflet")) return "maps";
          if (id.includes("recharts")) return "charts";
          if (id.includes("@supabase")) return "supabase";
          if (id.includes("date-fns")) return "dates";
          return undefined;
        },
      },
    },
  },
  define: {
    "import.meta.env.VITE_SUPABASE_URL": JSON.stringify(target.url),
    "import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY": JSON.stringify(target.key),
  },
  };
});
