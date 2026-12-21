const path = require("node:path");
const { getDefaultConfig } = require("expo/metro-config");

const root = __dirname;
const engine = path.resolve(root, "../app/src/engine");

const config = getDefaultConfig(root);
// The engine lives in the web app. Metro watches it and compiles it with the rest.
config.watchFolders = [...config.watchFolders, engine];
// Packages the engine imports come from this app, not from ../app/node_modules.
config.resolver.nodeModulesPaths = [path.resolve(root, "node_modules")];
config.resolver.assetExts = [...config.resolver.assetExts, "apkg"];

module.exports = config;
