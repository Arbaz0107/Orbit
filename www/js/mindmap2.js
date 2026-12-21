/* CMA Orbit — Mind map per subject (additive).
   Data: AppState.mindMaps[paperId] = { nodes: [...], edges: [...] }
   - Root node = subject name, chapter nodes are added automatically from the syllabus.
   - Topic nodes are added by the user (+ Topic), can be renamed / deleted.
   - Positions are auto (tree layout) until the user drags a node; then it is kept as manual.
   Stored inside AppState, so it is part of the normal save and the full backup. */
(function () {
  var NODE_W = 160, NODE_H = 78, SLOT = 184, LEVEL = 124, PAD = 24;
  /* Node heights: chapter cards are tall (name + progress), root is medium, topics are pills. */
  function hOf(n) { return n && n.kind === 'chapter' ? 78 : (n && n.kind === 'root' ? 76 : 44); }
  var STATUS_BG = { done: '#7EDDA0', progress: '#FFD95A', pending: '#FFFFFF' };
  var mm = { paperId: null, zoom: 1, sel: null };
  var drag = null;
  var lastW = 0;

  function findPaper(id) {
    var lvls = ['INTER', 'FINAL'];
    for (var li = 0; li < lvls.length; li++) {
      var lvl = lvls[li];
      var groups = (SYLLABUS[lvl] && SYLLABUS[lvl].groups) || {};
      var gks = Object.keys(groups);
      for (var gi = 0; gi < gks.length; gi++) {
        var papers = groups[gks[gi]].papers || [];
        for (var pi = 0; pi < papers.length; pi++) {
          if (papers[pi].id === id) return { paper: papers[pi], lvl: lvl, gk: gks[gi] };
        }
      }
    }
    return null;
  }

  function chStatus(c) {
    return c.completedLectures >= c.totalLectures ? 'done' : (c.completedLectures > 0 ? 'progress' : 'pending');
  }

  function getMap(paper) {
    if (!AppState.mindMaps || typeof AppState.mindMaps !== 'object') AppState.mindMaps = {};
    var m = AppState.mindMaps[paper.id];
    if (!m || !Array.isArray(m.nodes) || !Array.isArray(m.edges)) {
      m = { nodes: [], edges: [] };
      AppState.mindMaps[paper.id] = m;
    }
    var has = {};
    m.nodes.forEach(function (n) { has[n.id] = true; });
    if (!has.root) { m.nodes.unshift({ id: 'root', kind: 'root', label: paper.name }); has.root = true; }
    (paper.chapters || []).forEach(function (c) {
      var id = 'ch_' + c.id;
      if (!has[id]) {
        m.nodes.push({ id: id, kind: 'chapter', chapterId: c.id, label: c.name });
        m.edges.push({ from: 'root', to: id });
        has[id] = true;
      }
    });
    m.nodes.forEach(function (n) {
      if (n.kind !== 'chapter') return;
      var c = (paper.chapters || []).find(function (x) { return x.id === n.chapterId; });
      if (c) n.label = c.name;
    });
    return m;
  }

  /* Tree layout: leaves get consecutive slots, parents sit above the middle of their children. */
  function treeLayout(m) {
    var byId = {}, kids = {};
    m.nodes.forEach(function (n) { byId[n.id] = n; });
    m.edges.forEach(function (e) {
      if (byId[e.from] && byId[e.to]) (kids[e.from] = kids[e.from] || []).push(e.to);
    });
    var pos = {}, seen = {}, cursor = 0;
    function place(id, depth) {
      seen[id] = true;
      var ch = (kids[id] || []).filter(function (c) { return !seen[c]; });
      if (!ch.length) { pos[id] = { x: cursor * SLOT, y: depth * LEVEL }; cursor += 1; return; }
      ch.forEach(function (c) { place(c, depth + 1); });
      var xs = ch.filter(function (c) { return pos[c]; }).map(function (c) { return pos[c].x; });
      var mid = xs.length ? (Math.min.apply(null, xs) + Math.max.apply(null, xs)) / 2 : cursor * SLOT;
      pos[id] = { x: mid, y: depth * LEVEL };
    }
    if (byId.root) place('root', 0);
    m.nodes.forEach(function (n) {
      if (!pos[n.id]) { pos[n.id] = { x: cursor * SLOT, y: LEVEL }; cursor += 1; }
    });
    return pos;
  }

  function positions(m) {
    var auto = treeLayout(m), pos = {};
    m.nodes.forEach(function (n) {
      pos[n.id] = (n.manual && typeof n.x === 'number' && typeof n.y === 'number') ? { x: n.x, y: n.y } : auto[n.id];
    });
    return pos;
  }

  /* Find a free slot just below the parent, alternating right / left, so a new topic never lands on another node. */
  function freeSpot(pos, parentId) {
    var p = pos[parentId] || { x: 0, y: 0 };
    var y = p.y + LEVEL;
    function taken(x) {
      return Object.keys(pos).some(function (id) {
        var q = pos[id];
        return Math.abs(q.y - y) < NODE_H && Math.abs(q.x - x) < NODE_W + 12;
      });
    }
    for (var k = 0; k < 40; k++) {
      var step = Math.ceil(k / 2) * (NODE_W + 18);
      var x = p.x + (k === 0 ? 0 : (k % 2 ? step : -step));
      if (!taken(x)) return { x: x, y: y };
    }
    return { x: p.x, y: y + LEVEL };
  }

  function lineDiv(x, y, w, h) {
    return '<div class="mm-ln" style="left:' + (x - 1) + 'px;top:' + y + 'px;width:' + w + 'px;height:' + Math.max(0, h) + 'px"></div>';
  }

  function render() {
    var info = findPaper(mm.paperId);
    var canvas = document.getElementById('mmCanvas');
    if (!info || !canvas) return;
    var paper = info.paper, m = getMap(paper), pos = positions(m);
    var ids = Object.keys(pos);
    var minX = 0, maxX = 0, maxY = 0;
    if (ids.length) {
      minX = Infinity; maxX = -Infinity;
      ids.forEach(function (id) {
        minX = Math.min(minX, pos[id].x);
        maxX = Math.max(maxX, pos[id].x);
        maxY = Math.max(maxY, pos[id].y);
      });
    }
    var ox = -minX + NODE_W / 2 + PAD, oy = PAD;
    lastW = maxX - minX + NODE_W + PAD * 2;
    canvas.style.width = lastW + 'px';
    canvas.style.height = (maxY + NODE_H + PAD * 2 + 40) + 'px';
    canvas.style.zoom = mm.zoom;

    var byId = {};
    m.nodes.forEach(function (n) { byId[n.id] = n; });
    var html = '';
    m.edges.forEach(function (e) {
      var a = pos[e.from], b = pos[e.to];
      if (!a || !b) return;
      var ax = a.x + ox, ay = a.y + oy + hOf(byId[e.from]), bx = b.x + ox, by = b.y + oy;
      var mid = (ay + by) / 2;
      html += lineDiv(ax, ay, 2, mid - ay);
      if (Math.abs(ax - bx) > 1) html += lineDiv(Math.min(ax, bx), mid, Math.abs(ax - bx) + 2, 2);
      html += lineDiv(bx, mid, 2, by - mid);
    });

    m.nodes.forEach(function (n) {
      var p = pos[n.id];
      if (!p) return;
      var left = p.x + ox - NODE_W / 2, top = p.y + oy;
      var kind = n.kind === 'root' ? 'root' : (n.kind === 'chapter' ? 'chapter' : 'topic');
      var cls = 'mm-node ' + kind + (mm.sel === n.id ? ' sel' : '');
      var bg = '', inner = '<span class="mm-tx">' + escapeHtml(n.label) + '</span>';
      if (n.kind === 'topic') {
        /* Learned / Revised marks: small badges before the topic name */
        inner = (n.learned ? '<span class="mm-bd l" aria-label="Learned">&#10003;</span>' : '') +
          (n.revised ? '<span class="mm-bd r" aria-label="Revised">&#8635;</span>' : '') + inner;
      }
      if (n.kind === 'chapter') {
        var c = (paper.chapters || []).find(function (x) { return x.id === n.chapterId; });
        if (c) {
          var stt = chStatus(c);
          cls += ' mm-' + (stt === 'done' ? 'done' : (stt === 'progress' ? 'prog' : 'todo'));
          var tot = Number(c.totalLectures) || 0, dn = Number(c.completedLectures) || 0;
          var pct = tot ? Math.min(100, Math.round(dn / tot * 100)) : 0;
          inner = '<span class="mm-ct">' + escapeHtml(n.label) + '</span>' +
            '<span class="mm-pb"><i style="width:' + pct + '%"></i></span>' +
            '<span class="mm-cn">' + dn + ' / ' + tot + ' lectures</span>';
        }
      }
      html += '<div class="' + cls + '" role="button" tabindex="0" title="' + escapeHtml(n.label) + '" data-id="' + escapeHtml(n.id) + '" style="left:' + left + 'px;top:' + top + 'px;width:' + NODE_W + 'px;height:' + hOf(n) + 'px;' + bg + '">' + inner + '</div>';
    });
    canvas.innerHTML = html;
    renderBar(m);
  }

  function renderBar(m) {
    var bar = document.getElementById('mmBar');
    if (!bar) return;
    var n = mm.sel ? m.nodes.find(function (x) { return x.id === mm.sel; }) : null;
    var hasChapters = m.nodes.some(function (x) { return x.kind === 'chapter'; });
    var label = n ? n.label : (hasChapters ? 'Tap a node to select it' : 'No chapters in this subject yet. Add topics with + Topic.');
    var btns = '<div class="mm-zoom"><button type="button" onclick="mmZoomBy(-0.1)" aria-label="Zoom out">−</button>' +
      '<button type="button" onclick="mmFit()">Fit</button>' +
      '<button type="button" onclick="mmZoomBy(0.1)" aria-label="Zoom in">+</button></div>' +
      '<button type="button" class="mm-pri" onclick="mmAddTopic()">+ Topic</button>';
    if (n) {
      if (n.kind === 'chapter') btns += '<button type="button" class="mm-pri2" onclick="mmOpenChapter()">Open chapter</button>';
      if (n.kind === 'topic') {
        btns += '<button type="button" class="mm-tog l" aria-pressed="' + (n.learned ? 'true' : 'false') + '" onclick="mmToggle(\'learned\')">' + (n.learned ? '&#10003; ' : '') + 'Learned</button>';
        btns += '<button type="button" class="mm-tog r" aria-pressed="' + (n.revised ? 'true' : 'false') + '" onclick="mmToggle(\'revised\')">' + (n.revised ? '&#8635; ' : '') + 'Revised</button>';
      }
      if (n.kind !== 'chapter') btns += '<button type="button" onclick="mmRename()">Rename</button>';
      if (n.kind === 'topic') btns += '<button type="button" onclick="mmDelete()">Delete</button>';
    }
    bar.innerHTML = '<div class="mm-lbl">' + escapeHtml(label) + '</div><div class="mm-btns">' + btns + '</div>';
  }

  /* ---------- pointer: tap to select, drag to move ---------- */
  function onDown(e) {
    var el = e.target && e.target.closest ? e.target.closest('.mm-node') : null;
    if (!el) return;
    var info = findPaper(mm.paperId);
    if (!info) return;
    var m = getMap(info.paper);
    var id = el.getAttribute('data-id');
    var n = m.nodes.find(function (x) { return x.id === id; });
    if (!n) return;
    var p = positions(m)[id];
    drag = { id: id, el: el, sx: e.clientX, sy: e.clientY, ox0: p.x, oy0: p.y, moved: false, dx: 0, dy: 0 };
    try { el.setPointerCapture(e.pointerId); } catch (err) {}
  }

  function onMove(e) {
    if (!drag) return;
    var dx = (e.clientX - drag.sx) / mm.zoom, dy = (e.clientY - drag.sy) / mm.zoom;
    if (!drag.moved && Math.abs(dx) + Math.abs(dy) < 6 * mm.zoom) return;
    drag.moved = true;
    drag.dx = dx; drag.dy = dy;
    drag.el.style.transform = 'translate(' + dx + 'px,' + dy + 'px)';
    drag.el.style.zIndex = 5;
  }

  function onUp() {
    if (!drag) return;
    var d = drag;
    drag = null;
    if (!d.moved) { mm.sel = d.id; render(); return; }
    var info = findPaper(mm.paperId);
    if (!info) return;
    var n = getMap(info.paper).nodes.find(function (x) { return x.id === d.id; });
    if (n) {
      n.manual = true;
      n.x = d.ox0 + d.dx;
      n.y = d.oy0 + d.dy;
    }
    mm.sel = d.id;
    saveState();
    render();
  }

  /* ---------- actions ---------- */
  function selectedNode(m) {
    return mm.sel ? m.nodes.find(function (x) { return x.id === mm.sel; }) : null;
  }

  window.mmAddTopic = function () {
    var info = findPaper(mm.paperId);
    if (!info) return;
    var m = getMap(info.paper);
    askInput('New topic', 'Topic name (e.g. Ratio analysis)', '', 'text', function (val) {
      var name = String(val || '').trim();
      if (!name) { showToast('Please enter a name'); return false; }
      var parent = selectedNode(m) ? selectedNode(m).id : 'root';
      var id = 't_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
      var spot = freeSpot(positions(m), parent);
      m.nodes.push({ id: id, kind: 'topic', label: name, manual: true, x: spot.x, y: spot.y });
      m.edges.push({ from: parent, to: id });
      mm.sel = id;
      saveState();
      render();
      showToast('Topic added');
    });
  };

  window.mmToggle = function (k) {
    var info = findPaper(mm.paperId);
    if (!info) return;
    var n = selectedNode(getMap(info.paper));
    if (!n || n.kind !== 'topic') return;
    if (k !== 'learned' && k !== 'revised') return;
    n[k] = !n[k];
    saveState();
    render();
  };

  window.mmRename = function () {
    var info = findPaper(mm.paperId);
    if (!info) return;
    var n = selectedNode(getMap(info.paper));
    if (!n || n.kind === 'chapter') return;
    askInput('Rename', 'Name', n.label, 'text', function (val) {
      var name = String(val || '').trim();
      if (!name) { showToast('Name cannot be empty'); return false; }
      n.label = name;
      saveState();
      render();
    });
  };

  window.mmDelete = function () {
    var info = findPaper(mm.paperId);
    if (!info) return;
    var m = getMap(info.paper);
    var n = selectedNode(m);
    if (!n || n.kind !== 'topic') return;
    var gone = {};
    (function collect(id) {
      gone[id] = true;
      m.edges.forEach(function (e) { if (e.from === id && !gone[e.to]) {
        var child = m.nodes.find(function (x) { return x.id === e.to; });
        if (child && child.kind === 'topic') collect(e.to);
      } });
    })(n.id);
    m.nodes = m.nodes.filter(function (x) { return !gone[x.id]; });
    m.edges = m.edges.filter(function (e) { return !gone[e.from] && !gone[e.to]; });
    mm.sel = null;
    saveState();
    render();
    showToast('Topic removed');
  };

  window.mmOpenChapter = function () {
    var info = findPaper(mm.paperId);
    if (!info) return;
    var n = selectedNode(getMap(info.paper));
    if (!n || n.kind !== 'chapter') return;
    closeMindMap();
    AppState.activeLevel = info.lvl;
    AppState.activeGroup = info.gk;
    AppState.selectedSubjectId = info.paper.id;
    saveState();
    if (typeof switchTab === 'function') switchTab('study');
    try { renderStudyTab(); } catch (e) {}
  };

  window.mmAutoLayout = function () {
    var info = findPaper(mm.paperId);
    if (!info) return;
    getMap(info.paper).nodes.forEach(function (n) { delete n.manual; delete n.x; delete n.y; });
    saveState();
    render();
    showToast('Layout reset');
  };

  window.mmZoomBy = function (d) {
    mm.zoom = Math.max(0.5, Math.min(1.6, Math.round((mm.zoom + d) * 10) / 10));
    render();
  };

  window.mmFit = function () {
    var sc = document.getElementById('mmScroll');
    var avail = sc ? sc.clientWidth - 16 : 360;
    mm.zoom = lastW > 0 ? Math.max(0.5, Math.min(1, Math.floor((avail / lastW) * 10) / 10)) : 1;
    render();
    if (sc) { try { sc.scrollTo({ left: 0, top: 0 }); } catch (e) { sc.scrollLeft = 0; sc.scrollTop = 0; } }
  };

  window.openMindMap = function () {
    var info = findPaper(AppState.selectedSubjectId);
    if (!info) { showToast('Select a subject first'); return; }
    mm.paperId = info.paper.id;
    mm.sel = null;
    mm.zoom = 1;
    getMap(info.paper);
    saveState();
    document.getElementById('mmTitle').textContent = info.paper.name;
    document.getElementById('mmSub').textContent = info.paper.code + ' · Mind map';
    document.getElementById('mindMapModal').classList.remove('hidden');
    render();
    window.mmFit();
  };

  window.closeMindMap = function () {
    var modal = document.getElementById('mindMapModal');
    if (modal) modal.classList.add('hidden');
  };

  /* Pinch to zoom: two pointers on the scroll area. */
  var pts = {}, pinch = null;
  function pinchDist() {
    var v = Object.keys(pts).map(function (k) { return pts[k]; });
    return Math.hypot(v[0].x - v[1].x, v[0].y - v[1].y) || 1;
  }
  function onScrollDown(e) {
    pts[e.pointerId] = { x: e.clientX, y: e.clientY };
    if (Object.keys(pts).length === 2) { pinch = { d0: pinchDist(), z0: mm.zoom }; drag = null; }
  }
  function onScrollMove(e) {
    if (!pts[e.pointerId]) return;
    pts[e.pointerId] = { x: e.clientX, y: e.clientY };
    if (pinch && Object.keys(pts).length === 2) {
      var z = Math.max(0.5, Math.min(1.6, pinch.z0 * pinchDist() / pinch.d0));
      z = Math.round(z * 20) / 20;
      if (z !== mm.zoom) { mm.zoom = z; var c = document.getElementById('mmCanvas'); if (c) c.style.zoom = z; }
    }
  }
  function onScrollUp(e) {
    delete pts[e.pointerId];
    if (Object.keys(pts).length < 2) pinch = null;
  }

  function init() {
    var c = document.getElementById('mmCanvas');
    var sc = document.getElementById('mmScroll');
    if (!c) return;
    c.addEventListener('pointerdown', onDown);
    c.addEventListener('keydown', function (e) {
      var el = e.target && e.target.closest ? e.target.closest('.mm-node') : null;
      if (!el || (e.key !== 'Enter' && e.key !== ' ')) return;
      e.preventDefault();
      mm.sel = el.getAttribute('data-id');
      render();
    });
    if (sc) {
      sc.addEventListener('pointerdown', onScrollDown);
      sc.addEventListener('pointermove', onScrollMove);
      sc.addEventListener('pointerup', onScrollUp);
      sc.addEventListener('pointercancel', onScrollUp);
    }
    document.addEventListener('pointermove', onMove);
    document.addEventListener('pointerup', onUp);
    document.addEventListener('pointercancel', onUp);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
