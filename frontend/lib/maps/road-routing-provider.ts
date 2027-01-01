import routeNetwork from "./data/cumilla-route-network.json" with { type: "json" };
import { distanceKm, isGeoCoordinate } from "./geometry.ts";
import type { GeoCoordinate, RouteGeometry, RoutingProvider } from "./model.ts";

type RoadNode = {
  latitude: number;
  longitude: number;
};

type RoadEdge = {
  from: string;
  to: string;
  distanceKm: number;
  wayId: string;
  highway: string;
  direction: "both" | "forward" | "reverse";
};

type RoadNetwork = {
  metadata: {
    source: string;
    sourceFile: string;
    sourceUpdatedAt: string;
    sourceBytes: number;
    license: "ODbL-1.0";
    attribution: string;
    bounds: {
      minLatitude: number;
      maxLatitude: number;
      minLongitude: number;
      maxLongitude: number;
    };
    highwayClasses: string[];
    nodeCount: number;
    edgeCount: number;
  };
  nodes: Record<string, RoadNode>;
  edges: RoadEdge[];
};

type Adjacency = {
  id: string;
  distanceKm: number;
};

type QueueEntry = {
  id: string;
  distanceKm: number;
};

const network = routeNetwork as RoadNetwork;
const adjacency = new Map<string, Adjacency[]>();
const addEdge = (from: string, to: string, distance: number) => {
  adjacency.set(from, [
    ...(adjacency.get(from) ?? []),
    { id: to, distanceKm: distance },
  ]);
};

for (const edge of network.edges) {
  if (edge.direction !== "reverse") {
    addEdge(edge.from, edge.to, edge.distanceKm);
  }
  if (edge.direction !== "forward") {
    addEdge(edge.to, edge.from, edge.distanceKm);
  }
}

const nearestRoadNode = (coordinate: GeoCoordinate) => {
  let nearest:
    | { id: string; coordinate: RoadNode; distanceKm: number }
    | undefined;
  for (const [id, node] of Object.entries(network.nodes)) {
    const distance = distanceKm(coordinate, node);
    if (!nearest || distance < nearest.distanceKm) {
      nearest = { id, coordinate: node, distanceKm: distance };
    }
  }
  return nearest;
};

const shortestPath = (originId: string, destinationId: string) => {
  const distances = new Map<string, number>([[originId, 0]]);
  const previous = new Map<string, string>();
  const queue: QueueEntry[] = [{ id: originId, distanceKm: 0 }];
  while (queue.length) {
    queue.sort((left, right) => left.distanceKm - right.distanceKm);
    const current = queue.shift()!;
    if (current.distanceKm !== distances.get(current.id)) continue;
    if (current.id === destinationId) break;
    for (const neighbor of adjacency.get(current.id) ?? []) {
      const distance = current.distanceKm + neighbor.distanceKm;
      if (
        distance >= (distances.get(neighbor.id) ?? Number.POSITIVE_INFINITY)
      ) {
        continue;
      }
      distances.set(neighbor.id, distance);
      previous.set(neighbor.id, current.id);
      queue.push({ id: neighbor.id, distanceKm: distance });
    }
  }
  const roadDistanceKm = distances.get(destinationId);
  if (roadDistanceKm === undefined) return;
  const path = [destinationId];
  while (path[0] !== originId) {
    const predecessor = previous.get(path[0]!);
    if (!predecessor) return;
    path.unshift(predecessor);
  }
  return { path, roadDistanceKm };
};

export class OsmRoadRoutingProvider implements RoutingProvider {
  async route(
    origin: GeoCoordinate,
    destination: GeoCoordinate,
    signal?: AbortSignal,
  ): Promise<RouteGeometry> {
    if (signal?.aborted) throw signal.reason;
    if (!isGeoCoordinate(origin) || !isGeoCoordinate(destination)) {
      throw new Error("The road route coordinates are invalid.");
    }
    const originNode = nearestRoadNode(origin);
    const destinationNode = nearestRoadNode(destination);
    if (!originNode || !destinationNode) {
      throw new Error("The Cumilla road network is unavailable.");
    }
    if (originNode.distanceKm > 25 || destinationNode.distanceKm > 25) {
      throw new Error("The route is outside the bounded Cumilla road network.");
    }
    const path = shortestPath(originNode.id, destinationNode.id);
    if (!path)
      throw new Error("No road-network path connects these locations.");
    const roadPoints = path.path.map((id) => network.nodes[id]!);
    return {
      id: `${originNode.id}:${destinationNode.id}`,
      points: [origin, ...roadPoints, destination],
      distanceKm:
        path.roadDistanceKm +
        originNode.distanceKm +
        destinationNode.distanceKm,
      roadDistanceKm: path.roadDistanceKm,
      connectorDistanceKm: originNode.distanceKm + destinationNode.distanceKm,
      kind: "road-network",
      originNodeId: originNode.id,
      destinationNodeId: destinationNode.id,
      caveat:
        `${network.metadata.attribution}; ${network.metadata.license}. ` +
        "Road-network geometry is bounded to the shipped Cumilla OSM extract. " +
        "Endpoint connectors and distance are geographic, not travel time, turn-by-turn directions, or an ETA.",
    };
  }
}

export const OSM_ROUTE_METADATA = network.metadata;
export const osmRoadRoutingProvider = new OsmRoadRoutingProvider();
