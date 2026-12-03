import {
  getMotorVendorMeta,
  isMotorSubsystem,
  MOTOR_VENDOR_META,
  type FsmState,
  type MotorVendor,
  type SubsystemAction,
  type SubsystemConfig,
} from "../../schema/ciprix-project";
import {
  formatDouble,
  toCamelCase,
  toPackageSegment,
  toPascalCase,
  toUpperSnake,
} from "../java-utils";
import {
  getSensorFieldName,
  renderSensorGetters,
  renderSensorInputsFields,
  renderSensorRealDeclarations,
  renderSensorRealImports,
  renderSensorRealUpdates,
  renderSensorSimDeclarations,
  renderSensorSimUpdates,
} from "../sensors";

export interface GeneratedFile {
  path: string;
  content: string;
}

function escapeJavaString(text: string): string {
  return text.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\r?\n/g, "\\n");
}

function renderActionCall(
  constantsClass: string,
  action: SubsystemAction,
  isClosedLoop: boolean,
): string {
  if (action.type === "stop") {
    return "io.controlMotor().stop()";
  }
  const constName = toUpperSnake(action.constantName);
  if (action.type === "percentOutput") {
    return `io.controlMotor().runPercentOutput(${constantsClass}.${constName})`;
  }
  if (!isClosedLoop) {
    return "io.controlMotor().stop() /* closed-loop requires CAN encoder controller */";
  }
  switch (action.type) {
    case "velocityRpm":
      return `io.controlMotor().runVelocity(${constantsClass}.${constName})`;
    case "positionDeg":
    case "positionRot":
      return `io.controlMotor().runPosition(${constantsClass}.${constName})`;
    case "smartPositionDeg":
    case "smartPositionRot":
      return `io.controlMotor().runSmartPosition(${constantsClass}.${constName})`;
  }
}

interface CollectedConstant {
  name: string;
  actionType: Exclude<SubsystemAction["type"], "stop">;
  value: number;
}

function collectActionConstants(subsystem: SubsystemConfig): CollectedConstant[] {
  const seen = new Map<string, CollectedConstant>();
  for (const state of subsystem.fsm?.states ?? []) {
    for (const stAction of state.actions) {
      if (stAction.kind === "motor" && stAction.action.type !== "stop") {
        const name = toUpperSnake(stAction.action.constantName);
        seen.set(name, {
          name,
          actionType: stAction.action.type,
          value: stAction.action.value,
        });
      }
    }
  }
  return Array.from(seen.values());
}

function renderConstantDeclaration(c: CollectedConstant): string {
  switch (c.actionType) {
    case "percentOutput":
      return `  public static final double ${c.name} = ${formatDouble(c.value)};`;
    case "velocityRpm":
      return `  public static final AngularVelocity ${c.name} = RPM.of(${formatDouble(c.value)});`;
    case "positionDeg":
    case "smartPositionDeg":
      return `  public static final Angle ${c.name} = Degrees.of(${formatDouble(c.value)});`;
    case "positionRot":
    case "smartPositionRot":
      return `  public static final Angle ${c.name} = Rotations.of(${formatDouble(c.value)});`;
  }
}

export function getHardwareIoClassName(subsystemName: string): string {
  return `${toPascalCase(subsystemName)}IOHardware`;
}

interface CollectedAlert {
  fieldName: string;
  key: string;
  message: string;
  level: "INFO" | "WARNING" | "ERROR";
}

function toAlertFieldName(stateName: string, key: string, idx: number): string {
  const clean = toCamelCase(`${stateName}_${key}_${idx}`);
  return `${clean}Alert`;
}

function renderLambdaBody(statements: string[], emptyFallback = "() -> {}"): string {
  if (statements.length === 0) return emptyFallback;
  if (statements.length === 1) {
    return `() -> ${statements[0].replace(/;$/, "")}`;
  }
  return `() -> {\n${statements.map((s) => `              ${s}`).join("\n")}\n            }`;
}

function renderStateConfig(
  state: FsmState,
  className: string,
  constantsClass: string,
  stateEnum: string,
  sensorFieldById: Map<string, string>,
  alertFields: CollectedAlert[],
  seenAlertKeys: Set<string>,
  isClosedLoop: boolean,
  usageFlags: { needsAmpsImport: boolean },
): string {
  const enterStmts: string[] = [];
  const periodicStmts: string[] = [];
  const exitStmts: string[] = [];
  const autoClearAlerts: string[] = [];

  for (const act of state.actions) {
    if (act.kind === "leds" || act.kind === "rumble") {
      // Decoupling: LEDs and rumble are wired in RobotContainer via sub.inState(...)
      continue;
    }
    const targetList =
      act.when === "enter" ? enterStmts : act.when === "periodic" ? periodicStmts : exitStmts;

    if (act.kind === "motor") {
      targetList.push(`${renderActionCall(constantsClass, act.action, isClosedLoop)};`);
      continue;
    }

    if (act.kind === "log") {
      const logKey = `${className}/${escapeJavaString(act.key)}`;
      targetList.push(`Logger.recordOutput("${logKey}", "${escapeJavaString(act.message)}");`);
      if (act.alertOnDriverStation) {
        const fieldName = toAlertFieldName(state.name, act.key, alertFields.length);
        if (!seenAlertKeys.has(fieldName)) {
          seenAlertKeys.add(fieldName);
          alertFields.push({
            fieldName,
            key: act.key,
            message: act.message,
            level: act.level.toUpperCase() as "INFO" | "WARNING" | "ERROR",
          });
        }
        targetList.push(`${fieldName}.set(true);`);
        if (act.when !== "exit") {
          autoClearAlerts.push(`${fieldName}.set(false);`);
        }
      }
    }
  }

  for (const clearStmt of autoClearAlerts) {
    if (!exitStmts.includes(clearStmt)) {
      exitStmts.push(clearStmt);
    }
  }

  const enterLambda = renderLambdaBody(enterStmts);
  const updateChain =
    periodicStmts.length > 0 ? `\n        .onUpdate(${renderLambdaBody(periodicStmts)})` : "";
  const exitChain =
    exitStmts.length > 0 ? `\n        .onExit(${renderLambdaBody(exitStmts)})` : "";

  const transitionChains = (state.transitions ?? [])
    .map((tr) => {
      if (tr.trigger === "afterSeconds") {
        return `\n        .transitionAfter(${formatDouble(tr.value ?? 0.5)}, ${stateEnum}.${tr.targetState})`;
      }
      let cond = "true";
      if (tr.trigger === "atSetpoint") {
        cond = isClosedLoop ? "inputs.motorInputs.atSetpoint" : "false";
      } else if (tr.trigger === "stalled") {
        cond = isClosedLoop ? "inputs.motorInputs.stalled" : "false";
      } else if (tr.trigger === "motorProblem") {
        cond = "inputs.motorInputs.hasProblem";
      } else if (tr.trigger === "freeSpinning") {
        cond = isClosedLoop ? "inputs.motorInputs.freeSpinning" : "false";
      } else if (tr.trigger === "currentAbove") {
        if (isClosedLoop) {
          cond = `inputs.motorInputs.averageCurrentAmps >= ${formatDouble(tr.value ?? 25.0)}`;
        } else {
          usageFlags.needsAmpsImport = true;
          cond = `inputs.motorInputs.current.in(Amps) >= ${formatDouble(tr.value ?? 25.0)}`;
        }
      } else if (tr.trigger === "sensorTrue") {
        const sf = tr.sensorId ? sensorFieldById.get(tr.sensorId) : undefined;
        cond = sf ? `inputs.${sf}` : "false";
      } else if (tr.trigger === "sensorFalse") {
        const sf = tr.sensorId ? sensorFieldById.get(tr.sensorId) : undefined;
        cond = sf ? `!inputs.${sf}` : "false";
      }
      const deb = tr.debounceSec && tr.debounceSec > 0 ? `, ${formatDouble(tr.debounceSec)}` : "";
      return `\n        .transitionTo(${stateEnum}.${tr.targetState}, () -> ${cond}${deb})`;
    })
    .join("");

  const timeoutChain =
    state.timeoutAfterSec !== undefined
      ? `\n        .timeoutAfter(${formatDouble(state.timeoutAfterSec)})`
      : "";

  const regularTimeChain = state.regularTimeSec
    ? `\n        .regularTime(${formatDouble(state.regularTimeSec.min)}, ${formatDouble(state.regularTimeSec.max)})`
    : "";

  return `    fsm.state(${stateEnum}.${state.name})\n        .onEnter(${enterLambda})${updateChain}${exitChain}${transitionChains}${timeoutChain}${regularTimeChain};`;
}

export function generateSingleMotorSubsystem(
  subsystem: SubsystemConfig,
  basePackage: string,
): GeneratedFile[] {
  if (!isMotorSubsystem(subsystem)) return [];

  const className = toPascalCase(subsystem.name);
  const subPkg = toPackageSegment(subsystem.name);
  const pkgPrefix = basePackage.replace(/\./g, "/");
  const baseDir = `src/main/java/${pkgPrefix}/subsystems/${subPkg}`;
  const fullSubPkg = `${basePackage}.subsystems.${subPkg}`;

  const constantsClass = `${className}Constants`;
  const requestEnum = `${className}Request`;
  const stateEnum = `${className}State`;
  const ioInterface = `${className}IO`;
  const inputsAutoLogged = `${className}IOInputsAutoLogged`;
  const hardwareClass = getHardwareIoClassName(subsystem.name);
  const sensors = subsystem.sensors ?? [];

  const sensorFieldById = new Map<string, string>();
  for (const s of sensors) {
    sensorFieldById.set(s.id, getSensorFieldName(s));
  }

  const actionConstants = collectActionConstants(subsystem);
  const constantLines =
    actionConstants.length > 0
      ? actionConstants.map(renderConstantDeclaration).join("\n") + "\n\n"
      : "";

  const unitImports = new Set<string>(["Amps"]);
  const measureImports = new Set<string>();
  const cl = subsystem.closedLoop;
  const pr = subsystem.protection;
  const vendor = subsystem.motor.vendor;
  const meta = getMotorVendorMeta(vendor);
  const isPwm = meta.transport === "pwm";
  const isClosedLoop = meta.closedLoop;
  const hasCanBus = meta.hasCanBus;
  const followers = isPwm ? [] : (subsystem.motor.followers ?? []);
  const hasFollower = followers.length > 0;
  // One follower keeps the historical names (FOLLOWER_ID, follower); more get numbered.
  const fNum = (i: number) => (followers.length === 1 ? "" : String(i + 1));
  const fConst = (i: number) => `FOLLOWER${followers.length === 1 ? "" : `_${i + 1}`}`;

  for (const c of actionConstants) {
    if (c.actionType === "velocityRpm") {
      unitImports.add("RPM");
      measureImports.add("AngularVelocity");
    } else if (c.actionType === "positionDeg" || c.actionType === "smartPositionDeg") {
      unitImports.add("Degrees");
      measureImports.add("Angle");
    } else if (c.actionType === "positionRot" || c.actionType === "smartPositionRot") {
      unitImports.add("Rotations");
      measureImports.add("Angle");
    }
  }

  if (isClosedLoop && cl?.minLimit !== undefined && cl?.maxLimit !== undefined) {
    unitImports.add(cl.limitUnit === "deg" ? "Degrees" : "Rotations");
  }
  if (isClosedLoop && cl?.smartMotion) {
    unitImports.add("RotationsPerSecond");
    unitImports.add("RotationsPerSecondPerSecond");
    unitImports.add(cl.limitUnit === "rot" ? "Rotations" : "Degrees");
  }
  if (isClosedLoop && cl && subsystem.type === "shooter") unitImports.add("RPM");
  if (
    isClosedLoop &&
    cl &&
    (subsystem.type === "arm" ||
      subsystem.type === "wrist" ||
      subsystem.type === "hood" ||
      subsystem.type === "turret")
  ) {
    unitImports.add("Degrees");
  }
  if (isClosedLoop && cl && subsystem.type === "elevator") unitImports.add("Rotations");

  // Basic config (every motor): BasicMotorConfig setters, written only when not the Ciprix default.
  const basicExtras: string[] = [];
  const supplyChain = subsystem.motor.supplyCurrentLimitAmps
    ? `.supplyCurrentLimit(Amps.of(${subsystem.motor.supplyCurrentLimitAmps}))`
    : "";
  if (supplyChain) basicExtras.push(`          ${supplyChain}`);
  if (pr?.temperatureWarningC !== undefined && pr.temperatureWarningC !== 85) {
    unitImports.add("Celsius");
    basicExtras.push(`          .temperatureWarning(Celsius.of(${formatDouble(pr.temperatureWarningC)}))`);
  }
  if (pr?.nominalVoltage !== undefined && pr.nominalVoltage !== 12) {
    unitImports.add("Volts");
    basicExtras.push(`          .nominalVoltage(Volts.of(${formatDouble(pr.nominalVoltage)}))`);
  }
  if ((pr?.outputMin ?? -1) !== -1 || (pr?.outputMax ?? 1) !== 1) {
    basicExtras.push(
      `          .outputRange(${formatDouble(pr?.outputMin ?? -1)}, ${formatDouble(pr?.outputMax ?? 1)})`,
    );
  }
  const powerPriority = pr?.powerPriority && pr.powerPriority !== "HIGH" ? pr.powerPriority : null;
  if (powerPriority) basicExtras.push(`          .powerPriority(PowerPriority.${powerPriority})`);
  if (pr?.openLoopRampSec && pr.openLoopRampSec > 0) {
    basicExtras.push(`          .openLoopRamp(${formatDouble(pr.openLoopRampSec)})`);
  }
  if (isClosedLoop && pr?.freeSpinDetectionEnabled) unitImports.add("RPM");

  const unitImportBlock = Array.from(unitImports)
    .sort()
    .map((u) => `import static edu.wpi.first.units.Units.${u};`)
    .join("\n");

  const measureImportBlock =
    measureImports.size > 0
      ? "\n" +
        Array.from(measureImports)
          .sort()
          .map((m) => `import edu.wpi.first.units.measure.${m};`)
          .join("\n") +
        "\n"
      : "";

  const neutralChain = subsystem.motor.neutralMode === "brake" ? ".brakeMode()" : ".coastMode()";
  const invertChain = subsystem.motor.inverted ? ".inverted(true)" : "";

  const configExtras: string[] = [];
  if (isClosedLoop) {
    if (subsystem.type === "arm" || subsystem.type === "wrist" || subsystem.type === "hood") {
      configExtras.push("          .armGravity()");
    }
    if (cl) {
      configExtras.push(
        `          .pid(0, ${formatDouble(cl.kP)}, ${formatDouble(cl.kI)}, ${formatDouble(cl.kD)})`,
      );
      configExtras.push(
        `          .svag(0, ${formatDouble(cl.kS)}, ${formatDouble(cl.kV)}, ${formatDouble(cl.kA)}, ${formatDouble(cl.kG)})`,
      );
      if (cl.smartMotion) {
        const errUnit = cl.limitUnit === "rot" ? "Rotations" : "Degrees";
        configExtras.push(
          `          .smartMotion(0, RotationsPerSecond.of(${formatDouble(cl.smartMotion.maxVelRps)}), RotationsPerSecondPerSecond.of(${formatDouble(cl.smartMotion.maxAccelRpss)}), ${errUnit}.of(${formatDouble(cl.smartMotion.allowedError)}))`,
        );
      }
      if (cl.minLimit !== undefined && cl.maxLimit !== undefined) {
        const unitCls = cl.limitUnit === "deg" ? "Degrees" : "Rotations";
        const limitMethod = cl.positionWrap ? "withPositionWrap" : "softLimits";
        configExtras.push(
          `          .${limitMethod}(${unitCls}.of(${formatDouble(cl.minLimit)}), ${unitCls}.of(${formatDouble(cl.maxLimit)}))`,
        );
      }
      if (subsystem.type === "shooter") {
        configExtras.push("          .withVelocityTolerance(RPM.of(100.0))");
      } else if (
        subsystem.type === "arm" ||
        subsystem.type === "wrist" ||
        subsystem.type === "hood" ||
        subsystem.type === "turret"
      ) {
        configExtras.push("          .withPositionTolerance(Degrees.of(2.0))");
      } else if (subsystem.type === "elevator") {
        configExtras.push("          .withPositionTolerance(Rotations.of(0.15))");
      }
    }
    if (pr?.closedLoopRampSec && pr.closedLoopRampSec > 0) {
      configExtras.push(`          .closedLoopRamp(${formatDouble(pr.closedLoopRampSec)})`);
    }
    if (pr?.currentWarningAmps && pr.currentWarningAmps > 0) {
      configExtras.push(
        `          .withCurrentWarning(Amps.of(${formatDouble(pr.currentWarningAmps)}), ${pr.currentAverageSamples ?? 25})`,
      );
    }
    if (pr?.freeSpinDetectionEnabled) {
      configExtras.push(
        `          .withFreeSpinDetection(Amps.of(${formatDouble(pr.freeSpinMaxCurrentAmps ?? 5)}), RPM.of(${formatDouble(pr.freeSpinMinVelocityRpm ?? 1000)}), ${formatDouble(pr.freeSpinTimeSec ?? 0.5)})`,
      );
    }
    if (pr?.stallReversalEnabled) {
      configExtras.push(
        `          .withStallReversal(Amps.of(${formatDouble(pr.stallCurrentAmps ?? 35)}), ${formatDouble(pr.stallTimeSec ?? 0.4)}, ${formatDouble(pr.reverseTimeSec ?? 0.3)}, ${formatDouble(pr.reverseOutput ?? 0.3)})`,
      );
    } else if (pr?.stallDetectionEnabled) {
      configExtras.push(
        `          .withStallDetection(Amps.of(${formatDouble(pr.stallCurrentAmps ?? 35)}), ${formatDouble(pr.stallTimeSec ?? 0.4)})`,
      );
    }
  }
  configExtras.push(...basicExtras);

  const extraChain = configExtras.length > 0 ? "\n" + configExtras.join("\n") : "";
  const idDecl = isPwm
    ? `public static final int MOTOR_PWM_PORT = ${subsystem.motor.pwmPort ?? 0};`
    : `public static final int MOTOR_ID = ${subsystem.motor.canId};`;
  const ioControllerType = isClosedLoop ? "MotorController" : "BasicMotorController";
  const ioControllerNone = isClosedLoop ? "MotorControllerNone" : "BasicMotorControllerNone";
  const ioInputsClass = isClosedLoop ? "MotorIOInputs" : "BasicMotorIOInputs";
  const ioCtrlPkg = isClosedLoop ? "advanced" : "basic";
  const ioBaseType = isClosedLoop ? "MotorIO" : "BasicMotorIO";
  const configClass = isClosedLoop ? "MotorConfig" : "BasicMotorConfig";
  const configImport =
    `import org.ciprix.interfaces.motor.${ioCtrlPkg}.${configClass};` +
    (powerPriority ? "\nimport org.ciprix.power.PowerPriority;" : "");
  const followerIdLine = followers
    .map((f, i) => `\n  public static final int ${fConst(i)}_ID = ${f.canId};`)
    .join("");
  const followerConfigBlock = followers
    .map(
      (f, i) =>
        `\n\n  public static final ${configClass} ${fConst(i)}_CONFIG =\n      new ${configClass}().currentLimit(Amps.of(${subsystem.motor.currentLimitAmps}))${supplyChain}${neutralChain}.withMotorLeader(MOTOR_ID).withFollowerInverted(${f.inverted});`,
    )
    .join("");

  // 1. Constants
  const constantsContent = `package ${fullSubPkg};

${unitImportBlock}
${measureImportBlock}
${configImport}

/** ${className} constants: ids, power levels, motor configuration, requests and states. */
public final class ${constantsClass} {
  private ${constantsClass}() {}

  ${idDecl}${followerIdLine}

${constantLines}  public static final ${configClass} MOTOR_CONFIG =
      new ${configClass}().currentLimit(Amps.of(${subsystem.motor.currentLimitAmps}))${neutralChain}${invertChain}${extraChain};${followerConfigBlock}

  /** What the SuperStructure (or the co-driver) asks of the ${className.toLowerCase()}. */
  public enum ${requestEnum} {
${subsystem.fsm.requests.map((r) => `    ${r}`).join(",\n")}
  }

  /** States of the ${className.toLowerCase()} state machine. */
  public enum ${stateEnum} {
${subsystem.fsm.states.map((s) => `    ${s.name}`).join(",\n")}
  }
}
`;

  // 2. IO Interface
  const followerInputsLine = followers
    .map((_, i) => `\n    public ${ioInputsClass} follower${fNum(i)}Inputs = new ${ioInputsClass}();`)
    .join("");
  const sensorInputsLines = renderSensorInputsFields(sensors);
  const ioContent = `package ${fullSubPkg};

import org.ciprix.interfaces.motor.${ioCtrlPkg}.${ioControllerType};
import org.ciprix.interfaces.motor.${ioCtrlPkg}.${ioControllerNone};
import org.ciprix.interfaces.motor.${ioCtrlPkg}.${ioBaseType}.${ioInputsClass};
import org.ciprix.interfaces.subsystem.SubsystemIO;
import org.littletonrobotics.junction.AutoLog;

/** The ${className.toLowerCase()} hardware layer: the subsystem only talks to the motor through here. */
public interface ${ioInterface} extends SubsystemIO<${inputsAutoLogged}> {
  @AutoLog
  class ${ioInterface}Inputs {
    public ${ioInputsClass} motorInputs = new ${ioInputsClass}();${followerInputsLine}${sensorInputsLines}
  }

  @Override
  default void updateInputs(${inputsAutoLogged} inputs) {}

  default ${ioControllerType} controlMotor() {
    return new ${ioControllerNone}();
  }
}
`;

  // 3. Hardware IO (single hardware implementation; swap motor/controller type here)
  const motorIoClass = meta.javaClass;
  const motorIoImport = meta.javaImport;
  const busName = subsystem.motor.canBus.trim();
  const canBusArg = busName && busName !== "rio" ? `new CANBus("${busName}")` : "new CANBus()";
  const followerUpdateLine = followers
    .map((_, i) => `\n    follower${fNum(i)}.updateInputs(inputs.follower${fNum(i)}Inputs);`)
    .join("");
  const sensorDeclLines = renderSensorRealDeclarations(sensors, canBusArg);
  const sensorUpdateLines = renderSensorRealUpdates(sensors);
  const sensorImports = renderSensorRealImports(sensors, hasCanBus);
  const importLines = [
    ...(hasCanBus ? ["import com.ctre.phoenix6.CANBus;"] : []),
    ...(meta.extraImports ?? []),
    motorIoImport,
    `import org.ciprix.interfaces.motor.${ioCtrlPkg}.${ioControllerType};`,
    `import org.ciprix.interfaces.motor.${ioCtrlPkg}.${ioBaseType};`,
    ...sensorImports,
  ]
    .sort()
    .join("\n");

  const extraArg = meta.extraCtorArg ? `, ${meta.extraCtorArg}` : "";
  const motorArgs = isPwm
    ? `"${className}/Motor", ${constantsClass}.MOTOR_PWM_PORT, ${constantsClass}.MOTOR_CONFIG`
    : hasCanBus
      ? `\n          "${className}/Motor", ${constantsClass}.MOTOR_ID, ${canBusArg}, ${constantsClass}.MOTOR_CONFIG`
      : `"${className}/Motor", ${constantsClass}.MOTOR_ID${extraArg}, ${constantsClass}.MOTOR_CONFIG`;
  const followerArgs = (i: number) =>
    hasCanBus
      ? `\n          "${className}/Follower${fNum(i)}", ${constantsClass}.${fConst(i)}_ID, ${canBusArg}, ${constantsClass}.${fConst(i)}_CONFIG`
      : `"${className}/Follower${fNum(i)}", ${constantsClass}.${fConst(i)}_ID${extraArg}, ${constantsClass}.${fConst(i)}_CONFIG`;
  const followerDecl = followers
    .map(
      (_, i) =>
        `\n  private final ${ioBaseType} follower${fNum(i)} =\n      new ${motorIoClass}(${followerArgs(i)});`,
    )
    .join("");
  const talonFxsNote =
    vendor === "talonfxs"
      ? "\n  // Note: Talon FXS requires MotorArrangement configured in Phoenix Tuner X or passed to constructor."
      : "";

  const swapPool: MotorVendor[] = isClosedLoop
    ? ["talonfx", "sparkmax", "sparkflex", "talonsrx"]
    : ["victorspx", "sparkmax_brushed", "pwm_sparkmax", "pwm_victorsp"];
  const swapExamples = swapPool
    .filter((v) => v !== vendor)
    .slice(0, 3)
    .map((altVendor) => {
      const alt = MOTOR_VENDOR_META[altVendor];
      const altExtra = alt.extraCtorArg ? `, ${alt.extraCtorArg}` : "";
      const altArgs =
        alt.transport === "pwm"
          ? `"${className}/Motor", 0 /* PWM 0-9 */, ${constantsClass}.MOTOR_CONFIG`
          : alt.hasCanBus
            ? `"${className}/Motor", ${constantsClass}.MOTOR_ID, new com.ctre.phoenix6.CANBus(), ${constantsClass}.MOTOR_CONFIG`
            : `"${className}/Motor", ${constantsClass}.MOTOR_ID${altExtra}, ${constantsClass}.MOTOR_CONFIG`;
      return `  //   new ${alt.javaClass}(${altArgs});`;
    })
    .join("\n");

  const hardwareContent = `package ${fullSubPkg};

${importLines}

/** Real ${className} hardware IO. Change the motor/controller implementation here if hardware changes. */
public class ${hardwareClass} implements ${ioInterface} {${talonFxsNote}
  private final ${ioBaseType} motor =
      new ${motorIoClass}(${motorArgs});
  // Alternatives in the same ${ioBaseType} family (uncomment & adjust imports if swapping hardware):
${swapExamples}${followerDecl}${sensorDeclLines}

  @Override
  public void updateInputs(${inputsAutoLogged} inputs) {
    motor.updateInputs(inputs.motorInputs);${followerUpdateLine}${sensorUpdateLines}
  }

  @Override
  public ${ioControllerType} controlMotor() {
    return motor.getMotorController();
  }
}
`;

  // 4. Sim IO
  const simFactory = meta.simStyle === "spark" ? "MotorIOSim.spark" : "MotorIOSim.talonFX";
  const motorCount = followers.length + 1;
  const dcMotor = `DCMotor.${meta.dcMotorFn}(${motorCount})`;

  let simMechanismExpr = "";
  if (subsystem.type === "shooter") {
    simMechanismExpr = `SimMechanism.flywheel(
                  ${dcMotor}, ${formatDouble(subsystem.motor.gearRatio)}, ${formatDouble(subsystem.motor.moiKgM2)})
              .withFriction(0.02, 0.0)`;
  } else if (subsystem.type === "arm" || subsystem.type === "wrist" || subsystem.type === "hood") {
    const defaultMass = subsystem.type === "hood" ? 0.8 : subsystem.type === "wrist" ? 1.8 : 4.0;
    const defaultLen = subsystem.type === "hood" ? 0.18 : subsystem.type === "wrist" ? 0.25 : 0.5;
    const massKg = subsystem.physics?.massKg ?? defaultMass;
    const lengthMeters = subsystem.physics?.lengthMeters ?? defaultLen;
    const minRot =
      cl?.minLimit !== undefined
        ? cl.limitUnit === "deg"
          ? cl.minLimit / 360.0
          : cl.minLimit
        : -10.0 / 360.0;
    const maxRot =
      cl?.maxLimit !== undefined
        ? cl.limitUnit === "deg"
          ? cl.maxLimit / 360.0
          : cl.maxLimit
        : 100.0 / 360.0;
    simMechanismExpr = `SimMechanism.arm(
                  ${dcMotor}, ${formatDouble(subsystem.motor.gearRatio)}, ${formatDouble(massKg)}, ${formatDouble(lengthMeters)})
              .withLimits(${formatDouble(minRot)}, ${formatDouble(maxRot)})
              .withStartPosition(${formatDouble(minRot)})`;
  } else if (subsystem.type === "elevator" || subsystem.type === "climber") {
    const massKg = subsystem.physics?.massKg ?? (subsystem.type === "climber" ? 8.0 : 6.0);
    const drumRadius =
      subsystem.physics?.drumRadiusMeters ?? (subsystem.type === "climber" ? 0.02 : 0.025);
    const minRot =
      cl?.minLimit !== undefined
        ? cl.limitUnit === "deg"
          ? cl.minLimit / 360.0
          : cl.minLimit
        : 0.0;
    const maxRot =
      cl?.maxLimit !== undefined
        ? cl.limitUnit === "deg"
          ? cl.maxLimit / 360.0
          : cl.maxLimit
        : 7.5;
    simMechanismExpr = `SimMechanism.elevator(
                  ${dcMotor}, ${formatDouble(subsystem.motor.gearRatio)}, ${formatDouble(massKg)}, ${formatDouble(drumRadius)})
              .withLimits(${formatDouble(minRot)}, ${formatDouble(maxRot)})
              .withStartPosition(0.0)`;
  } else {
    simMechanismExpr = `SimMechanism.roller(
                  ${dcMotor}, ${formatDouble(subsystem.motor.gearRatio)}, ${formatDouble(subsystem.motor.moiKgM2)})
              .withFriction(0.05, 0.0)`;
  }

  const simSensorImport =
    sensors.length > 0
      ? "import org.littletonrobotics.junction.networktables.LoggedDashboardBoolean;"
      : "";
  const simSensorDecls = renderSensorSimDeclarations(sensors, className);
  const simSensorUpdates = renderSensorSimUpdates(sensors);

  const isGravityOrLinearMech =
    subsystem.type === "arm" ||
    subsystem.type === "wrist" ||
    subsystem.type === "hood" ||
    subsystem.type === "elevator" ||
    subsystem.type === "climber";
  const useDirectBasicSim = !isClosedLoop && !isGravityOrLinearMech;
  const simFollowerChain = hasFollower ? `\n          .withFollowers(${followers.length})` : "";
  const simMotorExpr = useDirectBasicSim
    ? `new MotorIOSim(
          "${className}/Motor",
          ${constantsClass}.MOTOR_CONFIG,
          ${dcMotor},
          ${formatDouble(subsystem.motor.gearRatio)},
          ${formatDouble(subsystem.motor.moiKgM2)})${simFollowerChain}`
    : `${simFactory}(
          "${className}/Motor",
          ${isClosedLoop ? `${constantsClass}.MOTOR_CONFIG` : `MotorConfig.fromBasic(${constantsClass}.MOTOR_CONFIG)`},
          ${simMechanismExpr})${simFollowerChain}`;

  const simImportLines = [
    "import edu.wpi.first.math.system.plant.DCMotor;",
    "import org.ciprix.interfaces.motor.MotorIOSim;",
    `import org.ciprix.interfaces.motor.${ioCtrlPkg}.${ioControllerType};`,
    ...(!isClosedLoop && isGravityOrLinearMech
      ? ["import org.ciprix.interfaces.motor.advanced.MotorConfig;"]
      : []),
    ...(useDirectBasicSim ? [] : ["import org.ciprix.sim.SimMechanism;"]),
    ...(simSensorImport ? [simSensorImport] : []),
  ]
    .sort()
    .join("\n");

  const simContent = `package ${fullSubPkg};

${simImportLines}

/** Simulated ${className} matching the real motor configuration and telemetry name. */
public class ${className}IOSim implements ${ioInterface} {
  private final MotorIOSim motor =
      ${simMotorExpr};${simSensorDecls}

  @Override
  public void updateInputs(${inputsAutoLogged} inputs) {
    motor.updateInputs(inputs.motorInputs);${simSensorUpdates}
  }

  @Override
  public ${ioControllerType} controlMotor() {
    return motor.getMotorController();
  }
}
`;

  // 5. Subsystem class
  const securityLine = subsystem.fsm.securityState
    ? `    fsm.securityState(${stateEnum}.${subsystem.fsm.securityState});\n\n`
    : "";

  const alertFields: CollectedAlert[] = [];
  const seenAlertKeys = new Set<string>();
  const usageFlags = { needsAmpsImport: false };

  const stateConfigs = subsystem.fsm.states
    .map((state) =>
      renderStateConfig(
        state,
        className,
        constantsClass,
        stateEnum,
        sensorFieldById,
        alertFields,
        seenAlertKeys,
        isClosedLoop,
        usageFlags,
      ),
    )
    .join("\n");

  const bindLines = subsystem.fsm.bindings
    .map((b) => {
      const intermediates =
        b.intermediateStates.length > 0
          ? ", " + b.intermediateStates.map((s) => `${stateEnum}.${s}`).join(", ")
          : "";
      return `    bindRequest(${requestEnum}.${b.request}, ${stateEnum}.${b.entryState}, ${stateEnum}.${b.goalState}${intermediates});`;
    })
    .join("\n");

  const hasLogActions = subsystem.fsm.states.some((st) =>
    st.actions.some((a) => a.kind === "log"),
  );
  const hasAlerts = alertFields.length > 0;

  const extraSubImports: string[] = [
    `import ${fullSubPkg}.${constantsClass}.${requestEnum};`,
    `import ${fullSubPkg}.${constantsClass}.${stateEnum};`,
    "import org.ciprix.annotations.AutoCommandFactory;",
    "import org.ciprix.interfaces.subsystem.StateSubsystem;",
  ];
  if (hasAlerts) {
    extraSubImports.push("import org.ciprix.util.PersistentAlert;");
  }
  if (hasLogActions) {
    extraSubImports.push("import org.littletonrobotics.junction.Logger;");
  }

  const staticUnitImports: string[] = [];
  if (usageFlags.needsAmpsImport) {
    staticUnitImports.push("import static edu.wpi.first.units.Units.Amps;");
  }
  if (subsystem.selfTest.enabled && isClosedLoop) {
    staticUnitImports.push("import static edu.wpi.first.units.Units.RotationsPerSecond;");
  }
  const selfTestImport =
    staticUnitImports.length > 0 ? `${staticUnitImports.sort().join("\n")}\n\n` : "";

  const alertDeclarations =
    alertFields.length > 0
      ? "\n" +
        alertFields
          .map(
            (a) =>
              `  private final PersistentAlert ${a.fieldName} =\n      new PersistentAlert("${className}", "${escapeJavaString(a.message)}", PersistentAlert.Level.${a.level});`,
          )
          .join("\n") +
        "\n"
      : "";

  const selfTestBlock = subsystem.selfTest.enabled
    ? isClosedLoop
      ? `
    selfTest()
        .motor("Motor", io::controlMotor, () -> inputs.motorInputs)
        .output(${formatDouble(subsystem.selfTest.output)})
        .mustTurn(RotationsPerSecond.of(${formatDouble(subsystem.selfTest.minVelocityRps)}));`
      : `
    selfTest()
        .motor("Motor", io::controlMotor, () -> inputs.motorInputs)
        .output(${formatDouble(subsystem.selfTest.output)});`
    : "";

  const sensorGetterMethods = renderSensorGetters(sensors);

  const subsystemContent = `package ${fullSubPkg};

${selfTestImport}${extraSubImports.sort().join("\n")}

/** ${className} subsystem generated by FIRST Studio. */
@AutoCommandFactory(requestEnum = ${requestEnum}.class)
public class ${className}
    extends StateSubsystem<${requestEnum}, ${stateEnum}, ${inputsAutoLogged}, ${ioInterface}> {
${alertDeclarations}
  public ${className}(${ioInterface} io) {
    super(
        "Subsystems/${className}",
        new ${inputsAutoLogged}(),
        io,
        ${stateEnum}.class,
        ${stateEnum}.${subsystem.fsm.initialState},
        ${requestEnum}.${subsystem.fsm.initialRequest},
        ${constantsClass}.class);

${securityLine}${stateConfigs}

${bindLines}
    fsm.validateComplete();${selfTestBlock}
  }${sensorGetterMethods ? "\n" + sensorGetterMethods : "\n"}}
`;

  return [
    { path: `${baseDir}/${constantsClass}.java`, content: constantsContent },
    { path: `${baseDir}/${ioInterface}.java`, content: ioContent },
    { path: `${baseDir}/${hardwareClass}.java`, content: hardwareContent },
    { path: `${baseDir}/${className}IOSim.java`, content: simContent },
    { path: `${baseDir}/${className}.java`, content: subsystemContent },
  ];
}
