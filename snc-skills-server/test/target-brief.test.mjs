import { test } from "node:test";
import assert from "node:assert/strict";
import { skillBrief, targetBrief } from "../scripts/local-command-console.mjs";

test("업무·직원·프로젝트 대상 정보는 단계·담당·산출물·완료 조건만 간추려 보낸다", () => {
  const workflow = { id: "w", name: "개발 업무", stages: Array.from({ length: 12 }, (_, i) => ({ id: "s" + i, contract: { outputs: ["산출물".repeat(40)], checks: ["조건".repeat(40)] } })) };
  const route = { target: { type: "project", id: "p", name: "제품 개발" }, guidance: "분석 범위를 확인하세요.",
    assignments: [{ stageName: "구현", instruction: "쿠폰 기능", employee: { id: "e", name: "도윤", stages: [{ tasks: Array(30).fill({ id: "t" }) }] },
      eligibleBusinesses: [workflow, workflow], expectedOutput: "코드 · 테스트", acceptance: "테스트 통과", dependsOn: [] }] };
  const pipelines = [1, 2].map(n => ({ name: "흐름 " + n, stages: [
    { name: "공통 · 기억", phase: "common", contract: { outputs: ["상태"], checks: ["출처"] } },
    { name: "구현", gate: { code: "G3", fields: [{ id: "a", label: "설계 승인" }] }, contract: { outputs: ["코드"], checks: ["테스트 통과"] } }] }));
  const brief = targetBrief(route, pipelines, "쿠폰 기능");
  assert.deepEqual(brief.assignments, [{ stage: "구현", employee: "도윤", businesses: ["개발 업무", "개발 업무"], expectedOutput: "코드 · 테스트", acceptance: "테스트 통과" }]);
  assert.deepEqual(brief.pipelines[0].stages, [{ name: "구현", gate: { code: "G3", evidence: ["설계 승인"] }, outputs: ["코드"], checks: ["테스트 통과"] }]);
  assert.deepEqual(brief.commonStages, ["공통 · 기억"]);
  assert.ok(JSON.stringify(brief).length < JSON.stringify({ route, pipelines }).length / 5);
});

test("파이프라인 스킬은 요청과 관련된 몇 개만 본문을, 나머지는 이름과 설명만 보낸다", () => {
  const skill = (id, description, body) => ({ id, name: id, content: `---\nname: ${id}\ndescription: "${description}"\n---\n${body}` });
  const context = [skill("snc-memory", "작업 상태를 복원한다", "기억".repeat(3000)), skill("snc-coupon-test", "쿠폰 결제 화면을 테스트한다", "쿠폰 결제 테스트 절차 ".repeat(800)),
    skill("snc-deploy", "배포 승인을 받는다", "배포")];
  const sent = skillBrief(context, "결제 화면에 쿠폰 적용 기능을 만들고 테스트까지 정리해줘");
  assert.equal(sent[0].content, undefined);
  assert.equal(sent[0].description, "작업 상태를 복원한다");
  assert.match(sent[1].content, /^---\nname: snc-coupon-test/u);
  assert.ok(sent[1].content.length <= 4010);
  assert.equal(sent[2].content, undefined);
});
