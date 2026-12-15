import { test } from "bun:test";
import assert from "node:assert/strict";
import "../docs/lesson.js";

for (const [start, order] of [["A","ABCDEFG"], ["F","FCGAEDB"]]) {
  test("Breadth-first traversal from " + start, () => {
    const {steps} = globalThis.studyTrace(start);
    assert.equal(steps.map(s => s.id).join(""),order);
    steps.forEach(({state},i) => {
      const waiting = state.box.map(b => b.id);
      const discovered = [...waiting,...state.out];
      assert.equal(discovered.length,new Set(discovered).size);
      assert.equal(state.out.join(""), order.slice(0,i+1));
      assert.equal(waiting[0], steps[i+1]?.id);
      assert.equal(state.node[order[i]],"now");
    });
    assert.deepEqual(steps.at(-1).state.box,[]);
  });
}

test("D is discovered from G before A discovers B", () => {
  const states = globalThis.studyTrace("F").steps.map(s => s.state.box.map(b => b.id).join(""));
  assert.deepEqual(states, ["CG", "GAE", "AED", "EDB", "DB", "B", ""]);
});

test("The shared neighbor E is never enqueued twice", () => {
  const states = globalThis.studyTrace("A").steps.map(s => s.state.box.map(b => b.id).join(""));
  assert.deepEqual(states, ["BC", "CDE", "DEF", "EFG", "FG", "G", ""]);
});
