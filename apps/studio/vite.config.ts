import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// `base: './'` keeps the built site relocatable (S3 prefix, CloudFront path).
export default defineConfig({
  base: './',
  plugins: [react()],
  worker: { format: 'es' },
  build: { target: 'es2022', sourcemap: true },
});
