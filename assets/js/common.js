/* Shared navigation, mobile drawer, header height sync, and universal help-tip popover */
(function () {
  "use strict";

  function syncHeaderHeight() {
    const header = document.querySelector(".site-header");
    if (!header) return;
    const h = Math.round(header.getBoundingClientRect().height);
    if (h > 0) {
      document.documentElement.style.setProperty("--header-h", h + "px");
    }
  }

  function setupMobileNav() {
    const toggle = document.getElementById("nav-toggle");
    const nav = document.getElementById("main-nav");
    if (!toggle || !nav) return;

    function closeNav() {
      if (!nav.classList.contains("is-open")) return;
      nav.classList.remove("is-open");
      toggle.setAttribute("aria-expanded", "false");
    }

    toggle.addEventListener("click", function (event) {
      event.stopPropagation();
      const isOpen = nav.classList.toggle("is-open");
      toggle.setAttribute("aria-expanded", String(isOpen));
    });

    nav.addEventListener("click", function (event) {
      const target = event.target instanceof Element ? event.target.closest(".nav-link") : null;
      if (target) {
        closeNav();
      }
    });

    document.addEventListener("click", function (event) {
      if (!nav.classList.contains("is-open")) return;
      const target = event.target instanceof Node ? event.target : null;
      if (target && !nav.contains(target) && !toggle.contains(target)) {
        closeNav();
      }
    });

    document.addEventListener("keydown", function (event) {
      if (event.key === "Escape") {
        closeNav();
      }
    });

    window.addEventListener("resize", function () {
      if (window.innerWidth > 820) {
        closeNav();
      }
    });
  }

  function setupHelpPopovers() {
    let popover = document.getElementById("site-help-popover");
    if (!popover) {
      popover = document.createElement("div");
      popover.id = "site-help-popover";
      popover.className = "help-popover";
      popover.setAttribute("role", "tooltip");
      popover.setAttribute("aria-hidden", "true");
      document.body.appendChild(popover);
    }

    let activeTrigger = null;
    let isPinned = false;
    let lastTouchTime = 0;

    function positionPopover(trigger) {
      if (!trigger || !popover) return;
      const rect = trigger.getBoundingClientRect();
      const popRect = popover.getBoundingClientRect();
      const popW = popRect.width || popover.offsetWidth || 260;
      const popH = popRect.height || popover.offsetHeight || 60;
      const pad = 12;
      const gap = 8;

      let left = rect.left + rect.width / 2 - popW / 2;
      const maxLeft = Math.max(pad, window.innerWidth - popW - pad);
      left = Math.max(pad, Math.min(left, maxLeft));

      let top = rect.top - popH - gap;
      if (top < pad) {
        top = rect.bottom + gap;
      }
      const maxTop = Math.max(pad, window.innerHeight - popH - pad);
      top = Math.max(pad, Math.min(top, maxTop));

      popover.style.left = Math.round(left) + "px";
      popover.style.top = Math.round(top) + "px";
    }

    function openPopover(trigger, pin) {
      if (!trigger) return;
      const tipText = (trigger.getAttribute("data-tip") || "").trim();
      if (!tipText) return;

      if (activeTrigger && activeTrigger !== trigger) {
        activeTrigger.setAttribute("aria-expanded", "false");
        activeTrigger.removeAttribute("aria-describedby");
      }

      activeTrigger = trigger;
      isPinned = Boolean(pin);
      popover.textContent = tipText;
      popover.setAttribute("aria-hidden", "false");
      popover.classList.add("is-open");
      trigger.setAttribute("aria-expanded", "true");
      trigger.setAttribute("aria-describedby", popover.id);
      positionPopover(trigger);
    }

    function closePopover() {
      if (activeTrigger) {
        activeTrigger.setAttribute("aria-expanded", "false");
        activeTrigger.removeAttribute("aria-describedby");
        activeTrigger = null;
      }
      isPinned = false;
      popover.classList.remove("is-open");
      popover.setAttribute("aria-hidden", "true");
    }

    function findTrigger(node) {
      return node instanceof Element ? node.closest(".help-tip[data-tip]") : null;
    }

    document.addEventListener(
      "touchstart",
      function () {
        lastTouchTime = Date.now();
      },
      { passive: true }
    );

    document.addEventListener("mouseover", function (event) {
      if (Date.now() - lastTouchTime < 600) return;
      const trigger = findTrigger(event.target);
      if (!trigger) return;
      if (isPinned && activeTrigger && activeTrigger !== trigger) return;
      openPopover(trigger, isPinned && activeTrigger === trigger);
    });

    document.addEventListener("mouseout", function (event) {
      if (isPinned || !activeTrigger) return;
      const trigger = findTrigger(event.target);
      if (!trigger || trigger !== activeTrigger) return;
      const related = event.relatedTarget instanceof Node ? event.relatedTarget : null;
      if (related && (trigger.contains(related) || popover.contains(related))) return;
      closePopover();
    });

    popover.addEventListener("mouseleave", function (event) {
      if (isPinned || !activeTrigger) return;
      const related = event.relatedTarget instanceof Node ? event.relatedTarget : null;
      if (related && (activeTrigger.contains(related) || popover.contains(related))) return;
      closePopover();
    });

    document.addEventListener("focusin", function (event) {
      const trigger = findTrigger(event.target);
      if (!trigger) return;
      openPopover(trigger, isPinned && activeTrigger === trigger);
    });

    document.addEventListener("focusout", function (event) {
      if (isPinned || !activeTrigger) return;
      const trigger = findTrigger(event.target);
      if (!trigger || trigger !== activeTrigger) return;
      closePopover();
    });

    document.addEventListener("click", function (event) {
      const trigger = findTrigger(event.target);
      if (trigger) {
        event.preventDefault();
        event.stopPropagation();
        if (activeTrigger === trigger && isPinned) {
          closePopover();
        } else {
          openPopover(trigger, true);
        }
        return;
      }
      const target = event.target instanceof Node ? event.target : null;
      if (activeTrigger && target && !popover.contains(target)) {
        closePopover();
      }
    });

    document.addEventListener("keydown", function (event) {
      if (event.key === "Escape" && activeTrigger) {
        closePopover();
      }
    });

    window.addEventListener(
      "scroll",
      function () {
        if (activeTrigger) {
          closePopover();
        }
      },
      { capture: true, passive: true }
    );

    window.addEventListener("resize", function () {
      if (activeTrigger) {
        positionPopover(activeTrigger);
      }
    });
  }

  document.addEventListener("DOMContentLoaded", function () {
    syncHeaderHeight();
    setupMobileNav();
    setupHelpPopovers();

    let resizeRaf = 0;
    window.addEventListener("resize", function () {
      if (resizeRaf) return;
      resizeRaf = window.requestAnimationFrame(function () {
        resizeRaf = 0;
        syncHeaderHeight();
      });
    });
  });
})();
