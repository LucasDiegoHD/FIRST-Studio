import { REBUILT_ZONE_PRESETS } from "../arena/rebuilt-2026";
import { REBUILT_AUTO_TEMPLATES } from "../autonomous/templates";
import type { Locale } from "../i18n";
import {
  createDefaultAutonomousConfig,
  isMotorSubsystem,
  type AutonomousConfig,
  type CiprixProject,
  type FieldZone,
} from "../schema/ciprix-project";
import type { StudioTab, ValidationIssue } from "../validator";

export const TUTORIAL_STORAGE_KEY = "firstStudio_tutorialState_v1";

export type TutorialStepId =
  | "project-team"
  | "drivetrain"
  | "subsystem-hardware"
  | "sensors"
  | "fsm-states"
  | "fsm-requests"
  | "fsm-bindings"
  | "superstructure"
  | "controls"
  | "zones"
  | "autonomous"
  | "export-deploy";

export interface TutorialStepCopy {
  title: string;
  whatToFill: string;
  whyItMatters: string;
  whereOnRobot: string;
  technicalNote?: string;
}

export interface TutorialStep {
  id: TutorialStepId;
  tab: StudioTab;
  tourTarget: string;
  fallbackTourTarget?: string;
  fsmInnerTab?: "states" | "requests" | "bindings";
  openAdvancedHardware?: boolean;
  preferCenter?: boolean;
  copy: Record<Locale, TutorialStepCopy>;
}

export interface TutorialStepEvaluation {
  valid: boolean;
  blockingReason: string | null;
  relatedIssues: ValidationIssue[];
}

export interface TutorialProgressState {
  stepIndex: number;
  completed: boolean;
  active: boolean;
}

export const TUTORIAL_STEPS: TutorialStep[] = [
  {
    id: "project-team",
    tab: "project",
    tourTarget: "project-identity",
    copy: {
      pt: {
        title: "Dados da Equipe",
        whatToFill:
          "Coloque o nome do robô, o número da sua equipe FRC, a cor padrão de aliança (Azul ou Vermelha) e mantenha frc.robot no pacote.",
        whyItMatters:
          "O número da equipe configura a conexão com o roboRIO pelo cabo ou rádio e identifica o projeto na Driver Station.",
        whereOnRobot:
          "É o número oficial da sua equipe na FIRST (o mesmo configurado no roboRIO e na Driver Station).",
        technicalNote:
          "Grava teamNumber em .wpilib/wpilib_preferences.json, define os pacotes Java base e constantes em Constants.java / CiprixSettings.",
      },
      en: {
        title: "Team Info",
        whatToFill:
          "Enter your robot name, FRC team number, default alliance color (Blue or Red), and keep frc.robot as the package.",
        whyItMatters:
          "Your team number sets up Ethernet/USB connection to the roboRIO and identifies your robot on the Driver Station.",
        whereOnRobot:
          "Your official FIRST team number (the same one flashed onto your roboRIO and Driver Station).",
        technicalNote:
          "Writes teamNumber to .wpilib/wpilib_preferences.json, base Java packages, and Constants.java / CiprixSettings defaults.",
      },
    },
  },
  {
    id: "drivetrain",
    tab: "subsystems",
    tourTarget: "drivetrain-panel",
    copy: {
      pt: {
        title: "Rodas do Robô (Opcional)",
        whatToFill:
          "Se quiser controlar as rodas pelo Studio, escolha o tipo de base (Tank, Swerve ou Mecanum) e informe os motores e sensor de giro. Se for programar só outros mecanismos, pode deixar desativado.",
        whyItMatters:
          "Faz o robô andar pelo controle Xbox na quadra e prepara as rotas do modo autônomo.",
        whereOnRobot:
          "Veja quantos motores tocam as rodas, os IDs configurados no Phoenix Tuner X / REV Hardware Client e o modelo do giroscópio (Pigeon 2 ou NavX, se houver).",
        technicalNote:
          "Gera Drive.java implementando DriveContext, DriveAccelerationLimits, GyroIOHardware/Sim e TunerConstants ou DriveIO conforme a base.",
      },
      en: {
        title: "Robot Wheels (Optional)",
        whatToFill:
          "If you want the Studio to drive your wheels, pick your chassis type (Tank, Swerve, or Mecanum) and fill in the motor IDs and gyro. If you are only programming mechanisms, leave it disabled.",
        whyItMatters:
          "Lets your pilot steer the robot with an Xbox controller and unlocks autonomous driving paths.",
        whereOnRobot:
          "Check your wheel motors, CAN IDs in Phoenix Tuner X / REV Hardware Client, and gyro model (Pigeon 2 or NavX, if installed).",
        technicalNote:
          "Generates Drive.java implementing DriveContext, DriveAccelerationLimits, GyroIOHardware/Sim, and TunerConstants or DriveIO.",
      },
    },
  },
  {
    id: "subsystem-hardware",
    tab: "subsystems",
    tourTarget: "subsystem-inspector",
    fallbackTourTarget: "subsystem-palette",
    openAdvancedHardware: true,
    copy: {
      pt: {
        title: "Adicionar um Mecanismo",
        whatToFill:
          "Escolha um mecanismo na lista à esquerda (ex.: Coletor, Braço, Elevador ou Lançador), selecione o controlador do motor (Spark MAX, Talon FX, PWM etc.), o número do ID CAN ou porta PWM e o limite de corrente.",
        whyItMatters:
          "Garante que o código fale com o motor certo, sem repetir números de porta/ID e sem queimar o motor por excesso de força.",
        whereOnRobot:
          "Confira o modelo da placa do motor, o número gravado no Phoenix Tuner X / REV Hardware Client (ou porta PWM no roboRIO) e o disjuntor usado no PDB/PDH (normalmente 40A).",
        technicalNote:
          "Emite *Constants.java, *IO.java, *IOHardware.java (MotorIO avançado ou BasicMotorIO) e *IOSim.java com SimMechanism.",
      },
      en: {
        title: "Add a Mechanism",
        whatToFill:
          "Pick a mechanism from the left list (e.g. Roller, Arm, Elevator, or Shooter), choose its motor controller (Spark MAX, Talon FX, PWM, etc.), CAN ID or PWM port, and current limit.",
        whyItMatters:
          "Makes sure the code drives the exact physical motor without port/ID clashes or motor burnout.",
        whereOnRobot:
          "Read the motor controller model, its CAN ID in Phoenix Tuner X / REV Hardware Client (or PWM port on the roboRIO), and the breaker rating on your PDB/PDH (usually 40A).",
        technicalNote:
          "Emits *Constants.java, *IO.java, *IOHardware.java (advanced MotorIO or BasicMotorIO), and *IOSim.java with SimMechanism.",
      },
    },
  },
  {
    id: "sensors",
    tab: "subsystems",
    tourTarget: "subsystem-sensors",
    fallbackTourTarget: "subsystem-inspector",
    copy: {
      pt: {
        title: "Sensores da Peça (Opcional)",
        whatToFill:
          "Se esse mecanismo tiver um sensor para detectar quando a peça entrou (como sensor óptico na porta DIO ou sensor de distância CAN), adicione-o aqui. Caso contrário, pode avançar.",
        whyItMatters:
          "Permite parar o coletor sozinho quando a peça encostar no sensor e evitar atirar no vazio.",
        whereOnRobot:
          "Veja em qual número de porta DIO (0 a 9) do roboRIO o cabo está plugado ou o ID CAN do sensor de distância.",
        technicalNote:
          "Gera leituras @AutoLog no *IOInputs, DigitalInput / CANrange / LaserCan em Hardware, LoggedDashboardBoolean no Sim e getters booleanos.",
      },
      en: {
        title: "Game Piece Sensors (Optional)",
        whatToFill:
          "If this mechanism has a sensor that detects when a game piece arrives (such as a DIO beam break or CAN distance sensor), add it here. Otherwise, click Next.",
        whyItMatters:
          "Lets your intake stop automatically once it grabs a piece and avoids shooting when empty.",
        whereOnRobot:
          "Check which DIO port (0–9) on the roboRIO the sensor cable plugs into, or its CAN ID in the tuner app.",
        technicalNote:
          "Generates @AutoLog fields in *IOInputs, DigitalInput / CANrange / LaserCan in Hardware, LoggedDashboardBoolean in Sim, and boolean getters.",
      },
    },
  },
  {
    id: "fsm-states",
    tab: "fsm",
    fsmInnerTab: "states",
    tourTarget: "fsm-editor",
    copy: {
      pt: {
        title: "Modos do Mecanismo",
        whatToFill:
          "Defina o que o motor faz em cada modo do mecanismo (ex.: PARADO em 0%, PUXANDO em 60%, SOLTANDO em -50%, ou os ângulos de um braço).",
        whyItMatters:
          "Cada modo guarda uma velocidade ou posição segura, evitando que dois comandos tentem girar o mesmo motor ao mesmo tempo.",
        whereOnRobot:
          "Valores testados na bancada (comece baixo, entre 20% e 50% para rolos, ou meça os ângulos reais de repouso e pontuação).",
        technicalNote:
          "Cada estado vira um bloco fsm.state(...) na StateSubsystem do Ciprix com onEnter/onUpdate/onExit e transições.",
      },
      en: {
        title: "Mechanism Modes",
        whatToFill:
          "Set what the motor does in each mode (e.g. STOPPED at 0%, INTAKING at 60%, EJECTING at -50%, or target arm angles).",
        whyItMatters:
          "Keeps every speed or angle in one safe place so different buttons never fight over the same motor.",
        whereOnRobot:
          "Values tested safely on the bench (start low, around 20%–50% for rollers, or measure real resting/scoring angles).",
        technicalNote:
          "Each state compiles into an fsm.state(...) block inside Ciprix StateSubsystem with onEnter/onUpdate/onExit and transitions.",
      },
    },
  },
  {
    id: "fsm-requests",
    tab: "fsm",
    fsmInnerTab: "requests",
    tourTarget: "fsm-editor",
    copy: {
      pt: {
        title: "Ordens do Mecanismo",
        whatToFill:
          "Revise a lista de ordens que esse mecanismo aceita receber (como PARAR, PUXAR, CUSPIDOR / EJETAR) e qual é a ordem inicial quando o robô liga.",
        whyItMatters:
          "Dá nomes claros às ações do mecanismo para que os botões do controle e o modo automático possam acioná-las facilmente.",
        whereOnRobot:
          "São as ações práticas que o piloto ou copiloto precisam fazer durante a partida (parar, puxar peça, lançar, desengasgar).",
        technicalNote:
          "Gera o enum *Request usado pela SuperStructure e comandos automáticos via @AutoCommandFactory.",
      },
      en: {
        title: "Mechanism Orders",
        whatToFill:
          "Review the list of orders this mechanism can receive (like STOP, INTAKE, EJECT) and which order is active when the robot turns on.",
        whyItMatters:
          "Gives clear action names so controller buttons and autonomous routines can trigger the mechanism reliably.",
        whereOnRobot:
          "Think of the real actions your drivers need during a match (stop, collect, shoot, unjam).",
        technicalNote:
          "Generates the *Request enum consumed by SuperStructure and command factories via @AutoCommandFactory.",
      },
    },
  },
  {
    id: "fsm-bindings",
    tab: "fsm",
    fsmInnerTab: "bindings",
    tourTarget: "fsm-editor",
    copy: {
      pt: {
        title: "Ligar Ordens aos Modos",
        whatToFill:
          "Confira na tabela se cada ordem está ligada ao modo correspondente (ex.: pedir INTAKE ativa o modo INTAKING).",
        whyItMatters:
          "É essa ligação que faz o motor realmente mudar de velocidade ou posição quando alguém aperta o botão.",
        whereOnRobot:
          "Siga a sequência física da jogada: por exemplo, a ordem de atirar primeiro acelera o lançador até atingir a velocidade ideal.",
        technicalNote:
          "Emite bindRequest(Request, entryState, goalState, ...) validado por fsm.validateComplete().",
      },
      en: {
        title: "Connect Orders to Modes",
        whatToFill:
          "Check the table to make sure every order points to its matching mode (e.g. asking for INTAKE activates INTAKING).",
        whyItMatters:
          "Without this link, pressing the button or asking for an order will not move the motor.",
        whereOnRobot:
          "Follow how the mechanism works physically (e.g. a SHOOT order spins up until up to speed, then holds Ready).",
        technicalNote:
          "Emits bindRequest(Request, entryState, goalState, ...) verified by fsm.validateComplete().",
      },
    },
  },
  {
    id: "superstructure",
    tab: "superstructure",
    tourTarget: "superstructure-matrix",
    preferCenter: true,
    copy: {
      pt: {
        title: "Ações do Robô Inteiro",
        whatToFill:
          "Monte as jogadas combinadas do robô (ex.: IDLE, PUXAR, ATIRAR) e escolha o que cada mecanismo faz em cada linha da tabela.",
        whyItMatters:
          "Permite acionar vários mecanismos juntos com um único botão e evita batidas internas (ex.: só empurrar a peça depois que o lançador embalar).",
        whereOnRobot:
          "Pense em cada movimento completo da equipe durante o jogo e se alguma peça pode bater em outra.",
        technicalNote:
          "Gera SuperStructure.java (SuperStructureBase<RobotRequest, RobotState>) com transições allSubsystemsAtGoal() / sensores.",
      },
      en: {
        title: "Whole-Robot Actions",
        whatToFill:
          "Set up combined robot plays (e.g. IDLE, INTAKE, SHOOT) and pick what every mechanism does on each row.",
        whyItMatters:
          "Lets one button coordinate multiple mechanisms together and stops internal crashes (like feeding only after a shooter reaches speed).",
        whereOnRobot:
          "Match your team's full scoring plays and physical clearance between moving parts.",
        technicalNote:
          "Generates SuperStructure.java (SuperStructureBase<RobotRequest, RobotState>) with allSubsystemsAtGoal() / sensor interlocks.",
      },
    },
  },
  {
    id: "controls",
    tab: "controls",
    tourTarget: "controls-editor",
    copy: {
      pt: {
        title: "Botões do Controle Xbox",
        whatToFill:
          "Escolha quais botões ou gatilhos do Piloto (Controle 1) ativam as ações do robô, e quais botões do Operador (Controle 2) controlam um mecanismo direto caso precise.",
        whyItMatters:
          "Organiza a prioridade dos botões: se dois forem apertados juntos, vence o que estiver mais acima na lista, sem travar comandos.",
        whereOnRobot:
          "Na Driver Station (aba USB Devices): deixe o controle do Piloto na Porta 0 e o do Operador na Porta 1, conforme a preferência deles nos treinos.",
        technicalNote:
          "Gera SuperStructureCommands.manageRequests(...) e bindings de RobotRequest / overrides em RobotContainer.java + Pit Card PNG.",
      },
      en: {
        title: "Xbox Controller Buttons",
        whatToFill:
          "Assign Pilot (Controller 1) buttons/triggers to whole-robot actions, and Operator (Controller 2) buttons to move individual mechanisms directly if needed.",
        whyItMatters:
          "Keeps button priority clear: if two buttons are held at once, the higher row wins cleanly with no command conflicts.",
        whereOnRobot:
          "In FRC Driver Station (USB Devices tab): plug Pilot into Port 0 and Operator into Port 1, matching what feels best to your drivers.",
        technicalNote:
          "Generates SuperStructureCommands.manageRequests(...) and RobotRequest / override triggers in RobotContainer.java + Pit Card PNG.",
      },
    },
  },
  {
    id: "zones",
    tab: "arena",
    tourTarget: "arena-zones",
    copy: {
      pt: {
        title: "Áreas da Quadra (Opcional)",
        whatToFill:
          "Se quiser que o robô reduza a velocidade em rampas ou alinhe sozinho ao entrar em alguma área da quadra, desenhe uma área no mapa ou clique em Usar exemplo.",
        whyItMatters:
          "Ajuda o piloto a não tombar em obstáculos e automatiza ações quando o robô entra na zona certa.",
        whereOnRobot:
          "Funciona quando o robô tem tração ativa com giroscópio/câmera para saber onde está na quadra.",
        technicalNote:
          "Gera FieldZones.java com Zone2d, AllianceFlipUtil, modificadores ZoneSuctionModifier/Repulsion e hooks de Drive.",
      },
      en: {
        title: "Field Areas (Optional)",
        whatToFill:
          "If you want the robot to slow down over bumps or auto-align inside specific field regions, draw an area on the map or click Use example.",
        whyItMatters:
          "Helps keep the robot stable over obstacles and automates actions by field location.",
        whereOnRobot:
          "Used when Drivetrain odometry or vision cameras track where the robot is on the field.",
        technicalNote:
          "Generates FieldZones.java with Zone2d, AllianceFlipUtil, ZoneSuctionModifier/Repulsion modifiers, and Drive hooks.",
      },
    },
  },
  {
    id: "autonomous",
    tab: "autonomous",
    tourTarget: "autonomous-editor",
    copy: {
      pt: {
        title: "Modo Autônomo (Opcional)",
        whatToFill:
          "Monte trajetos e ações para os 15 segundos iniciais sem piloto, ou clique em Usar exemplo para visualizar uma rotina pronta andando na simulação.",
        whyItMatters:
          "Cria os arquivos de rota do PathPlanner e deixa a rotina pronta para aparecer na tela da Driver Station.",
        whereOnRobot:
          "Escolha na Driver Station qual posição inicial do robô combina com a estratégia da sua aliança na partida.",
        technicalNote:
          "Gera AutonomousSetup.java com NamedCommands, AutoEngine, AutoBuilder e arquivos .path/.auto/settings.json/navgrid.json.",
      },
      en: {
        title: "Autonomous Mode (Optional)",
        whatToFill:
          "Build paths and actions for the opening autonomous period, or click Use example to preview a simulated routine.",
        whyItMatters:
          "Exports PathPlanner route files and creates a chooser you can select on the Dashboard.",
        whereOnRobot:
          "Pick the starting position that matches your alliance strategy before each match.",
        technicalNote:
          "Generates AutonomousSetup.java with NamedCommands, AutoEngine, AutoBuilder, and .path/.auto/settings.json/navgrid.json files.",
      },
    },
  },
  {
    id: "export-deploy",
    tab: "code",
    tourTarget: "export-actions",
    copy: {
      pt: {
        title: "Baixar ou Enviar ao Robô",
        whatToFill:
          "Confira os arquivos gerados, baixe o pacote .zip para abrir no VS Code da WPILib, ou conecte direto ao robô para compilar e enviar o código.",
        whyItMatters:
          "Verifica antes de enviar se há qualquer erro de porta ou configuração, evitando que o código falhe na pista.",
        whereOnRobot:
          "Ligue o notebook no robô por cabo de rede (Ethernet: 10.TE.AM.2 ou roborio-EQUIPE-frc.local) ou cabo USB da impressora (172.22.11.2) com o robô ligado.",
        technicalNote:
          "Preserva blocos // FIRST-STUDIO:BEGIN custom no sync local e dispara ./gradlew build/deploy via Bridge TCP.",
      },
      en: {
        title: "Download or Send to Robot",
        whatToFill:
          "Review the generated files, download the .zip project for WPILib VS Code, or connect to your robot to build and deploy.",
        whyItMatters:
          "Catches port and configuration mistakes before you send code to the robot.",
        whereOnRobot:
          "Plug your laptop into the roboRIO via Ethernet cable/radio (10.TE.AM.2 or roborio-TEAM-frc.local) or USB cable (172.22.11.2).",
        technicalNote:
          "Preserves // FIRST-STUDIO:BEGIN custom blocks during folder sync and runs ./gradlew build/deploy via TCP Bridge.",
      },
    },
  },
];

export interface BoxRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

function boxIntersectionArea(a: BoxRect, b: BoxRect): number {
  const xOverlap = Math.max(
    0,
    Math.min(a.left + a.width, b.left + b.width) - Math.max(a.left, b.left),
  );
  const yOverlap = Math.max(
    0,
    Math.min(a.top + a.height, b.top + b.height) - Math.max(a.top, b.top),
  );
  return xOverlap * yOverlap;
}

export function computeStrategicCardPlacement(
  cutout: BoxRect | null,
  viewportW: number,
  viewportH: number,
  cardW: number,
  cardH: number,
  preferCenter = false,
): { left: number; top: number } {
  const marginX = 16;
  const minTop = 76;
  const maxBottom = Math.max(minTop + cardH, viewportH - 16);
  const gap = 20;

  const clampPos = (left: number, top: number) => ({
    left: Math.max(
      marginX,
      Math.min(Math.max(marginX, viewportW - marginX - cardW), Math.round(left)),
    ),
    top: Math.max(minTop, Math.min(maxBottom - cardH, Math.round(top))),
  });

  if (!cutout) {
    return clampPos((viewportW - cardW) / 2, (viewportH - cardH) / 2);
  }

  const cx = cutout.left + cutout.width / 2;
  const cy = cutout.top + cutout.height / 2;

  if (preferCenter) {
    return clampPos(cx - cardW / 2, cy - cardH / 2);
  }

  const paddedCutout: BoxRect = {
    left: cutout.left - 8,
    top: cutout.top - 8,
    width: cutout.width + 16,
    height: cutout.height + 16,
  };

  const isCenteredWide =
    Math.abs(cx - viewportW / 2) < 180 && cutout.width > viewportW * 0.34;

  const rawCandidates: { left: number; top: number }[] = isCenteredWide
    ? [
        { left: cx - cardW / 2, top: cutout.top + cutout.height + gap },
        { left: cx - cardW / 2, top: cutout.top - gap - cardH },
        { left: cutout.left + cutout.width + gap, top: cy - cardH / 2 },
        { left: cutout.left - gap - cardW, top: cy - cardH / 2 },
      ]
    : cx <= viewportW * 0.58
      ? [
          { left: cutout.left + cutout.width + gap, top: cy - cardH / 2 },
          { left: cutout.left - gap - cardW, top: cy - cardH / 2 },
          { left: cx - cardW / 2, top: cutout.top + cutout.height + gap },
          { left: cx - cardW / 2, top: cutout.top - gap - cardH },
        ]
      : [
          { left: cutout.left - gap - cardW, top: cy - cardH / 2 },
          { left: cutout.left + cutout.width + gap, top: cy - cardH / 2 },
          { left: cx - cardW / 2, top: cutout.top + cutout.height + gap },
          { left: cx - cardW / 2, top: cutout.top - gap - cardH },
        ];

  let best = clampPos(rawCandidates[0].left, rawCandidates[0].top);
  let bestOverlap = Infinity;

  for (const cand of rawCandidates) {
    const clamped = clampPos(cand.left, cand.top);
    const overlap = boxIntersectionArea(
      { left: clamped.left, top: clamped.top, width: cardW, height: cardH },
      paddedCutout,
    );
    if (overlap === 0) {
      return clamped;
    }
    if (overlap < bestOverlap) {
      bestOverlap = overlap;
      best = clamped;
    }
  }

  if (isCenteredWide) {
    return clampPos(cx - cardW / 2, cy - cardH / 2);
  }

  return best;
}

export const TUTORIAL_EXAMPLE_ZONE_ID = "zone-tutorial-trench";
export const TUTORIAL_EXAMPLE_AUTO_ID = "auto-tutorial-trench";

export function hasAnyUserAutonomous(project: CiprixProject): boolean {
  const a = project.autonomous;
  if (!a) return false;
  return (
    a.enabled ||
    (a.paths?.length ?? 0) > 0 ||
    a.routines.length > 0 ||
    a.namedCommands.length > 0
  );
}

export function buildTutorialZonePreview(project: CiprixProject): FieldZone[] {
  const created = REBUILT_ZONE_PRESETS[0].createZone(
    project.project.fieldLengthMeters,
    project.project.fieldWidthMeters,
  );
  return [{ ...created, id: TUTORIAL_EXAMPLE_ZONE_ID }];
}

export function buildTutorialAutoPreview(project: CiprixProject): AutonomousConfig {
  const tpl =
    REBUILT_AUTO_TEMPLATES.find((t) => t.id === "two-piece-trench") ?? REBUILT_AUTO_TEMPLATES[0];
  const reqs =
    project.superstructure.requests.length > 0
      ? project.superstructure.requests
      : [project.superstructure.initialRequest || "IDLE"];
  const built = tpl.build(
    project.project.fieldLengthMeters,
    project.project.fieldWidthMeters,
    reqs,
  );
  const orderedPaths = [...built.paths].sort((a, b) =>
    a.name === "ThroughTrenchToNeutral" ? -1 : b.name === "ThroughTrenchToNeutral" ? 1 : 0,
  );
  const base = createDefaultAutonomousConfig();
  return {
    ...base,
    enabled: true,
    defaultAutoId: TUTORIAL_EXAMPLE_AUTO_ID,
    namedCommands: built.namedCommands.map((c, idx) => ({ ...c, id: `nc-tutorial-${idx}` })),
    paths: orderedPaths.map((p, idx) => ({ ...p, id: `path-tutorial-${idx}` })),
    routines: [{ ...built.routine, id: TUTORIAL_EXAMPLE_AUTO_ID }],
  };
}

function uniqueCaseInsensitiveName(base: string, usedLower: Set<string>): string {
  if (!usedLower.has(base.toLowerCase())) {
    usedLower.add(base.toLowerCase());
    return base;
  }
  let idx = 2;
  while (usedLower.has(`${base}_${idx}`.toLowerCase())) {
    idx += 1;
  }
  const next = `${base}_${idx}`;
  usedLower.add(next.toLowerCase());
  return next;
}

export function applyTutorialZoneExample(project: CiprixProject): CiprixProject {
  const existing = project.zones ?? [];
  if (existing.some((z) => z.id === TUTORIAL_EXAMPLE_ZONE_ID)) return project;
  const preview = buildTutorialZonePreview(project)[0];
  const usedNames = new Set(existing.map((z) => z.name.toLowerCase()));
  const uniqueName = uniqueCaseInsensitiveName(preview.name, usedNames);
  return {
    ...project,
    zones: [...existing, { ...preview, name: uniqueName }],
  };
}

export function applyTutorialAutoExample(project: CiprixProject): CiprixProject {
  const existingAuto = project.autonomous ?? createDefaultAutonomousConfig();
  if (existingAuto.routines.some((r) => r.id === TUTORIAL_EXAMPLE_AUTO_ID)) {
    return project;
  }
  const preview = buildTutorialAutoPreview(project);

  const usedCmdNames = new Set(existingAuto.namedCommands.map((c) => c.name.trim().toLowerCase()));
  const mergedCmds = [
    ...existingAuto.namedCommands,
    ...preview.namedCommands.filter((c) => !usedCmdNames.has(c.name.trim().toLowerCase())),
  ];

  const existingPaths = existingAuto.paths ?? [];
  const usedPathNames = new Set(existingPaths.map((p) => p.name.toLowerCase()));
  const pathRenameMap = new Map<string, string>();
  const addedPaths = (preview.paths ?? []).map((p) => {
    const nextName = uniqueCaseInsensitiveName(p.name, usedPathNames);
    if (nextName !== p.name) {
      pathRenameMap.set(p.name, nextName);
    }
    return { ...p, name: nextName };
  });

  const usedFileNames = new Set(existingAuto.routines.map((r) => r.fileName.toLowerCase()));
  const previewRoutine = preview.routines[0];
  const nextFileName = uniqueCaseInsensitiveName(previewRoutine.fileName, usedFileNames);
  const nextRoutine = {
    ...previewRoutine,
    fileName: nextFileName,
    steps: previewRoutine.steps?.map((st) =>
      st.kind === "path" && pathRenameMap.has(st.pathName)
        ? { ...st, pathName: pathRenameMap.get(st.pathName)! }
        : st,
    ),
  };

  return {
    ...project,
    autonomous: {
      ...existingAuto,
      enabled: true,
      defaultAutoId: existingAuto.defaultAutoId ?? TUTORIAL_EXAMPLE_AUTO_ID,
      namedCommands: mergedCmds,
      paths: [...existingPaths, ...addedPaths],
      routines: [...existingAuto.routines, nextRoutine],
    },
  };
}

export function resolveStepTourTarget(step: TutorialStep, project: CiprixProject): string {
  if (step.id === "subsystem-hardware" && !project.subsystems.some(isMotorSubsystem)) {
    return step.fallbackTourTarget ?? step.tourTarget;
  }
  return step.tourTarget;
}

export function evaluateTutorialStep(
  stepId: TutorialStepId,
  project: CiprixProject,
  issues: ValidationIssue[],
  locale: Locale = "pt",
): TutorialStepEvaluation {
  const motorSubs = project.subsystems.filter(isMotorSubsystem);
  let blockingIssues: ValidationIssue[] = [];

  switch (stepId) {
    case "project-team":
      blockingIssues = issues.filter((i) => i.severity === "error" && i.tab === "project");
      break;

    case "drivetrain":
      blockingIssues = issues.filter(
        (i) =>
          i.severity === "error" &&
          (i.targetId === "drivetrain" || Boolean(i.path?.startsWith("drivetrain."))),
      );
      break;

    case "subsystem-hardware": {
      if (motorSubs.length === 0) {
        return {
          valid: false,
          blockingReason:
            locale === "pt"
              ? "Adicione pelo menos um mecanismo com motor na barra de Componentes para continuar."
              : "Add at least one motor mechanism from the Components panel to continue.",
          relatedIssues: issues.filter((i) => i.id === "no-subsystems"),
        };
      }
      blockingIssues = issues.filter(
        (i) =>
          i.severity === "error" &&
          i.tab === "subsystems" &&
          i.targetId !== "drivetrain" &&
          !i.path?.includes(".sensors."),
      );
      break;
    }

    case "sensors": {
      if (motorSubs.length === 0) {
        return {
          valid: false,
          blockingReason:
            locale === "pt"
              ? "Adicione pelo menos um mecanismo com motor antes de configurar sensores."
              : "Add at least one motor mechanism before configuring sensors.",
          relatedIssues: [],
        };
      }
      blockingIssues = issues.filter(
        (i) => i.severity === "error" && i.tab === "subsystems" && Boolean(i.path?.includes(".sensors.")),
      );
      break;
    }

    case "fsm-states": {
      if (motorSubs.length === 0 || motorSubs.some((s) => s.fsm.states.length === 0)) {
        return {
          valid: false,
          blockingReason:
            locale === "pt"
              ? "Cada mecanismo precisa ter pelo menos 1 modo configurado."
              : "Each mechanism needs at least 1 mode.",
          relatedIssues: [],
        };
      }
      blockingIssues = issues.filter(
        (i) =>
          i.severity === "error" &&
          i.tab === "fsm" &&
          !i.path?.includes(".fsm.requests.") &&
          !i.path?.includes(".fsm.initialRequest") &&
          !i.path?.includes(".fsm.bindings."),
      );
      break;
    }

    case "fsm-requests": {
      if (motorSubs.length === 0 || motorSubs.some((s) => s.fsm.requests.length === 0)) {
        return {
          valid: false,
          blockingReason:
            locale === "pt"
              ? "Cada mecanismo precisa ter pelo menos 1 ordem na lista."
              : "Each mechanism needs at least 1 order.",
          relatedIssues: [],
        };
      }
      blockingIssues = issues.filter(
        (i) =>
          i.severity === "error" &&
          i.tab === "fsm" &&
          (Boolean(i.path?.includes(".fsm.requests.")) ||
            Boolean(i.path?.includes(".fsm.initialRequest"))),
      );
      break;
    }

    case "fsm-bindings": {
      if (motorSubs.length === 0 || motorSubs.some((s) => s.fsm.bindings.length === 0)) {
        return {
          valid: false,
          blockingReason:
            locale === "pt"
              ? "Conecte cada ordem a um modo na tabela para continuar."
              : "Connect every order to a mode in the table to continue.",
          relatedIssues: [],
        };
      }
      blockingIssues = issues.filter(
        (i) =>
          i.tab === "fsm" &&
          ((i.severity === "error" && Boolean(i.path?.includes(".fsm.bindings."))) ||
            i.id.startsWith("fsm-unbound-req-")),
      );
      break;
    }

    case "superstructure":
      blockingIssues = issues.filter(
        (i) =>
          i.tab === "superstructure" &&
          (i.severity === "error" || i.id.startsWith("super-unbound-")),
      );
      break;

    case "controls":
      blockingIssues = issues.filter((i) => i.severity === "error" && i.tab === "controls");
      break;

    case "zones":
      blockingIssues = issues.filter((i) => i.severity === "error" && i.tab === "arena");
      break;

    case "autonomous":
      blockingIssues = issues.filter((i) => i.severity === "error" && i.tab === "autonomous");
      break;

    case "export-deploy":
      blockingIssues = issues.filter((i) => i.severity === "error");
      break;
  }

  if (blockingIssues.length > 0) {
    return {
      valid: false,
      blockingReason: blockingIssues[0].message,
      relatedIssues: blockingIssues,
    };
  }

  return {
    valid: true,
    blockingReason: null,
    relatedIssues: [],
  };
}

export function clampTutorialStepIndex(index: number): number {
  if (!Number.isFinite(index)) return 0;
  return Math.max(0, Math.min(TUTORIAL_STEPS.length - 1, Math.trunc(index)));
}

export function parseTutorialProgress(raw: string | null): TutorialProgressState {
  if (!raw) return { stepIndex: 0, completed: false, active: false };
  try {
    const parsed = JSON.parse(raw) as Partial<TutorialProgressState> | null;
    if (!parsed || typeof parsed !== "object") {
      return { stepIndex: 0, completed: false, active: false };
    }
    return {
      stepIndex: clampTutorialStepIndex(typeof parsed.stepIndex === "number" ? parsed.stepIndex : 0),
      completed: Boolean(parsed.completed),
      active: Boolean(parsed.active),
    };
  } catch {
    return { stepIndex: 0, completed: false, active: false };
  }
}

export function serializeTutorialProgress(state: TutorialProgressState): string {
  return JSON.stringify({
    stepIndex: clampTutorialStepIndex(state.stepIndex),
    completed: Boolean(state.completed),
    active: Boolean(state.active),
  });
}

export function loadTutorialProgress(): TutorialProgressState {
  if (typeof window === "undefined") {
    return { stepIndex: 0, completed: false, active: false };
  }
  try {
    return parseTutorialProgress(window.localStorage.getItem(TUTORIAL_STORAGE_KEY));
  } catch {
    return { stepIndex: 0, completed: false, active: false };
  }
}

export function saveTutorialProgress(state: TutorialProgressState): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(TUTORIAL_STORAGE_KEY, serializeTutorialProgress(state));
  } catch {
    // Ignore storage quota errors
  }
}
