import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react()],
  // "npm run dev" shows your UI changes at once, and uses the APIs from the running Docker stack.
  server: { proxy: { "/api": "http://localhost:8080" } },
});
