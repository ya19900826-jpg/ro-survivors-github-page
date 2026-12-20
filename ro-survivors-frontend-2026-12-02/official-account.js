// These endpoints are owned by the official game. A fork's config cannot
// choose the origin of the password form or where the official client sends it.
export const officialSite = "https://ro.philforge.com";
export const officialAPI = "https://supabase.xaidating.com";
const directSites = new Set([officialSite, "https://unknown-ai-game.github.io", "https://irons163.github.io"]);

export function accountMode(url, origin, allowedOrigins, local) {
  if (url.origin === officialAPI && !local && !directSites.has(origin)) {
    return origin.startsWith("https://") ? "delegated" : null;
  }
  return local || allowedOrigins === undefined ||
    (Array.isArray(allowedOrigins) && allowedOrigins.includes(origin)) ? "direct" : null;
}

// Fixed queries shared by the game and the isolated official frame. The
// authenticated client supplies its own owner. Never forward a query builder,
// column list, URL, arbitrary headers or filters supplied by another site.
const metadata = "revision,updated_at";
export function accountQuery(client, owner, operation, value) {
  if (client.gameQuery) return client.gameQuery(operation, value);
  const profiles = "ro_player_profiles";
  switch (operation) {
    case "profile":
      // Old self-hosted profiles may not yet have a display_name column.
      return client.from(profiles).select().eq("owner_id", owner).maybeSingle();
    case "handle":
      if (typeof value === "string")
        return client.from(profiles).insert({handle:value}).select("handle").single();
      break;
    case "rename":
      if (typeof value === "string")
        return client.from(profiles).update({display_name:value}).eq("owner_id", owner).select("display_name").single();
      break;
    case "head":
    case "save":
      return client.from("ro_cloud_saves").select(operation === "save" ? metadata + ",save" : metadata)
        .eq("owner_id", owner).maybeSingle();
    case "history":
      return client.from("ro_cloud_history").select(metadata).eq("owner_id", owner)
        .order("archived_at", {ascending:false}).limit(10);
    case "revision":
      if (typeof value === "string")
        return client.from("ro_cloud_history").select(metadata + ",save").eq("owner_id", owner)
          .eq("revision", value).maybeSingle();
  }
  throw new Error("Unsupported account operation");
}
