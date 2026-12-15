/** Distance helpers for ordering packs by how close they are to a set of tracks. */

type Coord = [number, number] // [lon, lat]
type Geom = { coordinates: Coord[] } | null

const MAX_POINTS = 150 // sampled points kept per side — keeps the pair scan small

function haversineKm(a: Coord, b: Coord): number {
    const R = 6371
    const rad = Math.PI / 180
    const dLat = (b[1] - a[1]) * rad
    const dLon = (b[0] - a[0]) * rad
    const s = Math.sin(dLat / 2) ** 2
        + Math.cos(a[1] * rad) * Math.cos(b[1] * rad) * Math.sin(dLon / 2) ** 2
    return 2 * R * Math.asin(Math.min(1, Math.sqrt(s)))
}

/** Evenly thin all track points down to at most `max` points. */
export function samplePoints(geoms: Geom[], max = MAX_POINTS): Coord[] {
    const all: Coord[] = []
    for (const g of geoms) if (g) all.push(...g.coordinates)
    if (all.length <= max) return all
    const step = all.length / max
    const out: Coord[] = []
    for (let i = 0; i < max; i++) out.push(all[Math.floor(i * step)])
    return out
}

/** Smallest distance in km between any point of `a` and any point of `b`.
 *  Infinity when either side has no points (such packs sort last). */
export function minDistanceKm(a: Coord[], b: Coord[]): number {
    let best = Infinity
    for (const p of a) for (const q of b) {
        const d = haversineKm(p, q)
        if (d < best) best = d
    }
    return best
}
