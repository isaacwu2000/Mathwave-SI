import { fileURLToPath } from 'node:url';
import { configDefaults, defineConfig } from 'vitest/config';

// Deterministic tests do not need the Cloudflare worker or RSC build plugins.
export default defineConfig({
  resolve: {
    alias: [
      {
        find: /^vitest$/,
        replacement: fileURLToPath(
          new URL('./node_modules/vitest/dist/index.js', import.meta.url),
        ),
      },
    ],
  },
  test: {
    environment: 'node',
    include: [
      'src/**/*.test.{ts,tsx}',
      '../Evals/**/*.test.ts',
      // Frozen experiment source copies are evidence, not runnable test suites.
      '../Training/LLM/scripts/**/*.test.ts',
      '../Native/Presentation/**/*.test.{ts,tsx}',
      'scripts/**/*.test.ts',
    ],
    exclude: [
      ...configDefaults.exclude,
      // These suites require private corpora or locally generated audio.
      ...(process.env.MATHWAVE_LOCAL_ARTIFACT_TESTS === 'true'
        ? []
        : [
            '../Evals/src/current-contract-grade.test.ts',
            '../Evals/src/evaluation.test.ts',
            '../Evals/src/recorded-voice-workflow.test.ts',
            '../Evals/src/voice-demo.test.ts',
            '../Training/LLM/scripts/export_dataset.test.ts',
          ]),
    ],
    restoreMocks: true,
  },
});
