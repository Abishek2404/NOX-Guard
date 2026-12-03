/**
 * Metro configuration for NOX Guard.
 *
 * Uses Expo's Metro config and teaches it the same `@/` path alias that
 * TypeScript and Jest use (`apps/mobile/src`). Without this mapping, Metro
 * cannot resolve the app's own imports at bundle time.
 */

const path = require("path");
const { getDefaultConfig } = require("expo/metro-config");

const projectRoot = __dirname;
const srcRoot = path.join(projectRoot, "src");

const config = getDefaultConfig(projectRoot);
const baseResolveRequest = config.resolver.resolveRequest;

config.resolver.resolveRequest = (context, moduleName, platform) => {
  if (moduleName === "@" || moduleName.startsWith("@/")) {
    const relative = moduleName === "@" ? "" : moduleName.slice(2);
    const target = path.join(srcRoot, relative);
    return context.resolveRequest(context, target, platform);
  }

  return baseResolveRequest
    ? baseResolveRequest(context, moduleName, platform)
    : context.resolveRequest(context, moduleName, platform);
};

module.exports = config;
