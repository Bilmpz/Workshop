(function () {
  "use strict";

  var root = document.documentElement;

  function show(message) {
    var box = document.getElementById("boot-error");
    if (!box) {
      document.addEventListener("DOMContentLoaded", function () {
        show(message);
      });
      return;
    }
    box.hidden = false;
    box.textContent = message;
  }

  function booting() {
    return root.hasAttribute("data-booting");
  }

  if (location.protocol === "file:") {
    show(
      'ROUTE//EU skal åbnes via en webserver, fx GitHub Pages eller "npm start".\n' +
        "Det virker ikke at dobbeltklikke på index.html.",
    );
    return;
  }

  window.addEventListener("error", function (event) {
    if (booting()) show("ROUTE//EU kunne ikke starte:\n" + (event.message || event.error));
  });

  window.addEventListener("unhandledrejection", function (event) {
    var reason = event.reason;
    if (booting()) show("ROUTE//EU kunne ikke starte:\n" + ((reason && reason.message) || reason));
  });

  window.addEventListener("load", function () {
    setTimeout(function () {
      if (booting()) show("ROUTE//EU kunne ikke starte. Tjek internetforbindelsen, og genindlæs siden.");
    }, 4000);
  });
})();
