import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

// The build is one HTML file plus the folder with the scans, so it can be hosted anywhere.
export default defineConfig({ base: './', build: { target: 'esnext' }, plugins: [viteSingleFile()] });
