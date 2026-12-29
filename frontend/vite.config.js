import {defineConfig} from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import studio from './studio.cjs'
const proxy={'/api':{target:process.env.FIRSTGEAR_DEV_API_URL||'http://127.0.0.1:4000',changeOrigin:true}}
export default defineConfig({server:{proxy},preview:{proxy},plugins:[react(),tailwindcss(),{
  name:'firstgear-scenario-preview',
  configureServer:studio.install,
  configurePreviewServer:studio.install,
}]})
