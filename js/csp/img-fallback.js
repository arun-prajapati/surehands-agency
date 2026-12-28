/* Image fallbacks without inline onerror="" handlers (so the site works under a CSP without 'unsafe-inline').
   Put data-fallback on an <img>:
     hide              hide the image
     next:flex|block|grid   hide the image and show its next sibling with that display
     hide-parent       hide the image's parent
     remove            remove the image
     remove-closest:SEL     remove the closest ancestor matching SEL
     src:URL           load URL instead (once)
   Error events don't bubble, so this listens in the capture phase. Load it in <head>, before any <img>. */
(function () {
  document.addEventListener(
    "error",
    function (e) {
      var el = e.target;
      if (!el || el.tagName !== "IMG") return;
      var rule = el.getAttribute("data-fallback");
      if (!rule) return;
      el.removeAttribute("data-fallback");
      var i = rule.indexOf(":");
      var action = i < 0 ? rule : rule.slice(0, i);
      var arg = i < 0 ? "" : rule.slice(i + 1);
      if (action === "hide") el.style.display = "none";
      else if (action === "next") {
        el.style.display = "none";
        if (el.nextElementSibling) el.nextElementSibling.style.display = arg || "block";
      } else if (action === "hide-parent") {
        if (el.parentElement) el.parentElement.style.display = "none";
      } else if (action === "remove") el.remove();
      else if (action === "remove-closest") {
        var c = el.closest(arg);
        if (c) c.remove();
      } else if (action === "src") el.src = arg;
    },
    true
  );
})();
