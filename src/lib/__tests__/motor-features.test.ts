import { describe, expect, it } from "vitest";
import { generateProjectFiles } from "../generator";
import {
  addSubsystemWithDefaults,
  createBlankPreset,
  createSkeletonPreset,
  removeSubsystemFromProject,
} from "../presets/skeleton";
import { CiprixProjectSchema, isMotorSubsystem } from "../schema/ciprix-project";
import { validateProject } from "../validator";

const ROLLER = "src/main/java/frc/robot/subsystems/roller";

function rollerProject() {
  const project = createSkeletonPreset();
  const roller = project.subsystems[0];
  if (!isMotorSubsystem(roller)) throw new Error("expected motor");
  return { project, roller };
}

describe("Motor features (followers, MotorConfig health, subsystem removal)", () => {
  it("migrates the old single follower into followers[]", () => {
    const { project } = rollerProject();
    const raw = structuredClone(project) as unknown as {
      subsystems: { motor: Record<string, unknown> }[];
    };
    raw.subsystems[0].motor.follower = { enabled: true, canId: 15, inverted: true };
    const parsed = CiprixProjectSchema.parse(raw);
    expect(parsed.subsystems[0].motor?.followers).toEqual([{ canId: 15, inverted: true }]);
    expect(parsed.subsystems[0].motor).not.toHaveProperty("follower");

    raw.subsystems[0].motor.follower = { enabled: false, canId: 15, inverted: true };
    expect(CiprixProjectSchema.parse(raw).subsystems[0].motor?.followers).toBeUndefined();
  });

  it("generates numbered followers and a sim with all motors", () => {
    const { project, roller } = rollerProject();
    roller.motor.followers = [
      { canId: 15, inverted: true },
      { canId: 16, inverted: false },
      { canId: 17, inverted: false },
    ];
    expect(validateProject(project)).toEqual([]);
    const files = new Map(generateProjectFiles(project).map((f) => [f.path, f.content]));
    const constants = files.get(`${ROLLER}/RollerConstants.java`)!;
    expect(constants).toContain("FOLLOWER_1_ID = 15;");
    expect(constants).toContain("FOLLOWER_3_ID = 17;");
    expect(constants).toContain("FOLLOWER_2_CONFIG =");
    expect(files.get(`${ROLLER}/RollerIO.java`)).toContain("follower3Inputs");
    const hw = files.get(`${ROLLER}/RollerIOHardware.java`)!;
    expect(hw).toContain("follower2.updateInputs(inputs.follower2Inputs);");
    expect(hw).toContain('"Roller/Follower3", RollerConstants.FOLLOWER_3_ID');
    const sim = files.get(`${ROLLER}/RollerIOSim.java`)!;
    expect(sim).toContain("DCMotor.getKrakenX60(4)");
    expect(sim).toContain(".withFollowers(3)");

    roller.motor.followers[2].canId = 16;
    expect(validateProject(project).some((i) => i.id === "can-dup-follower-roller-2")).toBe(true);
  });

  it("emits Ciprix MotorConfig health and basic settings only when set", () => {
    const { project, roller } = rollerProject();
    const plain = generateProjectFiles(project).find((f) => f.path.endsWith("RollerConstants.java"))!;
    for (const call of ["supplyCurrentLimit", "temperatureWarning", "nominalVoltage", "outputRange", "powerPriority", "withFreeSpinDetection"]) {
      expect(plain.content).not.toContain(call);
    }

    roller.motor.supplyCurrentLimitAmps = 45;
    roller.protection = {
      stallDetectionEnabled: true,
      stallCurrentAmps: 30,
      stallTimeSec: 0.3,
      freeSpinDetectionEnabled: true,
      freeSpinMaxCurrentAmps: 4,
      freeSpinMinVelocityRpm: 1200,
      freeSpinTimeSec: 0.6,
      currentWarningAmps: 35,
      currentAverageSamples: 50,
      temperatureWarningC: 70,
      nominalVoltage: 10,
      outputMin: -0.5,
      outputMax: 0.8,
      powerPriority: "LOW",
    };
    roller.fsm.states[0].transitions = [
      { id: "t-prob", targetState: roller.fsm.states[0].name, trigger: "motorProblem" },
    ];
    expect(validateProject(project)).toEqual([]);
    const files = new Map(generateProjectFiles(project).map((f) => [f.path, f.content]));
    const c = files.get(`${ROLLER}/RollerConstants.java`)!;
    expect(c).toContain(".supplyCurrentLimit(Amps.of(45))");
    expect(c).toContain(".withStallDetection(Amps.of(30.0), 0.3)");
    expect(c).toContain(".withFreeSpinDetection(Amps.of(4.0), RPM.of(1200.0), 0.6)");
    expect(c).toContain(".withCurrentWarning(Amps.of(35.0), 50)");
    expect(c).toContain(".temperatureWarning(Celsius.of(70.0))");
    expect(c).toContain(".nominalVoltage(Volts.of(10.0))");
    expect(c).toContain(".outputRange(-0.5, 0.8)");
    expect(c).toContain(".powerPriority(PowerPriority.LOW)");
    expect(c).toContain("import org.ciprix.power.PowerPriority;");
    expect(c).toContain("import static edu.wpi.first.units.Units.Celsius;");
    expect(c).toContain("import static edu.wpi.first.units.Units.Volts;");
    expect(files.get(`${ROLLER}/Roller.java`)).toContain("() -> inputs.motorInputs.hasProblem");
  });

  it("removing a subsystem also removes its own SuperStructure state, request and pilot button", () => {
    let project = createBlankPreset();
    const before = structuredClone(project);
    const added = addSubsystemWithDefaults(project, "roller");
    project = added.project;
    expect(project.controls.pilotPriority.length).toBeGreaterThan(before.controls.pilotPriority.length);

    const after = removeSubsystemFromProject(project, added.createdId);
    expect(after.subsystems).toEqual(before.subsystems);
    expect(after.superstructure.states).toEqual(before.superstructure.states);
    expect(after.superstructure.requests).toEqual(before.superstructure.requests);
    expect(after.superstructure.bindings).toEqual(before.superstructure.bindings);
    expect(after.controls.pilotPriority).toEqual(before.controls.pilotPriority);
    expect(after.controls.copilotOverrides).toEqual(before.controls.copilotOverrides);
    expect(() => CiprixProjectSchema.parse(after)).not.toThrow();
  });
});
