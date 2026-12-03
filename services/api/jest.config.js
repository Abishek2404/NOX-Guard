/**
 * Jest configuration for NOX Guard backend integration tests.
 * Requires a live PostgreSQL test database (DATABASE_URL env var).
 */

module.exports = {
  preset: "ts-jest",
  testEnvironment: "node",
  testMatch: ["**/__tests__/**/*.test.ts"],
  setupFiles: ["<rootDir>/src/__tests__/setupEnv.ts"],
  setupFilesAfterEnv: [],
  testTimeout: 30000,
  moduleNameMapper: {
    "^@/(.*)$": "<rootDir>/src/$1",
  },
  transform: {
    "^.+\\.tsx?$": [
      "ts-jest",
      {
        tsconfig: "tsconfig.json",
        isolatedModules: true,
      },
    ],
  },
  collectCoverageFrom: ["src/**/*.ts", "!src/__tests__/**"],
  coverageDirectory: "./coverage",
};
