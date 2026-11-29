import { describe, expect, it } from "vitest";
import {
  buildRobotSimConfig,
  createDefaultPathDoc,
  generatePathTrajectory,
  reversePathDoc,
  simulateAutoRoutine,
  syncLinkedWaypoints,
} from "../autonomous/pathplanner-engine";
import {
  parseChoreoTrajSamples,
  parseFullPathPlannerPathJson,
} from "../autonomous/pathplanner-parser";
import { generatePathPlannerPathJsonFile } from "../generator/autonomous";
import { createSkeletonPreset } from "../presets/skeleton";
import type { PathPlannerPathDoc } from "../schema/ciprix-project";

const FIELD_L = 16.54;
const FIELD_W = 8.07;

function makePath(id: string): PathPlannerPathDoc {
  return { id, ...createDefaultPathDoc(id, FIELD_L, FIELD_W) };
}

describe("PathPlanner Visualizer polish: constraintZones, linkedName, Choreo preview", () => {
  it("caps velocity inside constraint zones and round-trips them through .path 2025.0", () => {
    const project = createSkeletonPreset();
    const base = makePath("Slow");
    const withZone: PathPlannerPathDoc = {
      ...base,
      constraintZones: [
        {
          id: "cz-1",
          name: "Coleta",
          minWaypointRelativePos: 0.3,
          maxWaypointRelativePos: 0.7,
          constraints: {
            maxVelocity: 0.8,
            maxAcceleration: 1.0,
            maxAngularVelocity: 360,
            maxAngularAcceleration: 540,
          },
        },
      ],
    };
    const cfg = buildRobotSimConfig(project, withZone);
    const free = generatePathTrajectory(base, cfg);
    const slow = generatePathTrajectory(withZone, cfg);

    const inZone = slow.states.filter((s) => s.waypointRelativePos >= 0.3 && s.waypointRelativePos <= 0.7);
    expect(inZone.length).toBeGreaterThan(3);
    for (const st of inZone) expect(st.velMps).toBeLessThanOrEqual(0.8 + 1e-9);
    expect(slow.totalTimeSec).toBeGreaterThan(free.totalTimeSec);

    const file = generatePathPlannerPathJsonFile(withZone, project);
    const json = JSON.parse(file!.content);
    expect(json.constraintZones).toHaveLength(1);
    expect(json.constraintZones[0]).toMatchObject({
      name: "Coleta",
      minWaypointRelativePos: 0.3,
      maxWaypointRelativePos: 0.7,
      constraints: { maxVelocity: 0.8, maxAcceleration: 1, unlimited: false },
    });

    const reparsed = parseFullPathPlannerPathJson(file!.content, "Slow");
    expect(reparsed?.constraintZones?.[0]).toMatchObject({
      name: "Coleta",
      minWaypointRelativePos: 0.3,
      maxWaypointRelativePos: 0.7,
      constraints: { maxVelocity: 0.8 },
    });

    const maxPos = withZone.waypoints.length - 1;
    const rev = reversePathDoc(withZone);
    expect(rev.constraintZones?.[0].minWaypointRelativePos).toBeCloseTo(maxPos - 0.7, 5);
    expect(rev.constraintZones?.[0].maxWaypointRelativePos).toBeCloseTo(maxPos - 0.3, 5);
  });

  it("moves linked waypoints in every other path, keeping handles rigid", () => {
    const a = makePath("A");
    const b = makePath("B");
    const lastA = a.waypoints.length - 1;
    a.waypoints[lastA] = { ...a.waypoints[lastA], linkedName: "Shot", anchor: { x: 5, y: 4 } };
    const bStart = b.waypoints[0];
    b.waypoints[0] = { ...bStart, linkedName: "Shot" };
    const unrelated = makePath("C");

    const synced = syncLinkedWaypoints([a, b, unrelated], a, FIELD_L, FIELD_W);
    const nb = synced[1].waypoints[0];
    expect(nb.anchor).toEqual({ x: 5, y: 4 });
    if (bStart.nextControl) {
      const dx = 5 - bStart.anchor.x;
      const dy = 4 - bStart.anchor.y;
      expect(nb.nextControl!.x).toBeCloseTo(bStart.nextControl.x + dx, 2);
      expect(nb.nextControl!.y).toBeCloseTo(bStart.nextControl.y + dy, 2);
    }
    expect(synced[0]).toBe(a);
    expect(synced[2]).toBe(unrelated);
  });

  it("reads Choreo 2025 and legacy .traj samples and downsamples long trajectories", () => {
    const modern = JSON.stringify({
      name: "Sprint",
      version: 1,
      trajectory: {
        samples: [
          { t: 0, x: 1, y: 2, heading: 0, vx: 0 },
          { t: 0.5, x: 2, y: 2.5, heading: 0.3, vx: 2 },
        ],
      },
    });
    expect(parseChoreoTrajSamples(modern)).toEqual([
      { t: 0, x: 1, y: 2, heading: 0 },
      { t: 0.5, x: 2, y: 2.5, heading: 0.3 },
    ]);

    const legacy = JSON.stringify({
      samples: Array.from({ length: 1000 }, (_, i) => ({ timestamp: i * 0.01, x: i * 0.01, y: 1, heading: 0 })),
    });
    const ds = parseChoreoTrajSamples(legacy, 100);
    expect(ds).toHaveLength(100);
    expect(ds[0].t).toBe(0);
    expect(ds[99].t).toBeCloseTo(9.99, 5);

    expect(parseChoreoTrajSamples("not json")).toEqual([]);
  });

  it("plays a Choreo routine from its preview samples in the auto simulation", () => {
    const project = createSkeletonPreset();
    const previewSamples = Array.from({ length: 50 }, (_, i) => ({ t: i * 0.05, x: 2 + i * 0.1, y: 3, heading: 0 }));
    const sim = simulateAutoRoutine(
      { id: "c1", name: "Sprint", fileName: "Sprint", source: "choreo", previewSamples },
      [],
      project,
      FIELD_L,
      FIELD_W,
    );
    expect(sim.totalTimeSec).toBeCloseTo(2.45, 5);
    expect(sim.segments).toHaveLength(1);
    const mid = sim.sampleAt(1.0).state;
    expect(mid.x).toBeCloseTo(4, 1);
    expect(mid.velMps).toBeCloseTo(2, 1);
    expect(simulateAutoRoutine({ id: "c2", name: "X", fileName: "X", source: "choreo" }, [], project, FIELD_L, FIELD_W).totalTimeSec).toBe(0);
  });
});
