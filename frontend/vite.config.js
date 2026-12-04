import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      "lucide-react": path.resolve(__dirname, "src/components/icons.jsx"),
      jspdf: path.resolve(__dirname, "node_modules/jspdf/dist/jspdf.es.min.js"),
      html2canvas: path.resolve(__dirname, "src/lib/empty-module.js"),
      canvg: path.resolve(__dirname, "src/lib/empty-module.js"),
    },
  },
  optimizeDeps: {
    include: ["jspdf"],
  },
  server: {
    port: 5173,
    host: true,
  },
});
