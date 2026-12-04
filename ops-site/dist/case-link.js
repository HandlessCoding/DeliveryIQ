(() => {
  "use strict";
  const CASE_KEYS = ["date", "state", "delay"];
  const POLICY_KEYS = ["slots", "outcome"];
  const OUTCOMES = ["all", "both", "relative", "fixed", "neither"];

  function validCase(data, [date, state, delay]) {
    return /^\d{4}-\d{2}-\d{2}$/.test(date) && /^[A-Z]{2}$/.test(state) &&
      Object.hasOwn(data.days, date) && Object.hasOwn(data.days[date], state) &&
      data.hours.map(String).includes(delay);
  }

  function validPolicy(lab, [slots, outcome]) {
    return Object.hasOwn(lab.budgets, slots) && OUTCOMES.includes(outcome);
  }

  function read(url, anchor, keys, valid) {
    const address = new URL(url);
    const params = address.searchParams;
    if (address.hash !== "#" + anchor || !keys.some(key => params.has(key))) {
      return {selection: null, invalid: false};
    }
    const selection = keys.map(key => params.get(key));
    if (keys.some(key => params.getAll(key).length !== 1) || !valid(selection)) {
      return {selection: null, invalid: true};
    }
    return {selection, invalid: false};
  }

  function write(base, anchor, keys, selection, valid) {
    if (!valid(selection)) return null;
    const url = new URL(base);
    url.search = "";
    keys.forEach((key, i) => url.searchParams.set(key, selection[i]));
    url.hash = anchor;
    return url.href;
  }

  function canonical() {
    return document.querySelector('link[rel="canonical"]').href;
  }

  function bindShare(prefix, getUrl) {
    const by = suffix => document.getElementById(prefix + suffix);
    const trigger = by("-share"), box = by("-share-box"), input = by("-share-url");
    const message = value => { by("-share-message").textContent = value; };
    const select = () => { input.focus(); input.select(); };
    trigger.addEventListener("click", () => {
      const url = getUrl(canonical());
      if (!url) return;
      input.value = url;
      box.hidden = false;
      select();
      message("Link ready to copy.");
    });
    by("-copy").addEventListener("click", async () => {
      const current = input.value;
      try {
        await navigator.clipboard.writeText(current);
        if (!box.hidden && input.value === current) message("Link copied.");
      } catch {
        if (box.hidden || input.value !== current) return;
        select();
        message("Copy the selected link using your keyboard or browser menu.");
      }
    });
    return {
      clear(disabled = false) {
        box.hidden = true;
        message("");
        trigger.disabled = disabled;
      },
      message,
    };
  }

  window.DELIVERY_CASE_LINK = {
    parse: (url, data) => read(url, "scenario", CASE_KEYS, values => validCase(data, values)),
    build: (base, data, selection) => write(base, "scenario", CASE_KEYS, selection, values => validCase(data, values)),
    parsePolicy: (url, lab) => read(url, "policy-lab", POLICY_KEYS, values => validPolicy(lab, values)),
    buildPolicy: (base, lab, selection) => write(base, "policy-lab", POLICY_KEYS, selection, values => validPolicy(lab, values)),
    bindShare,
    canonical,
  };
})();
