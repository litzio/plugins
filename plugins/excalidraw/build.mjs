import { readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const root = dirname(fileURLToPath(import.meta.url));
const upstream = dirname(fileURLToPath(import.meta.resolve("@excalidraw/excalidraw")));
const withMermaid = process.argv.includes("--baseline");
const fontPath = /\.\/fonts\/([\w./-]+\.woff2)/g;

function inlineFonts(source) {
  return source.replace(fontPath, (_path, name) => {
    // Xiaolai's CJK subsets alone are over 12 MiB. Liberation Sans also has a system equivalent.
    if (/^(Xiaolai|Liberation)\//.test(name)) return "local:";
    const bytes = readFileSync(join(upstream, "fonts", name));
    return `data:font/woff2;base64,${bytes.toString("base64")}`;
  });
}

const result = await build({
  absWorkingDir: root,
  stdin: {
    contents: 'export { Excalidraw, MainMenu, exportToSvg, restore } from "@excalidraw/excalidraw";',
    resolveDir: root,
  },
  bundle: true,
  format: "esm",
  platform: "browser",
  conditions: ["module", "production"],
  external: ["react", "react-dom"],
  minify: true,
  legalComments: "external",
  metafile: true,
  write: false,
  outfile: "editor.bundle.js",
  plugins: [{
    name: "excalidraw-offline",
    setup(builder) {
      if (!withMermaid) {
        builder.onResolve({ filter: /^@excalidraw\/mermaid-to-excalidraw$/ }, () => ({
          path: "mermaid", namespace: "excluded",
        }));
        builder.onResolve({ filter: /^\.\/locales\/.*\.js$/ }, ({ path, importer }) => {
          if (dirname(importer) === upstream && !/^\.\/locales\/(?:en|ko-KR)-/.test(path)) {
            return { path: "locale", namespace: "excluded" };
          }
        });
        builder.onLoad({ filter: /.*/, namespace: "excluded" }, ({ path }) => ({
          contents: path === "locale" ? "export default {}" :
            'export function parseMermaidToExcalidraw() { throw new Error("Mermaid is disabled"); }',
        }));
      }
      builder.onLoad({ filter: /\.js$/ }, ({ path }) => {
        if (dirname(path) !== upstream) return;
        const source = readFileSync(path, "utf8");
        let contents = inlineFonts(source);
        if (source.includes("EXCALIDRAW_ASSET_PATH")) {
          // These CSS-supplied families have no network FontFaces.
          contents = replaceOnce(contents, "[Un.Xiaolai]:{metrics:", "[Un.Xiaolai]:{local:!0,metrics:");
          contents = replaceOnce(contents, '[Ie["Liberation Sans"]]:{metrics:', '[Ie["Liberation Sans"]]:{local:!0,metrics:');
          // Litzio's CSP allows data: fonts but disallows fetch(data:). The URL is already inline.
          contents = replaceOnce(contents,
            'this.getContent(n).then(r=>`@font-face { font-family: ${this.fontFace.family}; src: url(${r}); }`)',
            'Promise.resolve(`@font-face {font-family:${this.fontFace.family};src:url(${this.urls[0]});unicode-range:${this.fontFace.unicodeRange};font-weight:${this.fontFace.weight};}`)');
        }
        if (!withMermaid && basename(path) === "index.js") {
          // 0.18.1 auto-converts pasted Mermaid. Keep the ordinary text paste path.
          contents = replaceOnce(contents, "if(m.text&&lT(m.text)){", "if(false){");
        }
        return { contents, loader: "js" };
      });
    },
  }],
});

for (const file of result.outputFiles) {
  writeFileSync(file.path, file.text.replace(/[ \t]+$/gm, ""));
}
writeFileSync(join(root, "editor.bundle.css"), inlineFonts(readFileSync(join(upstream, "index.css"), "utf8")));

function replaceOnce(source, before, after) {
  const first = source.indexOf(before);
  if (first < 0 || source.indexOf(before, first + before.length) >= 0) {
    throw new Error(`Unexpected Excalidraw build shape: ${before}`);
  }
  return source.replace(before, () => after);
}

// Report the packages that actually enter the bundle for the notices.
const packages = new Set();
for (const input of Object.keys(result.metafile.inputs)) {
  if (!input.includes("node_modules/")) continue;
  let directory = dirname(resolve(root, input));
  while (relative(root, directory).startsWith("node_modules")) {
    try {
      const pkg = JSON.parse(readFileSync(join(directory, "package.json"), "utf8"));
      if (pkg.name && pkg.version) {
        packages.add(`${pkg.name}@${pkg.version}`);
        break;
      }
    } catch (err) {
      if (err.code !== "ENOENT") throw err;
    }
    directory = dirname(directory);
  }
}
console.log([...packages].sort().join("\n"));
