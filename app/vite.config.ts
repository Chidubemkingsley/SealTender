import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
// The asset directory is `Public` (capital P); point Vite at it so
// `/sealtender-cover.png` is served in dev and copied into the build output.
export default defineConfig({ plugins: [react()], publicDir: "Public", server: { port: 5173 } });
