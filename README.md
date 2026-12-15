# StudyOS

I built StudyOS to keep a course’s files, announcements and assignment briefs together. This public sample pairs those materials with a lesson you can step through.

**[Try the lesson](https://yorhagengyue.github.io/StudyOS/)** · No account or installation needed.

[![StudyOS showing a graph, a queue and a question about the next node to visit](images/lesson.png)](https://yorhagengyue.github.io/StudyOS/)

Start at A and predict which node leaves the queue next. When two paths meet at E, watch what happens to the queue. Open **Course materials** and try the assignment from F.

## Run locally

Open [docs/index.html](docs/index.html) in a browser. The lesson runs offline.

The [importer](tools/import-canvas.ts) reads a locally saved Canvas export in StudyOS’s folder format. The [example](sample/) uses a fictional course. The [renderer](docs/engine/explain-walk.js) draws each step from the [traversal state](docs/lesson.js), so you can go back and replay a transition.

To inspect the generated course and check the lesson with [Bun](https://bun.sh/), run these commands from the repository root.

```sh
bun tools/import-canvas.ts
bun tools/build-sample.ts --check
bun test
```

The importer writes to `data/workspace/`. To rebuild the web example after editing the fictional course, run `bun tools/build-sample.ts`. It reads only the bundled example and writes `docs/course.js`.

[Third-party credits](NOTICE.md)
