import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import pkg from "./package.json" with { type: "json" };

export default defineConfig(({ mode }) => ({
  base: mode === "demo" ? "./" : "/",
  resolve: { alias: mode === "demo" ? { "./App": "/src/demo/App.tsx" } : {} },
  plugins: [
    react(),
    mode === "demo" && {
      name: "static-demo",
      transformIndexHtml: {
        order: "pre",
        handler: (html: string) =>
          html
            .replace(/<link rel="manifest"[^>]*>/, "")
            .replace(
              /<!--\s*Wallpaper preload hint:[\s\S]*?<\/script>/,
              '<link rel="preload" href="/wallpapers/sea.jpg" as="image" /><style>:root{--boot-preview:url("/wallpapers/sea.jpg")}</style>',
            )
            .replace(
              "<title>NavHub</title>",
              "<title>NavHub · 在线演示</title>",
            ),
      },
    },
  ],
  // UX-9: 构建时注入版本号(只读 package.json),供「关于」页展示,避免硬编码。
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
  },
  server: {
    port: 5173,
    strictPort: true,
    proxy: {
      "/api": { target: "http://127.0.0.1:8088", changeOrigin: false },
      "/auth": { target: "http://127.0.0.1:8088", changeOrigin: false },
      "/uploads": { target: "http://127.0.0.1:8088", changeOrigin: false },
    },
  },
  build: {
    outDir: mode === "demo" ? "dist-demo" : "dist",
    sourcemap: false,
    chunkSizeWarningLimit: 500,
    rolldownOptions: {
      output: {
        codeSplitting: {
          // Keep the lazy Markdown editor out of the initial page load.
          groups: [
            {
              name: "milkdown",
              test: /node_modules\/(?:@milkdown\/|prosemirror-)/,
            },
            // Claim React before Rolldown follows Milkdown's transitive imports.
            {
              name: "vendor",
              priority: 10,
              test: /node_modules\/(?:react|react-dom|scheduler)\//,
            },
            { name: "ui", test: /node_modules\/sonner\// },
          ],
        },
      },
    },
  },
}));
