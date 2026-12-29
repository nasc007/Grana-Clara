import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig({
  // Publicado no GitHub Pages em https://nasc007.github.io/Grana-Clara/
  base: '/Grana-Clara/',
  plugins: [react(), tailwindcss()],
})
