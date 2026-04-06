/**
 * Java Logic Visualizer — Renderer Process
 * D3 Force-Directed Graph + Geek UI + Electron IPC integration
 */

'use strict';

// ── Color Palette ──────────────────────────────────────────────────────────

const NODE_COLORS = {
  abstract:   '#b44fff',
  interface:  '#00d4ff',
  class:      '#39ff14',
  service:    '#ffd700',
  controller: '#ff6b35',
  repository: '#ff6b35',
  enum:       '#00d4ff',
};

const EDGE_COLORS = {
  extends:    '#00d4ff',
  implements: '#b44fff',
  calls:      '#ff6b35',
  uses:       '#ffd700',
};

// ── Demo Data ──────────────────────────────────────────────────────────────

const DEMO_DATA = {
  nodes: [
    { id: 'AbstractService', label: 'AbstractService', type: 'abstract', pkg: 'com.example.core',
      methods: ['execute()', 'validate()', 'getLogger()'], fields: [], linesOfCode: 85, complexity: 8,
      description: 'Base abstract service class providing common lifecycle hooks' },
    { id: 'IRepository<T>', label: 'IRepository<T>', type: 'interface', pkg: 'com.example.repository',
      methods: ['findById(1 params)', 'save(1 params)', 'delete(1 params)', 'findAll()'], fields: [], linesOfCode: 42, complexity: 1,
      description: 'Generic repository interface defining CRUD contract' },
    { id: 'UserService', label: 'UserService', type: 'service', pkg: 'com.example.service',
      methods: ['createUser(2 params)', 'updateUser(2 params)', 'deleteUser(1 params)', 'getUserById(1 params)', 'listUsers()'],
      fields: [], linesOfCode: 210, complexity: 22,
      description: '@Service — handles user business logic, extends AbstractService' },
    { id: 'UserRepository', label: 'UserRepository', type: 'class', pkg: 'com.example.repository.impl',
      methods: ['findById(1 params)', 'save(1 params)', 'delete(1 params)', 'findByEmail(1 params)'],
      fields: [], linesOfCode: 130, complexity: 12,
      description: 'JPA repository implementation for User entity' },
    { id: 'UserController', label: 'UserController', type: 'controller', pkg: 'com.example.controller',
      methods: ['getUser(1 params)', 'createUser(1 params)', 'updateUser(2 params)', 'deleteUser(1 params)'],
      fields: [], linesOfCode: 160, complexity: 14,
      description: '@RestController — REST API endpoints for user management' },
  ],
  edges: [
    { source: 'UserService',    target: 'AbstractService',  type: 'extends',    weight: 3 },
    { source: 'UserRepository', target: 'IRepository<T>',   type: 'implements', weight: 3 },
    { source: 'UserService',    target: 'UserRepository',   type: 'calls',      weight: 2 },
    { source: 'UserController', target: 'UserService',      type: 'calls',      weight: 2 },
    { source: 'UserService',    target: 'IRepository<T>',   type: 'uses',       weight: 1 },
    { source: 'UserController', target: 'UserRepository',   type: 'uses',       weight: 1 },
    { source: 'AbstractService','target': 'IRepository<T>', type: 'uses',       weight: 1 },
  ],
  errors: [],
  sourceFiles: ['demo'],
};

// ── State ──────────────────────────────────────────────────────────────────

let graphData = { nodes: [], edges: [] };
let selectedNodeId = null;
let simulation = null;
let svgSelection = null;
let zoomBehavior = null;
let currentZoom = 1;
let pendingFiles = [];  // files staged in modal

// ── DOM Refs ───────────────────────────────────────────────────────────────

const $ = id => document.getElementById(id);

const elHdrNodes    = $('hdr-nodes');
const elHdrEdges    = $('hdr-edges');
const elHdrMethods  = $('hdr-methods');
const elSourceBadge = $('source-badge');
const elNodeList    = $('node-list');
const elStatsList   = $('stats-list');
const elRegCount    = $('reg-count');
const elInspEmpty   = $('inspector-empty');
const elInspContent = $('inspector-content');
const elInspBody    = $('inspector-body');
const elStCursor    = $('st-cursor');
const elStSelected  = $('st-selected');
const elStPlatform  = $('st-platform');
const elStTime      = $('st-time');
const elZoomLabel   = $('zoom-label');
const elHlBadge     = $('highlight-badge');
const elTooltip     = $('tooltip');
const elModalOverlay= $('modal-overlay');
const elFileList    = $('file-list');
const elErrorList   = $('error-list');
const elBtnParse    = $('btn-parse');
const elLoading     = $('loading');

// ── Platform Info ──────────────────────────────────────────────────────────

if (window.electronAPI) {
  const arch = window.electronAPI.arch;
  const platform = window.electronAPI.platform;
  elStPlatform.textContent = `${platform === 'darwin' ? 'macOS' : platform} (${arch})`;
  window.electronAPI.getAppVersion().then(v => {
    document.querySelector('.brand-sub').textContent = `Class Dependency Graph · v${v}`;
  });
} else {
  elStPlatform.textContent = 'Browser Mode';
  $('native-pickers').style.display = 'none';
}

// ── Clock ──────────────────────────────────────────────────────────────────

function updateClock() {
  elStTime.textContent = new Date().toISOString().slice(0, 19).replace('T', ' ');
}
updateClock();
setInterval(updateClock, 1000);

// ── Mouse tracking ─────────────────────────────────────────────────────────

document.addEventListener('mousemove', e => {
  elStCursor.textContent = `${e.clientX},${e.clientY}`;
});

// ── Header Buttons ─────────────────────────────────────────────────────────

$('btn-upload').addEventListener('click', () => openModal());
$('btn-demo').addEventListener('click', () => loadGraph(DEMO_DATA, 'demo'));
$('btn-clear').addEventListener('click', () => {
  selectedNodeId = null;
  loadGraph({ nodes: [], edges: [] }, 'demo');
});

// ── Zoom Controls ──────────────────────────────────────────────────────────

$('btn-zoom-in').addEventListener('click', () => {
  if (!zoomBehavior || !svgSelection) return;
  svgSelection.transition().duration(300).call(zoomBehavior.scaleBy, 1.4);
});
$('btn-zoom-out').addEventListener('click', () => {
  if (!zoomBehavior || !svgSelection) return;
  svgSelection.transition().duration(300).call(zoomBehavior.scaleBy, 0.7);
});
$('btn-zoom-reset').addEventListener('click', () => {
  if (!zoomBehavior || !svgSelection) return;
  svgSelection.transition().duration(400).call(zoomBehavior.transform, d3.zoomIdentity);
});

// ── Modal ──────────────────────────────────────────────────────────────────

function openModal() {
  pendingFiles = [];
  renderFileList();
  elBtnParse.disabled = true;
  elModalOverlay.classList.add('open');
}

function closeModal() {
  elModalOverlay.classList.remove('open');
}

$('btn-modal-close').addEventListener('click', closeModal);
elModalOverlay.addEventListener('click', e => { if (e.target === elModalOverlay) closeModal(); });
$('btn-demo-modal').addEventListener('click', () => { closeModal(); loadGraph(DEMO_DATA, 'demo'); });

// ── File Input (drag-drop / click) ─────────────────────────────────────────

const dropZone = $('drop-zone');
const fileInput = $('file-input');

dropZone.addEventListener('dragover', e => { e.preventDefault(); dropZone.classList.add('drag-over'); });
dropZone.addEventListener('dragleave', () => dropZone.classList.remove('drag-over'));
dropZone.addEventListener('drop', e => {
  e.preventDefault();
  dropZone.classList.remove('drag-over');
  const files = Array.from(e.dataTransfer.files);
  stageFiles(files);
});

fileInput.addEventListener('change', () => {
  stageFiles(Array.from(fileInput.files));
  fileInput.value = '';
});

// ── Native Electron Pickers ────────────────────────────────────────────────

$('btn-pick-files').addEventListener('click', async () => {
  if (!window.electronAPI) return;
  showLoading('OPENING FILE DIALOG...');
  try {
    const result = await window.electronAPI.openFileDialog();
    hideLoading();
    if (!result) return;
    if (result.error) { showErrors([result.error]); return; }
    stageElectronFiles(result.files, result.errors);
  } catch (err) {
    hideLoading();
    showErrors([String(err)]);
  }
});

$('btn-pick-folder').addEventListener('click', async () => {
  if (!window.electronAPI) return;
  showLoading('SCANNING FOLDER...');
  try {
    const result = await window.electronAPI.openFolderDialog();
    hideLoading();
    if (!result) return;
    if (result.error) { showErrors([result.error]); return; }
    stageElectronFiles(result.files, result.errors);
  } catch (err) {
    hideLoading();
    showErrors([String(err)]);
  }
});

function stageElectronFiles(files, errors) {
  if (errors && errors.length) showErrors(errors);
  if (!files || files.length === 0) return;
  // files: [{ name, path, content }]
  pendingFiles = files.map(f => ({ name: f.name, content: f.content }));
  renderFileList();
  elBtnParse.disabled = pendingFiles.length === 0;
}

function stageFiles(fileObjs) {
  // Browser File objects — read as text
  const readers = fileObjs.map(f => new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = e => resolve({ name: f.name, content: e.target.result });
    reader.onerror = reject;
    reader.readAsText(f);
  }));
  Promise.all(readers).then(files => {
    pendingFiles = [...pendingFiles, ...files].slice(0, 50);
    renderFileList();
    elBtnParse.disabled = pendingFiles.length === 0;
  });
}

function renderFileList() {
  elFileList.innerHTML = pendingFiles.map(f => `
    <div class="file-item">
      <span class="fi-icon">◈</span>
      <span class="fi-name">${escHtml(f.name)}</span>
      <span class="fi-size">${(f.content.length / 1024).toFixed(1)} KB</span>
    </div>
  `).join('');
}

function showErrors(errors) {
  elErrorList.innerHTML = errors.map(e => `<div class="error-item">⚠ ${escHtml(e)}</div>`).join('');
}

// ── Parse & Visualize ──────────────────────────────────────────────────────

$('btn-parse').addEventListener('click', async () => {
  if (pendingFiles.length === 0) return;
  closeModal();
  showLoading('PARSING JAVA SOURCE...');

  try {
    let result;
    if (window.electronAPI) {
      result = await window.electronAPI.parseJavaContent(pendingFiles);
    } else {
      // Fallback: inline parse (browser mode)
      result = inlineParse(pendingFiles);
    }

    hideLoading();

    if (result.error) {
      alert('Parse error: ' + result.error);
      return;
    }
    if (result.nodes.length === 0) {
      alert('No Java classes found. Please check your files contain valid class/interface declarations.');
      return;
    }

    loadGraph(result, 'live');
  } catch (err) {
    hideLoading();
    alert('Error: ' + String(err));
  }
});

// ── Loading ────────────────────────────────────────────────────────────────

function showLoading(text = 'PROCESSING...') {
  elLoading.querySelector('.loading-text').textContent = text;
  elLoading.classList.add('show');
}
function hideLoading() {
  elLoading.classList.remove('show');
}

// ── Load Graph ─────────────────────────────────────────────────────────────

function loadGraph(data, source) {
  graphData = {
    nodes: data.nodes.map(n => ({ ...n })),
    edges: data.edges.map(e => ({ ...e })),
  };
  selectedNodeId = null;
  elStSelected.textContent = 'NONE';
  elHlBadge.style.display = 'none';

  // Update header stats
  const totalMethods = graphData.nodes.reduce((a, n) => a + (n.methods?.length || 0), 0);
  elHdrNodes.textContent   = graphData.nodes.length;
  elHdrEdges.textContent   = graphData.edges.length;
  elHdrMethods.textContent = totalMethods;
  elRegCount.textContent   = graphData.nodes.length;

  // Source badge
  if (source === 'live') {
    elSourceBadge.textContent = '◉ LIVE SOURCE';
    elSourceBadge.className = 'source-badge live';
  } else {
    elSourceBadge.textContent = '◎ DEMO DATA';
    elSourceBadge.className = 'source-badge demo';
  }

  renderPanel();
  renderGraph();
}

// ── Left Panel ─────────────────────────────────────────────────────────────

function renderPanel() {
  // Node list
  elNodeList.innerHTML = graphData.nodes.map(n => {
    const color = NODE_COLORS[n.type] || '#39ff14';
    const typeLabel = n.type.toUpperCase().slice(0, 6);
    return `
      <div class="node-item ${selectedNodeId === n.id ? 'active' : ''}" data-id="${escHtml(n.id)}">
        <div class="node-dot" style="background:${color};box-shadow:0 0 5px ${color}"></div>
        <div style="flex:1;min-width:0">
          <div class="node-name">${escHtml(n.label)}</div>
          <div class="node-pkg">${escHtml(n.pkg)}</div>
        </div>
        <span class="type-badge" style="border-color:${color}40;color:${color}">${typeLabel}</span>
      </div>
    `;
  }).join('');

  elNodeList.querySelectorAll('.node-item').forEach(el => {
    el.addEventListener('click', () => selectNode(el.dataset.id));
  });

  // Stats
  const totalNodes = graphData.nodes.length;
  const totalEdges = graphData.edges.length;
  const totalMethods = graphData.nodes.reduce((a, n) => a + (n.methods?.length || 0), 0);
  const avgComplexity = totalNodes > 0
    ? (graphData.nodes.reduce((a, n) => a + (n.complexity || 0), 0) / totalNodes).toFixed(1)
    : '0.0';
  const totalLoc = graphData.nodes.reduce((a, n) => a + (n.linesOfCode || 0), 0);

  const stats = [
    { k: 'TOTAL CLASSES', v: totalNodes },
    { k: 'TOTAL EDGES',   v: totalEdges },
    { k: 'TOTAL METHODS', v: totalMethods },
    { k: 'AVG COMPLEXITY',v: avgComplexity },
    { k: 'TOTAL LOC',     v: totalLoc },
  ];
  elStatsList.innerHTML = stats.map(s => `
    <div class="stat-row">
      <span class="k">${s.k}</span>
      <span class="v">${s.v}</span>
    </div>
  `).join('');

  renderInspector();
}

function renderInspector() {
  const node = graphData.nodes.find(n => n.id === selectedNodeId);
  if (!node) {
    elInspEmpty.style.display = 'flex';
    elInspContent.style.display = 'none';
    return;
  }
  elInspEmpty.style.display = 'none';
  elInspContent.style.display = 'flex';

  const color = NODE_COLORS[node.type] || '#39ff14';
  const conns = graphData.edges.filter(e => e.source === node.id || e.target === node.id || e.source?.id === node.id || e.target?.id === node.id);

  elInspBody.innerHTML = `
    <div class="insp-name">
      <div style="width:8px;height:8px;border-radius:50%;background:${color};box-shadow:0 0 8px ${color};flex-shrink:0"></div>
      ${escHtml(node.label)}
    </div>
    ${[
      { k: 'PACKAGE',    v: node.pkg },
      { k: 'TYPE',       v: node.type.toUpperCase() },
      { k: 'LOC',        v: node.linesOfCode },
      { k: 'COMPLEXITY', v: node.complexity },
      { k: 'METHODS',    v: node.methods?.length || 0 },
    ].map(r => `<div class="insp-row"><span class="k">${r.k}</span><span class="v">${escHtml(String(r.v))}</span></div>`).join('')}

    <div style="font-size:9px;color:rgba(57,255,20,0.4);margin:8px 0 4px;letter-spacing:.1em">METHODS</div>
    <div style="display:flex;flex-wrap:wrap;gap:2px">
      ${(node.methods || []).map(m => `<span class="method-tag">${escHtml(m)}</span>`).join('')}
    </div>

    <div style="font-size:9px;color:rgba(57,255,20,0.4);margin:8px 0 4px;letter-spacing:.1em">CONNECTIONS</div>
    ${conns.map(c => {
      const isSource = c.source === node.id || c.source?.id === node.id;
      const other = isSource ? (c.target?.id || c.target) : (c.source?.id || c.source);
      return `<div class="conn-row">
        <span class="conn-badge ${c.type}">${c.type.toUpperCase()}</span>
        <span>${isSource ? '→' : '←'} ${escHtml(String(other))}</span>
      </div>`;
    }).join('')}

    <div style="font-size:9px;color:rgba(168,216,168,0.35);margin-top:8px;line-height:1.6">${escHtml(node.description || '')}</div>
  `;
}

// ── D3 Force Graph ─────────────────────────────────────────────────────────

function renderGraph() {
  if (simulation) simulation.stop();

  const wrap = document.getElementById('graph-wrap');
  const W = wrap.clientWidth;
  const H = wrap.clientHeight;

  const svg = d3.select('#graph-svg');
  svg.selectAll('*').remove();

  if (graphData.nodes.length === 0) return;

  // ── Defs ──────────────────────────────────────────────────────
  const defs = svg.append('defs');

  // Glow filter
  const glow = defs.append('filter').attr('id', 'glow').attr('x', '-50%').attr('y', '-50%').attr('width', '200%').attr('height', '200%');
  glow.append('feGaussianBlur').attr('stdDeviation', '4').attr('result', 'coloredBlur');
  const merge = glow.append('feMerge');
  merge.append('feMergeNode').attr('in', 'coloredBlur');
  merge.append('feMergeNode').attr('in', 'SourceGraphic');

  // Strong glow
  const glowStrong = defs.append('filter').attr('id', 'glow-strong').attr('x', '-80%').attr('y', '-80%').attr('width', '260%').attr('height', '260%');
  glowStrong.append('feGaussianBlur').attr('stdDeviation', '8').attr('result', 'coloredBlur');
  const merge2 = glowStrong.append('feMerge');
  merge2.append('feMergeNode').attr('in', 'coloredBlur');
  merge2.append('feMergeNode').attr('in', 'SourceGraphic');

  // Arrow markers
  Object.entries(EDGE_COLORS).forEach(([type, color]) => {
    defs.append('marker')
      .attr('id', `arrow-${type}`)
      .attr('viewBox', '0 -4 8 8')
      .attr('refX', 20).attr('refY', 0)
      .attr('markerWidth', 5).attr('markerHeight', 5)
      .attr('orient', 'auto')
      .append('path')
      .attr('d', 'M0,-4L8,0L0,4')
      .attr('fill', color)
      .attr('opacity', 0.7);
  });

  // ── Zoom ──────────────────────────────────────────────────────
  const container = svg.append('g').attr('class', 'zoom-container');

  zoomBehavior = d3.zoom()
    .scaleExtent([0.1, 4])
    .on('zoom', event => {
      container.attr('transform', event.transform);
      currentZoom = event.transform.k;
      elZoomLabel.textContent = `ZOOM: ${Math.round(currentZoom * 100)}%`;
    });

  svgSelection = svg;
  svg.call(zoomBehavior);

  // ── Deep-copy nodes/edges for simulation ──────────────────────
  const nodes = graphData.nodes.map(n => ({ ...n, x: W / 2 + (Math.random() - 0.5) * 200, y: H / 2 + (Math.random() - 0.5) * 200 }));
  const nodeById = new Map(nodes.map(n => [n.id, n]));

  const edges = graphData.edges.map(e => ({
    ...e,
    source: nodeById.get(e.source) || e.source,
    target: nodeById.get(e.target) || e.target,
  }));

  // ── Simulation ────────────────────────────────────────────────
  simulation = d3.forceSimulation(nodes)
    .force('link', d3.forceLink(edges).id(d => d.id).distance(d => 120 + (d.weight || 1) * 20).strength(0.5))
    .force('charge', d3.forceManyBody().strength(-400))
    .force('center', d3.forceCenter(W / 2, H / 2))
    .force('collision', d3.forceCollide().radius(40))
    .alphaDecay(0.025);

  // ── Links ─────────────────────────────────────────────────────
  const linkGroup = container.append('g').attr('class', 'links');

  const linkSel = linkGroup.selectAll('line')
    .data(edges)
    .join('line')
    .attr('class', 'link')
    .attr('stroke', d => EDGE_COLORS[d.type] || '#39ff14')
    .attr('stroke-width', d => d.type === 'extends' || d.type === 'implements' ? 1.5 : 1)
    .attr('stroke-dasharray', d => d.type === 'uses' ? '4,3' : d.type === 'calls' ? '6,3' : null)
    .attr('marker-end', d => `url(#arrow-${d.type})`);

  // ── Flow particles ────────────────────────────────────────────
  const particleGroup = container.append('g').attr('class', 'particles');

  // ── Nodes ─────────────────────────────────────────────────────
  const nodeGroup = container.append('g').attr('class', 'nodes');

  const nodeSel = nodeGroup.selectAll('g')
    .data(nodes)
    .join('g')
    .attr('class', 'node-group')
    .call(d3.drag()
      .on('start', (event, d) => {
        if (!event.active) simulation.alphaTarget(0.3).restart();
        d.fx = d.x; d.fy = d.y;
      })
      .on('drag', (event, d) => { d.fx = event.x; d.fy = event.y; })
      .on('end', (event, d) => {
        if (!event.active) simulation.alphaTarget(0);
        d.fx = null; d.fy = null;
      })
    )
    .on('click', (event, d) => {
      event.stopPropagation();
      selectNode(d.id);
      animateRipple(container, d.x, d.y, NODE_COLORS[d.type] || '#39ff14');
    })
    .on('mouseover', (event, d) => showTooltip(event, d))
    .on('mousemove', (event) => moveTooltip(event))
    .on('mouseout', () => hideTooltip());

  // Outer glow ring (breathing)
  nodeSel.append('circle')
    .attr('class', 'node-outer')
    .attr('r', 20)
    .attr('fill', 'none')
    .attr('stroke', d => NODE_COLORS[d.type] || '#39ff14')
    .attr('stroke-width', 1)
    .attr('opacity', 0.3)
    .attr('filter', 'url(#glow)');

  // Mid ring
  nodeSel.append('circle')
    .attr('class', 'node-mid')
    .attr('r', 15)
    .attr('fill', d => `${NODE_COLORS[d.type] || '#39ff14'}18`)
    .attr('stroke', d => NODE_COLORS[d.type] || '#39ff14')
    .attr('stroke-width', 0.5)
    .attr('opacity', 0.5);

  // Inner core
  nodeSel.append('circle')
    .attr('class', 'node-inner')
    .attr('r', 10)
    .attr('fill', d => `${NODE_COLORS[d.type] || '#39ff14'}30`)
    .attr('stroke', d => NODE_COLORS[d.type] || '#39ff14')
    .attr('stroke-width', 1.5)
    .attr('filter', 'url(#glow)');

  // Center dot
  nodeSel.append('circle')
    .attr('r', 3)
    .attr('fill', d => NODE_COLORS[d.type] || '#39ff14')
    .attr('filter', 'url(#glow-strong)');

  // Label
  nodeSel.append('text')
    .attr('class', 'node-label')
    .attr('dy', 28)
    .attr('text-anchor', 'middle')
    .attr('font-size', 10)
    .attr('font-weight', 600)
    .attr('fill', d => NODE_COLORS[d.type] || '#39ff14')
    .attr('letter-spacing', '0.05em')
    .text(d => d.label);

  nodeSel.append('text')
    .attr('class', 'node-label')
    .attr('dy', 40)
    .attr('text-anchor', 'middle')
    .attr('font-size', 8)
    .attr('fill', 'rgba(168,216,168,0.45)')
    .text(d => `[${d.type.toUpperCase()}]`);

  // Click on background to deselect
  svg.on('click', () => {
    selectedNodeId = null;
    elStSelected.textContent = 'NONE';
    elHlBadge.style.display = 'none';
    applyHighlight(linkSel, nodeSel, null, edges);
    renderPanel();
  });

  // ── Breathing animation ───────────────────────────────────────
  startBreathing(nodeSel, nodes);

  // ── Flow particles ────────────────────────────────────────────
  startFlowParticles(particleGroup, edges, nodes);

  // ── Simulation tick ───────────────────────────────────────────
  simulation.on('tick', () => {
    linkSel
      .attr('x1', d => d.source.x)
      .attr('y1', d => d.source.y)
      .attr('x2', d => d.target.x)
      .attr('y2', d => d.target.y);

    nodeSel.attr('transform', d => `translate(${d.x},${d.y})`);
  });

  // Apply existing highlight if a node was selected
  if (selectedNodeId) {
    applyHighlight(linkSel, nodeSel, selectedNodeId, edges);
  }
}

// ── Breathing Animation ────────────────────────────────────────────────────

function startBreathing(nodeSel, nodes) {
  nodes.forEach((d, i) => {
    const delay = i * 380;
    const duration = 2200 + i * 150;
    const group = nodeSel.filter(n => n.id === d.id);

    function breathe() {
      group.select('.node-outer')
        .transition().duration(duration).ease(d3.easeSinInOut)
        .attr('r', 24).attr('opacity', 0.5)
        .transition().duration(duration).ease(d3.easeSinInOut)
        .attr('r', 18).attr('opacity', 0.15)
        .on('end', breathe);
    }

    setTimeout(breathe, delay);

    function pulseInner() {
      group.select('.node-inner')
        .transition().duration(duration * 0.8).ease(d3.easeSinInOut)
        .attr('r', 12)
        .transition().duration(duration * 0.8).ease(d3.easeSinInOut)
        .attr('r', 9)
        .on('end', pulseInner);
    }
    setTimeout(pulseInner, delay + 200);
  });
}

// ── Flow Particles ─────────────────────────────────────────────────────────

function startFlowParticles(group, edges, nodes) {
  const nodeById = new Map(nodes.map(n => [n.id, n]));

  edges.forEach((edge, i) => {
    const color = EDGE_COLORS[edge.type] || '#39ff14';
    const delay = i * 600;

    function spawnParticle() {
      const src = typeof edge.source === 'object' ? edge.source : nodeById.get(edge.source);
      const tgt = typeof edge.target === 'object' ? edge.target : nodeById.get(edge.target);
      if (!src || !tgt) { setTimeout(spawnParticle, 1200); return; }

      const particle = group.append('circle')
        .attr('r', 2.5)
        .attr('fill', color)
        .attr('opacity', 0.9)
        .attr('filter', 'url(#glow)')
        .attr('cx', src.x || 0)
        .attr('cy', src.y || 0);

      const duration = 1200 + Math.random() * 600;

      particle.transition()
        .duration(duration)
        .ease(d3.easeLinear)
        .attrTween('cx', () => t => (src.x || 0) + ((tgt.x || 0) - (src.x || 0)) * t)
        .attrTween('cy', () => t => (src.y || 0) + ((tgt.y || 0) - (src.y || 0)) * t)
        .attrTween('opacity', () => t => t < 0.1 ? t * 9 : t > 0.8 ? (1 - t) * 5 : 0.9)
        .on('end', () => {
          particle.remove();
          setTimeout(spawnParticle, 400 + Math.random() * 800);
        });
    }

    setTimeout(spawnParticle, delay);
  });
}

// ── Ripple Effect ──────────────────────────────────────────────────────────

function animateRipple(container, x, y, color) {
  const ripple = container.append('circle')
    .attr('cx', x).attr('cy', y)
    .attr('r', 12).attr('fill', 'none')
    .attr('stroke', color).attr('stroke-width', 2).attr('opacity', 0.8);

  ripple.transition().duration(600).ease(d3.easeCircleOut)
    .attr('r', 45).attr('opacity', 0)
    .on('end', () => ripple.remove());
}

// ── Node Selection & Highlight ─────────────────────────────────────────────

function selectNode(nodeId) {
  selectedNodeId = nodeId;
  elStSelected.textContent = nodeId || 'NONE';
  elHlBadge.style.display = nodeId ? 'block' : 'none';

  // Update active state in panel
  document.querySelectorAll('.node-item').forEach(el => {
    el.classList.toggle('active', el.dataset.id === nodeId);
  });

  // Apply D3 highlight
  const svg = d3.select('#graph-svg');
  const linkSel = svg.selectAll('.link');
  const nodeSel = svg.selectAll('.node-group');
  const edges = graphData.edges.map(e => ({
    ...e,
    source: e.source?.id || e.source,
    target: e.target?.id || e.target,
  }));
  applyHighlight(linkSel, nodeSel, nodeId, edges);
  renderInspector();
}

function applyHighlight(linkSel, nodeSel, nodeId, edges) {
  if (!nodeId) {
    linkSel.classed('faded', false).classed('highlighted', false).attr('stroke-opacity', 0.6);
    nodeSel.classed('faded', false).attr('opacity', 1);
    return;
  }

  // BFS up to 2 hops
  const connected1 = new Set();
  const connected2 = new Set();

  edges.forEach(e => {
    const src = e.source?.id || e.source;
    const tgt = e.target?.id || e.target;
    if (src === nodeId || tgt === nodeId) {
      connected1.add(src);
      connected1.add(tgt);
    }
  });

  edges.forEach(e => {
    const src = e.source?.id || e.source;
    const tgt = e.target?.id || e.target;
    if (connected1.has(src) || connected1.has(tgt)) {
      connected2.add(src);
      connected2.add(tgt);
    }
  });

  const highlightedEdges = new Set();
  edges.forEach(e => {
    const src = e.source?.id || e.source;
    const tgt = e.target?.id || e.target;
    if (connected2.has(src) && connected2.has(tgt)) highlightedEdges.add(`${src}-${tgt}`);
  });

  linkSel
    .classed('faded', d => {
      const src = d.source?.id || d.source;
      const tgt = d.target?.id || d.target;
      return !highlightedEdges.has(`${src}-${tgt}`);
    })
    .classed('highlighted', d => {
      const src = d.source?.id || d.source;
      const tgt = d.target?.id || d.target;
      return highlightedEdges.has(`${src}-${tgt}`);
    })
    .attr('stroke-opacity', d => {
      const src = d.source?.id || d.source;
      const tgt = d.target?.id || d.target;
      return highlightedEdges.has(`${src}-${tgt}`) ? 1 : 0.05;
    });

  nodeSel
    .classed('faded', d => !connected2.has(d.id))
    .attr('opacity', d => connected2.has(d.id) ? 1 : 0.1);
}

// ── Tooltip ────────────────────────────────────────────────────────────────

function showTooltip(event, d) {
  const color = NODE_COLORS[d.type] || '#39ff14';
  elTooltip.innerHTML = `
    <div class="tt-name" style="color:${color}">◉ ${escHtml(d.label)}</div>
    <div class="tt-row"><span class="k">TYPE</span><span class="v" style="color:${color}">${d.type.toUpperCase()}</span></div>
    <div class="tt-row"><span class="k">PACKAGE</span><span class="v" style="font-size:9px">${escHtml(d.pkg)}</span></div>
    <div class="tt-row"><span class="k">LOC</span><span class="v">${d.linesOfCode}</span></div>
    <div class="tt-row"><span class="k">COMPLEXITY</span><span class="v">${d.complexity}</span></div>
    <div class="tt-row"><span class="k">METHODS</span><span class="v">${d.methods?.length || 0}</span></div>
    <div style="margin-top:6px;font-size:9px;color:rgba(168,216,168,0.4);border-top:1px solid rgba(57,255,20,0.1);padding-top:5px">${escHtml(d.description || '')}</div>
  `;
  elTooltip.style.opacity = '1';
  moveTooltip(event);
}

function moveTooltip(event) {
  const x = event.clientX + 16;
  const y = event.clientY - 10;
  elTooltip.style.left = `${x}px`;
  elTooltip.style.top  = `${y}px`;
}

function hideTooltip() {
  elTooltip.style.opacity = '0';
}

// ── Inline Parser (browser fallback) ──────────────────────────────────────

function inlineParse(files) {
  const fileResults = [];
  for (const f of files) {
    const classes = inlineParseJava(f.name, f.content);
    fileResults.push({ filename: f.name, classes });
  }
  const sourceMap = new Map(files.map(f => [f.name, f.content]));
  return inlineBuildGraph(fileResults, sourceMap);
}

function inlineParseJava(filename, source) {
  const classes = [];
  const pkg = (source.match(/^\s*package\s+([\w.]+)\s*;/m) || [])[1] || 'default';
  const lines = source.split('\n').length;
  const stripped = source.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/\/\/[^\n]*/g, ' ');
  const re = /((?:@\w+(?:\([^)]*\))?\s*)*)((?:(?:public|protected|private|static|final|abstract)\s+)*)(class|interface|enum)\s+(\w+)(?:<[^>]*>)?\s*(?:extends\s+([\w<>, ]+?))?\s*(?:implements\s+([\w<>, ]+?))?\s*\{/g;
  let m;
  while ((m = re.exec(stripped)) !== null) {
    const anns = (m[1].match(/@(\w+)/g) || []).map(a => a.slice(1));
    const mods = m[2] || '';
    const kind = m[3];
    const name = m[4];
    let type = kind === 'interface' ? 'interface' : kind === 'enum' ? 'enum' : mods.includes('abstract') ? 'abstract' : 'class';
    if (anns.some(a => ['Service','Component'].includes(a))) type = 'service';
    if (anns.some(a => ['Controller','RestController'].includes(a))) type = 'controller';
    if (anns.some(a => ['Repository'].includes(a))) type = 'repository';
    const superClass = m[5]?.trim().split(/[<,\s]/)[0].trim() || undefined;
    const interfaces = (m[6] || '').split(',').map(i => i.trim().split(/[<\s]/)[0].trim()).filter(Boolean);
    classes.push({ name, type, pkg, superClass, interfaces, methods: [], fieldTypes: [], linesOfCode: lines });
  }
  return classes;
}

function inlineBuildGraph(fileResults, sourceMap) {
  const nodeMap = new Map();
  const edges = [];
  fileResults.forEach(({ classes }) => classes.forEach(c => {
    if (!nodeMap.has(c.name)) {
      nodeMap.set(c.name, { id: c.name, label: c.name, type: c.type, pkg: c.pkg, methods: [], fields: [], linesOfCode: c.linesOfCode, complexity: 1, description: `${c.type} in ${c.pkg}` });
    }
  }));
  fileResults.forEach(({ classes }) => classes.forEach(c => {
    if (!nodeMap.has(c.name)) return;
    if (c.superClass && nodeMap.has(c.superClass)) edges.push({ source: c.name, target: c.superClass, type: 'extends', weight: 3 });
    c.interfaces.forEach(i => { if (nodeMap.has(i)) edges.push({ source: c.name, target: i, type: 'implements', weight: 3 }); });
  }));
  const seen = new Set();
  return { nodes: Array.from(nodeMap.values()), edges: edges.filter(e => { const k = `${e.source}-${e.target}-${e.type}`; if (seen.has(k)) return false; seen.add(k); return true; }), errors: [], sourceFiles: fileResults.map(f => f.filename) };
}

// ── Utilities ──────────────────────────────────────────────────────────────

function escHtml(str) {
  return String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

// ── Init ───────────────────────────────────────────────────────────────────

loadGraph(DEMO_DATA, 'demo');
