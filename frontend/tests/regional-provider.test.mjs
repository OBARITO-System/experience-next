import assert from "node:assert/strict";
import test from "node:test";

import { RegionalGeocodingProvider } from "../lib/maps/regional-provider.ts";
import { REGIONAL_DATA } from "../lib/maps/regional-data.ts";
import {
  OSM_ROUTE_METADATA,
  OsmRoadRoutingProvider,
} from "../lib/maps/road-routing-provider.ts";
import { RouteApiProvider } from "../lib/maps/route-client.ts";

test("regional geocoder exposes multilingual exact, alias and ambiguous matches", async () => {
  const provider = new RegionalGeocodingProvider();
  const matches = await provider.search("Cumilla", "en");
  assert.equal(matches.length, 2);
  assert.equal(
    matches.every((match) => match.ambiguous),
    true,
  );
  assert.deepEqual(
    new Set(matches.map((match) => match.place.level)),
    new Set(["district", "municipality"]),
  );

  const bangla = await provider.search("লাকসাম", "bn");
  assert.equal(bangla[0].place.id, "bd-laksam-upazila");
  assert.equal(bangla[0].matchType, "exact");
});

test("regional reverse geocoder and administrative discovery use the same tree", async () => {
  const provider = new RegionalGeocodingProvider();
  const reverse = await provider.reverse({
    latitude: 23.4609839,
    longitude: 91.1812216,
  });
  assert.equal(reverse.place.level, "municipality");
  assert.ok(reverse.parentNames.includes("Cumilla District"));
  assert.equal(
    await provider.reverse({ latitude: 0, longitude: 0 }),
    undefined,
  );

  const children = await provider.children("bd-cumilla-district");
  assert.deepEqual(
    new Set(children.map((child) => child.place.id)),
    new Set(["bd-laksam-upazila", "bd-cumilla-city"]),
  );
});

test("bounded OSM road graph returns actual route geometry without ETA", async () => {
  const provider = new OsmRoadRoutingProvider();
  const route = await provider.route(
    { latitude: 23.4615, longitude: 91.1801 },
    { latitude: 23.2427, longitude: 91.1195 },
  );
  assert.equal(route.kind, "road-network");
  assert.ok(route.points.length >= 3);
  assert.ok(route.distanceKm > 20);
  assert.ok(route.roadDistanceKm > 20);
  assert.ok(route.connectorDistanceKm < route.distanceKm);
  assert.ok(route.caveat.includes("OpenStreetMap contributors"));
  assert.ok(route.caveat.includes("ODbL-1.0"));
  assert.equal("etaMinutes" in route, false);
  assert.equal(OSM_ROUTE_METADATA.license, "ODbL-1.0");
  assert.deepEqual(OSM_ROUTE_METADATA.bounds, {
    minLatitude: 23.1,
    maxLatitude: 23.6,
    minLongitude: 91,
    maxLongitude: 91.3,
  });
});

test("regional dataset declares bounded scope and ODbL license", () => {
  assert.equal(REGIONAL_DATA.license.id, "ODbL-1.0");
  assert.match(REGIONAL_DATA.scope, /Cumilla/);
  assert.ok(REGIONAL_DATA.coordinatePrecisionMeters >= 100);
});

test("route client sends only bounded endpoints to the local route API", async () => {
  const calls = [];
  const provider = new RouteApiProvider(async (input, init) => {
    calls.push({ input, init });
    return Response.json({
      id: "osm-route",
      points: [
        { latitude: 23.461, longitude: 91.18 },
        { latitude: 23.243, longitude: 91.12 },
      ],
      distanceKm: 25.1,
      roadDistanceKm: 24.9,
      connectorDistanceKm: 0.2,
      kind: "road-network",
      caveat: "© OpenStreetMap contributors; ODbL-1.0",
    });
  });
  const origin = { latitude: 23.461, longitude: 91.18 };
  const destination = { latitude: 23.243, longitude: 91.12 };
  const route = await provider.route(origin, destination);
  assert.equal(calls[0].input, "/api/maps/route");
  assert.deepEqual(JSON.parse(calls[0].init.body), { origin, destination });
  assert.equal(route.kind, "road-network");
});

test("OSM routing rejects coordinates outside the bounded extract", async () => {
  const provider = new OsmRoadRoutingProvider();
  await assert.rejects(
    provider.route(
      { latitude: 0, longitude: 0 },
      { latitude: 23.243, longitude: 91.12 },
    ),
    /outside the bounded Cumilla road network/,
  );
});
