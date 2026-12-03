import { z } from "zod";
import type { DataSource } from "./dataforseo";
import { DEFAULT_DAILY_CAP_USD } from "./spend";
import type { KeyValueStore } from "./types";

const KEY = "settings";

const settingsSchema = z.object({
  enabled: z.boolean().default(true),
  tregToken: z.string().default(""),
  login: z.string().default(""),
  password: z.string().default(""),
  // DataForSEO market; 2840 is the United States.
  locationCode: z.number().int().positive().default(2840),
  languageCode: z.string().min(2).default("en"),
  dailyCapUsd: z.number().nonnegative().default(DEFAULT_DAILY_CAP_USD),
});

export type Settings = z.infer<typeof settingsSchema>;

export async function loadSettings(store: KeyValueStore): Promise<Settings> {
  const parsed = settingsSchema.safeParse((await store.get(KEY)) ?? {});
  return parsed.success ? parsed.data : settingsSchema.parse({});
}

export async function saveSettings(
  store: KeyValueStore,
  settings: Settings,
): Promise<void> {
  await store.set(KEY, settingsSchema.parse(settings));
}

/**
 * Whichever account is filled in, or null if neither is. A DataForSEO account
 * wins over treg when both are, as it does in OpenSEO itself.
 */
export function dataSourceOf(settings: Settings): DataSource | null {
  if (settings.login && settings.password) {
    return {
      kind: "dataforseo",
      login: settings.login,
      password: settings.password,
    };
  }
  return settings.tregToken
    ? { kind: "treg", token: settings.tregToken }
    : null;
}
