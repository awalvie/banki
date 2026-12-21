const path = require("node:path");
const { getDefaultConfig } = require("expo/metro-config");

const root = __dirname;
const shared = path.resolve(root, "../app/src");

const config = getDefaultConfig(root);
// The engine and a few pure helpers live in the web app. Metro watches them and compiles them with the rest.
config.watchFolders = [...config.watchFolders, shared];
// Packages the engine imports come from this app, not from ../app/node_modules.
config.resolver.nodeModulesPaths = [path.resolve(root, "node_modules")];
config.resolver.assetExts = [...config.resolver.assetExts, "apkg"];

module.exports = config;
