/* Track export — one or more tracks as GPX, KML, or a Google Maps link.
 *
 * Pure string builders (no imports, erasable types only) so the repo-root
 * node tests can load this file directly: tests/track-export.test.mjs.
 *
 * The points are the daemon's cleaned track (GET /rides/{id}/points) — the
 * same line Plan draws — not the original source file. */

/** The fields of a ride point the exports use (a RidePoint satisfies it). */
export interface ExportPoint {
    lon: number
    lat: number
    elevation?: number | null
    /** ISO 8601 */
    timestamp?: string | null
}

export interface ExportTrack {
    name: string
    points: ExportPoint[]
    /** '#rrggbb' line colour for KML; a default is used when absent */
    color?: string | null
}

const xml = (s: string) => s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')

/** 7 decimals of a degree is about 1 cm — the precision GPX devices write. */
const deg = (n: number) => n.toFixed(7).replace(/\.?0+$/, '')

/** A file name that is safe on macOS, Windows and Android. */
export function safeFileName(name: string, fallback = 'track'): string {
    const clean = Array.from(name, ch => (ch < ' ' ? ' ' : ch)).join('') // control characters
        .replace(/[\\/:*?"<>|]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .replace(/^\.+/, '')
        .slice(0, 120)
        .trim()
    return clean || fallback
}

/** GPX 1.1: one <trk> per track, with elevation and time where the point
 *  has them. Garmin, Strava, OsmAnd, Gaia and Google My Maps all read it. */
export function toGpx(tracks: ExportTrack[]): string {
    const out: string[] = [
        '<?xml version="1.0" encoding="UTF-8"?>',
        '<gpx version="1.1" creator="Dingo Plan" xmlns="http://www.topografix.com/GPX/1/1">',
    ]
    for (const t of tracks) {
        out.push('  <trk>', `    <name>${xml(t.name)}</name>`, '    <trkseg>')
        for (const p of t.points) {
            const ele = p.elevation != null ? `<ele>${p.elevation.toFixed(1)}</ele>` : ''
            const time = p.timestamp ? `<time>${xml(p.timestamp)}</time>` : ''
            out.push(ele || time
                ? `      <trkpt lat="${deg(p.lat)}" lon="${deg(p.lon)}">${ele}${time}</trkpt>`
                : `      <trkpt lat="${deg(p.lat)}" lon="${deg(p.lon)}"/>`)
        }
        out.push('    </trkseg>', '  </trk>')
    }
    out.push('</gpx>', '')
    return out.join('\n')
}

/** KML wants aabbggrr; Plan colours are #rrggbb. */
function kmlColor(hex: string | null | undefined): string {
    const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex ?? '')
    const [r, g, b] = m ? [m[1], m[2], m[3]] : ['e0', '7a', '2f'] // Dingo clay
    return `ff${b}${g}${r}`.toLowerCase()
}

/** KML 2.2: one LineString placemark per track. Opens in Google Earth and
 *  imports into Google My Maps (which shows the exact line). */
export function toKml(tracks: ExportTrack[], documentName?: string): string {
    const out: string[] = [
        '<?xml version="1.0" encoding="UTF-8"?>',
        '<kml xmlns="http://www.opengis.net/kml/2.2">',
        '  <Document>',
        `    <name>${xml(documentName ?? tracks[0]?.name ?? 'Dingo Plan tracks')}</name>`,
    ]
    for (const t of tracks) {
        const coords = t.points
            .map(p => `${deg(p.lon)},${deg(p.lat)}${p.elevation != null ? `,${p.elevation.toFixed(1)}` : ''}`)
            .join(' ')
        out.push(
            '    <Placemark>',
            `      <name>${xml(t.name)}</name>`,
            `      <Style><LineStyle><color>${kmlColor(t.color)}</color><width>4</width></LineStyle></Style>`,
            '      <LineString>',
            '        <tessellate>1</tessellate>',
            `        <coordinates>${coords}</coordinates>`,
            '      </LineString>',
            '    </Placemark>',
        )
    }
    out.push('  </Document>', '</kml>', '')
    return out.join('\n')
}

/** Google Maps takes at most 9 waypoints between the two ends of a link. */
export const GOOGLE_MAX_WAYPOINTS = 9

/** Indices of the `count` points that best keep the track's shape, plus the
 *  two ends, in track order. Greedy Douglas–Peucker: each pass adds the point
 *  farthest from the line through its already-chosen neighbours. */
export function keyPointIndices(points: ExportPoint[], count: number): number[] {
    const n = points.length
    if (n === 0) return []
    if (n <= count + 2) return points.map((_, i) => i)

    // Local flat projection (metres) — plenty for ranking deviations.
    const lat0 = points[0].lat * Math.PI / 180
    const xs = points.map(p => p.lon * 111320 * Math.cos(lat0))
    const ys = points.map(p => p.lat * 110540)
    const deviation = (i: number, a: number, b: number) => {
        const dx = xs[b] - xs[a], dy = ys[b] - ys[a]
        const len2 = dx * dx + dy * dy
        // A loop's ends meet: with no chord, use the distance from the end.
        if (len2 < 1) return Math.hypot(xs[i] - xs[a], ys[i] - ys[a])
        const t = Math.max(0, Math.min(1, ((xs[i] - xs[a]) * dx + (ys[i] - ys[a]) * dy) / len2))
        return Math.hypot(xs[i] - (xs[a] + t * dx), ys[i] - (ys[a] + t * dy))
    }

    const chosen = [0, n - 1]
    for (let pass = 0; pass < count; pass++) {
        let best = -1, bestDev = 0
        for (let s = 0; s < chosen.length - 1; s++) {
            const a = chosen[s], b = chosen[s + 1]
            for (let i = a + 1; i < b; i++) {
                const d = deviation(i, a, b)
                if (d > bestDev) { bestDev = d; best = i }
            }
        }
        if (best < 0) break
        chosen.push(best)
        chosen.sort((p, q) => p - q)
    }
    return chosen
}

export type GoogleTravelMode = 'driving' | 'bicycling' | 'walking'

/** A Google Maps directions link through the track's start, end and up to
 *  nine key points. Google routes between them on roads IT picks, so the
 *  result follows the track only roughly — GPX and KML carry the exact line. */
export function googleMapsUrl(points: ExportPoint[], travelMode?: GoogleTravelMode): string | null {
    if (points.length < 2) return null
    const at = (i: number) => `${points[i].lat.toFixed(5)},${points[i].lon.toFixed(5)}`
    const idx = keyPointIndices(points, GOOGLE_MAX_WAYPOINTS)
    const params = new URLSearchParams({
        api: '1',
        origin: at(idx[0]),
        destination: at(idx[idx.length - 1]),
    })
    const mid = idx.slice(1, -1)
    if (mid.length > 0) params.set('waypoints', mid.map(at).join('|'))
    if (travelMode) params.set('travelmode', travelMode)
    return `https://www.google.com/maps/dir/?${params}`
}

/** Hand a generated file to the browser's download flow. */
export function downloadText(fileName: string, mime: string, text: string): void {
    const url = URL.createObjectURL(new Blob([text], { type: mime }))
    const a = document.createElement('a')
    a.href = url
    a.download = fileName
    document.body.appendChild(a)
    a.click()
    a.remove()
    // Revoke after the click has been handled, not in the same tick.
    setTimeout(() => URL.revokeObjectURL(url), 1000)
}
