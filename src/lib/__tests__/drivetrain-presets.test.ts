import { describe, expect, it } from "vitest";
import { createDefaultDrivetrain, DRIVETRAIN_PRESETS } from "../presets/drivetrain";

describe("SDS MK4i gearing presets", () => {
  it.each([
    ["mk4i_l1", 8.14],
    ["mk4i_l2", 6.75],
    ["mk4i_l3", 6.12],
  ])("%s sets drive ratio %s and keeps MK4i steer ratio", (id, ratio) => {
    const preset = DRIVETRAIN_PRESETS.find((p) => p.id === id);
    expect(preset).toBeDefined();
    const dt = preset!.apply(createDefaultDrivetrain("differential"));
    expect(dt.type).toBe("ctre_swerve");
    expect(dt.driveGearRatio).toBe(ratio);
    expect(dt.steerGearRatio).toBeCloseTo(150 / 7, 3);
  });
});
