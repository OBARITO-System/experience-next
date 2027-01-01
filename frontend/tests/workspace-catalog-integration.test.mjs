import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { register } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { pathToFileURL } from "node:url";

const catalogRepository = process.env.OBARITO_CATALOG_REPOSITORY;
register("./next-loader.mjs", import.meta.url);

test(
  "Journey D crosses the Experience server boundary to Agent C LocalCatalogServer",
  { skip: catalogRepository ? false : "OBARITO_CATALOG_REPOSITORY is not set" },
  async (t) => {
    const c = await import(
      pathToFileURL(
        join(catalogRepository, "catalog", "dist", "src", "index.js"),
      ).href
    );
    const temporary = await mkdtemp(join(tmpdir(), "experience-catalog-"));
    let catalogServer;
    let platformServer;
    let catalog;
    t.after(async () => {
      if (platformServer) {
        platformServer.closeAllConnections();
        await new Promise((resolve) => platformServer.close(() => resolve()));
      }
      if (catalogServer) {
        await catalogServer.close().catch(() => undefined);
      }
      await catalog?.close();
      await rm(temporary, {
        recursive: true,
        force: true,
        maxRetries: 5,
        retryDelay: 100,
      });
    });
    const sourceRoot = join(temporary, "selected-source");
    const hostRoot = join(temporary, "host-state");
    await mkdir(sourceRoot);
    await mkdir(hostRoot);
    await writeFile(join(sourceRoot, "quarterly-report.pdf"), twoPagePdf());

    const scope = {
      accountId: "journey-d-account",
      workspaceId: "journey-d-workspace",
    };
    catalog = new c.PrivateCatalog({
      storageRoot: join(hostRoot, "catalog"),
    });
    const adapter = new c.WindowsCatalogHostAdapter({
      stateRoot: join(hostRoot, "adapter"),
    });
    const host = new c.PrivateCatalogHost(catalog, adapter.authorization);
    catalogServer = new c.LocalCatalogServer({
      host,
      catalog,
      capabilities: () => adapter.capabilities(),
    });
    await catalogServer.listen();
    const connection = await catalogServer.issueConnection(scope);
    const authorization = await adapter.authorizeDirectory({
      scope,
      displayName: "Journey D source",
      rootPath: sourceRoot,
      grants: ["metadata.inventory", "content.read", "local.extraction"],
    });
    const registered = await hostRequest(
      connection,
      "POST",
      "/v1/private-catalog/sources",
      { authorizationToken: authorization.authorizationToken },
    );
    assert.equal(registered.status, 201);
    const sourceId = registered.body.sourceId;

    await writeFile(
      join(hostRoot, "experience-connection.json"),
      JSON.stringify({ ...connection, sourceId }),
      { mode: 0o600 },
    );
    let platformAccountId = scope.accountId;
    platformServer = createServer((request, response) => {
      if (request.url === "/api/auth/refresh" && request.method === "POST") {
        response.writeHead(200, { "content-type": "application/json" });
        response.end(
          JSON.stringify({
            user: { id: platformAccountId, obaritoKind: "authenticated" },
          }),
        );
        return;
      }
      response.writeHead(404);
      response.end();
    });
    await new Promise((resolve, reject) => {
      platformServer.once("error", reject);
      platformServer.listen(0, "127.0.0.1", resolve);
    });
    const address = platformServer.address();
    assert.ok(address && typeof address !== "string");
    process.env.OBARITO_HOST_STATE_ROOT = hostRoot;
    process.env.OBARITO_EXPERIENCE_URL = `http://127.0.0.1:${address.port}`;

    const { NextRequest } = await import("next/server.js");
    const route =
      await import("../app/api/workspace-catalog/[...path]/route.ts");
    const request = async (
      method,
      path,
      body,
      headers = {},
      requestPath = path,
    ) => {
      const nextRequest = new NextRequest(
        `http://experience.local/api/workspace-catalog/${requestPath}`,
        {
          method,
          headers: {
            cookie: "obarito_session=authenticated-session",
            ...(body === undefined
              ? {}
              : { "content-type": "application/json" }),
            ...headers,
          },
          ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        },
      );
      return route[method](nextRequest, {
        params: Promise.resolve({ path: path.split("/") }),
      });
    };

    const status = await request("GET", "status");
    assert.equal(status.status, 200);
    platformAccountId = "different-account";
    assert.equal((await request("GET", "status")).status, 403);
    platformAccountId = scope.accountId;
    const mismatched = await request("POST", "search", {
      workspaceId: "different-workspace",
      content: "PAGE TWO",
    });
    assert.equal(mismatched.status, 403);

    const search = await request("POST", "search", {
      workspaceId: scope.workspaceId,
      content: "PAGE TWO NEEDLE",
    });
    assert.equal(search.status, 200);
    const result = await search.json();
    assert.equal(result.candidates.length, 1);
    assert.equal(result.candidates[0].filename, "quarterly-report.pdf");
    const candidate = result.candidates[0];
    assert.doesNotMatch(JSON.stringify(result), /selected-source|\\\\Users/);

    const attachment = await request(
      "POST",
      "attachments",
      {
        workspaceId: scope.workspaceId,
        fileId: candidate.fileId,
        expectedVersion: candidate.version,
        selection: { page: 2 },
      },
      { "idempotency-key": "experience-attach-page-two" },
    );
    assert.equal(attachment.status, 201);
    const reference = await attachment.json();
    assert.deepEqual(reference.selection, { page: 2 });
    assert.equal(reference.accountId, scope.accountId);
    assert.equal(reference.workspaceId, scope.workspaceId);

    const resolved = await request(
      "GET",
      `attachments/${reference.referenceId}`,
      undefined,
      { "if-match": reference.etag },
      `attachments/${reference.referenceId}?workspaceId=${scope.workspaceId}`,
    );
    assert.equal(resolved.status, 200);
    const page = await resolved.json();
    assert.equal(page.passages.length, 1);
    assert.equal(page.passages[0].page, 2);
    assert.doesNotMatch(JSON.stringify(page), /PAGE ONE ALPHA/);

    const revoked = await request(
      "DELETE",
      `attachments/${reference.referenceId}`,
      undefined,
      {
        "if-match": reference.etag,
        "idempotency-key": "experience-revoke-page-two",
      },
      `attachments/${reference.referenceId}?workspaceId=${scope.workspaceId}`,
    );
    assert.equal(revoked.status, 204);
  },
);

async function hostRequest(connection, method, path, body) {
  const response = await fetch(`${connection.baseUrl}${path}`, {
    method,
    headers: {
      authorization: `Bearer ${connection.accessToken}`,
      "content-type": "application/json",
    },
    body: JSON.stringify(body),
  });
  return {
    status: response.status,
    body: response.status === 204 ? null : await response.json(),
  };
}

function twoPagePdf() {
  return makePdf([
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R 5 0 R] /Count 2 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 6 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 7 0 R >>",
    pdfStream("BT /F1 14 Tf 72 720 Td (PAGE ONE ALPHA) Tj ET"),
    pdfStream("BT /F1 14 Tf 72 720 Td (PAGE TWO NEEDLE) Tj ET"),
  ]);
}

function makePdf(objects) {
  let output = "%PDF-1.4\n";
  const offsets = [];
  for (let index = 0; index < objects.length; index += 1) {
    offsets.push(Buffer.byteLength(output, "ascii"));
    output += `${index + 1} 0 obj\n${objects[index]}\nendobj\n`;
  }
  const xref = Buffer.byteLength(output, "ascii");
  output += `xref\n0 ${objects.length + 1}\n`;
  output += "0000000000 65535 f \n";
  for (const offset of offsets) {
    output += `${offset.toString().padStart(10, "0")} 00000 n \n`;
  }
  output += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\n`;
  output += `startxref\n${xref}\n%%EOF\n`;
  return Buffer.from(output, "ascii");
}

function pdfStream(content) {
  return `<< /Length ${Buffer.byteLength(content, "ascii")} >>\nstream\n${content}\nendstream`;
}
