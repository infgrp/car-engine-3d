/* 두 모형이 함께 쓰는 조작: 화면에서 도는 빠르기 */
import type { Control, Ctx } from "../core/types";

/** 0 ~ 100 막대 → 5 ~ 1200 rpm (로그 눈금이라 느린 쪽도 세밀하게) */
export const viewRpmOf = (v: number) => Math.round(5 * Math.pow(240, v / 100));

export const speedControls = (def = 25): Control[] => [
  { id: "viewSpd", label: "화면에서 도는 빠르기", min: 0, max: 100, step: 1, value: def, fmt: (v) => `${viewRpmOf(v)} rpm (한 사이클 ${(120 / viewRpmOf(v)).toFixed(v > 60 ? 2 : 1)} 초)`,
    hint: "왼쪽 끝은 아주 느리게 한 행정씩 살펴보고, 오른쪽 끝은 1분에 1200 바퀴로 빠르게 돌린다" },
  { id: "realSpeed", type: "check", label: "엔진 회전수 그대로 돌리기 (화면은 최대 1500 rpm)", value: false,
    hint: "실제 엔진은 이보다 훨씬 빨라(1초에 수십 바퀴) 화면 그림 한 장 사이에 크랭크축이 몇 바퀴씩 돈다" },
];

/** 한 사이클(크랭크 두 바퀴)에 걸리는 화면 시간(초) */
export const cycleSeconds = (ctx: Ctx) => 120 / (ctx.val("realSpeed") ? Math.min(ctx.num("rpm"), 1500) : viewRpmOf(ctx.num("viewSpd")));
