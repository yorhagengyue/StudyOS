(() => {
  "use strict";
  const $ = id => document.getElementById(id);
  const course = window.sampleCourse;
  const narrow = matchMedia("(max-width:550px)");
  const reduce = matchMedia("(prefers-reduced-motion: reduce)");
  let lesson, renderer, start, index = 0, frame, timer;
  const last = () => lesson.steps.length - 1;
  $("course").textContent = course.code + " · " + course.name;
  $("unit").textContent = "Week " + course.week + " / Graph traversal";

  function feedback(text, kind = "") {
    $("feedback").textContent = text;
    $("feedback").dataset.kind = kind;
  }
  function paint(animate) {
    cancelAnimationFrame(frame);
    if (!animate || reduce.matches) return renderer.draw(index);
    const began = performance.now();
    const tick = now => {
      const elapsed = (now - began) / 1000;
      if (elapsed >= 1.9) return renderer.draw(index);
      renderer.draw(index, elapsed);
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
  }
  function layout() {
    renderer = window.StudyGraph.open($("graph"), lesson, narrow.matches);
    paint(false);
  }
  function playerLabel() {
    $("symbol").setAttribute("d", timer ? "M6 5H10V19H6ZM14 5H18V19H14Z" : "M7 4L20 12 7 20Z");
    $("play").querySelector("span").textContent = timer ? "Pause" : index === last() ? "Replay" : "Play";
  }
  function pause() {
    clearInterval(timer);
    timer = null;
    playerLabel();
  }
  function show(step, correct = false) {
    const animate = step === index + 1;
    const hadFocus = $("choices").contains(document.activeElement);
    index = step;
    const current = lesson.steps[index], state = current.state;
    const finished = index === last();
    if (finished) pause();
    paint(animate);
    $("seek").value = index + 1;
    $("count").textContent = (index + 1) + " / " + lesson.steps.length;
    $("caption").textContent = current.say;
    $("graph").setAttribute("aria-label", "Current node " + current.id + ". Queue " +
      (state.box.map(b => b.id).join(", ") || "empty") + ". Visit order " + state.out.join(", ") + ".");
    $("previous").disabled = !index;
    $("next").disabled = finished;
    $("choices").replaceChildren();
    $("turn").textContent = finished ? "Traversal complete" : "Your turn";
    $("question").textContent = finished ? "All seven nodes visited" : "Which node comes next?";
    playerLabel();
    if (finished) {
      const alt = start === "A" ? "F" : "A";
      const redo = document.createElement("button");
      redo.className = "primary";
      redo.textContent = "Try starting at " + alt;
      redo.onclick = () => open(alt);
      $("choices").append(redo);
      feedback("Visit order from " + start + " — " + state.out.join(" → ") + ".", "success");
    } else {
      const answer = state.box[0].id;
      for (const [id, status] of Object.entries(state.node)) {
        if (status === "done" || status === "now") continue;
        const option = document.createElement("button");
        option.textContent = id;
        option.onclick = () => {
          pause();
          if (id === answer) return show(index+1, true);
          option.classList.add("tried");
          feedback(status === "wait" ? id + " is in the queue, but another node arrived first." :
            id + " hasn’t been queued yet. Look for the first letter in the queue.", "retry");
        };
        $("choices").append(option);
      }
      if (correct) feedback("Correct. " + current.id + " was first in the queue. Which node is first now?", "success");
      else feedback("Take the first node in the queue. New neighbors join at the back.");
    }
    if (hadFocus) $("choices").firstElementChild.focus({ preventScroll:true });
  }
  function open(id) {
    start = id;
    lesson = window.studyTrace(id);
    index = 0;
    $("seek").max = lesson.steps.length;
    layout();
    pause();
    show(0);
  }
  $("reset").onclick = () => open(start);
  $("previous").onclick = () => {pause(); show(Math.max(0,index-1));};
  $("next").onclick = () => {pause(); show(Math.min(last(),index+1));};
  $("seek").oninput = e => {pause(); show(Number(e.target.value)-1);};
  $("play").onclick = () => {
    if (timer) return pause();
    if (index === last()) show(0);
    else show(index + 1);
    if (index === last()) return;
    timer = setInterval(() => show(index+1), 3700);
    playerLabel();
  };
  narrow.addEventListener("change", layout);
  document.addEventListener("visibilitychange", () => { if (document.hidden) pause(); });
  $("materials").onclick = () => { pause(); $("reader").showModal(); };
  $("close").onclick = () => $("reader").close();
  $("reader").onclick = e => {
    if (e.target !== $("reader")) return;
    const r = $("reader").getBoundingClientRect();
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) $("reader").close();
  };
  const due = new Intl.DateTimeFormat("en-SG", {day:"numeric", month:"short",hour:"numeric",minute:"numeric",timeZone:"Asia/Singapore"}).format(new Date(course.assignment.due));
  for (const [key, type] of [["notes","Lecture notes"], ["announcement","Announcement"], ["assignment","Assignment · Due " + due + " SGT"]]) {
    const doc = course[key];
    const row = document.createElement("details");
    row.name = "documents";
    const summary = document.createElement("summary");
    summary.textContent = doc.title;
    const label = document.createElement("small");
    label.textContent = type;
    summary.append(label);
    const text = document.createElement("p");
    text.textContent = doc.text;
    row.append(summary,text);
    if (key === "assignment") {
      const go = document.createElement("button");
      go.textContent = "Start at F";
      go.className = "primary";
      go.onclick = () => { $("reader").close(); open("F"); $("choices").firstElementChild.focus(); };
      row.append(go);
    }
    $("documents").append(row);
  }
  open("A");
})();
