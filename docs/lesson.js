// A lesson is a scene plus a sequence of full states. The renderer computes
// the graph, queue and visit-order transitions between adjacent states.
(() => {
  const nodes = [
    ["A", 0.02, 0.50], ["B", 0.32, 0.22], ["C", 0.32, 0.78],
    ["D", 0.65, 0.05], ["E", 0.65, 0.50], ["F", 0.65, 0.95], ["G", 0.98, 0.50]
  ].map(([id, x, y]) => ({ id, x, y }));
  const edges = ["AB", "AC", "BD", "BE", "CE", "CF", "DG", "EG", "FG"]
    .map(([a, b]) => ({a, b}));
  function trace(start = "A") {
    const graph = {nodes, edges, directed: false};
    const scene = {
      graph, box: {kind:"queue", title:"Queue"}, out: {title:"Visit order"},
      layout: {left:["graph"], right:["box", "out"]}
    };
    const queue = [start], visited = [], seen = new Set(queue);
    const traversed = {}, steps = [];
    while (queue.length) {
      const current = queue.shift();
      visited.push(current);
      const neighbors = edges.filter(e => e.a === current || e.b === current)
        .map(e => ({id:e.a === current ? e.b : e.a, key:e.a + ">" + e.b}))
        .sort((a,b) => a.id.localeCompare(b.id));
      const fresh = [], repeated = [];
      const highlight = {};
      for (const {id, key} of neighbors) {
        if (seen.has(id)) {
          if (queue.includes(id)) repeated.push(id);
          continue;
        }
        seen.add(id);
        fresh.push(id);
        queue.push(id);
        traversed[key] = "used";
        highlight[key] = "now";
      }
      let say;
      if (visited.length === 1) say = "Start at " + start + ". Add its neighbors " + fresh.join(" and ") + " in alphabetical order.";
      else if (fresh.length) {
        say = "Visit " + current + ". Add " + fresh.join(" and ") + " to the back of the queue.";
        if (repeated.length) say += " " + repeated.join(" and ") + (repeated.length > 1 ? " are" : " is") + " already queued.";
      } else if (queue.length) say = "Visit " + current + ". All its neighbors have been discovered, so add nothing.";
      else say = "Visit " + current + ". The queue is empty. All seven nodes have been visited once.";
      const state = {
        node: Object.fromEntries(nodes.map(({id}) => [id, id === current ? "now" :
          queue.includes(id) ? "wait" : seen.has(id) ? "done" : "idle"])),
        edge: {...traversed, ...highlight},
        box: queue.map(id => ({id, t:id})), out: [...visited]
      };
      steps.push({id:current, scene:"network", state, say, at:0});
    }
    return {id:"breadth-first", title:"Breadth-first search", scenes:{network:scene}, steps};
  }
  globalThis.studyTrace = trace;
})();
