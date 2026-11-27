import { z } from 'zod';

export const ASSET_BASE_URL = 'paperboy-asset://local';

export function buildAssetUrl(relativePath: string): string {
  const clean = relativePath.replace(/^\/+/, '');
  return `${ASSET_BASE_URL}/${clean}`;
}

export const ClipDefinitionSchema = z.object({
  sheet: z.string(),
  row: z.number().int().nonnegative(),
  frames: z.number().int().positive(),
  fps: z.number().positive(),
  loop: z.boolean(),
  next: z.string().optional(),
  minDurationMs: z.number().int().nonnegative().optional(),
  microEvents: z.array(z.string()).optional(),
});
export type ClipDefinition = z.infer<typeof ClipDefinitionSchema>;

export const SpriteManifestSchema = z.object({
  id: z.string(),
  name: z.string(),
  version: z.string(),
  cellWidth: z.number().int().positive(),
  cellHeight: z.number().int().positive(),
  pivot: z.object({
    x: z.number(),
    y: z.number(),
  }),
  defaultScale: z.number().int().positive().default(2),
  palette: z.string().optional(),
  sheets: z.record(z.string()),
  clips: z.record(ClipDefinitionSchema),
});
export type SpriteManifest = z.infer<typeof SpriteManifestSchema>;
