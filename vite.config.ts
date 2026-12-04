import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'
import { createTTSMiddleware } from './server/ttsMiddleware.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const pkg = JSON.parse(fs.readFileSync(path.resolve(__dirname, 'package.json'), 'utf8'))

// https://vite.dev/config/
export default defineConfig({
  // Relative asset URLs: the same build works at a domain root and under a sub-path (GitHub Pages)
  base: './',
  define: {
    // CI sets APP_VERSION from the git tag; the in-app updater compares it with the published bundle
    __APP_VERSION__: JSON.stringify(process.env.APP_VERSION || `${pkg.version}-dev`),
    // Native shell revision this web build needs (package.json nativeRevision; bump when native code changes)
    __NATIVE_REVISION__: JSON.stringify(pkg.nativeRevision ?? 1),
  },
  server: {
    host: '0.0.0.0',
    port: 5173,
    allowedHosts: true,
    // The iOS app (origin capacitor://localhost) calls /api/tts cross-origin and sends a POST preflight;
    // Vite's default CORS only allows localhost origins and answers OPTIONS before our middleware runs.
    cors: true,
  },
  plugins: [
    react(),
    {
      // Dev/test only: serve a local copy of the KorvaTTS model (onnx/ + voice_styles/) with Range support and CORS,
      // so the on-device engine can be tested without downloading 380 MB from Hugging Face each time.
      // Enable with KORVA_ASSETS_DIR=<folder>; the app reads it when localStorage "audioepub-korva-base" points here.
      name: 'korva-dev-assets',
      configureServer(server) {
        const dir = process.env.KORVA_ASSETS_DIR
        if (!dir) return
        const root = path.resolve(dir)
        server.middlewares.use('/__korva', (req, res) => {
          res.setHeader('Access-Control-Allow-Origin', '*')
          res.setHeader('Access-Control-Allow-Headers', 'Range')
          if (req.method === 'OPTIONS') { res.statusCode = 204; return res.end() }
          const file = path.resolve(root, '.' + decodeURIComponent((req.url || '/').split('?')[0]))
          if (!file.startsWith(root) || !fs.existsSync(file) || !fs.statSync(file).isFile()) { res.statusCode = 404; return res.end('Not found') }
          const size = fs.statSync(file).size
          const range = /bytes=(\d*)-(\d*)/.exec(req.headers.range || '')
          res.setHeader('Accept-Ranges', 'bytes')
          if (range) {
            const start = range[1] ? parseInt(range[1], 10) : 0
            const end = Math.min(size - 1, range[2] ? parseInt(range[2], 10) : size - 1)
            res.statusCode = 206
            res.setHeader('Content-Range', `bytes ${start}-${end}/${size}`)
            res.setHeader('Content-Length', end - start + 1)
            return fs.createReadStream(file, { start, end }).pipe(res)
          }
          res.setHeader('Content-Length', size)
          fs.createReadStream(file).pipe(res)
        })
      },
    },
    {
      name: 'edge-tts-server',
      configureServer(server) {
        // Mount Edge-TTS API middleware
        server.middlewares.use(createTTSMiddleware())

        // Fallback for onnx wasm streaming if needed
        server.middlewares.use((req, res, next) => {
          if (req.url && req.url.startsWith('/onnx/')) {
            const cleanUrl = req.url.split('?')[0].replace('/onnx/', '')
            const filePath = path.resolve(__dirname, 'node_modules/onnxruntime-web/dist', cleanUrl)

            if (fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
              if (filePath.endsWith('.wasm')) {
                res.setHeader('Content-Type', 'application/wasm')
              } else if (filePath.endsWith('.mjs') || filePath.endsWith('.js')) {
                res.setHeader('Content-Type', 'application/javascript')
              }
              res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin')
              return fs.createReadStream(filePath).pipe(res)
            }
          }
          next()
        })
      },
    },
  ],
})

