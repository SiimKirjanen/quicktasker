/* global __dirname, process, require */
/* eslint-disable @typescript-eslint/no-require-imports */
/**
 * Serves interactive docs for the token API (php/api/token-api.php) with
 * Swagger UI, for local development only. Run `npm run api-docs`.
 *
 * The spec is api-docs/openapi.yaml. It is read on every request, so edits
 * show up on reload. On start, the spec is compared with the routes in
 * token-api.php and any difference is printed.
 *
 * Swagger UI calls the WordPress site straight from the browser (WordPress
 * allows cross-origin REST requests), so wp-env must be running. The site URL
 * can be changed in the Servers box on the page.
 *
 * Set API_DOCS_PORT to use another port than 8890.
 */
const fs = require("fs");
const http = require("http");
const path = require("path");
const YAML = require("yaml");

const PORT = Number(process.env.API_DOCS_PORT) || 8890;
const SPEC_FILE = path.join(__dirname, "openapi.yaml");
const TOKEN_API_FILE = path.join(
  __dirname,
  "..",
  "php",
  "api",
  "token-api.php",
);
const HTTP_METHODS = ["get", "post", "put", "patch", "delete"];

const FILES = {
  "/": { file: path.join(__dirname, "index.html"), type: "text/html" },
  "/openapi.yaml": { file: SPEC_FILE, type: "application/yaml" },
};

/**
 * Returns a map of "METHOD /path" to the token permission the route needs,
 * read from the register_rest_route() calls in token-api.php.
 */
function readTokenApiRoutes() {
  const source = fs.readFileSync(TOKEN_API_FILE, "utf8");
  const routes = new Map();

  source
    .split("register_rest_route(")
    .slice(1)
    .forEach((block) => {
      const route = block.match(/^\s*'wpqt\/v1',\s*'([^']+)'/);
      const method = block.match(/'methods'\s*=>\s*'([A-Z]+)'/);
      const permission = block.match(/WP_QUICKTASKER_API_([A-Z_]+)_PERMISSION/);
      if (!route || !method) {
        return;
      }
      const routePath = route[1].replace(/\(\?P<(\w+)>[^)]*\)/g, "{$1}");
      routes.set(
        `${method[1]} ${routePath}`,
        permission ? permission[1].toLowerCase() : null,
      );
    });

  return routes;
}

/**
 * Returns a map of "METHOD /path" to the operation's x-token-permission.
 */
function readSpecOperations() {
  const spec = YAML.parse(fs.readFileSync(SPEC_FILE, "utf8"));
  const operations = new Map();

  Object.entries(spec.paths || {}).forEach(([specPath, item]) => {
    HTTP_METHODS.filter((method) => item[method]).forEach((method) => {
      operations.set(
        `${method.toUpperCase()} ${specPath}`,
        item[method]["x-token-permission"] || null,
      );
    });
  });

  return operations;
}

function checkSpecMatchesRoutes() {
  let routes;
  let operations;
  try {
    routes = readTokenApiRoutes();
    operations = readSpecOperations();
  } catch (error) {
    return [`Could not compare the spec with token-api.php: ${error.message}`];
  }

  const problems = [];
  routes.forEach((permission, key) => {
    if (!operations.has(key)) {
      problems.push(`${key} is in token-api.php but not in openapi.yaml`);
    } else if (operations.get(key) !== permission) {
      problems.push(
        `${key} needs permission "${permission}" but openapi.yaml says "${operations.get(key)}"`,
      );
    }
  });
  operations.forEach((permission, key) => {
    if (!routes.has(key)) {
      problems.push(`${key} is in openapi.yaml but not in token-api.php`);
    }
  });

  return problems;
}

const server = http.createServer((request, response) => {
  const urlPath = new URL(request.url, "http://localhost").pathname;
  const entry = FILES[urlPath];

  if (request.method !== "GET" || !entry) {
    response.writeHead(404, { "Content-Type": "text/plain" });
    response.end("Not found");
    return;
  }

  fs.readFile(entry.file, (error, contents) => {
    if (error) {
      response.writeHead(500, { "Content-Type": "text/plain" });
      response.end(error.message);
      return;
    }
    response.writeHead(200, {
      "Content-Type": `${entry.type}; charset=utf-8`,
      "Cache-Control": "no-store",
    });
    response.end(contents);
  });
});

server.on("error", (error) => {
  if (error.code === "EADDRINUSE") {
    console.error(
      `Port ${PORT} is in use. Set API_DOCS_PORT to use another port.`,
    );
  } else {
    console.error(error.message);
  }
  process.exit(1);
});

server.listen(PORT, "127.0.0.1", () => {
  const problems = checkSpecMatchesRoutes();
  if (problems.length > 0) {
    console.warn("\nopenapi.yaml does not match php/api/token-api.php:");
    problems.forEach((problem) => console.warn(`  - ${problem}`));
  }

  console.log(`\nQuickTasker token API docs: http://localhost:${PORT}`);
  console.log(
    "Requests go to the site in the Servers box (default: wp-env on http://localhost:8889).",
  );
  console.log(
    "Create a token on a board's API tokens page, then paste it into Authorize.",
  );
  console.log("Press Ctrl+C to stop.\n");
});
