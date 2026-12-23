import { v2 } from "@muonhub/shared";

/**
 * The built-in device types ship with MuonHub (`v2.BUILTIN_DEVICE_TYPES`) and are always offered;
 * types published to the catalogue are added, and a published copy of a built-in id and version
 * replaces it.
 */
export function withBuiltInTypes(published: readonly v2.DeviceType[]): v2.DeviceType[] {
  const byKey = new Map<string, v2.DeviceType>();
  for (const type of [...v2.BUILTIN_DEVICE_TYPES, ...published]) {
    byKey.set(`${type.id}:${String(type.version)}`, type);
  }
  return [...byKey.values()];
}
