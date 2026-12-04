import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { viteSingleFile } from 'vite-plugin-singlefile';
import path from 'node:path';
import { readFileSync } from 'node:fs';

/**
 * Na demonstração o PostgreSQL (WASM) é embutido já comprimido (src/demo/db.ts).
 * Este plugin impede que a biblioteca PGlite inclua uma segunda cópia, sem compressão, dos mesmos arquivos.
 */
function pgliteWithoutBundledAssets(): Plugin {
  return {
    name: 'pglite-without-bundled-assets',
    enforce: 'pre',
    transform(code, id) {
      if (!id.includes('@electric-sql/pglite')) return null;
      return code.replace(/new URL\((["'])\.?\/?postgres\.(wasm|data)\1,\s*import\.meta\.url\)/g, '"pglite-embedded"');
    },
  };
}

/** Demonstração: embute o ícone da aba no próprio HTML (o arquivo único não tem pasta public). */
function inlineFavicon(): Plugin {
  return {
    name: 'inline-favicon',
    enforce: 'post',
    transformIndexHtml: {
      order: 'post',
      handler(html) {
        const svg = readFileSync(path.resolve(__dirname, 'public/favicon.svg'), 'utf8');
        return html.replace(/href="(\.\/|\/)?favicon\.svg"/, `href="data:image/svg+xml,${encodeURIComponent(svg)}"`)
          .replace('<title>OTÁVIO GESTÃO</title>', '<title>OTÁVIO GESTÃO · Demonstração</title>');
      },
    },
  };
}

export default defineConfig(({ mode }) => {
  const demo = mode === 'demo';
  return {
    plugins: [react(), ...(demo ? [pgliteWithoutBundledAssets(), inlineFavicon(), viteSingleFile()] : [])],
    resolve: {
      alias: [
        // demonstração: troca o cliente Supabase pelo banco embutido no navegador
        ...(demo ? [{ find: /^@\/lib\/supabase$/, replacement: path.resolve(__dirname, 'src/demo/supabaseDemo.ts') }] : []),
        { find: '@', replacement: path.resolve(__dirname, 'src') },
      ],
    },
    // entries: só o index.html — sem isso o Vite também varre o Otavio-Gestao-Demo.html já compilado
    optimizeDeps: demo ? { exclude: ['@electric-sql/pglite'], entries: ['index.html'] } : { entries: ['index.html'] },
    base: demo ? './' : '/',
    build: demo
      ? { outDir: 'dist-demo', assetsInlineLimit: 100_000_000, chunkSizeWarningLimit: 100_000, cssCodeSplit: false, reportCompressedSize: false }
      : { chunkSizeWarningLimit: 1500 },
  };
});
