const info = document.getElementById('info');
const refreshBtn = document.getElementById('refresh');
const container = document.getElementById('graph');

async function fetchGraph() {
  return new Promise((resolve) => {
    chrome.runtime.sendMessage({ type: "GET_GRAPH" }, (res) => resolve(res));
  });
}

function hostLabel(url) {
  try { return new URL(url).host; } catch { return url; }
}

function titleLabel(node) {
  if (node.title && node.title.trim().length > 0) return node.title;
  return node.url;
}

function render(graph) {
  container.innerHTML = ""; // clear
  const width = container.clientWidth || 1200;
  const height = container.clientHeight || 800;

  const svg = d3.select(container).append('svg')
    .attr('width', width)
    .attr('height', height);

  const links = graph.edges.map(e => ({ source: e.fromUrl, target: e.toUrl }));
  const nodeMap = {};
  graph.nodes.forEach(n => { nodeMap[n.url] = n; });

  const nodes = graph.nodes.map(n => Object.assign({}, n));

  const simulation = d3.forceSimulation(nodes)
    .force('link', d3.forceLink(links).id(d => d.url).distance(120))
    .force('charge', d3.forceManyBody().strength(-350))
    .force('center', d3.forceCenter(width / 2, height / 2))
    .force('collision', d3.forceCollide(40));

  const link = svg.append('g')
    .attr('stroke-width', 1.5)
    .selectAll('line')
    .data(links)
    .enter().append('line')
    .attr('class', 'link');

  const node = svg.append('g')
    .selectAll('g')
    .data(nodes)
    .enter().append('g')
    .attr('class', 'node')
    .call(d3.drag()
      .on('start', (event, d) => {
        if (!event.active) simulation.alphaTarget(0.3).restart();
        d.fx = d.x; d.fy = d.y;
      })
      .on('drag', (event, d) => { d.fx = event.x; d.fy = event.y; })
      .on('end', (event, d) => { if (!event.active) simulation.alphaTarget(0); d.fx = null; d.fy = null; })
    );

  node.append('circle')
    .attr('r', (d) => Math.min(10 + (d.tabIds?.length || 0) * 3, 22))
    .attr('fill', (d) => d.url === graph.root ? '#6fa8dc' : '#a4c2f4')
    .on('click', (event, d) => {
      chrome.runtime.sendMessage({ type: "FOCUS_OR_OPEN", url: d.url });
    })
    .append('title').text(d => d.url);

  node.append('text')
    .attr('x', 12)
    .attr('y', 4)
    .text(d => {
      const host = hostLabel(d.url);
      return (titleLabel(d).slice(0, 60) || host).trim();
    });

  simulation.on('tick', () => {
    link
      .attr('x1', d => d.source.x)
      .attr('y1', d => d.source.y)
      .attr('x2', d => d.target.x)
      .attr('y2', d => d.target.y);

    node
      .attr('transform', d => `translate(${d.x},${d.y})`);
  });
}

async function refresh() {
  const res = await fetchGraph();
  if (!res?.active) {
    info.textContent = "No active session. Click Start in the popup.";
    container.innerHTML = "";
    return;
  }
  info.textContent = `Nodes: ${res.graph.nodes.length} | Edges: ${res.graph.edges.length}`;
  render(res.graph);
}

refreshBtn.onclick = refresh;
window.addEventListener('resize', refresh);
refresh();
