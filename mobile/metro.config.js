const path = require("node:path");
const { getDefaultConfig } = require("expo/metro-config");
const writeCardFonts = require("./scripts/gen-card-fonts");

const root = __dirname;
const shared = path.resolve(root, "../app/src");

writeCardFonts();

const config = getDefaultConfig(root);
// The engine and a few pure helpers live in the web app. Metro watches them and compiles them with the rest.
config.watchFolders = [...config.watchFolders, shared];
// Packages the engine imports come from this app, not from ../app/node_modules.
config.resolver.nodeModulesPaths = [path.resolve(root, "node_modules")];
// Also when ../app/node_modules is there: a shared file that imports React must get this app's one React.
config.resolver.resolveRequest = (context, name, platform) => {
  const fromShared = context.originModulePath.startsWith(shared) && !name.startsWith(".");
  return context.resolveRequest(fromShared ? { ...context, originModulePath: path.join(root, "package.json") } : context, name, platform);
};

module.exports = config;
