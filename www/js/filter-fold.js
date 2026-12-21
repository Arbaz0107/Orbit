/* Collapsible filters: the subject / chapter / sort row folds away behind one "Filters" button
   next to the search box (same pattern as the Formula Vault). Used by Notes and Library. */
(function () {
  function init(searchId, selectId) {
    var search = document.getElementById(searchId);
    var sel = document.getElementById(selectId);
    if (!search || !sel) return;
    var fold = sel.parentElement;            // the 3-column filter row
    var searchBox = search.parentElement;    // the relative wrapper around the input
    if (!fold || !searchBox || searchBox.dataset.foldInit) return;
    searchBox.dataset.foldInit = '1';

    var row = document.createElement('div');
    row.className = 'o2-srow';
    searchBox.parentNode.insertBefore(row, searchBox);
    row.appendChild(searchBox);
    searchBox.style.flex = '1 1 auto';
    searchBox.style.minWidth = '0';

    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'o2-fbtn';
    btn.setAttribute('aria-label', 'Filters');
    btn.innerHTML = '<i class="ph-bold ph-funnel"></i><span>Filters</span><em class="hidden"></em>';
    row.appendChild(btn);

    fold.classList.add('o2-fold');
    btn.onclick = function () { fold.classList.toggle('o2-fold-open'); };

    function count() {
      var n = 0;
      fold.querySelectorAll('select').forEach(function (s) {
        var isSort = /Sort$/.test(s.id);
        if (isSort) { if (s.value && s.value !== 'recent') n++; }
        else if (s.selectedIndex > 0) n++;
      });
      var em = btn.querySelector('em');
      em.textContent = n; em.classList.toggle('hidden', !n);
    }
    fold.addEventListener('change', count);
    // selects are filled by the app at render time, so recount on every render of this list too
    var tries = 0, t = setInterval(function () { count(); if (++tries > 20) clearInterval(t); }, 500);
    count();
  }
  function boot() {
    init('notesSearchInput', 'notesFilterSubject');
    init('libSearch', 'libFilterSubject');
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();
