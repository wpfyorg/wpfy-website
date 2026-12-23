/* Copy-to-clipboard for command blocks on the install guide. */
(function () {
  "use strict";

  function fallbackCopy(text) {
    var area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    var ok = false;
    try {
      ok = document.execCommand("copy");
    } catch (error) {
      ok = false;
    }
    document.body.removeChild(area);
    return ok;
  }

  function copyText(text) {
    if (navigator.clipboard && window.isSecureContext) {
      return navigator.clipboard.writeText(text).then(
        function () { return true; },
        function () { return fallbackCopy(text); }
      );
    }
    return Promise.resolve(fallbackCopy(text));
  }

  function bind(button) {
    var targetId = button.getAttribute("data-copy-target");
    var target = targetId ? document.getElementById(targetId) : null;
    if (!target) return;
    var label = button.querySelector(".copy-label") || button;
    var original = label.textContent;
    var resetTimer = null;

    button.addEventListener("click", function () {
      var text = target.innerText.replace(/\n$/, "");
      copyText(text).then(function (ok) {
        label.textContent = ok ? "Copied" : "Copy failed";
        button.classList.toggle("is-copied", ok);
        var status = document.getElementById(button.getAttribute("aria-describedby") || "");
        if (status) status.textContent = ok ? "Copied to clipboard." : "Copy failed. Select the command and copy manually.";
        if (resetTimer) window.clearTimeout(resetTimer);
        resetTimer = window.setTimeout(function () {
          label.textContent = original;
          button.classList.remove("is-copied");
          if (status) status.textContent = "";
        }, 2000);
      });
    });
  }

  var buttons = document.querySelectorAll(".copy-btn[data-copy-target]");
  for (var i = 0; i < buttons.length; i += 1) bind(buttons[i]);
})();
