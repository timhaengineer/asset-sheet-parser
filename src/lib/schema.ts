import { z } from "zod";

/**
 * Data shapes for the whole pipeline. Types are inferred from these schemas,
 * so the schema is the single source of truth.
 */

export const ASSET_TYPES = [
  "laptop",
  "desktop",
  "workstation",
  "server",
  "tablet",
  "nas",
  "monitor",
  "peripheral",
  "other",
] as const;
export const AssetTypeSchema = z.enum(ASSET_TYPES);
export type AssetType = z.infer<typeof AssetTypeSchema>;

const COMPUTER_TYPES: ReadonlySet<AssetType> = new Set(["laptop", "desktop", "workstation", "server", "tablet", "nas"]);
export const isComputerType = (type: AssetType): boolean => COMPUTER_TYPES.has(type);

/** 0 = pure guess, 1 = certain. The UI highlights anything below REVIEW_THRESHOLD. */
export const ConfidenceSchema = z.number().min(0).max(1);
export const REVIEW_THRESHOLD = 0.7;

/** Where a value came from, so the user can see and challenge every guess. */
export const SourceSchema = z.discriminatedUnion("kind", [
  // Read directly from a column we mapped to this field.
  z.object({ kind: z.literal("column"), column: z.string() }),
  // Pulled out of free text, e.g. "HP EliteBook 840 G8 / i5 / 16GB".
  z.object({ kind: z.literal("text"), column: z.string(), text: z.string() }),
  // Not written anywhere; derived from other values, e.g. "Latitude" => laptop.
  z.object({ kind: z.literal("inferred"), reason: z.string() }),
  // Typed in by the user on the review screen.
  z.object({ kind: z.literal("user") }),
]);
export type Source = z.infer<typeof SourceSchema>;

const extracted = <T extends z.ZodType>(value: T) =>
  z.object({ value, confidence: ConfidenceSchema, source: SourceSchema });

export const StorageDriveSchema = z.object({
  count: z.number().int().positive(),
  sizeGb: z.number().positive(),
  media: z.enum(["SSD", "HDD", "unknown"]),
});
export const StorageSchema = z.object({
  totalGb: z.number().positive(),
  drives: z.array(StorageDriveSchema).min(1),
});
export type Storage = z.infer<typeof StorageSchema>;

export const AssetFieldsSchema = z.object({
  // Required by the brief (when present in the file)
  assetType: extracted(AssetTypeSchema).optional(),
  manufacturer: extracted(z.string()).optional(),
  model: extracted(z.string()).optional(),
  serialNumber: extracted(z.string()).optional(),
  cpu: extracted(z.string()).optional(),
  ramGb: extracted(z.number().positive()).optional(),
  storage: extracted(StorageSchema).optional(),
  screenInches: extracted(z.number().positive()).optional(),
  // Bonus fields
  assetTag: extracted(z.string()).optional(),
  purchaseDate: extracted(z.iso.date()).optional(),
  assignedTo: extracted(z.string()).optional(),
  location: extracted(z.string()).optional(),
  notes: extracted(z.string()).optional(),
});
export type AssetFields = z.infer<typeof AssetFieldsSchema>;
export type AssetField = keyof AssetFields;

export const WARNING_CODES = [
  "missing-serial",
  "duplicate-serial",
  "not-a-computer",
  "low-confidence",
  "ambiguous-date",
  "unparsed-value",
] as const;
export const WarningSchema = z.object({
  code: z.enum(WARNING_CODES),
  message: z.string(),
  field: z.string().optional(),
});
export type Warning = z.infer<typeof WarningSchema>;

export const AssetSchema = z.object({
  id: z.string(),
  sheetName: z.string(),
  /** 1-based, matches the row number the user sees in Excel. */
  rowNumber: z.number().int().positive(),
  fields: AssetFieldsSchema,
  /** Columns we didn't map to a field, kept so no information is lost. */
  extras: z.record(z.string(), z.string()),
  warnings: z.array(WarningSchema),
});
export type Asset = z.infer<typeof AssetSchema>;
