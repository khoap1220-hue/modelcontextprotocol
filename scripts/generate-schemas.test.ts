import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import Ajv2020 from "ajv/dist/2020";
import addFormats from "ajv-formats";

const root = path.resolve(__dirname, "..");

function compileDraftType(typeName: string) {
  const schema = JSON.parse(
    readFileSync(path.join(root, "schema/draft/schema.json"), "utf8"),
  ) as {
    $schema: string;
    $defs: Record<string, object>;
  };
  const ajv = new Ajv2020({ allErrors: true, strict: false });
  addFormats(ajv);
  return ajv.compile({
    $schema: schema.$schema,
    $defs: schema.$defs,
    ...schema.$defs[typeName],
  });
}

test("draft JSONValue accepts fractional numbers and null in extension settings", () => {
  const validateClient = compileDraftType("ClientCapabilities");
  const validateServer = compileDraftType("ServerCapabilities");

  const validPayloads = [
    {
      extensions: {
        "com.example/telemetry": {
          sampleRate: 0.25,
          fallbackEndpoint: null,
        },
      },
    },
    {
      extensions: {
        "com.example/telemetry": {
          sampleRate: 0.25,
        },
      },
    },
    {
      extensions: {
        "com.example/telemetry": {
          fallbackEndpoint: null,
        },
      },
    },
    {
      extensions: {
        "com.example/telemetry": {
          thresholds: [null, 0.25, 1, "warn", false, { nested: null }],
        },
      },
    },
  ];

  for (const payload of validPayloads) {
    assert.equal(
      validateClient(payload),
      true,
      JSON.stringify(validateClient.errors),
    );
    assert.equal(
      validateServer(payload),
      true,
      JSON.stringify(validateServer.errors),
    );
  }

  assert.equal(
    validateClient({
      extensions: {
        "com.example/telemetry": 0.25,
      },
    }),
    false,
  );
  assert.equal(
    validateServer({
      extensions: {
        "com.example/telemetry": null,
      },
    }),
    false,
  );
});
