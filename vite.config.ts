import vinext from "vinext"; 
import { defineConfig, loadEnv } from 'vite'

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  
  return {
    plugins: [
      vinext(),
    ],
    devtools: {
      enabled: env.VITE_DEVTOOLS === 'true',
    },
    server: {
      headers: {
        'X-Frame-Options': 'DENY',
      },
      hmr: {
        overlay: false,
      },
    },
    build: {
      emptyOutDir: true,
    },
  }
})
