import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  base: "/printQ/",

  plugins: [react()],

  server: {
    port: 5173,
  },

  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (
            id.includes("node_modules/firebase") ||
            id.includes("node_modules/@firebase")
          ) {
            return "vendor-firebase";
          }

          if (id.includes("node_modules/react")) {
            return "vendor-react";
          }

          if (
            id.includes("node_modules/lucide-react") ||
            id.includes("node_modules/axios")
          ) {
            return "vendor-ui";
          }
        },
      },
    },
  },
});