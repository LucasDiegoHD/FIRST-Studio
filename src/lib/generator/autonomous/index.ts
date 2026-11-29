import {
  getRebuilt2026Landmarks,
  isPointInShape,
  mirrorShape,
  type FieldRect,
} from "../../arena/rebuilt-2026";
import {
  getMotorVendorMeta,
  type AutoNamedCommand,
  type AutonomousConfig,
  type AutoRoutine,
  type AutoStep,
  type CiprixProject,
  type PathPlannerPathDoc,
} from "../../schema/ciprix-project";
import type { GeneratedFile } from "../subsystems/roller";

export type ResolvedAutoNamedCommand = AutoNamedCommand & { zoned?: boolean };

/** Combines explicit `auto.namedCommands` with Event Markers bound directly to a `RobotRequest`. */
export function resolveEffectiveNamedCommands(auto: AutonomousConfig): ResolvedAutoNamedCommand[] {
  const zonedCmdNames = new Set<string>();
  for (const p of auto.paths ?? []) {
    for (const em of p.eventMarkers) {
      const cmd = em.commandName.trim();
      if (cmd && typeof em.endWaypointRelativePos === "number") {
        zonedCmdNames.add(cmd);
      }
    }
  }

  const out: ResolvedAutoNamedCommand[] = auto.namedCommands.map((c) => ({
    ...c,
    zoned: zonedCmdNames.has(c.name.trim()),
  }));
  const seen = new Set(auto.namedCommands.map((c) => c.name.trim()).filter(Boolean));
  for (const p of auto.paths ?? []) {
    for (const em of p.eventMarkers) {
      const cmd = em.commandName.trim();
      const req = em.request?.trim();
      if (cmd && req && !seen.has(cmd)) {
        seen.add(cmd);
        const isZoned = typeof em.endWaypointRelativePos === "number";
        out.push({
          id: `em-nc-${em.id}`,
          name: cmd,
          request: req,
          waitForGoal: isZoned ? false : Boolean(em.waitForGoal),
          timeoutSec: em.timeoutSec ?? 2.5,
          zoned: isZoned,
        });
      }
    }
  }
  return out;
}

function escapeJavaString(text: string): string {
  return text.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\r?\n/g, "\\n");
}

function formatDouble(v: number): string {
  return Number.isInteger(v) ? `${v}.0` : String(v);
}

function round3(v: number): number {
  return Math.round(v * 1000) / 1000;
}

function stepToPathPlannerJson(step: AutoStep) {
  if (step.kind === "path") {
    return {
      type: "path",
      data: { pathName: step.pathName },
    };
  }
  if (step.kind === "named") {
    return {
      type: "named",
      data: { name: step.commandName },
    };
  }
  return {
    type: "wait",
    data: { waitTime: step.seconds },
  };
}

function isSelectiveRoutineAim(routine: AutoRoutine, isHolonomic: boolean): boolean {
  if (!isHolonomic || routine.source !== "pathplanner" || !routine.aimTarget?.enabled) {
    return false;
  }
  const pathSteps = (routine.steps ?? []).filter((s) => s.kind === "path");
  const selected = routine.aimTarget.stepIds;
  if (!selected || selected.length === 0 || pathSteps.length === 0) return false;
  return !pathSteps.every((s) => selected.includes(s.id));
}

export function generatePathPlannerAutoJsonFile(
  routine: AutoRoutine,
  isHolonomic = true,
): GeneratedFile | null {
  if (routine.source !== "pathplanner" || !routine.steps || routine.steps.length === 0) {
    return null;
  }
  const cleanFile = routine.fileName.trim().replace(/\.(auto|traj)$/i, "");
  if (!cleanFile) return null;

  const selective = isSelectiveRoutineAim(routine, isHolonomic);
  const selectedIds = new Set(routine.aimTarget?.stepIds ?? []);
  const commands: ReturnType<typeof stepToPathPlannerJson>[] = [];
  let aimingActive = false;

  for (const step of routine.steps) {
    const wantAim = selective && step.kind === "path" && selectedIds.has(step.id);
    if (selective && wantAim && !aimingActive) {
      commands.push({ type: "named", data: { name: `__AimOn_${cleanFile}` } });
      aimingActive = true;
    } else if (selective && !wantAim && aimingActive) {
      commands.push({ type: "named", data: { name: `__AimOff_${cleanFile}` } });
      aimingActive = false;
    }
    commands.push(stepToPathPlannerJson(step));
  }
  if (selective && aimingActive) {
    commands.push({ type: "named", data: { name: `__AimOff_${cleanFile}` } });
  }

  const doc = {
    version: "2025.0",
    command: {
      type: "sequential",
      data: {
        commands,
      },
    },
    resetOdom: true,
    folder: null,
    choreoAuto: false,
  };

  return {
    path: `src/main/deploy/pathplanner/autos/${cleanFile}.auto`,
    content: JSON.stringify(doc, null, 2) + "\n",
  };
}

export function generatePathPlannerPathJsonFile(
  pathDoc: PathPlannerPathDoc,
  project: CiprixProject,
): GeneratedFile | null {
  const cleanName = pathDoc.name.trim().replace(/\.(path|auto|traj)$/i, "");
  if (!cleanName || pathDoc.waypoints.length < 2) return null;

  const dt = project.drivetrain;
  const maxAngVelDeg = dt
    ? round3((dt.maxAngularSpeedRadPerSec * 180) / Math.PI)
    : 540.0;
  const maxAngAccelDeg = dt
    ? round3((dt.maxAngularAccelRadPerSec2 * 180) / Math.PI)
    : 720.0;

  const doc = {
    version: "2025.0",
    waypoints: pathDoc.waypoints.map((wp) => ({
      anchor: { x: round3(wp.anchor.x), y: round3(wp.anchor.y) },
      prevControl: wp.prevControl
        ? { x: round3(wp.prevControl.x), y: round3(wp.prevControl.y) }
        : null,
      nextControl: wp.nextControl
        ? { x: round3(wp.nextControl.x), y: round3(wp.nextControl.y) }
        : null,
      isLocked: wp.isLocked ?? false,
      linkedName: wp.linkedName ?? null,
    })),
    rotationTargets: pathDoc.rotationTargets.map((rt) => ({
      waypointRelativePos: round3(rt.waypointRelativePos),
      rotation: round3(rt.rotationDegrees),
    })),
    constraintZones: (pathDoc.constraintZones ?? []).map((cz) => ({
      name: cz.name,
      minWaypointRelativePos: round3(Math.min(cz.minWaypointRelativePos, cz.maxWaypointRelativePos)),
      maxWaypointRelativePos: round3(Math.max(cz.minWaypointRelativePos, cz.maxWaypointRelativePos)),
      constraints: {
        maxVelocity: round3(cz.constraints.maxVelocity),
        maxAcceleration: round3(cz.constraints.maxAcceleration),
        maxAngularVelocity: round3(cz.constraints.maxAngularVelocity),
        maxAngularAcceleration: round3(cz.constraints.maxAngularAcceleration),
        nominalVoltage: 12.0,
        unlimited: false,
      },
    })),
    pointTowardsZones: (pathDoc.pointTowardsZones ?? []).map((z) => ({
      fieldPosition: {
        x: round3(z.fieldPosition.x),
        y: round3(z.fieldPosition.y),
      },
      rotationOffset: round3(z.rotationOffsetDegrees ?? 0),
      minWaypointRelativePos: round3(Math.min(z.minWaypointRelativePos, z.maxWaypointRelativePos)),
      maxWaypointRelativePos: round3(Math.max(z.minWaypointRelativePos, z.maxWaypointRelativePos)),
      name: z.name,
    })),
    eventMarkers: pathDoc.eventMarkers.map((em) => ({
      name: em.name,
      waypointRelativePos: round3(em.waypointRelativePos),
      endWaypointRelativePos:
        typeof em.endWaypointRelativePos === "number"
          ? round3(em.endWaypointRelativePos)
          : null,
      command: {
        type: "named",
        data: { name: em.commandName },
      },
    })),
    globalConstraints: {
      maxVelocity: round3(pathDoc.globalConstraints?.maxVelocity ?? dt?.maxSpeedMps ?? 3.5),
      maxAcceleration: round3(
        pathDoc.globalConstraints?.maxAcceleration ?? dt?.maxLinearAccelMps2 ?? 3.0,
      ),
      maxAngularVelocity: round3(
        pathDoc.globalConstraints?.maxAngularVelocity ?? maxAngVelDeg,
      ),
      maxAngularAcceleration: round3(
        pathDoc.globalConstraints?.maxAngularAcceleration ?? maxAngAccelDeg,
      ),
      nominalVoltage: 12.0,
      unlimited: false,
    },
    goalEndState: {
      velocity: round3(pathDoc.goalEndState?.velocity ?? 0.0),
      rotation: round3(pathDoc.goalEndState?.rotation ?? 0.0),
    },
    reversed: Boolean(pathDoc.reversed),
    folder: null,
    idealStartingState: {
      velocity: round3(pathDoc.idealStartingState?.velocity ?? 0.0),
      rotation: round3(pathDoc.idealStartingState?.rotation ?? 0.0),
    },
    useDefaultConstraints: pathDoc.useDefaultConstraints ?? true,
  };

  return {
    path: `src/main/deploy/pathplanner/paths/${cleanName}.path`,
    content: JSON.stringify(doc, null, 2) + "\n",
  };
}

export function generatePathPlannerSettingsJsonFile(
  project: CiprixProject,
): GeneratedFile | null {
  const dt = project.drivetrain;
  if (!dt?.enabled) return null;

  const halfL = round3(dt.wheelBaseMeters / 2);
  const halfW = round3(dt.trackWidthMeters / 2);
  const driveMotorType = getMotorVendorMeta(dt.motorVendor).pathPlannerMotorType;
  const holonomicMode = dt.type !== "differential";

  const settings = {
    robotWidth: round3(dt.trackWidthMeters + 0.16),
    robotLength: round3(dt.wheelBaseMeters + 0.16),
    holonomicMode,
    pathFolders: [],
    autoFolders: [],
    defaultMaxVel: round3(dt.maxSpeedMps),
    defaultMaxAccel: round3(dt.maxLinearAccelMps2),
    defaultMaxAngVel: round3((dt.maxAngularSpeedRadPerSec * 180) / Math.PI),
    defaultMaxAngAccel: round3((dt.maxAngularAccelRadPerSec2 * 180) / Math.PI),
    defaultNominalVoltage: 12.0,
    robotMass: 54.0,
    robotMOI: 6.5,
    robotTrackwidth: round3(dt.trackWidthMeters),
    driveWheelRadius: round3(dt.wheelDiameterMeters / 2),
    driveGearing: round3(dt.driveGearRatio),
    maxDriveSpeed: round3(dt.maxSpeedMps),
    driveMotorType,
    driveCurrentLimit: dt.currentLimitAmps,
    wheelCOF: 1.2,
    flModuleX: halfL,
    flModuleY: halfW,
    frModuleX: halfL,
    frModuleY: -halfW,
    blModuleX: -halfL,
    blModuleY: halfW,
    brModuleX: -halfL,
    brModuleY: -halfW,
    bumperOffsetX: 0.0,
    bumperOffsetY: 0.0,
    robotFeatures: [],
  };

  return {
    path: "src/main/deploy/pathplanner/settings.json",
    content: JSON.stringify(settings, null, 2) + "\n",
  };
}

/**
 * Generates `AutonomousSetup.java` with PathPlanner `NamedCommands` registration
 * and Ciprix `AutoEngine` + `PathPlannerAuto` / `ChoreoAuto` routine wiring.
 */
export function generateAutonomousSetupFile(
  project: CiprixProject,
): GeneratedFile | null {
  const auto = project.autonomous;
  if (!auto?.enabled || !project.drivetrain?.enabled) return null;

  const pkg = project.project.packageName;
  const pkgPath = pkg.replace(/\./g, "/");
  const chooserName = escapeJavaString(auto.chooserName.trim() || "Auto");
  const slots = Math.min(5, Math.max(1, Math.round(auto.chooserSlots || 1)));
  const isHolonomic = project.drivetrain.type !== "differential";

  const effectiveNamedCommands = resolveEffectiveNamedCommands(auto);
  const hasPathPlanner = auto.routines.some((r) => r.source === "pathplanner");
  const hasChoreo = auto.routines.some((r) => r.source === "choreo");
  const aimRoutines = isHolonomic
    ? auto.routines.filter((r) => r.source === "pathplanner" && r.aimTarget?.enabled)
    : [];
  const hasAimTarget = aimRoutines.length > 0;
  const hasSelectiveAim = aimRoutines.some((r) => isSelectiveRoutineAim(r, isHolonomic));
  const hasNamed = effectiveNamedCommands.length > 0;

  const importSet = new Set<string>([
    "import edu.wpi.first.wpilibj2.command.Command;",
    "import edu.wpi.first.wpilibj2.command.Commands;",
    "import org.ciprix.util.AutoEngine;",
    `import ${pkg}.subsystems.superstructure.SuperStructure;`,
  ]);

  if (hasNamed || hasSelectiveAim) {
    importSet.add("import com.pathplanner.lib.auto.NamedCommands;");
  }
  if (hasNamed) {
    importSet.add(`import ${pkg}.Constants.RobotRequest;`);
    importSet.add(`import ${pkg}.commands.SuperStructureCommands;`);
  }
  if (hasPathPlanner) {
    importSet.add("import com.pathplanner.lib.commands.PathPlannerAuto;");
  }
  if (hasChoreo) {
    importSet.add("import org.ciprix.util.ChoreoAuto;");
  }
  if (hasAimTarget) {
    importSet.add("import com.pathplanner.lib.controllers.PPHolonomicDriveController;");
    importSet.add("import edu.wpi.first.math.MathUtil;");
    importSet.add("import edu.wpi.first.math.controller.PIDController;");
    importSet.add("import edu.wpi.first.math.geometry.Pose2d;");
    importSet.add("import edu.wpi.first.math.geometry.Rotation2d;");
    importSet.add("import edu.wpi.first.math.geometry.Translation2d;");
    importSet.add("import java.util.function.Supplier;");
    importSet.add("import org.ciprix.util.AllianceFlipUtil;");
  }

  const namedCommandLines = effectiveNamedCommands.map((cmd) => {
    const escaped = escapeJavaString(cmd.name.trim());
    if (cmd.zoned) {
      return `    NamedCommands.registerCommand(\n        "${escaped}",\n        SuperStructureCommands.autoZoneRequest(superStructure, RobotRequest.${cmd.request}));`;
    }
    return `    NamedCommands.registerCommand(\n        "${escaped}",\n        SuperStructureCommands.autoRequest(superStructure, RobotRequest.${cmd.request}, ${cmd.waitForGoal}, ${formatDouble(cmd.timeoutSec)}));`;
  });

  const aimCommandLines: string[] = [];
  for (const r of aimRoutines) {
    if (!isSelectiveRoutineAim(r, isHolonomic) || !r.aimTarget) continue;
    const cleanFile = escapeJavaString(r.fileName.trim().replace(/\.(auto|traj)$/i, ""));
    const xExpr = formatDouble(r.aimTarget.x);
    const yExpr = formatDouble(r.aimTarget.y);
    const offRadExpr = formatDouble(
      ((r.aimTarget.rotationOffsetDegrees ?? 0) * Math.PI) / 180,
    );
    aimCommandLines.push(
      `    NamedCommands.registerCommand(\n        "__AimOn_${cleanFile}",\n        Commands.runOnce(() -> startAimOverride(${xExpr}, ${yExpr}, ${offRadExpr})));`,
    );
    aimCommandLines.push(
      `    NamedCommands.registerCommand(\n        "__AimOff_${cleanFile}",\n        Commands.runOnce(PPHolonomicDriveController::clearRotationFeedbackOverride));`,
    );
  }

  const defaultRoutine = auto.defaultAutoId
    ? auto.routines.find((r) => r.id === auto.defaultAutoId)
    : undefined;

  const routineSupplier = (r: AutoRoutine) => {
    const cleanFile = escapeJavaString(r.fileName.trim().replace(/\.(auto|traj)$/i, ""));
    if (r.source === "choreo") {
      return `() -> new ChoreoAuto("${cleanFile}")`;
    }
    if (isHolonomic && r.aimTarget?.enabled) {
      const selective = isSelectiveRoutineAim(r, isHolonomic);
      if (selective) {
        return `() -> new PathPlannerAuto("${cleanFile}").finallyDo(PPHolonomicDriveController::clearRotationFeedbackOverride)`;
      }
      const xExpr = formatDouble(r.aimTarget.x);
      const yExpr = formatDouble(r.aimTarget.y);
      const offRadExpr = formatDouble(
        ((r.aimTarget.rotationOffsetDegrees ?? 0) * Math.PI) / 180,
      );
      return `() -> Commands.runOnce(() -> startAimOverride(${xExpr}, ${yExpr}, ${offRadExpr}))\n        .andThen(new PathPlannerAuto("${cleanFile}"))\n        .finallyDo(PPHolonomicDriveController::clearRotationFeedbackOverride)`;
    }
    return `() -> new PathPlannerAuto("${cleanFile}")`;
  };

  const partLines: string[] = [];
  if (defaultRoutine) {
    partLines.push(
      `    autoEngine.addDefaultPart("${escapeJavaString(defaultRoutine.name)}", ${routineSupplier(defaultRoutine)});`,
    );
    partLines.push(`    autoEngine.addPart("None", Commands::none);`);
  } else {
    partLines.push(`    autoEngine.addDefaultPart("None", Commands::none);`);
  }

  for (const r of auto.routines) {
    if (defaultRoutine && r.id === defaultRoutine.id) continue;
    partLines.push(
      `    autoEngine.addPart("${escapeJavaString(r.name)}", ${routineSupplier(r)});`,
    );
  }

  const rp = auto.rotationPid ?? { kP: 5.0, kI: 0.0, kD: 0.0 };
  const aimInitLines = hasAimTarget
    ? [
        `    this.poseSupplier = poseSupplier;`,
        `    this.aimPidController = new PIDController(${formatDouble(rp.kP)}, ${formatDouble(rp.kI)}, ${formatDouble(rp.kD)});`,
        `    this.aimPidController.enableContinuousInput(-Math.PI, Math.PI);`,
      ]
    : [];

  const bodyLines = [
    ...aimInitLines,
    ...(namedCommandLines.length > 0 ? [...namedCommandLines, ""] : []),
    ...(aimCommandLines.length > 0 ? [...aimCommandLines, ""] : []),
    `    this.autoEngine = new AutoEngine("${chooserName}", ${slots});`,
    ...partLines,
  ].join("\n");

  const aimFields = hasAimTarget
    ? `  private final Supplier<Pose2d> poseSupplier;\n  private final PIDController aimPidController;\n  private Translation2d aimTarget = new Translation2d();\n  private double aimOffsetRad = 0.0;\n`
    : "";

  const ctorDecl = hasAimTarget
    ? `  public AutonomousSetup(SuperStructure superStructure) {\n    this(superStructure, Pose2d::new);\n  }\n\n  public AutonomousSetup(SuperStructure superStructure, Supplier<Pose2d> poseSupplier) {\n${bodyLines}\n  }`
    : `  public AutonomousSetup(SuperStructure superStructure) {\n${bodyLines}\n  }`;

  const aimHelpers = hasAimTarget
    ? `\n\n  private void startAimOverride(double blueX, double blueY, double offsetRad) {\n    aimTarget = AllianceFlipUtil.apply(new Pose2d(blueX, blueY, new Rotation2d())).getTranslation();\n    aimOffsetRad = offsetRad;\n    aimPidController.reset();\n    PPHolonomicDriveController.overrideRotationFeedback(\n        () -> computeAimFeedback(poseSupplier.get()));\n  }\n\n  private double computeAimFeedback(Pose2d currentPose) {\n    Translation2d delta = aimTarget.minus(currentPose.getTranslation());\n    if (delta.getNorm() < 1e-3) {\n      return 0.0;\n    }\n    double targetRad = MathUtil.angleModulus(delta.getAngle().getRadians() + aimOffsetRad);\n    return aimPidController.calculate(currentPose.getRotation().getRadians(), targetRad);\n  }`
    : "";

  const content = `package ${pkg}.auto;

${Array.from(importSet).sort().join("\n")}

/** PathPlanner / Choreo autonomous configuration using Ciprix {@link AutoEngine}. */
public class AutonomousSetup {
  private final AutoEngine autoEngine;
${aimFields}
${ctorDecl}${aimHelpers}

  public Command getAutonomousCommand() {
    return autoEngine.build();
  }

  public AutoEngine getAutoEngine() {
    return autoEngine;
  }
}
`;

  return {
    path: `src/main/java/${pkgPath}/auto/AutonomousSetup.java`,
    content,
  };
}

export interface NavgridMatrix {
  nodeSizeMeters: number;
  cols: number;
  rows: number;
  grid: boolean[][];
  baseGrid: boolean[][];
}

/** Computes the 0.2m LocalADStar navgrid matrix (base obstacles + passage exclusions + manual edits). */
export function computeNavgridMatrix(project: CiprixProject): NavgridMatrix {
  const fieldL = project.project.fieldLengthMeters;
  const fieldW = project.project.fieldWidthMeters;
  const nodeSizeMeters = 0.2;
  const cols = Math.max(4, Math.ceil(fieldL / nodeSizeMeters));
  const rows = Math.max(4, Math.ceil(fieldW / nodeSizeMeters));

  const landmarks = getRebuilt2026Landmarks(fieldL, fieldW);
  const pad = 0.22;
  const staticRects: FieldRect[] = [
    landmarks.blueHub,
    landmarks.redHub,
    landmarks.blueTower,
    landmarks.redTower,
  ];

  const navCfg = project.autonomous?.navgrid;
  const passageRects: FieldRect[] = [
    ...(navCfg?.blockTrenches ? [...landmarks.blueTrenches, ...landmarks.redTrenches] : []),
    ...(navCfg?.blockBumps ? [...landmarks.blueBumps, ...landmarks.redBumps] : []),
  ];

  const forbiddenZones = (project.zones ?? []).filter((z) => z.type === "forbidden");
  const blockedSet = new Set(navCfg?.blockedCells ?? []);
  const clearedSet = new Set(navCfg?.clearedCells ?? []);

  const grid: boolean[][] = [];
  const baseGrid: boolean[][] = [];
  for (let row = 0; row < rows; row += 1) {
    const line: boolean[] = [];
    const baseLine: boolean[] = [];
    const y = (row + 0.5) * nodeSizeMeters;
    for (let col = 0; col < cols; col += 1) {
      const x = (col + 0.5) * nodeSizeMeters;
      let baseBlocked = staticRects.some(
        (r) =>
          x >= Math.min(r.x1, r.x2) - pad &&
          x <= Math.max(r.x1, r.x2) + pad &&
          y >= Math.min(r.y1, r.y2) - pad &&
          y <= Math.max(r.y1, r.y2) + pad,
      );
      if (!baseBlocked && passageRects.length > 0) {
        baseBlocked = passageRects.some(
          (r) =>
            x >= Math.min(r.x1, r.x2) &&
            x <= Math.max(r.x1, r.x2) &&
            y >= Math.min(r.y1, r.y2) &&
            y <= Math.max(r.y1, r.y2),
        );
      }
      if (!baseBlocked && forbiddenZones.length > 0) {
        for (const z of forbiddenZones) {
          if (
            isPointInShape(z.shape, { x, y }) ||
            (z.mirror !== "none" &&
              isPointInShape(mirrorShape(z.shape, z.mirror, fieldL, fieldW), { x, y }))
          ) {
            baseBlocked = true;
            break;
          }
        }
      }
      baseLine.push(baseBlocked);
      const key = `${col},${row}`;
      const blocked = blockedSet.has(key) ? true : clearedSet.has(key) ? false : baseBlocked;
      line.push(blocked);
    }
    baseGrid.push(baseLine);
    grid.push(line);
  }

  return { nodeSizeMeters, cols, rows, grid, baseGrid };
}

/** Generates `deploy/pathplanner/navgrid.json` for LocalADStar obstacle avoidance. */
export function generatePathPlannerNavgridJsonFile(
  project: CiprixProject,
): GeneratedFile {
  const fieldL = project.project.fieldLengthMeters;
  const fieldW = project.project.fieldWidthMeters;
  const { nodeSizeMeters, grid } = computeNavgridMatrix(project);

  return {
    path: "src/main/deploy/pathplanner/navgrid.json",
    content:
      JSON.stringify(
        {
          field_size: { x: round3(fieldL), y: round3(fieldW) },
          nodeSizeMeters,
          grid,
        },
        null,
        2,
      ) + "\n",
  };
}

/**
 * Generates `AutonomousSetup.java`, `deploy/pathplanner/settings.json` (when enabled),
 * `deploy/pathplanner/navgrid.json` (for LocalADStarAK), `.auto` and `.path` files.
 */
export function generateAutonomousFiles(project: CiprixProject): GeneratedFile[] {
  const auto = project.autonomous;
  const dtEnabled = Boolean(project.drivetrain?.enabled);
  const hasCustomNavgrid = Boolean(
    auto?.navgrid?.blockTrenches ||
      auto?.navgrid?.blockBumps ||
      (auto?.navgrid?.blockedCells?.length ?? 0) > 0 ||
      (auto?.navgrid?.clearedCells?.length ?? 0) > 0,
  );
  if (!dtEnabled && !hasCustomNavgrid) return [];

  const hasTeleopAdStar = (project.drivetrain?.teleopPathfinding?.length ?? 0) > 0;
  const autoActive = Boolean(auto?.enabled);
  if (!autoActive && !hasTeleopAdStar && !hasCustomNavgrid) return [];

  const files: GeneratedFile[] = [];
  if (autoActive && dtEnabled) {
    const setupJava = generateAutonomousSetupFile(project);
    if (setupJava) files.push(setupJava);
  }

  if (dtEnabled && ((autoActive && auto?.generateSettingsJson !== false) || (!autoActive && hasTeleopAdStar))) {
    const settingsFile = generatePathPlannerSettingsJsonFile(project);
    if (settingsFile) files.push(settingsFile);
  }

  if ((autoActive && auto?.useLocalADStarAK !== false) || hasTeleopAdStar || hasCustomNavgrid) {
    files.push(generatePathPlannerNavgridJsonFile(project));
  }

  if (dtEnabled && autoActive && auto) {
    const isHolonomic = project.drivetrain?.type !== "differential";
    for (const r of auto.routines) {
      const autoJson = generatePathPlannerAutoJsonFile(r, isHolonomic);
      if (autoJson) files.push(autoJson);
    }

    for (const p of auto.paths ?? []) {
      const pathJson = generatePathPlannerPathJsonFile(p, project);
      if (pathJson) files.push(pathJson);
    }
  }

  return files;
}
