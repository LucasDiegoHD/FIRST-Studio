# Contexto de Sessão — FIRST Studio

> Documento de retomada atualizado em **2026-12-10** (rodada de UI: ver "Rodada de UI"). Leia este arquivo para ver o histórico completo — **Fases 1 a 7 concluídas** + atualizações pós-Fase 7 (`136929a`, `4e81946`, `2218bb5`, `608d7a2`, `fea3e01`) + polimentos do PathPlanner Visualizer (commit atual).

---

## 1. Resumo e Estado Atual

- **Workspace:** `D:\FIRST Studio`
- **Repositório Git:** `https://github.com/LucasDiegoHD/FIRST-Studio` (branch `main`; último push anterior: `fea3e01`; commits recentes: `4e81946`, `2218bb5`, `608d7a2`, `fea3e01`)
- **Autor / Créditos:** `LucasDiegoHD` (`https://github.com/LucasDiegoHD`)
- **Referência de UI original:** `D:\FGCLib Studio\FGCLibStudio` · Referência PathPlanner: `mjansen4857/pathplanner` (`2025.0`)
- **Alvo FRC:** **Ciprix `2026.3.0`** (WPILib 2026 + AdvantageKit + `@AutoCommandFactory`)
- **Stack:** Next.js `15.5.29`, React `19.1.0`, Tailwind CSS v4, TypeScript `5.8`, Zod `3.24` (`schemaVersion: 2`), JSZip `3.10`, Vitest `3.2.7`, `@xyflow/react` `13.0.3`, `prism-react-renderer` `2.4.1`, Radix UI, `lucide-react`.
- **Verificações mais recentes (2026-12-02):**
  - `.\node_modules\.bin\tsc.cmd --noEmit`: passou (`0` erros).
  - `.\node_modules\.bin\eslint.cmd src scripts`: passou (`0` erros, `0` avisos).
  - `.\node_modules\.bin\vitest.cmd run`: `12` arquivos / `86` testes passando (`phase1`–`phase7`, `generator`, `shortcuts`, `pathplanner-polish`, `drivetrain-presets`, `motor-features`).
  - Zoom/pan, zonas de limite, pontos ligados, prévia/simulação Choreo, lado Vermelho e scan de pasta (OPFS no lugar do `showDirectoryPicker`) testados no Chrome (Playwright). Trackpad e o seletor nativo de pasta não foram testados.
  - Sidebar (`studio-shell.tsx`): ordem Robô, Estados & FSM, Controles, Autônomos, Arena e, depois de uma linha, **Exportar** em botão branco. Item "Configurações" removido; o cartão do projeto no rodapé abre as configurações e mostra "⚙ Configurações do projeto". Atalhos Alt+1…6 seguem a nova ordem (`keyboard-shortcuts.ts`: 3 Controles, 4 Autônomos, 5 Arena).
  - **i18n da interface:** texto visível usa `tr(pt, en)` do `useProject()` (`project-context.tsx`) ou `t(key)` do dicionário `i18n.ts`. Nunca escreva texto fixo em uma língua só. Em arquivos onde `tr` já é variável de transição (`states-view.tsx`, `superstructure-tab.tsx`) use `const { tr: tx } = useProject()`. Funções fora de componentes recebem `tr` por parâmetro e hooks devem listar `tr` nas deps. Mecanismos mostram só o nome do idioma ativo (ex.: "Braço" / "Arm"); nomes usuais (Intake, Indexer, Shooter, Hood, Climber) ficam em inglês nos dois idiomas. Dados salvos no projeto (nomes padrão de zonas, rotinas, estados) não são traduzidos.
  - **TunerConstants:** botão de importação e dica só aparecem para tipos Swerve (`ctre_swerve`, `yagsl`/MAXSwerve, `akit_swerve`).
  - **Cores:** usar tokens do `@theme` em `globals.css` (`bg-void`, `bg-panel`, `bg-surface`, `bg-elevated`, `bg-sunken`, `bg-accent`, `border-hairline`, `border-line-strong`, `text-accent-fg`, `text-fg`…). Nunca `bg-[#0f1624]` hardcoded; cor nova = token novo no `@theme`.
  - **Abas pesadas** (Arena, Autos, Código, Controles, Estados) carregam via `next/dynamic` em `studio-shell.tsx`, com prefetch 1,5 s após abrir; o tutorial reprocura o alvo por até 5 s.
  - **Divisores redimensionáveis** (`src/components/ui/resizable-split.tsx`): Robot Editor, Arena e Autos. Fixado em `react-resizable-panels@^3`; a v4 importa `Activity` do React e quebra o `next build` no Next 15.5.
  - **Aba Código** usa Monaco só leitura (`monaco-code-viewer.tsx`, via `next/dynamic` com `ssr: false`), empacotado localmente (sem CDN, funciona offline); só Java e JSON registrados. As outras abas continuam com o `CodeViewer` (Prism).
  - Telemetria do visualizador: com **Vermelho** ativo mostra `Pose Vermelho (x, y, θ)` espelhada (`dispPt` + `dispAngleRad`, ângulo em `[-180, 180)`); o projeto continua salvando coordenadas do lado Azul.
- **Pendências de verificação em máquina com hardware/JDK/app:**
  - `./gradlew build` do Java gerado e compilação do `bridge/dist/first-studio-bridge.jar` não rodaram localmente (falta JDK 17+ / WPILib 2026 no `PATH`).
  - Deploy real no **roboRIO** via Bridge (`Ethernet`, `USB`, `Wi-Fi`) ainda não testado com hardware real.
  - Abertura direta dos arquivos `.path` / `.auto` / `settings.json` gerados dentro do aplicativo desktop oficial do PathPlanner ainda não testada manualmente.

---

## 2. Task Inteira — Plano Completo (Fases 1 a 7)

> **Progresso geral:** **7 de 7 fases concluídas**. Os 4 polimentos opcionais do PathPlanner Visualizer também foram concluídos (ver "Polimentos do PathPlanner Visualizer").

### ✅ Fase 1 — Base, Validação, Ajuda, Créditos & FSM Modular *(CONCLUÍDA — `f04c9e8`, `2d397b8`, `ba50eb6`, `227d30d`)*
- **Erros precisos por campo:** validador aponta aba, subsistema, estado, caminho do campo e foco/scroll direto ao erro (incluindo correção de limites de exemplo `-0.5` → `0.3`).
- **Catálogo de Dicas (`HELP_CATALOG`):** `<Field>` e `<Hint>` com explicações *o que é*, *por quê importa* e *valor típico* em `pt` e `en` (`src/lib/help/catalog.ts`), com teste automático (`phase1.test.ts`) garantindo zero campos sem ajuda; badges de valores padrão com `<Hint tone="warning" />` âmbar discreto.
- **Créditos & Cabeçalho Java:** página de Créditos no sidebar com perfil de `LucasDiegoHD`, e cabeçalho padrão nos arquivos Java gerados.
- **FSM modular & Controles:** `states-view.tsx` dividido em sub-abas (**Estados**, **Requisições**, **Ligações**), rename atômico com `Ctrl+Z`/`Ctrl+Y`, temas cromáticos por mecanismo, diff ao vivo no `CodeViewer`, atalhos de teclado (`Ctrl+K`, `Ctrl+D`, `Delete`), **Pit Card PNG** (`controls-tab.tsx`), botões `leftStick`/`rightStick` (`L3`/`R3`) e slider de limiar `%` (`0.05`–`1.0`) para gatilhos analógicos `LT`/`RT`.

### ✅ Fase 2 — Schema v2, Hardware, Ações Múltiplas, LEDs, Rumble & Sensores *(CONCLUÍDA — `f61fd6c`, `5805d0c`)*
- **Schema v2 & Migração (`src/lib/schema/migrations.ts`):** migra projetos `schemaVersion: 1` (`onEnter`/`onUpdate`) para `schemaVersion: 2` (`actions[]` tipadas por estado + `regularTime`).
- **Multi-ação por Estado:** um estado pode combinar ações de motor (`stop`, `percentOutput`, `velocityRpm`, `positionDeg/Rot`, `smartPositionDeg/Rot`), `leds`, `log`/`PersistentAlert` e `rumble`.
- **LEDs (`LedArbiter`):** tipo de subsistema `"leds"` suportando `AddressableLED` (porta PWM) e CTRE `CANdle` (ID CAN/bus), padrões `SOLID`, `BLINK`, `BREATHE`, `RAINBOW`, `PROGRESS_BAR`, `ALLIANCE` + efeitos globais por `RobotState` na `SuperStructure`.
- **Rumble sem Conflito (`RumbleArbiter`):** padrões `VibrateXboxController` (`continuous`, `pulses`, `zigZag`, `rampUp`, `lightConfirm`, `heavyWarning`), prévia visual + Gamepad API do Chrome, e validador detectando empate de prioridade entre estados simultâneos ou duração > `regularTime`.
- **Sensores de Presença (`src/lib/generator/sensors.ts`):** `sensors[]` por subsistema com tipos **DIO**, **CTRE CANrange** e **LaserCAN** (adicionando `libgrapplefrc2026.json` sob demanda). Gerados em `Inputs` (AutoLog + simulação), usados em transições locais, `SuperStructure`, e automações da fila do piloto (`whileTrue`, `onTrue`, `whileFalse`, `onFalse`).
- **Árvore de Exportação (`code-tab.tsx`):** painel lateral ampliado (`w-80`) e compactação de pastas com filho único (estilo VS Code/IntelliJ).

### ✅ Fase 3 — Pasta Local e Envio Direto ao Robô *(CONCLUÍDA — `929164c`, `8867590`)*
- **3.1 Pasta local (`src/lib/local-folder/`):**
  - Integração com File System Access API (`showDirectoryPicker`) no Chrome/Edge (escondida graciosamente em browsers sem suporte, mantendo `.zip`).
  - Handle persistido no IndexedDB, abertura de `ciprix-project.json`, plano de sincronização (`sync-plan.ts`) com diff por arquivo.
  - Manifesto `.firststudio/manifest.json` com hash SHA-256 para avisar antes de sobrescrever edições manuais da equipe.
  - Preservação automática de blocos `// FIRST-STUDIO:BEGIN custom <nome>` … `// FIRST-STUDIO:END` do disco durante toda regeneração.
- **3.2 FIRST Studio Bridge (`bridge/` + `/api/bridge` + UI):**
  - Rota local embutida `/api/bridge/[...slug]` (`src/lib/bridge/local-server.ts`, restrita a loopback `localhost`/`127.0.0.1` e bloqueada em cloud) + servidor Java standalone (`bridge/src/org/firststudio/bridge/FirstStudioBridge.java`) com código de pareamento e `Access-Control-Allow-Private-Network`.
  - Sonda TCP nas portas `22` (SSH), `80` (Web) e `5810` (NT4) em `10.TE.AM.2`, `roborio-TEAM-frc.local`/`.lan`/`.frc-field.local` (classificando `169.254.x.x` de cabo Ethernet direto e `10.x.x.x` como `ethernet`), `172.22.11.2` (`usb`) e IP manual opcional, mais lista de interfaces de rede do PC para diagnóstico.
  - Executa `gradlew build` / `deploy` / `simulateJava` com streaming SSE, fallback em `~/FIRSTStudio/<projeto>`, aviso quando `teamNumber <= 0` e sync garantido antes do Gradle.
  - **Topbar (`studio-shell.tsx`):** botão dinâmico no lugar do antigo botão de `.zip` — mostra **"Enviar código"** quando o Bridge detecta roboRIO conectado e **"Robô não conectado"** quando offline (mantendo exportação `.zip` na aba **Exportar**).

### ✅ Fase 4 — Drivetrain & Visão *(CONCLUÍDA — `bd60c5d`)*
- **Schema & Presets (`src/lib/schema/ciprix-project.ts`, `src/lib/presets/drivetrain.ts`):** bloco opcional `project.drivetrain` separado de `subsystems[]`, com presets rápidos (`SDS MK4i L2`, `REV MAXSwerve`, `KitBot Tank`, `Mecanum`).
- **Importador Phoenix Tuner X (`src/lib/drivetrain/tuner-parser.ts`):** `parseTunerConstantsJava()` extrai IDs CAN de drive/steer/encoder, `encoderOffsetRot`, `kDriveGearRatio`, `kSteerGearRatio`, `kWheelRadius`, `kPigeonId`, `kCANBus`, `kSpeedAt12Volts` e inversão lateral (`kInvertLeftSide`/`kInvertRightSide`).
- **Gerador (`src/lib/generator/drivetrain/index.ts` & `src/lib/generator/core/robot-files.ts`):**
  - 5 bases: `ctre_swerve`, `yagsl` (emite JSONs em `src/main/deploy/swerve/`), `akit_swerve`, `differential` e `mecanum`.
  - Todas geram `subsystems/drive/Drive.java` implementando `org.ciprix.util.drivetrain.DriveContext` e `DriveAccelerationLimits`, logando `Drive/Pose` e `Drive/ChassisSpeeds` via AdvantageKit, com suporte a **Pigeon 2**, **NavX**, **ADIS16470**.
  - Integra assistentes do Ciprix: `ThrottleMapModifier`, `HeadingStickRotation`, `PIDRotation`, `DriveAccelerationLimits`.
  - Vendordeps FRC 2026 reais baixadas em `public/skeleton/vendordeps/`: `Studica-2026.0.0.json`, `yagsl-2026.4.1.json`, `ReduxLib.json`, `ThriftyLib.json` (além de `REVLib.json`, `Phoenix6-26.3.0.json`, etc.).
  - **Visão AprilTag opcional:** `AprilTagVision` + `VisionIOLimelight` + `VisionFilter` com `AprilTagFields.k2026RebuiltWelded` (e `new VisionIO() {}` no modo `REPLAY`) ligados automaticamente no `RobotContainer.java`, junto com sticks de direção, `zeroHeading` e `toggleFieldOriented`.
- **UI & Validação:** `DrivetrainPanel` (`src/components/studio/drivetrain-panel.tsx`), card/preview no `robot-flow-view.tsx`, card de sticks/botões no `controls-tab.tsx`, validação de colisões CAN e botões em `validator.ts`, e `HELP_CATALOG` completo em `catalog.ts`.

---

### ✅ Fase 5 — Zonas na Arena & Polimentos de UI *(CONCLUÍDA — `255a6fc` + atualizações)*
- **Editor Blueprint REBUILT 2026 (`src/components/studio/arena-tab.tsx`, `src/lib/arena/rebuilt-2026.ts`):** campo `16,54 m × 8,07 m` em metros WPILib com marcos REBUILT 2026 (Trenches, Bumps, Hubs octogonais, Towers, Depots, Outposts, Neutral Zone FUEL), ferramentas retângulo, círculo, polígono (com **fechamento magnético** a `0,55 m`), snap `0,05 m`, imagem de fundo opcional e presets REBUILT prontos.
- **5 Tipos de Zona & Gerador Java (`src/lib/generator/zones/index.ts`):** `trigger`, `suction` (`ZoneSuctionModifier`), `repulsion` (`ZoneRepulsionModifier`), `speedLimit` e `forbidden` (`ZoneRepulsionModifier` + `PersistentAlert`), espelhamento via `AllianceFlipUtil`, `FieldZones.java` + regras de zona na fila do piloto e `SuperStructure`.
- **Simulador Contínuo 60 FPS na Arena:** clique para dirigir (`driveTarget`), patrulha automática **`Testar Zonas`**, física contínua nas zonas (`speedLimit`, `suction`, `repulsion`, `forbidden`), painel **Telemetria ao Vivo · Zonas**, toolbar fixa sem pulo de layout e overlay flutuante para `PersistentAlert`.
- **Compactação & FSM Interativa:** UI enxuta de Drivetrain e construtor interativo de FSM na aba Estados & SuperStructure.

---

### ✅ Fase 6 — Autônomos, PathPlanner Visualizer & Choreo *(CONCLUÍDA — commit atual)*
- **`AutoBuilder`, `LocalADStarAK` & `PathplannerLib.json`:** `Drive.java` (`src/lib/generator/drivetrain/index.ts`) gera `AutoBuilder.configure(...)` nas 5 bases, `resetPose`, `driveRobotRelative` e `Pathfinding.setPathfinder(new LocalADStarAK())`.
- **`AutonomousSetup.java`, `settings.json`, `.auto` & `.path` `"2025.0"` (`src/lib/generator/autonomous/index.ts`):** registra `NamedCommands` ligados à `SuperStructureCommands.autoRequest(...)`, configura `AutoEngine` (`1–5` slots), suporta `PathPlannerAuto` e `ChoreoAuto`, além de gerar `deploy/pathplanner/settings.json`, `autos/*.auto` e `paths/*.path` (`version: "2025.0"`).
- **Motor Bézier & Trajetória PathPlanner (`src/lib/autonomous/pathplanner-engine.ts`):** port do `mjansen4857/pathplanner` com splines cúbicas C¹, perfilamento por curvatura e aceleração/desaceleração, interpolação cosseno da rotação holonômica, ângulos dos 4 módulos swerve, escala térmica de velocidade (`red → orange → yellow → green`) e detecção de saltos `>= 0,25 m` entre caminhos (`AutoPathBreak`).
- **PathPlanner Visualizer & Templates (`src/components/studio/autonomous-tab.tsx`, `src/components/studio/rebuilt-field-svg.tsx`, `src/lib/autonomous/templates.ts`, `src/lib/autonomous/pathplanner-parser.ts`):** 3 modos (`Trajetos`, `Rotinas`, `Config & Código`), árvore retrátil no painel direito, seekbar animado `60 FPS` (`0.5× / 1× / 2×`), 4 modelos **REBUILT 2026**, leitura de pasta conectada e importação `.path` / `.auto` / `.traj`.

---

### ✅ Fase 7 — Modo Tutorial *(CONCLUÍDA — sessão atual)*
- **Roteiro & Validação (`src/lib/tutorial/steps.ts`):** 12 etapas guiadas (`project-team` → `drivetrain` → `subsystem-hardware` → `sensors` → `fsm-states` → `fsm-requests` → `fsm-bindings` → `superstructure` → `controls` → `zones` → `autonomous` → `export-deploy`) em `pt` e `en`, com *1. O que preencher*, *2. Por que isso importa* e *3. De onde tirar no robô*, bloqueio de avanço pelo validador da Fase 1 e persistência em `localStorage`.
- **Spotlight & Popover (`src/components/studio/tutorial-overlay.tsx`, `studio-shell.tsx`):** botão **Tutorial** no topo, máscara SVG spotlight sem bloquear interação nos campos destacados, `Popover` do `@radix-ui/react-popover` já instalado e alvos `data-tour` em todas as abas e no diálogo de projeto (`modal={!tutorialActive}`).
- **Polimentos de Autônomos aplicados (sessão atual):**
  - **Mira Contínua (`pointTowardsZones`):** suporte completo no schema (`PathPointTowardsZoneSchema`), parser/gerador PathPlanner `"2025.0"`, motor (`aimAtZone` + inversão em `reversePathDoc`) e editor SVG interativo (botão `+ Hub`, alvo arrastável no campo, raios tracejados e controles de faixa + offset `0°/180°`).
  - **Event Markers + `RobotRequest`:** seleção direta de `RobotRequest` da SuperStructure no card do marcador (auto-registrado em `AutonomousSetup.java`), suporte a marcadores em trecho (`endWaypointRelativePos`) e badges no canvas.
  - **Chassi & Rotação Inicial/Final:** quadrado completo do robô com seta e manopla arrastável de ângulo no início (`idealStartingState.rotation`) e no **fim da trajetória** (`goalEndState.rotation`).
  - **Rotas AD* em Tempo Real (`LocalADStarAK` + `navgrid.json`):** geração de `navgrid.json` (Hubs, Towers e zonas proibidas), métodos `pathfindToFieldPose` / `pathfindThenFollow` em `Drive.java`, `AutoBuilder` sob demanda e mapeamento direto por botão Xbox (`pilot` / `copilot`) com `RobotRequest` opcional ao chegar (`src/components/studio/controls-tab.tsx`).
  - **Ímã de Borda (`type: "magnet"`):** atração baseada nos limites físicos do bumper (`any`/`front`/`back`/`left`/`right`) via `Polygon2d.getClosestPoint` e `TranslationModifier.fieldToDriver` em `FieldZones.java`, presets REBUILT 2026 (`OUTPOST_MAGNET`, `HUB_MAGNET`) e botão opcional de ativação no `RobotContainer.java` (`src/components/studio/arena-tab.tsx`).
  - **Modo Anti-Tipping Ciprix (`AntiTippingAccel` & `AntiTipping`):** desligado por padrão com recomendação explícita de programar e testar o robô primeiro, leitura 3D/aceleração nos `GyroIO`s e integração reativa/preventiva em `Drive.java` (`src/components/studio/drivetrain-panel.tsx`).
- **Polimentos opcionais do PathPlanner Visualizer:** ✅ concluídos em 2026-11-29 (ver seção abaixo).

---

### ✅ Atualizações Pós-Fase 7 (2026-11-28)
- **Grade de exclusão AD* (`navgrid.json` — `4e81946`):** opções `blockTrenches`, `blockBumps` e pintura manual (`blockedCells` / `clearedCells`).
- **Botão Shift de Inverter Subsistemas (`4e81946`):** `controls.subsystemInvert` + `invertedRequest` nos overrides do copiloto (auto-criando `REVERSE` para shooter).
- **Padronização `*IOHardware.java` + `*IOSim.java` & IMU Opcional no Tank (`4e81946`):** exatamente duas implementações de IO por subsistema/drivetrain e `gyro.type = "none"` permitido em `differential`.
- **15 Controladores CAN/PWM & `BasicMotorIO` vs `MotorIO` avançado (`4e81946`, `2218bb5`):** 5 CAN closed-loop (`advanced.MotorIO` / `MotorConfig`) e 10 open-loop (`victorspx`, `sparkmax_brushed`, `talonsrx_basic` + 7 `pwm_*` usando `basic.BasicMotorIO` / `BasicMotorConfig`).
- **Conexão Ethernet/USB ao roboRIO & Bridge Local Embutido (`608d7a2`):** rota `/api/bridge/[...slug]` (`src/lib/bridge/local-server.ts`) + correção do `FirstStudioBridge.java` trocando `InetAddress.isReachable` por sonda TCP (`22`, `80`, `5810`), suporte a cabo direto `169.254.x.x`, IP manual, diagnóstico de interfaces do PC, atalho de equipe e sync garantido antes de `gradlew`.
- **Início Limpo & Tutorial Simplificado para Leigos (`608d7a2`):** `ProjectProvider` e `Novo projeto` iniciam em `createBlankPreset()` (`isUntouchedDefaultSkeleton` limpa `skeleton` intocado antigo), bloco `Tração` só aparece em `"Seu Robô"` quando ativo, e os 12 passos de `TUTORIAL_STEPS` + paleta/rótulos foram reescritos sem jargões de código.
- **Rodada 2 de Ajustes — Bloco 1 (UI, Dicas, Drivetrain CTRE, Bridge & Ajustes Finos — commit atual):**
  - Link `"Página Inicial"` movido para o topo do sidebar (`studio-shell.tsx`), `devIndicators: false` em `next.config.ts` e `"Projeto em Branco"` em 1º nos menus de template.
  - Tutorial ganhou `<details>` `"Ver detalhes técnicos"` em todas as 12 etapas e oferta de backup `.json` antes de zerar no Passo 1; remoção da caixa estática `Interface Ciprix` em `robot-flow-view.tsx`.
  - Dicas ao parar o mouse (`600 ms` no `providers.tsx`, sem ícones `?` em desktop com `[@media(hover:hover)]`, novo componente `<WithHint>` e chave `"Mostrar dicas ao parar o mouse"` em Configurações).
  - Compatibilidade por base (`DRIVETRAIN_COMPAT` + `coerceDrivetrainHardware` no schema/validador/`DrivetrainPanel`) e geração real de `TalonFXS` (`Minion_JST` / `CommutationConfigs`) no `ctre_swerve`.
  - Bloco comentado com 3 construtores alternativos da mesma família (`MotorIO` ou `BasicMotorIO`) em `*IOHardware.java`, sugestão automática de pares semânticos + badge `"Sem par de inversão"` + `Logger.recordOutput("Controls/InvertActive", ...)` no botão de inverter subsistemas, e diagnóstico `✓ / ✗` por endereço + IP descoberto no log do Bridge.
- **Rodada 2 de Ajustes — Bloco 2 (Zonas de Gatilho, Arena × Autônomos, Ímã de Borda, Mira Contínua & Event Markers — commit atual):**
  - **Zonas de gatilho na Arena:** seção **"O que esta zona faz"** em zonas `trigger` gravando direto em `pilotPriority`, `superstructure.transitions` e `FieldZone.effects` (`subsystemRequest`, `leds`, `rumble`, `log` com filtros `modeFilter`, `allianceFilter` e `sensorCondition`), gera `Trigger` em `RobotContainer.java`, valida zonas vazias (`zone-trigger-empty-*`) / conflitos sobrepostos (`zone-overlap-conflict-*`), pulsa halo `⚡ ação` no simulador e inclui botão **Rodar Auto** na Arena.
  - **Geometria compartilhada & Integração Arena × Autônomos (`src/lib/arena/magnet.ts`):** `snapWaypointToFieldEdges` encosta o para-choque dentro de `0,15 m` deixando `2 cm` de folga e alinhando ângulos em até `10°` (`Alt` solta; destaque amarelo na UI); `detectTrajectoryCollisions` + camada `Zonas` alertam cruzamento de zonas `forbidden` e obstáculos REBUILT.
  - **Mira no auto inteiro (`AutoRoutine.aimTarget`) & Event Markers:** mira contínua por passos em chassis holonômicos (oculta em Tank) gerando `PPHolonomicDriveController.overrideRotationFeedback` + `AllianceFlipUtil` + `clearRotationFeedbackOverride` em `AutonomousSetup.java` e prévia tracejada; Event Markers criados direto por `RobotRequest`, `autoZoneRequest` com `Commands.startEnd` restaurando estado ao sair de trechos e erro `auto-marker-cmd-conflict-*` no validador.

### ✅ Polimentos do PathPlanner Visualizer (2026-11-29 — commit atual)
Feitos nesta ordem, todos em `src/components/studio/autonomous-tab.tsx` + camada de dados:
1. **Zoom/pan no SVG:** roda do mouse dá zoom no ponto do cursor (listener nativo `passive: false`, de `1×` até `8×`); botão do meio ou direito arrasta o campo; botão `N× · Ver tudo` na toolbar volta ao campo inteiro. Estado `zoomBox` (`null` = campo inteiro) e o `viewBox` é calculado dele. `toFieldPoint` continua certo porque usa `getScreenCTM()`.
2. **`linkedName` entre waypoints:** `syncLinkedWaypoints()` em `pathplanner-engine.ts` roda dentro de `updateActivePath`, então qualquer edição (arrastar, X/Y digitado, ímã) move os waypoints com o mesmo nome em todos os outros trajetos, levando as alças junto. Campo "Ponto ligado" (com `datalist` dos nomes existentes) no waypoint selecionado. Entrar num nome que já existe encaixa este ponto na posição do link, para os outros não pularem. Anel tracejado verde-água no canvas.
3. **`constraintZones`:** `PathConstraintZoneSchema` no schema, parser e gerador `.path` `"2025.0"` (`nominalVoltage: 12`, `unlimited: false`), espelhado em `reversePathDoc`. O motor limita velocidade e aceleração por amostra dentro de `[min, max]` (a última zona vence). Seção "Zonas de Limite" com nome, faixa De/Até, Vel e Accel; faixa laranja no canvas. Limites angulares da zona são exportados, mas **não** simulados (comentário `shortcut:` no motor).
4. **Prévia Choreo `.traj`:** `parseChoreoTrajSamples()` lê `trajectory.samples` (Choreo 2025+) ou `samples`/`timestamp` (formato antigo) e reduz para até `240` pontos. Salvo em `AutoRoutine.previewSamples` na importação manual e no scan da pasta (`fs-access.ts`). Linha magenta com início/fim e duração no modo Rotinas quando a rotina Choreo está selecionada. Reimportar um `.traj` existente atualiza a prévia. `choreoSamplesToTrajectory()` transforma as amostras num segmento do `simulateAutoRoutine`, então a barra de tempo mostra a duração real, o **Simular** anima o robô e a detecção de colisão vale para Choreo também. O rótulo `Choreo · N s` tem contorno escuro para ler por cima do campo.
- **Teste no navegador (2026-11-29):** `playwright-core` em `D:\.tmp\pw` (fora do projeto, usa o Chrome instalado via `channel: "chrome"`) contra o `next dev` na porta 3000. Os 4 polimentos foram verificados sem erros de JS.
- **Testes:** `src/lib/__tests__/pathplanner-polish.test.ts` (limite de velocidade + ida e volta `.path` + inversão, sync de links, parser Choreo novo e antigo + downsample).

### ✅ Motores & Correções (2026-12-02)
- **Vários motores por subsistema:** `motor.follower` virou `motor.followers[]` (até `MAX_FOLLOWERS = 7`, só CAN). O `z.preprocess` em `MotorConfigSchema` migra projetos antigos sozinho. Com 1 seguidor o Java mantém `FOLLOWER_ID` / `follower`; com 2 ou mais vira `FOLLOWER_1_ID` / `follower1`… O sim usa `DCMotor.xxx(n+1)` e `.withFollowers(n)`. O editor "Motores no subsistema" fica na parte básica do Robot Editor (fora de "Configurações avançadas") e escolhe ID livre com `collectUsedCanIds`.
- **Opções do `MotorConfig` / `BasicMotorConfig` do Ciprix:** `supplyCurrentLimit`, `temperatureWarning`, `nominalVoltage`, `outputRange`, `powerPriority` e `openLoopRamp` (todos os motores); `withStallDetection` (só avisar), `withStallReversal`, `withFreeSpinDetection`, `withCurrentWarning(A, ciclos)` e `closedLoopRamp` (só closed-loop). Só entram no Java quando diferentes do padrão do Ciprix. Novos gatilhos de FSM: `motorProblem` (`inputs.motorInputs.hasProblem`) e `freeSpinning`. Não expostos: `stallVelocityThreshold` (sem setter fluente), tolerâncias de posição/velocidade (continuam fixas por tipo), CANcoder remoto e `LockedMotorDetector` (o `MotorHealth` já cobre).
- **Campos numéricos:** `useNumberDraft` em `src/components/ui/input.tsx` (usado por `Input` e `UnitInput`) deixa apagar o campo antes de digitar. Corrigiu o ID do líder do Tank (2 → Backspace → 7 virava 27).
- **Anti-Tipping:** `supportsAntiTipping(dt)` (não Tank e com IMU) esconde o bloco na UI e o gerador ignora em projetos antigos. Os avisos `dt-antitip-*` saíram do validador.
- **Apagar subsistema:** `removeSubsystemFromProject` (`skeleton.ts`) também remove os estados/requests da SuperStructure em que só ele agia, os botões do piloto para eles, transições e condições nos sensores dele e os overrides do copiloto.

---

### ✅ Rodada de UI (2026-12-10)
- **Tração:** `DrivetrainPickerDialog` (`drivetrain-picker-dialog.tsx`) abre ao clicar/soltar "Tração" na paleta ou no botão do estado vazio do Editor do Robô quando ainda não há drivetrain (5 bases + presets). `removeDrivetrain()` em `project-context.tsx` apaga de verdade (config padrão `enabled:false`, `driveContextStub:true`, tira seleção); usada pela lixeira do `DrivetrainPanel` e por Backspace/Delete em `studio-shell.tsx`, que também deixou de cair no 1º subsistema com a Tração selecionada. Sem confirmação (toast + `Ctrl+Z`).
- **Editor do Robô:** canvas "Seu Robô" com altura adaptativa (230–440px), presets da Tração num `<details>` recolhido, cabeçalho do painel em uma linha (título pode truncar).
- **Estados & FSM:** lista de estados em chips compactos, fontes ≥ 11px, `fitView` com padding `"8%"` e `maxZoom` 1.6 (padding numérico era ignorado e cortava nós), card do diagrama com altura limitada (480–620px). Estado vazio tem botão "Ir para o Editor do Robô".
- **Controles:** Xbox maior com callouts legíveis, cards Tração / Inverter / Rotas AD* recolhíveis, "+ E" virou "+ Condição", estado vazio com passos. **O redesenho realista do controle (corpo carbono, D-pad chanfrado) foi rejeitado por fugir da identidade visual: `xbox-svg.tsx` voltou à versão do commit `d1c538d`. Não refazer sem pedir.**
- **Autônomos / Arena:** um único aviso âmbar em Autônomos; rótulos do campo SVG ~0.24–0.28 e `ResizableSplit` da Arena em 72/28; painel "Modelos 2026" sem corte.
- **Teste de UI:** Playwright em `D:\.tmp\pw` (`full.mjs` carrega Competition + Swerve CTRE e fotografa Alt+1…6 em `shots/`). Dev server em `:3000`.
- **Pendências de UI (não verificadas):** telas < 1600px (ex.: 1366×768), Hood/Indexer no Estados & FSM, subsistema com muitos estados, modo toMermaid, Autônomos em Rotinas/Grade AD*/Config & Código, aba Operador/Copiloto, vista Fluxo SuperStructure. Diagrama FSM fica em zoom ~0,8 com poucos estados.

---

## 3. Mapa de Arquivos Principais (Pós-Fase 6)

| Área | Caminho |
| --- | --- |
| Schema & Migrações | `src/lib/schema/ciprix-project.ts`, `src/lib/schema/migrations.ts` |
| Presets | `src/lib/presets/skeleton.ts`, `src/lib/presets/drivetrain.ts` |
| Validador & Catálogo de Ajuda | `src/lib/validator.ts`, `src/lib/help/catalog.ts`, `src/lib/i18n.ts` |
| Modo Tutorial (Fase 7) | `src/lib/tutorial/steps.ts`, `src/components/studio/tutorial-overlay.tsx` |
| Arena 2026 REBUILT & Autônomos | `src/lib/arena/rebuilt-2026.ts`, `src/lib/arena/magnet.ts`, `src/lib/autonomous/pathplanner-engine.ts`, `src/lib/autonomous/pathplanner-parser.ts`, `src/lib/autonomous/templates.ts` |
| Parser Tuner X | `src/lib/drivetrain/tuner-parser.ts` |
| Geradores Java & JSON | `src/lib/generator/index.ts`, `src/lib/generator/core/robot-files.ts`, `src/lib/generator/drivetrain/index.ts`, `src/lib/generator/zones/index.ts`, `src/lib/generator/autonomous/index.ts`, `src/lib/generator/subsystems/roller.ts`, `src/lib/generator/sensors.ts`, `src/lib/generator/leds/index.ts` |
| Pasta Local (Fase 3.1) | `src/lib/local-folder/` (`handle`, `sync-plan.ts`, `manifest`, `custom` blocks) |
| Bridge Client & Server (Fase 3.2) | `src/lib/bridge/client.ts`, `src/lib/bridge/local-server.ts`, `src/app/api/bridge/[...slug]/route.ts`, `src/components/studio/bridge-deploy-panel.tsx`, `bridge/` |
| UI Principal do Studio | `src/components/studio/studio-shell.tsx`, `robot-flow-view.tsx`, `drivetrain-panel.tsx`, `states-view.tsx`, `superstructure-tab.tsx`, `arena-tab.tsx`, `autonomous-tab.tsx`, `rebuilt-field-svg.tsx`, `controls-tab.tsx`, `code-tab.tsx` |
| Vendordeps 2026 | `public/skeleton/vendordeps/` (inclui `PathplannerLib.json`) |
| Testes Vitest | `src/lib/__tests__/` (`phase1`–`phase7`, `generator`, `shortcuts`, `pathplanner-polish`) |

---

## 4. Regras Críticas do Ambiente & Pegadinhas Já Resolvidas

- **Espaço crítico no drive `C:`:** sempre redirecionar temporários e cache para `D:` e evitar `npx` (chamar `.\node_modules\.bin\next.cmd` direto):
  ```powershell
  $env:TEMP = "D:\.tmp"
  $env:TMP = "D:\.tmp"
  $env:npm_config_cache = "D:\.npm-cache"
  $env:NEXT_TELEMETRY_DISABLED = "1"
  ```
- **Windows PowerShell 5.1:** não aceita `&&`; usar quebras de linha com `if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }`.
- **GitHub push (`.github/workflows/ci.yml`):** token `gh` local não tem escopo `workflow`; sempre fazer `commit` **e `git push origin main`** após concluir mudanças, excluindo `.github` do stage:
  ```powershell
  git add -A -- ":!.github/workflows/ci.yml" ":!.github"
  ```
- **Regra do teste `phase1.test.ts` (`HELP_CATALOG`):** todo `<Field path="...">` e `<WithHint hintKey="...">` nos componentes precisa existir em `src/lib/help/catalog.ts` (`pt` e `en`) ou casar com `normalizeFieldPath()`. O scanner estático converte `${...}` em `*` e expande `${gain}` para todos de `["kP", "kI", "kD", "kS", "kV", "kA", "kG"]` — então **nunca** use variável como base dentro de `path={\`${base}.campo\`}` e prefira `<Field path="autonomous.translationPid.kP">` explícito em blocos PID sem feedforward (`kS`/`kV`/`kA`/`kG`).
- **APIs exatas do Ciprix `2026.3.0`:** ao iniciar as Fases 5 e 6, inspecionar os fontes/assinaturas reais do Ciprix (`D:\.tmp\ciprix-sources.jar` se ainda existir, ou pacote WPILib/Gradle cache) antes de gerar código Java (`Zone2d`, `AllianceFlipUtil`, `AutoEngine`, `LoggedSequentialDashboardChooser`, `LocalADStarAK`, `ChoreoAuto`).
- **Next dev vs Next build:** encerrar qualquer `next dev --port 3000` antes de rodar `npm run build` para evitar lock em `.next`.
- **Preferência de comunicação:** responder em português curto e direto (`ponytail` + `caveman`), com links clicáveis `file:///`.
