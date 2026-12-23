const { execFileSync } = require("node:child_process");
const path = require("node:path");
const { getDefaultConfig } = require("expo/metro-config");
const writeCardFonts = require("./scripts/gen-card-fonts");

const root = __dirname;
const shared = path.resolve(root, "../app/src");

writeCardFonts();
// About banki imports the licence texts: a debug build gets an empty file until a release build fills it.
execFileSync(process.execPath, [path.join(root, "scripts/gen-licences.mjs"), "--stub"]);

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
