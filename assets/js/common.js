/* Shared navigation, mobile drawer, and league selector helper */
(function () {
  "use strict";

  document.addEventListener("DOMContentLoaded", function () {
    const toggle = document.getElementById("nav-toggle");
    const nav = document.getElementById("main-nav");
    if (toggle && nav) {
      toggle.addEventListener("click", function () {
        const isOpen = nav.classList.toggle("is-open");
        toggle.setAttribute("aria-expanded", String(isOpen));
      });
    }

    const leagueSelect = document.getElementById("league-select");
    if (leagueSelect) {
      leagueSelect.addEventListener("change", function () {
        if (leagueSelect.value === "future") {
          leagueSelect.value = "1.0";
        }
      });
    }
  });
})();
