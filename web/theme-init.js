(function () {
  try {
    var root = document.documentElement;
    var theme = window.localStorage.getItem("ecobr:theme");
    if (theme === "light" || theme === "dark") {
      root.setAttribute("data-theme", theme);
    }
    var font = window.localStorage.getItem("ecobr:font");
    if (font === "sm" || font === "md" || font === "lg" || font === "xl") {
      root.dataset.fontScale = font;
    }
  } catch (_err) {
    // Ignora falhas de acesso ao storage em contextos restritos.
  }
})();
