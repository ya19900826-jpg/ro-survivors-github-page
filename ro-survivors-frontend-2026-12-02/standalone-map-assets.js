import { fetchAsset } from "./standalone-asset-timeout.js";

// Grid lengths describe decoded bytes. Some maps have no walls, and shared
// scenery files can contain vertices beyond the last mesh used on this map.
function gridSize(width, height) {
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) ||
      width < 1 || height < 1 || !Number.isSafeInteger(width * height)) {
    throw new Error("Invalid map dimensions");
  }
  return width * height;
}

// Entering a scene needs dozens of files at once. One dropped mobile request
// must not fail the whole scene, so retry that file before reporting an error.
export function createAssetReader(fetcher = fetch, delays = [400, 1600]) {
  // A 200 response may have been cached before its content could be checked.
  // Bypass both the worker and HTTP cache on the next attempt for that file.
  const failed = new Set();
  async function attempt(url, run) {
    for (let tries = 0; ; tries++) {
      try {
        const data = await run(failed.has(url));
        failed.delete(url);
        return data;
      } catch (error) {
        failed.add(url);
        // A stalled request has already used the full idle timeout.
        if (tries >= delays.length || error?.name === "AbortError") throw error;
        await new Promise(resolve => setTimeout(resolve, delays[tries]));
      }
    }
  }
  async function request(url, cache) {
    const response = await fetchAsset(fetcher, url, { cache });
    if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
    return response;
  }
  return {
    read: (url, decode) => attempt(url, async reload => decode(await request(url, reload ? "reload" : "default"))),
    // For loaders that request the URL themselves, such as renderer textures.
    load: (url, loader) => attempt(url, async reload => {
      if (reload) await (await request(url, "reload")).arrayBuffer();
      return loader(url);
    }),
  };
}

export function createMapReader(fetcher = fetch, delays) {
  const { read, load } = createAssetReader(fetcher, delays);
  const json = url => read(url, response => response.json());
  const binary = (url, stride, count, minimum = 0) => read(url, async response => {
    const bytes = await response.arrayBuffer();
    if (bytes.byteLength % stride || bytes.byteLength < minimum ||
        (count !== undefined && bytes.byteLength !== stride * count)) {
      throw new Error(`Invalid map data length: ${url} (${bytes.byteLength} bytes)`);
    }
    return bytes;
  });

  async function models(folder, file, texture) {
    const info = await json(folder + file);
    let floats = 0;
    for (const model of info.models) {
      for (const { offset, count } of model.meshes) {
        if (!Number.isSafeInteger(offset) || offset < 0 || !Number.isSafeInteger(count) || count < 0) {
          throw Error("Invalid model mesh");
        }
        floats = Math.max(floats, offset + count * 5);
      }
    }
    const frames = (prefix, count) => Promise.all(Array.from({ length: count }, (_, i) => texture(prefix + i + ".jpg")));
    const [data, textures, waterTextures, themes] = await Promise.all([
      binary(folder + "models.bin", 20, undefined, floats * 4),
      Promise.all(info.textures.map(texture)),
      frames("water/w", info.water?.frames ?? 0),
      Promise.all(Object.entries(info.themeWater ?? {}).map(async ([id, water]) => [
        id, { ...water, frames: await frames(`water_${id}/w`, water.frames) },
      ])),
    ]);
    return { ...info, textures, waterTextures, themeWater: info.themeWater && Object.fromEntries(themes), data: new Float32Array(data) };
  }

  return async function readMap(name, path, loadTexture, loadAmbient = true, media = null) {
    const map = await json(path);
    const folder = path.slice(0, path.lastIndexOf("/") + 1);
    const urls = [];
    const packed = media?.textures(name);
    const texture = async file => {
      const url = folder + file;
      const compact = packed && await packed(file);
      if (compact) {
        try {
          const result = await loadTexture(compact);
          urls.push(compact);
          return result;
        } catch { /* Unsupported codecs fall back independently. */ }
      }
      urls.push(url);
      return load(url, loadTexture);
    };
    const tiles = gridSize(map.width, map.height);
    const { collision, altitude } = map;
    const cellsFor = async file => new Float32Array(await binary(folder + file, 32, tiles));
    const [cells, heights, walls, walkMask, altitudeData, themes, ambient, scenery, atlas, shadow, light] = await Promise.all([
      cellsFor(map.cells),
      binary(folder + map.heights, 16, tiles),
      binary(folder + map.walls, 80),
      collision && binary(folder + collision.file, 1, gridSize(collision.w, collision.h)),
      altitude && binary(folder + altitude.file, 16, gridSize(altitude.w, altitude.h)),
      Promise.all((map.themes ?? []).map(async theme => ({ id: theme.id, cells: await cellsFor(theme.cells) }))),
      loadAmbient && map.ambient && json(folder + map.ambient),
      map.models && models(folder, map.models, texture),
      texture(map.atlas), texture(map.shadow), texture(map.light),
    ]);
    const sounds = (ambient?.files ?? []).map((file, i) => [`amb_${name}_${i}`, folder + file]);
    return {
      urls, sounds,
      map: {
        name, width: map.width, height: map.height, lightmapCell: map.lightmapCell, zoom: map.zoom ?? 10,
        atlas, shadow, light, cells, heights: new Float32Array(heights), walls: new Float32Array(walls),
        themes, models: scenery ?? null, minimap: map.minimap ? folder + map.minimap : null,
        minimapBounds: map.minimapBounds,
        walk: collision ? { w: collision.w, h: collision.h, mask: new Uint8Array(walkMask) } : null,
        altitude: altitude ? { w: altitude.w, h: altitude.h, heights: new Float32Array(altitudeData) } : null,
        ambient: ambient ? { ids: sounds.map(([id]) => id), emitters: ambient.emitters } : null,
        warps: map.warps ?? [], start: map.start ?? null, center: map.center ?? null,
        fires: map.fires ?? [], lights: map.lights ?? [], effects: map.effects ?? [],
      },
    };
  };
}

const failedSheets = new WeakSet();

// Lazy background requests are best-effort. At launch a placeholder texture
// must not be mistaken for a usable sheet, even if its loader logged the error.
export async function requireSheets(scene, ids, fetcher = fetch) {
  const unique = [...new Set(ids)];
  // A decoder can reject an HTTP 200 that has already reached both caches.
  // Refresh only previously failed sheets, before retrying the renderer.
  for (const id of unique) {
    const sheet = scene.sheetInfo(id);
    if (!sheet?.url || sheet.loaded || !failedSheets.has(sheet)) continue;
    const response = await fetchAsset(fetcher, sheet.url, { cache: "reload" }, 30000);
    if (!response.ok) throw Error(`${sheet.url}: HTTP ${response.status}`);
    await response.arrayBuffer();
  }
  await scene.loadSheets(unique);
  const missing = unique.filter(id => {
    const sheet = scene.sheetInfo(id);
    if (sheet?.loaded) { failedSheets.delete(sheet); return false; }
    if (sheet) failedSheets.add(sheet);
    return true;
  });
  if (missing.length) throw new Error("Missing battle sheets: " + missing.join(", "));
}
