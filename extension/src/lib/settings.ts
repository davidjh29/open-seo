import { z } from "zod";
import type { DataSource } from "./dataforseo";
import { DEFAULT_DAILY_CAP_USD } from "./spend";
import type { KeyValueStore } from "./types";

const KEY = "settings";

const settingsSchema = z.object({
  enabled: z.boolean().default(true),
  source: z.enum(["treg", "dataforseo"]).default("treg"),
  tregToken: z.string().default(""),
  login: z.string().default(""),
  password: z.string().default(""),
  // DataForSEO market; 2840 is the United States.
  locationCode: z.number().int().positive().default(2840),
  languageCode: z.string().min(2).default("en"),
  dailyCapUsd: z.number().nonnegative().default(DEFAULT_DAILY_CAP_USD),
  // An OpenSEO project, e.g. https://app.openseo.so/p/abc123; empty for none.
  openSeoProjectUrl: z
    .string()
    .regex(/^(https?:\/\/[^/\s]+\/p\/[^/?#\s]+)?$/)
    .default(""),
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

/** The chosen data source with its credentials, or null if they are missing. */
export function dataSourceOf(settings: Settings): DataSource | null {
  if (settings.source === "treg") {
    return settings.tregToken
      ? { kind: "treg", token: settings.tregToken }
      : null;
  }
  return settings.login && settings.password
    ? { kind: "dataforseo", login: settings.login, password: settings.password }
    : null;
}
