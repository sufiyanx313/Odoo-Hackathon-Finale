import {defineConfig} from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import studio from './studio.cjs'
export default defineConfig({plugins:[react(),tailwindcss(),{
  name:'firstgear-scenario-preview',
  configureServer:studio.install,
  configurePreviewServer:studio.install,
}]})
