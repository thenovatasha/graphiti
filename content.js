
// Detect pushState/replaceState/back/forward navigations
(function() {
  const notify = () => {
    chrome.runtime.sendMessage({
      type: "SPA_ROUTE",
      url: location.href,
      title: document.title
    });
  };

  const wrap = (type) => {
    const orig = history[type];
    return function() {
      const ret = orig.apply(this, arguments);
      setTimeout(notify, 0);
      return ret;
    };
  };

  history.pushState = wrap('pushState');
  history.replaceState = wrap('replaceState');
  window.addEventListener('popstate', notify);
})();
