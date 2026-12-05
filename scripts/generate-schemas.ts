#!/usr/bin/env tsx

import { readFileSync, writeFileSync } from "fs";
import { join, resolve } from "path";
import { stringify } from "safe-stable-stringify";
import * as TJS from "typescript-json-schema";

// Legacy schema versions that should remain as JSON Schema draft-07
const LEGACY_SCHEMAS = ["2024-11-05", "2025-03-26", "2025-06-18"];

// Modern schema versions that use JSON Schema 2020-12
const MODERN_SCHEMAS = ["2025-11-25", "2026-07-28", "draft"];

// Released schemas where JSONValue predates the number/null generator fix
const PRE_JSON_VALUE_FIX_SCHEMAS = [
  ...LEGACY_SCHEMAS,
  "2025-11-25",
  "2026-07-28",
];

// All schema versions to generate
const ALL_SCHEMAS = [...LEGACY_SCHEMAS, ...MODERN_SCHEMAS];

// Check if we're in check mode (validate existing schemas match generated ones)
const CHECK_MODE = process.argv.includes("--check");

/**
 * Render and normalize JSON schema output for a specific spec version.
 */
function buildExpectedSchema(schemaTs: string, version: string): string {
  const defaultArgs = TJS.getDefaultArgs();
  const resolvedSchemaTs = resolve(schemaTs).replace(/\\/g, "/");
  const program = TJS.getProgramFromFiles([resolvedSchemaTs], {
    strictNullChecks: defaultArgs.strictNullChecks,
    esModuleInterop: defaultArgs.esModuleInterop,
    skipLibCheck: true,
    emitDecoratorMetadata: defaultArgs.experimentalDecorators,
    experimentalDecorators: defaultArgs.experimentalDecorators,
  });
  const definition = TJS.generateSchema(
    program,
    "*",
    {
      ...defaultArgs,
      defaultNumberType: "integer",
      required: true,
      skipLibCheck: true,
    },
    [resolvedSchemaTs],
  );
  if (!definition) {
    throw new Error(`No output definition generated for ${version}`);
  }

  // typescript-json-schema runs with defaultNumberType="integer" and without
  // strictNullChecks, which turns JSONValue's `number` union arm into
  // `"integer"` and drops `null`. Restore RFC 8259 scalar types on JSONValue.
  if (!PRE_JSON_VALUE_FIX_SCHEMAS.includes(version)) {
    const jsonValue = definition.definitions?.JSONValue;
    if (
      jsonValue &&
      typeof jsonValue === "object" &&
      Array.isArray(jsonValue.anyOf)
    ) {
      for (const branch of jsonValue.anyOf) {
        if (
          branch &&
          typeof branch === "object" &&
          Array.isArray(branch.type)
        ) {
          branch.type = ["string", "number", "boolean", "null"];
        }
      }
    }
  }

  let content = (stringify(definition, null, 4) ?? "") + "\n\n";

  if (!LEGACY_SCHEMAS.includes(version)) {
    content = content.replace(
      /http:\/\/json-schema\.org\/draft-07\/schema#/g,
      "https://json-schema.org/draft/2020-12/schema",
    );
    content = content.replace(/"definitions":/g, '"$defs":');
    content = content.replace(/#\/definitions\//g, "#/$defs/");
  }

  return content;
}

/**
 * Generate JSON schema for a specific version
 */
async function generateSchema(
  version: string,
  check: boolean = false,
): Promise<boolean> {
  const schemaDir = join("schema", version);
  const schemaTs = join(schemaDir, "schema.ts");
  const schemaJson = join(schemaDir, "schema.json");

  if (check) {
    const existingSchema = readFileSync(schemaJson, "utf-8");

    try {
      const expectedSchema = buildExpectedSchema(schemaTs, version);

      if (existingSchema.trim() !== expectedSchema.trim()) {
        console.error(`  ✗ Schema ${version} is out of date!`);
        return false;
      }

      console.log(`  ✓ Schema ${version} is up to date`);
      return true;
    } catch (error) {
      console.error(`Failed to check schema for ${version}`);
      throw error;
    }
  } else {
    try {
      const expectedSchema = buildExpectedSchema(schemaTs, version);
      writeFileSync(schemaJson, expectedSchema, "utf-8");
    } catch (error) {
      console.error(`Failed to generate schema for ${version}`);
      throw error;
    }

    console.log(`  ✓ Generated schema for ${version}`);
    return true;
  }
}

/**
 * Main function
 */
async function main(): Promise<void> {
  if (CHECK_MODE) {
    console.log("Checking JSON schemas in parallel...\n");

    const results = await Promise.all(
      ALL_SCHEMAS.map((version) => generateSchema(version, true)),
    );

    const allValid = results.every((valid) => valid);

    console.log();
    if (!allValid) {
      console.error(
        "Error: Some schemas are out of date. Run: npm run generate:schema:json",
      );
      process.exit(1);
    } else {
      console.log("All schemas are up to date!");
    }
  } else {
    console.log("Generating JSON schemas in parallel...\n");

    await Promise.all(
      ALL_SCHEMAS.map((version) => generateSchema(version, false)),
    );

    console.log("\nSchema generation complete!");
    console.log(`- (draft-07): ${LEGACY_SCHEMAS.join(", ")}`);
    console.log(`- (2020-12): ${MODERN_SCHEMAS.join(", ")}`);
  }
}

main().catch((error) => {
  console.error("Schema generation failed:", error);
  process.exit(1);
});
