import { defineConfig } from "vite";

export default defineConfig({
  appType: "mpa",
  server: {
    host: "0.0.0.0",
    port: 5173,
    proxy: {
      "/api": {
        target: "http://localhost:3001",
        changeOrigin: true
      }
    }
  },
  build: {
    rollupOptions: {
      input: ["index.html", "duty_admin.html", "admin_panel.html", "instruction_editor.html"]
    }
  }
});