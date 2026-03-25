import vinext from "vinext";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [vinext()],
  server: {
    headers: {
      "X-Frame-Options": "DENY",
    },
    hmr: {
      overlay: false,
    },
  
  },
  build: {
    emptyOutDir: true // Ensures the directory is always emptied
  }
});
