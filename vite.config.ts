import { defineConfig } from "vite";
import react from "@vitejs/plugin-react-swc";
import path from "path";
import { componentTagger } from "lovable-tagger";

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => {
  // Check if we're building the widget
  const isWidgetBuild = process.env.BUILD_WIDGET === "true";
  // Determine widget version: canary (staging) or stable (production)
  const widgetVersion = process.env.WIDGET_VERSION || "stable";
  const widgetAssetVersion = process.env.WIDGET_ASSET_VERSION || "1.1.3";
  const isCanary = widgetVersion === "canary";

  if (isWidgetBuild) {
    // Widget build configuration
    // Canary builds go to canary, stable to live
    const outDir = isCanary ? "public/canary" : "public/live";
    
    return {
      plugins: [react()],
      resolve: {
        alias: {
          "@": path.resolve(__dirname, "./src"),
        },
      },
      define: {
        "process.env.NODE_ENV": JSON.stringify("production"),
      },
      // Disable copying of public/ into outDir — outDir lives INSIDE public/,
      // which would recursively duplicate stable/canary trees and copy all
      // site assets (favicons, sw.js, og-image, etc.) next to the widget bundle.
      publicDir: false,
      build: {
        outDir,
        emptyOutDir: !isCanary, // canary keeps previous versioned bundles; live unchanged
        lib: {
          entry: path.resolve(__dirname, "src/widget-entry.tsx"),
          name: "ZeroHassleChat",
          formats: ["iife"],
          fileName: () => `zerohassle-chat-widget.${widgetAssetVersion}.js`,
        },
        rollupOptions: {
          output: {
            inlineDynamicImports: true,
            assetFileNames: () => `zerohassle-chat-widget.${widgetAssetVersion}[extname]`,
          },
        },
        cssCodeSplit: false,
      },
    };

  }

  // Regular app build configuration
  return {
    server: {
      host: "::",
      port: 8080,
    },
    plugins: [react(), mode === "development" && componentTagger()].filter(Boolean),
    resolve: {
      alias: {
        "@": path.resolve(__dirname, "./src"),
      },
    },
  };
});
