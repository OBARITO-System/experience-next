# Cumilla bounded road network

`cumilla-route-network.json` is a derived extract of the official Geofabrik
Bangladesh OpenStreetMap PBF:

- Source: <https://download.geofabrik.de/asia/bangladesh/>
- Source file: `bangladesh-latest.osm.pbf`
- Source snapshot: `2026-12-31T23:51:49Z`
- Source bytes: `356490571`
- Extract bounds: `23.10°-23.60°N`, `91.00°-91.30°E`
- Included OSM highway classes: trunk, trunk link, primary, primary link,
  secondary, secondary link, tertiary, tertiary link
- Extract: 23,277 road nodes and 23,513 directed/undirected edge records

The source data and this derived network are licensed under the
[Open Data Commons Open Database License 1.0](https://opendatacommons.org/licenses/odbl/1-0/).
Attribution: © OpenStreetMap contributors.

This is a bounded road-network planning dataset, not a vehicle-routing service.
The runtime server snaps endpoints to the closest included node, rejects points
more than 25 km from the extract, computes shortest paths over preserved
one-way direction, and reports endpoint connector distance separately from OSM
road-segment distance. It does not provide travel time, ETA, traffic, road
closure status, access authorization, or turn-by-turn guidance.

The 340 MB source PBF is not shipped. The generated 6.7 MB regional extract is
the only route data consumed at runtime.
