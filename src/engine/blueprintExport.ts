import { AssetStatus } from './AssetStore';
import { SCENES, TOTAL_DURATION } from './songMap';
import { RealismCheckResult } from './realismChecker';

export interface BlueprintJsonPayload {
  title: string;
  generatedAtIso: string;
  bpm: number;
  totalDurationSec: number;
  totalScenes: number;
  scenes: { id: number; title: string }[];
  realismRules: string[];
  latestRealismCheck: RealismCheckResult | null;
  assetStatusSummary: {
    heroModelName: string | null;
    lottyModelName: string | null;
    skyCount: number;
    skylineCount: number;
    pbrCount: number;
    infraGlbCount: number;
    empireStudioReady: boolean;
    failedCount: number;
  };
}

export function buildProjectBlueprintPayload(
  status: AssetStatus | null,
  checkerResult: RealismCheckResult | null,
): BlueprintJsonPayload {
  return {
    title: 'RAINDROPS IN THE NIGHT — Production Blueprint',
    generatedAtIso: new Date().toISOString(),
    bpm: 99,
    totalDurationSec: TOTAL_DURATION,
    totalScenes: SCENES.length,
    scenes: SCENES.map((s) => ({ id: s.id, title: s.title })),
    realismRules: [
      'Zero purple/pink/magenta/violet lights, fog, skyboxes, or flat slabs anywhere',
      'EMPIRE 3D (Scene 26) loads empire-logo-3d.glb (or contour-traced 2048px mask/alpha) centered with full smooth 360-degree 3D rotation in #000000 black studio lighting',
      'Scene 24 signs (lottydarko, Directed by Jolaade Adeleye, Raindrops in the Night) & Scene 27 (TAKE THE STAIRS) render crisp red dot-matrix "Graduate" basketball scoreboard LEDs',
      'Scene 24 runs ONE 7-car MetroExpressTrain (-Z) inside an extended enclosed dark & dimly lit subway tunnel with scattered light seeping through train & wall cracks and an angled side-mounted chase shot, then enters through a dark apartment window into the Eye Room',
      'Buildings use world-unit upright UVs (rotation=0) with dark matte roof caps and grounded floor contact',
      'Realism Checker runs on load, scene switch, asset updates, and key C (SceneGraph Box3 verification)',
    ],
    latestRealismCheck: checkerResult,
    assetStatusSummary: {
      heroModelName: status?.heroModelName ?? null,
      lottyModelName: status?.lottyModelName ?? null,
      skyCount: status?.skyCount ?? 0,
      skylineCount: status?.skylineCount ?? 0,
      pbrCount: status?.pbrCount ?? 0,
      infraGlbCount: status?.infraGlbCount ?? 0,
      empireStudioReady: status?.empireStudioReady ?? false,
      failedCount: status?.failedFiles.length ?? 0,
    },
  };
}

export function buildProjectBlueprintMarkdown(
  status: AssetStatus | null,
  checkerResult: RealismCheckResult | null,
): string {
  const payload = buildProjectBlueprintPayload(status, checkerResult);
  const lines: string[] = [
    `# ${payload.title}`,
    ``,
    `- **Tempo**: ${payload.bpm} BPM`,
    `- **Master Duration**: ${payload.totalDurationSec.toFixed(2)}s`,
    `- **Scenes**: ${payload.totalScenes} interactive Three.js rooms`,
    `- **Generated**: ${payload.generatedAtIso}`,
    ``,
    `## Realism Architecture & Inspector Rules`,
    ...payload.realismRules.map((r) => `- ${r}`),
    ``,
    `## Scene Directory (1–${payload.totalScenes})`,
    ...payload.scenes.map((s) => `- **${s.id}.** ${s.title}`),
    ``,
    `## Latest Live Realism Check`,
    checkerResult
      ? `- **Status**: ${checkerResult.passed ? 'PASS' : 'FAIL'} (${checkerResult.problems.length} problems) — Scene ${checkerResult.sceneId}`
      : `- Not yet executed`,
    ...(checkerResult?.problems.map((p) => `  - [FAIL] ${p.objectName} (${p.code}) — ${p.whatIsWrong} — ${p.where}`) ?? []),
    ``,
  ];
  return lines.join('\n');
}

function triggerDownloadText(content: string, filename: string, mime: string): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export function downloadBlueprintFiles(
  status: AssetStatus | null,
  checkerResult: RealismCheckResult | null,
): void {
  const md = buildProjectBlueprintMarkdown(status, checkerResult);
  const json = JSON.stringify(buildProjectBlueprintPayload(status, checkerResult), null, 2);
  triggerDownloadText(md, 'raindrops-blueprint.md', 'text/markdown;charset=utf-8');
  window.setTimeout(() => {
    triggerDownloadText(json, 'raindrops-blueprint.json', 'application/json;charset=utf-8');
  }, 220);
}
