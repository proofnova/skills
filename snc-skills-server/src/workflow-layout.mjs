// Original piece-skills map layout; source SHA-256 is in docs/provenance.json.
const STEP = 66;
const COLUMNS = 8;
const RADIUS = 22;
const CARD_WIDTH = 184;
const PAD = 36;
const TOP = 64;
const laneSpacing = (fraction) =>
  STEP * (0.78 + 0.22 * (1 - Math.abs(2 * fraction - 1)));

export function buildWorkflowMap(workflows) {
  const nodes = new Map(),
    edges = new Map(),
    nestedWorkflows = new Map(),
    routes = new Map();
  const names = new Map(workflows.map(({ id, name }) => [id, name]));
  function edge(from, to, workflowId) {
    if (from === to) return;
    const key = from + ">" + to;
    if (!edges.has(key)) edges.set(key, { from, to, workflows: new Set() });
    edges.get(key).workflows.add(workflowId);
  }
  for (const [row, workflow] of workflows.entries()) {
    const { id, name, description, stages } = workflow;
    const start = "start:" + id,
      end = "end:" + id;
    for (const [key, type] of [
      [start, "start"],
      [end, "end"],
    ]) {
      nodes.set(key, {
        key,
        type,
        label: name,
        description,
        row,
        workflows: new Set([id]),
      });
    }
    const occurrences = [];
    const links = new Map();
    const children = new Map();
    nestedWorkflows.set(id, children);
    const connect = (left, right) => {
      for (const a of left)
        for (const b of right) {
          edge(a.key, b.key, id);
          links.set(a.occurrence + ">" + b.occurrence, {
            from: a.occurrence,
            to: b.occurrence,
          });
        }
    };
    function build(stages, base) {
      const visited = new Map(),
        dependedOn = new Set(),
        heads = [];
      for (const stage of stages) {
        const dependencies = stage.dependsOn
          .map((key) => visited.get(key))
          .filter(Boolean);
        stage.dependsOn.forEach((key) => dependedOn.add(key));
        const begin = dependencies.length
          ? Math.max(...dependencies.map((item) => item.depth))
          : base;
        let depth = begin,
          stageHeads = [],
          stageTails = [];
        for (const task of stage.tasks) {
          const offset = stage.mode === "parallel" ? begin : depth;
          let group;
          if (task.stages) {
            if (task.workflowId && !children.has(task.workflowId))
              children.set(
                task.workflowId,
                names.get(task.workflowId) ?? task.workflowId,
              );
            group = build(task.stages, offset);
          } else {
            const key = "piece:" + task.pieceId;
            if (!nodes.has(key)) {
              nodes.set(key, {
                key,
                type: "piece",
                label: task.pieceId,
                workflows: new Set(),
                samples: [],
                count: 0,
              });
            }
            const piece = nodes.get(key);
            piece.workflows.add(id);
            piece.count++;
            const step = { key, occurrence: "step:" + occurrences.length };
            occurrences.push({ ...step, piece, depth: offset });
            group = { heads: [step], tails: [step], depth: offset + 1 };
          }
          if (!group.heads.length) continue;
          if (stage.mode === "parallel") {
            stageHeads.push(...group.heads);
            stageTails.push(...group.tails);
          } else {
            if (!stageHeads.length) stageHeads = group.heads;
            else connect(stageTails, group.heads);
            stageTails = group.tails;
          }
          depth = Math.max(depth, group.depth);
        }
        if (!dependencies.length) heads.push(...stageHeads);
        for (const item of dependencies) connect(item.tails, stageHeads);
        visited.set(stage.id, { tails: stageTails, depth });
      }
      const all = [...visited.values()];
      const tails = [...visited]
        .filter(([key]) => !dependedOn.has(key))
        .flatMap(([, item]) => item.tails);
      return {
        heads,
        tails,
        depth: Math.max(base, ...all.map((item) => item.depth)),
      };
    }
    const group = build(stages, 0);
    const begin = { key: start, occurrence: start };
    const finish = { key: end, occurrence: end };
    if (group.heads.length) {
      connect([begin], group.heads);
      connect(group.tails, [finish]);
    } else connect([begin], [finish]);
    routes.set(id, { start, end, depth: group.depth, occurrences, links });
    for (const { piece, depth } of occurrences) {
      piece.samples.push({
        column: Math.min(
          COLUMNS,
          1 + Math.floor((depth * COLUMNS) / group.depth),
        ),
        row,
      });
    }
  }
  const columns = Array.from({ length: COLUMNS + 2 }, () => []);
  for (const node of nodes.values()) {
    let col = node.type === "start" ? 0 : COLUMNS + 1;
    if (node.type === "piece") {
      const ranks = node.samples
        .map((item) => item.column)
        .sort((a, b) => a - b);
      col = ranks[Math.floor((ranks.length - 1) / 2)];
      node.row =
        node.samples.reduce((sum, item) => sum + item.row, 0) / ranks.length;
    }
    columns[col].push(node);
  }
  const rows = Math.max(1, ...columns.map((col) => col.length));
  const depth = Math.max(
    0,
    ...[...routes.values()].map((route) => route.depth),
  );
  const width = Math.max(1280, 2 * (PAD + CARD_WIDTH) + (depth + 1) * 58);
  const parallel = Math.max(
    1,
    ...[...routes.values()].flatMap((route) => {
      const counts = new Map();
      for (const occurrence of route.occurrences)
        counts.set(occurrence.depth, (counts.get(occurrence.depth) ?? 0) + 1);
      return [...counts.values()];
    }),
  );
  const branchRoom = ((parallel - 1) * STEP) / 2;
  const top = workflows.length > 1 ? 320 : TOP;
  const center = top + branchRoom + ((rows - 1) * STEP) / 2;
  for (const [column, items] of columns.entries()) {
    items.sort((a, b) => a.row - b.row || a.label.localeCompare(b.label));
    items.forEach((item, row) => {
      item.x =
        column === 0
          ? PAD + CARD_WIDTH / 2
          : column === COLUMNS + 1
            ? width - PAD - CARD_WIDTH / 2
            : PAD +
              CARD_WIDTH +
              column * ((width - 2 * (PAD + CARD_WIDTH)) / (COLUMNS + 1));
      const spacing =
        item.type === "piece" ? laneSpacing(column / (COLUMNS + 1)) : STEP;
      item.y = center + (row - (items.length - 1) / 2) * spacing;
    });
  }
  return {
    nodes: [...nodes.values()],
    edges: [...edges.values()],
    nestedWorkflows,
    routes,
    width,
    height:
      top + branchRoom * 2 + rows * STEP + (workflows.length > 1 ? 260 : 0),
    labelY: top - 30,
  };
}

export function layoutSelectedWorkflow(graph, selected) {
  const route = graph.routes.get(selected);
  if (!route) return graph;
  const lookup = new Map(graph.nodes.map((node) => [node.key, node]));
  const columns = Array.from({ length: route.depth }, () => []);
  const first = new Set();
  const positions = new Map();
  for (const step of [...route.occurrences].sort((a, b) => a.depth - b.depth)) {
    const source = lookup.get(step.key);
    const repeated = first.has(step.key);
    first.add(step.key);
    const node = repeated
      ? { ...source, type: "reuse", key: "reuse:" + step.occurrence }
      : { ...source };
    node.stage = step.depth + 1;
    columns[step.depth].push(node);
    positions.set(step.occurrence, node);
  }
  const start = lookup.get(route.start);
  const end = lookup.get(route.end);
  const gap = (end.x - start.x - CARD_WIDTH) / (route.depth + 1);
  positions.set(route.start, start);
  positions.set(route.end, end);
  for (const [depth, column] of columns.entries())
    column.forEach((node, row) => {
      node.x = start.x + CARD_WIDTH / 2 + (depth + 1) * gap;
      node.y =
        start.y +
        (row - (column.length - 1) / 2) *
          laneSpacing((depth + 1) / (route.depth + 1));
    });
  const active = columns.flat();
  const occupied = [...active];
  const slots = graph.nodes.filter((node) => node.type === "piece");
  const collides = (node) =>
    occupied.some(
      (other) =>
        (node.x - other.x) ** 2 + (node.y - other.y) ** 2 <
        (RADIUS * 2 + 6) ** 2,
    );
  const background = graph.nodes
    .filter((node) => !node.workflows.has(selected))
    .map((node) => {
      if (node.type !== "piece") return node;
      if (!collides(node)) {
        occupied.push(node);
        return node;
      }
      const free = slots
        .filter((slot) => !collides(slot))
        .sort(
          (a, b) =>
            (a.x - node.x) ** 2 +
            (a.y - node.y) ** 2 -
            ((b.x - node.x) ** 2 + (b.y - node.y) ** 2),
        )[0];
      const moved = free
        ? { ...node, x: free.x, y: free.y }
        : { ...node, obscured: true };
      occupied.push(moved);
      return moved;
    });
  const selectedEdges = [...route.links.values()].map(({ from, to }) => ({
    from: positions.get(from).key,
    to: positions.get(to).key,
    workflows: new Set([selected]),
  }));
  const selectedPairs = new Set(
    selectedEdges.map(({ from, to }) => from + ">" + to),
  );
  const otherEdges = graph.edges
    .filter(
      ({ from, to, workflows }) =>
        !selectedPairs.has(from + ">" + to) &&
        (workflows.size > 1 || !workflows.has(selected)),
    )
    .map((edge) => ({
      ...edge,
      workflows: new Set([...edge.workflows].filter((id) => id !== selected)),
    }));
  return {
    ...graph,
    nodes: [...background, start, ...active, end],
    edges: [...otherEdges, ...selectedEdges],
    focusY: start.y,
  };
}

