import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

// The build is one self-contained HTML file, so it can be hosted anywhere.
export default defineConfig({ base: './', plugins: [viteSingleFile()] });
