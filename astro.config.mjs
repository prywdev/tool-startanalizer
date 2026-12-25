import { defineConfig } from 'astro/config';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  output: 'static',
  devToolbar: { enabled: false },
  // Dominios de los túneles de Cloudflare desde los que se puede abrir el sitio.
  server: { port: 4321, allowedHosts: ['.trycloudflare.com', 'localdev.pryw.dev'] },
  vite: { plugins: [tailwindcss()] },
});
