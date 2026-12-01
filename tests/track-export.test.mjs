/* Track export from Plan's detail pane — GPX, KML and the Google Maps link.
   (apps/plan/src/export/trackFiles.ts — erasable TypeScript, loaded as-is.)

   The rules under test: the files carry every point in order with valid
   escaping, and the Google link never exceeds the 9 waypoints Google takes
   while it keeps the points that give the track its shape. */
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  toGpx,
  toKml,
  googleMapsUrl,
  keyPointIndices,
  safeFileName,
  GOOGLE_MAX_WAYPOINTS,
} from '../apps/plan/src/export/trackFiles.ts';

const track = {
  name: 'Bells Line <east> & "back"',
  color: '#3366cc',
  points: [
    { lon: 150.1234567, lat: -33.5, elevation: 812.34, timestamp: '2026-11-03T22:10:00Z' },
    { lon: 150.2, lat: -33.55, elevation: null, timestamp: null },
    { lon: 150.3, lat: -33.6, elevation: 640, timestamp: '2026-11-03T22:20:00Z' },
  ],
};

test('GPX: every point in order, with elevation and time where known', () => {
  const gpx = toGpx([track]);
  assert.match(gpx, /^<\?xml version="1\.0" encoding="UTF-8"\?>\n<gpx version="1\.1" /);
  assert.equal((gpx.match(/<trkpt /g) || []).length, 3);
  assert.ok(gpx.includes('<trkpt lat="-33.5" lon="150.1234567"><ele>812.3</ele><time>2026-11-03T22:10:00Z</time></trkpt>'));
  // A point with neither value is a bare, self-closed trkpt.
  assert.ok(gpx.includes('<trkpt lat="-33.55" lon="150.2"/>'));
  assert.ok(gpx.indexOf('lat="-33.5"') < gpx.indexOf('lat="-33.55"'));
});

test('GPX and KML escape the track name', () => {
  const escaped = 'Bells Line &lt;east&gt; &amp; &quot;back&quot;';
  assert.ok(toGpx([track]).includes(`<name>${escaped}</name>`));
  assert.ok(toKml([track]).includes(`<name>${escaped}</name>`));
});

test('GPX: one trk per track', () => {
  const gpx = toGpx([track, { name: 'Second', points: track.points }]);
  assert.equal((gpx.match(/<trk>/g) || []).length, 2);
  assert.equal((gpx.match(/<trkseg>/g) || []).length, 2);
});

test('KML: lon,lat[,ele] order and an aabbggrr colour', () => {
  const kml = toKml([track]);
  assert.ok(kml.includes('<coordinates>150.1234567,-33.5,812.3 150.2,-33.55 150.3,-33.6,640.0</coordinates>'));
  // #3366cc -> ff + cc + 66 + 33
  assert.ok(kml.includes('<color>ffcc6633</color>'));
  assert.equal((kml.match(/<Placemark>/g) || []).length, 1);
});

test('KML: a track with no colour gets the default line colour', () => {
  assert.match(toKml([{ name: 'x', points: track.points }]), /<color>ff[0-9a-f]{6}<\/color>/);
});

test('file names lose the characters a file system refuses', () => {
  assert.equal(safeFileName('Kalbarri: to/from "Perth"?'), 'Kalbarri to from Perth');
  assert.equal(safeFileName('  ///  '), 'track');
  assert.equal(safeFileName('.hidden'), 'hidden');
});

/** An L-shaped track: east 100 steps, then north 100 steps. */
function lShape() {
  const pts = [];
  for (let i = 0; i <= 100; i++) pts.push({ lon: 150 + i * 0.001, lat: -33 });
  for (let i = 1; i <= 100; i++) pts.push({ lon: 150.1, lat: -33 + i * 0.001 });
  return pts;
}

test('key points keep the ends and the corner', () => {
  const pts = lShape();
  const idx = keyPointIndices(pts, 1);
  assert.deepEqual(idx, [0, 100, 200]);
});

test('key points: a short track returns every point', () => {
  assert.deepEqual(keyPointIndices(track.points, 9), [0, 1, 2]);
});

test('key points: a loop still spreads round the circuit', () => {
  const pts = [];
  for (let i = 0; i <= 360; i++) {
    const a = (i * Math.PI) / 180;
    pts.push({ lon: 150 + 0.05 * Math.cos(a), lat: -33 + 0.05 * Math.sin(a) });
  }
  const idx = keyPointIndices(pts, 3);
  assert.equal(idx.length, 5);
  assert.equal(idx[0], 0);
  assert.equal(idx[4], 360);
  // The first pick on a loop is the far side, not a point next to the start.
  assert.ok(idx.some(i => Math.abs(i - 180) <= 2));
});

test('Google link: origin, destination and at most 9 waypoints', () => {
  const pts = [];
  for (let i = 0; i < 500; i++) {
    pts.push({ lon: 150 + i * 0.002, lat: -33 + 0.05 * Math.sin(i / 20) });
  }
  const url = new URL(googleMapsUrl(pts, 'driving'));
  assert.equal(url.origin + url.pathname, 'https://www.google.com/maps/dir/');
  assert.equal(url.searchParams.get('api'), '1');
  assert.equal(url.searchParams.get('origin'), '-33.00000,150.00000');
  assert.equal(url.searchParams.get('destination'), `${pts[499].lat.toFixed(5)},${pts[499].lon.toFixed(5)}`);
  assert.equal(url.searchParams.get('travelmode'), 'driving');
  const way = url.searchParams.get('waypoints').split('|');
  assert.equal(way.length, GOOGLE_MAX_WAYPOINTS);
  for (const w of way) assert.match(w, /^-?\d+\.\d{5},-?\d+\.\d{5}$/);
});

test('Google link: two points need no waypoints; one point is no link', () => {
  const two = new URL(googleMapsUrl(track.points.slice(0, 2)));
  assert.equal(two.searchParams.get('waypoints'), null);
  assert.equal(two.searchParams.get('travelmode'), null);
  assert.equal(googleMapsUrl(track.points.slice(0, 1)), null);
});
