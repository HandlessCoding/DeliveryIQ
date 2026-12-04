(() => {
  "use strict";
  const KEYS = ["date", "state", "delay"];

  function valid(data, values) {
    const [date, state, delay] = values;
    return /^\d{4}-\d{2}-\d{2}$/.test(date) && /^[A-Z]{2}$/.test(state) &&
      Object.hasOwn(data.days, date) && Object.hasOwn(data.days[date], state) &&
      data.hours.map(String).includes(delay);
  }

  function parse(url, data) {
    const address = new URL(url);
    const params = address.searchParams;
    if (address.hash !== "#scenario" || !KEYS.some(key => params.has(key))) {
      return {selection: null, invalid: false};
    }
    const selection = KEYS.map(key => params.get(key));
    if (KEYS.some(key => params.getAll(key).length !== 1) || !valid(data, selection)) {
      return {selection: null, invalid: true};
    }
    return {selection, invalid: false};
  }

  function build(base, data, selection) {
    if (!valid(data, selection)) return null;
    const url = new URL(base);
    url.search = "";
    KEYS.forEach((key, i) => url.searchParams.set(key, selection[i]));
    url.hash = "scenario";
    return url.href;
  }

  window.DELIVERY_CASE_LINK = {parse, build};
})();
