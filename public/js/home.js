// Home page: filter the tag cards as you type.
(function () {
  var input = document.getElementById('tag-search');
  var cards = document.querySelectorAll('#tag-grid .tag-card');
  var none = document.getElementById('no-tags');
  input.addEventListener('input', function () {
    var q = input.value.trim().toLowerCase();
    var shown = 0;
    cards.forEach(function (c) {
      var match = !q || c.dataset.search.indexOf(q) !== -1;
      c.hidden = !match;
      if (match) shown++;
    });
    none.hidden = shown > 0;
  });
  document.getElementById('tag-search-form').addEventListener('submit', function (e) {
    e.preventDefault();
    var first = Array.from(cards).find(function (c) {
      return !c.hidden;
    });
    if (first && input.value.trim()) location.href = first.href;
  });
})();
