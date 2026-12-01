import { defineConfig, loadEnv, type Plugin } from "vite";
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
  // Core-only DEV must not require or silently contact Supabase.
  // Empty values fail closed if an unported Supabase module is imported.
  if (mode === "development" && appEnv === "development" && env.VITE_DEV_AUTH_PROVIDER === "core") {
    if (env.VITE_DEV_PDV_CUSTOMER_PROVIDER === "core") throw new Error("Selecione apenas um modo de integração DEV.");
    if (ref === PRODUCTION_PROJECT_REF || url?.includes(PRODUCTION_PROJECT_REF)) throw new Error("Conexão ao banco de produção bloqueada no desenvolvimento.");
    return { url: "", key: "" };
  }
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

function coreDevEntry(): Plugin {
  return {
    name: "anjolav-core-dev-entry",
    transformIndexHtml: {
      order: "pre",
      handler(html) {
        const original = '<script type="module" src="/src/main.tsx"></script>';
        if (!html.includes(original)) throw new Error("Entrada do frontend não corresponde ao esperado.");
        return html.replace(original, '<script type="module" src="/src/coreDevMain.tsx"></script>');
      },
    },
  };
}

// https://vitejs.dev/config/
export default defineConfig(({ mode, command, isPreview }) => {
  const env = { ...loadEnv(mode, process.cwd(), "VITE_"), ...process.env };
  const coreOnly = mode === "development" && env.VITE_APP_ENV === "development" && env.VITE_DEV_AUTH_PROVIDER === "core";
  const localActivation = env.VITE_DEV_ADMIN_ACTIVATION === "core";
  const localRecovery = env.VITE_DEV_MANUAL_PASSWORD_RESET === "core";
  const legacyCoreBridge = env.VITE_DEV_LEGACY_AUTH === "core";
  if (env.VITE_DEV_AGENDA_WRITE === "core" && (!coreOnly || env.VITE_DEV_AGENDA !== "core")) throw new Error("Escrita da agenda exige Agenda CORE em development.");
  if (env.VITE_DEV_CUSTOMER_WRITE === "core" && (!coreOnly || (!legacyCoreBridge &&
      (env.VITE_DEV_CUSTOMERS !== "core" || env.VITE_CORE_API_DEV_ORIGIN !== "https://dev.anjolav.wfdigital.com.br" ||
       env.VITE_DEV_FRONTEND_ORIGIN !== "https://dev.anjolav.wfdigital.com.br")))) {
    throw new Error("Cadastro próprio exige diretório CORE e origem HTTPS DEV autorizada, ou ponte local.");
  }
  if ((localActivation || localRecovery || legacyCoreBridge) && (!coreOnly || command !== "serve" || isPreview)) throw new Error("Ativação e recuperação manuais exigem servidor Vite local em DEV.");
  if (coreOnly) {
    let api: URL;
    try { api = new URL(env.VITE_CORE_API_DEV_ORIGIN || ""); }
    catch { throw new Error("Configure VITE_CORE_API_DEV_ORIGIN para o frontend DEV."); }
    const local = ["localhost", "127.0.0.1", "[::1]"].includes(api.hostname);
    if (api.username || api.password || api.pathname !== "/" || api.search || api.hash ||
        (local ? !["http:", "https:"].includes(api.protocol) : api.protocol !== "https:" ||
          api.hostname === "anjolav-erp.fabriciogasparr.chatgpt.site" || env.VITE_DEV_FRONTEND_ORIGIN !== api.origin)) {
      throw new Error("Configure uma origem DEV válida e, fora de localhost, a mesma origem HTTPS para frontend e API.");
    }
    if ((localActivation || localRecovery || legacyCoreBridge) && (!local || api.protocol !== "http:")) throw new Error("Ativação e recuperação manuais exigem API HTTP local.");
    // Direct HTTP loopback is permitted only for the local Vite server. Builds
    // and non-loopback use require the explicitly opted-in HTTPS DEV proxy.
    const localFiles = command === "serve" && !isPreview && local && api.protocol === "http:";
    const proxyFiles = env.VITE_DEV_ATTACHMENTS_HTTPS_PROXY === "caddy-uds" &&
      env.VITE_CORE_API_DEV_ORIGIN === "https://dev.anjolav.wfdigital.com.br" &&
      env.VITE_DEV_FRONTEND_ORIGIN === "https://dev.anjolav.wfdigital.com.br";
    if (env.VITE_DEV_ORDER_ATTACHMENTS === "core" && !localFiles && !proxyFiles) {
      throw new Error("Anexos exigem Vite local com API HTTP loopback ou proxy HTTPS DEV explícito.");
    }
  }
  const target = resolveSupabase(mode);
  return {
  server: {
    host: localActivation || localRecovery || legacyCoreBridge ? "127.0.0.1" : "::",
    port: 8080,
    hmr: {
      overlay: false,
    },
  },
  plugins: [
    ...(coreOnly ? [coreDevEntry()] : []),
    react(),
    !coreOnly && VitePWA({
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
      ...((legacyCoreBridge || (coreOnly && env.VITE_DEV_CUSTOMER_WRITE === "core")) ? { "@/integrations/supabase/client": fileURLToPath(new URL("./src/dev/supabase-denied.ts", import.meta.url)) } : {}),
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
