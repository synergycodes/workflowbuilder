/// <reference types="vitest/config" />
import react from '@vitejs/plugin-react';
import { type PluginOption, defineConfig } from 'vite';
import { analyzer } from 'vite-bundle-analyzer';
import svgr from 'vite-plugin-svgr';

import { serveSdk } from '../../packages/sdk/serve-sdk.mjs';
import { fallbackForMissingPlugin } from './file-fallback-for-missing-plugins';
import { type FileReplacement, replaceFiles } from './file-replacement-plugin';
import {
  ObfuscationLevel,
  getObfuscationConfig,
  viteObfuscatePlugin,
} from './scripts/vite-obfuscate-plugin/vite-obfuscate-plugin';

export default defineConfig(({ mode }) => {
  const isProduction = mode === 'production';
  const isAnalyze = process.env.ANALYZE === 'true';

  const plugins: PluginOption[] = [];

  if (isAnalyze) {
    plugins.push(analyzer());
  }

  plugins.push(
    serveSdk(),
    svgr(),
    react(),
    replaceFiles([...(fileReplacementsMap[mode as EnvMode] ?? [])]),
    fallbackForMissingPlugin(),
  );

  if (isProduction) {
    plugins.push(
      viteObfuscatePlugin({
        include: ['src/**/plugins/**/*.{js,jsx,ts,tsx}'],
        exclude: [
          'node_modules/**',
          '**/*-lazy.tsx', // Obfuscation may destroy imports
        ],
        options: getObfuscationConfig(ObfuscationLevel.HEAVY),
        debugger: !isProduction,
        apply: isProduction ? 'build' : undefined,
      }),
    );
  }

  return {
    plugins,
    server: {
      host: 'localhost',
      port: 4200,
    },
    build: {
      rollupOptions: {},
      outDir: '../../dist/apps/demo',
    },
    test: {
      globals: true,
      environment: 'jsdom',
    },
  };
});

type EnvMode = 'demo' | 'production' | 'development' | 'staging';
const fileReplacementsMap: Record<EnvMode, FileReplacement[]> = {
  demo: [],
  production: [],
  development: [],
  staging: [],
};
