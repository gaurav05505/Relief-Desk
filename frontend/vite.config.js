import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv } from 'vite';
import tailwindcss from '@tailwindcss/vite';

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, '.', '');
  const devProxyTarget = env.VITE_API_URL || 'http://127.0.0.1:5000';

  return {
    plugins: [tailwindcss(), react()],
    server: {
      proxy: {
        '/api': {
          target: devProxyTarget,
          changeOrigin: true,
        },
        '/socket.io': {
          target: devProxyTarget,
          ws: true,
          changeOrigin: true,
        },
      },
    },
  };
});
