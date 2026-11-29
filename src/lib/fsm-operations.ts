import {
  getPrimaryMotorAction,
  isMotorSubsystem,
  type CiprixProject,
  type MotorSubsystemConfig,
} from "./schema/ciprix-project";

export function applyRenameSubsystemState(
  project: CiprixProject,
  subsystemId: string,
  oldName: string,
  nextName: string,
): CiprixProject {
  if (!nextName || nextName === oldName) return project;

  return {
    ...project,
    subsystems: project.subsystems.map((sub) => {
      if (sub.id !== subsystemId || !sub.fsm) return sub;
      return {
        ...sub,
        isDefaultTemplate: false,
        fsm: {
          ...sub.fsm,
          initialState:
            sub.fsm.initialState === oldName ? nextName : sub.fsm.initialState,
          securityState:
            sub.fsm.securityState === oldName ? nextName : sub.fsm.securityState,
          states: sub.fsm.states.map((st) => ({
            ...st,
            name: st.name === oldName ? nextName : st.name,
            transitions: st.transitions?.map((tr) => ({
              ...tr,
              targetState: tr.targetState === oldName ? nextName : tr.targetState,
            })),
          })),
          bindings: sub.fsm.bindings.map((b) => ({
            ...b,
            entryState: b.entryState === oldName ? nextName : b.entryState,
            goalState: b.goalState === oldName ? nextName : b.goalState,
            intermediateStates: b.intermediateStates.map((s) =>
              s === oldName ? nextName : s,
            ),
          })),
        },
      };
    }),
  };
}

export function applyRenameSubsystemRequest(
  project: CiprixProject,
  subsystemId: string,
  oldReq: string,
  nextReq: string,
): CiprixProject {
  if (!nextReq || nextReq === oldReq) return project;

  const nextStateActions: Record<string, Record<string, string>> = {};
  for (const [robotState, map] of Object.entries(project.superstructure.stateActions)) {
    if (map[subsystemId] === oldReq) {
      nextStateActions[robotState] = { ...map, [subsystemId]: nextReq };
    } else {
      nextStateActions[robotState] = map;
    }
  }

  return {
    ...project,
    subsystems: project.subsystems.map((sub) => {
      if (sub.id !== subsystemId || !sub.fsm) return sub;
      return {
        ...sub,
        isDefaultTemplate: false,
        fsm: {
          ...sub.fsm,
          initialRequest:
            sub.fsm.initialRequest === oldReq ? nextReq : sub.fsm.initialRequest,
          requests: sub.fsm.requests.map((r) => (r === oldReq ? nextReq : r)),
          bindings: sub.fsm.bindings.map((b) =>
            b.request === oldReq ? { ...b, request: nextReq } : b,
          ),
        },
      };
    }),
    superstructure: {
      ...project.superstructure,
      stateActions: nextStateActions,
    },
    controls: {
      ...project.controls,
      copilotOverrides: project.controls.copilotOverrides.map((ov) =>
        ov.subsystemId === subsystemId
          ? {
              ...ov,
              request: ov.request === oldReq ? nextReq : ov.request,
              invertedRequest:
                ov.invertedRequest === oldReq ? nextReq : ov.invertedRequest,
            }
          : ov,
      ),
    },
  };
}

const OPPOSITE_REQUEST_CANDIDATES: Record<string, string[]> = {
  INTAKE: ["EJECT", "OUTTAKE", "REVERSE", "UNJAM"],
  EJECT: ["INTAKE", "FEED", "SHOOT", "RUN"],
  OUTTAKE: ["INTAKE", "FEED", "SHOOT", "RUN"],
  SHOOT: ["REVERSE", "UNJAM", "EJECT", "OUTTAKE"],
  FEED: ["REVERSE", "UNJAM", "EJECT", "OUTTAKE"],
  INDEX: ["REVERSE", "UNJAM", "EJECT", "OUTTAKE"],
  RUN: ["REVERSE", "UNJAM", "EJECT", "OUTTAKE"],
  UNJAM: ["FEED", "SHOOT", "INTAKE", "INDEX", "RUN"],
  REVERSE: ["FEED", "SHOOT", "INTAKE", "INDEX", "RUN"],
  EXTEND: ["CLIMB", "RETRACT"],
  CLIMB: ["EXTEND"],
  RETRACT: ["EXTEND"],
  SCORE: ["STOW", "HOME"],
  STOW: ["SCORE", "INTAKE"],
  HIGH: ["HOME", "BOTTOM"],
  HOME: ["HIGH", "MID"],
  FAR: ["CLOSE"],
  CLOSE: ["FAR"],
  RIGHT: ["LEFT"],
  LEFT: ["RIGHT"],
};

export function findOppositeSubsystemRequest(
  sub: MotorSubsystemConfig,
  request: string,
): string | undefined {
  const candidates = OPPOSITE_REQUEST_CANDIDATES[request.toUpperCase()] ?? [];
  for (const cand of candidates) {
    const match = sub.fsm.requests.find(
      (r) => r !== request && r.toUpperCase() === cand,
    );
    if (match) return match;
  }

  const getMotorVal = (reqName: string) => {
    const goal = sub.fsm.bindings.find((b) => b.request === reqName)?.goalState;
    const st = sub.fsm.states.find((s) => s.name === goal);
    return getPrimaryMotorAction(st);
  };

  const baseAct = getMotorVal(request);
  if (
    (baseAct.type === "percentOutput" || baseAct.type === "velocityRpm") &&
    baseAct.value !== 0
  ) {
    for (const req of sub.fsm.requests) {
      if (req === request) continue;
      const other = getMotorVal(req);
      if (
        (other.type === "percentOutput" || other.type === "velocityRpm") &&
        baseAct.value * other.value < 0
      ) {
        return req;
      }
    }
  } else if (
    (baseAct.type === "positionDeg" ||
      baseAct.type === "positionRot" ||
      baseAct.type === "smartPositionDeg" ||
      baseAct.type === "smartPositionRot") &&
    request !== sub.fsm.initialRequest
  ) {
    return sub.fsm.initialRequest;
  }

  const semanticOpposites: [string[], string[]][] = [
    [["INTAKE", "IN", "COLLECT"], ["EJECT", "OUTTAKE", "REVERSE", "SPIT"]],
    [["UP", "HIGH", "RAISE", "TOP"], ["DOWN", "LOW", "LOWER", "BOTTOM", "HOME"]],
    [["OPEN", "EXPAND"], ["CLOSE", "CLAMP"]],
    [["EXTEND", "DEPLOY"], ["RETRACT", "CLIMB", "STOW"]],
    [["SCORE", "SHOOT"], ["STOW", "HOME", "IDLE"]],
  ];
  const upper = request.toUpperCase();
  for (const [aGroup, bGroup] of semanticOpposites) {
    const targetGroup = aGroup.includes(upper)
      ? bGroup
      : bGroup.includes(upper)
        ? aGroup
        : null;
    if (!targetGroup) continue;
    for (const candidate of targetGroup) {
      const match = sub.fsm.requests.find(
        (r) => r !== request && r.toUpperCase() === candidate,
      );
      if (match) return match;
    }
  }

  return undefined;
}

function uniqueIdentifier(base: string, used: Set<string>): string {
  if (!used.has(base)) return base;
  let idx = 2;
  while (used.has(`${base}_${idx}`)) idx += 1;
  return `${base}_${idx}`;
}

export function ensureReverseRequestOnSubsystem(
  sub: MotorSubsystemConfig,
  forRequest?: string,
): { subsystem: MotorSubsystemConfig; reverseRequest: string } {
  if (forRequest) {
    const found = findOppositeSubsystemRequest(sub, forRequest);
    if (found) return { subsystem: sub, reverseRequest: found };
  }

  for (const fallback of ["REVERSE", "EJECT", "UNJAM"]) {
    const existing = sub.fsm.requests.find(
      (r) => r !== forRequest && r.toUpperCase() === fallback,
    );
    if (existing) return { subsystem: sub, reverseRequest: existing };
  }

  const reqName = uniqueIdentifier("REVERSE", new Set(sub.fsm.requests));
  const stateName = uniqueIdentifier(
    "REVERSING",
    new Set(sub.fsm.states.map((s) => s.name)),
  );
  const usedConsts = new Set<string>();
  for (const st of sub.fsm.states) {
    for (const act of st.actions) {
      if (act.kind === "motor" && act.action.type !== "stop") {
        usedConsts.add(act.action.constantName);
      }
    }
  }
  const constantName = uniqueIdentifier("REVERSE_OUTPUT", usedConsts);

  const updatedSub: MotorSubsystemConfig = {
    ...sub,
    isDefaultTemplate: false,
    fsm: {
      ...sub.fsm,
      requests: [...sub.fsm.requests, reqName],
      states: [
        ...sub.fsm.states,
        {
          name: stateName,
          actions: [
            {
              id: `act-${sub.id}-${stateName.toLowerCase()}`,
              kind: "motor",
              when: "enter",
              action: {
                type: "percentOutput",
                constantName,
                value: -0.35,
              },
            },
          ],
        },
      ],
      bindings: [
        ...sub.fsm.bindings,
        {
          request: reqName,
          entryState: stateName,
          goalState: stateName,
          intermediateStates: [],
        },
      ],
    },
  };

  return { subsystem: updatedSub, reverseRequest: reqName };
}

export function autoPopulateCopilotInversions(project: CiprixProject): CiprixProject {
  const subsystems = [...project.subsystems];
  let subChanged = false;
  let ovChanged = false;

  const nextOverrides = project.controls.copilotOverrides.map((ov) => {
    const idx = subsystems.findIndex((s) => s.id === ov.subsystemId);
    const sub = idx >= 0 ? subsystems[idx] : undefined;
    if (!sub || !isMotorSubsystem(sub)) return ov;

    const hasValidExisting =
      ov.invertedRequest &&
      ov.invertedRequest !== ov.request &&
      sub.fsm.requests.includes(ov.invertedRequest);
    if (hasValidExisting) return ov;

    const res = ensureReverseRequestOnSubsystem(sub, ov.request);
    if (res.subsystem !== sub) {
      subsystems[idx] = res.subsystem;
      subChanged = true;
    }
    ovChanged = true;
    return { ...ov, invertedRequest: res.reverseRequest };
  });

  if (!subChanged && !ovChanged) return project;
  return {
    ...project,
    ...(subChanged ? { subsystems } : {}),
    controls: {
      ...project.controls,
      copilotOverrides: nextOverrides,
    },
  };
}
